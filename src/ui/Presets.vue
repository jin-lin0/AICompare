<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { PhX, PhPencilSimple, PhTrash, PhFloppyDisk } from '@phosphor-icons/vue'
import type { Preferences, Site } from '../model'
import { matchesPreset, snapshot, summaries, type Preset } from '../library'

const props = defineProps<{ prefs: Preferences; sites: Site[]; busy: boolean }>()
const emit = defineEmits<{ close: []; save: [presets: Preset[]]; apply: [preset: Preset] }>()
const dialog = ref<HTMLDialogElement>()
const input = ref<HTMLInputElement>()
const name = ref('')
const editing = ref('')
const duplicate = computed(() =>
  props.prefs.presets.some((p) => p.id !== editing.value && p.name === name.value.trim()),
)
const siteName = (id: string) => props.sites.find((s) => s.id === id)?.name
const memberNames = (p: Pick<Preset, 'active' | 'excluded'>) =>
  p.active.map((id) => siteName(id) + (p.excluded.includes(id) ? '（未选）' : '')).join(' · ')
const summaryName = (id: string) => summaries(props.prefs).find((t) => t.id === id)?.name
function edit(p?: Preset) {
  editing.value = p?.id ?? ''
  name.value = p?.name ?? ''
  input.value?.focus()
}
function save() {
  if (!name.value.trim() || duplicate.value) return
  const list = props.prefs.presets
  emit(
    'save',
    editing.value
      ? list.map((p) => (p.id === editing.value ? { ...p, name: name.value.trim() } : p))
      : [...list, snapshot(props.prefs, name.value)],
  )
  edit()
}
function overwrite(p: Preset) {
  if (confirm('用当前网站、布局和总结设置覆盖「' + p.name + '」？'))
    emit(
      'save',
      props.prefs.presets.map((item) =>
        item.id === p.id ? snapshot(props.prefs, p.name, p.id) : item,
      ),
    )
}
function remove(p: Preset) {
  if (!confirm('删除组合「' + p.name + '」？')) return
  emit(
    'save',
    props.prefs.presets.filter((item) => item.id !== p.id),
  )
  if (editing.value === p.id) edit()
}
onMounted(() => dialog.value?.showModal())
</script>
<template>
  <dialog ref="dialog" @cancel.prevent="emit('close')" @click.self="emit('close')">
    <div class="modal options">
      <header>
        <h2>网站组合</h2>
        <button class="icon end" title="关闭" @click="emit('close')"><PhX /></button>
      </header>
      <div class="preset-details">
        <strong>{{ memberNames(prefs) }}</strong>
        <small>总结 · {{ siteName(prefs.target) }} · {{ summaryName(prefs.summaryId) }}</small>
      </div>
      <form class="line" @submit.prevent="save">
        <input
          aria-label="组合名称"
          placeholder="组合名称"
          v-model="name"
          ref="input"
          required
          maxlength="24"
        />
        <button v-if="editing" type="button" @click="edit()">取消</button>
        <button class="primary" :disabled="!name.trim() || duplicate">
          {{ editing ? '重命名' : '保存当前组合' }}
        </button>
      </form>
      <span v-if="duplicate" class="red">组合名称已存在</span>
      <div v-for="p in prefs.presets" :key="p.id" class="line preset-item">
        <div class="preset-details">
          <strong>{{ p.name }}</strong>
          <small>{{ memberNames(p) }}</small>
          <small>总结 · {{ siteName(p.target) }} · {{ summaryName(p.summaryId) }}</small>
        </div>
        <button class="icon end" title="重命名组合" @click="edit(p)"><PhPencilSimple /></button>
        <button class="icon" title="用当前配置覆盖" @click="overwrite(p)"><PhFloppyDisk /></button>
        <button class="icon red" title="删除组合" @click="remove(p)"><PhTrash /></button>
        <button class="soft" :disabled="busy || matchesPreset(prefs, p)" @click="emit('apply', p)">
          {{ matchesPreset(prefs, p) ? '当前' : '应用' }}
        </button>
      </div>
    </div>
  </dialog>
</template>
