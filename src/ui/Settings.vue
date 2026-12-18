<script setup lang="ts">
import { computed, ref, onMounted } from 'vue'
import {
  PhX,
  PhArrowCounterClockwise,
  PhPlus,
  PhTrash,
  PhPencilSimple,
  PhGlobe,
  PhCaretDown,
} from '@phosphor-icons/vue'
import ShortcutSettings from './ShortcutSettings.vue'
import TemplateEditor from './TemplateEditor.vue'
import { normalizeUrl, replyTimeout, type Site, type Preferences } from '../model'
import { validateSelectors, type SelectorValues, type InspectSelectors } from '../selectors'
import SelectorSettings from './SelectorSettings.vue'
import Menu from './Menu.vue'
import Choices from './Choices.vue'
import SiteIcon from './SiteIcon.vue'

const props = defineProps<{
  prefs: Preferences
  sites: Site[]
  page: string
  target: Site
  notice: string
  selectorSite?: string
  inspect: InspectSelectors
}>()
const emit = defineEmits<{
  close: []
  target: [s: Site]
  saveSite: [s: Site]
  saveSelectors: [id: string, rules: SelectorValues]
  remove: [s: Site]
  toast: [message: string]
  options: [value: Partial<Preferences>]
  reset: []
}>()
const dialog = ref<HTMLDialogElement>()
const hostname = (url: string) => new URL(url).hostname
const section = ref(props.page)
const form = ref<Site>({ name: '', id: '', url: '' })
const error = ref('')
const pages = [
  ['general', '通用'],
  ['style', '样式'],
  ['questions', '提问模板'],
  ['fusion', '回答总结'],
  ['shortcuts', '快捷键'],
  ['sites', '自定义网站'],
  ['selectors', '网站选择器'],
]
const sized = computed(() => Object.keys(props.prefs.weights).length > 0)
const minPane = (event: Event) =>
  emit('options', { minPane: Number((event.target as HTMLInputElement).value) })
