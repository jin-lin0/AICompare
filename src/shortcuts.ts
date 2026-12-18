export const workspaceShortcuts = [
  ['focusShortcut', '聚焦提问框', 'KeyQ'],
  ['templatesShortcut', '提问模板', 'KeyT'],
  ['summaryShortcut', '总结本轮回答', 'KeyS'],
  ['newChatShortcut', '新建会话', 'KeyN'],
  ['layoutShortcut', '切换布局', 'KeyL'],
  ['fullscreenShortcut', '工作台全屏', 'KeyF'],
] as const

export const editorShortcuts = [
  ['filterShortcut', '筛选提问模板', 'Slash'],
  ['sendShortcut', '发送问题', 'Enter'],
  ['newlineShortcut', '换行', 'KeyM'],
] as const

const slots = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const
export const presetShortcuts = slots.map(
  (slot) => [`preset${slot}Shortcut`, '组合 ' + slot, 'Digit' + slot] as const,
)
export const shortcuts = [...workspaceShortcuts, ...presetShortcuts, ...editorShortcuts]
export type ShortcutAction = (typeof shortcuts)[number][0]
export type ShortcutBindings = Record<ShortcutAction, string>

export const defaultShortcuts = Object.fromEntries(
  shortcuts.map(([action, , key]) => [action, 'Ctrl+Shift+' + key]),
) as ShortcutBindings

export function validShortcut(code: unknown): code is string {
  return (
    typeof code === 'string' && /^(Ctrl|Alt)\+Shift\+(Key[A-Z]|Digit[0-9]|Slash|Enter)$/.test(code)
  )
}

export function shortcutOwner(bindings: ShortcutBindings, code: string) {
  return shortcuts.find(([action]) => bindings[action] === code)?.[0]
}

export function readShortcuts(stored?: Partial<ShortcutBindings>): ShortcutBindings {
  const bindings = { ...defaultShortcuts }
  const used = new Set<string>()
  for (const [action] of shortcuts) {
    const code = stored?.[action]
    if (!validShortcut(code) || used.has(code)) continue
    const owner = shortcutOwner(bindings, code)
    if (owner) bindings[owner] = bindings[action]
    bindings[action] = code
    used.add(code)
  }
  return bindings
}

export function shortcutLabel(code: string) {
  return code
    .replace('Alt', 'Alt / ⌥')
    .replace(/Key|Digit/, '')
    .replace('Slash', '/')
    .replaceAll('+', ' + ')
}
export function command(e: KeyboardEvent) {
  if (
    e.defaultPrevented ||
    e.isComposing ||
    e.keyCode === 229 ||
    e.metaKey ||
    !e.shiftKey ||
    e.ctrlKey === e.altKey
  )
    return
  return (e.ctrlKey ? 'Ctrl' : 'Alt') + '+Shift+' + e.code
}
