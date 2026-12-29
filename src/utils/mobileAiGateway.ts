import { CapacitorHttp } from '@capacitor/core'
import { extractGatewayThinkingLevels } from '@/core/aiSolveAnalyzer'
import { NativeAiBridge } from '@/utils/androidNativePlugins'
import { isAndroidNative, isCapacitorNative } from '@/utils/mobileEnv'
import type {
  AiApiProtocol,
  AiChannelPublicConfig,
  AiChannelSavePayload,
  AiChatTurn,
  AiFetchedModelItem,
  AiFetchModelsResult,
  AiGatewayPublicConfig,
  AiGatewaySavePayload,
  AiGatewayTestResult,
  AiLlmCompletionOptions,
  AiLlmCompletionResult,
  AiStreamChunkEvent,
  AiThinkingDepth,
  AiVoiceRecognitionResult,
  AiVoiceSttConfig,
  AiVoiceSttSavePayload
} from '@/types/domain'

const STORAGE_KEY = 'sumo-ai-gateway-v2'
const VOICE_STT_STORAGE_KEY = 'sumo-ai-voice-stt-v1'
const VALID_DEPTHS: readonly AiThinkingDepth[] = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh']

interface LocalStoredKey {
  id: string
  label: string
  secret: string
  encryptedSecret?: string
}

interface LocalStoredChannel {
  id: string
  name: string
  presetId: string
  protocol: AiApiProtocol
  baseUrl: string
  model: string
  thinkingDepth: AiThinkingDepth
  supportedThinkingLevels?: AiThinkingDepth[]
  keys: LocalStoredKey[]
  activeKeyId: string | null
}

interface LocalStoredGateway {
  enabled: boolean
  pauseThresholdMode: 'auto' | 'manual'
  customPauseThresholdMs: number
  activeChannelId: string
  channels: LocalStoredChannel[]
}

const activeAbortMap = new Map<string, AbortController>()
const localStreamListeners = new Set<(event: AiStreamChunkEvent) => void>()
let androidKeysHydrated = false

export function onLocalAiStreamChunk(listener: (event: AiStreamChunkEvent) => void): () => void {
  localStreamListeners.add(listener)
  return () => {
    localStreamListeners.delete(listener)
  }
}

function emitLocalStreamChunk(event: AiStreamChunkEvent): void {
  for (const fn of localStreamListeners) {
    try {
      fn(event)
    } catch {
      // Isolate listener errors
    }
  }
}

function normalizeDepth(val: unknown): AiThinkingDepth {
  return VALID_DEPTHS.includes(val as AiThinkingDepth) ? (val as AiThinkingDepth) : 'off'
}

function normalizeDepthList(list: unknown): AiThinkingDepth[] | undefined {
  if (!Array.isArray(list) || list.length === 0) return undefined
  const set = new Set<AiThinkingDepth>()
  for (const item of list) {
    if (VALID_DEPTHS.includes(item as AiThinkingDepth)) {
      set.add(item as AiThinkingDepth)
    }
  }
  if (set.size === 0) return undefined
  return VALID_DEPTHS.filter((d) => set.has(d))
}

function maskKey(key: string): string {
  if (!key) return ''
  if (key.length <= 8) return '••••••••'
  return `${key.slice(0, 4)}••••${key.slice(-4)}`
}

function defaultChannelName(presetId: string, idx = 1): string {
  if (presetId === 'deepseek') return 'DeepSeek'
  return `自定义渠道 ${idx}`
}

function createDefaultGateway(): LocalStoredGateway {
  return {
    enabled: false,
    pauseThresholdMode: 'auto',
    customPauseThresholdMs: 400,
    activeChannelId: 'ch-default',
    channels: [
      {
        id: 'ch-default',
        name: 'DeepSeek',
        presetId: 'deepseek',
        protocol: 'openai-compat',
        baseUrl: 'https://api.deepseek.com/v1',
        model: 'deepseek-chat',
        thinkingDepth: 'off',
        keys: [],
        activeKeyId: null
      }
    ]
  }
}

let memoryStore: LocalStoredGateway | null = null

function normalizeGateway(raw: Partial<LocalStoredGateway> | null | undefined): LocalStoredGateway {
  const base = createDefaultGateway()
  if (!raw || !Array.isArray(raw.channels) || raw.channels.length === 0) {
    return base
  }
  const channels: LocalStoredChannel[] = raw.channels.map((ch, idx) => {
    const protocol: AiApiProtocol =
      ch.protocol === 'anthropic' || ch.protocol === 'ollama' ? ch.protocol : 'openai-compat'
    const keys: LocalStoredKey[] = Array.isArray(ch.keys)
      ? ch.keys
          .filter(
            (k) =>
              k &&
              typeof k.id === 'string' &&
              k.id.trim().length > 0 &&
              ((typeof k.secret === 'string' && k.secret.trim().length > 0) ||
                (typeof k.encryptedSecret === 'string' && k.encryptedSecret.trim().length > 0))
          )
          .map((k, kIdx) => ({
            id: k.id.trim(),
            label: typeof k.label === 'string' && k.label.trim() ? k.label.trim() : `Key #${kIdx + 1}`,
            secret: typeof k.secret === 'string' ? k.secret.trim() : '',
            encryptedSecret: typeof k.encryptedSecret === 'string' ? k.encryptedSecret.trim() : undefined
          }))
      : []
    const activeKeyId =
      ch.activeKeyId && keys.some((k) => k.id === ch.activeKeyId) ? ch.activeKeyId : keys[0]?.id ?? null
    return {
      id: typeof ch.id === 'string' && ch.id.trim() ? ch.id.trim() : `ch-${idx + 1}`,
      name:
        typeof ch.name === 'string' && ch.name.trim()
          ? ch.name.trim()
          : defaultChannelName(ch.presetId || 'custom', idx + 1),
      presetId: String(ch.presetId || 'custom'),
      protocol,
      baseUrl: String(ch.baseUrl || '').trim().replace(/\/+$/, ''),
      model: String(ch.model || '').trim(),
      thinkingDepth: normalizeDepth(ch.thinkingDepth),
      supportedThinkingLevels: normalizeDepthList(ch.supportedThinkingLevels),
      keys,
      activeKeyId
    }
  })
  const activeChannelId =
    raw.activeChannelId && channels.some((c) => c.id === raw.activeChannelId) ? raw.activeChannelId : channels[0].id
  return {
    enabled: Boolean(raw.enabled),
    pauseThresholdMode: raw.pauseThresholdMode === 'manual' ? 'manual' : 'auto',
    customPauseThresholdMs: Math.max(200, Math.min(1200, Math.round(Number(raw.customPauseThresholdMs) || 400))),
    activeChannelId,
    channels
  }
}