const navigate = (id: string) => {
  section.value = id
  error.value = ''
}
const edit = (s?: Site) => {
  form.value = s ? { ...s } : { name: '', id: '', url: '' }
  navigate('edit')
}
function save() {
  try {
    const s = { ...form.value }
    s.url = normalizeUrl(s.url)
    s.name = s.name.trim()
    if (!s.name) throw Error('请填写名称')
    if (
      props.sites.some(
        (item) =>
          item.id !== s.id &&
          (s.url === item.url || s.name.toLowerCase() === item.name.toLowerCase()),
      )
    )
      throw Error('名称或网址已存在')
    validateSelectors(s.id, s)
    s.id ||= crypto.randomUUID()
    emit('saveSite', s)
  } catch (e) {
    error.value =
      e instanceof TypeError
        ? '请填写完整的 HTTPS 网址'
        : e instanceof Error
          ? e.message
          : '设置无效'
  }
}
onMounted(() => dialog.value?.showModal())
</script>
<template>
  <dialog ref="dialog" @cancel.prevent="emit('close')" @click.self="emit('close')">
    <div class="modal">
      <header>
        <h2>设置</h2>
        <button class="icon end" title="关闭" @click="emit('close')"><PhX /></button>
      </header>
      <p v-if="notice" role="status" class="red">{{ notice }}</p>
      <nav>
        <button
          v-for="[id, label] in pages"
          :key="id"
          :class="{ active: section === id || (id === 'sites' && section === 'edit') }"
          @click="navigate(id!)"
        >
          {{ label }}
        </button>
      </nav>
      <div v-if="section === 'general'" class="options">
        <label
          >按 Enter 发送<input
            type="checkbox"
            role="switch"
            :checked="prefs.enter"
            @change="emit('options', { enter: !prefs.enter })"
        /></label>
        <label
          >为所有网站新建会话前确认<input
            type="checkbox"
            role="switch"
            :checked="prefs.confirmReset"
            @change="emit('options', { confirmReset: !prefs.confirmReset })"
        /></label>
        <div class="line">
          <label for="reply-timeout">回答无更新超时</label>
          <span>{{ prefs.replyTimeoutMinutes }} 分钟</span>
        </div>
        <input
          id="reply-timeout"
          type="range"
          :min="replyTimeout.min"
          :max="replyTimeout.max"
          :value="prefs.replyTimeoutMinutes"
          :aria-valuetext="prefs.replyTimeoutMinutes + ' 分钟'"
          @input="
            emit('options', {
              replyTimeoutMinutes: ($event.target as HTMLInputElement).valueAsNumber,
            })
          "
        />
        <div class="line">
          默认模式
          <div class="modes" role="group" aria-label="默认模式">
            <button
              :aria-pressed="prefs.startup === 'embed'"
              @click="emit('options', { startup: 'embed' })"
            >
              内嵌官网
            </button>
            <button
              :aria-pressed="prefs.startup === 'read'"
              @click="emit('options', { startup: 'read' })"
            >
              阅读模式
            </button>
          </div>
        </div>
        <div class="line">
          面板全屏
          <div class="modes" role="group" aria-label="面板全屏方式">
            <button
              :aria-pressed="prefs.panelFullscreen === 'page'"
              @click="emit('options', { panelFullscreen: 'page' })"
            >
              网页全屏
            </button>
            <button
              :aria-pressed="prefs.panelFullscreen === 'screen'"
              @click="emit('options', { panelFullscreen: 'screen' })"
            >
              整屏全屏
            </button>
          </div>
        </div>
        <div class="danger-zone">
          <button class="red" @click="emit('reset')">
            <PhArrowCounterClockwise />重置所有设置
          </button>
        </div>
      </div>
      <div v-if="section === 'style'" class="options">
        <label
          >隐藏输入框<input
            type="checkbox"
            role="switch"
            :checked="prefs.hideComposer"
            @change="emit('options', { hideComposer: !prefs.hideComposer })"
        /></label>
        <div class="line">
          工具栏
          <div class="modes" role="group" aria-label="工具栏显示方式">
            <button
              :aria-pressed="prefs.toolbar === 'fixed'"
              @click="emit('options', { toolbar: 'fixed' })"
            >
              固定
            </button>
            <button
              :aria-pressed="prefs.toolbar === 'auto'"
              @click="emit('options', { toolbar: 'auto' })"
            >
              悬停显示
            </button>
          </div>
        </div>
        <div class="line">
          <label for="min-pane">面板最小尺寸</label>
          <span>{{ prefs.minPane }} px</span>
        </div>
        <input
          id="min-pane"
          type="range"
          min="160"
          max="600"
          step="10"
          :value="prefs.minPane"
          @input="minPane"
        />
        <div class="line">
          <label>面板比例</label>
          <button class="ghost" :disabled="!sized" @click="emit('options', { weights: {} })">
            <PhArrowCounterClockwise />恢复等分
          </button>
        </div>
      </div>
      <div v-if="section === 'fusion'" class="options">
        <div class="line">
          总结网站<Menu class="soft"
            ><template #button
              ><SiteIcon :id="target.id" />{{ target.name }}<PhCaretDown
            /></template>
            <Choices
              :sites="sites"
              :active="target.id"
              @pick="(s) => emit('target', s)"
              @add="edit()"
            />
          </Menu>
        </div>
        <label
          >回答完成后自动总结<input
            type="checkbox"
            role="switch"
            :checked="prefs.auto"
            @change="emit('options', { auto: !prefs.auto })"
        /></label>
        <TemplateEditor
          summary
          :prefs="prefs"
          @options="emit('options', $event)"
          @toast="emit('toast', $event)"
        />
      </div>
      <TemplateEditor
        v-if="section === 'questions'"
        :prefs="prefs"
        @options="emit('options', $event)"
        @toast="emit('toast', $event)"
      />
      <ShortcutSettings
        v-if="section === 'shortcuts'"
        :prefs="prefs"
        @options="emit('options', $event)"
      />
      <SelectorSettings
        v-if="section === 'selectors'"
        :sites="sites"
        :initial="selectorSite"
        :inspect="inspect"
        @save="(id, rules) => emit('saveSelectors', id, rules)"
      />
      <div v-if="section === 'sites'" class="options">
        <div v-for="s in prefs.sites" :key="s.id" class="line">
          <PhGlobe /><strong class="truncate">{{ s.name }}</strong
          ><span class="truncate">{{ hostname(s.url) }}</span
          ><button title="编辑网站" class="icon end" @click="edit(s)"><PhPencilSimple /></button
          ><button title="删除网站" class="icon red" @click="emit('remove', s)"><PhTrash /></button>
        </div>
        <button class="soft" @click="edit()"><PhPlus />添加网站</button>
      </div>
      <form v-if="section === 'edit'" class="options" @submit.prevent="save">
        <label class="field"
          >网站名称<input v-model.trim="form.name" maxlength="24" required
        /></label>
        <label class="field"
          >网址<input type="url" v-model.trim="form.url" placeholder="https://" required
        /></label>
        <details>
          <summary>高级设置 · CSS 选择器</summary>
          <label class="field">输入框<input v-model.trim="form.input" /></label>
          <label class="field">发送按钮<input v-model.trim="form.send" /></label>
          <label class="field">单条 AI 回答<input v-model.trim="form.answer" /></label>
          <label class="field">停止生成按钮<input v-model.trim="form.stop" /></label>
        </details>
        <p class="red" v-if="error">{{ error }}</p>
        <footer>
          <button type="button" class="ghost" @click="navigate('sites')">取消</button
          ><button class="primary">{{ form.id ? '保存' : '添加并打开' }}</button>
        </footer>
      </form>
    </div>
  </dialog>
</template>
