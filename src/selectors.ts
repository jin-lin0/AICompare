export const selectorLabels = {
  input: '输入框',
  send: '发送按钮',
  answer: 'AI 回答',
  stop: '停止生成按钮',
  question: '用户问题',
  content: '回答正文',
  streaming: '生成中标记',
  complete: '完成标记',
}
export type SelectorKey = keyof typeof selectorLabels
export type SelectorValues = Partial<Record<SelectorKey, string>>
export type SelectorCounts = Partial<Record<SelectorKey, number>>
export type InspectSelectors = (id: string, rules: SelectorValues) => Promise<SelectorCounts>
export const selectorKeys = Object.keys(selectorLabels) as SelectorKey[]

const commonUser =
  '[data-message-author-role="user"],[data-message-role="user"],[data-turn="user"],[data-role="user"],[data-testid="user-message"]'
const commonAssistant =
  '[data-message-author-role="assistant"],[data-message-role="assistant"],[data-turn="assistant"],[data-role="assistant"],[data-testid="assistant-message"],.assistant-message'
const gptBody = '[data-markdown-text-style="assistant-message"]'
const gptKey = (role: 'user' | 'assistant') =>
  ['data-content-search-unit-key', 'data-chatgpt-search-unit-key']
    .flatMap((attr) => [`[${attr}$=":${role}"]`, `[${attr}$=":${role[0]}"]`])
    .join(',')

// One CSS list per field. New lines separate built-in priority groups.
const ordered = (...css: string[]) => css.join(',\n')
const turnRules = {
  gpt: {
    complete: '[data-talvt-turn-state="complete"]',
    question: [
      commonUser,
      gptKey('user'),
      '[data-user-message-bubble="true"]',
      'div[data-conversation-role="user"]',
    ].join(','),
    answer: ordered(
      [
        commonAssistant,
        gptKey('assistant'),
        '[data-assistant-message-bubble="true"]',
        'div[data-conversation-role="assistant"]',
        gptBody,
      ].join(','),
      '[data-turn-key] .markdown,[data-turn-key] .prose,[data-testid^="conversation-turn-"] .markdown',
      'main .markdown,main .markdown-body',
    ),
    content: ordered(
      gptBody,
      '.markdown,.markdown-body,.prose,[data-message-content],[data-testid="message-content"]',
    ),
  },
  grok: {
    question:
      commonUser +
      ',.message-bubble.user,.message-bubble[aria-label="You" i],.message-bubble[aria-label="你"],.message-bubble[aria-label="我"]',
    answer: ordered(
      commonAssistant + ',.message-bubble[aria-label^="Grok" i]',
      '.response-content-markdown',
      '.message-bubble:not(.user) .markdown',
      'main .markdown-body',
    ),
    content: '.response-content-markdown,.markdown,.markdown-body,[data-testid="message-content"]',
  },
}

const generic = {
  input: ordered(
    'textarea[placeholder]:not([disabled]), [contenteditable="true"][role="textbox"], .ProseMirror[contenteditable="true"]',
    'main textarea,main [contenteditable="true"],textarea,[contenteditable="true"]',
  ),
  send: '[data-testid="send-button"],[data-testid="chat-input-send"],button[aria-label="发送"],button[aria-label="发送消息"],[role="button"][aria-label="发送"],button[aria-label="Send message" i],button[aria-label="Send" i],button[title="发送"]',
  answer: ordered(
    '[data-message-author-role="assistant"],[data-role="assistant"],[data-testid="assistant-message"],.assistant-message',
    '.markdown-body, .markdown',
  ),
}
const sites: Record<
  string,
  SelectorValues & Required<Pick<SelectorValues, 'input' | 'send' | 'answer'>>