function readLocalGateway(): LocalStoredGateway {
  if (memoryStore) return memoryStore
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (raw) {
        memoryStore = normalizeGateway(JSON.parse(raw) as Partial<LocalStoredGateway>)
        return memoryStore
      }
    }
  } catch {
    // Ignore storage read error
  }
  memoryStore = createDefaultGateway()
  return memoryStore
}

function writeLocalGateway(next: LocalStoredGateway): void {
  memoryStore = next
  try {
    if (typeof localStorage !== 'undefined') {
      if (isAndroidNative()) {
        // Strip plaintext secrets when encrypted ciphertexts are ready; async Keystore pass encrypts any new keys
        const sanitized: LocalStoredGateway = {
          ...next,
          channels: next.channels.map((ch) => ({
            ...ch,
            keys: ch.keys.map((k) =>
              k.encryptedSecret ? { id: k.id, label: k.label, secret: '', encryptedSecret: k.encryptedSecret } : k
            )
          }))
        }
        localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitized))
      } else {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      }
    }
  } catch {
    // Ignore quota/storage errors
  }
}

export async function hydrateAndroidKeystoreSecrets(): Promise<void> {
  if (!isAndroidNative() || androidKeysHydrated) return
  androidKeysHydrated = true
  const cfg = readLocalGateway()
  let needsResave = false
  for (const ch of cfg.channels) {
    for (const key of ch.keys) {
      if (key.encryptedSecret && !key.secret) {
        try {
          const res = await NativeAiBridge.decryptSecret({ cipherBase64: key.encryptedSecret })
          if (res?.plainText) {
            key.secret = res.plainText
          }
        } catch {
          // Keep existing state if keystore temporarily unavailable
        }
      } else if (key.secret && !key.encryptedSecret) {
        // Auto-migrate legacy plaintext key into Android Keystore AES-256-GCM
        try {
          const res = await NativeAiBridge.encryptSecret({ plainText: key.secret })
          if (res?.cipherBase64) {
            key.encryptedSecret = res.cipherBase64
            needsResave = true
          }
        } catch {
          // Ignore encryption error on non-supported emulator
        }
      }
    }
  }
  if (needsResave) {
    writeLocalGateway(cfg)
  }
}

export async function persistAndroidKeystoreSecrets(): Promise<void> {
  if (!isAndroidNative()) return
  const cfg = readLocalGateway()
  let changed = false
  for (const ch of cfg.channels) {
    for (const key of ch.keys) {
      if (key.secret) {
        try {
          const res = await NativeAiBridge.encryptSecret({ plainText: key.secret })
          if (res?.cipherBase64) {
            key.encryptedSecret = res.cipherBase64
            changed = true
          }
        } catch {
          // Fallback to existing storage if keystore unavailable
        }
      }
    }
  }
  if (changed) {
    writeLocalGateway(cfg)
  }
}

export function resetLocalAiGatewayForTests(): void {
  memoryStore = null
  voiceSttMemory = null
  androidKeysHydrated = false
  localStreamListeners.clear()
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(STORAGE_KEY)
      localStorage.removeItem(VOICE_STT_STORAGE_KEY)
    }
  } catch {
    // Ignore
  }
}

function toPublicChannel(ch: LocalStoredChannel): AiChannelPublicConfig {
  const keys = ch.keys.map((k) => ({
    id: k.id,
    label: k.label,
    maskedKey: k.secret ? maskKey(k.secret) : k.encryptedSecret ? '••••••••' : ''
  }))
  const activeKeyId = ch.activeKeyId && keys.some((k) => k.id === ch.activeKeyId) ? ch.activeKeyId : keys[0]?.id ?? null
  const activeKeyObj = keys.find((k) => k.id === activeKeyId)
  return {
    id: ch.id,
    name: ch.name,
    presetId: ch.presetId,
    protocol: ch.protocol,
    baseUrl: ch.baseUrl,
    model: ch.model,
    thinkingDepth: ch.thinkingDepth,
    supportedThinkingLevels: ch.supportedThinkingLevels,
    keys,
    activeKeyId,
    hasApiKey: Boolean(activeKeyObj?.maskedKey),
    maskedApiKey: activeKeyObj?.maskedKey ?? ''
  }
}

export function getLocalAiConfig(): AiGatewayPublicConfig {
  const cfg = readLocalGateway()
  const publicChannels = cfg.channels.map(toPublicChannel)
  const active = publicChannels.find((c) => c.id === cfg.activeChannelId) ?? publicChannels[0]
  return {
    enabled: cfg.enabled,
    presetId: active.presetId,
    protocol: active.protocol,
    baseUrl: active.baseUrl,
    model: active.model,
    thinkingDepth: active.thinkingDepth,
    supportedThinkingLevels: active.supportedThinkingLevels,
    pauseThresholdMode: cfg.pauseThresholdMode,
    customPauseThresholdMs: cfg.customPauseThresholdMs,
    hasApiKey: active.hasApiKey,
    maskedApiKey: active.maskedApiKey,
    activeChannelId: active.id,
    channels: publicChannels
  }
}

