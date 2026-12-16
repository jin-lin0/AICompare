// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { builtin } from '../src/model'
import { snapshot } from '../src/browser/editor'
import { hasReply } from '../src/browser/turn'

const gpt = builtin.find((s) => s.id === 'gpt')!
const grok = builtin.find((s) => s.id === 'grok')!
const question = '你好 现在是几号'
afterEach(() => document.body.replaceChildren())

it('ChatGPT 在新版对话中找到用户问题后面的正文，排除工具栏和历史消息', () => {
  document.body.innerHTML = `<main>
 <div data-turn-key="a"><div data-content-search-unit-key="a:0:assistant">历史回答</div></div>
 <div data-turn-key="b"><div data-content-search-unit-key="b:0:user"><div data-user-message-bubble="true">${question}</div></div></div>
 </main>`
  const empty = snapshot(gpt)
  expect(empty.text).toBe('')
  document
    .querySelector('[data-turn-key=b]')!
    .insertAdjacentHTML(
      'beforeend',
      '<div data-content-search-unit-key="b:1:assistant"><div class="sr-only">ChatGPT 说</div><p>今天是周三</p><pre><code>let date = 16</code></pre><div role="toolbar">复制</div></div>',
    )
  const current = snapshot(gpt)
  expect(current.user).toBe(question)
  expect(current.text).toContain('今天是周三')
  expect(current.text).toContain('let date = 16')
  expect(current.text).not.toMatch(/历史|你好|复制|ChatGPT/)
  expect(hasReply(empty, current, question)).toBe(true)
  expect(hasReply(empty, current, '其他问题')).toBe(false)
})

it('旧版 ChatGPT 的一条回答中保留所有正文块并移除思考区', () => {
  document.body.innerHTML =
    '<article data-turn="user"><h5 class="sr-only">你说</h5><div data-message-author-role="user">问题</div></article><article data-turn="assistant"><div data-message-author-role="assistant"><div data-testid="thinking"><p class="markdown">推理</p></div><div class="markdown">内容一</div><div class="markdown">内容二</div></div></article>'
  const current = snapshot(gpt)
  expect(current.user).toBe('问题')
  expect(current.text).toBe('内容一\n\n内容二')
})

it('虚拟滚动移除旧消息后，即使答案相同也能识别本轮', () => {
  document.body.innerHTML =
    '<div data-turn-key="1"><div data-turn="assistant">相同的答案</div></div><div data-turn-key="2"><div data-turn="assistant">相同的答案</div></div>'
  const before = snapshot(gpt)
  expect(hasReply(before, before, '问题')).toBe(false)
  document.body.innerHTML =
    '<div data-turn-key="3"><div data-turn="user">问题</div><div data-turn="assistant">相同的答案</div></div>'
  const after = snapshot(gpt)
  expect(after.count).toBeLessThan(before.count)
  expect(hasReply(before, after, '问题')).toBe(true)
})

it.each(['重新连接...', '正在重新连接…', 'Reconnecting…', '正在思考…'])(
  'Grok 将 %s 视为等待状态，真实正文随后可读',
  (status) => {
    document.body.innerHTML = `<main><div data-testid="assistant-message"><div class="response-content-markdown">上条回答</div></div>
 <div id="last-reply-container"><div data-testid="user-message"><div class="response-content-markdown">${question}</div></div>
 <div data-testid="assistant-message"><h3>Grok</h3><p>${status}</p></div></div></main>`
    const empty = snapshot(grok)
    expect(empty).toMatchObject({ text: '', waiting: true, user: question })
    document.querySelector('#last-reply-container [data-testid=assistant-message]')!.innerHTML =
      '<div class="response-content-markdown">真实正文</div><button>复制</button>'
    document
      .querySelector('main')!
      .insertAdjacentHTML(
        'beforeend',
        '<div class="markdown-body"><h3>Grok</h3><p>重新连接...</p></div>',
      )
    const answer = snapshot(grok)
    expect(answer).toMatchObject({ text: '真实正文', waiting: false })
    expect(hasReply(empty, answer, question)).toBe(true)
  },
)

