<script setup lang="ts">
import { computed, ref, watch, nextTick } from 'vue'
import {
  PhArrowsInSimple,
  PhArrowsOutSimple,
  PhArrowSquareOut,
  PhArrowClockwise,
  PhChatsCircle,
  PhCaretDown,
  PhNotePencil,
  PhCopy,
  PhDotsThree,
  PhX,
  PhSparkle,
  PhBookOpenText,
  PhBrowser,
  PhCircleNotch,
  PhWarningCircle,
  PhPen,
  PhCheckCircle,
  PhStopCircle,
} from '@phosphor-icons/vue'
import type { Site } from '../model'
import { type Pane, message } from '../pane'
import Menu from './Menu.vue'
import SiteIcon from './SiteIcon.vue'
import Choices from './Choices.vue'
import Answer from './Answer.vue'
const props = defineProps<{ pane: Pane; sites: Site[]; active: string[]; full: boolean }>()
const emit = defineEmits<{
  close: []
  full: []
  reset: []
  change: [s: Site]
  custom: []
  toast: [s: string]
  retry: []
  manual: []
}>()
const history = ref<HTMLDivElement>()
const keepBottom = ref(true)
const read = ref(false)
const showFrame = computed(() => props.pane.mode === 'framed' && !read.value)
const answer = computed(() => props.pane.reply)
const info = computed(
  () =>
    props.pane.status ||
    (props.pane.inProgress
      ? answer.value?.text
        ? '生成中'
        : '等待回答'
      : answer.value?.stage === 'done'
        ? '已完成'
        : ''),
)
async function run(action: () => Promise<unknown>) {
  try {
    await action()
  } catch (error) {
    emit('toast', message(error))
  }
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
  () => answer.value?.id,
  () => (keepBottom.value = true),
)
function scroll() {
  const el = history.value!
  keepBottom.value = el.scrollHeight - el.scrollTop - el.clientHeight < 64
}
</script>
<template>
  <section class="pane" :class="{ fusion: pane.fusion }" :aria-label="pane.name">
    <header class="bar">
      <Menu
        class="site-button"
        :title="pane.fusion ? '融合网站' : '切换网站'"
        :disabled="pane.inProgress"
      >
        <template #button
          ><SiteIcon :id="pane.site.id" /><strong class="truncate">{{ pane.site.name }}</strong>
          <PhCaretDown v-if="!pane.fusion" /><span v-else class="tag"
            ><PhSparkle weight="fill" />融合</span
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
        <button
          v-if="pane.mode === 'reader' && pane.messages.length"
          class="icon drop-small"
          title="前往官网对话"
          @click="run(() => pane.open())"
        >
          <PhArrowSquareOut />
        </button>
        <button class="icon" :title="full ? '退出全屏' : '全屏'" @click="emit('full')">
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
          <button @click="run(() => pane.open())"><PhArrowSquareOut />打开官网</button>
          <button v-if="pane.mode === 'framed'" @click="read = !read">
            <component :is="read ? PhBrowser : PhBookOpenText" />{{
              read ? '显示官网' : '阅读模式'
            }}
          </button>
          <hr />
          <button v-if="pane.lastPrompt" @click="copy(pane.lastPrompt)">
            <PhCopy />{{ pane.fusion ? '复制融合提问' : '复制本轮问题' }}
          </button>
          <button :disabled="!answer?.text" @click="copy(answer!.text)"><PhCopy />复制回答</button>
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
        v-if="pane.mode === 'framed'"
        v-show="showFrame"
        :key="pane.revision"
        :src="pane.frameUrl"
        :title="pane.name"
        referrerpolicy="no-referrer"
        allow="clipboard-write"
        @load="(e) => pane.onLoad(e.target as HTMLIFrameElement)"
      ></iframe>
      <div class="empty" v-if="pane.mode === 'preparing' || pane.status === '连接中'">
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
          <Answer v-if="m.text" :text="m.text" /><PhCircleNotch
            v-else-if="m.stage === 'waiting'"
            class="spin"
          />
          <span class="red" v-if="m.error && m !== answer">{{ m.error }}</span>
        </article>
      </div>
      <div v-else-if="!showFrame" class="empty">
        <SiteIcon :id="pane.site.id" />
        <h2>{{ pane.site.name }}</h2>
        <button class="ghost" @click="run(() => pane.open())">打开官网<PhArrowSquareOut /></button>
        <button class="ghost" v-if="pane.mode === 'framed'" @click="read = false">
          <PhChatsCircle />返回网页
        </button>
      </div>
      <div class="error" v-if="answer?.error">
        <PhWarningCircle /><span>{{ answer.error }}</span>
        <button @click="copy(pane.lastPrompt)" title="复制提问"><PhCopy /></button>
        <button @click="run(() => pane.open())">官网</button>
        <button v-if="!pane.fusion" @click="emit('manual')">补录</button>
        <button v-if="!answer.sent || pane.fusion" @click="emit('retry')">重试</button>
      </div>
    </div>
  </section>
</template>
