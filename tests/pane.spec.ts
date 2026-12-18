// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Pane } from '../src/pane'
import { pair } from '../src/browser/link'
import { builtin, type Result } from '../src/model'

vi.mock('../src/browser/link', () => ({
  BrowserLink: class {
    connected = true
    waitReady = vi.fn()
    request = vi.fn()
    detachFrame = vi.fn()
    frameAlive = vi.fn().mockResolvedValue(false)
    attach = vi.fn()
    currentUrl = vi.fn().mockResolvedValue('https://gemini.google.com/app')
    openTab = vi.fn()
    dispose = vi.fn()
    availableTabs = vi.fn().mockResolvedValue([])
    useExisting = vi.fn()
  },
  pair: vi.fn(),
  register: vi.fn(),
  prepareFrame: vi.fn().mockResolvedValue(undefined),
}))

describe('内嵌网页的回答状态', () => {
  let pane: Pane
  beforeEach(() => {
    vi.useFakeTimers()
    pane = new Pane(builtin[0], true, false)
    pane.mode = 'framed'
    pane.frameUrl = pane.site.url
  })
  afterEach(() => {
    vi.useRealTimers()
  })
  function ask(sample: () => Result) {
    vi.mocked(pane.link.request).mockImplementation(async (action) =>
      action === 'read' ? sample() : {},
    )
    return pane.send('round', 'test')
  }
  it('首段可立即阅读，等待官网停止生成后才完成', async () => {
    let result = { text: '第一段', busy: true }
    const pending = ask(() => result)
    await vi.advanceTimersByTimeAsync(300)
    expect(pane.reply).toMatchObject({ stage: 'generating', text: '第一段' })
    await vi.advanceTimersByTimeAsync(3500)
    expect(pane.inProgress).toBe(true)
    result = { text: '第一段和第二段', busy: false }
    await vi.advanceTimersByTimeAsync(2000)
    await pending
    expect(pane.reply).toMatchObject({ stage: 'done', text: result.text })
    expect(pane.link.openTab).not.toHaveBeenCalled()
  })
  it('没有生成信号时按自定义时限停止等待，不重复提交', async () => {
    pane.replyTimeoutMinutes = 1
    const pending = ask(() => ({ text: '', busy: false }))
    await vi.advanceTimersByTimeAsync(59_500)
    expect(pane.inProgress).toBe(true)
    await vi.advanceTimersByTimeAsync(1000)
    await pending
    expect(pane.reply?.error).toContain('未读到回答')
    expect(pane.inProgress).toBe(false)
    expect(
      vi.mocked(pane.link.request).mock.calls.filter(([action]) => action === 'send'),
    ).toHaveLength(1)
  })
  it('默认等待五分钟，元宝即使没有生成标记也能在旧超时后读到正文', async () => {
    pane.site = builtin.find((s) => s.id === 'yuanbao')!
    let text = ''
    const pending = ask(() => ({ text, busy: false }))
    await vi.advanceTimersByTimeAsync(299_000)
    expect(pane.inProgress).toBe(true)
    text = '长时间思考后的答案'
    await vi.advanceTimersByTimeAsync(4000)
    await pending
    expect(pane.reply).toMatchObject({ text, stage: 'done' })
  })
  it('正文有进展就重新计时，持续输出超过六分钟仍能完成', async () => {
    pane.replyTimeoutMinutes = 2
    let result = { text: '', busy: true }
    const pending = ask(() => result)
    for (let i = 1; i <= 4; i++) {
      await vi.advanceTimersByTimeAsync(100_000)
      expect(pane.inProgress).toBe(true)
      result = { text: '进度' + i, busy: true }
    }
    result = { text: '完整', busy: false }
    await vi.advanceTimersByTimeAsync(2000)
    await pending
    expect(pane.reply).toMatchObject({ text: '完整', stage: 'done' })
  })
  it('停止更新超过设置时限不把中间结果当作已完成', async () => {
    pane.replyTimeoutMinutes = 1
    const pending = ask(() => ({ text: '片段', busy: true }))
    await vi.advanceTimersByTimeAsync(61_000)
    await pending
    expect(pane.reply).toMatchObject({
      stage: 'failed',
      text: '片段',
      error: '生成状态未更新，请查看官网',
    })
  })
  it('官网仍在思考时允许延迟首段', async () => {
    let result = { text: '', busy: true }
    const pending = ask(() => result)
    await vi.advanceTimersByTimeAsync(22000)
    expect(pane.inProgress).toBe(true)
    result = { text: '延迟到达', busy: false }
    await vi.advanceTimersByTimeAsync(2000)
    await pending
    expect(pane.reply?.stage).toBe('done')
  })
  it('补读时官网已切换会话，不能把其他回答带入总结', async () => {
    Object.assign(pane.link, { frameDocumentId: 'same-frame' })
    pane.replyTimeoutMinutes = 1
    let result: Result = { text: '', url: pane.site.url + 'chat/1' }
    const pending = ask(() => result)
    await vi.advanceTimersByTimeAsync(61_000)
    await pending
    expect(pane.canReread).toBe(true)
    result = { text: '别的会话', url: pane.site.url + 'chat/2' }
    const recovered = pane.reread(true)
    await vi.advanceTimersByTimeAsync(500)
    await recovered
    expect(pane.reply).toMatchObject({
      stage: 'failed',
      text: '',
      error: '官网会话已切换，请核对后补录',
    })
  })
  it('完整加载后再次握手丢失，不断开仍可用的原文档', async () => {
    vi.mocked(pane.link.frameAlive).mockResolvedValue(true)
    const el = { contentWindow: window, isConnected: true } as unknown as HTMLIFrameElement
    await pane.onLoad(el)
    expect(pane.mode).toBe('framed')
    expect(pane.frameError).toBe('')
    expect(pane.link.detachFrame).not.toHaveBeenCalled()
  })
  it('网页迟到的连接可以恢复，不需要刷新丢掉草稿', async () => {
    const el = { contentWindow: window, isConnected: true } as unknown as HTMLIFrameElement
    await pane.onLoad(el)
    vi.mocked(pair).mockResolvedValueOnce({ tabId: 4, documentId: 'chat' })
    vi.mocked(pane.link.request).mockResolvedValue({})
    await pane.onLoad(el, true)
    expect(pane.mode).toBe('framed')
    expect(pane.frameError).toBe('')
    expect(pane.link.attach).toHaveBeenCalledWith({ tabId: 4, documentId: 'chat' })
  })
  it('自动化连接失败仍保留手动访问的原网页', async () => {
    const el = { contentWindow: window, isConnected: true } as unknown as HTMLIFrameElement
    await pane.onLoad(el)
    expect(pane.frameUrl).toBe(pane.site.url)
    expect(pane.frameError).toBeTruthy()
    expect(pane.link.openTab).not.toHaveBeenCalled()
  })
})

