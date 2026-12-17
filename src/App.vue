<script setup lang="ts">
import { computed, nextTick, onMounted, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import {
  PhCaretDown,
  PhCheck,
  PhGearSix,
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
watch(all, (panes) => {
  if (full.value && !panes.some((p) => p.key === full.value)) void leaveWindow()
})
const question = ref('')
const clipboard = navigator.clipboard
const previous = shallowRef<Round>()
const input = ref<HTMLTextAreaElement>()
const settings = ref('')
const selectorSite = ref('')
function openSelectors(id: string) {
  selectorSite.value = id
  settings.value = 'selectors'
}
function applySelectors(id: string, values: SelectorValues) {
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
const selected = computed(() => panels.value.filter((p) => p.selected))
const busy = computed(() => locked.value || all.value.some((p) => p.inProgress))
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
  Object.assign(prefs.value, patch)
  if (patch.startup === 'embed') {
    // Keep open conversations and drafts in their current browser context.
    for (const pane of panels.value) {
      if (!pane.tabOnly && pane.mode === 'reader' && !pane.messages.length && !pane.link.hasTab)
        pane.reset()
    }
  }
}
function resetSettings() {
  if (!confirm('重置所有设置？自定义网站、选择器和面板尺寸都会恢复默认。')) return
  panels.value.forEach((p) => p.dispose())
  forgetFusion()
  previous.value = undefined
  prefs.value = preferences()
  panels.value = prefs.value.active.map((id) => createPane(resolve(id)))
  toast('已恢复默认设置')
}
function savePanels(next: Pane[]) {
  panels.value = next
  options({ active: next.map((p) => p.site.id) })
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
  input.value?.focus()
})
onBeforeUnmount(() => {
  all.value.forEach((p) => p.dispose())
})
// Clear helper tabs on workspace navigation/reload, as well as on tab close.
window.addEventListener('pagehide', () => all.value.forEach((p) => p.dispose()))
function forgetFusion() {
  merged.value?.dispose()
  merged.value = undefined
}
function invalidate(pane: Pane) {
  if (previous.value?.sources.some((s) => s.id === pane.site.id)) previous.value = undefined
}
function close(pane: Pane) {
  if (pane.fusion) return forgetFusion()
  if (panels.value.length === 1) return toast('至少保留一个网站')
  if (pane.inProgress && !confirm('关闭正在生成的面板？')) return
  pane.dispose()
  invalidate(pane)
  savePanels(panels.value.filter((p) => p !== pane))
}
function reset(pane: Pane) {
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
  if (active.value.includes(s.id)) return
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
  if (!sites.value.some((t) => new URL(t.url).origin === new URL(s.url).origin)) await revoke(s)
}

function resize() {
  if (!input.value) return
  input.value.style.height = 'auto'
  input.value.style.height = Math.min(input.value.scrollHeight, 160) + 'px'
}
function keydown(e: KeyboardEvent) {
  if (e.key !== 'Enter' || e.isComposing || e.shiftKey || e.keyCode === 229) return
  if (prefs.value.enter || e.metaKey || e.ctrlKey) {
    e.preventDefault()
    void run(send)
  }
}
async function send() {
  if (!allowSend.value) return
  const recipients = selected.value
  if (!recipients.length) return
  const pending = recipients.find((p) => p.needsChoice && !p.connecting)
  if (pending) {
    document.getElementById(pending.key)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    return toast('请先选择' + pending.name + '的官网标签页')
  }
  const round = {
    id: crypto.randomUUID(),
    question: question.value.trim(),
    sources: recipients.map((p) => p.site),
  }
  previous.value = round
  forgetFusion()
  question.value = ''
  await nextTick()
  resize()
  await Promise.all(recipients.map((p) => p.send(round.id, round.question)))
  if (previous.value !== round) return
  if (recipients.every((p) => p.reply?.stage === 'failed' && !p.reply.sent) && !question.value) {
    question.value = round.question
    await nextTick()
    resize()
  }
  if (
    prefs.value.auto &&
    recipients.every((p) => p.reply?.id === round.id && p.reply.stage === 'done')
  )
    await fuse()
}
async function fuse() {
  const round = previous.value
  if (!round) throw Error('请先发送问题')
  if (busy.value) return
  const prompt = compose(prefs.value.prompt, round, panels.value)
  const site = target.value
  locked.value = true
  try {
    if (!(await access(site))) throw Error('请重新选择并授权网站')
    forgetFusion()
    const panel = createPane(site, true, true)
    merged.value = panel
    await nextTick()
    document.getElementById(panel.key)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    await panel.send(crypto.randomUUID(), prompt, round.question)
  } finally {
    locked.value = false
  }
}
async function retry(p: Pane) {
  if (p.fusion) return fuse()
  const round = previous.value
  if (!round || p.reply?.id !== round.id || p.reply.sent) throw Error('请重新提问')
  await p.send(round.id, round.question)
}
async function editReply(p: Pane) {
  if (!previous.value || p.reply?.id !== previous.value.id) throw Error('本轮未向该网站提问')
  pasted.value = p.reply.text
  manual.value = p
  await nextTick()
  pasteDialog.value?.showModal()
}
function confirmReply() {
  if (!manual.value?.reply || !pasted.value.trim()) return
  Object.assign(manual.value.reply, { text: pasted.value.trim(), error: undefined, stage: 'done' })
  pasteDialog.value?.close()
}
</script>
<template>
  <main v-if="loaded" :class="{ peek: prefs.toolbar === 'auto', bare: prefs.hideComposer }">
    <div v-if="prefs.toolbar === 'auto'" class="peek-zone" @pointerenter="revealToolbar"></div>
    <header ref="toolbar" class="toolbar" :class="{ open: peeked }" @pointerleave="hideToolbar">
      <div class="brand"><img src="/icon.png" alt="" />AICompare</div>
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
      <div class="end tools">
        <Menu class="ghost" title="添加面板"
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
        <button class="icon" title="设置" @click="settings = 'general'"><PhGearSix /></button>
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
        @custom="settings = 'edit'"
        @selectors="openSelectors(p.site.id)"
        @retry="run(() => retry(p))"
        @manual="run(() => editReply(p))"
        @toast="toast"
      />
    </div>
    <div v-if="!prefs.hideComposer" class="composer">
      <textarea
        ref="input"
        v-model="question"
        @input="resize"
        rows="1"
        aria-label="提问"
        :placeholder="previous ? '继续追问…' : '输入问题…'"
        @keydown="keydown"
      ></textarea>
      <div class="controls">
        <div class="recipients">
          <button
            v-for="p in panels"
            :key="p.key"
            class="chip"
            :aria-pressed="p.selected"
            :title="(p.selected ? '取消发送给' : '发送给') + p.name"
            @click="p.selected = !p.selected"
          >
            <SiteIcon :id="p.site.id" /><span class="truncate">{{ p.name }}</span
            ><PhCheck v-if="p.selected" weight="bold" />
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
        <div class="combine">
          <button
            class="merge"
            title="总结本轮回答"
            :disabled="!previous || busy"
            @click="run(fuse)"
          >
            <PhSparkle weight="fill" />{{ prefs.auto ? '自动总结' : '总结' }}
          </button>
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
          /><span>{{ busy ? '生成中' : '发送' }}</span>
        </button>
      </div>
    </div>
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
      @save-prompt="
        (value) => {
          prefs.prompt = value
          settings = ''
          toast('已保存总结提示词')
        }
      "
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
