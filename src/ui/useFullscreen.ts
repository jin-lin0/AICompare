import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { PanelFullscreen } from '../model'

export function useFullscreen(
  notify: (message: string) => void,
  mode: () => PanelFullscreen = () => 'screen',
) {
  const full = ref('')
  const workspaceFull = ref(false)
  const pageFull = ref(false)
  let restore: { id: number; state: 'maximized' | 'normal' | 'fullscreen' } | undefined

  function sync() {
    const el = document.fullscreenElement
    workspaceFull.value = el === document.documentElement
    const key = el?.classList.contains('cell') ? el.id : ''
    if (pageFull.value && !key) return
    full.value = key
  }

  async function leaveWindow() {
    if (pageFull.value) {
      pageFull.value = false
      full.value = ''
    }
    const original = restore
    if (!original) return
    restore = undefined
    sync()
    if (original.state !== 'fullscreen') {
      await chrome.windows
        .update(original.id, { state: original.state })
        .catch(() => notify('请手动退出浏览器全屏'))
    }
  }

  function onBounds(win: chrome.windows.Window) {
    if (restore && win.id === restore.id && win.state !== 'fullscreen') {
      restore = undefined
      sync()
    }
  }
  function onEscape(e: KeyboardEvent) {
    if (e.key === 'Escape' && !document.querySelector(':popover-open,dialog[open]'))
      void leaveWindow()
  }
  function onVisibility() {
    if (document.hidden && !pageFull.value) void leaveWindow()
  }
  onMounted(() => {
    document.addEventListener('fullscreenchange', sync)
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('keydown', onEscape)
    window.addEventListener('pagehide', leaveWindow)
    chrome.windows.onBoundsChanged.addListener(onBounds)
  })
  onBeforeUnmount(() => {
    document.removeEventListener('fullscreenchange', sync)
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('keydown', onEscape)
    window.removeEventListener('pagehide', leaveWindow)
    chrome.windows.onBoundsChanged.removeListener(onBounds)
    void leaveWindow()
  })

  async function windowFullscreen(key: string) {
    try {
      const win = await chrome.windows.getCurrent()
      if (!win.id || document.hidden) return
      const state = win.state === 'maximized' || win.state === 'fullscreen' ? win.state : 'normal'
      if (state !== 'fullscreen') await chrome.windows.update(win.id, { state: 'fullscreen' })
      restore = { id: win.id, state }
      workspaceFull.value = !key
      full.value = key
    } catch {
      notify('浏览器未允许全屏')
    }
  }

  async function toggleWorkspace() {
    if (restore || document.fullscreenElement === document.documentElement) {
      if (restore) await leaveWindow()
      else await document.exitFullscreen().catch(() => notify('请手动退出浏览器全屏'))
      return
    }
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined)
    try {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' })
    } catch {
      await windowFullscreen('')
    }
  }

  async function toggleScreen(key: string) {
    if (restore) {
      if (workspaceFull.value) {
        workspaceFull.value = false
        full.value = key
        return
      }
      return leaveWindow()
    }
    const el = document.getElementById(key)
    if (!el) return
    if (document.fullscreenElement === el)
      return document.exitFullscreen().catch(() => notify('请手动退出浏览器全屏'))
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined)
    try {
      await el.requestFullscreen({ navigationUI: 'hide' })
    } catch {
      await windowFullscreen(key)
    }
  }

  async function toggleFull(key = '') {
    if (pageFull.value) {
      const current = full.value
      pageFull.value = false
      full.value = ''
      if (!key || key === current) return
    }
    if (!key) return toggleWorkspace()
    if (mode() === 'page') {
      if (restore) await leaveWindow()
      else if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined)
      pageFull.value = true
      workspaceFull.value = false
      full.value = key
      return
    }
    await toggleScreen(key)
  }
  return { full, workspaceFull, pageFull, toggleFull, leaveWindow }
}