it('Grok 不能误读提问、旧回答或页面状态', () => {
  document.body.innerHTML =
    '<main><div class="response-content-markdown">旧回答</div><div class="message-bubble" aria-label="You"><div class="response-content-markdown">这是问题</div></div><div class="markdown-body"><strong>Grok</strong><div>重新连接...</div></div></main>'
  expect(snapshot(grok).text).toBe('')
  document
    .querySelector('main')!
    .insertAdjacentHTML(
      'beforeend',
      '<div class="message-bubble" aria-label="Grok"><div class="response-content-markdown"><p>请检查网络后重新连接。</p></div></div>',
    )
  expect(snapshot(grok).text).toBe('请检查网络后重新连接。')
})

it('ChatGPT 将多行问题渲染为段落和换行符后仍能核对本轮', () => {
  document.body.innerHTML =
    '<section data-turn-key="new"><div data-user-message-bubble="true"><p>第一行<br>第二行</p><p>第三行</p></div><div data-content-search-unit-key="turn:0:assistant">多行问题的回答</div></section>'
  const current = snapshot(gpt)
  expect(hasReply({ count: 0, text: '' }, current, '第一行\n第二行\n第三行')).toBe(true)
  expect(hasReply({ count: 0, text: '' }, current, '第一行第二行第三行')).toBe(false)
})

it('Grok 页面状态残留时仍可读到正文，不会混入提示', () => {
  document.body.innerHTML =
    '<div data-testid="assistant-message"><span role="status">重新连接...</span><div class="response-content-markdown"><p>完整回答</p></div></div>'
  expect(snapshot(grok)).toMatchObject({ text: '完整回答', waiting: false })
})

it('Grok 没有角色标记的页面优先读取消息正文，忽略页面末尾重连横幅', () => {
  document.body.innerHTML =
    '<main><div class="response-content-markdown">真实回答</div><div class="markdown-body"><h3>Grok</h3><p>重新连接...</p></div></main>'
  expect(snapshot(grok)).toMatchObject({ text: '真实回答', waiting: false })
})

describe('ChatGPT 的对话正文', () => {
  it.each(['assistant', 'a'])('识别新版消息标记 %s 与没有 markdown 类的正文', (role) => {
    document.body.innerHTML = `<main><section data-turn-key="new">
      <div data-chatgpt-search-unit-key="new:0:user">
        <h4 data-conversation-role="user">你说：</h4>
        <div data-user-message-bubble="true">测试问题</div>
        <button>复制</button>
      </div>
      <div data-chatgpt-search-unit-key="new:2:${role}" data-chatgpt-search-message-ids="answer-1">
        <h4 data-conversation-role="assistant">ChatGPT 说：</h4>
        <div data-markdown-text-style="assistant-message"><p>真正的正文</p></div>
        <div>回答操作菜单</div>
      </div>
    </section></main>`
    const current = snapshot(gpt)
    expect(current).toMatchObject({ user: '测试问题', text: '真正的正文', waiting: false })
    expect(hasReply({ count: 0, text: '' }, current, '测试问题')).toBe(true)
  })

  it('只有说话人标题和新正文时，跳过隐藏的旧回答与等待提示', () => {
    document.body.innerHTML = `<main>
      <div hidden data-message-author-role="assistant">旧回答</div>
      <div data-user-message-bubble="true">新问题</div>
      <h4 data-conversation-role="assistant">ChatGPT 说：</h4>
      <div data-markdown-text-style="assistant-message">只有正文</div>
      <aside><div data-markdown-text-style="assistant-message">侧栏</div></aside>
    </main>`
    expect(snapshot(gpt).text).toBe('只有正文')
  })

  it('回答已结束时忽略页面残留的忙碌样式，不收录辅助标题和复制按钮', () => {
    document.body.innerHTML = `<main><section data-talvt-turn-state="complete" data-turn-key="turn">
      <div data-turn="user"><h4 data-conversation-role="user">你说：</h4><div>问题文字</div></div>
      <div data-turn="assistant"><h4 data-conversation-role="assistant">ChatGPT 说：</h4>
        <div class="result-streaming" data-markdown-text-style="assistant-message">最终答案</div>
      </div><button data-testid="copy-turn-action-button">复制</button>
    </section></main>`
    expect(snapshot(gpt)).toMatchObject({ user: '问题文字', text: '最终答案', waiting: false })
  })
})
