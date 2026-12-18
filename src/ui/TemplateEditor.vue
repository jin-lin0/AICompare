<script setup lang="ts">
import { computed, ref } from 'vue'
import { PhArrowCounterClockwise, PhCaretDown, PhCheck, PhPlus, PhTrash } from '@phosphor-icons/vue'
import { defaultPrompt, type Preferences } from '../model'
import { summaries, questionDefaults, summaryDefaults, type Template } from '../library'
import Menu from './Menu.vue'

const props = defineProps<{ prefs: Preferences; summary?: boolean }>()
const emit = defineEmits<{ options: [value: Partial<Preferences>]; toast: [message: string] }>()
const entries = computed(() =>
  props.summary ? summaries(props.prefs) : props.prefs.questionTemplates,
)
const blank = (): Template => ({ id: '', name: '', text: '' })
const current = computed(() => entries.value.find((t) => t.id === draft.value.id))
const draft = ref({
  ...((props.summary
    ? entries.value.find((t) => t.id === props.prefs.summaryId)
    : entries.value[0]) ?? blank()),
})
const original = computed(() =>
  draft.value.id === 'default'
    ? { id: 'default', name: '综合评审', text: defaultPrompt }
    : (props.summary ? summaryDefaults : questionDefaults).find((t) => t.id === draft.value.id),
)
const editor = ref<HTMLTextAreaElement>()
const duplicate = computed(() =>
  entries.value.some((t) => t.id !== draft.value.id && t.name === draft.value.name.trim()),
)
function edit(next: Template) {
  const old = current.value ?? blank()
  if (
    (old.name !== draft.value.name || old.text !== draft.value.text) &&
    !confirm('放弃未保存的修改？')
  )
    return
  draft.value = { ...next }
}
function save() {
  const item = {
    ...draft.value,
    id: draft.value.id || crypto.randomUUID(),
    name: draft.value.name.trim(),
  }
  if (!item.text.trim() || !item.name || duplicate.value) return
  const list = current.value
    ? entries.value.map((t) => (t.id === item.id ? item : t))
    : [...entries.value, item]
  emit(
    'options',
    props.summary
      ? {
          summaryTemplates: list.filter((t) => t.id !== 'default'),
          summaryId: item.id,
          ...(item.id === 'default' ? { prompt: item.text.trim() } : {}),
        }
      : { questionTemplates: list },
  )
  draft.value = { ...item }
  emit('toast', props.summary ? '已保存并选用总结模板' : '已保存提问模板')
}
function remove() {
  const id = draft.value.id
  if (!id || id === 'default' || !confirm('删除「' + current.value?.name + '」模板？')) return
  const list = entries.value.filter((t) => t.id !== id)
  if (props.summary) {
    const summaryId = props.prefs.summaryId === id ? 'default' : props.prefs.summaryId
    const presets = props.prefs.presets.map((p) =>
      p.summaryId === id ? { ...p, summaryId: 'default' } : p,
    )
    emit('options', {
      summaryId,
      presets,
      summaryTemplates: list.filter((t) => t.id !== 'default'),
    })
    draft.value = { ...list.find((t) => t.id === summaryId)! }
  } else {
    emit('options', { questionTemplates: list })
    draft.value = { ...(list[0] ?? blank()) }
  }
  emit('toast', '模板已删除')
}
function insertVariable() {
  const el = editor.value!
  el.setRangeText('{{问题}}', el.selectionStart, el.selectionEnd, 'end')
  draft.value.text = el.value
  el.focus()
}
</script>
<template>
  <form class="options templates" @submit.prevent="save">
    <div class="line">
      <strong>{{ summary ? '总结模板' : '提问模板' }}</strong>
      <Menu class="soft end" title="切换模板">
        <template #button
          ><span class="truncate">{{ current?.name || '新模板' }}</span
          ><PhCaretDown class="tiny"
        /></template>
        <button type="button" v-for="item in entries" :key="item.id" @click="edit(item)">
          <span class="truncate">{{ item.name }}</span><PhCheck
            class="end"
            v-if="item.id === draft.id"
          />
        </button>
        <button type="button" @click="edit(blank())"><PhPlus />新建模板</button>
      </Menu>
      <button class="icon" title="新建模板" type="button" @click="edit(blank())"><PhPlus /></button>
      <button
        class="icon red"
        title="删除模板"
        type="button"
        :disabled="!current || draft.id === 'default'"
        @click="remove"
      >
        <PhTrash />
      </button>
    </div>
    <label v-if="draft.id !== 'default'" class="field"
      >模板名称
      <input v-model="draft.name" required maxlength="30" />
    </label>
    <div class="line">
      <label for="template-text">{{ summary ? '总结提示词' : '提问内容' }}</label>
      <button v-if="!summary" type="button" class="soft end" @click="insertVariable">
        插入问题
      </button>
      <button v-if="original" class="ghost" type="button" @click="draft = { ...original }">
        <PhArrowCounterClockwise />恢复默认
      </button>
    </div>
    <textarea
      ref="editor"
      id="template-text"
      v-model="draft.text"
      required
      rows="7"
      maxlength="12000"
    ></textarea>
    <footer>
      <span v-if="duplicate" class="red">模板名称已存在</span>
      <button class="primary" :disabled="duplicate || !draft.text.trim() || !draft.name.trim()">
        {{ summary ? '保存并选用' : '保存模板' }}
      </button>
    </footer>
  </form>
</template>
