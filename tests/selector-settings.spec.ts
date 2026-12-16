// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import Settings from '../src/ui/Settings.vue'
import { configuredSites, preferences } from '../src/model'
import { defaultsFor } from '../src/selectors'

afterEach(() => document.body.replaceChildren())

it('从设置修改 ChatGPT，先校验和检测草稿，最后仅保存改动项', async () => {
  const prefs = preferences({ builtinRules: { gpt: { input: '#old' } } })
  const sites = configuredSites(prefs)
  const inspect = vi.fn().mockResolvedValue({ answer: 2, input: 0 })
  const save = vi.fn()
  const app = createApp(Settings, {
    prefs,
    sites,
    page: 'general',
    selectorSite: 'gpt',
    inspect,
    notice: '',
    target: sites[0],
    onSaveSelectors: save,
  })
  app.mount(document.body.appendChild(document.createElement('div')))
  try {
    const click = async (text: string) => {
      const btn = [...document.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === text,
      )
      expect(btn?.disabled).toBe(false)
      btn!.click()
      await nextTick()
      await nextTick()
    }
    await click('网站选择器')
    const input = document.querySelector<HTMLTextAreaElement>('#selector-input')!
    const answer = document.querySelector<HTMLTextAreaElement>('#selector-answer')!
    expect(input.value).toBe('#old')
    await click('恢复默认')
    expect(input.value).toBe(defaultsFor('gpt').input)
    const type = async (value: string) => {
      answer.value = value
      answer.dispatchEvent(new Event('input', { bubbles: true }))
      await nextTick()
    }
    await type('div[')
    await click('保存选择器')
    expect(document.querySelector('[role=alert]')?.textContent).toContain('AI 回答')
    expect(save).not.toHaveBeenCalled()
    await type('.new-answer')
    await click('检测匹配')
    expect(inspect).toHaveBeenCalledWith(
      'gpt',
      expect.objectContaining({ answer: '.new-answer', input: defaultsFor('gpt').input }),
    )
    expect(document.body.textContent).toContain('匹配 2 个')
    expect(document.body.textContent).toContain('匹配 0 个')
    expect(save).not.toHaveBeenCalled()
    await type('.better')
    expect(document.querySelector('.hits')).toBeNull()
    await click('保存选择器')
    expect(save).toHaveBeenCalledWith('gpt', { answer: '.better' })
  } finally {
    app.unmount()
  }
})
