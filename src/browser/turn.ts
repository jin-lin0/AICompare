import type { Site } from '../model'
export interface Snapshot {
  count: number
  text: string
  key?: string
  user?: string
  userKey?: string
  waiting?: boolean
  complete?: boolean
}

const ignored =
  'nav,aside,form,[contenteditable=true],[hidden],[aria-hidden=true],[inert],.thinking-container,[data-testid*="thinking"],[data-testid*="reasoning"]'
const chromeElements =
  ignored +
  ',button,[role=button],[role=toolbar],.sr-only,.visually-hidden,.loading-dots,svg,script,style,h4[data-conversation-role],h5[data-conversation-role]'
const status =
  /^(?:grok\s*)?(?:正在重新连接|重新连接中?|正在重连|重连中|连接中|正在连接|正在思考|思考中|加载中|正在生成|正在搜索|reconnecting|connecting|loading|thinking|generating|searching)[.…。\s]*$/i

// A user CSS selector is always one expression, including multiline selectors.
// Never try unrelated fallback elements when an explicit selector stops matching.
export function selectorGroups(
  site: Site,
  key: 'input' | 'send' | 'answer' | 'content' | 'complete',
): string[] {
  const override = site[key]
  return override ? [override] : site.defaults?.[key]?.split(',\n') || []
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
    '[data-message-id],[data-chatgpt-selection-message-id],[data-chatgpt-search-message-ids],[data-chatgpt-search-unit-key],[data-content-search-unit-key],[data-turn-key],[id^="response-"],[data-testid^="conversation-turn-"]',
  )
  return (
    el?.getAttribute('data-message-id') ||
    el?.getAttribute('data-chatgpt-selection-message-id') ||
    el?.getAttribute('data-chatgpt-search-message-ids') ||
    el?.getAttribute('data-chatgpt-search-unit-key') ||
    el?.getAttribute('data-content-search-unit-key') ||
    el?.getAttribute('data-turn-key') ||
    el?.id ||
    el?.getAttribute('data-testid') ||
    undefined
  )
}

