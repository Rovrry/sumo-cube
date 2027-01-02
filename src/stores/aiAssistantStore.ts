import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { db } from '@/db'
import {
  AI_ASSISTANT_SKILLS,
  buildAiAssistantPromptWithSkills,
  resolveTriggeredAiSkills,
  type AiAssistantSkillId
} from '@/core/aiAssistantSkills'
import {
  applySingleDeleteProposal,
  applySingleFormulaProposal,
  applySingleRenameProposal,
  buildLibraryCustomSummary,
  parseAiAssistantReply,
  type AiDeleteProposal,
  type AiFormulaProposal,
  type AiRenameProposal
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
  AiThinkingDepth,
  AiTokenUsage,
  CubeMode
} from '@/types/domain'

export type AiRunStepStatus = 'pending' | 'active' | 'done' | 'error'

export interface AiRunStep {
  id: 'route' | 'think' | 'stream' | 'library'
  verbZh: string
  verbEn: string
  detailZh: string
  detailEn: string
  badgeZh: string
  badgeEn: string
  status: AiRunStepStatus
  startedAt?: number
  durationMs?: number
}

export interface AiActiveRun {
  prompt: string
  startedAt: number
  finishedAt?: number
  steps: AiRunStep[]
}

export interface AiAssistantMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  reasoning?: string
  proposals?: AiFormulaProposal[]
  deleteProposals?: AiDeleteProposal[]
  renameProposals?: AiRenameProposal[]
  loadedSkills?: AiAssistantSkillId[]
  createdAt: string
  model?: string
  thinkingDepth?: AiThinkingDepth
  latencyMs?: number
  usage?: AiTokenUsage
  tokPerSec?: number
}

export interface AiChatSession {
  id: string
  title: string
  createdAt: string
  updatedAt: string
  model: string
  thinkingDepth: AiThinkingDepth
  messages: AiAssistantMessage[]
  totalTokens: number
  totalPromptTokens: number
  totalCachedTokens: number
  totalCompletionTokens: number
  avgTokPerSec: number
  lastSystemTokens: number
  lastSkillTokens?: number
  lastLoadedSkills?: AiAssistantSkillId[]
  compressionCount?: number
  compressedSummary?: string
  compressedUpToIndex?: number
}

export const DEFAULT_CONTEXT_WINDOW_TOKENS = 512_000
const SESSIONS_STORAGE_KEY = 'sumo-ai-assistant-sessions-v1'
const MAX_SAVED_SESSIONS = 30
const KEEP_RECENT_VERBATIM_MESSAGES = 4
const MAX_COMPRESSED_SUMMARY_CHARS = 3200

function nowStamp(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}`
}

function nowDateTimeLabel(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

export function estimateTextTokens(text: string): number {
  if (!text) return 0
  let cjk = 0
  let other = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code >= 0x4e00 && code <= 0x9fff) cjk++
    else other++
  }
  return Math.max(1, Math.round(cjk / 1.45 + other / 3.8))
}

export function inferModelContextWindow(_model?: string): number {
  return DEFAULT_CONTEXT_WINDOW_TOKENS
}

function readStoredSessions(): AiChatSession[] {
  try {
    if (typeof localStorage === 'undefined') return []
    const raw = localStorage.getItem(SESSIONS_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((s) => s && typeof s.id === 'string' && Array.isArray(s.messages))
      .slice(0, MAX_SAVED_SESSIONS)
  } catch {
    return []
  }
}

function persistSessions(list: AiChatSession[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(list.slice(0, MAX_SAVED_SESSIONS)))
    }
  } catch {
    // Ignore storage quota errors
  }
}

function createEmptySession(model = '', depth: AiThinkingDepth = 'off'): AiChatSession {
  const stamp = nowDateTimeLabel()
  return {
    id: `sess-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: '新对话',
    createdAt: stamp,
    updatedAt: stamp,
    model,
    thinkingDepth: depth,
    messages: [],
    totalTokens: 0,
    totalPromptTokens: 0,
    totalCachedTokens: 0,
    totalCompletionTokens: 0,
    avgTokPerSec: 0,
    lastSystemTokens: 0,
    lastSkillTokens: 0,
    lastLoadedSkills: [],
    compressionCount: 0,
    compressedSummary: '',
    compressedUpToIndex: 0
  }
}

