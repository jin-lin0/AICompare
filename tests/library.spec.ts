import { expect, it } from 'vitest'
import { defaultShortcuts, shortcutLabel, shortcuts } from '../src/shortcuts'
import {
  insertQuestion,
  matchesPreset,
  selectedSummary,
  snapshot,
  type Preset,
} from '../src/library'
import { builtin, compose, preferences, reviewRound, type Source } from '../src/model'

it('旧提示词是默认总结模板，新建的组合保存独立的顺序、宽度和总结选项', () => {
  const prefs = preferences({
    prompt: '原来的提示词',
    weights: { deepseek: 2, 'kimi:fusion': 1.5, gpt: 3 },
    target: 'kimi',
    fusionPosition: 0,
    layout: 'rows',
  })
  expect(selectedSummary(prefs).text).toBe('原来的提示词')
  expect(prefs.presets.length).toBeGreaterThan(1)
  expect(prefs.shortcuts).toBe(true)
  prefs.summaryId = 'code'
  const p = snapshot(prefs, ' 编程 ')
  expect(matchesPreset(prefs, p)).toBe(true)
  prefs.weights.deepseek = 1
  prefs.active.reverse()
  expect(matchesPreset(prefs, p)).toBe(false)
  expect(p).toMatchObject({
    active: ['deepseek', 'doubao'],
    layout: 'rows',
    name: '编程',
    target: 'kimi',
    summaryId: 'code',
    fusionPosition: 0,
  })
  expect(p.weights).toEqual({ deepseek: 2, 'kimi:fusion': 1.5 })
  expect(preferences({ presets: [p] }).presets).toEqual([p])
})
it('组合和模板过滤损坏的存储值，已删除的内容不会自动恢复', () => {
  const prefs = preferences({
    shortcuts: 'yes' as unknown as boolean,
    presets: [
      null,
      {
        id: 'x',
        name: 'test',
        active: ['kimi', 'kimi', 'missing'],
        target: 'missing',
        layout: 'x',
        summaryId: 'bad',
        weights: { kimi: 50 },
        fusionPosition: -1,
      },
      { id: 'y', name: 'empty', active: [] },
    ] as unknown as Preset[],
    summaryTemplates: [
      { id: 'default', name: 'xxx', text: '...' },
      { id: 'a', name: ' ', text: 'x' },
    ],
    summaryId: 'bad',
    questionTemplates: [],
  })
  expect(prefs.presets).toEqual([
    {
      id: 'x',
      name: 'test',
      active: ['kimi'],
      excluded: [],
      target: 'kimi',
      layout: 'columns',
      summaryId: 'default',
      weights: {},
    },
  ])
  expect(prefs.shortcuts).toBe(true)
  expect(preferences({ excluded: ['kimi', 'deepseek', 'deepseek'] }).excluded).toEqual(['deepseek'])
  expect(prefs.summaryId).toBe('default')
  expect(prefs.questionTemplates).toEqual([])
  expect(prefs.summaryTemplates).toEqual([])
  expect(preferences({ shortcuts: false, presets: [] })).toMatchObject({
    shortcuts: false,
    presets: [],
  })
})
it('提问模板保留原有草稿和替换字符，空草稿定位到插入处', () => {
  expect(insertQuestion('前{{问题}}后', '$&')).toEqual({ value: '前$&后', caret: 4 })
  expect(insertQuestion('前{{问题}}后', '')).toEqual({ value: '前后', caret: 1 })
  expect(insertQuestion('分析', '原文').value).toBe('分析\n\n原文')
})
it('评审只收到其他参与者本轮回答，总结只收到评审后的回答', () => {
  const round = { id: '1', question: '原始题目', sources: builtin.slice(0, 3) }
  const items: Source[] = builtin
    .slice(0, 4)
    .map((site, i) => ({ site, reply: { id: '1', question: '', text: '首轮' + i, stage: 'done' } }))
  const next = reviewRound(round, items)
  expect(next.id).not.toBe(round.id)
  expect(next.reviews!.get('deepseek')).toContain('首轮1')
  expect(next.reviews!.get('deepseek')).toContain('首轮2')
  expect(next.reviews!.get('deepseek')).not.toMatch(/首轮[03]/)
  expect(() => compose('总结', next, items)).toThrow('尚未就绪')
  for (const item of items)
    Object.assign(item.reply!, { id: next.id, text: '修订' + item.site.name })
  const prompt = compose('总结', next, items)
  expect(prompt).toContain('修订DeepSeek')
  expect(prompt).not.toMatch(/首轮|修订千问/)
  expect(() => reviewRound(round, items)).toThrow('尚未就绪')
  expect(() => reviewRound({ ...round, sources: [builtin[0]] }, items)).toThrow('至少')
})

it('工作台操作和网站组合默认使用 Ctrl + Shift，支持单独改键和重新载入', () => {
  const defaults = preferences()
  expect(defaults).toMatchObject(defaultShortcuts)
  expect(shortcuts.map(([action]) => defaults[action])).toEqual([
    ...[...'QTSNLF123456789'].map((key) => 'Ctrl+Shift+' + (Number(key) ? 'Digit' : 'Key') + key),
    'Ctrl+Shift+Slash',
    'Ctrl+Shift+Enter',
    'Ctrl+Shift+KeyM',
  ])
  const custom = {
    layoutShortcut: 'Alt+Shift+KeyB',
    preset9Shortcut: 'Ctrl+Shift+KeyJ',
    focusShortcut: 'Alt+Shift+Digit9',
    templatesShortcut: 'Ctrl+Shift+KeyF',
    fullscreenShortcut: 'Ctrl+Shift+KeyT',
  }
  expect(preferences(preferences(custom))).toMatchObject(custom)
  expect(shortcutLabel(custom.focusShortcut)).toBe('Alt / ⌥ + Shift + 9')
})

it('设置中非法和重复的组合不会覆盖其他改键，已有布局快捷键优先于新增默认值', () => {
  const prefs = preferences({
    layoutShortcut: 'Ctrl+Shift+KeyQ',
    templatesShortcut: 'KeyT',
    preset1Shortcut: 'Ctrl+Shift+Digit10',
    newChatShortcut: 'Ctrl+Shift+KeyJ',
    fullscreenShortcut: 'Ctrl+Shift+KeyJ',
    summaryShortcut: 'Alt+Ctrl+Shift+KeyY',
  })
  expect(prefs).toMatchObject({
    ...defaultShortcuts,
    layoutShortcut: 'Ctrl+Shift+KeyQ',
    focusShortcut: 'Ctrl+Shift+KeyL',
    newChatShortcut: 'Ctrl+Shift+KeyJ',
  })
  expect(new Set(shortcuts.map(([action]) => prefs[action])).size).toBe(shortcuts.length)
})
