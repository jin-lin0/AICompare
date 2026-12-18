// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { blocker, editor, sendButton, snapshot, submit, fill } from '../src/browser/editor'
import { builtin } from '../src/model'

const site = (id: string) => builtin.find((s) => s.id === id)!
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(10, 10, 32, 30),
  )
})
afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})
describe('网页输入', () => {
  it('豆包原生输入框能触发更新，并只提交一次', async () => {
    document.body.innerHTML =
      '<textarea data-testid="chat_input_input"></textarea><button disabled data-testid="chat_input_send_button"></button>'
    const s = site('doubao')
    const field = editor(s)!
    const button = sendButton(s, field)!
    const click = vi.fn()
    button.addEventListener('click', click)
    field.addEventListener('input', () => button.removeAttribute('disabled'))
    await submit(s, field, '行一\n行二')
    expect((field as HTMLTextAreaElement).value).toBe('行一\n行二')
    expect(click).toHaveBeenCalledTimes(1)
  })
  it.each(['gpt', 'grok', 'doubao'])('%s 选择可见的富文本框并忽略隐藏控件', (id) => {
    document.body.innerHTML =
      '<div class="tiptap ProseMirror" contenteditable="true"></div><textarea aria-hidden="true" id="prompt-textarea"></textarea>'
    expect(editor(site(id))).toBe(document.querySelector('div'))
  })
  it('已有草稿时不覆盖、不点击', async () => {
    document.body.innerHTML = '<textarea id="chat-input">草稿</textarea>'
    const field = editor(site('deepseek')) as HTMLTextAreaElement
    await expect(fill(field, '另一个问题', site('deepseek'))).rejects.toThrow('草稿')
    expect(field.value).toBe('草稿')
  })
  it('生成过程中拒绝新的输入', async () => {
    document.body.innerHTML = '<textarea></textarea><button data-testid="stop-button"></button>'
    await expect(
      fill(document.querySelector('textarea')!, '第二问', site('deepseek')),
    ).rejects.toThrow('正在生成')
  })
  it('指定的自定义选择器失效时不改填其他表单', () => {
    document.body.innerHTML = '<textarea></textarea><div class="markdown">其他文字</div>'
    const custom = {
      id: 'custom',
      name: '测试',
      url: 'https://site.test/',
      input: '.chat',
      answer: '.answer',
    }
    expect(editor(custom)).toBeUndefined()
    expect(snapshot(custom).text).toBe('')
  })
})
describe('提取回答', () => {
  it('取最近一条，保留代码，过滤操作按钮、思考区和用户消息', () => {
    document.body.innerHTML =
      '<div class="ds-markdown">old</div><div class="ds-assistant-message-main-content"><div class="ds-think-content">draft</div><div class="ds-markdown"><p>final</p><button>copy</button><pre><code>const x = 1</code></pre></div></div><section data-role="user"><div class="ds-markdown">question</div></section>'
    const result = snapshot(site('deepseek'))
    expect(result.count).toBe(2)
    expect(result.text).toContain('final')
    expect(result.text).toContain('const x = 1')
    expect(result.text).not.toMatch(/old|draft|question|copy/)
  })
  it('豆包回答表格转换成 Markdown', () => {
    document.body.innerHTML =
      '<div class="md-box-root"><table><tr><th>标题</th></tr><tr><td>内容</td></tr></table></div>'
    expect(snapshot(site('doubao')).text).toContain('| 标题 |\n| --- |\n| 内容 |')
  })
})

it('同一条回答里的多个段落一起提取，其他轮次不参与', () => {
  document.body.innerHTML =
    '<div data-message-id="1"><div class="md-box-root">上一轮</div></div><div data-message-id="2"><div class="md-box-root">第一段</div><div class="md-box-root">第二段</div></div>'
  expect(snapshot(site('doubao')).text).toBe('第一段\n\n第二段')
})

