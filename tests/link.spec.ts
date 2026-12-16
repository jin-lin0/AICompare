import { afterEach, expect, it, vi } from 'vitest'
import { builtin } from '../src/model'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetModules()
})

it('用扩展消息连接指定分栏，只接受同一标签页、同一网站的子文档', async () => {
  vi.useFakeTimers()
  const addListener = vi.fn()
  const sendMessage = vi.fn().mockResolvedValue(true)
  vi.stubGlobal('chrome', {
    runtime: { id: 'ext', onMessage: { addListener } },
    tabs: { getCurrent: async () => ({ id: 42 }), sendMessage },
  })
  const { pair } = await import('../src/browser/link')
  const postMessage = vi.fn()
  const frame = {
    isConnected: true,
    name: 'fusion',
    contentWindow: { postMessage },
  } as unknown as HTMLIFrameElement
  const pending = pair(builtin[0], frame)
  await vi.advanceTimersByTimeAsync(0)
  expect(sendMessage).toHaveBeenCalledWith(42, {
    kind: 'compare:probe',
    panel: 'fusion',
    key: expect.any(String),
  })
  const ack = { kind: 'compare:paired', key: sendMessage.mock.calls[0][1].key }
  const listener = addListener.mock.calls[0][0]
  const sender = {
    id: 'ext',
    tab: { id: 42 },
    origin: new URL(builtin[0].url).origin,
    frameId: 2,
    documentId: 'target',
  }
  listener(ack, { ...sender, tab: { id: 7 }, documentId: 'other-tab' })
  listener(ack, { ...sender, origin: 'https://other.example', documentId: 'other-site' })
  listener(ack, { ...sender, frameId: 0, documentId: 'top' })
  listener(ack, sender)
  await expect(pending).resolves.toEqual({ tabId: 42, documentId: 'target' })
  await vi.advanceTimersByTimeAsync(4000)
  expect(postMessage).not.toHaveBeenCalled()
  expect(sendMessage).toHaveBeenCalledTimes(1)
})