function mergeLocalChannel(
  incoming: AiChannelSavePayload,
  prevChannel: LocalStoredChannel | undefined,
  idx: number
): LocalStoredChannel {
  const protocol: AiApiProtocol =
    incoming.protocol === 'anthropic' || incoming.protocol === 'ollama' ? incoming.protocol : 'openai-compat'
  const prevKeys = new Map<string, LocalStoredKey>((prevChannel?.keys ?? []).map((k) => [k.id, k]))

  let nextKeys: LocalStoredKey[] = []
  if (Array.isArray(incoming.keys)) {
    for (let i = 0; i < incoming.keys.length; i++) {
      const item = incoming.keys[i]
      if (!item || typeof item.id !== 'string' || !item.id.trim()) continue
      const id = item.id.trim()
      const label = typeof item.label === 'string' && item.label.trim() ? item.label.trim() : `Key #${i + 1}`
      const plain = typeof item.apiKey === 'string' ? item.apiKey.trim() : ''
      if (plain.length > 0) {
        nextKeys.push({ id, label, secret: plain })
      } else {
        const existing = prevKeys.get(id)
        if (existing) {
          nextKeys.push({
            id,
            label,
            secret: existing.secret,
            encryptedSecret: existing.encryptedSecret
          })
        }
      }
    }
  } else {
    nextKeys = [...(prevChannel?.keys ?? [])]
  }

  if (incoming.clearApiKey) {
    nextKeys = []
  } else if (typeof incoming.apiKey === 'string' && incoming.apiKey.trim().length > 0) {
    const newId = `key-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    const label =
      typeof incoming.apiKeyLabel === 'string' && incoming.apiKeyLabel.trim()
        ? incoming.apiKeyLabel.trim()
        : `Key #${nextKeys.length + 1}`
    nextKeys.push({ id: newId, label, secret: incoming.apiKey.trim() })
    incoming.activeKeyId = newId
  }

  const activeKeyId =
    incoming.activeKeyId && nextKeys.some((k) => k.id === incoming.activeKeyId)
      ? incoming.activeKeyId
      : nextKeys[0]?.id ?? null

  return {
    id: incoming.id.trim() || `ch-${idx + 1}`,
    name: incoming.name?.trim() || defaultChannelName(incoming.presetId || 'custom', idx + 1),
    presetId: String(incoming.presetId || 'custom'),
    protocol,
    baseUrl: String(incoming.baseUrl || '').trim().replace(/\/+$/, ''),
    model: String(incoming.model || '').trim(),
    thinkingDepth: normalizeDepth(incoming.thinkingDepth),
    supportedThinkingLevels:
      incoming.supportedThinkingLevels !== undefined
        ? normalizeDepthList(incoming.supportedThinkingLevels)
        : prevChannel?.supportedThinkingLevels,
    keys: nextKeys,
    activeKeyId
  }
}

export function saveLocalAiConfig(payload: AiGatewaySavePayload): AiGatewayPublicConfig {
  const prev = readLocalGateway()
  const prevMap = new Map<string, LocalStoredChannel>(prev.channels.map((c) => [c.id, c]))

  let nextChannels: LocalStoredChannel[]
  let nextActiveId: string

  if (Array.isArray(payload.channels) && payload.channels.length > 0) {
    nextChannels = payload.channels.map((ch, idx) => mergeLocalChannel(ch, prevMap.get(ch.id), idx))
    nextActiveId =
      payload.activeChannelId && nextChannels.some((c) => c.id === payload.activeChannelId)
        ? payload.activeChannelId
        : nextChannels[0].id
  } else {
    const activePrev = prevMap.get(prev.activeChannelId) ?? prev.channels[0]
    const updatedActive = mergeLocalChannel(
      {
        id: activePrev.id,
        name: activePrev.name,
        presetId: String(payload.presetId || activePrev.presetId),
        protocol: payload.protocol,
        baseUrl: payload.baseUrl,
        model: payload.model,
        thinkingDepth: payload.thinkingDepth,
        keys: activePrev.keys.map((k) => ({ id: k.id, label: k.label })),
        activeKeyId: activePrev.activeKeyId,
        apiKey: payload.apiKey,
        clearApiKey: payload.clearApiKey
      },
      activePrev,
      0
    )
    nextChannels = prev.channels.map((c) => (c.id === activePrev.id ? updatedActive : c))
    nextActiveId = updatedActive.id
  }

  writeLocalGateway({
    enabled: Boolean(payload.enabled),
    pauseThresholdMode: payload.pauseThresholdMode === 'manual' ? 'manual' : 'auto',
    customPauseThresholdMs: Math.max(200, Math.min(1200, Math.round(Number(payload.customPauseThresholdMs) || 400))),
    activeChannelId: nextActiveId,
    channels: nextChannels
  })
  return getLocalAiConfig()
}

function isLocalOrPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase()
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1') return true
  if (h.startsWith('192.168.') || h.startsWith('10.')) return true
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(h)) return true
  return false
}

function validateEndpointUrl(rawUrl: string): { ok: true; normalized: string } | { ok: false; error: string } {
  const trimmed = rawUrl.trim().replace(/\/+$/, '')
  if (!trimmed) return { ok: false, error: '请填写模型接口 Base URL' }
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === 'https:') {
      return { ok: true, normalized: trimmed }
    }
    if (parsed.protocol === 'http:' && isLocalOrPrivateHost(parsed.hostname)) {
      return { ok: true, normalized: trimmed }
    }
    return { ok: false, error: '远程接口必须使用 HTTPS 协议（仅本机 / 局域网 Ollama 允许 HTTP）' }
  } catch {
    return { ok: false, error: 'Base URL 格式无效，请填写以 https:// 或 http://127.0.0.1 开头的完整地址' }
  }
}

function buildModelsEndpoint(baseUrl: string): string {
  const clean = baseUrl.replace(/\/+$/, '').replace(/\/(chat\/completions|messages)$/, '')
  return clean.endsWith('/models') ? clean : `${clean}/models`
}

function buildCompletionEndpoint(protocol: AiApiProtocol, baseUrl: string): string {
  const clean = baseUrl.replace(/\/+$/, '')
  if (protocol === 'anthropic') {
    return clean.endsWith('/messages') ? clean : `${clean}/messages`
  }
  return clean.endsWith('/chat/completions') ? clean : `${clean}/chat/completions`
}

function resolveChannelAndSecret(override?: Partial<AiGatewaySavePayload>): {
  channel: LocalStoredChannel
  secret: string
} {
  const cfg = readLocalGateway()
  const channel =
    (override?.channelId ? cfg.channels.find((c) => c.id === override.channelId) : undefined) ??
    cfg.channels.find((c) => c.id === cfg.activeChannelId) ??
    cfg.channels[0]
  if (override?.apiKey && override.apiKey.trim().length > 0) {
    return { channel, secret: override.apiKey.trim() }
  }
  const keyObj =
    (override?.keyId ? channel.keys.find((k) => k.id === override.keyId) : undefined) ??
    (channel.activeKeyId ? channel.keys.find((k) => k.id === channel.activeKeyId) : undefined) ??
    channel.keys[0]
  return { channel, secret: keyObj?.secret ?? '' }
}

