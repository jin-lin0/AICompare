import TurndownService from 'turndown'
import type { Site } from '../model'
import { readTurn, type Snapshot } from './turn'

type Selectors = { input?: string; send?: string; answer: string }
const sites: Record<string, Selectors> = {
  deepseek: {
    input: '#chat-input,textarea[placeholder*="DeepSeek"],textarea.ds-scroll-area',
    send: '.ds-icon-button:has(svg path[d*="M8.3125"]),div[role="button"]:has(svg[viewBox="0 0 14 16"]), .ds-icon-button:has(svg[viewBox="0 0 16 16"] path[d^="M8 1."])',
    answer:
      '.ds-assistant-message-main-content, .ds-markdown:not(.ds-think-content .ds-markdown):not([class*="thinking"] .ds-markdown)',
  },
  doubao: {
    input:
      'textarea[data-testid="chat_input_input"],#input-engine-container textarea,textarea[data-testid="chat-input"]',
    send: '[data-testid="chat_input_send_button"],[data-chat-action="send"],#flow-end-msg-send',
    answer:
      '.md-box-root, .semi-chat-message-content, [data-testid="receive_message"] [data-testid="message_text_content"], [data-testid="receive_message"] .flow-markdown-body, [data-testid="message_text_content"]:has(.flow-markdown-body), .flow-markdown-body',
  },
  kimi: {
    input: '.chat-input-editor[contenteditable=true],.chat-input [contenteditable=true]',
    send: '.send-button-container, .send-button, .send-btn, [data-testid="send-button"],.chat-editor-action__send',
    answer:
      '.segment-assistant .markdown, .segment-assistant .markdown-container, .markdown-container,.segment-content-box .markdown',
  },
  qwen: {
    input:
      '[data-slate-editor="true"][contenteditable="true"],#chat-input, .message-input-textarea',
    send: 'button[data-session-switch-target="send-query"],button[aria-label="发送消息"],.send-btn,[class*="sendButton"]',
    answer:
      '[data-role="assistant"] .markdown-body, [data-message-role="assistant"] .markdown, .qk-markdown-complete, .qk-markdown, .qwen-markdown, .tongyi-markdown, .qk-md-root, [class*="answerItem"] [class*="markdown"]',
  },
  yuanbao: {
    input: '.ql-editor[contenteditable=true]',
    send: '#yuanbao-send-btn, .agent-chat__input-box__send, [class*="send-btn"], [data-new-input-control="send"]',
    answer:
      '.hyc-common-markdown-style, .agent-chat__bubble--ai .hyc-content-md, .hyc-content-md, .hyc-common-markdown',
  },
  gemini: {
    input: 'rich-textarea [contenteditable=true],.ql-editor[role="textbox"][contenteditable=true]',
    send: 'button.send-button,button[aria-label="发送提示"],button[aria-label="Send message" i],button[data-test-id="send-button"]',
    answer:
      'model-response message-content, model-response .markdown, model-response .response-content',
  },
  grok: {
    input:
      '.tiptap[contenteditable=true],.ProseMirror[contenteditable=true],textarea[aria-label*="Grok" i],textarea[placeholder*="Grok" i],textarea[placeholder^="Ask, create images" i],textarea[data-testid="chat-input"],[data-testid="chat-input"] textarea',
    send: '[data-testid="chat-submit"],button[data-composer-action="send"],button[aria-label="Submit" i],button[aria-label="提交"],button[aria-label="发送提示"]',
    answer:
      '.response-content-markdown,[data-testid="assistant-message"] .markdown,.message-bubble:not(.user) .markdown,.markdown-body',
  },
  claude: {
    input: '[data-testid="chat-input"][contenteditable=true],.ProseMirror[contenteditable=true]',
    send: '[data-testid="send-message"],button[aria-label="Send message" i],button[aria-label="发送消息"]',
    answer: '[data-testid="assistant-message"],.font-claude-response',
  },
  metaso: {
    input: 'textarea.search-consult-textarea,textarea[data-testid^="MetaTextArea"]',
    send: '.send-arrow-button',
    answer:
      '[class*="result-responsive-layer"] .markdown-body, [class*="answer-content"] .markdown-body,[class*="markdown-content"]',
  },
  wenxin: {
    input: '#chat-textarea,.ci-textarea',
    send: '#ci-submit-button-ai,.ci-submit-button',
    answer: '.cosd-markdown-content,.ai-entry-block.ai-markdown',
  },
  zhipu: {
    input:
      '.chat-sender textarea,.chat-textarea textarea,textarea.el-textarea__inner[placeholder*="聊"],textarea.scroll-display-none',
    send: '.chat-sender button.send-button, .send-action button[aria-label="发送"],button.send-button',
    answer:
      '.ai-message .markdown-body,.markdown-body,.markdown-container,.answer-content .markdown, .chat-answer .markdown',
  },
  gpt: {
    input: '#prompt-textarea[contenteditable=true],textarea#prompt-textarea',
    send: 'button#composer-submit-button,button[data-testid="send-button"],button[data-testid="fruitjuice-send-button"],button[aria-label="Send prompt" i],button[aria-label="发送提示"],button[aria-label="发送消息"],button[aria-label="发送"],button[aria-label="Send message" i],button[aria-label="Send" i]',
    answer: '[data-message-author-role="assistant"] .markdown,[data-turn="assistant"] .markdown',
  },
}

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
  // Doubao swaps its placeholder textarea for a rich editor on focus.
  // Don't fall through to an unrelated search/feedback field during the swap.
  if (site.id === 'doubao' && !site.input) {
    if (doubaoDialogOpen()) return
    const field = find(
      '.tiptap.ProseMirror[contenteditable=true],.flow-chat-editor [contenteditable=true],[data-slate-editor=true][contenteditable=true]',
      sites.doubao.input,
      'textarea[placeholder*="发消息"],textarea.semi-input-textarea',
    )
    if (field && !field.matches('[readonly],[disabled],[aria-disabled=true]')) return field
    return
  }
  if (
    ['qwen', 'gemini', 'gpt', 'grok', 'claude', 'wenxin', 'zhipu', 'metaso'].includes(site.id) &&
    !site.input
  ) {
    const field =
      site.id === 'gpt'
        ? find(
            '#prompt-textarea[contenteditable=true]',
            sites.gpt.input,
            '.ProseMirror[contenteditable=true]:not(aside *,[role=dialog] *)',
          )
        : find(sites[site.id].input)
    if (
      field &&
      !field.matches('[readonly],[disabled],[aria-disabled=true]') &&
      (field.isContentEditable || field instanceof HTMLTextAreaElement)
    )
      return field
    return
  }
  const el = site.input
    ? find(site.input)
    : find(
        sites[site.id]?.input,
        'textarea[placeholder]:not([disabled]), [contenteditable="true"][role="textbox"], .ProseMirror[contenteditable="true"]',
        'main textarea,main [contenteditable="true"],textarea,[contenteditable="true"]',
      )
  if (
    el &&
    !el.matches('[readonly],[disabled],[aria-disabled=true]') &&
    (el.isContentEditable || el instanceof HTMLTextAreaElement)
  )
    return el
}
export function sendButton(site: Site, input: HTMLElement) {
  if (site.send) return find(site.send)
  if (site.id === 'gpt') {
    // ChatGPT reuses the submit control for voice and stop actions.
    const form = input.closest('form')
    const scope = form || document
    const selectors = form ? sites.gpt.send + ',button[type="submit"]' : sites.gpt.send!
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
  if (site.id === 'doubao') {
    const send = find(sites.doubao.send, 'button[data-testid="send-button"]')
    if (send && !send.matches('[data-chat-action="stop"],[aria-label*="停止"]')) return send
    return
  }
  const node = find(
    sites[site.id]?.send,
    '[data-testid="send-button"],[data-testid="chat-input-send"],button[aria-label="发送"],button[aria-label="发送消息"],[role="button"][aria-label="发送"],button[aria-label="Send message" i],button[aria-label="Send" i],button[title="发送"]',
  )
  if (node) return node
  const form = input.closest('form')
  return form?.querySelector<HTMLElement>('button[type=submit]') ?? undefined
}
export function busy() {
  return !!find(
    '[data-testid="stop-button"],[data-testid="chat_input_stop_button"],[data-chat-action="stop"],[data-testid="chat-stop"],[data-composer-action="stop"],[aria-label^="停止生成"],[aria-label="停止输出"],button[aria-label="停止"],.stop-button-container,button[aria-label^="Stop generating" i],button[aria-label="停止回答"],.stop-button:not([disabled])',
  )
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

export async function fill(input: HTMLElement, text: string) {
  if (busy()) throw new Error('正在生成上一条回答')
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
  if (busy()) throw new Error('正在生成上一条回答')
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
    if (busy()) throw new Error('正在生成上一条回答')
    const draft = value(field)
    if (!draft) {
      if (gpt && verified) throw Error('输入内容发生变化，已暂停发送')
      verified = 0
      if (attempts >= 3 || now - written < 650) continue
      attempts++
      written = now
      await fill(field, text)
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
  await fill(input, text)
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
  const choices = site.answer
    ? [site.answer]
    : [
        sites[site.id]?.answer,
        site.id === 'deepseek'
          ? '.ds-chat-message:not([class*="user"]):not([class*="system"])'
          : undefined,
        '[data-message-author-role="assistant"],[data-role="assistant"],[data-testid="assistant-message"],.assistant-message',
        '.markdown-body, .markdown',
      ]
  for (const selector of choices) {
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
  if (!site.answer && (site.id === 'gpt' || site.id === 'grok'))
    return readTurn(site.id, toMarkdown)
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