export const useAiAssistantStore = defineStore('aiAssistant', () => {
  const modalOpen = ref(false)
  const sessions = ref<AiChatSession[]>(readStoredSessions())
  const activeSessionId = ref<string>(sessions.value[0]?.id ?? '')
  const messages = ref<AiAssistantMessage[]>(
    sessions.value[0] ? [...sessions.value[0].messages] : []
  )
  const busy = ref(false)
  const streamingText = ref('')
  const streamingReasoning = ref('')
  const error = ref('')
  const activeRun = ref<AiActiveRun | null>(null)
  const autoAddFormulas = ref<boolean>(true)
  const lastSystemPromptTokens = ref<number>(sessions.value[0]?.lastSystemTokens ?? 0)
  const lastSkillPromptTokens = ref<number>(sessions.value[0]?.lastSkillTokens ?? 0)
  const lastLoadedSkills = ref<AiAssistantSkillId[]>(sessions.value[0]?.lastLoadedSkills ?? [])
  const compressionCount = ref<number>(sessions.value[0]?.compressionCount ?? 0)
  const compressedSummary = ref<string>(sessions.value[0]?.compressedSummary ?? '')
  const compressedUpToIndex = ref<number>(sessions.value[0]?.compressedUpToIndex ?? 0)

  // Live gateway model picker cache for in-chat channel/model switching
  const fetchedModelsByChannel = ref<Record<string, AiFetchedModelItem[]>>({})
  const fetchingModels = ref(false)
  const fetchModelsError = ref('')

  let activeRequestId: string | null = null

  const hasHistory = computed(() => messages.value.length > 0)

  const activeSession = computed<AiChatSession | null>(() => {
    return sessions.value.find((s) => s.id === activeSessionId.value) ?? null
  })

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

  // Context window & Prompt Cache telemetry (default 512k context, auto-compresses when exceeded)
  const contextTelemetry = computed(() => {
    const smartStore = useSmartCubeStore()
    const modelName = smartStore.aiConfig.model || activeSession.value?.model || ''
    const limitTokens = inferModelContextWindow(modelName)
    const assistantMsgs = messages.value.filter((m) => m.role === 'assistant')
    const lastAssistant = assistantMsgs[assistantMsgs.length - 1]

    const systemTokens = lastSystemPromptTokens.value || (messages.value.length > 0 ? 75 : 0)
    const skillTokens = lastSkillPromptTokens.value
    const summaryTokens = compressedSummary.value ? estimateTextTokens(compressedSummary.value) : 0
    const activeMsgs = messages.value.slice(Math.max(0, compressedUpToIndex.value))

    let userMsgTokens = 0
    let assistantReplyTokens = 0
    let reasoningTokens = 0
    for (const m of activeMsgs) {
      if (m.role === 'user') {
        userMsgTokens += estimateTextTokens(m.content)
      } else {
        assistantReplyTokens += m.usage?.completionTokens ?? estimateTextTokens(m.content)
        reasoningTokens += m.usage?.reasoningTokens ?? (m.reasoning ? estimateTextTokens(m.reasoning) : 0)
      }
    }

    const activeWindowEstimate = systemTokens + skillTokens + summaryTokens + userMsgTokens + assistantReplyTokens
    const lastUsage = lastAssistant?.usage
    const usedTokens =
      lastUsage && compressedUpToIndex.value === 0
        ? Math.min(limitTokens, Math.max(lastUsage.totalTokens, activeWindowEstimate))
        : Math.min(limitTokens, activeWindowEstimate)
    const remainingTokens = Math.max(0, limitTokens - usedTokens)
    const usedPercent = limitTokens > 0 ? Math.min(100, (usedTokens / limitTokens) * 100) : 0

    // Prompt cache reuse vs fresh input on latest step
    const lastPromptTokens = lastUsage?.promptTokens ?? (systemTokens + skillTokens + summaryTokens + userMsgTokens)
    const lastCachedTokens = lastUsage?.cachedTokens ?? 0
    const lastFreshInputTokens = Math.max(0, lastPromptTokens - lastCachedTokens)
    const lastCacheHitRate = lastPromptTokens > 0 ? (lastCachedTokens / lastPromptTokens) * 100 : 0

    // Session totals across all turns
    let sessionTotalTokens = 0
    let sessionPromptTokens = 0
    let sessionCachedTokens = 0
    let speedSum = 0
    let speedCount = 0
    for (const m of assistantMsgs) {
      if (m.usage) {
        sessionTotalTokens += m.usage.totalTokens
        sessionPromptTokens += m.usage.promptTokens
        sessionCachedTokens += m.usage.cachedTokens
      }
      if (m.tokPerSec && m.tokPerSec > 0) {
        speedSum += m.tokPerSec
        speedCount++
      }
    }
    const sessionCacheHitRate = sessionPromptTokens > 0 ? (sessionCachedTokens / sessionPromptTokens) * 100 : 0
    const avgTokPerSec = speedCount > 0 ? speedSum / speedCount : 0

    const pct = (n: number) => (limitTokens > 0 ? Math.min(100, (n / limitTokens) * 100) : 0)

    return {
      model: modelName,
      limitTokens,
      usedTokens,
      remainingTokens,
      usedPercent,
      systemTokens,
      systemPercent: pct(systemTokens),
      skillTokens,
      skillPercent: pct(skillTokens),
      loadedSkills: lastLoadedSkills.value,
      compressedSummaryTokens: summaryTokens,
      compressedSummaryPercent: pct(summaryTokens),
      messagesTokens: userMsgTokens + assistantReplyTokens,
      messagesPercent: pct(userMsgTokens + assistantReplyTokens),
      reasoningTokens,
      reasoningPercent: pct(reasoningTokens),
      remainingPercent: pct(remainingTokens),
      lastPromptTokens,
      lastCachedTokens,
      lastFreshInputTokens,
      lastCacheHitRate,
      lastEstimated: Boolean(lastUsage?.estimated),
      sessionTotalTokens,
      sessionPromptTokens,
      sessionCachedTokens,
      sessionCacheHitRate,
      avgTokPerSec,
      turnCount: assistantMsgs.length,
      compressionCount: compressionCount.value
    }
  })

  function buildDigestFromMessages(slice: AiAssistantMessage[]): string {
    const lines: string[] = []
    for (const m of slice) {
      const roleTag = m.role === 'user' ? '用户' : 'AI'
      const body = m.content.replace(/\s+/g, ' ').trim()
      const clipped = body.length > 120 ? `${body.slice(0, 120)}…` : body
      const actionTags: string[] = []
      if (m.proposals?.length) {
        const added = m.proposals.filter((p) => p.status === 'added').map((p) => `${p.cubeMode}:${p.stateName}`)
        if (added.length) actionTags.push(`[新增:${added.join(',')}]`)
      }
      if (m.deleteProposals?.length) {
        const deleted = m.deleteProposals
          .filter((d) => d.status === 'deleted')
          .map((d) => `${d.cubeMode}:${d.stateName || d.moduleName || d.targetType}`)
        if (deleted.length) actionTags.push(`[删除:${deleted.join(',')}]`)
      }
      if (m.renameProposals?.length) {
        const renamed = m.renameProposals
          .filter((r) => r.status === 'renamed')
          .map((r) => `${r.cubeMode}:${r.oldName || r.moduleName || r.stateName}→${r.newName}`)
        if (renamed.length) actionTags.push(`[重命名:${renamed.join(',')}]`)
      }
      lines.push(`- ${roleTag}: ${clipped}${actionTags.length ? ` ${actionTags.join(' ')}` : ''}`)
    }
    return lines.join('\n')
  }

  function compressContextIfNeeded(systemTokens = 0, force = false): boolean {
    const startIdx = Math.max(0, compressedUpToIndex.value)
    const activeMsgs = messages.value.slice(startIdx)
    const summaryTokens = compressedSummary.value ? estimateTextTokens(compressedSummary.value) : 0
    const activeTokens = activeMsgs.reduce((acc, m) => acc + estimateTextTokens(m.content), 0)
    const totalActiveTokens = systemTokens + summaryTokens + activeTokens

    if (!force && totalActiveTokens <= DEFAULT_CONTEXT_WINDOW_TOKENS) {
      return false
    }

    // Keep latest verbatim messages intact while folding older turns into a compact rolling summary
    let keepCount = Math.min(KEEP_RECENT_VERBATIM_MESSAGES, Math.max(1, activeMsgs.length - 1))
    if (!force) {
      while (keepCount > 1) {
        const tailTokens = activeMsgs
          .slice(activeMsgs.length - keepCount)
          .reduce((acc, m) => acc + estimateTextTokens(m.content), 0)
        if (systemTokens + summaryTokens + tailTokens <= DEFAULT_CONTEXT_WINDOW_TOKENS) break
        keepCount--
      }
    }
    const cutCount = activeMsgs.length - keepCount
    if (cutCount <= 0) {
      if (!force) return false
      // If forced on a tiny session, still compact everything before the very last message if any
      if (activeMsgs.length < 2) return false
    }

    const effectiveCut = Math.max(1, cutCount)
    const toFold = activeMsgs.slice(0, effectiveCut)
    const digest = buildDigestFromMessages(toFold)
    const combined = compressedSummary.value
      ? `${compressedSummary.value}\n${digest}`
      : digest
    compressedSummary.value =
      combined.length > MAX_COMPRESSED_SUMMARY_CHARS
        ? `…${combined.slice(combined.length - MAX_COMPRESSED_SUMMARY_CHARS)}`
        : combined
    compressedUpToIndex.value = startIdx + effectiveCut
    compressionCount.value += 1
    syncActiveSessionToStorage()
    return true
  }

  function compressContextNow(): boolean {
    return compressContextIfNeeded(lastSystemPromptTokens.value, true)
  }

  function syncActiveSessionToStorage() {
    const smartStore = useSmartCubeStore()
    if (messages.value.length === 0) {
      persistSessions(sessions.value)
      return
    }

    const firstUser = messages.value.find((m) => m.role === 'user')
    const rawTitle = firstUser?.content.replace(/\s+/g, ' ').trim() || '新对话'
    const title = rawTitle.length > 22 ? `${rawTitle.slice(0, 22)}…` : rawTitle

    let totalTokens = 0
    let totalPromptTokens = 0
    let totalCachedTokens = 0
    let totalCompletionTokens = 0
    let speedSum = 0
    let speedCount = 0
    for (const m of messages.value) {
      if (m.role === 'assistant' && m.usage) {
        totalTokens += m.usage.totalTokens
        totalPromptTokens += m.usage.promptTokens
        totalCachedTokens += m.usage.cachedTokens
        totalCompletionTokens += m.usage.completionTokens
      }
      if (m.tokPerSec && m.tokPerSec > 0) {
        speedSum += m.tokPerSec
        speedCount++
      }
    }

    const existingIdx = sessions.value.findIndex((s) => s.id === activeSessionId.value)
    const nowLabel = nowDateTimeLabel()
    if (existingIdx >= 0) {
      const updated: AiChatSession = {
        ...sessions.value[existingIdx],
        title,
        updatedAt: nowLabel,
        model: smartStore.aiConfig.model || sessions.value[existingIdx].model,
        thinkingDepth: effectiveThinkingDepth.value,
        messages: [...messages.value],
        totalTokens,
        totalPromptTokens,
        totalCachedTokens,
        totalCompletionTokens,
        avgTokPerSec: speedCount > 0 ? Math.round((speedSum / speedCount) * 10) / 10 : 0,
        lastSystemTokens: lastSystemPromptTokens.value,
        lastSkillTokens: lastSkillPromptTokens.value,
        lastLoadedSkills: [...lastLoadedSkills.value],
        compressionCount: compressionCount.value,
        compressedSummary: compressedSummary.value,
        compressedUpToIndex: compressedUpToIndex.value
      }
      const next = [updated, ...sessions.value.filter((_, idx) => idx !== existingIdx)].slice(0, MAX_SAVED_SESSIONS)
      sessions.value = next
      persistSessions(next)
    } else {
      const created: AiChatSession = {
        ...createEmptySession(smartStore.aiConfig.model, effectiveThinkingDepth.value),
        title,
        updatedAt: nowLabel,
        messages: [...messages.value],
        totalTokens,
        totalPromptTokens,
        totalCachedTokens,
        totalCompletionTokens,
        avgTokPerSec: speedCount > 0 ? Math.round((speedSum / speedCount) * 10) / 10 : 0,
        lastSystemTokens: lastSystemPromptTokens.value,
        lastSkillTokens: lastSkillPromptTokens.value,
        lastLoadedSkills: [...lastLoadedSkills.value],
        compressionCount: compressionCount.value,
        compressedSummary: compressedSummary.value,
        compressedUpToIndex: compressedUpToIndex.value
      }
      activeSessionId.value = created.id
      const next = [created, ...sessions.value].slice(0, MAX_SAVED_SESSIONS)
      sessions.value = next
      persistSessions(next)
    }
  }

  function createNewSession() {
    if (busy.value) {
      void cancelActiveRequest()
    }
    const smartStore = useSmartCubeStore()
    const fresh = createEmptySession(smartStore.aiConfig.model, effectiveThinkingDepth.value)
    activeSessionId.value = fresh.id
    messages.value = []
    activeRun.value = null
    lastSystemPromptTokens.value = 0
    lastSkillPromptTokens.value = 0
    lastLoadedSkills.value = []
    compressionCount.value = 0
    compressedSummary.value = ''
    compressedUpToIndex.value = 0
    error.value = ''
  }

  function selectSession(sessionId: string) {
    if (busy.value) {
      void cancelActiveRequest()
    }
    const target = sessions.value.find((s) => s.id === sessionId)
    if (!target) return
    activeSessionId.value = target.id
    messages.value = [...target.messages]
    activeRun.value = null
    lastSystemPromptTokens.value = target.lastSystemTokens || 0
    lastSkillPromptTokens.value = target.lastSkillTokens || 0
    lastLoadedSkills.value = target.lastLoadedSkills ? [...target.lastLoadedSkills] : []
    compressionCount.value = target.compressionCount || 0
    compressedSummary.value = target.compressedSummary || ''
    compressedUpToIndex.value = target.compressedUpToIndex || 0
    error.value = ''
  }

  function deleteSession(sessionId: string) {
    const next = sessions.value.filter((s) => s.id !== sessionId)
    sessions.value = next
    persistSessions(next)
    if (activeSessionId.value === sessionId) {
      if (next[0]) {
        activeSessionId.value = next[0].id
        messages.value = [...next[0].messages]
        lastSystemPromptTokens.value = next[0].lastSystemTokens || 0
        lastSkillPromptTokens.value = next[0].lastSkillTokens || 0
        lastLoadedSkills.value = next[0].lastLoadedSkills ? [...next[0].lastLoadedSkills] : []
        compressionCount.value = next[0].compressionCount || 0
        compressedSummary.value = next[0].compressedSummary || ''
        compressedUpToIndex.value = next[0].compressedUpToIndex || 0
      } else {
        activeSessionId.value = ''
        messages.value = []
        lastSystemPromptTokens.value = 0
        lastSkillPromptTokens.value = 0
        lastLoadedSkills.value = []
        compressionCount.value = 0
        compressedSummary.value = ''
        compressedUpToIndex.value = 0
      }
    }
  }

  function clearAllSessions() {
    if (busy.value) {
      void cancelActiveRequest()
    }
    sessions.value = []
    activeSessionId.value = ''
    messages.value = []
    activeRun.value = null
    lastSystemPromptTokens.value = 0
    lastSkillPromptTokens.value = 0
    lastLoadedSkills.value = []
    compressionCount.value = 0
    compressedSummary.value = ''
    compressedUpToIndex.value = 0
    error.value = ''
    persistSessions([])
  }

  function openModal() {
    modalOpen.value = true
  }

  function closeModal() {
    modalOpen.value = false
  }

  function setAutoAddFormulas(enabled: boolean) {
    autoAddFormulas.value = enabled
  }

  function clearHistory() {
    createNewSession()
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
    if (activeRun.value && !activeRun.value.finishedAt) {
      const now = performance.now()
      activeRun.value = {
        ...activeRun.value,
        finishedAt: now,
        steps: activeRun.value.steps.map((s) =>
          s.status === 'active'
            ? { ...s, status: 'error', durationMs: s.startedAt ? Math.max(1, Math.round(now - s.startedAt)) : undefined }
            : s
        )
      }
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
    syncActiveSessionToStorage()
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
    syncActiveSessionToStorage()
    return updated
  }

  async function renameProposalInLibrary(messageId: string, renameId: string): Promise<AiRenameProposal | null> {
    const msg = messages.value.find((m) => m.id === messageId)
    if (!msg?.renameProposals) return null
    const idx = msg.renameProposals.findIndex((p) => p.id === renameId)
    if (idx < 0) return null

    const library = useLibraryStore()
    const updated = await applySingleRenameProposal(msg.renameProposals[idx], library)
    const nextList = [...msg.renameProposals]
    nextList[idx] = updated
    msg.renameProposals = nextList
    syncActiveSessionToStorage()
    return updated
  }

  async function buildAllModesContextSummary(includeSets = false): Promise<string> {
    const library = useLibraryStore()
    const parts: string[] = []
    try {
      const allMods = await db.modules.toArray()
      const byMode: Record<CubeMode, string[]> = { '2x2': [], '3x3': [], '4x4': [] }
      for (const m of allMods) {
        if (m.cubeMode in byMode) {
          byMode[m.cubeMode].push(m.name)
        }
      }
      // Include default preset names for modes not yet seeded so AI knows 2x2/4x4 exact names immediately
      const summary2 = byMode['2x2'].length > 0 ? byMode['2x2'].join('、') : 'Ortega 面先法、CLL 精选'
      const summary3 = byMode['3x3'].length > 0 ? byMode['3x3'].join('、') : library.modules.map((m) => m.name).join('、')
      const summary4 = byMode['4x4'].length > 0 ? byMode['4x4'].join('、') : '降阶法 / Yau 核心、四阶特殊情况 (Parity)'
      parts.push(`全阶公式库体系清单 — 2x2:[${summary2}]；3x3:[${summary3}]；4x4:[${summary4}]`)

      if (includeSets && library.modules.length > 0) {
        const setSummaries: string[] = []
        for (const mod of library.modules.slice(0, 12)) {
          if (mod.id === undefined) continue
          const modSets = library
            .getSetsByModule(mod.id)
            .filter((s) => s.type !== 'builtIn')
            .map((s) => s.name)
          if (modSets.length > 0) {
            setSummaries.push(`${mod.name}:[${modSets.join('、')}]`)
          }
        }
        if (setSummaries.length > 0) {
          parts.push(`当前阶数（${library.activeMode}）分组清单 — ${setSummaries.join('；')}`)
        }
      }
    } catch {
      // Ignore Dexie read failure in constrained environments
    }
    const custom = buildLibraryCustomSummary(library)
    if (custom) parts.push(custom)
    return parts.join('\n')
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

    const priorMessages = [...messages.value]
    const userMsg: AiAssistantMessage = {
      id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      content: text,
      createdAt: nowStamp()
    }
    messages.value = [...messages.value, userMsg]
    syncActiveSessionToStorage()

    // On-demand skill loading: ONLY inject formula add/delete/rename skill prompts & library inventory when triggered
    const runStart = performance.now()
    const depth = effectiveThinkingDepth.value
    const activeModelLabel = smartStore.aiConfig.model || 'AI'
    const triggeredSkills = resolveTriggeredAiSkills(text, priorMessages)
    const needsInventory = triggeredSkills.some((id) => AI_ASSISTANT_SKILLS[id]?.needsLibraryInventory)

    const initialSteps: AiRunStep[] = [
      {
        id: 'route',
        verbZh: '意图路由',
        verbEn: 'Routing',
        detailZh:
          triggeredSkills.length > 0
            ? `按需加载 ${triggeredSkills.map((id) => AI_ASSISTANT_SKILLS[id].nameZh).join(' / ')}`
            : '普通魔方问答 · 零技能提示词干扰',
        detailEn:
          triggeredSkills.length > 0
            ? `Loading ${triggeredSkills.map((id) => AI_ASSISTANT_SKILLS[id].nameEn).join(' / ')}`
            : 'Direct cubing Q&A · zero skill overhead',
        badgeZh: triggeredSkills.length > 0 ? 'Skill' : '纯净',
        badgeEn: triggeredSkills.length > 0 ? 'Skill' : 'Clean',
        status: 'active',
        startedAt: runStart
      },
      {
        id: 'think',
        verbZh: depth !== 'off' ? '深度推理' : '连接模型',
        verbEn: depth !== 'off' ? 'Reasoning' : 'Connecting',
        detailZh: `${activeModelLabel}${depth !== 'off' ? ` · 思考深度 ${depth}` : ' · 极速直出'}`,
        detailEn: `${activeModelLabel}${depth !== 'off' ? ` · ${depth} effort` : ' · direct mode'}`,
        badgeZh: '模型',
        badgeEn: 'Model',
        status: 'pending'
      },
      {
        id: 'stream',
        verbZh: '生成回复',
        verbEn: 'Drafting',
        detailZh: '流式整理魔方教练解答',
        detailEn: 'Streaming coaching response',
        badgeZh: '对话',
        badgeEn: 'Reply',
        status: 'pending'
      }
    ]
    if (triggeredSkills.length > 0) {
      initialSteps.push({
        id: 'library',
        verbZh: '同步公式库',
        verbEn: 'Updating',
        detailZh: '校验并执行公式库变更操作',
        detailEn: 'Validating & applying library actions',
        badgeZh: '公式库',
        badgeEn: 'Library',
        status: 'pending'
      })
    }
    activeRun.value = {
      prompt: text,
      startedAt: runStart,
      steps: initialSteps
    }

    const patchRunStep = (id: AiRunStep['id'], patch: Partial<AiRunStep>) => {
      if (!activeRun.value) return
      activeRun.value = {
        ...activeRun.value,
        steps: activeRun.value.steps.map((s) => (s.id === id ? { ...s, ...patch } : s))
      }
    }

    const allModesSummary = needsInventory
      ? await buildAllModesContextSummary(triggeredSkills.includes('formula-rename'))
      : undefined
    const builtPrompt = buildAiAssistantPromptWithSkills({
      locale: settings.locale,
      activeMode: modeStore.currentMode,
      existingModules: library.modules,
      libraryInventorySummary: allModesSummary,
      triggeredSkills
    })
    const coreTokens = estimateTextTokens(builtPrompt.corePrompt)
    const skillTokens = builtPrompt.skillPrompt ? estimateTextTokens(builtPrompt.skillPrompt) : 0
    const sysTokens = coreTokens + skillTokens
    lastSystemPromptTokens.value = coreTokens
    lastSkillPromptTokens.value = skillTokens
    lastLoadedSkills.value = [...builtPrompt.loadedSkills]

    // Auto-compress older turns cleanly whenever total context exceeds the 512k default window
    compressContextIfNeeded(sysTokens, false)

    const systemPrompt = compressedSummary.value
      ? `${builtPrompt.systemPrompt}\n\n[已压缩历史对话摘要]\n${compressedSummary.value}`
      : builtPrompt.systemPrompt

    const activeSlice = messages.value.slice(Math.max(0, compressedUpToIndex.value))
    const historyTurns: AiChatTurn[] = []
    for (const m of activeSlice) {
      const content = m.content.trim()
      if (!content) continue
      const prev = historyTurns[historyTurns.length - 1]
      if (prev && prev.role === m.role) {
        prev.content = `${prev.content}\n\n${content}`
      } else {
        historyTurns.push({ role: m.role, content })
      }
    }

    const routeDoneAt = performance.now()
    patchRunStep('route', { status: 'done', durationMs: Math.max(10, Math.round(routeDoneAt - runStart)) })
    patchRunStep('think', { status: 'active', startedAt: routeDoneAt })

    const requestId = `chat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    activeRequestId = requestId
    busy.value = true
    streamingText.value = ''
    streamingReasoning.value = ''
    const t0 = performance.now()
    let streamPhaseStarted = false

    const unsubscribe = platformBridge.onAiStreamChunk?.((ev) => {
      if (ev.requestId !== requestId) return
      if (ev.deltaReasoning) streamingReasoning.value += ev.deltaReasoning
      if (ev.deltaText) {
        streamingText.value += ev.deltaText
        if (!streamPhaseStarted) {
          streamPhaseStarted = true
          const now = performance.now()
          const thinkStep = activeRun.value?.steps.find((s) => s.id === 'think')
          patchRunStep('think', {
            status: 'done',
            durationMs: thinkStep?.startedAt ? Math.max(10, Math.round(now - thinkStep.startedAt)) : undefined
          })
          patchRunStep('stream', { status: 'active', startedAt: now })
        }
      }
    })

    try {
      const res = await platformBridge.runAiCompletion(systemPrompt, text, {
        requestId,
        thinkingDepthOverride: depth,
        messages: historyTurns,
        maxTokens: 4096
      })

      if (activeRequestId !== requestId) {
        return null
      }

      if (!res.ok || !res.content) {
        const failAt = performance.now()
        if (activeRun.value) {
          activeRun.value = {
            ...activeRun.value,
            finishedAt: failAt,
            steps: activeRun.value.steps.map((s) =>
              s.status === 'active'
                ? { ...s, status: 'error', durationMs: s.startedAt ? Math.max(10, Math.round(failAt - s.startedAt)) : undefined }
                : s
            )
          }
        }
        error.value =
          res.error ||
          (isEn
            ? 'AI Assistant request failed. Please check network, model, and API key.'
            : 'AI 助手回复失败，请检查网络、模型名称与 API Key。')
        return null
      }

      const streamDoneAt = performance.now()
      const thinkStep = activeRun.value?.steps.find((s) => s.id === 'think')
      if (thinkStep && thinkStep.status !== 'done') {
        patchRunStep('think', {
          status: 'done',
          durationMs: thinkStep.startedAt ? Math.max(10, Math.round(streamDoneAt - thinkStep.startedAt)) : Math.max(10, Math.round(streamDoneAt - t0))
        })
      }
      const streamStep = activeRun.value?.steps.find((s) => s.id === 'stream')
      patchRunStep('stream', {
        status: 'done',
        durationMs: streamStep?.startedAt ? Math.max(10, Math.round(streamDoneAt - streamStep.startedAt)) : Math.max(10, Math.round(streamDoneAt - t0))
      })

      const parsed = parseAiAssistantReply(res.content, modeStore.currentMode)
      let resolvedProposals = parsed.proposals
      let resolvedDeletes = parsed.deleteProposals
      let resolvedRenames = parsed.renameProposals

      const hasLibraryActions =
        resolvedProposals.length > 0 || resolvedDeletes.length > 0 || resolvedRenames.length > 0
      const libStart = performance.now()
      if (hasLibraryActions || activeRun.value?.steps.some((s) => s.id === 'library')) {
        if (activeRun.value && !activeRun.value.steps.some((s) => s.id === 'library')) {
          activeRun.value = {
            ...activeRun.value,
            steps: [
              ...activeRun.value.steps,
              {
                id: 'library',
                verbZh: '同步公式库',
                verbEn: 'Updating',
                detailZh: '执行公式库变更操作',
                detailEn: 'Applying library actions',
                badgeZh: '公式库',
                badgeEn: 'Library',
                status: 'active',
                startedAt: libStart
              }
            ]
          }
        } else {
          patchRunStep('library', { status: 'active', startedAt: libStart })
        }
      }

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

      if (resolvedRenames.length > 0 && autoAddFormulas.value && parsed.autoRenameRequested) {
        const appliedRenames: AiRenameProposal[] = []
        for (const ren of resolvedRenames) {
          appliedRenames.push(await applySingleRenameProposal(ren, library))
        }
        resolvedRenames = appliedRenames
      }

      const doneAt = performance.now()
      if (activeRun.value?.steps.some((s) => s.id === 'library')) {
        const addOk = resolvedProposals.filter((p) => p.status === 'added').length
        const delOk = resolvedDeletes.filter((d) => d.status === 'deleted').length
        const renOk = resolvedRenames.filter((r) => r.status === 'renamed').length
        const partsZh: string[] = []
        const partsEn: string[] = []
        if (addOk > 0) {
          partsZh.push(`新增 ${addOk} 条`)
          partsEn.push(`added ${addOk}`)
        }
        if (renOk > 0) {
          partsZh.push(`重命名 ${renOk} 项`)
          partsEn.push(`renamed ${renOk}`)
        }
        if (delOk > 0) {
          partsZh.push(`删除 ${delOk} 项`)
          partsEn.push(`deleted ${delOk}`)
        }
        patchRunStep('library', {
          status: 'done',
          durationMs: Math.max(10, Math.round(doneAt - libStart)),
          detailZh: partsZh.length > 0 ? `已完成：${partsZh.join('、')}` : '已完成检查，无需变更',
          detailEn: partsEn.length > 0 ? `Applied: ${partsEn.join(', ')}` : 'Verified, no changes needed'
        })
      }
      if (activeRun.value) {
        activeRun.value = { ...activeRun.value, finishedAt: doneAt }
      }

      const latencyMs = Math.max(1, res.latencyMs ?? Math.round(performance.now() - t0))
      const reasoningFinal = res.reasoningContent || streamingReasoning.value.trim() || undefined

      // Use real gateway usage if provided; otherwise compute accurate local token & prefix-cache estimate
      let usage: AiTokenUsage
      if (res.usage && (res.usage.promptTokens > 0 || res.usage.completionTokens > 0)) {
        usage = res.usage
      } else {
        const priorPrefixTokens =
          sysTokens +
          historyTurns.slice(0, -1).reduce((acc, t) => acc + estimateTextTokens(t.content), 0)
        const freshTurnTokens = estimateTextTokens(text)
        const promptTokens = priorPrefixTokens + freshTurnTokens
        const completionTokens = estimateTextTokens(res.content) + (reasoningFinal ? estimateTextTokens(reasoningFinal) : 0)
        // Multi-turn calls reuse the system prompt + prior messages prefix when prompt caching is active
        const cachedTokens = historyTurns.length > 1 ? priorPrefixTokens : 0
        usage = {
          promptTokens,
          completionTokens,
          totalTokens: promptTokens + completionTokens,
          cachedTokens,
          reasoningTokens: reasoningFinal ? estimateTextTokens(reasoningFinal) : undefined,
          estimated: true
        }
      }

      const tokPerSec =
        latencyMs > 0 && usage.completionTokens > 0
          ? Math.round((usage.completionTokens / (latencyMs / 1000)) * 10) / 10
          : undefined

      const assistantMsg: AiAssistantMessage = {
        id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'assistant',
        content: parsed.displayText || res.content.trim(),
        reasoning: reasoningFinal,
        proposals: resolvedProposals.length > 0 ? resolvedProposals : undefined,
        deleteProposals: resolvedDeletes.length > 0 ? resolvedDeletes : undefined,
        renameProposals: resolvedRenames.length > 0 ? resolvedRenames : undefined,
        loadedSkills: builtPrompt.loadedSkills.length > 0 ? [...builtPrompt.loadedSkills] : undefined,
        createdAt: nowStamp(),
        model: res.model || smartStore.aiConfig.model,
        thinkingDepth: res.thinkingDepth ?? depth,
        latencyMs,
        usage,
        tokPerSec
      }
      messages.value = [...messages.value, assistantMsg]
      syncActiveSessionToStorage()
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
    sessions,
    activeSessionId,
    activeSession,
    messages,
    busy,
    streamingText,
    streamingReasoning,
    error,
    activeRun,
    autoAddFormulas,
    activeChannel,
    activeChannelModels,
    fetchingModels,
    fetchModelsError,
    availableThinkingOptions,
    isGatewayProvidedDepth,
    effectiveThinkingDepth,
    contextTelemetry,
    lastLoadedSkills,
    compressionCount,
    compressedSummary,
    hasHistory,
    openModal,
    closeModal,
    setAutoAddFormulas,
    setThinkingDepth,
    switchChannel,
    switchModel,
    fetchActiveChannelModels,
    createNewSession,
    selectSession,
    deleteSession,
    clearAllSessions,
    compressContextNow,
    clearHistory,
    cancelActiveRequest,
    addProposalToLibrary,
    deleteProposalFromLibrary,
    renameProposalInLibrary,
    sendMessage
  }
})