> = {
  deepseek: {
    input: '#chat-input,textarea[placeholder*="DeepSeek"],textarea.ds-scroll-area',
    send: '.ds-icon-button:has(svg path[d*="M8.3125"]),div[role="button"]:has(svg[viewBox="0 0 14 16"]), .ds-icon-button:has(svg[viewBox="0 0 16 16"] path[d^="M8 1."])',
    answer: ordered(
      '.ds-assistant-message-main-content, .ds-markdown:not(.ds-think-content .ds-markdown):not([class*="thinking"] .ds-markdown)',
      '.ds-chat-message:not([class*="user"]):not([class*="system"])',
    ),
  },
  doubao: {
    input: ordered(
      '.tiptap.ProseMirror[contenteditable=true],.flow-chat-editor [contenteditable=true],[data-slate-editor=true][contenteditable=true]',
      'textarea[data-testid="chat_input_input"],#input-engine-container textarea,textarea[data-testid="chat-input"]',
      'textarea[placeholder*="发消息"],textarea.semi-input-textarea',
    ),
    send: ordered(
      '[data-testid="chat_input_send_button"],[data-chat-action="send"],#flow-end-msg-send',
      'button[data-testid="send-button"]',
    ),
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
    question: '.agent-chat__bubble--human,.agent-chat__conv--human,' + commonUser,
    answer: ordered(
      '.agent-chat__bubble--ai,' + commonAssistant,
      '.hyc-content-md,.hyc-common-markdown-style,.hyc-common-markdown',
      generic.answer,
    ),
    content: ordered('.agent-chat__conv--ai__speech_show', '.agent-chat__bubble__content'),
    complete: ordered(
      '.agent-chat__conv--ai__toolbar :is([aria-label="重新生成"],[title="重新生成"],.agent-chat__question-toolbar__copy-wrapper)',
      '.hyc-content-md-done',
    ),
    streaming:
      '.hyc-content-loading,.hyc-content-md__waiting,.is-generating,[data-streaming=true],[aria-busy=true]',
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
    ...turnRules.grok,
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
    input: ordered(
      '#prompt-textarea[contenteditable=true]',
      'textarea#prompt-textarea',
      '.ProseMirror[contenteditable=true]:not(aside *,[role=dialog] *)',
    ),
    send: 'button#composer-submit-button,button[data-testid="send-button"],button[data-testid="fruitjuice-send-button"],button[aria-label="Send prompt" i],button[aria-label="发送提示"],button[aria-label="发送消息"],button[aria-label="发送"],button[aria-label="Send message" i],button[aria-label="Send" i]',
    ...turnRules.gpt,
  },
}

const stop =
  '[data-testid="stop-button"],[data-testid="chat_input_stop_button"],[data-chat-action="stop"],[data-testid="chat-stop"],[data-composer-action="stop"],[aria-label^="停止生成"],[aria-label="停止输出"],button[aria-label="停止"],.stop-button-container,button[aria-label^="Stop generating" i],button[aria-label="停止回答"],.stop-button:not([disabled])'
const streaming = '[aria-busy=true],[data-streaming=true],.result-streaming'
export function defaultsFor(id: string): SelectorValues {
  const site = sites[id]
  if (!site) return { stop, ...generic }
  const turn = !!site.question
  return {
    stop:
      id === 'yuanbao' ? ordered('[data-new-input-control="stop"],#yuanbao-stop-btn', stop) : stop,
    ...(turn ? { streaming } : {}),
    ...site,
    input: ['kimi', 'yuanbao', 'deepseek'].includes(id)
      ? ordered(site.input, generic.input)
      : site.input,
    send: ['gpt', 'doubao'].includes(id) ? site.send : ordered(site.send, generic.send),
    answer: turn ? site.answer : ordered(site.answer, generic.answer),
  }
}

export function keysFor(id: string) {
  return sites[id]?.question ? selectorKeys : (['input', 'send', 'answer', 'stop'] as const)
}

export function overridesFor(site: SelectorValues): SelectorValues {
  const rules: SelectorValues = {}
  for (const key of selectorKeys) {
    const value = site[key]
    if (typeof value === 'string' && value.trim()) rules[key] = value.trim()
  }
  return rules
}

export function validateSelectors(id: string, draft: SelectorValues) {
  const defaults = defaultsFor(id)
  const rules: SelectorValues = {}
  for (const key of keysFor(id)) {
    const css = draft[key]?.trim()
    if (!css || css === defaults[key]) continue
    try {
      document.querySelector(css)
    } catch {
      throw Error(selectorLabels[key] + '的 CSS 选择器无效')
    }
    rules[key] = css
  }
  return rules
}