describe('豆包输入框切换', () => {
  const doubao = site('doubao')
  const text = '第一行\n第二行'
  let input: HTMLTextAreaElement
  let button: HTMLButtonElement
  let clicks: string[]

  beforeEach(() => {
    vi.useFakeTimers()
    document.body.innerHTML =
      '<main><textarea data-testid="chat_input_input"></textarea><button data-testid="chat_input_send_button">发送</button></main>'
    input = document.querySelector('textarea')!
    button = document.querySelector('button')!
    clicks = []
    button.addEventListener('click', () => {
      const el = editor(doubao)!
      clicks.push(el instanceof HTMLTextAreaElement ? el.value : el.textContent!)
    })
  })
  afterEach(() => vi.useRealTimers())

  function swap(value = '') {
    const rich = document.createElement('div')
    rich.setAttribute('contenteditable', 'true')
    rich.className = 'tiptap ProseMirror'
    // Simulate ProseMirror's pre-wrap rendering. happy-dom strips single newlines.
    vi.spyOn(rich, 'innerText', 'get').mockImplementation(() => rich.textContent ?? '')
    rich.textContent = value
    rich.addEventListener('paste', (event) => {
      event.preventDefault()
      rich.textContent += event.clipboardData!.getData('text/plain')
    })
    input.replaceWith(rich)
    return rich
  }
  it('获得焦点时旧节点被替换，写入新编辑器并等待按钮就绪', async () => {
    input.addEventListener('focus', () => swap(), { once: true })
    button.disabled = true
    const pending = submit(doubao, input, text)
    await vi.advanceTimersByTimeAsync(1100)
    expect(clicks).toEqual([])
    button.disabled = false
    await vi.advanceTimersByTimeAsync(400)
    await pending
    expect(clicks).toEqual([text])
  })
  it('写入后旧节点消失，新节点没有保留文字时重新填写', async () => {
    input.addEventListener('input', () => setTimeout(() => swap(), 35), { once: true })
    const pending = submit(doubao, input, text)
    await vi.advanceTimersByTimeAsync(2400)
    await pending
    expect(clicks).toEqual([text])
  })
  it('新编辑器已带入原问题时不重复追加', async () => {
    input.addEventListener('input', () => swap('第一行\n\n第二行'), { once: true })
    const pending = submit(doubao, input, text)
    await vi.advanceTimersByTimeAsync(2200)
    await pending
    expect(clicks).toEqual(['第一行\n\n第二行'])
  })
  it('清空重绘后只补写一次', async () => {
    const changes = vi.fn()
    input.addEventListener('input', changes)
    input.addEventListener(
      'input',
      () => {
        input.value = ''
      },
      { once: true },
    )
    const pending = submit(doubao, input, text)
    await vi.advanceTimersByTimeAsync(2300)
    await pending
    expect(changes).toHaveBeenCalledTimes(2)
    expect(clicks).toEqual([text])
  })
  it('焦点变化后遇到草稿时保留原文，不发送', async () => {
    input.addEventListener('focus', () => swap('草稿'), { once: true })
    const pending = expect(submit(doubao, input, text)).rejects.toThrow('草稿')
    await vi.advanceTimersByTimeAsync(1000)
    await pending
    expect(editor(doubao)?.innerText).toBe('草稿')
    expect(clicks).toEqual([])
  })
  it('遇到遮挡对话框时不尝试给其他表单填入问题', async () => {
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div role="dialog"><textarea placeholder="反馈"></textarea></div>',
    )
    input.closest('main')!.setAttribute('aria-hidden', 'true')
    expect(editor(doubao)).toBeUndefined()
    const pending = expect(submit(doubao, input, text)).rejects.toThrow('弹窗')
    await vi.advanceTimersByTimeAsync(250)
    await pending
    expect(document.querySelector('div textarea')?.textContent).toBe('')
    expect(clicks).toEqual([])
  })
})

it('DeepSeek 备用消息结构不会把用户消息和思考内容作为答案', () => {
  document.body.innerHTML = '<div class="ds-chat-message ds-user-message">用户提问</div>'
  expect(snapshot(site('deepseek')).text).toBe('')
  document.body.insertAdjacentHTML(
    'beforeend',
    '<div class="ds-chat-message"><section class="ds-think-content">推理中</section><p>完整答案</p></div>',
  )
  expect(snapshot(site('deepseek')).text).toBe('完整答案')
})

