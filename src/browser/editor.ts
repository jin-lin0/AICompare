import TurndownService from 'turndown'
import type { Site } from '../model'
import { readTurn, selectorGroups, type Snapshot } from './turn'

function shown(el: HTMLElement) {
  const box = el.getBoundingClientRect()
  const style = getComputedStyle(el)
  return (
    box.width > 2 &&
    box.height > 2 &&
    style.visibility !== 'hidden' &&
    style.opacity !== '0' &&
    !el.closest('[inert],[aria-hidden="true"]')
  )
}
function find(...selectors: (string | undefined)[]) {
  for (const selector of selectors) {
    if (!selector) continue
    const node = Array.from(document.querySelectorAll<HTMLElement>(selector)).filter(shown).at(-1)
    if (node) return node
  }
}
export function doubaoDialogOpen() {
  return (
    !!find('[role="dialog"],dialog[open]') &&
    !!document.querySelector(
      'main[aria-hidden=true], main[inert], [aria-hidden=true] [data-testid=chat_input_input], [aria-hidden=true] .tiptap.ProseMirror',
    )
  )
}
export function blocker(site: Site) {
  if (site.id === 'gemini') {
    const error = find('[role=alert],.error-message,.error-title,main h1,main h2')
    const text = error?.innerText || (!editor(site) ? document.body?.innerText.slice(0, 300) : '')
    if (/Gemini\s*开小差了|something went wrong with gemini/i.test(text || ''))
      return 'Gemini 开小差了，请检查官网'
  }
  if (site.id === 'doubao' && doubaoDialogOpen()) return '请先处理豆包弹窗'
  if (
    site.id === 'qwen' &&
    find('[role="dialog"],[aria-modal=true]') &&
    document.querySelector('[aria-hidden=true] [data-slate-editor=true]')
  )
    return '请先处理千问弹窗'
  if (
    ['claude', 'gpt', 'grok'].includes(site.id) &&
    (document.querySelector('#challenge-running,#challenge-form,#challenge-stage') ||
      /just a moment|正在进行安全验证|请稍候|checking your browser/i.test(document.title))
  )
    return '请在官网完成验证'
  if (['zhipu', 'wenxin', 'metaso', 'claude', 'gpt', 'gemini', 'qwen', 'grok'].includes(site.id)) {
    const dialog = find('[role=dialog],dialog[open],[aria-modal=true],.login-dialog,.login-modal')
    if (
      dialog &&
      /扫码登录|登录后|登录以|登录或注册|手机号登录|sign in to|log in to/i.test(dialog.innerText)
    )
      return '请先登录' + site.name
  }
}
export function editor(site: Site) {
  if (site.id === 'doubao' && doubaoDialogOpen()) return
  const el = find(...selectorGroups(site, 'input'))
  if (
    el &&
    !el.matches('[readonly],[disabled],[aria-disabled=true]') &&
    (el.isContentEditable || el instanceof HTMLTextAreaElement)
  )
    return el
}
export function sendButton(site: Site, input: HTMLElement) {
  if (site.id === 'gpt') {
    // ChatGPT reuses the submit control for voice and stop actions.
    const form = input.closest('form')
    const scope = form || document
    const selectors =
      site.send || [site.defaults?.send, form && 'button[type="submit"]'].filter(Boolean).join(',')
    if (!selectors) return
    const buttons = Array.from(scope.querySelectorAll<HTMLElement>(selectors)).filter((button) => {
      if (!shown(button) || (!form && button.closest('form,aside,[role=dialog]'))) return false
      const label = [
        button.dataset.testid,
        button.getAttribute('aria-label'),
        button.title,
        button.innerText,
      ].join(' ')
      return !/voice|speech|audio|dictat|microphone|stop|cancel|attach|语音|听写|录音|麦克风|停止|取消|附件/i.test(
        label,
      )
    })
    return (
      buttons.find((b) => b.id === 'composer-submit-button') ??
      buttons.find((b) =>
        b.matches('[data-testid="send-button"],[data-testid="fruitjuice-send-button"]'),
      ) ??
      (buttons.length === 1 ? buttons[0] : undefined)
    )
  }
  const node = find(...selectorGroups(site, 'send'))
  if (site.id === 'doubao' && node?.matches('[data-chat-action="stop"],[aria-label*="停止"]'))
    return
  if (node || site.send || site.id === 'doubao') return node
  const form = input.closest('form')
  return form?.querySelector<HTMLElement>('button[type=submit]') ?? undefined
}
export function busy(site: Site) {
  return !!find(site.stop || site.defaults?.stop)
}
function value(node: HTMLElement) {
  if (node.matches('[data-slate-editor=true]') && node.querySelector('[data-slate-node]')) {
    return Array.from(node.querySelectorAll('[data-slate-string]'), (part) => part.textContent)
      .join('')
      .trim()
  }
  return (
    node instanceof HTMLTextAreaElement ? node.value : node.innerText || node.textContent || ''
  )
    .replaceAll('\u200b', '')
    .trim()
}
function enabled(button: HTMLElement) {
  return !button.matches(
    '[disabled],[aria-disabled=true],[data-disabled]:not([data-disabled=false]),.send-button--disabled,[data-testid=stop-button],[data-composer-action=stop]',
  )
}
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export async function fill(input: HTMLElement, text: string, site: Site) {
  if (busy(site)) throw new Error('正在生成上一条回答')
  const current = value(input)
  if (current && current !== text) throw new Error('官网有未发送的草稿')
  if (
    input instanceof HTMLTextAreaElement &&
    (input.disabled || input.readOnly || (input.maxLength > 0 && input.maxLength < text.length))
  )
    throw new Error('输入框不可用或内容超出长度限制')
  input.focus()
  if (!current) {
    if (input instanceof HTMLTextAreaElement) {
      // Use the native setter so controlled textareas see a genuine value change.
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        input,
        text,
      )
      input.dispatchEvent(
        new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }),
      )
      input.dispatchEvent(new Event('change', { bubbles: true }))
      input.setSelectionRange(text.length, text.length)
    } else {
      const range = document.createRange()
      range.selectNodeContents(input)
      const selection = getSelection()
      selection?.removeAllRanges()
      selection?.addRange(range)
      // Let editors with their own document model handle plain-text paste first.
      if (
        input.matches('.ProseMirror,.tiptap,.ql-editor,[data-slate-editor=true],.chat-input-editor')
      ) {
        const data = new DataTransfer()
        data.setData('text/plain', text)
        const unhandled = input.dispatchEvent(
          new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
        )
        if (!unhandled) await pause(100)
      }
      if (input.isConnected && document.activeElement === input && !value(input)) {
        document.execCommand('insertText', false, text)
      }
    }
  }
}
// ProseMirror renders adjacent paragraphs with extra line breaks in innerText.
// Keep horizontal whitespace significant, particularly for pasted code.
function matchesDraft(input: HTMLElement, current: string, text: string) {
  const expected = text.replace(/\r\n?/g, '\n').replaceAll('\u200b', '').trim()
  if (current === expected) return true
  if (!input.isContentEditable) return false
  const rendered = (s: string) =>
    s.replaceAll('\u00a0', ' ').replace(/\r\n?/g, '\n').replace(/\n+/g, '\n')
  return rendered(current) === rendered(expected)
}

