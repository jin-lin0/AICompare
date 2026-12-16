// @vitest-environment happy-dom
// @vitest-environment-options {"url":"https://chatgpt.com/c/selected"}
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { builtin, type Command, type Result } from '../src/model'

const gpt = builtin.find((s) => s.id === 'gpt')!
const conversation = `<main data-thread-find-target="conversation">
  <section data-turn-key="previous"><div data-turn="assistant">历史消息</div></section>
  <section data-turn-key="current">
    <div data-chatgpt-search-unit-key="current:0:user">
      <div data-user-message-bubble="true">测试问题</div>
    </div>
    <div data-chatgpt-search-unit-key="current:2:assistant">
      <h4 data-conversation-role="assistant">ChatGPT 说</h4>
      <div data-markdown-text-style="assistant-message">测试回答</div>
    </div>
  </section>
</main>`

// Exercise the actual pane, top-frame message handler and reader with a local DOM.
async function connect() {
  const addListener = vi.fn()
  const origin = 'chrome-extension://test'
  const tab = { id: 7, incognito: false, url: location.href }
  const sendMessage = vi.fn(
    (_tabId: number, command: Command) =>
      new Promise<Result>((resolve) => {
        addListener.mock.calls[0][0](command, { id: 'test', origin }, resolve)
      }),
  )
  vi.stubGlobal('chrome', {
    runtime: { id: 'test', getURL: () => origin + '/', onMessage: { addListener } },
    tabs: {
      getCurrent: async () => ({ id: 1, incognito: false }),
      get: async () => tab,
      query: async () => [tab],
      sendMessage,
      onRemoved: { addListener: vi.fn(), removeListener: vi.fn() },
    },
    storage: { session: { get: async () => ({}) } },
  })
  await import('../src/browser/bridge')
  const { Pane } = await import('../src/pane')
  const pane = new Pane({ ...gpt }, true, false)
  await pane.listTabs()
  await pane.chooseTab(pane.tabs[0])
  return { pane, sendMessage }
}

beforeEach(() => {
  history.replaceState(null, '', '/c/selected')
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(10, 10, 80, 36),
  )
  document.body.innerHTML = conversation
})
afterEach(() => {
  document.body.replaceChildren()
  Reflect.deleteProperty(globalThis, 'aiCompareListening')
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.resetModules()
})

it('发送后卡片实时显示新版正文，明确结束后停止转圈，仅提交一次', async () => {
  document.body.innerHTML =
    '<main></main><form><textarea id="prompt-textarea"></textarea><button type="button" data-testid="send-button">发送</button></form>'
  const { pane } = await connect()
  const click = vi.fn(() => {
    document.body.innerHTML = conversation + '<button data-testid="stop-button">停止生成</button>'
  })
  document.querySelector('button')!.addEventListener('click', click)
  vi.useFakeTimers()
  const pending = pane.send('round', '测试问题')
  await vi.advanceTimersByTimeAsync(2000)
  expect(pane.reply).toMatchObject({ text: '测试回答', stage: 'generating', sent: true })
  document.querySelector('[data-markdown-text-style]')!.textContent = '完整回答'
  document
    .querySelector('[data-turn-key=current]')!
    .setAttribute('data-talvt-turn-state', 'complete')
  await vi.advanceTimersByTimeAsync(3000)
  await pending
  expect(pane.reply).toMatchObject({ text: '完整回答', stage: 'done' })
  expect(pane.inProgress).toBe(false)
  expect(click).toHaveBeenCalledOnce()
})

it('恢复已回答的标签页仅请求位置和最新问答，切换会话后拒绝读取', async () => {
  const { pane, sendMessage } = await connect()
  await pane.readLatest()
  expect(pane.reply).toMatchObject({ question: '测试问题', text: '测试回答', stage: 'done' })
  expect(sendMessage.mock.calls.map(([, c]) => c.action)).toEqual(['location', 'latest'])
  expect(sendMessage.mock.calls[1][1].path).toBe('/c/selected')
  history.replaceState(null, '', '/c/other')
  await expect(pane.link.request('latest')).rejects.toThrow('会话已切换')
})

it('整页跳转后先核对本轮问题，不匹配时不返回其他会话的回答', async () => {
  const { pane } = await connect()
  await expect(pane.link.request('read', 'round')).resolves.toMatchObject({ needPrompt: true })
  await expect(pane.link.request('read', 'round', '不同问题')).rejects.toThrow('不符')
  await expect(pane.link.request('read', 'round', '测试问题')).resolves.toMatchObject({
    text: '测试回答',
    busy: false,
  })
  document.querySelector('[data-markdown-text-style]')!.remove()
  await expect(pane.link.request('read', 'round')).resolves.toMatchObject({
    text: '',
    readIssue: '未识别到回答正文',
  })
})

it('检测只返回匹配数量，修改规则后原会话可直接重新读取', async () => {
  const { pane, sendMessage } = await connect()
  const inspect = () => pane.link.inspect({ answer: '.new-reply', input: '.missing' })
  const before = await pane.link.request('read', 'turn', '测试问题')
  expect(before.text).toBe('测试回答')
  document.querySelector('[data-chatgpt-search-unit-key$=":assistant"]')!.outerHTML =
    '<section class="new-reply">改版后回答</section>'
  expect((await pane.link.request('read', 'turn')).text).toBe('')
  await expect(inspect()).resolves.toEqual({ answer: 1, input: 0 })
  pane.site.answer = '.new-reply'
  await expect(pane.link.request('read', 'turn')).resolves.toMatchObject({ text: '改版后回答' })
  document.querySelector('[data-user-message-bubble]')!.textContent = '其他问题'
  await expect(pane.link.request('read', 'turn')).rejects.toThrow('不符')
  history.replaceState(null, '', '/c/changed')
  await expect(inspect()).rejects.toThrow('会话已切换')
  expect(sendMessage.mock.calls.some(([, cmd]) => cmd.action === 'send')).toBe(false)
})