describe('官网标签页', () => {
  it('智谱的首次登录和发送使用同一个浏览器连接', async () => {
    const p = new Pane(
      builtin.find((s) => s.id === 'zhipu')!,
      true,
      false,
    )
    await p.init()
    expect(p.tabMode).toBe(true)
    expect(p.link.openTab).not.toHaveBeenCalled()
    const link = p.link
    await p.open()
    expect(link.openTab).toHaveBeenCalledWith(true)
    vi.mocked(link.waitReady).mockRejectedValueOnce(Error('请先登录'))
    await p.send('1', '原问题')
    expect(p.link).toBe(link)
    expect(link.openTab).toHaveBeenLastCalledWith()
    expect(p.reply?.error).toBe('请先登录')
    expect(p.lastPrompt).toBe('原问题')
  })
  it.each(['gpt', 'qwen', 'grok', 'gemini', 'claude', 'metaso', 'wenxin'])(
    '%s 受限时回到阅读模式，不保留被拦截的框架',
    async (id) => {
      const p = new Pane(
        builtin.find((s) => s.id === id)!,
        true,
        false,
      )
      p.mode = 'framed'
      p.frameUrl = p.site.url
      await p.onLoad({ contentWindow: window, isConnected: true } as unknown as HTMLIFrameElement)
      expect(p.mode).toBe('reader')
      expect(p.tabMode).toBe(true)
      expect(p.frameUrl).toBe('')
      expect(p.link.openTab).not.toHaveBeenCalled()
    },
  )
})

describe('受限网站的会话选择', () => {
  const zhipu = builtin.find((s) => s.id === 'zhipu')!
  const first = { id: 10, title: '会话 A', path: '/chat/general/a' }
  const second = { id: 11, title: '会话 B', path: '/chat/general/b' }

  it.each(['gpt', 'claude', 'grok', 'zhipu'])(
    '%s 开启默认内嵌或显式切换时均不创建 iframe',
    async (id) => {
      const p = new Pane(
        builtin.find((s) => s.id === id)!,
        true,
        false,
      )
      await p.init()
      await p.embed()
      expect(p.mode).toBe('reader')
      expect(p.tabMode).toBe(true)
      expect(p.frameUrl).toBe('')
      expect(p.link.openTab).not.toHaveBeenCalled()
    },
  )

  it('只有一个智谱会话时原地连接，新建和总结不沿用原会话', async () => {
    const p = new Pane(zhipu, true, false)
    vi.mocked(p.link.availableTabs).mockResolvedValue([first])
    await p.init()
    expect(p.link.useExisting).toHaveBeenCalledWith(first)
    p.reset()
    await Promise.resolve()
    expect(p.link.availableTabs).not.toHaveBeenCalled()
    const fusion = new Pane(zhipu, true, true)
    await fusion.init()
    expect(fusion.link.availableTabs).not.toHaveBeenCalled()
    expect(fusion.tabMode).toBe(true)
  })

  it('多个会话不猜测目标，不发送也不另开标签页，选定后才允许重试', async () => {
    const p = new Pane(zhipu, false, false)
    vi.mocked(p.link.availableTabs).mockResolvedValue([first, second])
    await p.init()
    expect(p.needsChoice).toBe(true)
    await p.send('round', '测试')
    expect(p.reply?.error).toContain('选择官网标签页')
    expect(p.link.openTab).not.toHaveBeenCalled()
    expect(p.link.request).not.toHaveBeenCalled()
    await p.chooseTab(second)
    expect(p.needsChoice).toBe(false)
    expect(p.link.useExisting).toHaveBeenCalledWith(second)
    expect(p.link.useExisting).toHaveBeenCalledTimes(1)
  })
})

