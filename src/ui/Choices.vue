<script setup lang="ts">
import { PhCheck, PhPlus } from '@phosphor-icons/vue'
import SiteIcon from './SiteIcon.vue'
import type { Site } from '../model'
defineProps<{ sites: Site[]; active?: string; skip?: string[]; hideAdd?: boolean }>()
defineEmits<{ pick: [site: Site]; add: [] }>()
</script>
<template>
  <div class="site-list">
    <button
      v-for="s in sites"
      :key="s.id"
      :disabled="skip?.includes(s.id)"
      :class="{ current: s.id === active }"
      @click="$emit('pick', s)"
    >
      <SiteIcon :id="s.id" /><span class="truncate">{{ s.name }}</span>
      <PhCheck v-if="active === s.id || skip?.includes(s.id)" class="end" />
    </button>
  </div>
  <template v-if="!hideAdd">
    <hr />
    <button @click="$emit('add')"><PhPlus />自定义网站</button>
  </template>
</template>
