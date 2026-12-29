import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import {
  applySingleFormulaProposal,
  buildAiAssistantSystemPrompt,
  parseAiAssistantReply,
  type AiFormulaProposal
} from '@/core/aiFormulaAssistant'
import { useCubeModeStore } from '@/stores/cubeModeStore'
import { useLibraryStore } from '@/stores/libraryStore'
import { useSettingStore } from '@/stores/settingStore'
import { useSmartCubeStore } from '@/stores/smartCubeStore'
import {
  getVoiceSttConfig,
  hydrateAndroidVoiceSttSecret,
  resolveVoiceSttTarget,
  saveVoiceSttConfig
} from '@/utils/mobileAiGateway'
import { isAndroidNative } from '@/utils/mobileEnv'
import { platformBridge } from '@/utils/platformBridge'
import type { AiChatTurn, AiVoiceSttConfig, AiVoiceSttSavePayload } from '@/types/domain'

export interface AiAssistantMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  reasoning?: string
  proposals?: AiFormulaProposal[]
  createdAt: string
  model?: string
  latencyMs?: number
  inputSource?: 'text' | 'voice'
}

const AUTO_ADD_KEY = 'sumo-ai-assistant-autoadd'

function readAutoAddPref(): boolean {
  if (typeof localStorage === 'undefined') return true
  const raw = localStorage.getItem(AUTO_ADD_KEY)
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
  const autoAddFormulas = ref<boolean>(readAutoAddPref())

  const voiceListening = ref(false)
  const voiceMode = ref<'idle' | 'system' | 'recording' | 'transcribing'>('idle')
  const voicePartialText = ref('')
  const voiceRms = ref(0)
  const voiceError = ref('')
  const voiceHint = ref('')
  const sttConfig = ref<AiVoiceSttConfig>(getVoiceSttConfig())
  const showSttSetup = ref(false)

  let activeRequestId: string | null = null
  let removeVoicePartialListener: (() => void) | null = null
  let removeVoiceRmsListener: (() => void) | null = null

  function detachVoiceListeners() {
    removeVoicePartialListener?.()
    removeVoicePartialListener = null
    removeVoiceRmsListener?.()
    removeVoiceRmsListener = null
  }

  function attachVoiceListeners() {
    detachVoiceListeners()
    removeVoicePartialListener =
      platformBridge.onVoicePartial?.((text) => {
        voicePartialText.value = text
      }) ?? null
    removeVoiceRmsListener =
      platformBridge.onVoiceRms?.((rms) => {
        voiceRms.value = Math.max(0, Math.min(1, rms))
      }) ?? null
  }

  async function refreshSttConfig() {
    await hydrateAndroidVoiceSttSecret()
    sttConfig.value = getVoiceSttConfig()
  }

  async function updateSttConfig(payload: AiVoiceSttSavePayload): Promise<AiVoiceSttConfig> {
    const saved = await saveVoiceSttConfig(payload)
    sttConfig.value = saved
    voiceError.value = ''
    voiceHint.value = ''
    return saved
  }

  const hasHistory = computed(() => messages.value.length > 0)

  function openModal() {
    modalOpen.value = true
  }

  function closeModal() {
    modalOpen.value = false
  }

  function setAutoAddFormulas(enabled: boolean) {
    autoAddFormulas.value = enabled
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(AUTO_ADD_KEY, enabled ? 'true' : 'false')
    }
  }

  function clearHistory() {
    if (busy.value) {
      void cancelActiveRequest()
    }
    messages.value = []
    error.value = ''
    voiceError.value = ''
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

  async function cancelVoice(): Promise<void> {
    const mode = voiceMode.value
    detachVoiceListeners()
    voiceMode.value = 'idle'
    voiceListening.value = false
    voicePartialText.value = ''
    voiceRms.value = 0
    if (mode === 'recording') {
      await platformBridge.cancelVoiceRecording?.()
    } else if (mode === 'system') {
      await platformBridge.stopVoiceInput?.()
    }
  }

  async function finishVoiceRecording(): Promise<string | null> {
    if (voiceMode.value !== 'recording') return null
    const settings = useSettingStore()
    detachVoiceListeners()
    voiceRms.value = 0
    voiceMode.value = 'transcribing'
    voiceError.value = ''
    try {
      const res = await platformBridge.stopVoiceRecordingAndTranscribe?.({ locale: settings.locale })
      if (res?.ok && res.transcript?.trim()) {
        return res.transcript.trim()
      }
      if (res?.error) {
        voiceError.value = res.error
        if (/404|未开放|鉴权|未配置/i.test(res.error)) {
          showSttSetup.value = true
        }
      }
      return null
    } catch (err) {
      voiceError.value = err instanceof Error ? err.message : String(err)
      return null
    } finally {
      voiceMode.value = 'idle'
      voiceListening.value = false
      voicePartialText.value = ''
    }
  }

  async function startCloudSttRecording(): Promise<boolean> {
    const settings = useSettingStore()
    const isEn = settings.locale === 'en-US'
    const target = await resolveVoiceSttTarget()
    if (!target.ready) {
      showSttSetup.value = true
      voiceHint.value = isEn
        ? 'No system speech service detected. Tap the input box to use your phone keyboard mic right away, or configure a Whisper / SenseVoice STT key below for 1-tap in-app voice.'
        : '当前手机未内置系统语音服务：你可以直接点下方输入框使用手机键盘自带语音键说话，或在上方配置硅基流动（免费 SenseVoice）/ Whisper 实现应用内一键录音识别。'
      return false
    }

    attachVoiceListeners()
    voiceError.value = ''
    voiceHint.value = ''
    voicePartialText.value = ''
    const started = await platformBridge.startVoiceRecording?.()
    if (!started?.ok) {
      detachVoiceListeners()
      voiceError.value = started?.error || (isEn ? 'Failed to start microphone recording.' : '无法启动麦克风录音。')
      return false
    }
    voiceMode.value = 'recording'
    voiceListening.value = true
    return true
  }

  async function captureVoiceInput(): Promise<string | null> {
    // If already recording in-app audio, tapping again finishes & transcribes!
    if (voiceMode.value === 'recording') {
      return finishVoiceRecording()
    }
    if (voiceMode.value === 'system') {
      await platformBridge.stopVoiceInput?.()
      return null
    }
    if (voiceMode.value === 'transcribing' || voiceListening.value) {
      return null
    }

    const settings = useSettingStore()
    const isEn = settings.locale === 'en-US'
    voiceError.value = ''
    voiceHint.value = ''
    voicePartialText.value = ''
    await refreshSttConfig()

    // If user explicitly configured custom cloud STT on Android, jump straight into native in-app recording!
    if (isAndroidNative() && sttConfig.value.mode === 'custom' && sttConfig.value.hasApiKey) {
      await startCloudSttRecording()
      return null
    }

    voiceMode.value = 'system'
    voiceListening.value = true
    attachVoiceListeners()

    try {
      const res = await platformBridge.startVoiceInput?.({
        locale: settings.locale,
        prompt: isEn
          ? 'Ask SuMo AI Coach or describe formulas to add...'
          : '请说出你的魔方问题或需要 AI 添加的公式...'
      })
      if (!res) {
        voiceError.value = isEn ? 'Voice input unavailable.' : '当前环境暂不支持语音输入。'
        return null
      }
      if (res.ok && res.transcript?.trim()) {
        return res.transcript.trim()
      }

      // Domestic Android ROMs without Google/system RecognitionService -> seamless Tier 3 cloud STT or keyboard mic fallback!
      if (res.noSystemEngine) {
        detachVoiceListeners()
        voiceMode.value = 'idle'
        voiceListening.value = false
        if (isAndroidNative()) {
          await startCloudSttRecording()
        } else {
          voiceHint.value = isEn
            ? 'Speech recognition is unavailable in this desktop runtime. Please type directly.'
            : '当前桌面运行环境未内置语音识别引擎，请直接键盘输入（或在安卓端使用应用内录音 / 键盘语音）。'
        }
        return null
      }

      if (!res.cancelled && res.error) {
        voiceError.value = res.error
      }
      return null
    } catch (err) {
      voiceError.value = err instanceof Error ? err.message : String(err)
      return null
    } finally {
      if (voiceMode.value === 'system') {
        detachVoiceListeners()
        voiceMode.value = 'idle'
        voiceListening.value = false
        voicePartialText.value = ''
        voiceRms.value = 0
      }
    }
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

  async function sendMessage(rawText: string, inputSource: 'text' | 'voice' = 'text'): Promise<AiAssistantMessage | null> {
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
    voiceError.value = ''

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
      createdAt: nowStamp(),
      inputSource
    }
    messages.value = [...messages.value, userMsg]

    // Build compact rolling multi-turn context (last 10 turns)
    const historyTurns: AiChatTurn[] = messages.value.slice(-10).map((m) => ({
      role: m.role,
      content: m.content
    }))

    const systemPrompt = buildAiAssistantSystemPrompt(settings.locale, modeStore.currentMode, library.modules)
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

      // Autonomous formula addition when enabled & requested by AI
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

      const assistantMsg: AiAssistantMessage = {
        id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'assistant',
        content: parsed.displayText || res.content.trim(),
        reasoning: res.reasoningContent || streamingReasoning.value.trim() || undefined,
        proposals: resolvedProposals.length > 0 ? resolvedProposals : undefined,
        createdAt: nowStamp(),
        model: res.model || smartStore.aiConfig.model,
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
    voiceListening,
    voiceMode,
    voicePartialText,
    voiceRms,
    voiceError,
    voiceHint,
    sttConfig,
    showSttSetup,
    hasHistory,
    openModal,
    closeModal,
    setAutoAddFormulas,
    clearHistory,
    cancelActiveRequest,
    refreshSttConfig,
    updateSttConfig,
    captureVoiceInput,
    finishVoiceRecording,
    cancelVoice,
    addProposalToLibrary,
    sendMessage
  }
})