async function submitStable(site: Site, initial: HTMLElement, text: string) {
  const gpt = site.id === 'gpt'
  const chatPath = location.pathname
  if (busy(site)) throw new Error('正在生成上一条回答')
  // Focus first. The placeholder may be detached synchronously or after the
  // first input. Only write to a freshly located, stable and empty editor.
  initial.focus()
  let field: HTMLElement | undefined
  let mounted = 0
  let written = -Infinity
  let attempts = 0
  let verified = 0
  const start = Date.now()
  while (Date.now() - start < (gpt ? 12000 : 8000)) {
    await pause(90)
    if (gpt && location.pathname !== chatPath) throw Error('会话已切换，请重新选择标签页')
    const reason = blocker(site)
    if (reason) throw new Error(reason)
    const current = editor(site)
    const now = Date.now()
    if (current !== field) {
      field = current
      mounted = now
      verified = 0
      if (field && document.activeElement !== field) field.focus()
      continue
    }
    if (!field || !field.isConnected || now - mounted < 150) continue
    if (busy(site)) throw new Error('正在生成上一条回答')
    const draft = value(field)
    if (!draft) {
      if (gpt && verified) throw Error('输入内容发生变化，已暂停发送')
      verified = 0
      if (attempts >= 3 || now - written < 650) continue
      attempts++
      written = now
      await fill(field, text, site)
      continue
    }
    if (!matchesDraft(field, draft, text)) {
      throw new Error(attempts || verified ? '输入内容发生变化，已暂停发送' : '官网有未发送的草稿')
    }
    if (!verified) verified = now
    // Do not press Enter or retry a click. The real control may not have
    // finished switching from voice/stop mode, even with the text present.
    if (now - verified < (field instanceof HTMLTextAreaElement ? 460 : 160)) continue
    const button = sendButton(site, field)
    if (button && enabled(button)) {
      button.click()
      return
    }
  }
  if (!field || !field.isConnected) throw new Error(site.name + '输入框未就绪，请检查登录或弹窗')
  if (!value(field)) throw new Error(site.name + '未保留输入，请打开官网重试')
  throw new Error(site.name + '发送按钮不可用，请检查官网')
}