interface HttpResult {
  status: number
  ok: boolean
  text: string
  streamed?: boolean
  cancelled?: boolean
}

function parseSingleSseDeltaLine(
  protocol: AiApiProtocol,
  payload: string
): { deltaText: string; deltaReasoning: string; done: boolean } {
  if (!payload || payload === '[DONE]') {
    return { deltaText: '', deltaReasoning: '', done: true }
  }
  try {
    const json = JSON.parse(payload) as Record<string, unknown>
    if (protocol === 'anthropic') {
      if (json.type === 'message_stop') return { deltaText: '', deltaReasoning: '', done: true }
      if (json.type === 'content_block_delta' && json.delta && typeof json.delta === 'object') {
        const d = json.delta as Record<string, unknown>
        return {
          deltaText: typeof d.text === 'string' ? d.text : '',
          deltaReasoning: typeof d.thinking === 'string' ? d.thinking : '',
          done: false
        }
      }
      return { deltaText: '', deltaReasoning: '', done: false }
    }
    const choices = Array.isArray(json.choices) ? json.choices : []
    const first = choices[0] as Record<string, unknown> | undefined
    const delta = (first?.delta ?? first?.message ?? {}) as Record<string, unknown>
    const deltaText = extractContentString(delta.content)
    const deltaReasoning =
      typeof delta.reasoning_content === 'string'
        ? delta.reasoning_content
        : typeof delta.reasoning === 'string'
          ? delta.reasoning
          : typeof delta.thinking === 'string'
            ? delta.thinking
            : ''
    return { deltaText, deltaReasoning, done: Boolean(first?.finish_reason) }
  } catch {
    return { deltaText: '', deltaReasoning: '', done: false }
  }
}

async function performGatewayHttp(params: {
  url: string
  method: 'GET' | 'POST'
  headers: Record<string, string>
  body?: Record<string, unknown>
  timeoutMs: number
  requestId?: string
  stream?: boolean
  protocol?: AiApiProtocol
}): Promise<HttpResult> {
  if (isAndroidNative() && params.stream && params.requestId) {
    const reqId = params.requestId
    const proto = params.protocol ?? 'openai-compat'
    let rawTextAcc = ''
    let listenerHandle: { remove: () => Promise<void> } | null = null
    try {
      listenerHandle = await NativeAiBridge.addListener('aiStreamLine', (ev) => {
        if (ev.requestId !== reqId) return
        const line = (ev.line || '').trim()
        const payload = line.startsWith('data:') ? line.slice(5).trim() : line
        const chunk = parseSingleSseDeltaLine(proto, payload)
        if (chunk.deltaReasoning) {
          emitLocalStreamChunk({ requestId: reqId, deltaReasoning: chunk.deltaReasoning })
        }
        if (chunk.deltaText) {
          rawTextAcc += chunk.deltaText
          const openIdx = rawTextAcc.lastIndexOf('<think>')
          const closeIdx = rawTextAcc.lastIndexOf('</think>')
          const clean = chunk.deltaText.replace(/<\/?think>/gi, '')
          if (clean) {
            if (openIdx > closeIdx) {
              emitLocalStreamChunk({ requestId: reqId, deltaReasoning: clean })
            } else {
              emitLocalStreamChunk({ requestId: reqId, deltaText: clean })
            }
          }
        }
      })
      const nativeRes = await NativeAiBridge.streamRequest({
        requestId: reqId,
        url: params.url,
        method: params.method,
        headers: params.headers,
        body: params.body ? JSON.stringify(params.body) : undefined,
        timeoutMs: params.timeoutMs,
        stream: true
      })
      emitLocalStreamChunk({ requestId: reqId, done: true })
      return {
        status: nativeRes.status,
        ok: nativeRes.ok,
        text: nativeRes.text,
        streamed: nativeRes.streamed,
        cancelled: nativeRes.cancelled
      }
    } catch {
      // Fallback to CapacitorHttp if custom native plugin isn't registered in current runtime
    } finally {
      if (listenerHandle) {
        await listenerHandle.remove().catch(() => {})
      }
    }
  }

  if (isCapacitorNative()) {
    // Native Android/iOS HTTP bypasses WebView CORS & CSP cleanly
    const res = await CapacitorHttp.request({
      url: params.url,
      method: params.method,
      headers: params.headers,
      data: params.body,
      connectTimeout: Math.min(20000, params.timeoutMs),
      readTimeout: params.timeoutMs
    })
    const text = typeof res.data === 'string' ? res.data : JSON.stringify(res.data ?? '')
    return {
      status: res.status,
      ok: res.status >= 200 && res.status < 300,
      text
    }
  }

  const controller = new AbortController()
  if (params.requestId) {
    activeAbortMap.set(params.requestId, controller)
  }
  const timer = setTimeout(() => controller.abort(), params.timeoutMs)
  try {
    const res = await fetch(params.url, {
      method: params.method,
      headers: params.headers,
      body: params.body ? JSON.stringify(params.body) : undefined,
      signal: controller.signal
    })
    const text = await res.text()
    return { status: res.status, ok: res.ok, text }
  } finally {
    clearTimeout(timer)
    if (params.requestId) {
      activeAbortMap.delete(params.requestId)
    }
  }
}

