import { shallowRef } from 'vue'
import { canContinue, connectTab, findTabs, isGptConversation, type TabChoice } from './tabs'
import type { Command, Result, Site } from '../model'
import { pattern } from '../model'

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export function access(site: Site) {
  return chrome.permissions.contains({ origins: [pattern(site)] })
}
export async function requestAccess(site: Site, ...others: Site[]) {
  const sites = [site, ...others]
  const origins = [...new Set(sites.map(pattern))]
  if (!(await chrome.permissions.request({ origins })))
    throw new Error('需要允许访问 ' + sites.map((s) => s.name).join('、'))
  await Promise.all(sites.map(register))
}
export async function revoke(site: Site) {
  if (['chat.deepseek.com', 'www.doubao.com'].includes(new URL(site.url).hostname)) return
  const id = scriptId(site)
  if ((await chrome.scripting.getRegisteredContentScripts({ ids: [id] })).length)
    await chrome.scripting.unregisterContentScripts({ ids: [id] })
  await chrome.permissions.remove({ origins: [pattern(site)] })
}
const scriptId = (site: Site) => 'web-' + new URL(site.url).hostname
const registrations = new Map<string, Promise<void>>()
export async function register(site: Site) {
  const id = scriptId(site)
  if (!registrations.has(id)) {
    registrations.set(
      id,
      (async () => {
        if (!(await access(site))) throw new Error('请授权访问 ' + site.name)
        // Built-in hosts already have a document_start bridge declared in the manifest.
        if (
          chrome.runtime
            .getManifest()
            .content_scripts?.some(
              (entry) => entry.matches?.includes(pattern(site)) && entry.js?.includes('bridge.js'),
            )
        )
          return
        if (!(await chrome.scripting.getRegisteredContentScripts({ ids: [id] })).length) {
          await chrome.scripting.registerContentScripts([
            {
              id,
              js: ['bridge.js'],
              matches: [pattern(site)],
              allFrames: true,
              runAt: 'document_start',
              persistAcrossSessions: false,
            },
          ])
        }
      })().finally(() => registrations.delete(id)),
    )
  }
  await registrations.get(id)
}

type Endpoint = { tabId: number; documentId?: string }
const pairs = new Map<string, { tabId: number; origin: string; connect: (end: Endpoint) => void }>()
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (
    msg?.kind !== 'compare:paired' ||
    sender.id !== chrome.runtime.id ||
    !sender.frameId ||
    !sender.documentId
  )
    return
  const item = pairs.get(msg.key)
  if (item && item.tabId === sender.tab?.id && item.origin === sender.origin) {
    item.connect({ tabId: item.tabId, documentId: sender.documentId })
    pairs.delete(msg.key)
  }
})
const home = chrome.tabs.getCurrent()
// Only allow the workspace itself to host these built-in sites. A compound
// site policy may contain script nonces and other restrictions. Never replace it.
const frameHosts = ['chat.deepseek.com', 'www.qianwen.com', 'metaso.cn', 'gemini.google.com']
let rulesReady: Promise<void> | undefined
export async function prepareFrame(site: Site) {
  if (!frameHosts.includes(new URL(site.url).hostname)) return
  rulesReady ??= installFrameRules().catch((e) => {
    rulesReady = undefined
    throw e
  })
  await rulesReady
}

