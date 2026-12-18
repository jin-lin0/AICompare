import { afterEach, expect, it, vi } from 'vitest'
import { builtin } from '../src/model'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetModules()
})

it('用扩展消息连接指定分栏，只接受同一标签页、同一网站的子文档', async () => {
  vi.useFakeTimers()
  const addListener = vi.fn()
  const sendMessage = vi.fn().mockResolvedValue(true)
  vi.stubGlobal('chrome', {
    runtime: { id: 'ext', onMessage: { addListener } },
    tabs: { getCurrent: async () => ({ id: 42 }), sendMessage },
  })
  const { pair } = await import('../src/browser/link')
  const postMessage = vi.fn()
  const frame = {
    isConnected: true,
    name: 'fusion',
    contentWindow: { postMessage },
  } as unknown as HTMLIFrameElement
  const pending = pair(builtin[0], frame)
  await vi.advanceTimersByTimeAsync(0)
  expect(sendMessage).toHaveBeenCalledWith(42, {
    kind: 'compare:probe',
    panel: 'fusion',
    key: expect.any(String),
  })
  const ack = { kind: 'compare:paired', key: sendMessage.mock.calls[0][1].key }
  const listener = addListener.mock.calls[0][0]
  const sender = {
    id: 'ext',
    tab: { id: 42 },
    origin: new URL(builtin[0].url).origin,
    frameId: 2,
    documentId: 'target',
  }
  listener(ack, { ...sender, tab: { id: 7 }, documentId: 'other-tab' })
  listener(ack, { ...sender, origin: 'https://other.example', documentId: 'other-site' })
  listener(ack, { ...sender, frameId: 0, documentId: 'top' })
  listener(ack, sender)
  await expect(pending).resolves.toEqual({ tabId: 42, documentId: 'target' })
  await vi.advanceTimersByTimeAsync(4000)
  expect(postMessage).not.toHaveBeenCalled()
  expect(sendMessage).toHaveBeenCalledTimes(1)
})

function tabsFixture() {
  const url = 'https://chatglm.cn/chat/general/a'
  const current = { id: 8, title: '普通会话', incognito: false, url }
  const query = vi
    .fn()
    .mockResolvedValue([
      current,
      { ...current, id: 9, incognito: true },
      { ...current, id: 10, discarded: true },
      { ...current, id: 11, pendingUrl: 'https://other.example/' },
      { ...current, id: 12, url: 'https://chatglm.cn/account' },
      { ...current, id: 13, url: 'https://other.example/' },
      { ...current, id: 14 },
    ])
  const executeScript = vi.fn().mockResolvedValue([])
  const sendMessage = vi.fn().mockResolvedValue({ url })
  const worker = vi.fn()
  const onRemoved = { addListener: vi.fn(), removeListener: vi.fn() }
  vi.stubGlobal('chrome', {
    runtime: { id: 'ext', onMessage: { addListener: vi.fn() }, sendMessage: worker },
    scripting: { executeScript },
    storage: { session: { get: async () => ({ 'helper-14': { owner: 35 } }) } },
    tabs: {
      query,
      getCurrent: async () => ({ id: 42, incognito: false }),
      get: async () => current,
      onRemoved,
      sendMessage,
    },
  })
  return {
    query,
    executeScript,
    sendMessage,
    worker,
    onRemoved,
    site: builtin.find((s) => s.id === 'zhipu')!,
  }
}

it('仅连接同一浏览模式下的官网聊天页，按需补装脚本，不刷新或关闭已有标签页', async () => {
  const { site, query, executeScript, sendMessage, worker, onRemoved } = tabsFixture()
  const { BrowserLink } = await import('../src/browser/link')
  const link = new BrowserLink(site)
  const list = await link.availableTabs()
  expect(query).toHaveBeenCalledWith({ url: 'https://chatglm.cn/*', windowType: 'normal' })
  expect(list).toEqual([{ id: 8, title: '普通会话', path: '/chat/general/a' }])
  sendMessage.mockRejectedValueOnce(new Error('no receiving end'))
  await link.useExisting(list[0])
  expect(executeScript).toHaveBeenCalledWith({
    target: { tabId: 8, frameIds: [0] },
    files: ['bridge.js'],
  })
  await link.reconnect()
  expect(executeScript).toHaveBeenCalledTimes(1)
  expect(
    sendMessage.mock.calls.every(
      ([id, msg, target]) => id === 8 && msg.action === 'location' && target.frameId === 0,
    ),
  ).toBe(true)
  const other = new BrowserLink(site)
  expect(await other.availableTabs()).toEqual([])
  link.dispose()
  expect(worker).not.toHaveBeenCalled()
  expect(onRemoved.removeListener).toHaveBeenCalled()
  expect(await other.availableTabs()).toEqual(list)
})

it('打开页面后切换地址，不能继续连接或读取其他会话', async () => {
  const { site, query, sendMessage } = tabsFixture()
  const { BrowserLink } = await import('../src/browser/link')
  const link = new BrowserLink(site)
  const [tab] = await link.availableTabs()
  query.mockResolvedValueOnce([])
  await expect(link.useExisting(tab)).rejects.toThrow('已变更')
  expect(sendMessage).not.toHaveBeenCalled()
  await link.useExisting(tab)
  await link.request('send', 'turn', 'test')
  expect(sendMessage).toHaveBeenLastCalledWith(8, expect.objectContaining({ path: tab.path }), {
    frameId: 0,
  })
  sendMessage.mockResolvedValueOnce({
    url: 'https://chatglm.cn/chat/general/b',
    text: 'another chat',
  })
  await expect(link.request('read', 'turn')).rejects.toThrow('会话已切换')
  link.dispose()
})

