<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
defineOptions({ inheritAttrs: false })
const button = ref<HTMLButtonElement>()
const panel = ref<HTMLDivElement>()
const expanded = ref(false)
function close() {
  panel.value?.hidePopover()
}
function toggle() {
  const el = panel.value!,
    target = button.value!
  if (el.matches(':popover-open')) return close()
  el.showPopover()
  const rect = target.getBoundingClientRect()
  const below = innerHeight - rect.bottom - 14
  const above = rect.top - 14
  el.style.maxHeight = Math.max(above, below) + 'px'
  el.style.top =
    (below >= el.offsetHeight || below >= above
      ? rect.bottom + 6
      : rect.top - 6 - el.offsetHeight) + 'px'
  el.style.left = Math.max(8, Math.min(innerWidth - el.offsetWidth - 8, rect.left)) + 'px'
  expanded.value = true
  window.addEventListener('resize', close)
}
function state() {
  expanded.value = !!panel.value?.matches(':popover-open')
  if (!expanded.value) window.removeEventListener('resize', close)
}
onBeforeUnmount(() => window.removeEventListener('resize', close))
</script>
<template>
  <button v-bind="$attrs" ref="button" type="button" :aria-expanded="expanded" @click="toggle">
    <slot name="button" />
  </button>
  <div
    popover="auto"
    ref="panel"
    class="menu"
    @toggle="state"
    @click="
      (e) => {
        if ((e.target as Element).closest('button')) close()
      }
    "
  >
    <slot />
  </div>
</template>