async function installFrameRules() {
  const tabId = (await home)?.id
  if (!tabId) return
  const dnr = chrome.declarativeNetRequest
  const header = 'content-security-policy'
  const value = 'frame-ancestors ' + location.origin
  const condition = {
    tabIds: [tabId],
    initiatorDomains: [chrome.runtime.id, ...frameHosts],
    regexFilter:
      '^https://(' + frameHosts.map((host) => host.replaceAll('.', '[.]')).join('|') + ')/',
    resourceTypes: [dnr.ResourceType.SUB_FRAME],
  }
  const rules = await dnr.getSessionRules()
  const own = rules.filter((rule) => rule.condition.tabIds?.includes(tabId)).map((rule) => rule.id)
  const used = new Set(rules.map((rule) => rule.id))
  let id = 1
  while (used.has(id) || used.has(id + 1)) id += 2
  const onlyAncestors = ['frame-ancestors *']
  await dnr.updateSessionRules({
    removeRuleIds: own,
    addRules: [
      {
        id,
        condition: {
          ...condition,
          responseHeaders: [{ header, values: onlyAncestors }],
          excludedResponseHeaders: [
            { header, excludedValues: onlyAncestors },
            { header, values: ['*;?*', '*,*'] },
          ],
        },
        action: {
          type: dnr.RuleActionType.MODIFY_HEADERS,
          responseHeaders: [{ header, operation: dnr.HeaderOperation.SET, value }],
        },
      },
      {
        id: id + 1,
        condition: {
          ...condition,
          responseHeaders: [{ header: 'x-frame-options' }],
          excludedResponseHeaders: [{ header, values: ['*frame-ancestors*'] }],
        },
        // A separate enforced frame policy takes precedence over legacy XFO.
        // Appending it keeps any existing CSP directives intact.
        action: {
          type: dnr.RuleActionType.MODIFY_HEADERS,
          responseHeaders: [{ header, operation: dnr.HeaderOperation.APPEND, value }],
        },
      },
    ],
  })
}

export async function pair(site: Site, frame: HTMLIFrameElement): Promise<Endpoint | undefined> {
  const tabId = (await home)?.id
  if (!tabId) return
  const origin = new URL(site.url).origin
  const key = crypto.randomUUID()
  return new Promise((resolve) => {
    pairs.set(key, { tabId, origin, connect: resolve })
    // Chrome delivers this probe in the isolated extension world. Only the matching
    // direct child can answer it. Chat content is sent only to its verified documentId.
    const probe = (fallback = false) => {
      if (!pairs.has(key) || !frame.isConnected) return
      if (frame.name) {
        void chrome.tabs
          .sendMessage(tabId, { kind: 'compare:probe', panel: frame.name, key })
          .catch(() => {})
      }
      // Some navigations clear window.name. Keep the origin-checked handshake for those.
      if (fallback || !frame.name)
        frame.contentWindow?.postMessage({ kind: 'compare:pair', key }, origin)
    }
    probe()
    setTimeout(() => probe(true), 250)
    setTimeout(() => probe(true), 1250)
    setTimeout(() => {
      if (pairs.delete(key)) resolve(undefined)
    }, 3500)
  })
}

// A comparison and its fusion pane must never write into the same document.
const boundTabs = new Set<number>()
export class BrowserLink {
  private readonly endpoint = shallowRef<Endpoint>()
  private get end() {
    return this.endpoint.value
  }
  private set end(value: Endpoint | undefined) {
    this.endpoint.value = value
  }
  listenShortcuts(codes: string[], onKey: (code: string) => void) {
    const end = this.end
    if (!end?.documentId || this.closed) return
    const port = chrome.tabs.connect(end.tabId, {
      name: 'compare:shortcuts',
      documentId: end.documentId,
    })
    const receive = (code: string) => {
      if (this.end === end && codes.includes(code)) onKey(code)
    }
    port.onMessage.addListener(receive)
    port.onDisconnect.addListener(() => {
      void chrome.runtime.lastError
    })
    port.postMessage(codes)
    return () => {
      port.onMessage.removeListener(receive)
      port.disconnect()
    }
  }
  private closed = false
  private readonly selection = shallowRef<TabChoice>()
  private owned = false
  private lostTab = false
  get tab() {
    return this.selection.value
  }
  private get fallback() {
    return this.tab?.id
  }
  private readonly removed = (id: number) => {
    if (this.fallback !== id) return
    this.owned = false
    this.unbind()
    this.lostTab = true
  }
  private unbind() {
    const tabId = this.fallback
    if (!tabId) return
    chrome.tabs.onRemoved.removeListener(this.removed)
    boundTabs.delete(tabId)
    if (this.owned) void chrome.runtime.sendMessage({ kind: 'compare:release', tabId })
    if (this.end?.tabId === tabId) this.end = undefined
    this.selection.value = undefined
    this.owned = false
  }
  private bind(tab: TabChoice, owned: boolean) {
    this.unbind()
    boundTabs.add(tab.id)
    this.owned = owned
    this.lostTab = false
    this.selection.value = tab
    this.end = { tabId: tab.id }
    chrome.tabs.onRemoved.addListener(this.removed)
  }
  async availableTabs() {
    return (await findTabs(this.site)).filter((t) => !boundTabs.has(t.id) || t.id === this.fallback)
  }
  async useExisting(tab: TabChoice) {
    const current = await connectTab(this.site, tab)
    if (this.closed) return
    if (current.id !== this.fallback && boundTabs.has(current.id)) throw Error('标签页已在使用中')
    this.bind(current, false)
  }
  async reconnect() {
    const tab = this.tab
    if (tab?.path) await this.useExisting(tab)
    else {
      await this.openTab()
      await this.request('refresh')
    }
  }
  constructor(readonly site: Site) {}
  attach(endpoint: Endpoint) {
    this.end = endpoint
  }
  detachFrame() {
    this.end = this.fallback ? { tabId: this.fallback } : undefined
  }
  async frameAlive() {
    if (!this.end?.documentId) return false
    return this.request('location').then(
      () => true,
      () => false,
    )
  }
  get hasTab() {
    return !!this.fallback
  }
  get frameDocumentId() {
    return this.end?.documentId
  }
  get connected() {
    return !!this.end
  }