it('用户关闭已连接的官网后，不静默另开新会话', async () => {
  const { site, onRemoved } = tabsFixture()
  const { BrowserLink } = await import('../src/browser/link')
  const link = new BrowserLink(site)
  await link.useExisting((await link.availableTabs())[0])
  onRemoved.addListener.mock.calls[0][0](8)
  expect(link.hasTab).toBe(false)
  await expect(link.openTab()).rejects.toThrow('标签页已关闭')
})

it('Grok 加载超过十秒后才出现输入框也能继续，验证页立即提示', async () => {
  vi.useFakeTimers()
  const { sendMessage } = tabsFixture()
  const { BrowserLink } = await import('../src/browser/link')
  const link = new BrowserLink(builtin.find((s) => s.id === 'grok')!)
  link.attach({ tabId: 2 })
  const start = Date.now()
  sendMessage.mockImplementation(async () => ({
    url: 'https://grok.com/',
    ready: Date.now() - start >= 14000,
  }))
  const ready = link.waitReady()
  await vi.advanceTimersByTimeAsync(14500)
  await ready
  expect(sendMessage.mock.calls.every(([, cmd]) => cmd.action === 'ping')).toBe(true)
  sendMessage.mockResolvedValue({ blocked: '请在官网完成验证' })
  await expect(link.waitReady()).rejects.toThrow('验证')
})

it('Gemini 内嵌故障只在发送前建议换到标签页', async () => {
  const { sendMessage } = tabsFixture()
  const { BrowserLink } = await import('../src/browser/link')
  const link = new BrowserLink(builtin.find((s) => s.id === 'gemini')!)
  link.attach({ tabId: 2, documentId: 'embedded' })
  sendMessage.mockResolvedValue({ blocked: 'Gemini 开小差了，请检查官网' })
  await expect(link.waitReady()).resolves.toBe('use-tab')
  link.attach({ tabId: 3 })
  await expect(link.waitReady()).rejects.toThrow('开小差')
})

it('Gemini 首页重定向只为扩展自己的后台页重试一次，保留所选账号', async () => {
  vi.useFakeTimers()
  const { sendMessage } = tabsFixture()
  const { BrowserLink } = await import('../src/browser/link')
  const url = 'https://gemini.google.com/u/2/'
  const update = vi.fn().mockResolvedValue({})
  Object.assign(chrome.tabs, {
    create: async () => ({ id: 5 }),
    get: async () => ({ id: 5, url, status: 'complete', active: false }),
    update,
  })
  Object.assign(chrome, { i18n: { getUILanguage: () => 'zh-CN' } })
  const link = new BrowserLink(builtin.find((s) => s.id === 'gemini')!)
  await link.openTab()
  sendMessage.mockResolvedValue({ url, ready: false })
  const ready = link.waitReady()
  await vi.advanceTimersByTimeAsync(16000)
  expect(update).toHaveBeenCalledTimes(1)
  expect(update).toHaveBeenCalledWith(5, { url: 'https://gemini.google.com/u/2/app?hl=zh-CN' })
  sendMessage.mockResolvedValue({ url: 'https://gemini.google.com/u/2/app', ready: true })
  await vi.advanceTimersByTimeAsync(600)
  await ready
  link.dispose()
})

it('不导航用户自己的 Gemini 标签页，停止等待后也不再轮询', async () => {
  vi.useFakeTimers()
  const { sendMessage } = tabsFixture()
  const { BrowserLink } = await import('../src/browser/link')
  const update = vi.fn()
  Object.assign(chrome.tabs, { create: async () => ({ id: 6 }), update })
  const link = new BrowserLink(builtin.find((s) => s.id === 'gemini')!)
  await link.openTab(true)
  sendMessage.mockResolvedValue({ url: 'https://gemini.google.com/', ready: false })
  let stopped = false
  const ready = link.waitReady(() => stopped)
  await vi.advanceTimersByTimeAsync(9200)
  stopped = true
  const count = sendMessage.mock.calls.length
  await vi.advanceTimersByTimeAsync(1000)
  await ready
  expect(sendMessage).toHaveBeenCalledTimes(count)
  expect(update).not.toHaveBeenCalled()
  link.dispose()
})

it('内嵌快捷键绑定当前文档，跳转后旧面板不能操作工作台，普通标签页不绑定', async () => {
  const message = vi.fn()
  const port = {
    postMessage: vi.fn(),
    disconnect: vi.fn(),
    onMessage: { addListener: message, removeListener: vi.fn() },
    onDisconnect: { addListener: vi.fn() },
  }
  const connect = vi.fn(() => port)
  vi.stubGlobal('chrome', {
    runtime: { id: 'ext', onMessage: { addListener: vi.fn() } },
    tabs: { getCurrent: async () => ({ id: 42 }), connect },
  })
  const { BrowserLink } = await import('../src/browser/link')
  const link = new BrowserLink(builtin[0])
  const onKey = vi.fn()
  link.attach({ tabId: 12 })
  expect(link.listenShortcuts(['KeyL'], onKey)).toBeUndefined()
  link.attach({ tabId: 42, documentId: 'doc1' })
  const stop = link.listenShortcuts(['KeyL'], onKey)
  expect(connect).toHaveBeenCalledWith(42, { documentId: 'doc1', name: 'compare:shortcuts' })
  expect(port.postMessage).toHaveBeenCalledWith(['KeyL'])
  const receive = message.mock.calls[0][0]
  receive('KeyL')
  receive('KeyN')
  link.attach({ tabId: 42, documentId: 'doc2' })
  receive('KeyL')
  expect(onKey).toHaveBeenCalledTimes(1)
  stop!()
  expect(port.disconnect).toHaveBeenCalledOnce()
})
