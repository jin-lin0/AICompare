<script setup lang="ts">
import { computed, ref, watch, watchEffect, nextTick, onMounted, onBeforeUnmount } from 'vue'
import {
  PhArrowsInSimple,
  PhArrowsOutSimple,
  PhArrowSquareOut,
  PhArrowClockwise,
  PhCaretDown,
  PhNotePencil,
  PhCopy,
  PhDotsThree,
  PhDotsSixVertical,
  PhArrowUp,
  PhArrowDown,
  PhX,
  PhSparkle,
  PhBrowser,
  PhCircleNotch,
  PhWarningCircle,
  PhPen,
  PhCheckCircle,
  PhStopCircle,
  PhSlidersHorizontal,
} from '@phosphor-icons/vue'
import type { Site, PanelFullscreen } from '../model'
import { type Pane, message } from '../pane'
import Menu from './Menu.vue'
import SiteIcon from './SiteIcon.vue'
import Choices from './Choices.vue'
import Answer from './Answer.vue'
const props = defineProps<{
  pane: Pane
  sites: Site[]
  active: string[]
  shortcutCodes: string[]
  full: boolean
  fullMode: PanelFullscreen
  reader: boolean
  weight: number
  totalWeight: number
  minSize: number
  axis?: 'x' | 'y'
  position: number
  count: number
}>()
const emit = defineEmits<{
  shortcut: [code: string]
  close: []
  full: []
  weight: [weight: number]
  drag: [event: PointerEvent]
  move: [step: number]
  reset: []
  change: [s: Site]
  custom: []
  toast: [s: string]
  retry: []
  manual: []
  selectors: []
}>()
const history = ref<HTMLDivElement>()
const keepBottom = ref(true)
const read = ref(props.reader)
const frame = ref<HTMLIFrameElement>()
const showFrame = computed(() => !!props.pane.frameUrl && !read.value)
watchEffect((onCleanup) => {
  if (!props.shortcutCodes.length || !showFrame.value) return
  const stop = props.pane.link.listenShortcuts(props.shortcutCodes, (code) =>
    emit('shortcut', code),
  )
  if (stop) onCleanup(stop)
})
function ready(event: MessageEvent) {
  if (
    !frame.value ||
    event.source !== frame.value.contentWindow ||
    event.origin !== new URL(props.pane.site.url).origin ||
    event.data?.kind !== 'compare:ready' ||
    (props.pane.status !== '连接中' && props.pane.mode !== 'reader')
  )
    return
  void props.pane.onLoad(frame.value, true)
}
onMounted(() => window.addEventListener('message', ready))
onBeforeUnmount(() => window.removeEventListener('message', ready))
// Keep a manually usable iframe on screen when pairing fails. Only switch to
// the reader once a question actually goes to a fallback tab.
watch(
  () => props.pane.mode === 'reader' && props.pane.inProgress,
  (fallback) => {
    if (fallback) read.value = true
  },
)
const answer = computed(() => props.pane.reply)
const tabIssue = ref('')
async function checkTab() {
  const { pane } = props
  const tab = pane.link.tab
  if (!pane.tabControls || !tab || pane.inProgress) {
    tabIssue.value = ''
    return
  }
  const result = await pane.link.request('ping').catch(() => undefined)
  if (tab !== pane.link.tab || pane.inProgress) return
  tabIssue.value = result?.blocked || ''
}
watch(() => props.pane.link.tab, checkTab, { immediate: true })
onMounted(() => window.addEventListener('focus', checkTab))
onBeforeUnmount(() => window.removeEventListener('focus', checkTab))
const info = computed(() => {
  const { pane } = props
  if (pane.status) return pane.status
  if (pane.inProgress) return answer.value?.text ? '生成中' : '等待回答'
  if (answer.value?.stage === 'done') return '已完成'
  if (tabIssue.value.includes('验证')) return '需验证'
  if (tabIssue.value.includes('登录')) return '需登录'
  if (tabIssue.value) return '官网异常'
  if (!pane.tabMode) return ''
  if (pane.needsChoice) return '待选择'
  return pane.link.tab ? '已连接' : '官网标签页'
})
const openLabel = computed(() => {
  if (info.value === '需验证') return '打开官网验证'
  if (info.value === '需登录') return '打开官网登录'
  if (props.pane.link.tab) return '查看官网标签页'
  return props.pane.needsChoice ? '打开新标签页' : '打开官网标签页'
})
async function run(action: () => Promise<unknown>) {
  try {
    await action()
  } catch (error) {
    emit('toast', message(error))
  }
}
function showReader() {
  read.value = true
  void props.pane.syncReader()
}
async function showOriginal() {
  if (props.pane.mode === 'preparing') return
  if (!props.pane.frameUrl) await props.pane.embed()
  read.value = false
}

