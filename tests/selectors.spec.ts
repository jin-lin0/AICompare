// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { builtin, configuredSites, preferences, saveSelectors, type Site } from '../src/model'
import { defaultsFor, keysFor, validateSelectors } from '../src/selectors'
import { busy, editor, sendButton, snapshot } from '../src/browser/editor'
import { hasReply } from '../src/browser/turn'

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(1, 1, 32, 32),
  )
})
afterEach(() => {
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

describe('网站选择器', () => {
  it.each(builtin.map((s) => [s.name, s.id]))(
    '%s 可以单独更换输入、发送、回答和停止选择器',
    (_, id) => {
      const prefs = preferences()
      for (const css of Object.values(defaultsFor(id))) {
        expect(() => document.querySelectorAll(css)).not.toThrow()
      }
      const rules = { input: '#custom-box', send: '#post', answer: '.bot', stop: '.working' }
      saveSelectors(prefs, id, validateSelectors(id, rules))
      const loaded = preferences(JSON.parse(JSON.stringify(prefs)))
      const site = configuredSites(loaded).find((s) => s.id === id)!
      expect(site).toMatchObject(rules)
      expect(site.defaults).toMatchObject({
        input: expect.any(String),
        send: expect.any(String),
        answer: expect.any(String),
        stop: expect.any(String),
      })
      document.body.innerHTML =
        '<main><textarea id="custom-box"></textarea><button id="post">发送</button><div class="bot">第一条</div><div class="bot">第二条</div><div class="markdown">错误内容</div><div class="working"></div></main>'
      const field = editor(site)!
      expect(field.id).toBe('custom-box')
      expect(sendButton(site, field)?.id).toBe('post')
      expect(snapshot(site).text).toBe('第二条')
      expect(busy(site)).toBe(true)
      expect(builtin.find((s) => s.id === id)?.input).toBeUndefined()
      expect(configuredSites(prefs).filter((s) => s.input)).toHaveLength(1)
      saveSelectors(prefs, id, {})
      expect(prefs.builtinRules).toEqual({})
      expect(configuredSites(prefs)).toEqual(builtin)
    },
  )
  it('默认选择器不会写入用户覆盖项，单字段恢复不影响其他字段', () => {
    const draft = { ...defaultsFor('gpt'), input: '  .new-input  ', send: '  ' }
    expect(validateSelectors('gpt', draft)).toEqual({ input: '.new-input' })
    expect(validateSelectors('gpt', defaultsFor('gpt'))).toEqual({})
    expect(() => validateSelectors('gpt', { content: 'div[' })).toThrow('回答正文')
    expect(keysFor('gpt')).toContain('content')
    expect(keysFor('grok')).toContain('question')
  })
  it('保留自定义网站信息和原有规则，恢复后不存入默认值', () => {
    const site = { id: 'custom', name: '自定义', url: 'https://example.org/', input: '#existing' }
    const prefs = preferences({ sites: [site] })
    expect(configuredSites(prefs).at(-1)?.input).toBe('#existing')
    saveSelectors(prefs, site.id, { ...validateSelectors(site.id, site), send: '.new' })
    expect(prefs.sites).toEqual([{ ...site, send: '.new' }])
    saveSelectors(prefs, site.id, {})
    expect(prefs.sites).toEqual([{ id: site.id, name: site.name, url: site.url }])
  })
  it.each(['gpt', 'grok', 'yuanbao'])('%s 仍按本轮用户问题提取正文，处理生成和结束状态', (id) => {
    const site: Site = {
      ...builtin.find((s) => s.id === id)!,
      question: '.visitor',
      answer: '.response',
      content: '.response .reply',
      streaming: '.typing',
      complete: '.finished',
    }
    document.body.innerHTML =
      '<main><div class="response"><div class="reply">旧回答</div></div><div class="visitor">当前问题</div><section class="response typing"><div>其他内容</div><div class="reply">新回答</div><button>复制</button></section></main>'
    const current = snapshot(site)
    expect(current).toMatchObject({ text: '新回答', user: '当前问题', waiting: true })
    expect(hasReply({ count: 0, text: '' }, current, '其他问题')).toBe(false)
    document.querySelector('.typing')!.classList.add('finished')
    expect(snapshot(site)).toMatchObject({ waiting: false, complete: true })
    expect(snapshot({ ...site, answer: '.missing' }).text).toBe('')
    expect(snapshot({ ...site, question: '.missing' }).text).toBe('')
    expect(snapshot({ ...site, content: '.missing' }).text).toBe('')
  })
  it('自定义发送选择器未匹配时不点击默认按钮，ChatGPT 语音按钮仍不可发送', () => {
    document.body.innerHTML =
      '<form><textarea id="prompt-textarea"></textarea><button data-testid="send-button">发送</button><button class="custom" aria-label="语音"></button></form>'
    const site = { ...builtin.find((s) => s.id === 'gpt')!, send: '.missing' }
    const field = editor(site)!
    expect(sendButton(site, field)).toBeUndefined()
    expect(sendButton({ ...site, send: '.custom' }, field)).toBeUndefined()
  })
})
