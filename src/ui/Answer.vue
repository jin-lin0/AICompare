<script setup lang="ts">
import { computed } from 'vue'
import { marked } from 'marked'
import DOMPurify from 'dompurify'
const props = defineProps<{ text: string }>()
const html = computed(() =>
  DOMPurify.sanitize(marked.parse(props.text, { async: false, breaks: true }), {
    ALLOWED_TAGS: [
      'p',
      'strong',
      'em',
      'a',
      'ol',
      'ul',
      'li',
      'br',
      'code',
      'pre',
      'hr',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'blockquote',
      'table',
      'thead',
      'tbody',
      'tr',
      'th',
      'td',
      'del',
      'sup',
      'sub',
    ],
    ALLOWED_ATTR: ['href', 'start'],
    ALLOWED_URI_REGEXP: /^https?:\/\//i,
  }),
)
function open(e: MouseEvent) {
  const a = (e.target as Element).closest('a')
  if (a) {
    e.preventDefault()
    if (a.href) window.open(a.href, '_blank', 'noopener,noreferrer')
  }
}
</script>
<template><div class="markdown" @click="open" v-html="html"></div></template>
