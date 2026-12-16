import { pattern, type Site, type Command, type Result } from '../model'

export type TabChoice = { id: number; title: string; path: string }

// Restrict discovery to chat pages. Never pick e.g. a billing or account page.
const chats: Record<string, RegExp> = {
  zhipu: /^\/(?:chat\/general(?:\/[^/]+)?\/?)?$/,
  gemini: /^\/(?:u\/\d+\/)?app(?:\/[^/]+)?\/?$/,
  grok: /^\/(?:c\/[^/]+\/?)?$/,
  gpt: /^\/(?:c\/[^/]+\/?)?$/,
  claude: /^\/(?:new|chat\/[^/]+)\/?$/,
}

export function isGptConversation(site: Site, path?: string) {
  return site.id === 'gpt' && !!path && path !== '/' && chats.gpt.test(path)
}

export function supportsTabs(site: Site) {
  return Object.hasOwn(chats, site.id)
}

function isNewChat(site: Site, path: string) {
  return (
    path === new URL(site.url).pathname ||
    (site.id === 'gemini' && /^\/u\/\d+\/app\/?$/.test(path)) ||
    (site.id === 'zhipu' && /^\/chat\/general\/?$/.test(path))
  )
}

export function canAutoConnect(site: Site, tab: TabChoice) {
  return site.id === 'zhipu' || isNewChat(site, tab.path)
}

export function canContinue(site: Site, from: string, to: string) {
  return from === to || (isNewChat(site, from) && !!chats[site.id]?.test(to))
}

function choice(site: Site, tab: chrome.tabs.Tab, owner?: chrome.tabs.Tab): TabChoice | undefined {
  if (
    !tab.id ||
    !tab.url ||
    tab.discarded ||
    tab.incognito !== owner?.incognito ||
    (tab.pendingUrl && tab.pendingUrl !== tab.url)
  )
    return
  const url = new URL(tab.url)
  if (url.origin !== new URL(site.url).origin || !chats[site.id]?.test(url.pathname)) return
  return { id: tab.id, title: tab.title || site.name, path: url.pathname }
}

export async function findTabs(site: Site) {
  if (!supportsTabs(site)) return []
  const [owner, tabs] = await Promise.all([
    chrome.tabs.getCurrent(),
    chrome.tabs.query({ url: pattern(site), windowType: 'normal' }),
  ])
  const choices = tabs.map((tab) => choice(site, tab, owner)).filter((t) => t !== undefined)
  const helpers = await chrome.storage.session.get(choices.map((t) => 'helper-' + t.id))
  return choices.filter((t) => !helpers['helper-' + t.id])
}

// A page opened before site permission was granted has no content script yet.
// Connect to its top document in place, without reloading the conversation.
export async function connectTab(site: Site, selected: TabChoice) {
  const current = (await findTabs(site)).find(
    (t) => t.id === selected.id && t.path === selected.path,
  )
  if (!current) throw Error('标签页已变更，请重新选择')
  const cmd: Command = { kind: 'compare', site: { ...site }, action: 'location' }
  const probe = (): Promise<Result | undefined> =>
    chrome.tabs.sendMessage(current.id, cmd, { frameId: 0 }).catch(() => undefined)
  let result = await probe()
  if (!result) {
    await chrome.scripting
      .executeScript({
        target: { tabId: current.id, frameIds: [0] },
        files: ['bridge.js'],
      })
      .catch(() => {
        throw Error('无法连接，请检查官网权限')
      })
    result = await probe()
  }
  const url = result?.url && new URL(result.url)
  if (!url || url.origin !== new URL(site.url).origin || url.pathname !== current.path)
    throw Error('标签页已变更，请重新选择')
  return current
}
