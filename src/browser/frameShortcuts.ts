export function forwardShortcuts(port: chrome.runtime.Port, host: Window) {
  const codes = new Set<string>()
  function keydown(e: KeyboardEvent) {
    if (
      !e.isTrusted ||
      e.defaultPrevented ||
      e.isComposing ||
      e.keyCode === 229 ||
      e.metaKey ||
      !e.shiftKey ||
      e.ctrlKey === e.altKey
    )
      return
    const code = (e.ctrlKey ? 'Ctrl' : 'Alt') + '+Shift+' + e.code
    if (!codes.has(code)) return
    e.preventDefault()
    e.stopImmediatePropagation()
    if (!e.repeat) port.postMessage(code)
  }
  port.onMessage.addListener((keys: string[]) => {
    codes.clear()
    for (const code of keys) codes.add(code)
  })
  host.addEventListener('keydown', keydown, true)
  port.onDisconnect.addListener(() => host.removeEventListener('keydown', keydown, true))
}
