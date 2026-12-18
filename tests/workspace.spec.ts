// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { createApp, nextTick, type App } from 'vue'
import Workspace from '../src/App.vue'
import { Pane } from '../src/pane'
import { requestAccess } from '../src/browser/link'
import { type Preferences } from '../src/model'

const stopListening = vi.fn()
const frameListener = vi.fn((_codes: string[], _handler: (code: string) => void) => stopListening)
vi.mock('../src/browser/link', () => ({
  requestAccess: vi.fn(),
  access: async () => true,
  BrowserLink: class {
    listenShortcuts = frameListener
    connected = true
    frameDocumentId?: string
    dispose() {}
    async openTab() {}
    async waitReady() {}
    async request() {}
  },
}))
let app: App
const calls: { site: string; prompt: string; summary: boolean }[] = []
const save = vi.fn(async (_: { preferences: Preferences }) => undefined)
const flush = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0))
  await nextTick()
}
const field = () => document.querySelector<HTMLTextAreaElement>('.question-input textarea')!
async function mount(saved: Partial<Preferences> = {}, framed = false) {
  vi.stubGlobal('chrome', {
    storage: { local: { get: async () => ({ preferences: saved }), set: save } },
    windows: { onBoundsChanged: { addListener: vi.fn(), removeListener: vi.fn() } },
  })
  vi.stubGlobal(
    'confirm',
    vi.fn(() => true),
  )
  if (!HTMLElement.prototype.hidePopover) HTMLElement.prototype.hidePopover = () => {}
  if (framed) vi.spyOn(Pane.prototype, 'onLoad').mockResolvedValue()
  vi.spyOn(Pane.prototype, 'init').mockImplementation(async function (this: Pane) {
    this.mode = framed ? 'framed' : 'reader'
    if (framed) {
      this.frameUrl = 'about:blank'
      Object.assign(this.link, { frameDocumentId: this.key })
    }
  })
  vi.spyOn(Pane.prototype, 'receive').mockImplementation(async function (this: Pane, item) {
    calls.push({ site: this.site.id, prompt: this.lastPrompt, summary: this.fusion })
    item.text = (this.messages.length === 1 ? '首答' : '复答') + this.site.id
    item.stage = 'done'
  })
  app = createApp(Workspace)
  app.mount(document.body.appendChild(document.createElement('div')))
  await flush()
}
afterEach(() => {
  app?.unmount()
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  calls.length = 0
})
async function click(selector: string, text?: string) {
  const btn = [...document.querySelectorAll<HTMLButtonElement>(selector)].find(
    (b) => !text || b.textContent?.trim() === text,
  )
  expect(btn?.disabled, selector + ' ' + text).toBe(false)
  btn!.click()
  await flush()
}
async function type(value: string, el: HTMLTextAreaElement | HTMLInputElement = field()) {
  el.value = value
  el.dispatchEvent(new Event('input', { bubbles: true }))
  await nextTick()
}
async function key(code: string, repeat = false, ctrlKey = true) {
  window.dispatchEvent(
    new KeyboardEvent('keydown', { code, shiftKey: true, ctrlKey, altKey: !ctrlKey, repeat }),
  )
  await flush()
}
async function prepare() {
  await click('.mode + .menu button', '讨论模式')
  await type('问题内容')
  await click('.send')
}
it('确认讨论前不发送，排除未勾选站点，向指定总结站只发送修订答案', async () => {
  await mount({
    active: ['deepseek', 'doubao', 'kimi'],
    auto: true,
    target: 'yuanbao',
    summaryId: 'brief',
  })
  await click('.chip', 'Kimi')
  await prepare()
  expect(calls).toHaveLength(0)
  const dialog = document.querySelector('.discussion[open]')!
  expect(dialog.textContent).toContain('共 5 次提问')
  expect(dialog.textContent).toContain('腾讯元宝')
  expect(dialog.textContent).not.toContain('Kimi')
  await click('.discussion .primary')
  expect(calls.map((c) => c.site)).toEqual(['deepseek', 'doubao', 'deepseek', 'doubao', 'yuanbao'])
  expect(calls[2].prompt).toContain('首答doubao')
  expect(calls[2].prompt).not.toContain('首答deepseek')
  expect(calls[3].prompt).toContain('首答deepseek')
  expect(calls[4].summary).toBe(true)
  expect(calls[4].prompt).toMatch(/一句话[\s\S]*复答deepseek[\s\S]*复答doubao/)
  expect(calls[4].prompt).not.toContain('首答')
  expect(document.querySelector('.phase')).toBeNull()
})
it('失败不共享，取消预览保留提问', async () => {
  await mount()
  await prepare()
  await click('.discussion footer button', '取消')
  expect(field().value).toBe('问题内容')
  expect(calls).toHaveLength(0)
  await click('.send')
  vi.mocked(Pane.prototype.receive).mockRejectedValueOnce(Error('读取失败'))
  await click('.discussion .primary')
  expect(Pane.prototype.receive).toHaveBeenCalledTimes(2)
  expect(document.querySelector('.phase')).toBeNull()
  expect(document.querySelector('.toast')?.textContent).toContain('尚未就绪')
})
it('等待中停止讨论，异步返回不触发评审', async () => {
  await mount()
  await prepare()
  let finish!: () => void
  vi.mocked(Pane.prototype.receive).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  await click('.discussion .primary')
  await click('.controls button', '停止讨论')
  finish()
  await flush()
  expect(Pane.prototype.receive).toHaveBeenCalledTimes(2)
  expect(document.querySelector('.phase')).toBeNull()
})
it('切换组合保留共同面板和草稿，拒绝权限不改变现有工作台', async () => {
  await mount()
  const first = document.querySelector('.cell')
  await type('未发送的问题')
  await key('Digit1')
  expect(requestAccess).toHaveBeenCalledOnce()
  expect(document.querySelector('.cell')).toBe(first)
  expect(field().value).toBe('未发送的问题')
  expect(save.mock.lastCall?.[0].preferences).toMatchObject({
    active: ['deepseek', 'doubao', 'qwen'],
    summaryId: 'brief',
  })
  vi.mocked(requestAccess).mockRejectedValueOnce(new Error('未授权'))
  await key('Digit2')
  expect(confirm).toHaveBeenCalledOnce()
  expect(document.querySelectorAll('.cell')).toHaveLength(3)
  expect(document.querySelector('.toast')?.textContent).toContain('未授权')
  expect(document.querySelector('.recipients')?.textContent).toContain('豆包')
  await key('Digit2')
  expect(document.querySelector('.cell')).toBe(first)
  expect(save.mock.lastCall?.[0].preferences).toMatchObject({
    active: ['gpt', 'gemini', 'deepseek'],
    target: 'gpt',
    summaryId: 'code',
  })
})
it('保存组合后可通过数字快捷键还原布局；组合弹窗打开和按键重复时不触发', async () => {
  await mount({ presets: [], weights: { doubao: 1.7 }, target: 'doubao' })
  await click('.chip', '豆包')
  await click('.presets + .menu button', '保存与管理组合')
  await type('日常', document.querySelector<HTMLInputElement>('input[aria-label="组合名称"]')!)
  await key('KeyL')
  await click('dialog[open] form .primary')
  expect(save.mock.lastCall?.[0].preferences.presets[0]).toMatchObject({
    name: '日常',
    layout: 'columns',
    weights: { doubao: 1.7 },
    target: 'doubao',
  })
  await click('dialog[open] [title="关闭"]')
  await click('.chip', '豆包')
  await key('KeyL', true)
  expect(document.querySelector('.panels.columns')).not.toBeNull()
  await key('KeyL')
  expect(document.querySelector('.panels.rows')).not.toBeNull()
  await key('Digit1')
  expect(document.querySelector('.panels.columns')).not.toBeNull()
  await type('只问一家')
  await click('.send')
  expect(calls.map((c) => c.site)).toEqual(['deepseek'])
})
it('提问框支持斜杠筛选、中文输入法、快捷键、插入草稿，选择模板不直接提交', async () => {
  await mount()
  await type('/对比')
  expect(document.querySelectorAll('[role="option"]')).toHaveLength(1)
  field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true }))
  await flush()
  expect(field().value).toBe('/对比')
  field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
  await flush()
  expect(field().value).toContain('表格')
  expect(field().value).not.toContain('{{问题}}')
  await type('草稿')
  await key('KeyT')
  await click('.template-menu button', '排查问题')
  expect(field().value).toContain('最小修复方案')
  expect(field().value).toContain('草稿')
  expect(calls).toHaveLength(0)
})
it('禁用快捷键后斜杠和组合键不生效，仍可点击提问模板', async () => {
  await mount({ shortcuts: false })
  await type('/分析')
  await key('KeyL')
  await key('KeyT')
  expect(document.querySelector('.panels.columns')).not.toBeNull()
  expect(document.querySelector('.template-menu')).toBeNull()
  await click('.template-trigger')
  await click('.template-menu button', '通俗解释')
  expect(field().value).toContain('/分析')
})
it('可新建提问和总结模板，自动总结选用新模板且只发起一轮', async () => {
  await mount()
  await click('.template-trigger')
  await click('.template-menu button', '管理提问模板')
  async function create(name: string, text: string) {
    await click('.templates .icon[title="新建模板"]')
    await type(name, document.querySelector<HTMLInputElement>('.templates input')!)
    await type(text, document.querySelector<HTMLTextAreaElement>('#template-text')!)
    await click('.templates .primary')
  }
  await create('自定义提问', '请解读{{问题}}')
  await click('nav button', '回答总结')
  await create('自定义总结', '短句作答')
  expect(save.mock.lastCall?.[0].preferences.summaryTemplates.at(-1)?.text).toBe('短句作答')
  await click('dialog[open] [title="关闭"]')
  await click('.mode + .menu button', '自动总结')
  await type('原文')
  await click('.template-trigger')
  await click('.template-menu button', '自定义提问')
  await click('.send')
  expect(calls).toHaveLength(3)
  expect(calls[0].prompt).toBe('请解读原文')
  expect(calls[2].prompt).toMatch(/^短句作答[\s\S]*首答deepseek/)
  expect(calls[2].summary).toBe(true)
})
it('讨论至少需要两家，评审未完成时不能启动总结', async () => {
  await mount({ excluded: ['doubao'] })
  await prepare()
  expect(document.querySelector('.discussion[open]')).toBeNull()
  expect(calls).toHaveLength(0)
  await click('.chip', '豆包')
  await click('.send')
  const receive = vi.mocked(Pane.prototype.receive)
  const answer = receive.getMockImplementation()!
  receive
    .mockImplementationOnce(answer)
    .mockImplementationOnce(answer)
    .mockRejectedValueOnce(Error('评审失败'))
  await click('.discussion .primary')
  expect(receive).toHaveBeenCalledTimes(4)
  expect(calls.some((c) => c.summary)).toBe(false)
  await key('KeyS')
  expect(calls.some((c) => c.summary)).toBe(false)
})
it('删除正在使用的总结模板时，相关组合和当前选择都回到综合评审', async () => {
  await mount({ summaryId: 'brief' })
  await click('.summary-template + .menu button', '管理总结模板')
  await click('.templates [title="删除模板"]')
  const prefs = save.mock.lastCall?.[0].preferences
  expect(prefs?.summaryId).toBe('default')
  expect(prefs?.presets.find((p) => p.id === 'daily')?.summaryId).toBe('default')
  expect(prefs?.summaryTemplates.some((t) => t.id === 'brief')).toBe(false)
})