describe('更多网站的聊天控件', () => {
  it.each([
    [
      'qwen',
      '<div contenteditable="true" data-slate-editor="true"></div>',
      'data-session-switch-target="send-query"',
    ],
    ['gpt', '<div contenteditable="true" id="prompt-textarea"></div>', 'data-testid="send-button"'],
    ['grok', '<textarea aria-label="向 Grok 提任何问题"></textarea>', 'data-testid="chat-submit"'],
    [
      'claude',
      '<div contenteditable="true" data-testid="chat-input"></div>',
      'data-testid="send-message"',
    ],
    [
      'gemini',
      '<div class="ql-editor" role="textbox" contenteditable="true"></div>',
      'class="send-button"',
    ],
    [
      'zhipu',
      '<div class="chat-sender"><textarea class="el-textarea__inner"></textarea></div>',
      'class="send-button"',
    ],
    [
      'metaso',
      '<textarea class="search-consult-textarea"></textarea>',
      'class="send-arrow-button"',
    ],
    ['wenxin', '<textarea id="chat-textarea"></textarea>', 'id="ci-submit-button-ai"'],
  ])('%s 使用聊天框和正确按钮，跳过反馈表单', (id, html, attrs) => {
    document.body.innerHTML =
      '<main>' +
      html +
      '<button ' +
      attrs +
      '></button></main><aside><textarea placeholder="反馈"></textarea></aside>'
    const node = editor(site(id))
    expect(node).toBe(document.querySelector('main textarea,main [contenteditable=true]'))
    expect(sendButton(site(id), node!)).toBe(document.querySelector('main button'))
    document.querySelector('main')!.remove()
    expect(editor(site(id))).toBeUndefined()
  })
  it('千问的营销弹窗阻止自动填写，关闭后再用原聊天框', () => {
    document.body.innerHTML =
      '<main aria-hidden="true"><div data-slate-editor="true" contenteditable="true"></div></main><div role="dialog">会员优惠</div>'
    expect(blocker(site('qwen'))).toContain('弹窗')
    document.querySelector('main')!.removeAttribute('aria-hidden')
    expect(blocker(site('qwen'))).toBeUndefined()
  })
  it('官网验证页需要用户手动完成', () => {
    document.body.innerHTML = '<div id="challenge-running"></div>'
    expect(blocker(site('claude'))).toContain('验证')
    expect(blocker(site('gpt'))).toContain('验证')
  })
})

it('Gemini 官网故障与聊天内容区分处理', () => {
  document.body.innerHTML = '<div role="alert">Gemini 开小差了，请稍后再试</div>'
  expect(blocker(site('gemini'))).toContain('开小差')
  document.body.innerHTML =
    '<model-response>Gemini 开小差了</model-response><rich-textarea><div contenteditable="true"></div></rich-textarea>'
  expect(blocker(site('gemini'))).toBeUndefined()
})
it('智谱会话的输入框不依赖动态类名，忽略其他表单', () => {
  document.body.innerHTML =
    '<div class="chat-sender"><textarea></textarea></div><textarea placeholder="反馈"></textarea>'
  expect(editor(site('zhipu'))).toBe(document.querySelector('.chat-sender textarea'))
})

describe('ChatGPT 的编辑器与发送按钮', () => {
  const gpt = site('gpt')
  const text = '第一行\n第二行'
  beforeEach(() => {
    vi.useFakeTimers()
    document.body.innerHTML =
      '<form><div class="ProseMirror" id="prompt-textarea" contenteditable="true"></div><button id="composer-submit-button" type="button" aria-label="启动语音模式"></button></form><aside><button data-testid="send-button">反馈</button></aside>'
  })
  afterEach(() => vi.useRealTimers())

  it('相同的多行草稿直接发送，等语音按钮切换并可用后只点一次', async () => {
    const field = editor(gpt)!
    vi.spyOn(field, 'innerText', 'get').mockReturnValue('第一行\n\n第二行\u200b')
    const paste = vi.fn()
    field.addEventListener('paste', paste)
    const button = document.querySelector('form button') as HTMLButtonElement
    const click = vi.fn()
    button.addEventListener('click', click)
    expect(sendButton(gpt, field)).toBeUndefined()
    const pending = submit(gpt, field, text)
    await vi.advanceTimersByTimeAsync(2600)
    button.setAttribute('aria-label', '发送提示')
    button.disabled = true
    await vi.advanceTimersByTimeAsync(500)
    expect(click).not.toHaveBeenCalled()
    button.disabled = false
    await vi.advanceTimersByTimeAsync(1000)
    await pending
    expect(click).toHaveBeenCalledTimes(1)
    expect(paste).not.toHaveBeenCalled()
  })

  it('输入框重建后重新定位，保护不同的草稿', async () => {
    const initial = editor(gpt)!
    const replacement = document.createElement('textarea')
    replacement.id = 'prompt-textarea'
    replacement.value = '之前写的内容'
    initial.addEventListener('focus', () => initial.replaceWith(replacement))
    const pending = expect(submit(gpt, initial, text)).rejects.toThrow('草稿')
    await vi.advanceTimersByTimeAsync(1000)
    await pending
    expect(replacement.value).toBe('之前写的内容')
  })

  it('等待时草稿被修改，不能点发送', async () => {
    const field = editor(gpt)!
    field.textContent = '原文'
    const pending = expect(submit(gpt, field, '原文')).rejects.toThrow('发生变化')
    await vi.advanceTimersByTimeAsync(700)
    field.textContent = '修改后'
    await vi.advanceTimersByTimeAsync(300)
    await pending
  })
})

