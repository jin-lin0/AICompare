import { markRaw, reactive, type Raw } from 'vue'
import { BrowserLink, register, pair, requestAccess, prepareFrame } from './browser/link'
import { canAutoConnect, supportsTabs, isGptConversation, type TabChoice } from './browser/tabs'
import { replyTimeout, type Site, type Exchange } from './model'

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
export function createPane(site: Site, native = true, fusion = false) {
  const pane = reactive(new Pane(site, native, fusion))
  void pane.init()
  return pane
}
let sequence = 0
export class Pane {
  readonly mountOrder = ++sequence
  key = crypto.randomUUID()
  link: Raw<BrowserLink>
  messages: Exchange[] = []
  mode: 'preparing' | 'blocked' | 'framed' | 'reader' = 'preparing'
  session = 0
  revision = 0
  pairing = 0
  lastPrompt = ''
  replyTimeoutMinutes: number = replyTimeout.default
  sourceTab?: number
  sourceDocument?: string
  sourceUrl?: string
  get readsTurns() {
    return this.site.id === 'grok' || this.site.id === 'gpt'
  }
  get canReadLatest() {
    return (
      this.tabMode &&
      !this.fusion &&
      !this.messages.length &&
      isGptConversation(this.site, this.link.tab?.path)
    )
  }
  get canReread() {
    if (this.inProgress || !this.reply?.sent) return false
    if (this.sourceDocument) return this.link.frameDocumentId === this.sourceDocument
    return !!this.sourceTab && this.link.tab?.id === this.sourceTab && !this.link.frameDocumentId
  }
  status = ''
  frameUrl = ''
  frameError = ''
  frameSetupFailed = false
  tabMode = false
  tabs: TabChoice[] = []
  needsChoice = false
  connecting = false
  get tabOnly() {
    return supportsTabs(this.site) && this.site.id !== 'gemini'
  }
  get tabControls() {
    return this.tabOnly || (this.site.id === 'gemini' && this.tabMode)
  }
  inProgress = false
  deadline?: number
  constructor(
    public site: Site,
    public native: boolean,
    public fusion: boolean,
  ) {
    this.link = markRaw(new BrowserLink(site))
  }
  get reply() {
    return this.messages.at(-1)
  }
  get name() {
    return this.site.name + (this.fusion ? ' · 总结' : '')
  }
  async init(embed = this.native): Promise<void> {
    const session = this.session
    this.mode = 'preparing'
    this.status = ''
    try {
      await register(this.site)
      if (this.session !== session) return
      if (this.tabOnly || (!embed && this.site.id === 'gemini')) {
        if (!this.fusion && session === 0 && !this.link.hasTab) {
          try {
            await this.listTabs()
            if (session !== this.session) return
            if (this.tabs.length === 1 && canAutoConnect(this.site, this.tabs[0]))
              await this.link.useExisting(this.tabs[0])
            else this.needsChoice = this.tabs.length > 1
          } catch {
            if (session !== this.session) return
            this.needsChoice = true
          }
        }
        if (session === this.session) this.useTab()
      } else if (embed) await this.embed()
      else this.reader()
    } catch (error) {
      if (session !== this.session) return
      this.mode = 'blocked'
      this.status = message(error)
    }
  }
  async listTabs() {
    const link = this.link
    const tabs = await link.availableTabs()
    if (this.link === link) this.tabs = tabs
  }
  async chooseTab(tab: TabChoice) {
    if (this.inProgress || this.connecting) throw Error('请稍后再试')
    const link = this.link
    this.connecting = true
    try {
      await link.useExisting(tab)
      if (this.link !== link) return
      this.needsChoice = false
      this.useTab()
    } finally {
      if (this.link === link) this.connecting = false
    }
  }
  async authorize(embed = this.native) {
    await requestAccess(this.site)
    await this.init(embed)
  }
  async embed(): Promise<void> {
    if (this.mode === 'framed') return
    if (this.mode === 'blocked') return this.authorize(true)
    if (this.tabOnly) return this.useTab()
    if (this.mode === 'reader' && this.inProgress) throw Error('请先停止等待')
    const link = this.link
    this.mode = 'preparing'
    this.frameError = ''
    const rev = this.revision
    // If the rule is unavailable, try a regular iframe and keep the reader as fallback.
    const [url, setupFailed] = await Promise.all([
      link.currentUrl(),
      prepareFrame(this.site).then(
        () => false,
        () => true,
      ),
    ])
    if (this.link !== link || rev !== this.revision) return
    this.frameSetupFailed = setupFailed
    this.loadFrame(url)
  }
  useTab() {
    this.reader()
    this.tabMode = true
  }
  async login() {
    if (this.inProgress) throw Error('请先停止等待')
    await this.link.openTab(true)
    this.needsChoice = false
    this.useTab()
  }
  fallback(reason: string) {
    if (supportsTabs(this.site) || ['qwen', 'metaso', 'wenxin'].includes(this.site.id)) {
      this.useTab()
    } else this.reader(reason)
  }
  reader(error = '') {
    clearTimeout(this.deadline)
    this.link.detachFrame()
    this.frameError = error
    this.mode = 'reader'
    // Keep a loaded site available for manual use even if automation cannot connect.
    if (!error) this.frameUrl = ''
    this.status = ''
  }
  loadFrame(url: string) {
    clearTimeout(this.deadline)
    this.frameError = ''
    // 千问首页的复合 CSP 限制了嵌入，聊天页使用独立的响应策略。
    if (this.site.id === 'qwen') {
      const entry = new URL(url)
      if (entry.origin === new URL(this.site.url).origin && entry.pathname === '/') {
        entry.pathname = '/chat/'
        url = entry.href
      }
    }
    this.frameUrl = url
    this.needsChoice = false
    this.tabMode = false
    this.mode = 'framed'
    this.revision++
    this.status = '连接中'
    this.deadline = window.setTimeout(() => this.fallback('官网加载超时'), 20000)
  }
  async onLoad(el: HTMLIFrameElement, early = false) {
    // A late document_start handshake can recover a timed-out frame, unless
    // the pane has already started a different conversation in a helper tab.
    const recovering =
      this.mode === 'reader' && !!this.frameUrl && !this.inProgress && !this.link.hasTab
    if (!el.contentWindow || (this.mode !== 'framed' && !recovering)) return
    const rev = this.revision
    const attempt = ++this.pairing
    const link = this.link
    const endpoint = await pair(this.site, el)
    // The document can connect before load. A second missing acknowledgement
    // must not invalidate the working endpoint established at document_start.
    if (!endpoint && (early || (await link.frameAlive()))) return
    if (
      this.revision !== rev ||
      this.pairing !== attempt ||
      (this.mode !== 'framed' && !(recovering && !this.inProgress && !link.hasTab)) ||
      !el.isConnected
    )
      return
    clearTimeout(this.deadline)
    if (!endpoint) {
      this.fallback(this.frameSetupFailed ? '内嵌规则未生效，请重新加载扩展' : '自动填写未连接')
      return
    }
    this.mode = 'framed'
    this.frameError = ''
    this.link.attach(endpoint)
    this.status = ''
    const ping = await this.link.request('ping').catch(() => null)
    if (rev !== this.revision || this.pairing !== attempt) return
    if (this.site.id === 'gemini' && ping?.blocked?.includes('开小差') && !this.inProgress) {
      this.useTab()
    } else if (ping?.blocked?.includes('验证') && !this.inProgress) {
      this.useTab()
      this.status = '需验证'
    } else if (ping?.url && /\/(sign_in|login|signin)\b/.test(ping.url)) this.status = '需登录'
  }
  async open() {
    await this.link.openTab(true)
    this.needsChoice = false
  }
  async refresh() {
    if (this.inProgress) throw Error('请等待当前回答完成')
    if (this.mode === 'blocked') return this.authorize()
    if (this.mode === 'framed') {
      this.loadFrame(await this.link.currentUrl())
    } else if (this.frameUrl && !this.link.hasTab) {
      await this.embed()
    } else if (this.link.hasTab) {
      await this.link.reconnect()
    } else if (this.needsChoice) {
      await this.listTabs()
    } else {
      await this.link.openTab(false)
    }
  }
  reset(native = this.native) {
    this.dispose()
    this.native = native
    this.messages = []
    this.tabMode = false
    this.tabs = []
    this.needsChoice = false
    this.connecting = false
    this.frameUrl = ''
    this.frameError = ''
    this.lastPrompt = ''
    this.sourceTab = undefined
    this.sourceDocument = undefined
    this.sourceUrl = undefined
    this.status = ''
    this.link = markRaw(new BrowserLink(this.site))
    this.mode = 'preparing'
    void this.init()
  }
  stopWaiting() {
    if (!this.inProgress) return
    this.session++
    this.inProgress = false
    if (!this.reply) return
    this.reply.stage = 'failed'
    this.reply.error = '已停止等待'
  }
  dispose() {
    clearTimeout(this.deadline)
    this.session++
    this.revision++
    this.inProgress = false
    this.link.dispose()
  }
  async send(id: string, question: string, label = question) {
    if (this.inProgress) return
    this.lastPrompt = question
    this.inProgress = true
    const session = this.session
    const item = reactive<Exchange>({ id, question: label, text: '', stage: 'waiting' })
    if (this.reply?.id === id) this.messages.pop()
    this.messages.push(item)
    try {
      const started = Date.now()
      while (
        this.mode === 'preparing' ||
        this.connecting ||
        (this.mode === 'framed' && (!this.link.connected || this.status === '连接中'))
      ) {
        if (Date.now() - started > 22000) throw Error('网站加载超时')
        if (this.session !== session) return
        await wait(200)
      }
      if (this.session !== session) return
      if (this.mode === 'blocked') throw Error('请先授权')
      if (this.needsChoice) throw Error('请先选择官网标签页')
      if (this.mode === 'reader') await this.link.openTab()
      if (this.session !== session) return
      const cancelled = () => this.session !== session
      const next = await this.link.waitReady(cancelled)
      if (cancelled()) return
      // Only change contexts before a submission. A slow reply must never cause a second send.
      if (next === 'use-tab') {
        this.useTab()
        await this.link.openTab()
        if (cancelled()) return
        await this.link.waitReady(cancelled)
        if (cancelled()) return
      }
      this.status = ''
      const source = this.link.tab?.id
      const sourceDocument = this.link.frameDocumentId
      await this.link.request('send', id, question)
      if (cancelled()) return
      item.sent = true
      this.sourceTab = source
      this.sourceDocument = sourceDocument
      this.sourceUrl = undefined
      await this.receive(item, session)
    } catch (error) {
      if (session !== this.session) return
      item.error = message(error)
      item.stage = 'failed'
    } finally {
      if (this.session === session) this.inProgress = false
    }
  }
  async readLatest() {
    if (!this.canReadLatest || this.inProgress || this.connecting) return
    const session = this.session
    const tab = this.link.tab
    this.inProgress = true
    try {
      const { question, text } = await this.link.request('latest')
      if (this.session !== session || this.link.tab !== tab) return
      if (!question || !text) throw Error('未读到官网问答')
      // Keep manual imports separate from active comparisons and automatic summaries.
      this.messages.push({ id: crypto.randomUUID(), question, text, stage: 'done' })
      this.lastPrompt = question
    } finally {
      if (this.session === session) this.inProgress = false
    }
  }
  async syncReader() {
    const item = this.reply
    if (
      this.site.id !== 'yuanbao' ||
      !this.canReread ||
      !this.sourceUrl ||
      item?.stage !== 'done' ||
      item.edited
    )
      return
    const session = this.session
    const result = await this.link.request('read', item.id).catch(() => undefined)
    if (
      session !== this.session ||
      this.reply !== item ||
      !this.canReread ||
      item.edited ||
      !result?.complete ||
      result.busy ||
      result.url !== this.sourceUrl
    )
      return
    if (result.text && result.text.length > item.text.length && result.text.startsWith(item.text))
      item.text = result.text
  }
  async reread(forSummary = false) {
    const item = this.reply
    if (!this.canReread || !item) return
    const session = this.session
    this.inProgress = true
    item.stage = 'waiting'
    item.error = undefined
    try {
      await this.receive(item, session, forSummary)
      if (this.session === session) item.edited = false
    } catch (error) {
      if (session !== this.session) return
      item.error = message(error)
      item.stage = 'failed'
    } finally {
      if (this.session === session) this.inProgress = false
    }
  }
  async receive(item: Exchange, session: number, forSummary = false) {
    const expectedUrl = this.sourceUrl
    let changed = Date.now()
    let lastBusy: number | undefined
    let reconnecting = 0
    let needPrompt = false
    while (this.session === session) {
      await wait(item.text ? 400 : 250)
      if (session !== this.session) return
      let result
      try {
        // Never create a tab, refresh the page or submit a prompt on the read path.
        result = needPrompt
          ? await this.link.request('read', item.id, this.lastPrompt)
          : await this.link.request('read', item.id)
        reconnecting = 0
      } catch (error) {
        if (!this.readsTurns || !this.link.hasTab || !message(error).includes('网页连接中断'))
          throw error
        reconnecting ||= Date.now()
        if (Date.now() - reconnecting >= 8000) throw error
        continue
      }
      if (session !== this.session) return
      if (!this.readsTurns && result.url) {
        if (expectedUrl && expectedUrl !== result.url) throw Error('官网会话已切换，请核对后补录')
        this.sourceUrl = result.url
      }
      needPrompt = !!result.needPrompt
      const text = result.text || ''
      if (text && text !== item.text) {
        changed = Date.now()
        item.text = text
        item.stage = 'generating'
      }
      const idle = Date.now() - changed
      const timedOut = idle >= this.replyTimeoutMinutes * 60_000
      if (!text && (timedOut || (forSummary && !result.busy && !needPrompt)))
        throw Error(
          result.readIssue || (this.readsTurns ? '未读到本轮回答' : '未读到回答，请查看官网或补录'),
        )
      if (result.busy) {
        lastBusy = Date.now()
        if (timedOut) throw Error('生成状态未更新，请查看官网')
        continue
      }
      // 元宝的分块之间可能停顿数秒，缺少完成标记时多等一次更新。
      const yuanbao = this.site.id === 'yuanbao'
      const settleMs =
        yuanbao && result.complete === false ? 8000 : lastBusy !== undefined ? 1200 : 3000
      const stable =
        yuanbao && lastBusy !== undefined ? Math.min(idle, Date.now() - lastBusy) : idle
      if (text && stable >= settleMs) {
        item.stage = 'done'
        return
      }
    }
  }
}
export function message(e: unknown) {
  return e instanceof Error ? e.message : '操作失败'
}
