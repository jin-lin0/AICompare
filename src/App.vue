<script setup lang="ts">
import { computed, nextTick, onMounted, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import {
  PhCaretDown,
  PhCheck,
  PhGearSix,
  PhStack,
  PhChatsCircle,
  PhListChecks,
  PhStopCircle,
  PhFloppyDisk,
  PhPlus,
  PhSquaresFour,
  PhColumns,
  PhRows,
  PhNotePencil,
  PhPaperPlaneTilt,
  PhSparkle,
  PhCircleNotch,
  PhArrowsInSimple,
  PhArrowsOutSimple,
  PhX,
  PhCopy,
} from '@phosphor-icons/vue'
import {
  configuredSites,
  saveSelectors,
  setSelectors,
  compose,
  reviewRound,
  preferences,
  type Site,
  type Round,
  type Preferences,
  type Layout,
} from './model'
import { overridesFor, type SelectorValues, type InspectSelectors } from './selectors'
import { access, requestAccess, revoke } from './browser/link'
import { createPane, message, type Pane } from './pane'
import Choices from './ui/Choices.vue'
import Menu from './ui/Menu.vue'
import Panel from './ui/Panel.vue'
import SiteIcon from './ui/SiteIcon.vue'
import Settings from './ui/Settings.vue'
import Presets from './ui/Presets.vue'
import QuestionInput from './ui/QuestionInput.vue'
import {
  command,
  presetShortcuts,
  workspaceShortcuts,
  shortcutLabel,
  type ShortcutAction,
} from './shortcuts'
import { matchesPreset, readLibrary, selectedSummary, summaries, type Preset } from './library'
import { useFullscreen } from './ui/useFullscreen'

const prefs = ref(preferences())
const sites = computed(() => configuredSites(prefs.value))
const resolve = (id: string) => sites.value.find((s) => s.id === id)!
const target = computed(() => resolve(prefs.value.target))
const reader = computed(() => prefs.value.startup !== 'embed')
const panels = shallowRef<Pane[]>([])
const merged = shallowRef<Pane>()
const all = computed(() => {
  const list = [...panels.value]
  if (merged.value) list.splice(prefs.value.fusionPosition ?? list.length, 0, merged.value)
  return list
})
// Re-inserting iframe nodes in the DOM reloads them. Keep mount order stable
// while the grid, recipients and saved preferences use the user's chosen order.
const mounted = computed(() => [...all.value].sort((a, b) => a.mountOrder - b.mountOrder))
const weightKey = (p: Pane) => p.site.id + (p.fusion ? ':fusion' : '')
const weightOf = (p: Pane) => prefs.value.weights[weightKey(p)] ?? 1
const totalWeight = computed(() => all.value.reduce((sum, p) => sum + weightOf(p), 0))
const columns = computed(() => (all.value.length >= 5 ? 3 : Math.min(2, all.value.length)))
function setWeight(p: Pane, weight: number) {
  const key = weightKey(p)
  if (Math.abs(weight - 1) > 0.01) prefs.value.weights[key] = Math.round(weight * 1000) / 1000
  else delete prefs.value.weights[key]
}
const panelsStyle = computed(() => {
  const min = prefs.value.minPane
  if (layout.value.id === 'grid') return { '--cols': columns.value, '--min-pane': `${min}px` }
  if (layout.value.id === 'rows') {
    const rows = all.value.map((p) => `minmax(${min}px, ${weightOf(p)}fr)`)
    return { 'grid-template-rows': rows.join(' ') }
  }
  const cols = all.value.map((p) => `minmax(min(${min}px, 100%), ${weightOf(p)}fr)`)
  return { 'grid-template-columns': cols.join(' ') }
})
const dragging = ref('')
const over = ref('')
function movePanel(pane: Pane, to: number) {
  const list = [...all.value]
  const from = list.indexOf(pane)
  if (from < 0 || from === to || to < 0 || to >= list.length) return
  list.splice(from, 1)
  list.splice(to, 0, pane)
  if (merged.value) {
    const pos = list.indexOf(merged.value)
    prefs.value.fusionPosition = pos === list.length - 1 ? undefined : pos
  }
  savePanels(list.filter((p) => !p.fusion))
  nextTick(() =>
    document.getElementById(pane.key)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
  )
}
function dragStart(event: PointerEvent, pane: Pane) {
  if (!event.isPrimary || event.button !== 0 || dragging.value) return
  const grip = event.currentTarget as HTMLElement
  const grid = grip.closest('.panels')!
  grip.setPointerCapture(event.pointerId)
  dragging.value = pane.key
  let x = event.clientX,
    y = event.clientY
  let anim = 0
  function locate() {
    const hit = document.elementFromPoint(x, y)?.closest('.cell')
    over.value = hit?.id ?? ''
    const bounds = grid.getBoundingClientRect()
    const edge = (v: number, start: number, end: number) =>
      v < start + 28 ? -14 : v > end - 28 ? 14 : 0
    const dx = edge(x, bounds.left, bounds.right),
      dy = edge(y, bounds.top, bounds.bottom)
    if (dx || dy) {
      grid.scrollBy(dx, dy)
      anim = requestAnimationFrame(locate)
    }
  }
  function track(e: PointerEvent) {
    x = e.clientX
    y = e.clientY
    cancelAnimationFrame(anim)
    locate()
  }
  function finish(e: PointerEvent) {
    if (e.type === 'pointerup') {
      track(e)
      movePanel(
        pane,
        all.value.findIndex((p) => p.key === over.value),
      )
    }
    cancelAnimationFrame(anim)
    dragging.value = ''
    over.value = ''
    grip.removeEventListener('pointermove', track)
    grip.removeEventListener('pointerup', finish)
    grip.removeEventListener('lostpointercapture', finish)
  }
  grip.addEventListener('pointermove', track)
  grip.addEventListener('pointerup', finish)
  grip.addEventListener('lostpointercapture', finish)
}
const active = computed(() => panels.value.map((p) => p.site.id))
const { full, workspaceFull, toggleFull, leaveWindow } = useFullscreen(
  toast,
  () => prefs.value.panelFullscreen,
)
watch(
  [all, () => prefs.value.replyTimeoutMinutes],
  ([panes, minutes]) => {
    for (const pane of panes) pane.replyTimeoutMinutes = minutes
  },
  { flush: 'sync' },
)
watch(all, (panes) => {
  if (full.value && !panes.some((p) => p.key === full.value)) void leaveWindow()
})
const question = ref('')
const clipboard = navigator.clipboard
const previous = shallowRef<Round>()
const input = ref<InstanceType<typeof QuestionInput>>()
const presetsOpen = ref(false)
const activePreset = computed(() => prefs.value.presets.find((p) => matchesPreset(prefs.value, p)))
const summary = computed(() => selectedSummary(prefs.value))
const discussion = ref(false)
const preview = ref<HTMLDialogElement>()
const phase = ref('')
const modes = [
  { id: 'normal', text: '普通提问', icon: PhPaperPlaneTilt },
  { id: 'auto', text: '自动总结', icon: PhSparkle },
  { id: 'discuss', text: '讨论模式', icon: PhChatsCircle },
] as const
const mode = computed(() => (discussion.value ? modes[2] : prefs.value.auto ? modes[1] : modes[0]))
function selectMode(id: string) {
  discussion.value = id === 'discuss'
  prefs.value.auto = id === 'auto'
}
const settings = ref('')
const selectorSite = ref('')
function openSettings(section: string) {
  if (phase.value) return toast('请先停止讨论')
  settings.value = section
}
function openSelectors(id: string) {
  selectorSite.value = id
  openSettings('selectors')
}
function applySelectors(id: string, values: SelectorValues) {
  if (phase.value) return toast('请先停止讨论')
  saveSelectors(prefs.value, id, values)
  // The active pane and its browser connection share a Site for the entire session.
  for (const pane of all.value) {
    if (pane.site.id === id) setSelectors(pane.site, values)
  }
  settings.value = ''
  toast('已保存 ' + resolve(id).name + ' 的选择器')
}
const inspectSelectors: InspectSelectors = async (id, selectors) => {
  const pane =
    panels.value.find((p) => p.site.id === id) ||
    (merged.value?.site.id === id ? merged.value : undefined)
  if (!pane?.link.connected) throw Error('请先连接 ' + resolve(id).name + ' 面板')
  return pane.link.inspect(selectors)
}
const notice = ref('')
const peeked = ref(false)
const toolbar = ref<HTMLElement>()
let peekTimer = 0
let revealedAt = 0
function revealToolbar() {
  clearTimeout(peekTimer)
  revealedAt = Date.now()
  peeked.value = true
}
function hideToolbar() {
  clearTimeout(peekTimer)
  peekTimer = window.setTimeout(() => {
    if (!document.querySelector(':popover-open,dialog[open]')) peeked.value = false
  }, 220)
}
function trackPointer(e: PointerEvent) {
  // 收起动画中 rect.bottom 会从 0 长到工具栏高度，用它判断会在唤出的同一帧又收起。
  if (!peeked.value || Date.now() - revealedAt < 200) return
  if (document.querySelector(':popover-open,dialog[open]')) return
  const height = toolbar.value?.offsetHeight ?? 0
  if (e.clientY > height + 4) peeked.value = false
}
onMounted(() => window.addEventListener('pointermove', trackPointer, { passive: true }))
onBeforeUnmount(() => window.removeEventListener('pointermove', trackPointer))
watch(
  () => prefs.value.toolbar,
  (value) => {
    if (value === 'fixed') peeked.value = false
  },
)
const loaded = ref(false)
const locked = ref(false)
const selected = computed(() =>
  panels.value.filter((p) => !prefs.value.excluded.includes(p.site.id)),
)
function toggleRecipient(id: string) {
  const { excluded } = prefs.value
  prefs.value.excluded = excluded.includes(id)
    ? excluded.filter((k) => k !== id)
    : [...excluded, id]
}
const busy = computed(() => !!phase.value || locked.value || all.value.some((p) => p.inProgress))
const layouts = [
  { id: 'columns', text: '并排', icon: PhColumns },
  { id: 'grid', text: '网格', icon: PhSquaresFour },
  { id: 'rows', text: '上下', icon: PhRows },
] as const
const layout = computed(() => layouts.find((l) => l.id === prefs.value.layout) || layouts[0])
const allowSend = computed(() => !busy.value && question.value.trim() && selected.value.length)
const manual = shallowRef<Pane>()
const pasted = ref('')
watch(settings, () => {
  if (settings.value) notice.value = ''
})
const pasteDialog = ref<HTMLDialogElement>()
let timer: number
function toast(text: string) {
  notice.value = text
  clearTimeout(timer)
  timer = window.setTimeout(() => (notice.value = ''), 3700)
}
async function run(action: () => Promise<unknown>) {
  try {
    await action()
  } catch (e) {
    toast(message(e))
  }
}
function options(patch: Partial<Preferences>) {
  if (patch.auto !== undefined) discussion.value = false
  prefs.value = { ...prefs.value, ...patch }
  if (patch.startup === 'embed') {
    // Keep open conversations and drafts in their current browser context.
    for (const pane of panels.value) {
      if (!pane.tabOnly && pane.mode === 'reader' && !pane.messages.length && !pane.link.hasTab)
        pane.reset()
    }
  }
}
function resetSettings() {
  if (busy.value) return toast('请等待本轮完成')
  if (!confirm('重置所有设置？网站组合、模板、自定义网站、选择器和面板尺寸都会恢复默认。')) return
  discussion.value = false
  panels.value.forEach((p) => p.dispose())
  forgetFusion()
  previous.value = undefined
  prefs.value = preferences()
  panels.value = prefs.value.active.map((id) => createPane(resolve(id)))
  toast('已恢复默认设置')
}
function savePanels(next: Pane[]) {
  panels.value = next
  const ids = next.map((p) => p.site.id)
  options({ active: ids, excluded: prefs.value.excluded.filter((id) => ids.includes(id)) })
}
async function applyPreset(p: Preset) {
  if (busy.value) return
  presetsOpen.value = false
  const before = panels.value
  const removing = before.filter((pane) => !p.active.includes(pane.site.id))
  const dropSummary =
    merged.value &&
    (merged.value.site.id !== p.target ||
      removing.some((pane) => previous.value?.sources.some((s) => s.id === pane.site.id)))
  const names = removing.map((pane) => pane.name)
  if (dropSummary && merged.value) names.push(merged.value.name)
  if (
    names.length &&
    !confirm(
      '切换到「' + p.name + '」会关闭 ' + names.join('、') + '，未保存的草稿可能丢失。继续？',
    )
  )
    return
  const ids = [...new Set([...p.active, p.target])]
  locked.value = true
  try {
    const [site, ...rest] = ids.map(resolve)
    await requestAccess(site, ...rest)
    if (
      before !== panels.value ||
      all.value.some((pane) => pane.inProgress) ||
      !prefs.value.presets.includes(p)
    )
      return
    const next = p.active.map(
      (id) => before.find((pane) => pane.site.id === id) ?? createPane(resolve(id)),
    )
    for (const pane of removing) {
      invalidate(pane)
      pane.dispose()
    }
    if (dropSummary) forgetFusion()
    const weights = { ...prefs.value.weights }
    for (const key of [...p.active, p.target + ':fusion']) delete weights[key]
    panels.value = next
    options({
      active: [...p.active],
      excluded: [...p.excluded],
      weights: { ...weights, ...p.weights },
      layout: p.layout,
      target: p.target,
      summaryId: p.summaryId,
      fusionPosition: p.fusionPosition,
    })
    toast('已切换到「' + p.name + '」')
  } finally {
    locked.value = false
  }
}
function setLayout(id: Layout) {
  prefs.value.layout = id
}
watch(
  prefs,
  () => {
    if (loaded.value)
      void chrome.storage.local
        .set({ preferences: JSON.parse(JSON.stringify(prefs.value)) })
        .catch(() => toast('设置保存失败'))
  },
  { deep: true, flush: 'sync' },
)

onMounted(async () => {
  const saved = await chrome.storage.local.get('preferences')
  prefs.value = preferences(saved.preferences as Partial<Preferences>)
  panels.value = prefs.value.active.map((id) => createPane(resolve(id)))
  loaded.value = true
  window.addEventListener('keydown', shortcut, true)
  window.addEventListener('pagehide', disposeWorkspace)
  await nextTick()
  input.value?.focus()
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', shortcut, true)
  window.removeEventListener('pagehide', disposeWorkspace)
  clearTimeout(timer)
  clearTimeout(peekTimer)
  disposeWorkspace()
})
function disposeWorkspace() {
  previous.value = undefined
  phase.value = ''
  all.value.forEach((p) => p.dispose())
}
function forgetFusion() {
  merged.value?.dispose()
  merged.value = undefined
}
function invalidate(pane: Pane) {
  if (previous.value?.sources.some((s) => s.id === pane.site.id)) previous.value = undefined
}
function close(pane: Pane) {
  if (phase.value) return toast('请先停止讨论')
  if (pane.fusion) return forgetFusion()
  if (panels.value.length === 1) return toast('至少保留一个网站')
  if (pane.inProgress && !confirm('关闭正在生成的面板？')) return
  pane.dispose()
  invalidate(pane)
  savePanels(panels.value.filter((p) => p !== pane))
}
function reset(pane: Pane) {
  if (phase.value) return toast('请先停止讨论')
  if (pane.inProgress) return
  if (!pane.fusion) invalidate(pane)
  pane.reset()
}
function resetAll() {
  if (busy.value) return
  if (prefs.value.confirmReset && !confirm('为所有网站新建会话？当前对比将被清空。')) return
  panels.value.forEach(reset)
  forgetFusion()
  previous.value = undefined
  input.value?.focus()
}
async function choose(s: Site, replace?: Pane) {
  if (phase.value) throw Error('请先停止讨论')
  if (replace?.site.id === s.id) return
  if (replace?.fusion) {
    await setTarget(s)
    if (merged.value && merged.value.site.id !== s.id) {
      forgetFusion()
      toast('已选择 ' + s.name + '，点击生成总结')
    }
    return
  }
  await requestAccess(s)
  if (phase.value || active.value.includes(s.id)) return
  const pane = createPane(resolve(s.id))
  if (replace) {
    replace.dispose()
    invalidate(replace)
    savePanels(panels.value.map((p) => (p === replace ? pane : p)))
  } else savePanels([...panels.value, pane])
  await nextTick()
  document.getElementById(pane.key)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}
async function setTarget(s: Site) {
  await requestAccess(s)
  prefs.value.target = s.id
}
async function saveSite(s: Site) {
  if (busy.value) throw Error('请等待本轮完成')
  const old = prefs.value.sites.find((t) => t.id === s.id)
  if (old && old.url === s.url && old.name === s.name) return applySelectors(s.id, overridesFor(s))
  await requestAccess(s)
  if (old) {
    prefs.value.sites = prefs.value.sites.map((t) => (t.id === s.id ? s : t))
    savePanels(
      panels.value.map((p) => {
        if (p.site.id !== s.id) return p
        invalidate(p)
        p.dispose()
        return createPane(resolve(s.id))
      }),
    )
    if (merged.value?.site.id === s.id) forgetFusion()
    if (!sites.value.some((t) => new URL(t.url).origin === new URL(old.url).origin))
      await revoke(old)
  } else {
    prefs.value.sites.push(s)
    savePanels([...panels.value, createPane(resolve(s.id))])
  }
  settings.value = ''
}
async function removeSite(s: Site) {
  if (busy.value) throw Error('请等待本轮完成')
  if (!confirm('删除「' + s.name + '」及其面板？')) return
  const pane = panels.value.find((p) => p.site.id === s.id)
  if (pane) {
    if (panels.value.length === 1) savePanels([...panels.value, createPane(resolve('deepseek'))])
    close(pane)
  }
  if (merged.value?.site.id === s.id) forgetFusion()
  if (prefs.value.target === s.id) prefs.value.target = 'deepseek'
  prefs.value.sites = prefs.value.sites.filter((t) => t.id !== s.id)
  prefs.value.presets = readLibrary(prefs.value, new Set(sites.value.map((s) => s.id))).presets
  if (!sites.value.some((t) => new URL(t.url).origin === new URL(s.url).origin)) await revoke(s)
}

const bindings = computed(() => {
  const actions = new Map<string, ShortcutAction>()
  const p = prefs.value
  if (p.shortcuts) {
    for (const [action] of [...workspaceShortcuts, ...presetShortcuts.slice(0, p.presets.length)]) {
      actions.set(p[action], action)
    }
  }
  return actions
})
const shortcutCodes = computed(() => [...bindings.value.keys()])
function presetKey(index: number) {
  const slot = presetShortcuts[index]
  return prefs.value.shortcuts && slot ? shortcutLabel(prefs.value[slot[0]]) : ''
}
function cycleLayout() {
  const narrow = window.innerWidth <= 780
  const current = layout.value.id
  if (all.value.length === 2 || narrow) {
    const stacked = current === 'rows' || (narrow && current === 'grid')
    setLayout(stacked ? 'columns' : 'rows')
  } else {
    setLayout(layouts[(layouts.indexOf(layout.value) + 1) % layouts.length].id)
  }
  toast(layout.value.text + '布局')
}
function shortcut(e: KeyboardEvent) {
  const code = command(e)
  if (
    !code ||
    (e.target instanceof HTMLElement && e.target.closest('.menu,dialog,[contenteditable=true]'))
  )
    return
  dispatchShortcut(code, e)
}
function dispatchShortcut(code: string, event?: KeyboardEvent) {
  const action = bindings.value.get(code)
  if (
    !action ||
    (full.value && action !== 'fullscreenShortcut') ||
    settings.value ||
    presetsOpen.value ||
    manual.value ||
    preview.value?.open
  )
    return
  if (document.querySelector('button[aria-expanded="true"] + .menu[popover]')) return
  event?.preventDefault()
  if (event?.repeat) return
  switch (action) {
    case 'focusShortcut':
    case 'templatesShortcut':
      if (prefs.value.hideComposer) prefs.value.hideComposer = false
      nextTick(() =>
        action === 'focusShortcut' ? input.value?.focus() : input.value?.openTemplates(),
      )
      break
    case 'summaryShortcut':
      void run(fuse)
      break
    case 'newChatShortcut':
      resetAll()
      break
    case 'fullscreenShortcut':
      void toggleFull()
      break
    case 'layoutShortcut':
      cycleLayout()
      break
    default: {
      const preset = prefs.value.presets[presetShortcuts.findIndex(([key]) => key === action)]
      if (preset) void run(() => applyPreset(preset))
    }
  }
}
function deliver(p: Pane, round: Round) {
  const review = round.reviews?.get(p.site.id)
  return review
    ? p.send(round.id, review, '交叉评审 · ' + round.question)
    : p.send(round.id, round.question)
}
function stopDiscussion() {
  if (!phase.value) return
  phase.value = ''
  all.value.forEach((p) => p.stopWaiting())
  toast('已停止讨论，已发送的请求可能仍在官网生成')
}
function confirmDiscussion() {
  preview.value?.close()
  void run(() => send(true))
}
async function send(confirmed = false) {
  if (!allowSend.value) return
  const recipients = selected.value
  const discuss = discussion.value
  if (discuss && recipients.length < 2) return toast('讨论至少需要两个网站')
  const pending = recipients.find((p) => p.needsChoice && !p.connecting)
  if (pending) {
    document.getElementById(pending.key)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    return toast('请先选择' + pending.name + '的官网标签页')
  }
  if (discuss && !confirmed) return preview.value?.showModal()
  const site = target.value
  const template = summary.value.text
  const auto = prefs.value.auto
  const sessions = recipients.map((p) => p.session)
  let round: Round = {
    id: crypto.randomUUID(),
    question: question.value.trim(),
    sources: recipients.map((p) => p.site),
  }
  previous.value = round
  forgetFusion()
  question.value = ''
  if (discuss) phase.value = '1/3 独立回答'
  const current = () =>
    previous.value === round &&
    (!discuss || (!!phase.value && recipients.every((p, i) => p.session === sessions[i])))
  try {
    await Promise.all(recipients.map((p) => deliver(p, round)))
    if (!current()) return
    if (recipients.every((p) => p.reply?.stage === 'failed' && !p.reply.sent) && !question.value)
      question.value = round.question
    if (discuss) {
      round = reviewRound(round, recipients)
      previous.value = round
      phase.value = '2/3 交叉评审'
      await Promise.all(recipients.map((p) => deliver(p, round)))
      if (!current()) return
      phase.value = '3/3 生成总结'
      await sendSummary(site, template, round, current)
    } else if (
      auto &&
      recipients.every((p) => p.reply?.id === round.id && p.reply.stage === 'done')
    ) {
      await sendSummary(site, template, round, current)
    }
  } finally {
    if (discuss && previous.value === round) phase.value = ''
  }
}
async function fuse() {
  const round = previous.value
  if (!round) throw Error('请先发送问题')
  if (busy.value) return
  const site = target.value
  const template = summary.value.text
  const failed = panels.value.filter(
    (p) =>
      p.reply?.id === round.id &&
      p.reply.stage === 'failed' &&
      round.sources.some((s) => s.id === p.site.id),
  )
  if (failed.length) {
    await Promise.all(failed.map((p) => p.reread(true)))
    if (previous.value !== round || busy.value) return
    const missing = failed.filter((p) => p.reply?.stage === 'failed')
    if (missing.length) {
      document
        .getElementById(missing[0].key)
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      throw Error(missing.map((p) => p.name).join('、') + ' 的本轮回答未同步，请检查官网或补录')
    }
  }
  await sendSummary(site, template, round, () => previous.value === round)
}
async function sendSummary(site: Site, template: string, round: Round, current: () => boolean) {
  const prompt = compose(template, round, panels.value)
  locked.value = true
  try {
    if (!(await access(site))) throw Error('请重新选择并授权网站')
    if (!current()) return
    forgetFusion()
    const panel = createPane(site, true, true)
    merged.value = panel
    await nextTick()
    if (!current() || merged.value !== panel) return
    document.getElementById(panel.key)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    await panel.send(crypto.randomUUID(), prompt, round.question)
  } finally {
    locked.value = false
  }
}
async function retry(p: Pane) {
  if (phase.value) throw Error('请先停止讨论')
  if (p.fusion) return fuse()
  const round = previous.value
  if (!round || p.reply?.id !== round.id || p.reply.sent) throw Error('请重新提问')
  await deliver(p, round)
}
async function editReply(p: Pane) {
  if (phase.value) throw Error('请先停止讨论')
  if (!previous.value || p.reply?.id !== previous.value.id) throw Error('本轮未向该网站提问')
  pasted.value = p.reply.text
  manual.value = p
  await nextTick()
  pasteDialog.value?.showModal()
}
function confirmReply() {
  if (!manual.value?.reply || !pasted.value.trim()) return
  Object.assign(manual.value.reply, {
    text: pasted.value.trim(),
    error: undefined,
    stage: 'done',
    edited: true,
  })
  pasteDialog.value?.close()
}
</script>
<template>
  <main v-if="loaded" :class="{ peek: prefs.toolbar === 'auto', bare: prefs.hideComposer }">
    <div v-if="prefs.toolbar === 'auto'" class="peek-zone" @pointerenter="revealToolbar"></div>
    <header ref="toolbar" class="toolbar" :class="{ open: peeked }" @pointerleave="hideToolbar">
      <div class="brand"><img src="/icon.png" alt="" />AskOrbit</div>
      <div class="divider"></div>
      <button
        class="ghost"
        title="全部新建会话"
        aria-label="新建会话"
        :disabled="busy"
        @click="resetAll"
      >
        <PhNotePencil />新建会话
      </button>
      <Menu class="ghost presets" title="网站组合" :disabled="busy">
        <template #button
          ><PhStack /><span class="truncate">{{ activePreset?.name || '网站组合' }}</span
          ><PhCaretDown class="tiny"
        /></template>
        <button
          v-for="(item, i) in prefs.presets"
          :key="item.id"
          :class="{ current: matchesPreset(prefs, item) }"
          :title="item.active.map((id) => resolve(id).name).join(' · ')"
          @click="run(() => applyPreset(item))"
        >
          <span class="truncate">{{ item.name }}</span>
          <span class="mini-sites"
            ><SiteIcon
              v-for="id in item.active.slice(0, 4)"
              :key="id"
              :id="id"
              :class="{ excluded: item.excluded.includes(id) }"
          /></span>
          <PhCheck v-if="matchesPreset(prefs, item)" class="end" />
          <kbd v-else-if="presetKey(i)">{{ presetKey(i) }}</kbd>
        </button>
        <hr v-if="prefs.presets.length" />
        <button @click="presetsOpen = true"><PhFloppyDisk />保存与管理组合</button>
      </Menu>
      <div class="end tools">
        <Menu class="ghost" title="添加面板" :disabled="!!phase"
          ><template #button><PhPlus /><span>添加网站</span></template>
          <Choices
            :sites="sites"
            :skip="active"
            @pick="(s) => run(() => choose(s))"
            @add="settings = 'edit'"
          />
        </Menu>
        <Menu class="ghost" title="页面布局">
          <template #button
            ><component :is="layout.icon" /><span>{{ layout.text }}</span
            ><PhCaretDown class="tiny"
          /></template>
          <button
            v-for="l in layouts"
            :key="l.id"
            :class="{ current: layout.id === l.id }"
            @click="setLayout(l.id)"
          >
            <component :is="l.icon" />{{ l.text }}<PhCheck class="end" v-if="layout.id === l.id" />
          </button>
        </Menu>
        <div class="divider"></div>
        <button
          class="icon"
          :title="workspaceFull ? '退出工作台全屏' : '工作台全屏'"
          @click="toggleFull()"
        >
          <PhArrowsInSimple v-if="workspaceFull" /><PhArrowsOutSimple v-else />
        </button>
        <button class="icon" title="设置" :disabled="!!phase" @click="settings = 'general'">
          <PhGearSix />
        </button>
      </div>
    </header>
    <div class="panels" :class="[layout.id, { dragging }]" :style="panelsStyle">
      <Panel
        v-for="p in mounted"
        :key="p.key"
        :id="p.key"
        :style="{ order: all.indexOf(p) }"
        :class="{
          moving: dragging === p.key,
          destination: over === p.key && dragging !== p.key,
        }"
        :position="all.indexOf(p)"
        :count="all.length"
        @drag="(e) => dragStart(e, p)"
        @move="(step) => movePanel(p, all.indexOf(p) + step)"
        :pane="p"
        :sites="sites"
        :active="active"
        :full="full === p.key"
        :shortcut-codes="shortcutCodes"
        @shortcut="dispatchShortcut"
        :full-mode="prefs.panelFullscreen"
        :reader="reader"
        :weight="weightOf(p)"
        :total-weight="totalWeight"
        :min-size="prefs.minPane"
        :axis="layout.id === 'grid' ? undefined : layout.id === 'rows' ? 'y' : 'x'"
        @weight="(weight) => setWeight(p, weight)"
        @close="close(p)"
        @full="toggleFull(p.key)"
        @reset="reset(p)"
        @change="(s) => run(() => choose(s, p))"
        @custom="openSettings('edit')"
        @selectors="openSelectors(p.site.id)"
        @retry="run(() => retry(p))"
        @manual="run(() => editReply(p))"
        @toast="toast"
      />
    </div>
    <div v-if="!prefs.hideComposer" class="composer">
      <QuestionInput
        ref="input"
        v-model="question"
        :prefs="prefs"
        :followup="!!previous"
        @send="run(send)"
        @configure="openSettings('questions')"
      />
      <div class="controls">
        <div class="recipients">
          <button
            v-for="p in panels"
            :key="p.key"
            class="chip"
            :disabled="!!phase"
            :aria-pressed="selected.includes(p)"
            :title="(selected.includes(p) ? '取消发送给' : '发送给') + p.name"
            @click="toggleRecipient(p.site.id)"
          >
            <SiteIcon :id="p.site.id" /><span class="truncate">{{ p.name }}</span
            ><PhCheck v-if="selected.includes(p)" weight="bold" />
          </button>
        </div>
        <button
          v-if="question"
          class="icon copy"
          title="复制问题"
          @click="
            run(async () => {
              await clipboard.writeText(question)
              toast('问题已复制')
            })
          "
        >
          <PhCopy />
        </button>
        <template v-if="phase">
          <strong class="phase" role="status"><PhCircleNotch class="spin" />{{ phase }}</strong>
          <button class="soft red" @click="stopDiscussion"><PhStopCircle />停止讨论</button>
        </template>
        <template v-else>
          <Menu
            class="ghost mode"
            :class="{ current: discussion || prefs.auto }"
            title="提问模式"
            :disabled="busy"
          >
            <template #button
              ><component :is="mode.icon" /><span>{{ mode.text }}</span
              ><PhCaretDown class="tiny"
            /></template>
            <button
              v-for="m in modes"
              :key="m.id"
              :class="{ current: mode.id === m.id }"
              @click="selectMode(m.id)"
            >
              <component :is="m.icon" />{{ m.text }}<PhCheck class="end" v-if="mode.id === m.id" />
            </button>
          </Menu>
          <div class="combine">
            <button
              class="merge"
              title="总结本轮回答"
              :disabled="!previous || busy"
              @click="run(fuse)"
            >
              <PhSparkle weight="fill" />总结
            </button>
            <Menu
              class="target summary-template"
              :title="'总结模板 · ' + summary.name"
              aria-label="总结模板"
            >
              <template #button
                ><PhListChecks /><span class="truncate">{{ summary.name }}</span
                ><PhCaretDown class="tiny"
              /></template>
              <button
                v-for="item in summaries(prefs)"
                :key="item.id"
                :class="{ current: summary.id === item.id }"
                @click="prefs.summaryId = item.id"
              >
                <span class="truncate">{{ item.name }}</span><PhCheck
                  class="end"
                  v-if="summary.id === item.id"
                />
              </button>
              <hr />
              <button @click="settings = 'fusion'"><PhGearSix />管理总结模板</button>
            </Menu>
            <Menu class="target" title="选择总结网站"
              ><template #button
                ><SiteIcon :id="target.id" /><span class="truncate">{{ target.name }}</span
                ><PhCaretDown class="tiny"
              /></template>
              <button @click="settings = 'fusion'"><PhGearSix />总结设置</button>
              <hr />
              <Choices
                :active="target.id"
                :sites="sites"
                @pick="(s) => run(() => setTarget(s))"
                @add="settings = 'edit'"
              />
            </Menu>
          </div>
          <button
            class="primary send"
            :title="prefs.enter ? 'Enter 发送 · Shift + Enter 换行' : 'Ctrl / ⌘ + Enter 发送'"
            :disabled="!allowSend"
            @click="run(send)"
          >
            <PhCircleNotch v-if="busy" class="spin" /><PhPaperPlaneTilt
              v-else
              weight="fill"
            /><span>{{ busy ? '生成中' : discussion ? '发起讨论' : '发送' }}</span>
          </button>
        </template>
      </div>
    </div>
    <Presets
      v-if="presetsOpen"
      :prefs="prefs"
      :busy="busy"
      :sites="sites"
      @close="presetsOpen = false"
      @save="prefs.presets = $event"
      @apply="(p) => run(() => applyPreset(p))"
    />
    <dialog ref="preview" @click.self="preview?.close()" class="discussion">
      <div class="modal options">
        <header>
          <h2>发起讨论</h2>
          <button class="icon end" title="关闭" @click="preview?.close()"><PhX /></button>
        </header>
        <p class="question-preview">{{ question.trim() }}</p>
        <div class="step">
          <strong>1 · 独立回答</strong>
          <div class="participants">
            <span v-for="p in selected" :key="p.key"><SiteIcon :id="p.site.id" />{{ p.name }}</span>
          </div>
        </div>
        <div class="step">
          <strong>2 · 交叉评审</strong>
          <p>每个参与网站都会收到其他参与网站的首轮回答，并修订自己的答案。</p>
        </div>
        <div class="step">
          <strong>3 · {{ summary.name }}</strong>
          <p>
            将原始问题和全部修订回答发送给 <b>{{ target.name }}</b> 总结。
          </p>
        </div>
        <footer>
          <span>共 {{ selected.length * 2 + 1 }} 次提问</span>
          <button class="ghost end" @click="preview?.close()">取消</button>
          <button class="primary" @click="confirmDiscussion">确认并开始</button>
        </footer>
      </div>
    </dialog>
    <Settings
      v-if="settings"
      :page="settings"
      :selector-site="settings === 'selectors' ? selectorSite : active[0]"
      :inspect="inspectSelectors"
      @save-selectors="applySelectors"
      :notice="notice"
      :prefs="prefs"
      :sites="sites"
      :target="target"
      @options="options"
      @reset="resetSettings"
      @target="(s) => run(() => setTarget(s))"
      @save-site="(s) => run(() => saveSite(s))"
      @remove="(s) => run(() => removeSite(s))"
      @close="settings = ''"
      @toast="toast"
    />
    <dialog ref="pasteDialog" @close="manual = undefined">
      <form v-if="manual" class="modal options" @submit.prevent="confirmReply">
        <header>
          <h2>补录 · {{ manual.name }}</h2>
          <button type="button" class="icon end" title="关闭" @click="pasteDialog?.close()">
            <PhX />
          </button>
        </header>
        <textarea
          v-model="pasted"
          rows="10"
          aria-label="本轮回答"
          placeholder="粘贴本轮回答"
        ></textarea>
        <footer><button class="primary" :disabled="!pasted.trim()">保存回答</button></footer>
      </form>
    </dialog>
    <p v-if="notice" class="toast" role="status">{{ notice }}</p>
  </main>
</template>