describe('元宝多块回答', () => {
  const yuanbao = site('yuanbao')
  it('同一条气泡合并段落、代码和表格，跳过推理、上一轮、提问及工具栏', () => {
    document.body.innerHTML = `
      <section class="agent-chat__bubble--ai"><div class="hyc-content-md">上一轮旧答案</div></section>
      <section class="agent-chat__bubble--human"><div class="hyc-content-md">用户提问</div></section>
      <section class="agent-chat__bubble--ai">
        <div class="agent-chat__bubble__content">
          <div class="hyc-component-reasoner__think"><div class="hyc-content-md">内部推理</div></div>
          <div class="hyc-content-md hyc-content-md-done"><div class="hyc-common-markdown-style">完整结论</div></div>
          <pre><code>const ms = 25</code></pre>
          <div class="hyc-common-markdown"><table><tr><th>列名</th></tr><tr><td>表中数据</td></tr></table></div>
          <div class="hyc-content-md hyc-content-md-done">下面</div>
        </div>
        <div class="agent-chat__bubble__suffix">复制分享</div>
      </section>
      <div hidden class="agent-chat__bubble--ai"><div class="hyc-content-md">隐藏答案</div></div>`
    const reply = snapshot(yuanbao)
    expect(reply.text).toMatch(/完整结论[\s\S]*const ms = 25[\s\S]*表中数据[\s\S]*下面/)
    expect(reply.text.match(/完整结论/g)).toHaveLength(1)
    expect(reply.text).not.toMatch(/旧答案|内部推理|用户提问|复制分享|隐藏答案/)
    expect(reply.complete).toBe(true)
  })
  it('没有内层正文容器时也保留混排的普通段落和 Markdown 块', () => {
    document.body.innerHTML =
      '<section class="agent-chat__bubble--ai"><div class="hyc-content-md">下面</div><p>第二段</p><pre><code>const x = 1</code></pre><p>结论</p></section>'
    expect(snapshot(yuanbao).text).toMatch(/下面[\s\S]*第二段[\s\S]*const x = 1[\s\S]*结论/)
  })
  it('第二轮问题已出现但新答案还没有出现时，不返回之前的答案或问题本身', () => {
    document.body.innerHTML =
      '<div class="agent-chat__bubble--ai"><div class="hyc-content-md">旧回答</div></div><div class="agent-chat__bubble--human"><div class="hyc-content-md">新问题</div></div>'
    expect(snapshot(yuanbao)).toMatchObject({ text: '', waiting: true })
  })
  it('最后一块仍在生成时，前一个完成标记不能结束整轮', () => {
    document.body.innerHTML =
      '<div class="agent-chat__bubble--ai"><div class="hyc-content-md hyc-content-md-done">开头</div><div class="hyc-content-md">正文<span class="hyc-content-md__waiting">加载进度</span></div></div>'
    expect(snapshot(yuanbao)).toMatchObject({
      waiting: true,
      complete: false,
      text: '开头\n\n正文',
    })
  })
})

it('元宝用当前气泡的操作栏确认真实短回答，已隐藏的旧版本和推荐问题不算正文', () => {
  const yuanbao = site('yuanbao')
  document.body.innerHTML = `
    <div class="agent-chat__bubble--human"><div class="agent-chat__bubble__content">只答一个词</div><div>复制</div></div>
    <div class="agent-chat__bubble--ai">
      <div class="agent-chat__bubble__content">
        <div class="agent-chat__conv--ai__speech_hide">旧的回答版本</div>
        <div class="agent-chat__conv--ai__speech_show">
          <div class="hyc-content-md hyc-content-md-done">Google</div>
        </div>
        <div class="agent-chat__conv--ai__toolbar">
          <div class="agent-chat__question-toolbar__copy-wrapper"></div>推荐问题
        </div>
      </div>
    </div>`
  expect(snapshot(yuanbao)).toMatchObject({
    user: '只答一个词',
    text: 'Google',
    complete: true,
    waiting: false,
  })
  document.querySelector('.hyc-content-md')!.classList.remove('hyc-content-md-done')
  expect(snapshot(yuanbao)).toMatchObject({ text: 'Google', complete: false, waiting: true })
  document.querySelector('.agent-chat__conv--ai__toolbar')!.remove()
  document.querySelector('.hyc-content-md')!.classList.add('finished')
  expect(snapshot({ ...yuanbao, complete: '.finished' })).toMatchObject({
    text: 'Google',
    complete: true,
    waiting: false,
  })
})
