import type { Layout, Preferences } from './model'
import { readShortcuts, type ShortcutBindings } from './shortcuts'

interface Named {
  id: string
  name: string
}
export interface Template extends Named {
  text: string
}
export interface Preset extends Named {
  active: string[]
  excluded: string[]
  layout: Layout
  weights: Record<string, number>
  fusionPosition?: number
  target: string
  summaryId: string
}
export interface Library extends ShortcutBindings {
  presets: Preset[]
  questionTemplates: Template[]
  summaryTemplates: Template[]
  summaryId: string
  shortcuts: boolean
}

export const questionDefaults: Template[] = [
  {
    id: 'explain',
    name: '通俗解释',
    text: '请用通俗的语言解释下面的内容，举一个实际例子，再指出容易误解的地方。\n\n{{问题}}',
  },
  {
    id: 'debug',
    name: '排查问题',
    text: '请按可能性列出原因，给出验证步骤、最小修复方案和回归测试。信息不足时先向我提问。\n\n{{问题}}',
  },
  {
    id: 'compare',
    name: '方案对比',
    text: '请用表格对比以下方案的成本、优缺点和适用场景，给出推荐及理由。\n\n{{问题}}',
  },
  {
    id: 'translate',
    name: '中英互译',
    text: '将以下内容翻译成另一种语言（中文或英文），保留原文格式和专业术语，只输出译文。\n\n{{问题}}',
  },
]
export const summaryDefaults: Template[] = [
  {
    id: 'brief',
    name: '简明结论',
    text: '围绕原始问题，用一句话给出结论，再列出至多三条依据。单独标注尚未确认的信息。',
  },
  {
    id: 'compare',
    name: '观点对比',
    text: '按关键观点制作对比表，列出各网站的主张、共识与分歧。核查关键推理，说明哪些结论可靠，哪些仍需要证据，最后给出你的判断。',
  },
  {
    id: 'code',
    name: '代码评审',
    text: '结合原始问题逐项检查各方案的正确性、边界条件、复杂度和维护成本。指出具体问题，给出推荐实现和必要的测试用例。',
  },
  {
    id: 'plan',
    name: '行动清单',
    text: '从回答中提炼可执行的方案，按优先级列出步骤、依赖条件、风险和验收标准。明确标出仍需用户决定的事项。',
  },
]
const presetDefaults: Preset[] = [
  {
    id: 'daily',
    name: '日常问答',
    active: ['deepseek', 'doubao', 'qwen'],
    target: 'deepseek',
    summaryId: 'brief',
    layout: 'columns',
    weights: {},
    excluded: [],
  },
  {
    id: 'development',
    name: '编程开发',
    active: ['gpt', 'gemini', 'deepseek'],
    target: 'gpt',
    summaryId: 'code',
    layout: 'columns',
    weights: {},
    excluded: [],
  },
  {
    id: 'research',
    name: '资料搜索',
    active: ['kimi', 'metaso', 'yuanbao'],
    target: 'kimi',
    summaryId: 'compare',
    layout: 'columns',
    weights: {},
    excluded: [],
  },
  {
    id: 'all',
    name: '全面对比',
    active: ['deepseek', 'doubao', 'kimi', 'qwen', 'gpt', 'gemini'],
    target: 'deepseek',
    summaryId: 'default',
    layout: 'grid',
    weights: {},
    excluded: [],
  },
]
export function summaries(prefs: Preferences): Template[] {
  return [{ id: 'default', name: '综合评审', text: prefs.prompt }, ...prefs.summaryTemplates]
}
export function selectedSummary(prefs: Preferences) {
  const list = summaries(prefs)
  return list.find((t) => t.id === prefs.summaryId) ?? list[0]!
}