export async function fetchLocalAiModels(override?: Partial<AiGatewaySavePayload>): Promise<AiFetchModelsResult> {
  await hydrateAndroidKeystoreSecrets()
  const { channel, secret } = resolveChannelAndSecret(override)
  const protocol = (override?.protocol ?? channel.protocol) as AiApiProtocol
  const baseUrl = String(override?.baseUrl ?? channel.baseUrl)
  const urlCheck = validateEndpointUrl(baseUrl)
  if (!urlCheck.ok) {
    return { ok: false, models: [], error: urlCheck.error }
  }
  if (protocol !== 'ollama' && !secret.trim()) {
    return { ok: false, models: [], error: '拉取远程网关模型列表需先填写 API Key' }
  }

  const headers: Record<string, string> = { Accept: 'application/json' }
  if (protocol === 'anthropic') {
    headers['x-api-key'] = secret.trim()
    headers['anthropic-version'] = '2023-06-01'
  } else if (secret.trim()) {
    headers.Authorization = `Bearer ${secret.trim()}`
  }

  try {
    const endpoint = buildModelsEndpoint(urlCheck.normalized)
    let res = await performGatewayHttp({
      url: endpoint,
      method: 'GET',
      headers,
      timeoutMs: 15000
    })

    if (!res.ok && protocol === 'ollama') {
      const origin = new URL(urlCheck.normalized).origin
      res = await performGatewayHttp({
        url: `${origin}/api/tags`,
        method: 'GET',
        headers: { Accept: 'application/json' },
        timeoutMs: 15000
      })
    }

    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        return { ok: false, models: [], error: `鉴权失败 (${res.status})：请检查 API Key 是否正确` }
      }
      if (res.status === 404) {
        return { ok: false, models: [], error: '该网关未开放 /models 模型列表接口，请手动输入模型名称' }
      }
      return { ok: false, models: [], error: `拉取模型失败 (${res.status})：${res.text.slice(0, 140)}` }
    }

    const json = JSON.parse(res.text) as Record<string, unknown>
    const items: AiFetchedModelItem[] = []
    const seen = new Set<string>()

    if (Array.isArray(json.data)) {
      for (const entry of json.data) {
        if (!entry || typeof entry !== 'object') continue
        const rec = entry as Record<string, unknown>
        const id = typeof rec.id === 'string' ? rec.id.trim() : ''
        if (!id || seen.has(id)) continue
        seen.add(id)
        items.push({
          id,
          label: typeof rec.display_name === 'string' && rec.display_name.trim() ? rec.display_name.trim() : undefined,
          ownedBy: typeof rec.owned_by === 'string' ? rec.owned_by : undefined,
          thinkingLevels: extractGatewayThinkingLevels(rec)
        })
      }
    }

    if (Array.isArray(json.models)) {
      for (const entry of json.models) {
        if (!entry || typeof entry !== 'object') continue
        const rec = entry as Record<string, unknown>
        const id =
          typeof rec.name === 'string'
            ? rec.name.trim()
            : typeof rec.model === 'string'
              ? rec.model.trim()
              : ''
        if (!id || seen.has(id)) continue
        seen.add(id)
        items.push({
          id,
          thinkingLevels: extractGatewayThinkingLevels(rec)
        })
      }
    }

    items.sort((a, b) => a.id.localeCompare(b.id))
    if (items.length === 0) {
      return { ok: false, models: [], error: '网关返回了空模型列表，请检查权限或手动输入模型名' }
    }
    return { ok: true, models: items }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (/abort|timeout/i.test(msg)) {
      return { ok: false, models: [], error: '拉取模型列表超时，请检查网络连接' }
    }
    return { ok: false, models: [], error: `拉取模型列表失败：${msg}` }
  }
}

function buildThinkingBody(params: {
  protocol: AiApiProtocol
  model: string
  systemPrompt: string
  userPrompt: string
  messages?: AiChatTurn[]
  thinkingDepth: AiThinkingDepth
  maxTokens: number
  includeThinkingParams: boolean
  stream?: boolean
}): Record<string, unknown> {
  const depth = params.includeThinkingParams ? params.thinkingDepth : 'off'
  const conversationTurns: AiChatTurn[] =
    Array.isArray(params.messages) && params.messages.length > 0
      ? params.messages
      : [{ role: 'user', content: params.userPrompt }]

  if (params.protocol === 'anthropic') {
    if (depth !== 'off') {
      const budgetMap: Record<Exclude<AiThinkingDepth, 'off'>, number> = {
        minimal: 512,
        low: 1024,
        medium: 4096,
        high: 8192,
        xhigh: 16384
      }
      const budget = budgetMap[depth]
      const body: Record<string, unknown> = {
        model: params.model,
        max_tokens: budget + Math.max(1200, params.maxTokens),
        thinking: { type: 'enabled', budget_tokens: budget },
        system: params.systemPrompt,
        messages: conversationTurns.map((m) => ({ role: m.role, content: m.content }))
      }
      if (params.stream) body.stream = true
      return body
    }
    const body: Record<string, unknown> = {
      model: params.model,
      max_tokens: params.maxTokens,
      temperature: 0.25,
      system: params.systemPrompt,
      messages: conversationTurns.map((m) => ({ role: m.role, content: m.content }))
    }
    if (params.stream) body.stream = true
    return body
  }

  const maxTokensByDepth: Record<AiThinkingDepth, number> = {
    off: params.maxTokens,
    minimal: Math.max(1200, params.maxTokens),
    low: Math.max(1600, params.maxTokens),
    medium: Math.max(2600, params.maxTokens),
    high: Math.max(3800, params.maxTokens),
    xhigh: Math.max(5200, params.maxTokens)
  }
  const body: Record<string, unknown> = {
    model: params.model,
    max_tokens: maxTokensByDepth[depth],
    messages: [
      { role: 'system', content: params.systemPrompt },
      ...conversationTurns.map((m) => ({ role: m.role, content: m.content }))
    ]
  }
  if (params.stream) {
    body.stream = true
  }
  if (depth === 'off') {
    body.temperature = 0.25
  } else if (params.protocol === 'ollama') {
    body.think = true
  } else {
    body.reasoning_effort = depth
  }
  return body
}

function splitThinkTags(rawText: string): { content: string; reasoning?: string } {
  const match = rawText.match(/<think>([\s\S]*?)<\/think>/i)
  if (!match) return { content: rawText.trim() }
  const reasoning = match[1].trim()
  const content = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
  return { content, reasoning: reasoning || undefined }
}

function extractContentString(raw: unknown): string {
  if (typeof raw === 'string') return raw
  if (Array.isArray(raw)) {
    const parts: string[] = []
    for (const item of raw) {
      if (typeof item === 'string') {
        parts.push(item)
      } else if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>
        if (typeof rec.text === 'string') parts.push(rec.text)
        else if (typeof rec.content === 'string') parts.push(rec.content)
      }
    }
    return parts.join('')
  }
  return ''
}