export async function submit(site: Site, input: HTMLElement, text: string) {
  if (site.id === 'doubao' || site.id === 'gpt') return submitStable(site, input, text)
  await fill(input, text, site)
  for (let i = 0; i < 16; i++) {
    await pause(90)
    if (!input.isConnected || !value(input)) throw new Error('填写失败，请检查官网')
    if (value(input).replace(/[\s\u200b]/g, '') !== text.replace(/[\s\u200b]/g, ''))
      throw new Error('输入内容发生变化，已暂停发送')
    const button = sendButton(site, input)
    if (button && enabled(button)) {
      button.click()
      return
    }
    if (!button && i === 9 && !site.send) {
      input.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          code: 'Enter',
          keyCode: 13,
          which: 13,
          bubbles: true,
          cancelable: true,
        }),
      )
      return
    }
  }
  throw new Error('发送按钮不可用，请检查官网')
}

const md = new TurndownService({ codeBlockStyle: 'fenced', headingStyle: 'atx' })
md.addRule('table', {
  filter: 'table',
  replacement(_, node) {
    const rows = Array.from((node as HTMLTableElement).rows, (row) =>
      Array.from(row.cells, (cell) =>
        (cell.textContent || '').trim().replaceAll('|', '\\|').replace(/\s+/g, ' '),
      ),
    )
    if (!rows.length) return ''
    rows.splice(
      1,
      0,
      rows[0].map(() => '---'),
    )
    return '\n\n' + rows.map((row) => '| ' + row.join(' | ') + ' |').join('\n') + '\n\n'
  },
})
md.remove(['button', 'script', 'style', 'img', 'iframe', 'noscript', 'textarea', 'input'])
export function toMarkdown(element: HTMLElement) {
  const copy = element.cloneNode(true) as HTMLElement
  copy
    .querySelectorAll(
      '.ds-markdown-cite,svg,[hidden],[aria-hidden=true],[role=button],.katex-mathml,[data-testid*=thinking],.ds-think-content',
    )
    .forEach((el) => el.remove())
  copy.querySelectorAll('pre').forEach((pre) => {
    const code = pre.querySelector('code')
    if (code) pre.replaceChildren(code)
  })
  return md.turndown(copy).trim()
}
export function answerNodes(site: Site) {
  for (const selector of selectorGroups(site, 'answer')) {
    if (!selector) continue
    const nodes = Array.from(document.querySelectorAll<HTMLElement>(selector)).filter(
      (node) =>
        !node.closest(
          '[data-message-author-role="user"],[data-role="user"],[contenteditable=true],aside,nav,form,[data-testid="send_message"],.ds-user-message,.ds-chat-message[class*="user"],[data-message-role="user"]',
        ),
    )
    if (nodes.length) return nodes.filter((n) => !n.parentElement?.closest(selector))
  }
  return []
}
export function snapshot(site: Site): Snapshot {
  if (site.defaults?.question || site.question) return readTurn(site, toMarkdown)
  const nodes = answerNodes(site)
  const last = nodes.at(-1)
  if (!last) return { count: 0, text: '' }
  // A single turn can contain separate prose and code blocks. Keep the
  // boundaries of the most recent reply rather than just its final block.
  const container = last.closest(
    '[data-message-id],[data-message-role="assistant"],[data-message-author-role="assistant"],[data-testid="receive_message"],model-response,.segment-assistant',
  )
  const parts = container ? nodes.filter((n) => container.contains(n)) : [last]
  return { count: nodes.length, text: parts.map(toMarkdown).filter(Boolean).join('\n\n') }
}