describe('千问内嵌入口', () => {
  const qwen = builtin.find((s) => s.id === 'qwen')!
  it.each([false, true])(
    '新建面板直接加载聊天页，普通标签页仍使用官网首页，是否总结 %s',
    async (fusion) => {
      const p = new Pane(qwen, true, fusion)
      vi.mocked(p.link.currentUrl).mockResolvedValue(qwen.url)
      await p.init()
      try {
        expect(p.mode).toBe('framed')
        expect(p.frameUrl).toBe('https://www.qianwen.com/chat/')
        expect(qwen.url).toBe('https://www.qianwen.com/')
        expect(p.link.openTab).not.toHaveBeenCalled()
      } finally {
        p.dispose()
      }
    },
  )

  it('刷新时保留已有会话，回到首页后再次使用聊天入口', async () => {
    const p = new Pane(qwen, true, false)
    const chat = 'https://www.qianwen.com/chat/example?from=recent#answer'
    vi.mocked(p.link.currentUrl)
      .mockResolvedValueOnce(chat)
      .mockResolvedValueOnce(qwen.url + '?from=home#new')
    await p.init()
    try {
      expect(p.frameUrl).toBe(chat)
      await p.refresh()
      expect(p.frameUrl).toBe('https://www.qianwen.com/chat/?from=home#new')
    } finally {
      p.dispose()
    }
  })
})

describe('Gemini 官网', () => {
  const gemini = builtin.find((s) => s.id === 'gemini')!
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('默认在卡片内加载对话页，关闭内嵌设置后仍可连接已有标签页', async () => {
    const p = new Pane(gemini, true, false)
    await p.init()
    expect(p.mode).toBe('framed')
    expect(p.frameUrl).toBe(gemini.url)
    expect(p.link.openTab).not.toHaveBeenCalled()
    p.dispose()
    const tabs = new Pane(gemini, false, false)
    await tabs.init()
    expect(tabs.mode).toBe('reader')
    expect(tabs.tabControls).toBe(true)
    expect(tabs.link.availableTabs).toHaveBeenCalledOnce()
  })

  it('内嵌没有输入框时切换到标签页，只提交一次', async () => {
    const p = new Pane(gemini, true, false)
    await p.init()
    p.status = ''
    vi.mocked(p.link.waitReady).mockResolvedValueOnce('use-tab').mockResolvedValueOnce(undefined)
    vi.mocked(p.link.request).mockImplementation(async (action) =>
      action === 'read' ? { text: '回答' } : {},
    )
    const pending = p.send('turn', '这是问题')
    await vi.advanceTimersByTimeAsync(4200)
    await pending
    expect(p.mode).toBe('reader')
    expect(p.frameUrl).toBe('')
    expect(p.link.openTab).toHaveBeenCalledOnce()
    expect(vi.mocked(p.link.request).mock.calls.filter(([action]) => action === 'send')).toEqual([
      ['send', 'turn', '这是问题'],
    ])
    expect(p.reply?.stage).toBe('done')
  })

  it('已提交后官网报错不自动再发', async () => {
    const p = new Pane(gemini, true, false)
    await p.init()
    p.status = ''
    vi.mocked(p.link.request)
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(Error('Gemini 开小差了'))
    const pending = p.send('turn', '这是问题')
    await vi.advanceTimersByTimeAsync(400)
    await pending
    expect(p.reply).toMatchObject({ stage: 'failed', sent: true })
    expect(p.link.openTab).not.toHaveBeenCalled()
    p.dispose()
  })
})