function parseSseFallbackText(rawText: string): { content: string; reasoningContent: string } {
  const contentParts: string[] = []
  const reasonParts: string[] = []
  for (const line of rawText.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('data:')) continue
    const payload = trimmed.slice(5).trim()
    if (!payload || payload === '[DONE]') continue
    try {
      const json = JSON.parse(payload) as Record<string, unknown>
      const choices = Array.isArray(json.choices) ? json.choices : []
      const first = choices[0] as Record<string, unknown> | undefined
      const delta = (first?.delta ?? first?.message ?? {}) as Record<string, unknown>
      const dc = extractContentString(delta.content)
      if (dc) contentParts.push(dc)
      const dr =
        typeof delta.reasoning_content === 'string'
          ? delta.reasoning_content
          : typeof delta.reasoning === 'string'
            ? delta.reasoning
            : typeof delta.thinking === 'string'
              ? delta.thinking
              : ''
      if (dr) reasonParts.push(dr)
      if (json.type === 'content_block_delta' && json.delta && typeof json.delta === 'object') {
        const d = json.delta as Record<string, unknown>
        if (typeof d.text === 'string') contentParts.push(d.text)
        if (typeof d.thinking === 'string') reasonParts.push(d.thinking)
      }
    } catch {
      // Ignore malformed SSE lines
    }
  }
  const split = splitThinkTags(contentParts.join(''))
  return {
    content: split.content,
    reasoningContent: (reasonParts.join('').trim() || split.reasoning || '').trim()
  }
}

function parseCompletionText(protocol: AiApiProtocol, rawText: string): { content: string; reasoningContent: string } {
  const trimmed = rawText.trim()
  if (!trimmed) return { content: '', reasoningContent: '' }

  // Some third-party relays force SSE streaming even when stream=false
  if (trimmed.startsWith('data:') || trimmed.includes('\ndata:')) {
    const sseParsed = parseSseFallbackText(trimmed)
    if (sseParsed.content || sseParsed.reasoningContent) {
      return sseParsed
    }
  }

  let json: Record<string, unknown>
  try {
    json = JSON.parse(trimmed) as Record<string, unknown>
  } catch {
    const split = splitThinkTags(trimmed)
    return { content: split.content, reasoningContent: split.reasoning || '' }
  }

  if (protocol === 'anthropic' || (Array.isArray(json.content) && !Array.isArray(json.choices))) {
    const blocks = Array.isArray(json.content) ? json.content : []
    const textParts: string[] = []
    const thinkParts: string[] = []
    for (const b of blocks) {
      if (!b || typeof b !== 'object') continue
      const blk = b as Record<string, unknown>
      if (blk.type === 'thinking' && typeof blk.thinking === 'string') {
        thinkParts.push(blk.thinking)
      } else if (typeof blk.text === 'string') {
        textParts.push(blk.text)
      }
    }
    return { content: textParts.join('\n').trim(), reasoningContent: thinkParts.join('\n').trim() }
  }

  const choices = Array.isArray(json.choices) ? json.choices : []
  const first = choices[0] as Record<string, unknown> | undefined
  const msg = (first?.message ?? first?.delta ?? json.message ?? {}) as Record<string, unknown>

  const rawContent =
    extractContentString(msg.content) ||
    (typeof first?.text === 'string' ? first.text : '') ||
    (typeof json.output_text === 'string' ? json.output_text : '') ||
    (typeof json.response === 'string' ? json.response : '')

  const explicitReasoning =
    typeof msg.reasoning_content === 'string'
      ? msg.reasoning_content
      : typeof msg.reasoning === 'string'
        ? msg.reasoning
        : typeof msg.thinking === 'string'
          ? msg.thinking
          : typeof first?.reasoning_content === 'string'
            ? first.reasoning_content
            : ''

  const split = splitThinkTags(rawContent)
  return {
    content: split.content,
    reasoningContent: (explicitReasoning.trim() || split.reasoning || '').trim()
  }
}

function hasValidCompletionEnvelope(rawText: string): boolean {
  try {
    const json = JSON.parse(rawText) as Record<string, unknown>
    if (Array.isArray(json.choices) && json.choices.length > 0) return true
    if (Array.isArray(json.content) && json.content.length > 0) return true
    if (typeof json.id === 'string' && json.usage && typeof json.usage === 'object') return true
    return false
  } catch {
    return false
  }
}

