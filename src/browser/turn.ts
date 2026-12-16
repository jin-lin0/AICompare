export interface Snapshot {
  count: number
  text: string
  key?: string
  user?: string
  userKey?: string
  waiting?: boolean
}

const commonUser =
  '[data-message-author-role="user"],[data-message-role="user"],[data-turn="user"],[data-role="user"],[data-testid="user-message"]'
const commonAssistant =
  '[data-message-author-role="assistant"],[data-message-role="assistant"],[data-turn="assistant"],[data-role="assistant"],[data-testid="assistant-message"],.assistant-message'
const ignored =
  'nav,aside,form,[contenteditable=true],[hidden],[aria-hidden=true],[inert],.thinking-container,[data-testid*="thinking"],[data-testid*="reasoning"]'
const chromeElements =
  ignored +
  ',button,[role=button],[role=toolbar],.sr-only,.visually-hidden,.loading-dots,svg,script,style'
const status =
  /^(?:grok\s*)?(?:正在重新连接|重新连接中?|正在重连|重连中|连接中|正在连接|正在思考|思考中|加载中|正在生成|正在搜索|reconnecting|connecting|loading|thinking|generating|searching)[.…。\s]*$/i

const selectors = {
  gpt: {
    user: commonUser + ',[data-content-search-unit-key$=":user"],[data-user-message-bubble="true"]',
    assistant:
      commonAssistant +
      ',[data-content-search-unit-key$=":assistant"],[data-assistant-message-bubble="true"]',
    content:
      '.markdown,.markdown-body,.prose,[data-message-content],[data-testid="message-content"]',
    fallback: [
      '[data-turn-key] .markdown,[data-turn-key] .prose,[data-testid^="conversation-turn-"] .markdown',
      'main .markdown,main .markdown-body',
    ],
  },
  grok: {
    user:
      commonUser +
      ',.message-bubble.user,.message-bubble[aria-label="You" i],.message-bubble[aria-label="你"],.message-bubble[aria-label="我"]',
    assistant: commonAssistant + ',.message-bubble[aria-label^="Grok" i]',
    content: '.response-content-markdown,.markdown,.markdown-body,[data-testid="message-content"]',
    fallback: [
      '.response-content-markdown',
      '.message-bubble:not(.user) .markdown',
      'main .markdown-body',
    ],
  },
}

export function sameQuestion(a: string | undefined, b: string) {
  const normalize = (text: string) =>
    text
      .replace(/[\u200b\ufeff]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
  return !!a && normalize(a) === normalize(b)
}

function key(node?: HTMLElement) {
  const el = node?.closest(
    '[data-message-id],[data-content-search-unit-key],[data-turn-key],[id^="response-"],[data-testid^="conversation-turn-"]',
  )
  return (
    el?.getAttribute('data-message-id') ||
    el?.getAttribute('data-content-search-unit-key') ||
    el?.getAttribute('data-turn-key') ||
    el?.id ||
    el?.getAttribute('data-testid') ||
    undefined
  )
}

function clean(node: HTMLElement) {
  const copy = node.cloneNode(true) as HTMLElement
  copy.querySelectorAll(chromeElements).forEach((child) => child.remove())
  return copy
}

function questionText(node: HTMLElement) {
  const copy = clean(node)
  // textContent alone joins words across hard breaks and rendered paragraphs.
  copy.querySelectorAll('br').forEach((el) => el.replaceWith('\n'))
  copy.querySelectorAll('p,div,li,pre').forEach((el) => el.after('\n'))
  return copy.textContent?.trim()
}

function outermost(root: Document | HTMLElement, selector: string) {
  const nodes = Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => !el.closest(ignored),
  )
  return nodes.filter((node) => !node.parentElement?.closest(selector))
}

// Anchor the reply to the last user turn. The virtualized list may remove older
// turns while a new answer streams, so message counts alone are not reliable.
export function readTurn(id: 'gpt' | 'grok', markdown: (element: HTMLElement) => string): Snapshot {
  const s = selectors[id]
  const users = outermost(document, s.user)
  const question = users.at(-1)
  const bubble =
    question?.querySelector<HTMLElement>(
      '[data-user-message-bubble=true],.response-content-markdown',
    ) || question
  const user = bubble ? questionText(bubble) : undefined
  const afterQuestion = (node: HTMLElement) =>
    !node.closest(s.user) &&
    (!question ||
      (!node.contains(question) &&
        !!(question.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)))
  const replies = outermost(document, s.assistant).filter((node) => !node.closest(s.user))
  const last = replies.at(-1)
  const candidate = last && afterQuestion(last) ? last : undefined
  // Legacy pages sometimes expose only the rendered Markdown. Never match a
  // generic page-wide status panel when an actual assistant turn exists.
  let fallback: HTMLElement[] = []
  if (!candidate) {
    for (const selector of s.fallback) {
      fallback = outermost(document, selector).filter(afterQuestion)
      if (fallback.length) break
    }
  }
  const root = candidate || fallback.at(-1)
  const base = {
    count: replies.length + fallback.length,
    user,
    userKey: key(question),
    key: key(root),
  }
  if (!root) return { ...base, text: '', waiting: !!question }
  const copy = clean(root)
  let statusOnly = false
  const waiting =
    root.matches('[aria-busy=true],[data-streaming=true],.result-streaming') ||
    !!copy.querySelector('[aria-busy=true],[data-streaming=true],.result-streaming')
  for (const el of copy.querySelectorAll(
    '[role=status],[role=alert],.loading-text,p,span,h1,h2,h3,h4,strong',
  )) {
    if (el.closest('pre,code,blockquote')) continue
    if (status.test(el.textContent?.trim() || '')) {
      statusOnly = true
      el.remove()
    }
  }
  const parts = copy.matches(s.content) ? [] : outermost(copy, s.content)
  const text = (parts.length ? parts : [copy]).map(markdown).filter(Boolean).join('\n\n')
  const plain = text.replace(/[*_#]/g, '').trim()
  if (
    status.test(plain) ||
    (statusOnly && /^grok$/i.test(plain)) ||
    (!candidate && sameQuestion(plain, user || ''))
  )
    return { ...base, text: '', waiting: true }
  return { ...base, text, waiting: waiting || !text }
}

export function hasReply(initial: Snapshot, current: Snapshot, question: string) {
  if (!current.text) return false
  if (current.user && !sameQuestion(current.user, question)) return false
  if (current.key && current.key !== initial.key) return true
  if (current.userKey && current.userKey !== initial.userKey) return true
  if (current.user && current.user !== initial.user) return true
  return current.count > initial.count || current.text !== initial.text
}
