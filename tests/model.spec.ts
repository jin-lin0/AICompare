import { describe, expect, it } from 'vitest'
import {
  builtin,
  compose,
  defaultPrompt,
  normalizeUrl,
  preferences,
  type Exchange,
  type Preferences,
  type Source,
} from '../src/model'
const sources = builtin.slice(0, 2)
const round = { id: 'now', question: '为什么？', sources }
function completed(): Source[] {
  return sources.map((site, index) => ({
    site,
    reply: { id: round.id, stage: 'done', question: round.question, text: 'answer ' + index },
  }))
}
describe('回答总结', () => {
  it('按发送顺序保留所有回答、问题和提示词，排除未选择的网站', () => {
    const items = completed().reverse()
    const other = { ...items[0], site: builtin[2] }
    const prompt = compose('对照论据', round, [...items, other])
    expect(prompt.startsWith('对照论据')).toBe(true)
    expect(prompt).toContain(round.question)
    expect(prompt).not.toContain(other.site.name)
    const answers = JSON.parse(prompt.slice(prompt.indexOf('[\n')))
    expect(answers).toEqual([
      { 网站: 'DeepSeek', 回答: 'answer 0' },
      { 网站: '豆包', 回答: 'answer 1' },
    ])
  })
  it.each<Partial<Exchange>>([
    { id: 'previous' },
    { text: '  ' },
    { stage: 'failed' },
    { stage: 'generating' },
    { stage: 'waiting' },
  ])('拒绝上一轮和不完整的回答 %o', (patch) => {
    const items = completed()
    Object.assign(items[0].reply!, patch)
    expect(() => compose('', round, items)).toThrow('DeepSeek')
  })
  it('网站缺失时不默默省略', () => {
    expect(() => compose('test', round, completed().slice(1))).toThrow('DeepSeek')
    expect(() => compose('', { ...round, sources: [] }, [])).toThrow()
  })
  it('回答内的代码、引号和分隔符保持在单一数据字段内', () => {
    const items = completed()
    const text = '标题\n\n```js\nlet a="}"\n```'
    items[0].reply!.text = text
    const prompt = compose(' ', round, items)
    expect(prompt).toContain(defaultPrompt)
    expect(prompt).toContain(JSON.stringify(text))
  })
})
describe('网站管理', () => {
  it('清理失效选项，保留顺序和用户设置', () => {
    const prefs = preferences({
      active: ['kimi', 'invalid', 'doubao', 'kimi'],
      target: 'invalid',
      auto: true,
    })
    expect(prefs.active).toEqual(['kimi', 'doubao'])
    expect(prefs.target).toBe('deepseek')
    expect(prefs.auto).toBe(true)
    expect(preferences().auto).toBe(false)
  })
  it.each([
    'http://site.test',
    'https://*.site.test',
    'javascript:alert(1)',
    'https://user:pass@site.test',
    'https://site.test:8443',
    'data:text/html,test',
    'bad',
  ])('拒绝无效地址 %s', (url) => {
    expect(() => normalizeUrl(url)).toThrow()
  })
  it('保留自定义会话入口', () =>
    expect(normalizeUrl(' https://example.org/new?mode=chat ')).toBe(
      'https://example.org/new?mode=chat',
    ))
})

it('默认模式是内嵌官网，也可以选阅读模式', () => {
  expect(preferences().startup).toBe('embed')
  expect(preferences({ startup: 'read' }).startup).toBe('read')
  expect(preferences({ startup: 'unknown' as Preferences['startup'] }).startup).toBe('embed')
})

it('沿用旧版的内嵌与阅读开关', () => {
  expect(preferences({ embedByDefault: false }).startup).toBe('read')
  expect(preferences({ readByDefault: true }).startup).toBe('read')
  expect(preferences({ embedByDefault: true, readByDefault: false }).startup).toBe('embed')
})

it('统一新建默认不再确认，可以在通用设置中启用', () => {
  expect(preferences().confirmReset).toBe(false)
  expect(preferences({ confirmReset: true }).confirmReset).toBe(true)
})

it('工具栏默认固定，可以改为悬停显示', () => {
  expect(preferences().toolbar).toBe('fixed')
  expect(preferences({ toolbar: 'auto' }).toolbar).toBe('auto')
  expect(preferences({ toolbar: 'unknown' as Preferences['toolbar'] }).toolbar).toBe('fixed')
})

it('面板全屏默认整屏，可以切换为网页全屏', () => {
  expect(preferences().panelFullscreen).toBe('screen')
  expect(preferences({ panelFullscreen: 'page' }).panelFullscreen).toBe('page')
  expect(
    preferences({ panelFullscreen: 'unknown' as Preferences['panelFullscreen'] }).panelFullscreen,
  ).toBe('screen')
})

it('面板尺寸默认等分，只保留合法的比例', () => {
  expect(preferences().weights).toEqual({})
  expect(preferences({ weights: { kimi: 1.6 } }).weights).toEqual({ kimi: 1.6 })
  expect(
    preferences({
      weights: { kimi: 0, gemini: 12, zhipu: -1, deepseek: 0.3 },
    }).weights,
  ).toEqual({ deepseek: 0.3 })
})

it('面板最小尺寸默认 240，限制在 160 到 600', () => {
  expect(preferences().minPane).toBe(240)
  expect(preferences({ minPane: 320 }).minPane).toBe(320)
  expect(preferences({ minPane: 20 }).minPane).toBe(160)
  expect(preferences({ minPane: 9999 }).minPane).toBe(600)
  expect(preferences({ minPane: Number.NaN }).minPane).toBe(240)
})

it('输入框默认显示，可以隐藏', () => {
  expect(preferences().hideComposer).toBe(false)
  expect(preferences({ hideComposer: true }).hideComposer).toBe(true)
  expect(preferences({ hideComposer: 'yes' as unknown as boolean }).hideComposer).toBe(false)
})

it('保存网站顺序和总结面板位置', () => {
  const { active, fusionPosition } = preferences({
    active: ['zhipu', 'gemini', 'kimi'],
    fusionPosition: 0,
  })
  expect(active).toEqual(['zhipu', 'gemini', 'kimi'])
  expect(fusionPosition).toBe(0)
})

it('回答无更新超时默认为 5 分钟，只接受 1 到 30 的整数', () => {
  expect(preferences().replyTimeoutMinutes).toBe(5)
  for (const minutes of [1, 7, 30]) {
    expect(preferences({ replyTimeoutMinutes: minutes }).replyTimeoutMinutes).toBe(minutes)
  }
  for (const minutes of [0, -1, 31, 1.3, NaN, Infinity, '10', null]) {
    expect(preferences({ replyTimeoutMinutes: minutes as number }).replyTimeoutMinutes).toBe(5)
  }
})