async function callMobileLlmRaw(params: {
  protocol: AiApiProtocol
  baseUrl: string
  model: string
  apiKey: string
  thinkingDepth: AiThinkingDepth
  systemPrompt: string
  userPrompt: string
  messages?: AiChatTurn[]
  maxTokens: number
  timeoutMs?: number
  requestId?: string
  stream?: boolean
  allowReasoningOnlyReply?: boolean
}): Promise<AiLlmCompletionResult> {
  const urlCheck = validateEndpointUrl(params.baseUrl)
  if (!urlCheck.ok) return { ok: false, error: urlCheck.error }
  if (!params.model.trim()) return { ok: false, error: '请填写模型名称（Model）' }
  if (params.protocol !== 'ollama' && !params.apiKey.trim()) {
    return { ok: false, error: '请先填写并保存 API Key（本地 Ollama 可免 Key）' }
  }

  const endpoint = buildCompletionEndpoint(params.protocol, urlCheck.normalized)
  const useStream = Boolean(params.stream && isAndroidNative() && params.requestId)
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: useStream ? 'text/event-stream, application/json' : 'application/json'
  }
  if (params.protocol === 'anthropic') {
    headers['x-api-key'] = params.apiKey.trim()
    headers['anthropic-version'] = '2023-06-01'
  } else if (params.apiKey.trim()) {
    headers.Authorization = `Bearer ${params.apiKey.trim()}`
  }

  const timeoutByDepth: Record<AiThinkingDepth, number> = {
    off: 40000,
    minimal: 40000,
    low: 48000,
    medium: 65000,
    high: 95000,
    xhigh: 130000
  }
  const timeoutMs = params.timeoutMs ?? timeoutByDepth[params.thinkingDepth]

  const send = async (includeThinkingParams: boolean) => {
    const t0 = Date.now()
    const body = buildThinkingBody({
      protocol: params.protocol,
      model: params.model.trim(),
      systemPrompt: params.systemPrompt,
      userPrompt: params.userPrompt,
      messages: params.messages,
      thinkingDepth: params.thinkingDepth,
      maxTokens: params.maxTokens,
      includeThinkingParams,
      stream: useStream
    })
    const res = await performGatewayHttp({
      url: endpoint,
      method: 'POST',
      headers,
      body,
      timeoutMs,
      requestId: params.requestId,
      stream: useStream,
      protocol: params.protocol
    })
    return { res, latencyMs: Date.now() - t0 }
  }

  try {
    let attempt = await send(params.thinkingDepth !== 'off')
    if (
      !attempt.res.ok &&
      !attempt.res.cancelled &&
      attempt.res.status === 400 &&
      params.thinkingDepth !== 'off' &&
      /reasoning|thinking|think|unsupported|unknown|invalid_request/i.test(attempt.res.text)
    ) {
      attempt = await send(false)
    }

    const { res, latencyMs } = attempt
    if (res.cancelled) {
      return { ok: false, cancelled: true, error: '已手动取消本次 AI 请求' }
    }
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        return { ok: false, latencyMs, error: `鉴权失败 (${res.status})：请检查 API Key 是否有效或有余额` }
      }
      if (res.status === 404) {
        return { ok: false, latencyMs, error: `接口或模型不存在 (404)：请检查 Base URL 与模型名 "${params.model}"` }
      }
      if (res.status === 429) {
        return { ok: false, latencyMs, error: '请求过于频繁或额度不足 (429)，请稍后再试' }
      }
      return { ok: false, latencyMs, error: `模型服务返回错误 (${res.status})：${res.text.slice(0, 200)}` }
    }

    const parsed = parseCompletionText(params.protocol, res.text)
    const effectiveContent =
      parsed.content ||
      (params.allowReasoningOnlyReply
        ? parsed.reasoningContent || (hasValidCompletionEnvelope(res.text) ? 'OK (推理模型已响应)' : '')
        : '')
    if (!effectiveContent) {
      return { ok: false, latencyMs, error: '大模型返回内容为空，请确认模型名配置正确' }
    }
    return {
      ok: true,
      content: effectiveContent,
      reasoningContent: parsed.reasoningContent || undefined,
      latencyMs,
      model: params.model.trim(),
      protocol: params.protocol,
      thinkingDepth: params.thinkingDepth
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (/abort|timeout/i.test(msg)) {
      return { ok: false, error: '大模型响应超时，建议切换为 Off / Low 档位或检查网络后重试' }
    }
    return { ok: false, error: `网络请求失败：${msg}` }
  }
}

export async function testLocalAiConnection(override?: Partial<AiGatewaySavePayload>): Promise<AiGatewayTestResult> {
  await hydrateAndroidKeystoreSecrets()
  const { channel, secret } = resolveChannelAndSecret(override)
  const protocol = (override?.protocol ?? channel.protocol) as AiApiProtocol
  const baseUrl = String(override?.baseUrl ?? channel.baseUrl)
  const model = String(override?.model ?? channel.model)
  const res = await callMobileLlmRaw({
    protocol,
    baseUrl,
    model,
    apiKey: secret,
    thinkingDepth: 'off',
    systemPrompt: '你是连通性检测助手，请仅回复 OK。',
    userPrompt: 'ping',
    maxTokens: 96,
    timeoutMs: 22000,
    allowReasoningOnlyReply: true
  })
  return {
    ok: res.ok,
    latencyMs: res.latencyMs,
    replyPreview: res.content?.slice(0, 40),
    error: res.error
  }
}

export async function runLocalAiCompletion(
  systemPrompt: string,
  userPrompt: string,
  options?: AiLlmCompletionOptions
): Promise<AiLlmCompletionResult> {
  await hydrateAndroidKeystoreSecrets()
  const cfg = readLocalGateway()
  if (!cfg.enabled) {
    return { ok: false, error: '尚未启用外部大模型 API，无法使用 AI 分析，请先在模型配置中开启并保存。' }
  }
  const { channel, secret } = resolveChannelAndSecret()
  const depth = options?.thinkingDepthOverride ? normalizeDepth(options.thinkingDepthOverride) : channel.thinkingDepth
  return callMobileLlmRaw({
    protocol: channel.protocol,
    baseUrl: channel.baseUrl,
    model: channel.model,
    apiKey: secret,
    thinkingDepth: depth,
    systemPrompt,
    userPrompt,
    messages: options?.messages,
    maxTokens: options?.maxTokens ?? 950,
    stream: true,
    requestId: options?.requestId
  })
}

export function cancelLocalAiCompletion(requestId?: string): void {
  if (isAndroidNative()) {
    void NativeAiBridge.cancelRequest({ requestId }).catch(() => {})
  }
  if (requestId) {
    const c = activeAbortMap.get(requestId)
    if (c) {
      c.abort()
      activeAbortMap.delete(requestId)
    }
    return
  }
  for (const [, c] of activeAbortMap) {
    c.abort()
  }
  activeAbortMap.clear()
}

// ==================== Voice Speech-to-Text (STT) Config & Cloud Transcription ====================

interface StoredVoiceSttConfig {
  mode: 'auto' | 'custom'
  baseUrl: string
  model: string
  secret: string
  encryptedSecret?: string
}

let voiceSttMemory: StoredVoiceSttConfig | null = null

function defaultVoiceStt(): StoredVoiceSttConfig {
  return {
    mode: 'auto',
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'FunAudioLLM/SenseVoiceSmall',
    secret: ''
  }
}

function readStoredVoiceStt(): StoredVoiceSttConfig {
  if (voiceSttMemory) return voiceSttMemory
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(VOICE_STT_STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoredVoiceSttConfig>
        voiceSttMemory = {
          mode: parsed.mode === 'custom' ? 'custom' : 'auto',
          baseUrl: String(parsed.baseUrl || 'https://api.siliconflow.cn/v1').trim().replace(/\/+$/, ''),
          model: String(parsed.model || 'FunAudioLLM/SenseVoiceSmall').trim(),
          secret: typeof parsed.secret === 'string' ? parsed.secret.trim() : '',
          encryptedSecret: typeof parsed.encryptedSecret === 'string' ? parsed.encryptedSecret.trim() : undefined
        }
        return voiceSttMemory
      }
    }
  } catch {
    // Ignore read error
  }
  voiceSttMemory = defaultVoiceStt()
  return voiceSttMemory
}

