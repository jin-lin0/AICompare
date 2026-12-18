<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { PhNote, PhGearSix } from '@phosphor-icons/vue'
import { insertQuestion, type Template } from '../library'
import type { Preferences } from '../model'
import { command } from '../shortcuts'

const props = defineProps<{
  prefs: Preferences
  followup: boolean
}>()
const question = defineModel<string>({ required: true })
const emit = defineEmits<{ send: []; configure: [] }>()
const input = ref<HTMLTextAreaElement>()
const list = ref<HTMLElement>()
const opened = ref(false)
const search = ref<HTMLInputElement>()
const filter = ref<string>()
const dismissed = ref(false)
const index = ref(0)
const slash = computed(
  () => props.prefs.shortcuts && !dismissed.value && /^\/[^\n]*$/.test(question.value),
)
const items = computed(() => {
  const term = (filter.value ?? (slash.value ? question.value.slice(1) : '')).trim().toLowerCase()
  return props.prefs.questionTemplates.filter((t) => t.name.toLowerCase().includes(term))
})
const visible = computed(() => opened.value || (slash.value && items.value.length > 0))
function focus() {
  input.value?.focus()
}
function configure() {
  close()
  emit('configure')
}
function typing() {
  close()
  dismissed.value = false
}
function close() {
  opened.value = false
  dismissed.value = true
  filter.value = undefined
}
function openTemplates(searching = false) {
  filter.value = searching ? '' : undefined
  index.value = 0
  opened.value = true
  if (searching) nextTick(() => search.value?.focus())
  else focus()
}
defineExpose({ focus, openTemplates })
function resize() {
  const el = input.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = Math.min(el.scrollHeight, 160) + 'px'
}
watch(
  question,
  () => {
    index.value = 0
    resize()
  },
  { flush: 'post' },
)
function apply(item: Template) {
  const result = insertQuestion(item.text, slash.value ? '' : question.value)
  question.value = result.value
  close()
  nextTick(() => {
    focus()
    input.value?.setSelectionRange(result.caret, result.caret)
  })
}
function keydown(e: KeyboardEvent) {
  if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return
  if (visible.value && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      focus()
      close()
      return
    }
    const count = items.value.length
    if (count && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault()
      index.value = (index.value + (e.key === 'ArrowDown' ? 1 : -1) + count) % count
      nextTick(() => list.value?.querySelector('.current')?.scrollIntoView({ block: 'nearest' }))
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      const item = items.value[index.value]
      if (item) apply(item)
      return
    }
  }
  if (e.target !== input.value) return
  const prefs = props.prefs
  const code = prefs.shortcuts && command(e)
  if (code === prefs.filterShortcut) {
    e.preventDefault()
    if (!e.repeat) openTemplates(true)
    return
  }
  if (code === prefs.newlineShortcut) {
    e.preventDefault()
    if (e.repeat) return
    const el = input.value
    el.setRangeText('\n', el.selectionStart, el.selectionEnd, 'end')
    question.value = el.value
    typing()
    return
  }
  if (
    code === prefs.sendShortcut ||
    (e.key === 'Enter' && !e.shiftKey && (prefs.enter || e.ctrlKey || e.metaKey))
  ) {
    e.preventDefault()
    if (!e.repeat) {
      close()
      emit('send')
    }
  }
}
function blur(e: FocusEvent) {
  if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) close()
}
</script>
<template>
  <div class="question-input" @focusout="blur">
    <textarea
      ref="input"
      v-model="question"
      rows="1"
      aria-label="提问"
      :placeholder="followup ? '继续追问…' : '输入问题…'"
      @keydown="keydown"
      @input="typing"
      :aria-expanded="visible"
      aria-controls="question-templates"
      :aria-activedescendant="visible && items.length ? 'question-option-' + index : undefined"
    ></textarea>
    <button
      class="ghost template-trigger"
      title="提问模板"
      :aria-expanded="visible"
      @mousedown.prevent
      @click="visible ? close() : openTemplates()"
    >
      <PhNote /><span>提问模板</span>
    </button>
    <div class="menu template-menu" ref="list" v-if="visible">
      <input
        v-if="filter !== undefined"
        ref="search"
        type="search"
        v-model="filter"
        aria-label="筛选提问模板"
        aria-controls="question-templates"
        :aria-activedescendant="items.length ? 'question-option-' + index : undefined"
        placeholder="筛选提问模板"
        @input="index = 0"
        @keydown="keydown"
      />
      <div role="listbox" id="question-templates" aria-label="提问模板">
        <button
          v-for="(item, i) in items"
          :key="item.id"
          :id="'question-option-' + i"
          role="option"
          :aria-selected="i === index"
          :class="{ current: i === index }"
          :title="item.text"
          @mouseenter="index = i"
          @mousedown.prevent
          @click="apply(item)"
        >
          <span class="truncate">{{ item.name }}</span>
        </button>
      </div>
      <hr v-if="items.length" />
      <button @mousedown.prevent @click="configure"><PhGearSix />管理提问模板</button>
    </div>
  </div>
</template>
