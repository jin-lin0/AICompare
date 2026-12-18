<script setup lang="ts">
import { computed, ref } from 'vue'
import { PhArrowCounterClockwise, PhCaretDown, PhPencilSimple } from '@phosphor-icons/vue'
import type { Preferences } from '../model'
import {
  command,
  defaultShortcuts,
  editorShortcuts,
  presetShortcuts,
  shortcutLabel,
  shortcutOwner,
  shortcuts,
  validShortcut,
  workspaceShortcuts,
  type ShortcutAction,
} from '../shortcuts'

const props = defineProps<{ prefs: Preferences }>()
const emit = defineEmits<{ options: [value: Partial<Preferences>] }>()
const recording = ref<ShortcutAction>()
const error = ref<{ action: ShortcutAction; message: string }>()
const expanded = ref(false)
const groups = [
  { name: '', rows: workspaceShortcuts },
  { name: '切换网站组合', rows: presetShortcuts },
  { name: '提问框', rows: editorShortcuts },
]
const changed = (action: ShortcutAction) => props.prefs[action] !== defaultShortcuts[action]
const customized = computed(() => shortcuts.some(([action]) => changed(action)))
const presetLabel = computed(() =>
  presetShortcuts.some(([action]) => changed(action)) ? '已自定义' : 'Ctrl + Shift + 1–9',
)
function label(action: ShortcutAction) {
  const index = presetShortcuts.findIndex(([key]) => key === action)
  const name = props.prefs.presets[index]?.name
  const title = shortcuts.find(([key]) => key === action)![1]
  return name ? title + ' · ' + name : title
}
function cancel() {
  recording.value = undefined
  error.value = undefined
}
function save(value: Partial<Preferences>) {
  cancel()
  emit('options', value)
}
function toggle(action: ShortcutAction, e: MouseEvent) {
  if (recording.value === action) return cancel()
  if (e.currentTarget instanceof HTMLButtonElement) e.currentTarget.focus()
  recording.value = action
  error.value = undefined
}
function assign(action: ShortcutAction, code: string) {
  const owner = shortcutOwner(props.prefs, code)
  if (owner && owner !== action) {
    error.value = { action, message: '快捷键已用于「' + label(owner) + '」' }
    return
  }
  save({ [action]: code })
}
function record(action: ShortcutAction, e: KeyboardEvent) {
  if (recording.value !== action || e.key === 'Tab' || e.isComposing || e.keyCode === 229) return
  const code = command(e)
  e.preventDefault()
  if (e.key === 'Escape') return cancel()
  if (e.repeat || /^(Control|Shift|Alt|Meta)/.test(e.code)) return
  if (!validShortcut(code)) {
    error.value = { action, message: '请用 Ctrl + Shift 或 Alt + Shift 搭配字母、数字、/ 或 Enter' }
    return
  }
  assign(action, code)
}
</script>
<template>
  <div class="options">
    <label
      >启用工作台快捷键<input
        type="checkbox"
        role="switch"
        :checked="prefs.shortcuts"
        @change="save({ shortcuts: !prefs.shortcuts })"
    /></label>
    <div class="key-list" :class="{ muted: !prefs.shortcuts }">
      <template v-for="{ name, rows } in groups" :key="name">
        <button
          v-if="rows === presetShortcuts"
          class="ghost preset-keys"
          :aria-expanded="expanded"
          :disabled="!prefs.shortcuts"
          @click="expanded = !expanded"
        >
          {{ name }}<kbd class="end">{{ presetLabel }}</kbd
          ><PhCaretDown class="tiny" />
        </button>
        <div v-else-if="name" class="key-group">{{ name }}</div>
        <template v-if="rows !== presetShortcuts || expanded">
          <div v-for="[action] in rows" :key="action">
            <div class="line">
              <div class="truncate">{{ label(action) }}</div>
              <button
                class="icon end"
                v-if="changed(action)"
                :title="'恢复默认快捷键 · ' + label(action)"
                :disabled="!prefs.shortcuts"
                @click="assign(action, defaultShortcuts[action])"
              >
                <PhArrowCounterClockwise />
              </button>
              <button
                class="ghost binding-key"
                :title="'修改快捷键 · ' + label(action)"
                :aria-label="
                  label(action) +
                  '，' +
                  (recording === action ? '请按快捷键' : shortcutLabel(prefs[action]))
                "
                :aria-pressed="recording === action"
                :disabled="!prefs.shortcuts"
                @click="toggle(action, $event)"
                @keydown="record(action, $event)"
                @blur="cancel"
              >
                <PhPencilSimple class="tiny" /><kbd>{{
                  recording === action ? '请按快捷键' : shortcutLabel(prefs[action])
                }}</kbd>
              </button>
            </div>
            <div class="key-error red" role="alert" v-if="error?.action === action">
              {{ error.message }}
            </div>
          </div>
        </template>
      </template>
      <button
        v-if="customized"
        class="ghost end"
        :disabled="!prefs.shortcuts"
        @click="save(defaultShortcuts)"
      >
        <PhArrowCounterClockwise />恢复全部默认快捷键
      </button>
    </div>
  </div>
</template>