  async openTab(active = false) {
    if (this.closed) throw Error('对话已关闭')
    if (this.lostTab && !active) throw Error('标签页已关闭，请重新连接')
    const selected = this.tab
    if (selected) {
      const existing = await chrome.tabs.get(selected.id).catch(() => undefined)
      if (this.closed || this.tab !== selected) throw Error('标签页已关闭，请重新连接')
      const url = existing?.pendingUrl || existing?.url
      if (!existing || !url || new URL(url).origin !== new URL(this.site.url).origin) {
        this.removed(selected.id)
        throw Error('标签页已变更，请重新连接')
      }
      if (active) {
        // Hand the tab over to the user. Resetting this pane must not close a manual draft.
        if (this.owned) {
          await chrome.runtime.sendMessage({ kind: 'compare:keep', tabId: selected.id })
          this.owned = false
        }
        await chrome.windows.update(existing.windowId, { focused: true })
        await chrome.tabs.update(selected.id, { active: true })
      }
      return
    }
    const owner = await chrome.tabs.getCurrent()
    const tab = await chrome.tabs.create({
      url: this.site.url,
      active,
      windowId: owner?.windowId,
      openerTabId: owner?.id,
    })
    if (!tab.id) throw Error('无法打开标签页')
    if (this.closed) {
      await chrome.tabs.remove(tab.id)
      return
    }
    this.bind({ id: tab.id, title: this.site.name, path: '' }, !active)
    if (active) return
    await chrome.runtime.sendMessage({
      kind: 'compare:owned',
      tabId: tab.id,
      origin: new URL(this.site.url).origin,
    })
  }
  async currentUrl() {
    const result = await this.request('location').catch(() => null)
    return result?.url && new URL(result.url).origin === new URL(this.site.url).origin
      ? result.url
      : this.site.url
  }
  async inspect(selectors: NonNullable<Command['selectors']>) {
    const { counts } = await this.dispatch({
      kind: 'compare',
      site: { ...this.site },
      action: 'inspect',
      selectors,
    })
    if (!counts) throw Error('未收到检测结果，请刷新官网')
    return counts
  }
  async request(
    action: Exclude<Command['action'], 'inspect'>,
    id?: string,
    text?: string,
  ): Promise<Result> {
    return this.dispatch({ kind: 'compare', site: { ...this.site }, action, id, text })
  }
  private async dispatch(cmd: Command): Promise<Result> {
    if (!this.end || this.closed) throw new Error('网页未连接')
    const { tabId, documentId } = this.end
    const { action } = cmd
    if (
      action === 'latest' &&
      (documentId || this.tab?.id !== tabId || !isGptConversation(this.site, this.tab.path))
    )
      throw Error('请先选择 ChatGPT 对话标签页')
    if (
      !documentId &&
      (action === 'send' || action === 'latest' || action === 'inspect') &&
      this.tab?.path
    )
      cmd.path = this.tab.path
    const result: Result | undefined = await chrome.tabs
      .sendMessage(tabId, cmd, documentId ? { documentId } : { frameId: 0 })
      .catch(() => {
        throw Error('网页连接中断，请刷新或打开官网')
      })
    if (!result || result.error) throw new Error(result?.error || '网站未响应')
    // New chats can acquire a conversation path on the first reply.
    if (
      (action === 'read' || action === 'latest') &&
      result.url &&
      this.tab?.path &&
      this.tab.id === tabId
    ) {
      const url = new URL(result.url)
      if (
        url.origin !== new URL(this.site.url).origin ||
        !canContinue(this.site, this.tab.path, url.pathname)
      )
        throw Error('会话已切换，请重新选择标签页')
      if (url.pathname !== this.tab.path) this.selection.value = { ...this.tab, path: url.pathname }
    }
    return result
  }
  // Gemini can redirect /app back to its landing page. Leave user tabs,
  // login pages, account selection and active editors untouched.
  private async enterGemini(url: URL, cancelled: () => boolean) {
    const id = this.fallback
    if (!id || !this.owned || this.end?.documentId) return false
    const tab = await chrome.tabs.get(id).catch(() => undefined)
    if (
      this.closed ||
      cancelled() ||
      !this.owned ||
      this.fallback !== id ||
      !tab ||
      tab.active ||
      tab.pendingUrl ||
      tab.url !== url.href ||
      tab.status !== 'complete'
    )
      return false
    const account = url.pathname.match(/^\/u\/\d+\//)?.[0] || '/'
    const dest = new URL(account + 'app', this.site.url)
    dest.searchParams.set('hl', chrome.i18n.getUILanguage())
    await chrome.tabs.update(id, { url: dest.href })
    return true
  }
  async waitReady(cancelled = () => false): Promise<'use-tab' | void> {
    const gemini = this.site.id === 'gemini'
    const embedded = gemini && !!this.end?.documentId
    const timeout = embedded
      ? 22000
      : gemini || this.site.id === 'grok'
        ? 45000
        : this.site.id === 'gpt'
          ? 20000
          : 10000
    const started = Date.now()
    let connected = false
    let redirected = false
    let landingSince: number | undefined
    while (Date.now() - started < timeout && !this.closed && !cancelled()) {
      if (this.lostTab && !this.end) throw Error('标签页已关闭，请重新连接')
      const ping = await this.request('ping').catch(() => undefined)
      if (this.closed || cancelled()) return
      if (embedded && ping?.blocked?.includes('开小差')) return 'use-tab'
      if (ping?.blocked) throw Error(ping.blocked)
      if (ping?.ready) return
      connected ||= !!ping
      const url = ping?.url ? new URL(ping.url) : undefined
      if (url && /\/(login|sign_in|sign-in|signin)(\/|$)/i.test(url.pathname))
        throw Error('请先登录' + this.site.name)
      if (
        gemini &&
        url &&
        url.origin === new URL(this.site.url).origin &&
        /^\/(?:u\/\d+\/)?(?:(?:about|overview)\/?)?$/.test(url.pathname)
      ) {
        landingSince ??= Date.now()
        if (Date.now() - landingSince >= 6000) {
          if (embedded) return 'use-tab'
          if (!redirected && !ping?.busy && (await this.enterGemini(url, cancelled))) {
            redirected = true
            landingSince = undefined
          }
        }
      } else if (url) landingSince = undefined
      await sleep(Date.now() - started < 5000 ? 250 : 500)
    }
    if (this.closed || cancelled()) return
    if (embedded) return 'use-tab'
    if (landingSince !== undefined) throw Error('Gemini 停在首页，请进入对话页')
    throw Error(connected ? '未找到官网输入框' : '网页未连接，请打开官网检查')
  }
  dispose() {
    this.closed = true
    this.unbind()
    this.end = undefined
  }
}
