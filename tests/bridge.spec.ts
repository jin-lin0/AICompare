// @vitest-environment happy-dom
// @vitest-environment-options {"url":"https://chatgpt.com/c/selected"}
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { builtin, compose, reviewRound, type Command, type Result } from '../src/model'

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
  Reflect.deleteProperty(globalThis, 'askOrbitListening')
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

it('官网只转发受信任的快捷键，不拦截普通输入、组合输入或脚本模拟按键', async () => {
  const { forwardShortcuts } = await import('../src/browser/frameShortcuts')
  const host = { addEventListener: vi.fn(), removeEventListener: vi.fn() }
  const port = {
    onMessage: { addListener: vi.fn() },
    onDisconnect: { addListener: vi.fn() },
    postMessage: vi.fn(),
  }
  forwardShortcuts(port as unknown as chrome.runtime.Port, host as unknown as Window)
  const keydown = host.addEventListener.mock.calls[0][1]
  port.onMessage.addListener.mock.calls[0][0](['Ctrl+Shift+KeyL', 'Alt+Shift+KeyQ'])
  const event = {
    code: 'KeyL',
    ctrlKey: true,
    altKey: false,
    shiftKey: true,
    isTrusted: true,
    preventDefault: vi.fn(),
    stopImmediatePropagation: vi.fn(),
  }
  for (const changes of [
    { isTrusted: false },
    { code: 'KeyA' },
    { isComposing: true },
    { keyCode: 229 },
    { ctrlKey: false, altKey: true },
    { shiftKey: false },
    { altKey: true },
  ]) {
    keydown({ ...event, ...changes })
  }
  expect(event.preventDefault).not.toHaveBeenCalled()
  keydown(event)
  keydown({ ...event, repeat: true })
  expect(port.postMessage).toHaveBeenCalledExactlyOnceWith('Ctrl+Shift+KeyL')
  keydown({ ...event, code: 'KeyQ', ctrlKey: false, altKey: true })
  expect(port.postMessage).toHaveBeenLastCalledWith('Alt+Shift+KeyQ')
  port.onMessage.addListener.mock.calls[0][0](['Ctrl+Shift+Digit3'])
  keydown(event)
  expect(port.postMessage).toHaveBeenCalledTimes(2)
  keydown({ ...event, code: 'Digit3' })
  expect(port.postMessage).toHaveBeenLastCalledWith('Ctrl+Shift+Digit3')
  port.onDisconnect.addListener.mock.calls[0][0]()
  expect(host.removeEventListener).toHaveBeenCalledWith('keydown', keydown, true)
})

it.each([
  ['yuanbao', 'hyc-common-markdown-style'],
  ['qwen', 'qk-markdown-complete'],
])('%s 评审超时后重新读取晚到的正文，排除首轮旧答案，不向官网重复提问', async (id, answerClass) => {
  const { sendMessage } = await connect()
  const { Pane } = await import('../src/pane')
  const site = { ...builtin.find((s) => s.id === id)!, url: location.href }
  const pane = new Pane(site, true, false)
  pane.link.attach({ tabId: 1, documentId: 'original' })
  pane.mode = 'framed'
  pane.replyTimeoutMinutes = 1
  document.body.innerHTML =
    '<main><div class="' +
    answerClass +
    '">首轮旧答案</div></main><textarea id="chat-input" placeholder="提问"></textarea><button id="yuanbao-send-btn" aria-label="发送消息">发送</button>'
  document.querySelector('button')!.addEventListener('click', () => {
    document.querySelector('textarea')!.value = ''
  })
  vi.useFakeTimers()
  const start = pane.send('review', '请审阅其他答案', '交叉评审')
  await vi.advanceTimersByTimeAsync(61_000)
  await start
  expect(pane.reply).toMatchObject({ stage: 'failed', sent: true, text: '' })
  expect(pane.canReread).toBe(true)
  const empty = pane.reread(true)
  await vi.advanceTimersByTimeAsync(500)
  await empty
  expect(pane.reply).toMatchObject({ stage: 'failed', text: '' })
  document
    .querySelector('main')!
    .insertAdjacentHTML('beforeend', '<div class="' + answerClass + '">评审后结论</div>')
  const latest = pane.reread(true)
  await vi.advanceTimersByTimeAsync(9000)
  await latest
  expect(pane.reply).toMatchObject({ id: 'review', stage: 'done', text: '评审后结论' })
  expect(sendMessage.mock.calls.filter(([, cmd]) => cmd.action === 'send')).toHaveLength(1)
  pane.link.attach({ tabId: 1, documentId: 'different' })
  expect(pane.canReread).toBe(false)
})

