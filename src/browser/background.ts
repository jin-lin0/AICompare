// Clicking the toolbar button reuses a live workspace, preserving in-memory conversations.
chrome.action.onClicked.addListener(async () => {
  const url = chrome.runtime.getURL('index.html')
  const [found] = await chrome.runtime.getContexts({ documentUrls: [url] })
  if (found?.tabId) {
    await chrome.windows.update(found.windowId, { focused: true })
    await chrome.tabs.update(found.tabId, { active: true })
  } else {
    await chrome.tabs.create({ url })
  }
})

// Track only tabs created by this workspace. Never close the user's own tabs
// or a helper tab subsequently used to navigate to another origin.
const key = (tabId: number) => 'helper-' + tabId
type Owned = { owner: number; origin: string }
async function release(tabId: number, owner: number, keep = false) {
  const name = key(tabId)
  const info = (await chrome.storage.session.get(name))[name] as Owned | undefined
  if (info?.owner !== owner) return
  await chrome.storage.session.remove(name)
  if (keep) return
  const tab = await chrome.tabs.get(tabId).catch(() => undefined)
  const url = tab?.pendingUrl || tab?.url
  if (url && new URL(url).origin === info.origin) await chrome.tabs.remove(tabId).catch(() => {})
}
chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (
    !sender.tab?.id ||
    sender.url !== chrome.runtime.getURL('index.html') ||
    !Number.isInteger(msg.tabId)
  )
    return
  const owner = sender.tab.id
  if (msg.kind === 'compare:owned') {
    chrome.storage.session
      .set({ [key(msg.tabId)]: { owner, origin: msg.origin } })
      .then(() => respond(true))
    return true
  }
  if (msg.kind === 'compare:release' || msg.kind === 'compare:keep') {
    release(msg.tabId, owner, msg.kind === 'compare:keep').then(() => respond(true))
    return true
  }
})
chrome.tabs.onRemoved.addListener(async (id) => {
  const dnr = chrome.declarativeNetRequest
  const items = await chrome.storage.session.get(null)
  const removeRuleIds = (await dnr.getSessionRules())
    .filter((rule) => rule.condition.tabIds?.includes(id))
    .map((rule) => rule.id)
  if (removeRuleIds.length) await dnr.updateSessionRules({ removeRuleIds })
  await chrome.storage.session.remove(key(id))
  for (const [name, record] of Object.entries(items)) {
    if (name.startsWith('helper-') && (record as Owned).owner === id)
      await release(Number(name.slice(7)), id)
  }
})
