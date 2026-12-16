import type { Command, Result, Site } from '../model'
import { busy, editor, snapshot, submit } from './editor'

const root = chrome.runtime.getURL('')
const parentOrigin = root.slice(0, -1)
// Only pair with the extension's own direct child frames. No question or answer
// ever crosses the page's postMessage channel.
if (window !== window.top) {
  window.addEventListener('message', (event) => {
    if (
      event.origin !== parentOrigin ||
      event.source !== parent ||
      event.data?.kind !== 'compare:pair'
    )
      return
    void chrome.runtime.sendMessage({ kind: 'compare:paired', key: event.data.key }).catch(() => {})
  })
}
let pending:
  | { id: string; initial: ReturnType<typeof snapshot>; site: Site; time: number; text: string }
  | undefined
let sending = false
async function handle(cmd: Command): Promise<Result> {
  if (location.origin !== new URL(cmd.site.url).origin) return { error: '网页地址已变更' }
  if (cmd.action === 'refresh') {
    setTimeout(() => location.reload(), 0)
    return {}
  }
  if (cmd.action === 'ping')
    return {
      ready: document.readyState !== 'loading' && !!editor(cmd.site),
      url: location.href,
      busy: busy(),
    }
  if (cmd.action === 'send') {
    const input = editor(cmd.site)
    if (!input || !cmd.id || !cmd.text) return { error: '请先登录或检查输入框' }
    if (sending || pending?.id === cmd.id) return { error: '已提交本次问题' }
    sending = true
    try {
      const initial = snapshot(cmd.site)
      await submit(cmd.site, input, cmd.text)
      pending = { id: cmd.id, initial, site: cmd.site, time: Date.now(), text: cmd.text }
    } finally {
      sending = false
    }
    return {}
  }
  if (!pending || cmd.id !== pending.id) return { error: '对话页面已刷新' }
  const { initial, site } = pending
  const current = snapshot(site)
  const changed =
    current.count > initial.count ||
    (current.count === initial.count && current.text !== initial.text)
  if (!changed && Date.now() - pending.time > 7000 && !busy()) {
    const el = editor(site)
    if (
      el &&
      (el instanceof HTMLTextAreaElement ? el.value : el.innerText).replace(/\s/g, '') ===
        pending.text.replace(/\s/g, '')
    )
      return { error: '官网未提交，请检查输入框' }
  }
  return { text: changed ? current.text : '', busy: busy() }
}
chrome.runtime.onMessage.addListener((command: Command, sender, respond) => {
  if (
    sender.id !== chrome.runtime.id ||
    sender.origin !== parentOrigin ||
    command.kind !== 'compare'
  )
    return
  handle(command)
    .then(respond)
    .catch((error) => respond({ error: error.message || '网页操作失败' }))
  return true
})