it('双面板不再拦截 Option + Shift + L，Ctrl + Shift + L 按一次上下，再按返回并排', async () => {
  await mount()
  const event = new KeyboardEvent('keydown', {
    bubbles: true,
    cancelable: true,
    key: 'Ò',
    code: 'KeyL',
    altKey: true,
    shiftKey: true,
  })
  field().dispatchEvent(event)
  await flush()
  expect(event.defaultPrevented).toBe(false)
  expect(document.querySelector('.panels.columns')).not.toBeNull()
  await key('KeyL')
  expect(document.querySelector('.panels.rows')).not.toBeNull()
  await key('KeyL')
  expect(document.querySelector('.panels.columns')).not.toBeNull()
  await key('KeyL', true)
  expect(document.querySelector('.panels.columns')).not.toBeNull()
})

it('来自内嵌官网的布局、聚焦和模板快捷键共用工作台逻辑，关闭快捷键后解除监听', async () => {
  await mount({ active: ['deepseek', 'doubao', 'kimi'] }, true)
  expect(frameListener).toHaveBeenCalledTimes(3)
  const sendKey = frameListener.mock.calls[0][1]
  for (const layout of ['grid', 'rows', 'columns']) {
    sendKey('Ctrl+Shift+KeyL')
    await flush()
    expect(document.querySelector('.panels.' + layout)).not.toBeNull()
  }
  field().blur()
  sendKey('Ctrl+Shift+KeyQ')
  await flush()
  expect(document.activeElement).toBe(field())
  sendKey('Ctrl+Shift+KeyT')
  await flush()
  expect(document.querySelector('.template-menu')).not.toBeNull()
  await click('button[title="设置"]')
  await click('nav button', '快捷键')
  sendKey('Ctrl+Shift+KeyL')
  await flush()
  expect(document.querySelector('.panels.columns')).not.toBeNull()
  const toggle = document.querySelector<HTMLInputElement>('.options [role=switch]')!
  toggle.click()
  await flush()
  expect(stopListening).toHaveBeenCalledTimes(3)
  await click('dialog[open] [title="关闭"]')
  sendKey('Ctrl+Shift+KeyL')
  await flush()
  expect(document.querySelector('.panels.columns')).not.toBeNull()
})