const yuanbaoExtras = [
  '.agent-chat__bubble__prefix',
  '.agent-chat__bubble__suffix',
  '.agent-chat__toolbar',
  '.agent-chat__conv--ai__toolbar',
  '.hyc-component-deep-search-agent__think__header-container',
  '.hyc-component-deep-search-agent__think',
  '.hyc-component-reasoner__think',
  '.hyc-component-deepsearch-cot__think',
  '.hyc-common-markdown-style-cot',
  '.hyc-content-tool-process',
  '.hyc-content-md__debug-copy',
  '.hyc-content-md__reading-btn',
  '.hyc-content-md__expand',
  '.hyc-common-markdown__code-footer',
  '.hyc-common-markdown__table-actions',
  '.hyc-common-markdown__table-actions-sticky',
  '.ybc-li-component__dot-wp',
].join(',')
function clean(node: HTMLElement, yuanbao = false) {
  const copy = node.cloneNode(true) as HTMLElement
  copy
    .querySelectorAll(yuanbao ? chromeElements + ',' + yuanbaoExtras : chromeElements)
    .forEach((child) => child.remove())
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
export function readTurn(site: Site, markdown: (element: HTMLElement) => string): Snapshot {
  const { id, defaults } = site
  const userSelector = site.question || defaults?.question
  const [assistant, ...fallbacks] = selectorGroups(site, 'answer')
  if (!userSelector || !assistant) return { count: 0, text: '' }
  // The sidebar and dialogs may contain previews of unrelated conversations.
  const thread =
    id === 'gpt'
      ? document.querySelector<HTMLElement>('[data-thread-find-target="conversation"]') ||
        document.querySelector<HTMLElement>('main') ||
        document
      : document
  const users = outermost(thread, userSelector)
  const question = users.at(-1)
  const bubble =
    question?.querySelector<HTMLElement>(
      id === 'yuanbao' && !site.question
        ? '.agent-chat__bubble__content'
        : '[data-user-message-bubble=true],.response-content-markdown',
    ) || question
  const user = bubble ? questionText(bubble) : undefined
  if (site.question && !user) return { count: 0, text: '' }
  const afterQuestion = (node: HTMLElement) =>
    !node.closest(userSelector) &&
    (!question ||
      (!node.contains(question) &&
        !!(question.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)))
  const replies = outermost(thread, assistant).filter((node) => !node.closest(userSelector))
  const last = replies.at(-1)
  const candidate = last && afterQuestion(last) ? last : undefined
  // Legacy pages sometimes expose only the rendered Markdown. Never match a
  // generic page-wide status panel when an actual assistant turn exists.
  let fallback: HTMLElement[] = []
  if (!candidate) {
    for (const selector of fallbacks) {
      fallback = outermost(thread, selector).filter(afterQuestion)
      if (fallback.length) break
    }
  }
  let root = candidate || fallback.at(-1)
  const yuanbao = id === 'yuanbao'
  if (yuanbao && !candidate && root) {
    const item = root.closest<HTMLElement>('.agent-chat__list__item,[data-message-id]')
    if (item && afterQuestion(item)) root = item
  }
  const base = {
    count: replies.length + fallback.length,
    user,
    userKey: key(question),
    key: key(root),
  }
  if (!root) return { ...base, text: '', waiting: !!question }
  const done = site.complete || defaults?.complete
  const copy = clean(root, yuanbao)
  let complete = !!done && !!(root.closest(done) || root.querySelector(done))
  let statusOnly = false
  const streaming = site.streaming || defaults?.streaming
  let waiting =
    !!streaming &&
    (site.streaming
      ? !!(root.closest(streaming) || root.querySelector(streaming))
      : !!(root.matches(streaming) || copy.querySelector(streaming)))
  if (yuanbao) {
    copy
      .querySelectorAll('.hyc-content-md__waiting,.hyc-content-loading')
      .forEach((el) => el.remove())
    if (!site.complete && done) {
      const [controls, block] = selectorGroups(site, 'complete')
      const speech = copy.querySelectorAll('.agent-chat__conv--ai__speech_show')
      const tail = Array.from(
        (speech[speech.length - 1] || copy).querySelectorAll('.hyc-content-md'),
      ).at(-1)
      const blockDone = (tail || copy).matches(block || done)
      // 新版元宝的首块可能已标记完成，整条回答结束后才会显示本轮操作栏。
      if (speech.length && block && root.matches('.agent-chat__bubble--ai')) {
        complete = !waiting && (!tail || blockDone) && outermost(root, controls).length > 0
        waiting = !complete
      } else {
        complete = !waiting && blockDone
      }
    }
  }
  for (const el of copy.querySelectorAll(
    '[role=status],[role=alert],.loading-text,p,span,h1,h2,h3,h4,strong',
  )) {
    if (el.closest('pre,code,blockquote')) continue
    if (status.test(el.textContent?.trim() || '')) {
      statusOnly = true
      el.remove()
    }
  }
  // Resolve user CSS on the live tree, so ancestor combinators also work.
  // Defaults operate on the cleaned copy to omit status messages and controls.
  let parts: HTMLElement[] = []
  for (const selector of selectorGroups(site, 'content')) {
    const source = site.content ? root : copy
    if (source.matches(selector)) {
      parts = [copy]
      break
    }
    const matches = outermost(source, selector)
    if (matches.length) {
      parts = site.content ? matches.map((el) => clean(el, yuanbao)) : matches
      break
    }
  }
  const text = (parts.length || site.content ? parts : [copy])
    .map(markdown)
    .filter(Boolean)
    .join('\n\n')
  const plain = text.replace(/[*_#]/g, '').trim()
  if (
    status.test(plain) ||
    (statusOnly && /^grok$/i.test(plain)) ||
    (!candidate && sameQuestion(plain, user || ''))
  )
    return { ...base, text: '', waiting: true }
  return { ...base, text, complete, waiting: !text || (waiting && !complete) }
}

export function readIssue(current: Snapshot, question?: string) {
  if (current.user && question && !sameQuestion(current.user, question)) return '官网问题与本轮不符'
  if (current.text) return '仍是上一轮回答'
  if (current.key || current.complete) return '未识别到回答正文'
  return current.user ? '未找到本轮回答区域' : '未识别到官网对话'
}

export function hasReply(initial: Snapshot, current: Snapshot, question: string) {
  if (!current.text) return false
  if (current.user && !sameQuestion(current.user, question)) return false
  if (current.key && current.key !== initial.key) return true
  if (current.userKey && current.userKey !== initial.userKey) return true
  if (current.user && current.user !== initial.user) return true
  return current.count > initial.count || current.text !== initial.text
}
