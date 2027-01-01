import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import AiModelConfigCard from '@/components/ai/AiModelConfigCard.vue'
import {
  fetchLocalAiModels,
  getLocalAiConfig,
  resetLocalAiGatewayForTests,
  saveLocalAiConfig,
  testLocalAiConnection
} from '@/utils/mobileAiGateway'
import { platformBridge } from '@/utils/platformBridge'

describe('Multi-channel & multi-key AI gateway (Android/Web + UI)', () => {
  beforeEach(() => {
    delete window.cubebaseAPI
    resetLocalAiGatewayForTests()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    resetLocalAiGatewayForTests()
  })

  it('persists multiple channels and multiple remarked API keys on the same endpoint without losing saved secrets', () => {
    const saved = saveLocalAiConfig({
      enabled: true,
      presetId: 'deepseek',
      protocol: 'openai-compat',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
      thinkingDepth: 'medium',
      pauseThresholdMode: 'auto',
      customPauseThresholdMs: 400,
      activeChannelId: 'ch-ds',
      channels: [
        {
          id: 'ch-ds',
          name: 'DeepSeek',
          presetId: 'deepseek',
          protocol: 'openai-compat',
          baseUrl: 'https://api.deepseek.com/v1',
          model: 'deepseek-chat',
          thinkingDepth: 'medium',
          activeKeyId: 'k-backup',
          keys: [
            { id: 'k-main', label: '主用 Key', apiKey: 'sk-main-111122223333' },
            { id: 'k-backup', label: '备用额度', apiKey: 'sk-back-444455556666' }
          ]
        },
        {
          id: 'ch-sf',
          name: 'SiliconFlow',
          presetId: 'custom',
          protocol: 'openai-compat',
          baseUrl: 'https://api.siliconflow.cn/v1',
          model: 'Qwen/Qwen3-32B',
          thinkingDepth: 'high',
          activeKeyId: 'k-sf-1',
          keys: [{ id: 'k-sf-1', label: '硅基个人', apiKey: 'sk-sf-777788889999' }]
        }
      ]
    })

    expect(saved.channels?.length).toBe(2)
    expect(saved.activeChannelId).toBe('ch-ds')
    expect(saved.hasApiKey).toBe(true)
    expect(saved.maskedApiKey).toBe('sk-b••••6666')
    expect(saved.channels?.[0].keys.map((k) => k.label)).toEqual(['主用 Key', '备用额度'])

    // Updating remark without re-sending plain apiKey keeps secret intact, and switching activeChannel updates top-level config
    const switched = saveLocalAiConfig({
      enabled: true,
      presetId: 'custom',
      protocol: 'openai-compat',
      baseUrl: 'https://api.siliconflow.cn/v1',
      model: 'Qwen/Qwen3-32B',
      thinkingDepth: 'high',
      pauseThresholdMode: 'auto',
      customPauseThresholdMs: 400,
      activeChannelId: 'ch-sf',
      channels: [
        {
          id: 'ch-ds',
          name: 'DeepSeek',
          presetId: 'deepseek',
          protocol: 'openai-compat',
          baseUrl: 'https://api.deepseek.com/v1',
          model: 'deepseek-chat',
          thinkingDepth: 'medium',
          activeKeyId: 'k-main',
          keys: [
            { id: 'k-main', label: '主用 Key (已重命名)' },
            { id: 'k-backup', label: '备用额度' }
          ]
        },
        {
          id: 'ch-sf',
          name: 'SiliconFlow',
          presetId: 'custom',
          protocol: 'openai-compat',
          baseUrl: 'https://api.siliconflow.cn/v1',
          model: 'Qwen/Qwen3-32B',
          thinkingDepth: 'high',
          activeKeyId: 'k-sf-1',
          keys: [{ id: 'k-sf-1', label: '硅基个人' }]
        }
      ]
    })

    expect(switched.activeChannelId).toBe('ch-sf')
    expect(switched.model).toBe('Qwen/Qwen3-32B')
    expect(switched.maskedApiKey).toBe('sk-s••••9999')
    expect(switched.channels?.[0].keys[0].label).toBe('主用 Key (已重命名)')
    expect(switched.channels?.[0].keys[0].maskedKey).toBe('sk-m••••3333')
    expect(getLocalAiConfig().channels?.length).toBe(2)
  })

  it('fetches gateway models directly outside Electron without desktop-only error', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [{ id: 'deepseek-reasoner' }, { id: 'deepseek-chat' }]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    )

    const res = await platformBridge.fetchAiModels?.({
      protocol: 'openai-compat',
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: 'sk-test-mobile-123456'
    })

    expect(res?.ok).toBe(true)
    expect(res?.models.map((m) => m.id)).toEqual(['deepseek-chat', 'deepseek-reasoner'])
    expect(res?.error).toBeUndefined()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // Ensure missing key returns clear auth hint (not desktop-only message)
    const missingKeyRes = await fetchLocalAiModels({
      protocol: 'openai-compat',
      baseUrl: 'https://api.deepseek.com/v1'
    })
    expect(missingKeyRes.ok).toBe(false)
    expect(missingKeyRes.error).not.toContain('仅支持在桌面客户端中运行')
  })

  it('testLocalAiConnection succeeds when reasoning models return reasoning_content or hidden reasoning tokens with empty content', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'chatcmpl-r1',
            choices: [
              {
                message: { role: 'assistant', content: '', reasoning_content: '用户让我回复 OK' },
                finish_reason: 'length'
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'chatcmpl-o3',
            choices: [{ message: { role: 'assistant', content: '' }, finish_reason: 'length' }],
            usage: { completion_tokens: 96, completion_tokens_details: { reasoning_tokens: 96 } }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )

    const r1Res = await testLocalAiConnection({
      protocol: 'openai-compat',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-reasoner',
      apiKey: 'sk-test-reasoner-1234'
    })
    expect(r1Res.ok).toBe(true)
    expect(r1Res.replyPreview).toContain('OK')

    const o3Res = await testLocalAiConnection({
      protocol: 'openai-compat',
      baseUrl: 'https://api.openai.com/v1',
      model: 'o3-mini',
      apiKey: 'sk-test-o3-1234'
    })
    expect(o3Res.ok).toBe(true)
    expect(o3Res.replyPreview).toContain('OK')
  })

  it('AiModelConfigCard supports secondary modals for protocol, adding multiple remarked keys, and multiple provider channels', async () => {
    setActivePinia(createPinia())
    const wrapper = mount(AiModelConfigCard, { attachTo: document.body })
    await flushPromises()

    async function addKeyViaModal(remark: string, secret: string) {
      await wrapper.find('[data-testid="ai-open-add-key-btn"]').trigger('click')
      await flushPromises()
      const labelEl = document.body.querySelector<HTMLInputElement>('[data-testid="ai-apikey-label-input"]')
      const keyEl = document.body.querySelector<HTMLInputElement>('[data-testid="ai-apikey-input"]')
      const confirmBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="ai-add-key-btn"]')
      expect(labelEl).not.toBeNull()
      expect(keyEl).not.toBeNull()
      labelEl!.value = remark
      labelEl!.dispatchEvent(new Event('input'))
      keyEl!.value = secret
      keyEl!.dispatchEvent(new Event('input'))
      await flushPromises()
      confirmBtn!.click()
      await flushPromises()
    }

    // Add 2 keys with remarks to DeepSeek channel via secondary modal
    await addKeyViaModal('主用 Key', 'sk-ds-first-12345678')
    await addKeyViaModal('备用 Key', 'sk-ds-second-87654321')
    expect(wrapper.findAll('[data-testid^="ai-key-item-"]').length).toBe(2)

    // Add a second channel without losing DeepSeek channel
    await wrapper.find('[data-testid="ai-add-channel-btn"]').trigger('click')
    expect(wrapper.findAll('[data-testid^="ai-channel-tab-"]').length).toBe(2)

    await wrapper.find('[data-testid="ai-channel-name-input"]').setValue('OpenRouter')
    await wrapper.find('[data-testid="ai-baseurl-input"]').setValue('https://openrouter.ai/api/v1')
    await wrapper.find('[data-testid="ai-model-input"]').setValue('openai/o4-mini')
    await addKeyViaModal('OR 账号', 'sk-or-v1-abcdefgh1234')
    await wrapper.find('[data-testid="ai-save-config-btn"]').trigger('click')
    await flushPromises()

    const saved = getLocalAiConfig()
    expect(saved.channels?.length).toBe(2)
    expect(saved.channels?.[0].name).toBe('DeepSeek')
    expect(saved.channels?.[0].keys.length).toBe(2)
    expect(saved.channels?.[1].name).toBe('OpenRouter')
    expect(saved.channels?.[1].keys[0].label).toBe('OR 账号')
    wrapper.unmount()
  })

  it('uses gateway-advertised thinking levels (including Max) when present and falls back to all 7 defaults when absent', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [
            { id: 'o4-mini', reasoning_efforts: ['low', 'medium', 'high', 'max'] },
            { id: 'deepseek-chat' }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    )

    const fetched = await fetchLocalAiModels({
      protocol: 'openai-compat',
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-gateway-levels-1234'
    })
    expect(fetched.ok).toBe(true)
    const o4 = fetched.models.find((m) => m.id === 'o4-mini')
    const ds = fetched.models.find((m) => m.id === 'deepseek-chat')
    expect(o4?.thinkingLevels).toEqual(['off', 'low', 'medium', 'high', 'max'])
    expect(ds?.thinkingLevels).toBeUndefined()

    setActivePinia(createPinia())
    const wrapper = mount(AiModelConfigCard, { attachTo: document.body })
    await flushPromises()

    // Before fetching gateway levels: all 7 default tiers (Off..Max) are visible
    expect(wrapper.findAll('[data-testid^="ai-thinking-"][role="radio"]').length).toBe(7)
    expect(wrapper.find('[data-testid="ai-thinking-max"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="ai-thinking-gateway-badge"]').exists()).toBe(false)

    // Mock gateway returning model with explicit thinking levels including max
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [
            { id: 'deepseek-chat', supported_reasoning_efforts: ['low', 'high', 'max'] },
            { id: 'plain-model' }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    )

    // Add key and fetch models
    await wrapper.find('[data-testid="ai-open-add-key-btn"]').trigger('click')
    await flushPromises()
    const keyEl = document.body.querySelector<HTMLInputElement>('[data-testid="ai-apikey-input"]')
    keyEl!.value = 'sk-gateway-test-9999'
    keyEl!.dispatchEvent(new Event('input'))
    await flushPromises()
    document.body.querySelector<HTMLButtonElement>('[data-testid="ai-add-key-btn"]')?.click()
    await flushPromises()

    await wrapper.find('[data-testid="ai-fetch-models-btn"]').trigger('click')
    await flushPromises()

    // Matched model 'deepseek-chat' advertised ['low', 'high', 'max'] -> shows Off + Low + High + Max (4 tiers) with gateway badge
    expect(wrapper.find('[data-testid="ai-thinking-gateway-badge"]').exists()).toBe(true)
    expect(wrapper.findAll('[data-testid^="ai-thinking-"][role="radio"]').length).toBe(4)
    expect(wrapper.find('[data-testid="ai-thinking-low"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="ai-thinking-high"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="ai-thinking-max"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="ai-thinking-xhigh"]').exists()).toBe(false)

    // Picking 'plain-model' (no gateway thinking metadata) restores all 7 default tiers
    const plainOption = Array.from(
      document.body.querySelectorAll<HTMLButtonElement>('[data-testid="ai-fetched-models-select"] button')
    ).find((b) => b.textContent?.includes('plain-model'))
    plainOption?.click()
    await flushPromises()

    expect(wrapper.find('[data-testid="ai-thinking-gateway-badge"]').exists()).toBe(false)
    expect(wrapper.findAll('[data-testid^="ai-thinking-"][role="radio"]').length).toBe(7)
    wrapper.unmount()
  })
})