async function copyPrompt() {
  await navigator.clipboard.writeText(props.pane.lastPrompt)
  emit('toast', '问题已复制')
  if (!showFrame.value && !props.pane.tabMode) await showOriginal()
}

function copy(text: string) {
  if (!text) return emit('toast', '没有可复制的回答')
  void run(async () => {
    await navigator.clipboard.writeText(text)
    emit('toast', '已复制')
  })
}
watch(
  () => answer.value?.text,
  async () => {
    await nextTick()
    if (history.value && keepBottom.value) history.value.scrollTop = history.value.scrollHeight
  },
)
watch(
  () => props.pane.session,
  () => {
    if (!props.pane.messages.length) read.value = props.reader
  },
)
watch(
  () => props.reader,
  (value) => (read.value = value),
)
watch(
  () => answer.value?.id,
  () => (keepBottom.value = true),
)
function scroll() {
  const el = history.value!
  keepBottom.value = el.scrollHeight - el.scrollTop - el.clientHeight < 64
}
const root = ref<HTMLElement>()
const resizing = ref(false)
const along = computed(() => props.axis === 'y')
let drag: {
  id: number
  from: number
  size: number
  others: number
  room: number
  moved: boolean
} | null = null
let tapAt = 0
function mark(on: boolean) {
  document.body.classList.toggle('resizing', on)
  document.body.classList.toggle('resizing-y', on && along.value)
}
function resizeStart(event: PointerEvent) {
  const el = root.value
  const grid = el?.parentElement
  if (event.button !== 0 || !el || !grid || !props.axis) return
  event.preventDefault()
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  const style = getComputedStyle(grid)
  const gap = parseFloat((along.value ? style.rowGap : style.columnGap) || '') || 0
  const room = (along.value ? grid.clientHeight : grid.clientWidth) - gap * (props.count - 1)
  drag = {
    id: event.pointerId,
    from: along.value ? event.clientY : event.clientX,
    size: along.value ? el.offsetHeight : el.offsetWidth,
    others: Math.max(0.05, props.totalWeight - props.weight),
    room: Math.max(1, room),
    moved: false,
  }
  resizing.value = true
  mark(true)
}
function resizeMove(event: PointerEvent) {
  if (drag?.id !== event.pointerId) return
  const delta = (along.value ? event.clientY : event.clientX) - drag.from
  if (Math.abs(delta) > 3) drag.moved = true
  const floor = Math.max(0.05, props.minSize / drag.room)
  const share = Math.min(0.92, Math.max(floor, (drag.size + delta) / drag.room))
  const weight = (share * drag.others) / (1 - share)
  if (Math.abs(weight - props.weight) > 0.004) emit('weight', weight)
}
function resizeEnd(event: PointerEvent) {
  if (drag?.id !== event.pointerId) return
  if (!drag.moved) {
    if (Date.now() - tapAt < 400) emit('weight', 1)
    tapAt = Date.now()
  }
  drag = null
  resizing.value = false
  mark(false)
}
function nudge(event: KeyboardEvent) {
  const back = along.value ? 'ArrowUp' : 'ArrowLeft'
  const forward = along.value ? 'ArrowDown' : 'ArrowRight'
  if (event.key !== back && event.key !== forward) return
  event.preventDefault()
  const weight = props.weight * (event.key === back ? 1 / 1.15 : 1.15)
  emit('weight', Math.min(10, Math.max(0.2, weight)))
}
onBeforeUnmount(() => mark(false))
</script>
<template>
  <div class="cell" ref="root">
    <section
      class="pane"
      :class="{ fusion: pane.fusion, expanded: full, resizing }"
      :aria-label="pane.name"
    >
      <header class="bar">
        <button
          v-if="count > 1 && !full"
          class="icon grip"
          title="拖动排序"
          aria-label="拖动排序，或用方向键移动"
          @pointerdown="emit('drag', $event)"
          @keydown.left.up.prevent="emit('move', -1)"
          @keydown.right.down.prevent="emit('move', 1)"
        >
          <PhDotsSixVertical weight="bold" />
        </button>
        <Menu
          class="site-button"
          :title="pane.fusion ? '总结网站' : '切换网站'"
          :disabled="pane.inProgress"
        >
          <template #button
            ><SiteIcon :id="pane.site.id" /><strong class="truncate">{{ pane.site.name }}</strong>
            <PhCaretDown v-if="!pane.fusion" /><span v-else class="tag"
              ><PhSparkle weight="fill" />总结</span
            ></template
          >
          <Choices
            :active="pane.site.id"
            :skip="pane.fusion ? [] : active"
            :sites="sites"
            @pick="(s) => emit('change', s)"
            @add="emit('custom')"
          />
        </Menu>
        <span v-if="info" class="status"
          ><PhCircleNotch v-if="pane.inProgress || info === '连接中'" class="spin" /><PhCheckCircle
            v-else-if="info === '已完成'"
            weight="fill"
          />{{ info }}</span
        >
        <div class="tools end">
          <button
            v-if="pane.inProgress"
            class="icon"
            title="停止等待此网站"
            @click="pane.stopWaiting()"
          >
            <PhStopCircle />
          </button>
          <button
            class="icon drop-small"
            title="新建会话"
            :disabled="pane.inProgress"
            @click="emit('reset')"
          >
            <PhNotePencil />
          </button>
          <button
            class="icon drop-small"
            title="刷新"
            :disabled="pane.inProgress"
            @click="run(() => pane.refresh())"
          >
            <PhArrowClockwise />
          </button>
          <template v-if="pane.tabControls">
            <Menu
              v-if="!pane.fusion && pane.tabMode"
              class="icon"
              title="选择官网标签页"
              :disabled="pane.inProgress || pane.connecting"
              @click="run(() => pane.listTabs())"
            >
              <template #button><PhBrowser /></template>
              <button
                v-for="(tab, index) in pane.tabs"
                :key="tab.id"
                :title="tab.title"
                @click="run(() => pane.chooseTab(tab))"
              >
                <PhCheckCircle v-if="tab.id === pane.link.tab?.id" weight="fill" />
                <span v-else>{{ index + 1 }}</span>
                <span class="truncate">{{ tab.title }}</span>
              </button>
              <button v-if="!pane.tabs.length" disabled>暂无可连接的标签页</button>
              <hr />
              <button @click="emit('reset')"><PhNotePencil />新建会话</button>
            </Menu>
            <button
              v-if="pane.tabMode"
              class="icon"
              :title="openLabel"
              :disabled="pane.connecting || (pane.inProgress && !pane.link.hasTab)"
              @click="run(() => pane.open())"
            >
              <PhArrowSquareOut />
            </button>
          </template>
          <div v-else class="view-toggle" role="group" aria-label="显示模式">
            <button
              title="内嵌官网"
              :aria-pressed="showFrame"
              :disabled="pane.mode === 'preparing' || (pane.inProgress && !pane.frameUrl)"
              @click="run(showOriginal)"
            >
              官网
            </button>
            <button title="阅读模式" :aria-pressed="!showFrame" @click="showReader">阅读</button>
          </div>
          <button
            class="icon"
            :title="full ? '退出全屏' : fullMode === 'page' ? '网页全屏' : '整屏全屏'"
            @click="emit('full')"
          >
            <PhArrowsInSimple v-if="full" /><PhArrowsOutSimple v-else />
          </button>
          <Menu class="icon" title="更多操作">
            <template #button><PhDotsThree weight="bold" /></template>
            <button :disabled="pane.inProgress" @click="emit('reset')">
              <PhNotePencil />新建会话
            </button>
            <button :disabled="pane.inProgress" @click="run(() => pane.refresh())">
              <PhArrowClockwise />刷新
            </button>
            <button
              v-if="pane.tabControls && !pane.tabOnly"
              :disabled="pane.inProgress"
              @click="run(showOriginal)"
            >
              <PhBrowser />切换到内嵌官网
            </button>
            <button
              v-if="!pane.tabMode && !pane.tabOnly"
              :disabled="pane.inProgress"
              @click="run(() => pane.login())"
            >
              <PhBrowser />使用官网标签页
            </button>
            <template v-if="count > 1 && !full">
              <hr />
              <button :disabled="position === 0" @click="emit('move', -1)">
                <PhArrowUp />向前移动
              </button>
              <button :disabled="position === count - 1" @click="emit('move', 1)">
                <PhArrowDown />向后移动
              </button>
            </template>
            <hr />
            <button @click="emit('selectors')"><PhSlidersHorizontal />网站选择器</button>
            <button v-if="pane.lastPrompt" @click="copy(pane.lastPrompt)">
              <PhCopy />{{ pane.fusion ? '复制总结提问' : '复制本轮问题' }}
            </button>
            <button :disabled="!answer?.text" @click="copy(answer!.text)">
              <PhCopy />复制回答
            </button>
            <button v-if="pane.canReread" @click="run(() => pane.reread())">
              <PhArrowClockwise />重新读取回答
            </button>
            <button v-if="!pane.fusion" :disabled="pane.inProgress" @click="emit('manual')">
              <PhPen />补录本轮回答
            </button>
            <hr />
            <button class="red" @click="emit('close')"><PhX />关闭面板</button>
          </Menu>
          <button class="icon drop-small" title="关闭面板" @click="emit('close')"><PhX /></button>
        </div>
      </header>
      <div class="body">
        <iframe
          ref="frame"
          v-if="pane.frameUrl"
          :class="{ behind: !showFrame }"
          :key="pane.revision"
          :name="pane.key + '-' + pane.revision"
          :src="pane.frameUrl"
          :title="pane.name"
          referrerpolicy="no-referrer"
          allow="clipboard-write"
          @load="(e) => pane.onLoad(e.target as HTMLIFrameElement)"
        ></iframe>
        <div class="empty" v-if="pane.mode === 'preparing'">
          <PhCircleNotch class="spin" />
        </div>
        <div class="empty" v-else-if="pane.mode === 'blocked'">
          <SiteIcon :id="pane.site.id" />
          <h2>{{ pane.site.name }}</h2>
          <button class="soft" @click="run(() => pane.authorize())">授权访问</button>
        </div>
        <div
          ref="history"
          v-else-if="!showFrame && pane.messages.length"
          class="history"
          @scroll="scroll"
        >
          <article v-for="m in pane.messages" :key="m.id">
            <p class="bubble">{{ m.question }}</p>
            <div class="byline">
              <SiteIcon :id="pane.site.id" />{{ pane.site.name
              }}<button class="icon" v-if="m.text" title="复制回答" @click="copy(m.text)">
                <PhCopy />
              </button>
            </div>
            <Answer v-if="m.text" :text="m.text" />
            <div v-else-if="m.stage === 'waiting'" class="waiting">
              <PhCircleNotch class="spin" />
              <template v-if="!m.sent && pane.tabMode">
                正在连接官网
                <button v-if="pane.link.hasTab" class="ghost" @click="run(() => pane.open())">
                  查看官网
                </button>
              </template>
              <template v-else-if="m.sent && pane.site.id === 'gpt'">正在读取回答</template>
            </div>
            <span class="red" v-if="m.error && m !== answer">{{ m.error }}</span>
          </article>
        </div>
        <div v-else-if="!showFrame" class="empty">
          <SiteIcon :id="pane.site.id" />
          <h2>{{ pane.site.name }}</h2>
          <div v-if="pane.needsChoice" class="tab-choices">
            <strong>选择官网标签页</strong>
            <button
              v-for="(tab, index) in pane.tabs"
              :key="tab.id"
              :title="tab.title"
              :disabled="pane.connecting"
              @click="run(() => pane.chooseTab(tab))"
            >
              {{ index + 1 }}<span class="truncate">{{ tab.title }}</span>
            </button>
          </div>
          <span v-if="tabIssue" class="truncate tab-title">{{ tabIssue }}</span>
          <span v-else-if="pane.tabControls && pane.link.tab?.path" class="truncate tab-title">{{
            pane.link.tab.title
          }}</span>
          <button
            v-if="pane.canReadLatest"
            class="soft"
            :disabled="pane.inProgress || pane.connecting"
            @click="run(() => pane.readLatest())"
          >
            <PhArrowClockwise />读取最新回答
          </button>
          <button
            v-if="pane.tabMode"
            class="soft"
            :disabled="pane.connecting"
            @click="run(() => pane.open())"
          >
            <PhArrowSquareOut />{{ openLabel }}
          </button>
          <button v-else-if="!pane.frameError" class="ghost" @click="run(showOriginal)">
            <PhBrowser />显示官网
          </button>
        </div>
        <div class="error" v-if="pane.frameError">
          <PhWarningCircle /><span>{{ pane.frameError }}</span>
          <button
            :disabled="pane.inProgress"
            @click="
              run(async () => {
                await pane.embed()
                read = false
              })
            "
          >
            重新加载
          </button>
          <button title="关闭提示" @click="pane.frameError = ''"><PhX /></button>
        </div>
        <div class="error" v-if="answer?.error">
          <PhWarningCircle /><span>{{ answer.error }}</span>
          <button @click="run(copyPrompt)">
            <PhCopy />{{ showFrame || pane.tabMode ? '复制问题' : '复制并显示官网' }}
          </button>
          <button
            v-if="pane.tabMode || /登录|验证|输入框/.test(answer.error)"
            @click="run(() => pane.login())"
          >
            查看官网
          </button>
          <button v-if="!pane.fusion" @click="emit('manual')">补录</button>
          <button v-if="pane.canReread" @click="run(() => pane.reread())">重新读取</button>
          <button
            v-else-if="!answer.sent || (pane.fusion && !pane.readsTurns)"
            @click="emit('retry')"
          >
            重试
          </button>
        </div>
      </div>
    </section>
    <div
      v-if="count > 1 && !full"
      class="resizer"
      :class="[axis, { end: position === count - 1 }]"
      role="separator"
      tabindex="0"
      :aria-orientation="along ? 'horizontal' : 'vertical'"
      :aria-label="
        along
          ? '拖动调整高度，双击恢复等分，或用上下方向键'
          : '拖动调整宽度，双击恢复等分，或用左右方向键'
      "
      @pointerdown="resizeStart"
      @pointermove="resizeMove"
      @pointerup="resizeEnd"
      @pointercancel="resizeEnd"
      @lostpointercapture="resizeEnd"
      @keydown="nudge"
    />
  </div>
</template>
