// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { editor, sendButton, snapshot, submit, fill } from '../src/browser/editor'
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
    await expect(fill(field, '另一个问题')).rejects.toThrow('草稿')
    expect(field.value).toBe('草稿')
  })
  it('生成过程中拒绝新的输入', async () => {
    document.body.innerHTML = '<textarea></textarea><button data-testid="stop-button"></button>'
    await expect(fill(document.querySelector('textarea')!, '第二问')).rejects.toThrow('正在生成')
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