it('通用设置的无更新超时自动保存，并应用于独立回答、评审、总结', async () => {
  await mount()
  await click('button[title="设置"]')
  const timeout = document.querySelector<HTMLInputElement>('#reply-timeout')!
  expect(timeout.value).toBe('5')
  timeout.value = '12'
  timeout.dispatchEvent(new Event('input', { bubbles: true }))
  await flush()
  expect(save.mock.lastCall?.[0].preferences.replyTimeoutMinutes).toBe(12)
  await click('dialog[open] [title="关闭"]')
  await prepare()
  await click('.discussion .primary')
  const receivers = vi.mocked(Pane.prototype.receive).mock.contexts as Pane[]
  expect(receivers.map((p) => p.replyTimeoutMinutes)).toEqual([12, 12, 12, 12, 12])
})

it('手动总结只重新读取元宝和千问超时的评审回答，不重发问题或重复评审', async () => {
  await mount({ active: ['deepseek', 'yuanbao', 'qwen'] }, true)
  const send = vi.spyOn(Pane.prototype, 'send')
  const read = vi.mocked(Pane.prototype.receive)
  const answer = read.getMockImplementation()!
  for (let i = 0; i < 4; i++) read.mockImplementationOnce(answer)
  for (let i = 0; i < 2; i++) read.mockRejectedValueOnce(Error('未读到回答，请查看官网或补录'))
  await prepare()
  await click('.discussion .primary')
  expect(send).toHaveBeenCalledTimes(6)
  expect(document.querySelectorAll('.error')).toHaveLength(2)
  expect(document.querySelector('.error')?.textContent).toContain('重新读取')
  const reread = vi.spyOn(Pane.prototype, 'reread')
  await click('.merge')
  expect(reread).toHaveBeenCalledTimes(2)
  expect(send).toHaveBeenCalledTimes(7)
  expect(document.querySelectorAll('.error')).toHaveLength(0)
  expect(calls.at(-1)?.summary).toBe(true)
  expect(calls.at(-1)?.prompt).toMatch(/复答deepseek[\s\S]*复答yuanbao[\s\S]*复答qwen/)
  expect(calls.at(-1)?.prompt).not.toContain('首答')
})