function readList<T extends Named>(
  stored: T[] | undefined,
  initial: T[],
  clean: (item: T) => T | undefined,
) {
  const seen = new Set(['default'])
  const items: T[] = []
  for (const item of Array.isArray(stored) ? stored : initial) {
    if (
      !item ||
      typeof item.id !== 'string' ||
      !item.id.trim() ||
      seen.has(item.id) ||
      typeof item.name !== 'string' ||
      !item.name.trim()
    )
      continue
    const valid = clean(item)
    if (!valid) continue
    seen.add(item.id)
    items.push({ ...valid, id: item.id, name: item.name.trim() })
  }
  return items
}
function readTemplate(t: Template) {
  if (typeof t.text === 'string' && t.text.trim()) return { id: t.id, name: t.name, text: t.text }
}
export function readWeights(weights?: Record<string, number>) {
  return Object.fromEntries(
    Object.entries(weights || {}).filter(
      ([, weight]) => Number.isFinite(weight) && weight >= 0.2 && weight <= 10,
    ),
  )
}
export function exclusions(active: string[], excluded?: string[]) {
  return Array.isArray(excluded) ? active.filter((id) => excluded.includes(id)) : []
}
export function readLayout(layout?: Layout): Layout {
  return layout === 'rows' || layout === 'grid' ? layout : 'columns'
}
export function readLibrary(stored: Partial<Library> | undefined, ids: Set<string>): Library {
  const summaryTemplates = readList(stored?.summaryTemplates, summaryDefaults, readTemplate)
  const validSummary = (id?: string) => summaryTemplates.find((t) => t.id === id)?.id ?? 'default'
  return {
    summaryTemplates,
    summaryId: validSummary(stored?.summaryId),
    questionTemplates: readList(stored?.questionTemplates, questionDefaults, readTemplate),
    shortcuts: stored?.shortcuts !== false,
    ...readShortcuts(stored),
    presets: readList(stored?.presets, presetDefaults, (p) => {
      if (!Array.isArray(p.active)) return
      const active = [...new Set(p.active)].filter((id) => ids.has(id))
      if (!active.length) return
      const pos = p.fusionPosition
      return {
        id: p.id,
        name: p.name,
        active,
        excluded: exclusions(active, p.excluded),
        layout: readLayout(p.layout),
        weights: readWeights(p.weights),
        target: ids.has(p.target) ? p.target : active[0]!,
        summaryId: validSummary(p.summaryId),
        fusionPosition:
          typeof pos === 'number' && Number.isInteger(pos) && pos >= 0 && pos < active.length
            ? pos
            : undefined,
      }
    }),
  }
}
export function snapshot(
  prefs: Preferences,
  name: string,
  id: string = crypto.randomUUID(),
): Preset {
  const { active, layout, weights, fusionPosition, target, summaryId } = prefs
  return {
    id,
    name: name.trim(),
    active: [...active],
    excluded: exclusions(active, prefs.excluded),
    layout,
    weights: Object.fromEntries(
      Object.entries(weights).filter(([key]) => active.includes(key) || key === target + ':fusion'),
    ),
    fusionPosition,
    target,
    summaryId,
  }
}
export function matchesPreset(prefs: Preferences, p: Preset) {
  return (
    prefs.layout === p.layout &&
    prefs.target === p.target &&
    prefs.summaryId === p.summaryId &&
    prefs.fusionPosition === p.fusionPosition &&
    prefs.active.length === p.active.length &&
    p.active.every(
      (id, i) => prefs.active[i] === id && p.excluded.includes(id) === prefs.excluded.includes(id),
    ) &&
    [...p.active, p.target + ':fusion'].every(
      (id) => (prefs.weights[id] ?? 1) === (p.weights[id] ?? 1),
    )
  )
}
export function insertQuestion(text: string, draft: string) {
  const token = '{{问题}}'
  const start = text.indexOf(token)
  const value =
    start < 0 ? text + (draft ? '\n\n' + draft : '') : text.replaceAll(token, () => draft)
  return { value, caret: !draft && start >= 0 ? start : value.length }
}