function writeStoredVoiceStt(next: StoredVoiceSttConfig): void {
  voiceSttMemory = next
  try {
    if (typeof localStorage !== 'undefined') {
      const payload =
        isAndroidNative() && next.encryptedSecret
          ? { ...next, secret: '' }
          : next
      localStorage.setItem(VOICE_STT_STORAGE_KEY, JSON.stringify(payload))
    }
  } catch {
    // Ignore write error
  }
}

export async function hydrateAndroidVoiceSttSecret(): Promise<void> {
  if (!isAndroidNative()) return
  const stt = readStoredVoiceStt()
  if (stt.encryptedSecret && !stt.secret) {
    try {
      const res = await NativeAiBridge.decryptSecret({ cipherBase64: stt.encryptedSecret })
      if (res?.plainText) {
        stt.secret = res.plainText
      }
    } catch {
      // Ignore decrypt error
    }
  }
}

export function getVoiceSttConfig(): AiVoiceSttConfig {
  const stt = readStoredVoiceStt()
  const masked = stt.secret ? maskKey(stt.secret) : stt.encryptedSecret ? '••••••••' : ''
  return {
    mode: stt.mode,
    baseUrl: stt.baseUrl,
    model: stt.model,
    hasApiKey: Boolean(masked),
    maskedApiKey: masked
  }
}

export async function saveVoiceSttConfig(payload: AiVoiceSttSavePayload): Promise<AiVoiceSttConfig> {
  const prev = readStoredVoiceStt()
  let nextSecret = prev.secret
  let nextEncrypted = prev.encryptedSecret

  if (payload.clearApiKey) {
    nextSecret = ''
    nextEncrypted = undefined
  } else if (typeof payload.apiKey === 'string' && payload.apiKey.trim().length > 0) {
    nextSecret = payload.apiKey.trim()
    nextEncrypted = undefined
    if (isAndroidNative()) {
      try {
        const enc = await NativeAiBridge.encryptSecret({ plainText: nextSecret })
        if (enc?.cipherBase64) nextEncrypted = enc.cipherBase64
      } catch {
        // Fallback if keystore unavailable
      }
    }
  }

  writeStoredVoiceStt({
    mode: payload.mode === 'custom' ? 'custom' : 'auto',
    baseUrl: String(payload.baseUrl || '').trim().replace(/\/+$/, ''),
    model: String(payload.model || '').trim() || 'whisper-1',
    secret: nextSecret,
    encryptedSecret: nextEncrypted
  })
  return getVoiceSttConfig()
}

export function inferSttModelForBaseUrl(baseUrl: string): { supported: boolean; model: string } {
  const lower = baseUrl.trim().toLowerCase()
  if (!lower) return { supported: false, model: 'whisper-1' }
  // Official DeepSeek & Anthropic endpoints are text-only and do not expose /audio/transcriptions
  if (lower.includes('api.deepseek.com') || lower.includes('api.anthropic.com')) {
    return { supported: false, model: 'whisper-1' }
  }
  if (lower.includes('siliconflow.')) {
    return { supported: true, model: 'FunAudioLLM/SenseVoiceSmall' }
  }
  if (lower.includes('groq.com')) {
    return { supported: true, model: 'whisper-large-v3-turbo' }
  }
  return { supported: true, model: 'whisper-1' }
}

export function buildTranscriptionEndpoint(baseUrl: string): string {
  const clean = baseUrl.trim().replace(/\/+$/, '').replace(/\/(chat\/completions|messages|models)$/, '')
  return clean.endsWith('/audio/transcriptions') ? clean : `${clean}/audio/transcriptions`
}

export async function resolveVoiceSttTarget(): Promise<{
  ready: boolean
  endpoint?: string
  model?: string
  apiKey?: string
  reason?: string
}> {
  await hydrateAndroidKeystoreSecrets()
  await hydrateAndroidVoiceSttSecret()

  const stt = readStoredVoiceStt()
  if (stt.mode === 'custom') {
    const check = validateEndpointUrl(stt.baseUrl)
    if (!check.ok) return { ready: false, reason: check.error }
    if (!stt.secret.trim()) return { ready: false, reason: '请填写语音转文字 API Key' }
    return {
      ready: true,
      endpoint: buildTranscriptionEndpoint(check.normalized),
      model: stt.model.trim() || 'whisper-1',
      apiKey: stt.secret.trim()
    }
  }

  // Auto mode: reuse the active configured AI channel if it supports OpenAI-compatible /audio/transcriptions
  const { channel, secret } = resolveChannelAndSecret()
  if (channel.protocol === 'anthropic' || channel.protocol === 'ollama') {
    return { ready: false, reason: '当前通道协议不支持 /audio/transcriptions，请配置语音转文字接口' }
  }
  const inferred = inferSttModelForBaseUrl(channel.baseUrl)
  if (!inferred.supported) {
    return { ready: false, reason: '当前文本大模型接口（如 DeepSeek）不提供语音转文字接口' }
  }
  const check = validateEndpointUrl(channel.baseUrl)
  if (!check.ok || !secret.trim()) {
    return { ready: false, reason: '请先配置支持语音转文字的接口与 API Key' }
  }
  return {
    ready: true,
    endpoint: buildTranscriptionEndpoint(check.normalized),
    model: inferred.model,
    apiKey: secret.trim()
  }
}

export async function transcribeAndroidAudioFile(
  filePath: string,
  locale = 'zh-CN'
): Promise<AiVoiceRecognitionResult> {
  const target = await resolveVoiceSttTarget()
  if (!target.ready || !target.endpoint) {
    return {
      ok: false,
      error: target.reason || '未配置可用的语音转文字接口'
    }
  }
  const headers: Record<string, string> = {}
  if (target.apiKey) {
    headers.Authorization = `Bearer ${target.apiKey}`
  }
  const lang = locale.toLowerCase().startsWith('en') ? 'en' : 'zh'
  return NativeAiBridge.transcribeAudio({
    filePath,
    url: target.endpoint,
    headers,
    model: target.model || 'whisper-1',
    language: lang,
    timeoutMs: 45000
  })
}