it('手动总结补读仍失败时列出缺失网站，不沿用首轮回答或发送不完整的总结', async () => {
  await mount({ active: ['yuanbao', 'qwen'] }, true)
  const read = vi.mocked(Pane.prototype.receive)
  const answer = read.getMockImplementation()!
  read
    .mockImplementationOnce(answer)
    .mockImplementationOnce(answer)
    .mockRejectedValue(Error('未读到回答'))
  await prepare()
  await click('.discussion .primary')
  await click('.merge')
  expect(document.querySelector('.toast')?.textContent).toContain('腾讯元宝、千问')
  expect(calls.some((c) => c.summary)).toBe(false)
  expect(read).toHaveBeenCalledTimes(6)
})

it('改键拒绝已占用组合，保存后工作台和内嵌页只接受新快捷键', async () => {
  await mount({}, true)
  await click('button[title="设置"]')
  await click('nav button', '快捷键')
  await click('[title="修改快捷键 · 切换布局"]')
  const record = document.querySelector<HTMLButtonElement>('[title="修改快捷键 · 切换布局"]')!
  record.dispatchEvent(
    new KeyboardEvent('keydown', { bubbles: true, ctrlKey: true, shiftKey: true, code: 'KeyQ' }),
  )
  await flush()
  expect(record.getAttribute('aria-pressed')).toBe('true')
  expect(document.querySelector('.key-error')?.textContent).toContain('聚焦提问框')
  record.dispatchEvent(
    new KeyboardEvent('keydown', { bubbles: true, ctrlKey: true, shiftKey: true, code: 'KeyJ' }),
  )
  await flush()
  expect(record.textContent).toContain('Ctrl + Shift + J')
  expect(save.mock.lastCall?.[0].preferences.layoutShortcut).toBe('Ctrl+Shift+KeyJ')
  await click('dialog[open] [title="关闭"]')
  await key('KeyL')
  expect(document.querySelector('.panels.columns')).not.toBeNull()
  await key('KeyJ', false, true)
  expect(document.querySelector('.panels.rows')).not.toBeNull()
  const [codes, dispatch] = frameListener.mock.lastCall!
  expect(codes).toContain('Ctrl+Shift+KeyJ')
  expect(codes).not.toContain('Ctrl+Shift+KeyL')
  dispatch('Ctrl+Shift+KeyJ')
  await flush()
  expect(document.querySelector('.panels.columns')).not.toBeNull()
})

