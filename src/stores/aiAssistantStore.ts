import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import {
  applySingleDeleteProposal,
  applySingleFormulaProposal,
  buildAiAssistantSystemPrompt,
  buildLibraryCustomSummary,
  parseAiAssistantReply,
  type AiDeleteProposal,
  type AiFormulaProposal
} from '@/core/aiFormulaAssistant'
import { resolveThinkingDepthOptions } from '@/core/aiSolveAnalyzer'
import { useCubeModeStore } from '@/stores/cubeModeStore'
import { useLibraryStore } from '@/stores/libraryStore'
import { useSettingStore } from '@/stores/settingStore'
import { useSmartCubeStore } from '@/stores/smartCubeStore'
import { platformBridge } from '@/utils/platformBridge'
import type {
  AiChannelSavePayload,
  AiChatTurn,
  AiFetchedModelItem,
  AiGatewaySavePayload,
  AiThinkingDepth
} from '@/types/domain'

export interface AiAssistantMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  reasoning?: string
  proposals?: AiFormulaProposal[]
  deleteProposals?: AiDeleteProposal[]
  createdAt: string
  model?: string
  thinkingDepth?: AiThinkingDepth
  latencyMs?: number
}

const AUTO_MANAGE_KEY = 'sumo-ai-assistant-autoadd'

function readAutoManagePref(): boolean {
  if (typeof localStorage === 'undefined') return true
  const raw = localStorage.getItem(AUTO_MANAGE_KEY)
  return raw === null ? true : raw !== 'false'
}

