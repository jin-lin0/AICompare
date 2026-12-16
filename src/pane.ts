import { markRaw, reactive, type Raw } from 'vue'
import { BrowserLink, register, pair, requestAccess } from './browser/link'
import type { Site, Exchange } from './model'

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
export function createPane(site: Site, native: boolean, fusion = false) {
  const pane = reactive(new Pane(site, native, fusion))
  void pane.init()
  return pane
}
export class Pane {
  key = crypto.randomUUID()
  link: Raw<BrowserLink>
  messages: Exchange[] = []
  mode: 'preparing' | 'blocked' | 'framed' | 'reader' = 'preparing'
  selected = true
  session = 0
  revision = 0
  lastPrompt = ''
  status = ''
  frameUrl = ''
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
    return this.site.name + (this.fusion ? ' · 融合' : '')
  }
  async init() {
    const session = this.session
    try {
      await register(this.site)
      if (this.session !== session) return
      if (this.native) this.loadFrame(this.site.url)
      else this.reader()
    } catch (error) {
      if (session !== this.session) return
      this.mode = 'blocked'
      this.status = message(error)
    }
  }
  async authorize() {
    await requestAccess(this.site)
    await this.init()
  }
  reader() {
    clearTimeout(this.deadline)
    this.mode = 'reader'
    this.frameUrl = ''
    this.status = ''
  }
  loadFrame(url: string) {
    clearTimeout(this.deadline)
    this.frameUrl = url
    this.mode = 'framed'
    this.revision++
    this.status = '连接中'
    this.deadline = window.setTimeout(() => this.reader(), 20000)
  }
  async onLoad(el: HTMLIFrameElement) {
    if (!el.contentWindow || this.mode !== 'framed') return
    const rev = this.revision
    const endpoint = await pair(this.site, el.contentWindow)
    if (this.revision !== rev || this.mode !== 'framed' || !el.isConnected) return
    clearTimeout(this.deadline)
    if (!endpoint) {
      this.reader()
      return
    }
    this.link.attach(endpoint)
    this.status = ''
    const ping = await this.link.request('ping').catch(() => null)
    if (ping?.url && /\/(sign_in|login|signin)\b/.test(ping.url)) this.status = '需登录'
  }
  async open() {
    if (this.mode === 'reader') await this.link.openTab(true)
    else await this.link.focus()
  }
  async refresh() {
    if (this.inProgress) throw Error('请等待当前回答完成')
    if (this.mode === 'blocked') return this.authorize()
    if (this.mode === 'framed') {
      const { url } = await this.link.request('ping').catch(() => ({ url: this.site.url }))
      this.loadFrame(url || this.site.url)
    } else if (this.link.hasTab) {
      await this.link.openTab()
      await this.link.request('refresh')
    } else {
      await this.link.openTab(false)
    }
  }
  reset(native = this.native) {
    this.dispose()
    this.native = native
    this.messages = []
    this.lastPrompt = ''
    this.status = ''
    this.link = markRaw(new BrowserLink(this.site))
    this.mode = 'preparing'
    void this.init()
  }
  stopWaiting() {
    if (!this.reply || !this.inProgress) return
    this.session++
    this.inProgress = false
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
        (this.mode === 'framed' && (!this.link.connected || this.status === '连接中'))
      ) {
        if (Date.now() - started > 22000) throw Error('网站加载超时')
        if (this.session !== session) return
        await wait(200)
      }
      if (this.session !== session) return
      if (this.mode === 'blocked') throw Error('请先授权')
      if (this.mode === 'reader') await this.link.openTab()
      if (this.session !== session) return
      await this.link.waitReady()
      if (this.session !== session) return
      this.status = ''
      await this.link.request('send', id, question)
      item.sent = true
      let changed = Date.now()
      // The per-round id and document endpoint prevent an older reply from being
      // reused if a tab is reloaded, switched or a new round starts.
      while (Date.now() - started < 360000) {
        await wait(650)
        if (session !== this.session) return
        const result = await this.link.request('read', id)
        if (session !== this.session) return
        if (result.text !== item.text) {
          changed = Date.now()
          item.text = result.text || ''
          item.stage = item.text ? 'generating' : 'waiting'
        }
        if (result.busy) changed = Date.now()
        if (item.text && Date.now() - changed >= 3000) {
          item.stage = 'done'
          return
        }
      }
      throw Error('未等到完整回答，请检查官网')
    } catch (error) {
      if (session !== this.session) return
      item.error = message(error)
      item.stage = 'failed'
    } finally {
      if (this.session === session) this.inProgress = false
    }
  }
}
export function message(e: unknown) {
  return e instanceof Error ? e.message : '操作失败'
}