async function rebind(name: string, code: string, ctrlKey = true) {
  const selector = '[title="修改快捷键 · ' + name + '"]'
  await click(selector)
  const button = document.querySelector<HTMLButtonElement>(selector)!
  expect(document.activeElement).toBe(button)
  button.dispatchEvent(
    new KeyboardEvent('keydown', {
      bubbles: true,
      code,
      ctrlKey,
      altKey: !ctrlKey,
      shiftKey: true,
    }),
  )
  await flush()
  return button
}

it('工作台改键按操作分发，官网接收同一组按键，全屏中也能用新键退出', async () => {
  await mount({ panelFullscreen: 'page', confirmReset: true }, true)
  await click('button[title="设置"]')
  await click('nav button', '快捷键')
  await rebind('聚焦提问框', 'Digit0')
  await rebind('提问模板', 'KeyQ')
  await rebind('新建会话', 'KeyA', false)
  await rebind('工作台全屏', 'KeyN')
  await rebind('总结本轮回答', 'KeyG')
  await click('dialog[open] [title="关闭"]')
  const [codes, dispatch] = frameListener.mock.lastCall!
  expect(codes).toContain('Ctrl+Shift+Digit0')
  expect(codes).not.toContain('Ctrl+Shift+KeyT')
  expect(codes).not.toContain('Ctrl+Shift+Digit9')
  field().blur()
  dispatch('Ctrl+Shift+Digit0')
  await flush()
  expect(document.activeElement).toBe(field())
  await key('KeyT')
  expect(document.querySelector('.template-menu')).toBeNull()
  await key('KeyQ')
  expect(document.querySelector('.template-menu')).not.toBeNull()
  await click('.template-trigger')
  await click('button[title="网页全屏"]')
  await key('KeyF')
  await key('KeyA', false, false)
  expect(document.querySelector('button[title="退出全屏"]')).not.toBeNull()
  expect(confirm).not.toHaveBeenCalled()
  dispatch('Ctrl+Shift+KeyN')
  await flush()
  expect(document.querySelector('button[title="退出全屏"]')).toBeNull()
  vi.mocked(confirm).mockReturnValue(false)
  await key('KeyA', false, false)
  expect(confirm).toHaveBeenCalledOnce()
  await type('问题')
  await click('.send')
  await key('KeyS')
  expect(calls.some((c) => c.summary)).toBe(false)
  dispatch('Ctrl+Shift+KeyG')
  await flush()
  expect(calls.filter((c) => c.summary)).toHaveLength(1)
})