it('元宝短暂只输出“下面”时继续等待，阅读、讨论与总结都使用完整正文', async () => {
  const { sendMessage } = await connect()
  const { Pane } = await import('../src/pane')
  const site = { ...builtin.find((s) => s.id === 'yuanbao')!, url: location.href }
  const pane = new Pane(site, true, false)
  pane.link.attach({ tabId: 1, documentId: 'yuanbao' })
  pane.mode = 'framed'
  document.body.innerHTML = `<main><div class="agent-chat__bubble--ai"><div class="hyc-content-md hyc-content-md-done">之前的答案</div></div></main>
  <textarea placeholder="提问"></textarea><button id="yuanbao-send-btn">发送</button>`
  document.querySelector('button')!.addEventListener('click', () => {
    document.querySelector('textarea')!.value = ''
    document.querySelector('main')!.insertAdjacentHTML(
      'beforeend',
      `
      <div class="agent-chat__bubble--human">解释事件循环</div>
      <div class="agent-chat__bubble--ai"><div class="agent-chat__bubble__content">
        <div class="hyc-content-md" id="first">下面</div>
      </div></div>`,
    )
  })
  vi.useFakeTimers()
  const sent = pane.send('round', '解释事件循环')
  await vi.advanceTimersByTimeAsync(5800)
  expect(pane.reply).toMatchObject({ stage: 'generating', text: '下面' })
  document.querySelector('#first')!.classList.add('hyc-content-md-done')
  document.querySelector('.agent-chat__bubble__content')!.insertAdjacentHTML(
    'beforeend',
    `
    <div class="hyc-content-md hyc-content-md-done"><p>完整回答</p><pre><code>setTimeout(run, 0)</code></pre></div>`,
  )
  document.querySelector('button')!.setAttribute('data-new-input-control', 'stop')
  await vi.advanceTimersByTimeAsync(4000)
  expect(pane.inProgress).toBe(true)
  document.querySelector('button')!.removeAttribute('data-new-input-control')
  document
    .querySelector('.agent-chat__bubble__content')!
    .insertAdjacentHTML(
      'beforeend',
      '<div class="hyc-content-md hyc-content-md-done">最后的结论</div>',
    )
  await vi.advanceTimersByTimeAsync(4000)
  await sent
  expect(pane.reply?.stage).toBe('done')
  const other = {
    site: gpt,
    reply: { id: 'round', stage: 'done' as const, text: '另一份回答', question: '解释事件循环' },
  }
  const round = { id: 'round', question: '解释事件循环', sources: [site, gpt] }
  const review = reviewRound(round, [pane, other]).reviews!.get('gpt')!
  const prompt = compose('汇总', round, [pane, other])
  for (const text of [pane.reply!.text, review, prompt]) {
    expect(text).toMatch(/下面[\s\S]*完整回答[\s\S]*setTimeout[\s\S]*最后的结论/)
    expect(text).not.toContain('之前的答案')
  }
  expect(sendMessage.mock.calls.filter(([, cmd]) => cmd.action === 'send')).toHaveLength(1)
})

it('元宝追问首词停顿超过八秒时仍流式读取，等本轮工具栏就绪后交给总结', async () => {
  const { sendMessage } = await connect()
  const { Pane } = await import('../src/pane')
  const site = { ...builtin.find((s) => s.id === 'yuanbao')!, url: location.href }
  const pane = new Pane(site, true, false)
  pane.link.attach({ tabId: 1, documentId: 'yuanbao' })
  pane.mode = 'framed'
  const toolbar = `<div class="agent-chat__conv--ai__toolbar">
    <div class="agent-chat__toolbar"><div title="重新生成"></div>源</div>
    <div>推荐问题</div><div>下载元宝电脑版</div>
  </div>`
  document.body.innerHTML = `<main>
    <div class="agent-chat__bubble--human">首轮问题</div>
    <div class="agent-chat__bubble--ai">
      <div class="agent-chat__bubble__content">
        <div class="agent-chat__conv--ai__speech_show">
          <div class="hyc-content-md hyc-content-md-done">首轮回答</div>
        </div>${toolbar}
      </div>
    </div></main><textarea placeholder="提问"></textarea><button id="yuanbao-send-btn">发送</button>`
  document.querySelector('button')!.addEventListener('click', () => {
    document.querySelector('textarea')!.value = ''
    document.querySelector('main')!.insertAdjacentHTML(
      'beforeend',
      `
      <div class="agent-chat__bubble--human"><div class="agent-chat__bubble__content">追问</div></div>
      <div class="agent-chat__bubble--ai agent-chat__conv--ai--multiple">
        <div class="agent-chat__bubble__content" id="current">
          <div class="agent-chat__conv--ai__speech_show">
            <div class="agent-chat__speech-text--box">
              <div class="hyc-component-deep-search-agent">
                <div class="hyc-component-deep-search-agent__think__header-container">已处理</div>
                <div class="hyc-content-md hyc-content-md-done">
                  <div class="hyc-common-markdown hyc-common-markdown-style" id="body">
                    <div class="ybc-p">Google</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>`,
    )
  })
  vi.useFakeTimers()
  const sending = pane.send('second', '追问')
  await vi.advanceTimersByTimeAsync(12_000)
  expect(pane.reply).toMatchObject({ stage: 'generating', text: 'Google' })
  document.querySelector('#body')!.innerHTML = `
    <div class="ybc-p">Google <strong>完整解释</strong></div>
    <div class="hyc-common-markdown__table-wrapper">
      <div class="hyc-common-markdown__table-actions-sticky">复制表格</div>
      <table><tr><th>项目</th></tr><tr><td>示例</td></tr></table>
    </div>
    <ul><li><span class="ybc-li-component__dot-wp">∙</span>说明</li></ul>
    <blockquote>注意事项</blockquote><div class="ybc-p">最后一段</div>`
  await vi.advanceTimersByTimeAsync(4000)
  expect(pane.reply?.text).toContain('最后一段')
  expect(pane.inProgress).toBe(true)
  document.querySelector('#current')!.insertAdjacentHTML('beforeend', toolbar)
  await vi.advanceTimersByTimeAsync(4000)
  await sending
  expect(pane.reply?.stage).toBe('done')
  const prompt = compose('汇总', { id: 'second', question: '追问', sources: [site] }, [pane])
  for (const text of [pane.reply!.text, prompt]) {
    expect(text).toMatch(
      /Google[\s\S]*完整解释[\s\S]*\| 示例 \|[\s\S]*说明[\s\S]*注意事项[\s\S]*最后一段/,
    )
    expect(text).not.toMatch(/首轮|已处理|推荐问题|下载元宝|复制表格|∙/)
  }
  expect(sendMessage.mock.calls.filter(([, cmd]) => cmd.action === 'send')).toHaveLength(1)
})
