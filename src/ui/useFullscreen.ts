import { onBeforeUnmount, onMounted, ref } from 'vue'

export function useFullscreen(notify: (message: string) => void) {
  const full = ref('')
  const workspaceFull = ref(false)
  let restore: { id: number; state: 'maximized' | 'normal' | 'fullscreen' } | undefined

  function sync() {
    const el = document.fullscreenElement
    workspaceFull.value = el === document.documentElement
    full.value = el?.classList.contains('pane') ? el.id : ''
  }

  async function leaveWindow() {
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
    if (document.hidden) void leaveWindow()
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

  async function toggleFull(key = '') {
    const el = key ? document.getElementById(key) : document.documentElement
    if (!el) return
    if (restore) {
      if (key && workspaceFull.value) {
        workspaceFull.value = false
        full.value = key
        return
      }
      return leaveWindow()
    }
    try {
      if (document.fullscreenElement === el) await document.exitFullscreen()
      else await el.requestFullscreen({ navigationUI: 'hide' })
    } catch {
      // Some Chromium builds deny element fullscreen on extension pages.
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
  }
  return { full, workspaceFull, toggleFull, leaveWindow }
}