it('逐个修改网站组合，拒绝与其他组合重叠的键，菜单和实际切换保持一致', async () => {
  await mount({}, true)
  await click('button[title="设置"]')
  await click('nav button', '快捷键')
  await click('.preset-keys')
  expect(document.querySelectorAll('.binding-key')).toHaveLength(18)
  const name = '组合 1 · 日常问答'
  const button = await rebind(name, 'Digit2')
  expect(document.querySelector('.key-error')?.textContent).toContain('编程开发')
  button.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }))
  await flush()
  expect(button.getAttribute('aria-pressed')).toBe('false')
  expect(button.textContent).toContain('Ctrl + Shift + 1')
  await rebind(name, 'KeyB', false)
  expect(save.mock.lastCall?.[0].preferences.preset1Shortcut).toBe('Alt+Shift+KeyB')
  await click('dialog[open] [title="关闭"]')
  expect(document.querySelector('.presets + .menu kbd')?.textContent).toBe('Alt / ⌥ + Shift + B')
  await key('Digit1')
  expect(requestAccess).not.toHaveBeenCalled()
  const [codes, dispatch] = frameListener.mock.lastCall!
  expect(codes).not.toContain('Ctrl+Shift+Digit1')
  dispatch('Alt+Shift+KeyB')
  await flush()
  expect(save.mock.lastCall?.[0].preferences.active).toEqual(['deepseek', 'doubao', 'qwen'])
})

it('录制忽略输入法和长按，支持恢复单项和全部默认值，保留其他设置', async () => {
  await mount({ templatesShortcut: 'Alt+Shift+KeyB', enter: false })
  await click('button[title="设置"]')
  await click('nav button', '快捷键')
  await click('[title="修改快捷键 · 切换布局"]')
  const record = document.querySelector<HTMLButtonElement>('.binding-key[aria-pressed="true"]')!
  for (const flags of [{ isComposing: true }, { repeat: true }]) {
    record.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'KeyJ', ctrlKey: true, shiftKey: true, ...flags }),
    )
    await flush()
    expect(record.getAttribute('aria-pressed')).toBe('true')
  }
  record.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyJ' }))
  await flush()
  expect(document.querySelector('.key-error')).not.toBeNull()
  record.blur()
  await flush()
  expect(document.querySelector('.key-error')).toBeNull()
  await rebind('切换布局', 'KeyJ')
  await rebind('工作台全屏', 'KeyL')
  await click('[title="恢复默认快捷键 · 切换布局"]')
  expect(document.querySelector('.key-error')?.textContent).toContain('工作台全屏')
  await click('[title="恢复默认快捷键 · 工作台全屏"]')
  expect(save.mock.lastCall?.[0].preferences).toMatchObject({
    layoutShortcut: 'Ctrl+Shift+KeyJ',
    fullscreenShortcut: 'Ctrl+Shift+KeyF',
  })
  await click('.key-list button', '恢复全部默认快捷键')
  expect(save.mock.lastCall?.[0].preferences).toMatchObject({
    enter: false,
    layoutShortcut: 'Ctrl+Shift+KeyL',
    templatesShortcut: 'Ctrl+Shift+KeyT',
  })
  expect(document.querySelectorAll('[title^="恢复默认快捷键"]')).toHaveLength(0)
})

async function composerKey(code: string, flags: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', {
    code,
    ctrlKey: true,
    shiftKey: true,
    bubbles: true,
    cancelable: true,
    ...flags,
  })
  field().dispatchEvent(event)
  await flush()
  return event.defaultPrevented
}

