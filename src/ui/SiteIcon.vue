<script setup lang="ts">
import { PhGlobe } from '@phosphor-icons/vue'
import deepseek from '@lobehub/icons-static-svg/icons/deepseek-color.svg'
import doubao from '@lobehub/icons-static-svg/icons/doubao-color.svg'
import kimi from '@lobehub/icons-static-svg/icons/kimi-color.svg'
import qwen from '@lobehub/icons-static-svg/icons/qwen-color.svg'
import yuanbao from '@lobehub/icons-static-svg/icons/yuanbao-color.svg'
import gemini from '@lobehub/icons-static-svg/icons/gemini-color.svg'
import gpt from '@lobehub/icons-static-svg/icons/openai.svg'
import grok from '@lobehub/icons-static-svg/icons/grok.svg'
import claude from '@lobehub/icons-static-svg/icons/claude-color.svg'
import zhipu from '@lobehub/icons-static-svg/icons/chatglm-color.svg'
import wenxin from '@lobehub/icons-static-svg/icons/wenxin-color.svg'
const logos: Record<string, string> = {
  deepseek,
  doubao,
  kimi,
  qwen,
  yuanbao,
  gemini,
  gpt,
  grok,
  claude,
  zhipu,
  wenxin,
}
defineProps<{ id: string }>()
</script>
<template>
  <img class="logo" v-if="logos[id]" :src="logos[id]" alt="" draggable="false" />
  <PhGlobe v-else class="logo" />
</template>