describe('官网回答同步', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())
  function tabPane(siteId: string) {
    const p = new Pane(
      builtin.find((s) => s.id === siteId)!,
      true,
      false,
    )
    p.useTab()
    p.replyTimeoutMinutes = 1
    Object.assign(p.link, { tab: { id: 5 }, hasTab: true })
    return p
  }

  it('ChatGPT 显示读取失败的具体原因，保留原标签页的重新读取入口', async () => {
    const p = tabPane('gpt')
    vi.mocked(p.link.request).mockResolvedValue({ readIssue: '官网问题与本轮不符', busy: false })
    const pending = p.send('turn', '新问题')
    await vi.advanceTimersByTimeAsync(61000)
    await pending
    expect(p.reply).toMatchObject({ error: '官网问题与本轮不符', stage: 'failed' })
    expect(p.canReread).toBe(true)
    expect(p.canReadLatest).toBe(false)
  })

  it('只在选定的 ChatGPT 对话页读取最新一轮，不打开新页或重新提问', async () => {
    const p = tabPane('gpt')
    Object.assign(p.link, { tab: { id: 5, path: '/' } })
    await p.readLatest()
    expect(p.link.request).not.toHaveBeenCalled()
    Object.assign(p.link, { tab: { id: 5, path: '/c/test' } })
    expect(p.canReadLatest).toBe(true)
    vi.mocked(p.link.request).mockResolvedValue({ question: '已有问题', text: '已有回答' })
    await p.readLatest()
    await p.readLatest()
    expect(vi.mocked(p.link.request).mock.calls).toEqual([['latest']])
    expect(p.link.openTab).not.toHaveBeenCalled()
    expect(p.reply).toMatchObject({ question: '已有问题', text: '已有回答', stage: 'done' })
    expect(p.canReadLatest).toBe(false)
    expect(p.canReread).toBeFalsy()
  })

  it('停止读取后忽略迟到的官网问答', async () => {
    const p = tabPane('gpt')
    Object.assign(p.link, { tab: { id: 5, path: '/c/test' } })
    vi.mocked(p.link.request).mockResolvedValue({ question: '旧问题', text: '旧回答' })
    const read = p.readLatest()
    p.stopWaiting()
    await read
    expect(p.messages).toEqual([])
    expect(p.inProgress).toBe(false)
  })

  it('ChatGPT 超过旧的二十秒时限仍可等待正文，跳转后通过原问题确认本轮', async () => {
    const p = tabPane('gpt')
    const start = Date.now()
    vi.mocked(p.link.request).mockImplementation(async (action, _, question) => {
      if (action === 'send') return {}
      if (Date.now() - start < 25000) return { text: '', busy: false }
      return question ? { text: '延迟回答' } : { needPrompt: true, busy: true }
    })
    const pending = p.send('turn', '原问题')
    await vi.advanceTimersByTimeAsync(23500)
    expect(p.inProgress).toBe(true)
    vi.mocked(p.link.request)
      .mockResolvedValueOnce({ needPrompt: true, busy: true })
      .mockResolvedValue({ text: '延迟回答' })
    await vi.advanceTimersByTimeAsync(5000)
    await pending
    expect(p.reply).toMatchObject({ stage: 'done', text: '延迟回答' })
    expect(p.link.request).toHaveBeenCalledWith('read', 'turn', '原问题')
  })

  it('Grok 重新连接时保留已读内容，恢复后只用完整正文完成', async () => {
    const p = tabPane('grok')
    let sample: Result = { text: '第一段', busy: true }
    vi.mocked(p.link.request).mockImplementation(async (action) =>
      action === 'read' ? sample : {},
    )
    const pending = p.send('turn', '测试')
    await vi.advanceTimersByTimeAsync(500)
    sample = { text: '', busy: true }
    await vi.advanceTimersByTimeAsync(7000)
    expect(p.reply).toMatchObject({ stage: 'generating', text: '第一段' })
    sample = { text: '完整正文', busy: false }
    await vi.advanceTimersByTimeAsync(2600)
    await pending
    expect(p.reply).toMatchObject({ stage: 'done', text: '完整正文' })
  })

  it.each(['gpt', 'grok'])(
    '%s 超时后只读取原标签页，不重新发送，也不切换到其他会话',
    async (id) => {
      const p = tabPane(id)
      const request = vi.mocked(p.link.request)
      request.mockResolvedValue({ text: '', busy: false })
      const pending = p.send('turn', '原问题')
      await vi.advanceTimersByTimeAsync(60500)
      await pending
      expect(p.reply).toMatchObject({ stage: 'failed', sent: true })
      expect(p.canReread).toBe(true)
      request.mockResolvedValue({ text: '已完成的正文' })
      const retry = p.reread()
      await vi.advanceTimersByTimeAsync(4000)
      await retry
      expect(p.reply).toMatchObject({ stage: 'done', text: '已完成的正文' })
      expect(request.mock.calls.filter(([action]) => action === 'send')).toHaveLength(1)
      expect(p.link.openTab).toHaveBeenCalledTimes(1)
      Object.assign(p.link, { tab: { id: 7 } })
      expect(p.canReread).toBe(false)
    },
  )
})