it('提问框快捷键不转发给官网，筛选模板保留草稿，换行按选区插入，中文输入不触发发送', async () => {
  await mount({}, true)
  const [codes] = frameListener.mock.lastCall!
  for (const code of ['Slash', 'KeyM', 'Enter']) {
    expect(codes).not.toContain('Ctrl+Shift+' + code)
  }
  await type('请对比甲和乙')
  field().setSelectionRange(4, 5)
  expect(await composerKey('KeyM')).toBe(true)
  expect(field().value).toBe('请对比甲\n乙')
  expect(await composerKey('Slash')).toBe(true)
  const search = document.querySelector<HTMLInputElement>('.template-menu input')!
  expect(document.activeElement).toBe(search)
  await type('排查', search)
  expect(document.querySelectorAll('[role=option]')).toHaveLength(1)
  search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
  await flush()
  expect(field().value).toContain('请对比甲\n乙')
  expect(field().value).toContain('最小修复方案')
  expect(await composerKey('Enter', { key: 'Enter', isComposing: true })).toBe(false)
  expect(await composerKey('Enter', { key: 'Enter', repeat: true })).toBe(true)
  expect(calls).toHaveLength(0)
  expect(await composerKey('Enter', { key: 'Enter' })).toBe(true)
  expect(calls).toHaveLength(2)
})

it('重设输入快捷键不影响常规打字，停用快捷键后保留原发送偏好', async () => {
  await mount({ enter: false })
  await click('button[title="设置"]')
  await click('nav button', '快捷键')
  await rebind('发送问题', 'KeyR', false)
  await rebind('筛选提问模板', 'Digit0')
  await rebind('换行', 'KeyB')
  await click('dialog[open] [title="关闭"]')
  await type('草稿')
  expect(await composerKey('Enter', { key: 'Enter' })).toBe(false)
  expect(await composerKey('KeyM')).toBe(false)
  expect(await composerKey('Slash')).toBe(false)
  expect(await composerKey('Digit0')).toBe(true)
  document
    .querySelector('.template-menu input')!
    .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  await flush()
  expect(document.activeElement).toBe(field())
  expect(field().value).toBe('草稿')
  field().setSelectionRange(1, 1)
  expect(await composerKey('KeyB')).toBe(true)
  expect(field().value).toBe('草\n稿')
  expect(calls).toHaveLength(0)
  expect(await composerKey('KeyR', { ctrlKey: false, altKey: true })).toBe(true)
  expect(calls).toHaveLength(2)
  await click('button[title="设置"]')
  await click('nav button', '快捷键')
  document.querySelector<HTMLInputElement>('.options [role=switch]')!.click()
  await flush()
  await click('dialog[open] [title="关闭"]')
  await type('继续')
  expect(await composerKey('KeyR', { ctrlKey: false, altKey: true })).toBe(false)
  expect(await composerKey('Enter', { key: 'Enter', shiftKey: false, ctrlKey: false })).toBe(false)
  expect(await composerKey('Enter', { key: 'Enter', shiftKey: false })).toBe(true)
  expect(calls).toHaveLength(4)
})

it('元宝切换阅读时补全原会话的回答，不重新发送、不覆盖手动补录', async () => {
  await mount({ active: ['yuanbao'] }, true)
  await type('追问')
  await click('.send')
  const pane = vi.mocked(Pane.prototype.receive).mock.contexts[0] as Pane
  const url = pane.site.url + 'chat/current'
  pane.sourceUrl = url
  pane.reply!.text = 'Google'
  const read = vi.spyOn(pane.link, 'request').mockResolvedValue({
    text: 'Google 正文和结论',
    busy: false,
    complete: true,
    url,
  })
  await click('[title="阅读模式"]')
  expect(read).toHaveBeenCalledExactlyOnceWith('read', pane.reply!.id)
  expect(document.querySelector('.history .markdown')?.textContent).toContain('Google 正文和结论')
  await click('.menu button', '补录本轮回答')
  await type('Google', document.querySelector<HTMLTextAreaElement>('dialog[open] textarea')!)
  await click('dialog[open] button', '保存回答')
  await click('[title="内嵌官网"]')
  await click('[title="阅读模式"]')
  expect(read).toHaveBeenCalledTimes(1)
  expect(pane.reply?.text).toBe('Google')
})
