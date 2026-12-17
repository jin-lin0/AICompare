<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { PhArrowCounterClockwise, PhCaretDown, PhMagnifyingGlass } from '@phosphor-icons/vue'
import type { Site } from '../model'
import {
  defaultsFor,
  keysFor,
  overridesFor,
  selectorLabels,
  validateSelectors,
  type SelectorValues,
  type InspectSelectors,
  type SelectorCounts,
} from '../selectors'
import Menu from './Menu.vue'
import Choices from './Choices.vue'
import SiteIcon from './SiteIcon.vue'

const props = defineProps<{
  sites: Site[]
  initial?: string
  inspect: InspectSelectors
}>()
const emit = defineEmits<{ save: [id: string, rules: SelectorValues] }>()
const id = ref(props.initial)
const site = computed(() => props.sites.find((s) => s.id === id.value) || props.sites[0])
const defaults = computed(() => defaultsFor(site.value.id))
const fields = computed(() => keysFor(site.value.id))
const original = computed(() => ({ ...defaults.value, ...overridesFor(site.value) }))
const draft = ref<SelectorValues>({ ...original.value })
const dirty = computed(() =>
  fields.value.some((k) => (draft.value[k] ?? '').trim() !== (original.value[k] ?? '')),
)
const modified = (key: keyof SelectorValues) =>
  (draft.value[key]?.trim() || '') !== (defaults.value[key] || '')
const custom = computed(() => fields.value.some(modified))
const error = ref('')
const counts = ref<SelectorCounts>()
const checking = ref(false)
let revision = 0
watch(
  draft,
  () => {
    revision++
    error.value = ''
    counts.value = undefined
    checking.value = false
  },
  { deep: true, flush: 'sync' },
)

function pick(next: Site) {
  if (site.value.id === next.id) return
  if (dirty.value && !confirm('放弃当前网站未保存的修改？')) return
  id.value = next.id
  draft.value = { ...original.value }
}
async function check() {
  const request = ++revision
  error.value = ''
  counts.value = undefined
  checking.value = true
  try {
    const rules = validateSelectors(site.value.id, draft.value)
    const result = await props.inspect(site.value.id, { ...defaults.value, ...rules })
    if (request === revision) counts.value = result
  } catch (e) {
    if (request === revision) error.value = e instanceof Error ? e.message : '检测失败'
  } finally {
    if (request === revision) checking.value = false
  }
}
function save() {
  try {
    emit('save', site.value.id, validateSelectors(site.value.id, draft.value))
  } catch (e) {
    error.value = e instanceof Error ? e.message : '请检查 CSS 选择器'
  }
}
</script>

<template>
  <div class="options">
    <div class="line">
      <Menu class="soft" title="选择配置网站">
        <template #button
          ><SiteIcon :id="site.id" /><strong class="truncate">{{ site.name }}</strong
          ><PhCaretDown class="tiny"
        /></template>
        <Choices :sites="sites" :active="site.id" hide-add @pick="pick" />
      </Menu>
      <button class="ghost" :disabled="!custom" @click="draft = { ...defaults }">
        <PhArrowCounterClockwise />恢复默认
      </button>
    </div>
    <div class="selectors" :key="site.id">
      <div v-for="key in fields" :key="key" class="field">
        <div class="line">
          <label :for="'selector-' + key">{{ selectorLabels[key] }}</label>
          <span v-if="counts?.[key] !== undefined" class="hits" :class="{ matched: counts[key] }"
            >匹配 {{ counts[key] }} 个</span
          >
          <button
            v-if="modified(key)"
            class="icon end"
            :title="'恢复默认' + selectorLabels[key]"
            @click="draft[key] = defaults[key] || ''"
          >
            <PhArrowCounterClockwise />
          </button>
        </div>
        <textarea
          :id="'selector-' + key"
          v-model="draft[key]"
          :placeholder="defaults[key] ? '使用默认选择器' : '可选'"
          rows="2"
          spellcheck="false"
          autocapitalize="off"
        />
      </div>
    </div>
    <p v-if="error" class="red" role="alert">{{ error }}</p>
    <footer>
      <button class="ghost" :disabled="checking" @click="check">
        <PhMagnifyingGlass />{{ checking ? '检测中' : '检测匹配' }}
      </button>
      <button class="primary" :disabled="!dirty" @click="save">保存选择器</button>
    </footer>
  </div>
</template>

<style scoped>
.selectors {
  max-height: min(448px, max(140px, 100dvh - 312px));
  overflow: auto;
  padding: 4px;
  margin: -4px;
  scrollbar-width: thin;
}
.field + .field {
  margin-top: 12px;
}
.selectors .line {
  justify-content: flex-start;
  min-height: 26px;
}
.selectors .line label,
.selectors .icon {
  min-height: 0;
  height: 26px;
  font-size: 13px;
}
.selectors .icon svg {
  width: 15px;
  height: 15px;
}
.selectors textarea {
  font:
    13px/1.6 ui-monospace,
    Menlo,
    Consolas,
    monospace;
  resize: vertical;
  field-sizing: content;
  min-height: 72px;
  max-height: 200px;
  overflow-wrap: anywhere;
  scrollbar-width: thin;
}
.hits.matched {
  color: #097e62;
}
</style>