function nowStamp(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}`
}

export const useAiAssistantStore = defineStore('aiAssistant', () => {
  const modalOpen = ref(false)
  const messages = ref<AiAssistantMessage[]>([])
  const busy = ref(false)
  const streamingText = ref('')
  const streamingReasoning = ref('')
  const error = ref('')
  const autoAddFormulas = ref<boolean>(readAutoManagePref())

  // Live gateway model picker cache for in-chat channel/model switching
  const fetchedModelsByChannel = ref<Record<string, AiFetchedModelItem[]>>({})
  const fetchingModels = ref(false)
  const fetchModelsError = ref('')

  let activeRequestId: string | null = null

  const hasHistory = computed(() => messages.value.length > 0)

  const activeChannel = computed(() => {
    const smartStore = useSmartCubeStore()
    const list = smartStore.aiConfig.channels ?? []
    return list.find((c) => c.id === smartStore.aiConfig.activeChannelId) ?? list[0] ?? null
  })

  const activeChannelModels = computed<AiFetchedModelItem[]>(() => {
    const chId = activeChannel.value?.id ?? '__default__'
    return fetchedModelsByChannel.value[chId] ?? []
  })

  const availableThinkingOptions = computed(() => {
    const smartStore = useSmartCubeStore()
    return resolveThinkingDepthOptions(smartStore.aiConfig.supportedThinkingLevels)
  })

  const isGatewayProvidedDepth = computed(() => {
    const smartStore = useSmartCubeStore()
    const levels = smartStore.aiConfig.supportedThinkingLevels
    return Array.isArray(levels) && levels.length > 0
  })

  const effectiveThinkingDepth = computed<AiThinkingDepth>(() => {
    const smartStore = useSmartCubeStore()
    const cur = smartStore.aiConfig.thinkingDepth ?? 'off'
    const opts = availableThinkingOptions.value
    return opts.some((o) => o.id === cur) ? cur : opts[0]?.id ?? 'off'
  })

  function openModal() {
    modalOpen.value = true
  }

  function closeModal() {
    modalOpen.value = false
  }

  function setAutoAddFormulas(enabled: boolean) {
    autoAddFormulas.value = enabled
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(AUTO_MANAGE_KEY, enabled ? 'true' : 'false')
    }
  }

  function clearHistory() {
    if (busy.value) {
      void cancelActiveRequest()
    }
    messages.value = []
    error.value = ''
  }

  function buildFullSavePayload(patch: {
    activeChannelId?: string
    model?: string
    thinkingDepth?: AiThinkingDepth
    supportedThinkingLevels?: AiThinkingDepth[]
  }): AiGatewaySavePayload {
    const smartStore = useSmartCubeStore()
    const cfg = smartStore.aiConfig
    const existingChannels = cfg.channels && cfg.channels.length > 0 ? cfg.channels : []
    const targetChannelId = patch.activeChannelId ?? cfg.activeChannelId ?? existingChannels[0]?.id ?? 'ch-default'

    const channelsPayload: AiChannelSavePayload[] = existingChannels.map((ch) => {
      const isTarget = ch.id === targetChannelId
      const nextSupported =
        isTarget && patch.supportedThinkingLevels !== undefined
          ? patch.supportedThinkingLevels
          : ch.supportedThinkingLevels
      const allowedOpts = resolveThinkingDepthOptions(nextSupported)
      let nextDepth = isTarget && patch.thinkingDepth ? patch.thinkingDepth : ch.thinkingDepth
      if (!allowedOpts.some((o) => o.id === nextDepth)) {
        nextDepth = allowedOpts[0]?.id ?? 'off'
      }
      return {
        id: ch.id,
        name: ch.name,
        presetId: ch.presetId,
        protocol: ch.protocol,
        baseUrl: ch.baseUrl,
        model: isTarget && patch.model !== undefined ? patch.model.trim() : ch.model,
        thinkingDepth: nextDepth,
        supportedThinkingLevels: nextSupported,
        keys: ch.keys.map((k) => ({ id: k.id, label: k.label })),
        activeKeyId: ch.activeKeyId
      }
    })

    const nextActive = channelsPayload.find((c) => c.id === targetChannelId) ?? channelsPayload[0]
    return {
      enabled: cfg.enabled,
      presetId: nextActive?.presetId ?? cfg.presetId,
      protocol: nextActive?.protocol ?? cfg.protocol,
      baseUrl: nextActive?.baseUrl ?? cfg.baseUrl,
      model: nextActive?.model ?? patch.model ?? cfg.model,
      thinkingDepth: nextActive?.thinkingDepth ?? patch.thinkingDepth ?? cfg.thinkingDepth,
      pauseThresholdMode: cfg.pauseThresholdMode,
      customPauseThresholdMs: cfg.customPauseThresholdMs,
      activeChannelId: nextActive?.id ?? targetChannelId,
      channels: channelsPayload.length > 0 ? channelsPayload : undefined
    }
  }

  async function setThinkingDepth(depth: AiThinkingDepth): Promise<void> {
    const smartStore = useSmartCubeStore()
    if (!smartStore.aiConfigLoaded) {
      await smartStore.loadAiConfig()
    }
    const payload = buildFullSavePayload({ thinkingDepth: depth })
    await smartStore.saveAiGatewayConfig(payload)
  }

  async function switchChannel(channelId: string): Promise<void> {
    const smartStore = useSmartCubeStore()
    if (!smartStore.aiConfigLoaded) {
      await smartStore.loadAiConfig()
    }
    fetchModelsError.value = ''
    const payload = buildFullSavePayload({ activeChannelId: channelId })
    await smartStore.saveAiGatewayConfig(payload)
  }

  async function switchModel(modelId: string, thinkingLevels?: AiThinkingDepth[]): Promise<void> {
    const clean = modelId.trim()
    if (!clean) return
    const smartStore = useSmartCubeStore()
    if (!smartStore.aiConfigLoaded) {
      await smartStore.loadAiConfig()
    }
    const cached = activeChannelModels.value.find((m) => m.id === clean)
    const levels = thinkingLevels !== undefined ? thinkingLevels : cached?.thinkingLevels
    const payload = buildFullSavePayload({
      model: clean,
      // Explicitly pass [] when model has no gateway thinking levels so previous model's subset clears cleanly
      supportedThinkingLevels: levels && levels.length > 0 ? levels : []
    })
    await smartStore.saveAiGatewayConfig(payload)
  }

  async function fetchActiveChannelModels(): Promise<AiFetchedModelItem[]> {
    const smartStore = useSmartCubeStore()
    if (!smartStore.aiConfigLoaded) {
      await smartStore.loadAiConfig()
    }
    fetchingModels.value = true
    fetchModelsError.value = ''
    try {
      const ch = activeChannel.value
      const res = await smartStore.fetchAiGatewayModels(
        ch
          ? {
              channelId: ch.id,
              protocol: ch.protocol,
              baseUrl: ch.baseUrl,
              model: ch.model
            }
          : undefined
      )
      if (!res.ok) {
        fetchModelsError.value = res.error || '拉取模型列表失败'
        return []
      }
      const chId = ch?.id ?? '__default__'
      fetchedModelsByChannel.value = {
        ...fetchedModelsByChannel.value,
        [chId]: res.models
      }
      // Sync current model's gateway-advertised thinking levels if present
      const currentMatch = res.models.find((m) => m.id === smartStore.aiConfig.model)
      if (currentMatch) {
        const nextLevels = currentMatch.thinkingLevels ?? []
        const prevLevels = smartStore.aiConfig.supportedThinkingLevels ?? []
        if (nextLevels.join(',') !== prevLevels.join(',')) {
          await smartStore.saveAiGatewayConfig(
            buildFullSavePayload({ supportedThinkingLevels: nextLevels })
          )
        }
      }
      return res.models
    } finally {
      fetchingModels.value = false
    }
  }

  async function cancelActiveRequest(): Promise<void> {
    const reqId = activeRequestId
    if (!reqId) return
    activeRequestId = null
    try {
      await platformBridge.cancelAiCompletion?.(reqId)
    } catch {
      // Ignore cancel errors
    }
    busy.value = false
    streamingText.value = ''
    streamingReasoning.value = ''
  }

  async function addProposalToLibrary(messageId: string, proposalId: string): Promise<AiFormulaProposal | null> {
    const msg = messages.value.find((m) => m.id === messageId)
    if (!msg?.proposals) return null
    const idx = msg.proposals.findIndex((p) => p.id === proposalId)
    if (idx < 0) return null

    const library = useLibraryStore()
    const updated = await applySingleFormulaProposal(msg.proposals[idx], library)
    const nextList = [...msg.proposals]
    nextList[idx] = updated
    msg.proposals = nextList
    return updated
  }

  async function deleteProposalFromLibrary(messageId: string, deleteId: string): Promise<AiDeleteProposal | null> {
    const msg = messages.value.find((m) => m.id === messageId)
    if (!msg?.deleteProposals) return null
    const idx = msg.deleteProposals.findIndex((p) => p.id === deleteId)
    if (idx < 0) return null

    const library = useLibraryStore()
    const updated = await applySingleDeleteProposal(msg.deleteProposals[idx], library)
    const nextList = [...msg.deleteProposals]
    nextList[idx] = updated
    msg.deleteProposals = nextList
    return updated
  }

  async function sendMessage(rawText: string): Promise<AiAssistantMessage | null> {
    const text = rawText.trim()
    if (!text || busy.value) return null

    const settings = useSettingStore()
    const isEn = settings.locale === 'en-US'
    const smartStore = useSmartCubeStore()
    const modeStore = useCubeModeStore()
    const library = useLibraryStore()

    if (!smartStore.aiConfigLoaded) {
      await smartStore.loadAiConfig()
    }
    error.value = ''

    if (!smartStore.isAiConfigured) {
      error.value = isEn
        ? 'Please enable & configure an external LLM provider in Settings or Smart Cube first.'
        : '尚未配置并开启外部大模型 API，请先在「设置 → AI 大模型」或智能魔方页完成配置。'
      return null
    }

    if (!platformBridge.runAiCompletion) {
      error.value = isEn ? 'LLM completion is unavailable in this environment.' : '当前运行环境不支持调用大模型接口。'
      return null
    }

    const userMsg: AiAssistantMessage = {
      id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      content: text,
      createdAt: nowStamp()
    }
    messages.value = [...messages.value, userMsg]

    const historyTurns: AiChatTurn[] = messages.value.slice(-10).map((m) => ({
      role: m.role,
      content: m.content
    }))

    const customSummary = buildLibraryCustomSummary(library)
    const systemPrompt = buildAiAssistantSystemPrompt(
      settings.locale,
      modeStore.currentMode,
      library.modules,
      customSummary
    )
    const depth = effectiveThinkingDepth.value
    const requestId = `chat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    activeRequestId = requestId
    busy.value = true
    streamingText.value = ''
    streamingReasoning.value = ''

    const unsubscribe = platformBridge.onAiStreamChunk?.((ev) => {
      if (ev.requestId !== requestId) return
      if (ev.deltaReasoning) streamingReasoning.value += ev.deltaReasoning
      if (ev.deltaText) streamingText.value += ev.deltaText
    })

    try {
      const res = await platformBridge.runAiCompletion(systemPrompt, text, {
        requestId,
        thinkingDepthOverride: depth,
        messages: historyTurns,
        maxTokens: 1600
      })

      if (activeRequestId !== requestId) {
        return null
      }

      if (!res.ok || !res.content) {
        error.value =
          res.error ||
          (isEn
            ? 'AI Assistant request failed. Please check network, model, and API key.'
            : 'AI 助手回复失败，请检查网络、模型名称与 API Key。')
        return null
      }

      const parsed = parseAiAssistantReply(res.content, modeStore.currentMode)
      let resolvedProposals = parsed.proposals
      let resolvedDeletes = parsed.deleteProposals

      if (resolvedProposals.length > 0 && autoAddFormulas.value && parsed.autoAddRequested) {
        const applied: AiFormulaProposal[] = []
        for (const prop of resolvedProposals) {
          if (prop.valid) {
            applied.push(await applySingleFormulaProposal(prop, library))
          } else {
            applied.push(prop)
          }
        }
        resolvedProposals = applied
      }

      if (resolvedDeletes.length > 0 && autoAddFormulas.value && parsed.autoDeleteRequested) {
        const appliedDeletes: AiDeleteProposal[] = []
        for (const del of resolvedDeletes) {
          appliedDeletes.push(await applySingleDeleteProposal(del, library))
        }
        resolvedDeletes = appliedDeletes
      }

      const assistantMsg: AiAssistantMessage = {
        id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'assistant',
        content: parsed.displayText || res.content.trim(),
        reasoning: res.reasoningContent || streamingReasoning.value.trim() || undefined,
        proposals: resolvedProposals.length > 0 ? resolvedProposals : undefined,
        deleteProposals: resolvedDeletes.length > 0 ? resolvedDeletes : undefined,
        createdAt: nowStamp(),
        model: res.model || smartStore.aiConfig.model,
        thinkingDepth: res.thinkingDepth ?? depth,
        latencyMs: res.latencyMs
      }
      messages.value = [...messages.value, assistantMsg]
      return assistantMsg
    } finally {
      unsubscribe?.()
      if (activeRequestId === requestId) {
        activeRequestId = null
      }
      busy.value = false
      streamingText.value = ''
      streamingReasoning.value = ''
    }
  }

  return {
    modalOpen,
    messages,
    busy,
    streamingText,
    streamingReasoning,
    error,
    autoAddFormulas,
    activeChannel,
    activeChannelModels,
    fetchingModels,
    fetchModelsError,
    availableThinkingOptions,
    isGatewayProvidedDepth,
    effectiveThinkingDepth,
    hasHistory,
    openModal,
    closeModal,
    setAutoAddFormulas,
    setThinkingDepth,
    switchChannel,
    switchModel,
    fetchActiveChannelModels,
    clearHistory,
    cancelActiveRequest,
    addProposalToLibrary,
    deleteProposalFromLibrary,
    sendMessage
  }
})
