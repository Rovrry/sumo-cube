import fs from 'node:fs/promises'
import path from 'node:path'
import { safeStorage, type App } from 'electron'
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
  AiTokenUsage
} from '../src/types/domain'

interface StoredAiKeyEntry {
  id: string
  label: string
  apiKeyEncryptedBase64?: string
  apiKeyFallbackBase64?: string
}

interface StoredAiChannelEntry {
  id: string
  name: string
  presetId: string
  protocol: AiApiProtocol
  baseUrl: string
  model: string
  thinkingDepth: AiThinkingDepth
  supportedThinkingLevels?: AiThinkingDepth[]
  keys: StoredAiKeyEntry[]
  activeKeyId: string | null
}

interface StoredAiConfigFile {
  enabled: boolean
  presetId: string
  protocol: AiApiProtocol
  baseUrl: string
  model: string
  thinkingDepth: AiThinkingDepth
  pauseThresholdMode: 'auto' | 'manual'
  customPauseThresholdMs: number
  apiKeyEncryptedBase64?: string
  apiKeyFallbackBase64?: string
  activeChannelId?: string
  channels?: StoredAiChannelEntry[]
}

const VALID_DEPTHS: readonly AiThinkingDepth[] = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']

const DEFAULT_STORED: StoredAiConfigFile = {
  enabled: false,
  presetId: 'deepseek',
  protocol: 'openai-compat',
  baseUrl: 'https://api.deepseek.com/v1',
  model: 'deepseek-chat',
  thinkingDepth: 'off',
  pauseThresholdMode: 'auto',
  customPauseThresholdMs: 400
}

const activeAbortControllers = new Map<string, { controller: AbortController; cancelledByUser: boolean }>()

export function cancelExternalLlmCompletion(requestId?: string): number {
  if (requestId) {
    const entry = activeAbortControllers.get(requestId)
    if (!entry) return 0
    entry.cancelledByUser = true
    entry.controller.abort()
    activeAbortControllers.delete(requestId)
    return 1
  }
  let count = 0
  for (const [, entry] of activeAbortControllers) {
    entry.cancelledByUser = true
    entry.controller.abort()
    count += 1
  }
  activeAbortControllers.clear()
  return count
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

function extractEntryThinkingLevels(entry: Record<string, unknown>): AiThinkingDepth[] | undefined {
  const containers: Array<Record<string, unknown>> = [entry]
  for (const nestedKey of [
    'capabilities',
    'reasoning',
    'thinking',
    'metadata',
    'config',
    'limits',
    'architecture',
    'extra',
    'parameters'
  ]) {
    const nested = entry[nestedKey]
    if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
      containers.push(nested as Record<string, unknown>)
    }
  }
  const candidateKeys = [
    'reasoning_efforts',
    'supported_reasoning_efforts',
    'reasoning_effort_levels',
    'reasoning_effort',
    'thinking_levels',
    'supported_thinking_levels',
    'thinking_efforts',
    'thinking_modes',
    'effort_levels',
    'efforts',
    'levels',
    'supported_levels',
    'supported_efforts'
  ]
  const found = new Set<AiThinkingDepth>()
  const addToken = (raw: unknown) => {
    if (typeof raw !== 'string') return
    const t = raw.trim().toLowerCase().replace(/[\s-]+/g, '_')
    if (t === 'off' || t === 'none' || t === 'disabled' || t === 'false' || t === '0') found.add('off')
    else if (t === 'minimal' || t === 'min' || t === 'lowest') found.add('minimal')
    else if (t === 'low') found.add('low')
    else if (t === 'medium' || t === 'med' || t === 'mid' || t === 'standard' || t === 'normal') found.add('medium')
    else if (t === 'high') found.add('high')
    else if (t === 'xhigh' || t === 'extra_high' || t === 'very_high') found.add('xhigh')
    else if (t === 'max' || t === 'maximum' || t === 'ultra' || t === 'unlimited') found.add('max')
  }
  for (const box of containers) {
    for (const key of candidateKeys) {
      const val = box[key]
      if (Array.isArray(val)) {
        for (const raw of val) addToken(raw)
      } else if (typeof val === 'string' && /[,/|]/.test(val)) {
        for (const part of val.split(/[,/|]+/)) addToken(part)
      } else if (val && typeof val === 'object') {
        for (const k of Object.keys(val as Record<string, unknown>)) addToken(k)
      }
    }
  }
  if (found.size === 0) return undefined
  found.add('off')
  return VALID_DEPTHS.filter((d) => found.has(d))
}

function isLocalOrPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase()
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1') return true
  if (h.startsWith('192.168.') || h.startsWith('10.')) return true
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(h)) return true
  return false
}

export function validateAiEndpointUrl(rawUrl: string): { ok: true; normalized: string } | { ok: false; error: string } {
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

function maskKey(key: string): string {
  if (!key) return ''
  if (key.length <= 8) return '••••••••'
  return `${key.slice(0, 4)}••••${key.slice(-4)}`
}

function encryptSecret(secret: string): { encrypted?: string; fallback?: string } {
  if (!secret) return {}
  try {
    if (safeStorage.isEncryptionAvailable()) {
      return { encrypted: safeStorage.encryptString(secret).toString('base64') }
    }
  } catch {
    // Fallback on headless Linux without keyring
  }
  return { fallback: Buffer.from(secret, 'utf8').toString('base64') }
}

function decryptSecretPair(pair: { apiKeyEncryptedBase64?: string; apiKeyFallbackBase64?: string }): string {
  if (pair.apiKeyEncryptedBase64) {
    try {
      if (safeStorage.isEncryptionAvailable()) {
        return safeStorage.decryptString(Buffer.from(pair.apiKeyEncryptedBase64, 'base64'))
      }
    } catch {
      return ''
    }
  }
  if (pair.apiKeyFallbackBase64) {
    try {
      return Buffer.from(pair.apiKeyFallbackBase64, 'base64').toString('utf8')
    } catch {
      return ''
    }
  }
  return ''
}

function defaultChannelName(presetId: string, fallbackIndex = 1): string {
  if (presetId === 'deepseek') return 'DeepSeek'
  return `自定义渠道 ${fallbackIndex}`
}

function normalizeStoredChannels(cfg: StoredAiConfigFile): {
  channels: StoredAiChannelEntry[]
  activeChannelId: string
} {
  if (Array.isArray(cfg.channels) && cfg.channels.length > 0) {
    const normalized: StoredAiChannelEntry[] = cfg.channels.map((ch, idx) => {
      const protocol: AiApiProtocol =
        ch.protocol === 'anthropic' || ch.protocol === 'ollama' ? ch.protocol : 'openai-compat'
      const keys: StoredAiKeyEntry[] = Array.isArray(ch.keys)
        ? ch.keys
            .filter((k) => k && typeof k.id === 'string' && k.id.trim().length > 0)
            .map((k, kIdx) => ({
              id: k.id.trim(),
              label: typeof k.label === 'string' && k.label.trim() ? k.label.trim() : `Key #${kIdx + 1}`,
              apiKeyEncryptedBase64: k.apiKeyEncryptedBase64,
              apiKeyFallbackBase64: k.apiKeyFallbackBase64
            }))
        : []
      const activeKeyId =
        ch.activeKeyId && keys.some((k) => k.id === ch.activeKeyId)
          ? ch.activeKeyId
          : keys[0]?.id ?? null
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
      cfg.activeChannelId && normalized.some((c) => c.id === cfg.activeChannelId)
        ? cfg.activeChannelId
        : normalized[0].id
    return { channels: normalized, activeChannelId }
  }

  // Seamless migration from legacy single-channel config file
  const legacyKey = decryptSecretPair(cfg)
  const keys: StoredAiKeyEntry[] = legacyKey
    ? [
        {
          id: 'key-default',
          label: '默认 Key',
          apiKeyEncryptedBase64: cfg.apiKeyEncryptedBase64,
          apiKeyFallbackBase64: cfg.apiKeyFallbackBase64
        }
      ]
    : []
  const migrated: StoredAiChannelEntry = {
    id: 'ch-default',
    name: defaultChannelName(cfg.presetId || 'deepseek', 1),
    presetId: cfg.presetId || 'deepseek',
    protocol: cfg.protocol === 'anthropic' || cfg.protocol === 'ollama' ? cfg.protocol : 'openai-compat',
    baseUrl: String(cfg.baseUrl || '').trim().replace(/\/+$/, ''),
    model: String(cfg.model || '').trim(),
    thinkingDepth: normalizeDepth(cfg.thinkingDepth),
    keys,
    activeKeyId: keys[0]?.id ?? null
  }
  return { channels: [migrated], activeChannelId: migrated.id }
}

function resolveChannelAndKey(
  cfg: StoredAiConfigFile,
  channelId?: string,
  keyId?: string
): { channel: StoredAiChannelEntry; secret: string } {
  const { channels, activeChannelId } = normalizeStoredChannels(cfg)
  const targetChannel =
    (channelId ? channels.find((c) => c.id === channelId) : undefined) ??
    channels.find((c) => c.id === activeChannelId) ??
    channels[0]
  const targetKey =
    (keyId ? targetChannel.keys.find((k) => k.id === keyId) : undefined) ??
    (targetChannel.activeKeyId ? targetChannel.keys.find((k) => k.id === targetChannel.activeKeyId) : undefined) ??
    targetChannel.keys[0]
  return {
    channel: targetChannel,
    secret: targetKey ? decryptSecretPair(targetKey) : ''
  }
}

function toPublicChannel(ch: StoredAiChannelEntry): AiChannelPublicConfig {
  const publicKeys = ch.keys.map((k) => {
    const raw = decryptSecretPair(k)
    return {
      id: k.id,
      label: k.label,
      maskedKey: maskKey(raw)
    }
  })
  const activeKeyId =
    ch.activeKeyId && publicKeys.some((k) => k.id === ch.activeKeyId)
      ? ch.activeKeyId
      : publicKeys[0]?.id ?? null
  const activeKeyObj = publicKeys.find((k) => k.id === activeKeyId)
  return {
    id: ch.id,
    name: ch.name,
    presetId: ch.presetId,
    protocol: ch.protocol,
    baseUrl: ch.baseUrl,
    model: ch.model,
    thinkingDepth: ch.thinkingDepth,
    supportedThinkingLevels: ch.supportedThinkingLevels,
    keys: publicKeys,
    activeKeyId,
    hasApiKey: Boolean(activeKeyObj?.maskedKey),
    maskedApiKey: activeKeyObj?.maskedKey ?? ''
  }
}

function getConfigPath(app: App): string {
  return path.join(app.getPath('userData'), 'cubebase-ai-gateway.json')
}

async function readStoredConfig(app: App): Promise<StoredAiConfigFile> {
  try {
    const raw = await fs.readFile(getConfigPath(app), 'utf8')
    const parsed = JSON.parse(raw) as Partial<StoredAiConfigFile>
    const merged: StoredAiConfigFile = {
      ...DEFAULT_STORED,
      ...parsed,
      thinkingDepth: normalizeDepth(parsed.thinkingDepth),
      customPauseThresholdMs: Math.max(200, Math.min(1200, Math.round(Number(parsed.customPauseThresholdMs) || 400)))
    }
    const { channels, activeChannelId } = normalizeStoredChannels(merged)
    const activeCh = channels.find((c) => c.id === activeChannelId) ?? channels[0]
    return {
      ...merged,
      presetId: activeCh.presetId,
      protocol: activeCh.protocol,
      baseUrl: activeCh.baseUrl,
      model: activeCh.model,
      thinkingDepth: activeCh.thinkingDepth,
      activeChannelId,
      channels
    }
  } catch {
    const { channels, activeChannelId } = normalizeStoredChannels(DEFAULT_STORED)
    return { ...DEFAULT_STORED, activeChannelId, channels }
  }
}

export async function getPublicAiConfig(app: App): Promise<AiGatewayPublicConfig> {
  const cfg = await readStoredConfig(app)
  const { channels, activeChannelId } = normalizeStoredChannels(cfg)
  const publicChannels = channels.map(toPublicChannel)
  const active = publicChannels.find((c) => c.id === activeChannelId) ?? publicChannels[0]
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

function mergeSavedChannel(
  incoming: AiChannelSavePayload,
  prevChannel: StoredAiChannelEntry | undefined,
  idx: number
): StoredAiChannelEntry {
  const protocol: AiApiProtocol =
    incoming.protocol === 'anthropic' || incoming.protocol === 'ollama' ? incoming.protocol : 'openai-compat'
  const prevKeysMap = new Map<string, StoredAiKeyEntry>()
  for (const pk of prevChannel?.keys ?? []) {
    prevKeysMap.set(pk.id, pk)
  }

  let nextKeys: StoredAiKeyEntry[] = []
  if (Array.isArray(incoming.keys)) {
    for (let i = 0; i < incoming.keys.length; i++) {
      const item = incoming.keys[i]
      if (!item || typeof item.id !== 'string' || !item.id.trim()) continue
      const id = item.id.trim()
      const label = typeof item.label === 'string' && item.label.trim() ? item.label.trim() : `Key #${i + 1}`
      const plain = typeof item.apiKey === 'string' ? item.apiKey.trim() : ''
      if (plain.length > 0) {
        const enc = encryptSecret(plain)
        nextKeys.push({
          id,
          label,
          apiKeyEncryptedBase64: enc.encrypted,
          apiKeyFallbackBase64: enc.fallback
        })
      } else {
        const existing = prevKeysMap.get(id)
        if (existing) {
          nextKeys.push({
            id,
            label,
            apiKeyEncryptedBase64: existing.apiKeyEncryptedBase64,
            apiKeyFallbackBase64: existing.apiKeyFallbackBase64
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
    const enc = encryptSecret(incoming.apiKey.trim())
    const newId = `key-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    const label =
      typeof incoming.apiKeyLabel === 'string' && incoming.apiKeyLabel.trim()
        ? incoming.apiKeyLabel.trim()
        : `Key #${nextKeys.length + 1}`
    nextKeys.push({
      id: newId,
      label,
      apiKeyEncryptedBase64: enc.encrypted,
      apiKeyFallbackBase64: enc.fallback
    })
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

export async function saveAiConfig(app: App, payload: AiGatewaySavePayload): Promise<AiGatewayPublicConfig> {
  const prev = await readStoredConfig(app)
  const { channels: prevChannels, activeChannelId: prevActiveId } = normalizeStoredChannels(prev)
  const prevMap = new Map<string, StoredAiChannelEntry>(prevChannels.map((c) => [c.id, c]))

  let nextChannels: StoredAiChannelEntry[]
  let nextActiveId: string

  if (Array.isArray(payload.channels) && payload.channels.length > 0) {
    nextChannels = payload.channels.map((ch, idx) => mergeSavedChannel(ch, prevMap.get(ch.id), idx))
    nextActiveId =
      payload.activeChannelId && nextChannels.some((c) => c.id === payload.activeChannelId)
        ? payload.activeChannelId
        : nextChannels[0].id
  } else {
    // Legacy single-channel payload: update active channel in place
    const activePrev = prevMap.get(prevActiveId) ?? prevChannels[0]
    const updatedActive = mergeSavedChannel(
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
    nextChannels = prevChannels.map((c) => (c.id === activePrev.id ? updatedActive : c))
    nextActiveId = updatedActive.id
  }

  const activeCh = nextChannels.find((c) => c.id === nextActiveId) ?? nextChannels[0]
  const activeKeyEntry =
    (activeCh.activeKeyId ? activeCh.keys.find((k) => k.id === activeCh.activeKeyId) : undefined) ??
    activeCh.keys[0]

  const next: StoredAiConfigFile = {
    enabled: Boolean(payload.enabled),
    presetId: activeCh.presetId,
    protocol: activeCh.protocol,
    baseUrl: activeCh.baseUrl,
    model: activeCh.model,
    thinkingDepth: activeCh.thinkingDepth,
    pauseThresholdMode: payload.pauseThresholdMode === 'manual' ? 'manual' : 'auto',
    customPauseThresholdMs: Math.max(200, Math.min(1200, Math.round(Number(payload.customPauseThresholdMs) || 400))),
    apiKeyEncryptedBase64: activeKeyEntry?.apiKeyEncryptedBase64,
    apiKeyFallbackBase64: activeKeyEntry?.apiKeyFallbackBase64,
    activeChannelId: nextActiveId,
    channels: nextChannels
  }

  await fs.mkdir(path.dirname(getConfigPath(app)), { recursive: true })
  await fs.writeFile(getConfigPath(app), JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 })
  return getPublicAiConfig(app)
}

function buildCompletionEndpoint(protocol: AiApiProtocol, baseUrl: string): string {
  const clean = baseUrl.replace(/\/+$/, '')
  if (protocol === 'anthropic') {
    return clean.endsWith('/messages') ? clean : `${clean}/messages`
  }
  return clean.endsWith('/chat/completions') ? clean : `${clean}/chat/completions`
}

function buildModelsEndpoint(protocol: AiApiProtocol, baseUrl: string): string {
  const clean = baseUrl.replace(/\/+$/, '').replace(/\/(chat\/completions|messages)$/, '')
  if (protocol === 'anthropic') {
    return clean.endsWith('/models') ? clean : `${clean}/models`
  }
  return clean.endsWith('/models') ? clean : `${clean}/models`
}

/**
 * Strips inline `<think>...</think>` blocks emitted by reasoning models (e.g. DeepSeek-R1 / Qwen3)
 * and extracts them cleanly into `reasoningContent`.
 */
export function splitInlineThinkTags(rawText: string): { content: string; reasoning?: string } {
  const closedMatches = Array.from(rawText.matchAll(/<think>([\s\S]*?)<\/think>/gi))
  let working = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '')
  const reasonParts = closedMatches.map((m) => m[1].trim()).filter(Boolean)

  const unclosedMatch = working.match(/<think>([\s\S]*)$/i)
  if (unclosedMatch) {
    const partial = unclosedMatch[1].trim()
    if (partial) reasonParts.push(partial)
    working = working.slice(0, unclosedMatch.index ?? 0)
  }

  return {
    content: working.trim(),
    reasoning: reasonParts.length > 0 ? reasonParts.join('\n\n') : undefined
  }
}

/**
 * Fetches available models dynamically from the configured OpenAI-compatible, Anthropic, or Ollama gateway.
 */
export async function fetchGatewayModels(
  app: App,
  override?: Partial<AiGatewaySavePayload>
): Promise<AiFetchModelsResult> {
  const stored = await readStoredConfig(app)
  const { channel, secret } = resolveChannelAndKey(stored, override?.channelId, override?.keyId)
  const protocol = (override?.protocol ?? channel.protocol) as AiApiProtocol
  const baseUrl = String(override?.baseUrl ?? channel.baseUrl)
  const apiKey = override?.apiKey && override.apiKey.trim().length > 0 ? override.apiKey.trim() : secret

  const urlCheck = validateAiEndpointUrl(baseUrl)
  if (!urlCheck.ok) {
    return { ok: false, models: [], error: urlCheck.error }
  }
  if (protocol !== 'ollama' && !apiKey.trim()) {
    return { ok: false, models: [], error: '拉取远程网关模型列表需先填写 API Key' }
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15000)

  try {
    const endpoint = buildModelsEndpoint(protocol, urlCheck.normalized)
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (protocol === 'anthropic') {
      headers['x-api-key'] = apiKey.trim()
      headers['anthropic-version'] = '2023-06-01'
    } else if (apiKey.trim()) {
      headers.Authorization = `Bearer ${apiKey.trim()}`
    }

    let res = await fetch(endpoint, { method: 'GET', headers, signal: controller.signal })

    // Ollama fallback: if /v1/models is unavailable, try native /api/tags
    if (!res.ok && protocol === 'ollama') {
      const origin = new URL(urlCheck.normalized).origin
      res = await fetch(`${origin}/api/tags`, { method: 'GET', signal: controller.signal })
    }

    const rawText = await res.text()
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        return { ok: false, models: [], error: `鉴权失败 (${res.status})：请检查 API Key 是否正确` }
      }
      if (res.status === 404) {
        return { ok: false, models: [], error: '该网关未开放 /models 模型列表接口，请手动输入模型名称' }
      }
      return { ok: false, models: [], error: `拉取模型失败 (${res.status})：${rawText.slice(0, 140)}` }
    }

    const json = JSON.parse(rawText) as Record<string, unknown>
    const items: AiFetchedModelItem[] = []
    const seen = new Set<string>()

    // OpenAI & Anthropic format: { data: [{ id, display_name?, owned_by? }] }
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
          thinkingLevels: extractEntryThinkingLevels(rec)
        })
      }
    }

    // Ollama native /api/tags format: { models: [{ name }] }
    if (Array.isArray(json.models)) {
      for (const entry of json.models) {
        if (!entry || typeof entry !== 'object') continue
        const rec = entry as Record<string, unknown>
        const id = typeof rec.name === 'string' ? rec.name.trim() : typeof rec.model === 'string' ? rec.model.trim() : ''
        if (!id || seen.has(id)) continue
        seen.add(id)
        items.push({
          id,
          thinkingLevels: extractEntryThinkingLevels(rec)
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
    if (/abort/i.test(msg)) {
      return { ok: false, models: [], error: '拉取模型列表超时，请检查网络连接' }
    }
    if (/ECONNREFUSED|fetch failed/i.test(msg) && protocol === 'ollama') {
      return { ok: false, models: [], error: '无法连接本地 Ollama（请确认已运行 ollama serve）' }
    }
    return { ok: false, models: [], error: `拉取模型失败：${msg}` }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Parses a single SSE `data:` JSON payload across OpenAI-compat, Anthropic Claude, and Ollama protocols.
 */
export function parseSseDeltaChunk(
  protocol: AiApiProtocol,
  payloadStr: string
): { deltaText?: string; deltaReasoning?: string; done?: boolean; finishReason?: string } {
  const trimmed = payloadStr.trim()
  if (!trimmed) return {}
  if (trimmed === '[DONE]') return { done: true }

  let json: Record<string, unknown>
  try {
    json = JSON.parse(trimmed) as Record<string, unknown>
  } catch {
    return {}
  }

  if (protocol === 'anthropic') {
    if (json.type === 'message_stop') return { done: true }
    if (json.type === 'message_delta' && json.delta && typeof json.delta === 'object') {
      const sr = (json.delta as Record<string, unknown>).stop_reason
      if (typeof sr === 'string' && sr) return { finishReason: sr }
    }
    if (json.type === 'content_block_delta' && json.delta && typeof json.delta === 'object') {
      const d = json.delta as Record<string, unknown>
      if (d.type === 'text_delta' && typeof d.text === 'string') {
        return { deltaText: d.text }
      }
      if (d.type === 'thinking_delta' && typeof d.thinking === 'string') {
        return { deltaReasoning: d.thinking }
      }
    }
    return {}
  }

  if (json.type === 'response.output_text.delta' && typeof json.delta === 'string') {
    return { deltaText: json.delta }
  }

  // OpenAI-compatible & Ollama /v1/chat/completions SSE
  if (Array.isArray(json.choices) && json.choices.length > 0) {
    const first = json.choices[0] as {
      delta?: { content?: unknown; reasoning_content?: unknown; reasoning?: unknown; thinking?: unknown }
      finish_reason?: unknown
    }
    const rawDeltaContent = first?.delta?.content
    const deltaText =
      typeof rawDeltaContent === 'string'
        ? rawDeltaContent
        : Array.isArray(rawDeltaContent)
          ? rawDeltaContent
              .map((item) =>
                typeof item === 'string'
                  ? item
                  : item && typeof item === 'object' && typeof (item as Record<string, unknown>).text === 'string'
                    ? String((item as Record<string, unknown>).text)
                    : ''
              )
              .join('')
          : undefined
    const deltaReasoning =
      typeof first?.delta?.reasoning_content === 'string'
        ? first.delta.reasoning_content
        : typeof first?.delta?.reasoning === 'string'
          ? first.delta.reasoning
          : typeof first?.delta?.thinking === 'string'
            ? first.delta.thinking
            : undefined
    const finishReason = typeof first?.finish_reason === 'string' ? first.finish_reason : undefined
    const done = Boolean(finishReason)
    return { deltaText, deltaReasoning, done, finishReason }
  }

  // Ollama native NDJSON fallback ({ message: { content, thinking }, done })
  if (json.message && typeof json.message === 'object') {
    const msg = json.message as Record<string, unknown>
    return {
      deltaText: typeof msg.content === 'string' ? msg.content : undefined,
      deltaReasoning: typeof msg.thinking === 'string' ? msg.thinking : undefined,
      done: json.done === true
    }
  }

  return json.done === true ? { done: true } : {}
}

function sanitizeConversationTurns(turns: readonly AiChatTurn[]): AiChatTurn[] {
  const normalized: AiChatTurn[] = []
  for (const turn of turns) {
    const content = typeof turn?.content === 'string' ? turn.content.trim() : ''
    if (!content) continue
    const role: AiChatTurn['role'] = turn.role === 'assistant' ? 'assistant' : 'user'
    const prev = normalized[normalized.length - 1]
    if (prev && prev.role === role) {
      prev.content = `${prev.content}\n\n${content}`
    } else {
      normalized.push({ role, content })
    }
  }
  while (normalized.length > 1 && normalized[0].role !== 'user') {
    normalized.shift()
  }
  return normalized
}

function stepDownThinkingDepth(depth: AiThinkingDepth): AiThinkingDepth {
  if (depth === 'max' || depth === 'xhigh' || depth === 'high') return 'low'
  return 'off'
}

function extractMaxTokensCapFromError(errorText: string, currentMax: number): number | null {
  if (!/max_tokens|max_completion_tokens|output.?tokens|token.?limit/i.test(errorText)) return null
  const numMatch = /(?:<=|max(?:imum)?(?:\s+is|\s+allowed)?|limit(?:\s+is)?|up\s+to|range[^0-9]{0,16}\d+\s*[-~to]+\s*)(\d{3,6})/i.exec(errorText)
  if (numMatch) {
    const parsed = Number(numMatch[1])
    if (Number.isFinite(parsed) && parsed >= 512 && parsed < currentMax) {
      return Math.min(16384, parsed)
    }
  }
  if (currentMax > 8192) return 8192
  if (currentMax > 4096) return 4096
  return null
}

export function buildThinkingRequestBody(params: {
  protocol: AiApiProtocol
  model: string
  systemPrompt: string
  userPrompt: string
  messages?: AiChatTurn[]
  thinkingDepth: AiThinkingDepth
  maxTokens: number
  maxTokensCap?: number
  includeThinkingParams: boolean
  stream?: boolean
}): Record<string, unknown> {
  const depth = params.includeThinkingParams ? params.thinkingDepth : 'off'
  const rawTurns: AiChatTurn[] =
    Array.isArray(params.messages) && params.messages.length > 0
      ? params.messages
      : [{ role: 'user', content: params.userPrompt }]
  const sanitized = sanitizeConversationTurns(rawTurns)
  const conversationTurns: AiChatTurn[] =
    sanitized.length > 0 ? sanitized : [{ role: 'user', content: params.userPrompt || 'Hello' }]
  const clampTokens = (n: number) =>
    params.maxTokensCap && params.maxTokensCap > 0 ? Math.min(n, params.maxTokensCap) : n

  if (params.protocol === 'anthropic') {
    if (depth !== 'off') {
      const budgetMap: Record<Exclude<AiThinkingDepth, 'off'>, number> = {
        minimal: 512,
        low: 1024,
        medium: 4096,
        high: 8192,
        xhigh: 16384,
        max: 32768
      }
      const rawBudget = budgetMap[depth]
      const targetMax = clampTokens(rawBudget + Math.max(2048, params.maxTokens))
      const budget = Math.min(rawBudget, Math.max(512, targetMax - 1024))
      const body: Record<string, unknown> = {
        model: params.model,
        max_tokens: targetMax,
        thinking: { type: 'enabled', budget_tokens: budget },
        system: params.systemPrompt,
        messages: conversationTurns.map((m) => ({ role: m.role, content: m.content }))
      }
      if (params.stream) body.stream = true
      return body
    }
    const body: Record<string, unknown> = {
      model: params.model,
      max_tokens: clampTokens(params.maxTokens),
      temperature: 0.25,
      system: params.systemPrompt,
      messages: conversationTurns.map((m) => ({ role: m.role, content: m.content }))
    }
    if (params.stream) body.stream = true
    return body
  }

  const maxTokensByDepth: Record<AiThinkingDepth, number> = {
    off: params.maxTokens,
    minimal: Math.max(4096, params.maxTokens),
    low: Math.max(6144, params.maxTokens),
    medium: Math.max(8192, params.maxTokens),
    high: Math.max(16384, params.maxTokens),
    xhigh: Math.max(24576, params.maxTokens),
    max: Math.max(32768, params.maxTokens)
  }

  const baseBody: Record<string, unknown> = {
    model: params.model,
    max_tokens: clampTokens(maxTokensByDepth[depth]),
    messages: [
      { role: 'system', content: params.systemPrompt },
      ...conversationTurns.map((m) => ({ role: m.role, content: m.content }))
    ]
  }

  if (params.stream) {
    baseBody.stream = true
    if (params.protocol === 'openai-compat') {
      baseBody.stream_options = { include_usage: true }
    }
  }

  if (depth === 'off') {
    baseBody.temperature = 0.25
  } else if (params.protocol === 'ollama') {
    baseBody.think = true
  } else {
    baseBody.reasoning_effort = depth
  }
  return baseBody
}

function extractUsageFromObject(raw: unknown): AiTokenUsage | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const u = raw as Record<string, unknown>
  const prompt = Number(u.prompt_tokens ?? u.input_tokens ?? u.prompt_eval_count ?? 0)
  const completion = Number(u.completion_tokens ?? u.output_tokens ?? u.eval_count ?? 0)
  const total = Number(u.total_tokens ?? prompt + completion)
  const promptDetails = (u.prompt_tokens_details && typeof u.prompt_tokens_details === 'object'
    ? (u.prompt_tokens_details as Record<string, unknown>)
    : undefined)
  const completionDetails = (u.completion_tokens_details && typeof u.completion_tokens_details === 'object'
    ? (u.completion_tokens_details as Record<string, unknown>)
    : undefined)
  const cached = Number(
    promptDetails?.cached_tokens ??
      u.prompt_cache_hit_tokens ??
      u.cache_read_input_tokens ??
      0
  )
  const cacheCreate = Number(u.cache_creation_input_tokens ?? 0)
  const reasoning = Number(completionDetails?.reasoning_tokens ?? 0)

  if (!Number.isFinite(prompt) && !Number.isFinite(completion)) return undefined
  if (prompt <= 0 && completion <= 0 && total <= 0) return undefined
  return {
    promptTokens: Math.max(0, Math.round(prompt || 0)),
    completionTokens: Math.max(0, Math.round(completion || 0)),
    totalTokens: Math.max(0, Math.round(total || prompt + completion)),
    cachedTokens: Math.max(0, Math.min(Math.round(prompt || total), Math.round(cached || 0))),
    cacheCreationTokens: cacheCreate > 0 ? Math.round(cacheCreate) : undefined,
    reasoningTokens: reasoning > 0 ? Math.round(reasoning) : undefined
  }
}

function parseNonStreamCompletionJson(
  protocol: AiApiProtocol,
  rawText: string
): { content: string; reasoningContent: string; usage?: AiTokenUsage; finishReason?: string } {
  const json = JSON.parse(rawText) as Record<string, unknown>
  const usage = extractUsageFromObject(json.usage ?? json)
  if (protocol === 'anthropic') {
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
    return {
      content: textParts.join('\n').trim(),
      reasoningContent: thinkParts.join('\n\n').trim(),
      usage,
      finishReason: typeof json.stop_reason === 'string' ? json.stop_reason : undefined
    }
  }

  const choices = Array.isArray(json.choices) ? json.choices : []
  const first = choices[0] as {
    text?: unknown
    finish_reason?: unknown
    message?: { content?: unknown; reasoning_content?: unknown; reasoning?: unknown; thinking?: unknown }
  } | undefined
  const rawContent =
    typeof first?.message?.content === 'string'
      ? first.message.content
      : Array.isArray(first?.message?.content)
        ? first.message.content
            .map((item) =>
              typeof item === 'string'
                ? item
                : item && typeof item === 'object' && typeof (item as Record<string, unknown>).text === 'string'
                  ? String((item as Record<string, unknown>).text)
                  : ''
            )
            .join('')
        : typeof first?.text === 'string'
          ? first.text
          : typeof json.output_text === 'string'
            ? json.output_text
            : ''
  const split = splitInlineThinkTags(rawContent)
  const explicitReason =
    typeof first?.message?.reasoning_content === 'string'
      ? first.message.reasoning_content.trim()
      : typeof first?.message?.reasoning === 'string'
        ? first.message.reasoning.trim()
        : typeof first?.message?.thinking === 'string'
          ? first.message.thinking.trim()
          : ''
  return {
    content: split.content,
    reasoningContent: explicitReason || split.reasoning || '',
    usage,
    finishReason: typeof first?.finish_reason === 'string' ? first.finish_reason : undefined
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

async function callLlmRaw(params: {
  protocol: AiApiProtocol
  baseUrl: string
  model: string
  apiKey: string
  thinkingDepth: AiThinkingDepth
  systemPrompt: string
  userPrompt: string
  messages?: AiChatTurn[]
  maxTokens?: number
  timeoutMs?: number
  stream?: boolean
  requestId?: string
  allowReasoningOnlyReply?: boolean
  onChunk?: (chunk: AiStreamChunkEvent) => void
}): Promise<AiLlmCompletionResult> {
  const urlCheck = validateAiEndpointUrl(params.baseUrl)
  if (!urlCheck.ok) {
    return { ok: false, error: urlCheck.error }
  }
  if (!params.model.trim()) {
    return { ok: false, error: '请先选择或填写模型名称（可点击“拉取网关模型”一键获取）' }
  }
  if (params.protocol !== 'ollama' && !params.apiKey.trim()) {
    return { ok: false, error: '尚未填写 API Key，请先配置密钥或切换为本地 Ollama 免 Key 模式' }
  }

  const endpoint = buildCompletionEndpoint(params.protocol, urlCheck.normalized)
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (params.stream) {
    headers.Accept = 'text/event-stream, application/json'
  }
  if (params.protocol === 'anthropic') {
    headers['x-api-key'] = params.apiKey.trim()
    headers['anthropic-version'] = '2023-06-01'
  } else if (params.apiKey.trim()) {
    headers.Authorization = `Bearer ${params.apiKey.trim()}`
  }

  const maxTokens = params.maxTokens ?? 950
  const timeoutByDepth: Record<AiThinkingDepth, number> = {
    off: 40000,
    minimal: 40000,
    low: 48000,
    medium: 65000,
    high: 95000,
    xhigh: 130000,
    max: 160000
  }
  const timeoutMs = params.timeoutMs ?? timeoutByDepth[params.thinkingDepth]
  const reqId = params.requestId || `ai-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const useStream = Boolean(params.stream && params.onChunk)

  const sendAttempt = async (opts: {
    thinkingDepth: AiThinkingDepth
    includeThinkingParams: boolean
    maxTokensCap?: number
    stream?: boolean
  }) => {
    const controller = new AbortController()
    const abortEntry = { controller, cancelledByUser: false }
    activeAbortControllers.set(reqId, abortEntry)
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, timeoutMs)
    const t0 = Date.now()
    const attemptStream = opts.stream ?? useStream
    try {
      const bodyObj = buildThinkingRequestBody({
        protocol: params.protocol,
        model: params.model,
        systemPrompt: params.systemPrompt,
        userPrompt: params.userPrompt,
        messages: params.messages,
        thinkingDepth: opts.thinkingDepth,
        maxTokens,
        maxTokensCap: opts.maxTokensCap,
        includeThinkingParams: opts.includeThinkingParams,
        stream: attemptStream
      })
      const sentMaxTokens = typeof bodyObj.max_tokens === 'number' ? bodyObj.max_tokens : maxTokens
      const reqHeaders = attemptStream
        ? headers
        : { ...headers, Accept: 'application/json' }
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: reqHeaders,
        body: JSON.stringify(bodyObj),
        signal: controller.signal
      })

      if (!res.ok) {
        const rawText = await res.text()
        const latencyMs = Math.max(1, Date.now() - t0)
        return {
          res,
          latencyMs,
          rawText,
          streamed: false,
          content: '',
          reasoningContent: '',
          usage: undefined,
          finishReason: undefined as string | undefined,
          sentMaxTokens,
          usedDepth: opts.includeThinkingParams ? opts.thinkingDepth : ('off' as AiThinkingDepth),
          abortEntry,
          timedOut
        }
      }

      const contentType = (res.headers.get('content-type') || '').toLowerCase()
      const shouldParseAsStream = attemptStream && Boolean(res.body) && !contentType.includes('application/json')

      if (!shouldParseAsStream || !res.body) {
        const rawText = await res.text()
        const latencyMs = Math.max(1, Date.now() - t0)
        const parsed = parseNonStreamCompletionJson(params.protocol, rawText)
        if (useStream && params.onChunk) {
          if (parsed.reasoningContent) {
            params.onChunk({ requestId: reqId, deltaReasoning: parsed.reasoningContent })
          }
          if (parsed.content) {
            params.onChunk({ requestId: reqId, deltaText: parsed.content })
          }
          params.onChunk({ requestId: reqId, done: true })
        }
        return {
          res,
          latencyMs,
          rawText,
          streamed: false,
          content: parsed.content,
          reasoningContent: parsed.reasoningContent,
          usage: parsed.usage,
          finishReason: parsed.finishReason,
          sentMaxTokens,
          usedDepth: opts.includeThinkingParams ? opts.thinkingDepth : ('off' as AiThinkingDepth),
          abortEntry,
          timedOut
        }
      }

      // True SSE / NDJSON streaming reader
      const reader = res.body.getReader()
      const decoder = new TextDecoder('utf-8')
      let lineBuf = ''
      let rawTextAcc = ''
      let explicitReasonAcc = ''
      let streamedUsage: AiTokenUsage | undefined
      let streamFinishReason: string | undefined

      const mergeStreamUsage = (payload: string) => {
        if (!payload || payload === '[DONE]') return
        try {
          const json = JSON.parse(payload) as Record<string, unknown>
          const direct = extractUsageFromObject(json.usage)
          if (direct) {
            streamedUsage = {
              promptTokens: direct.promptTokens || streamedUsage?.promptTokens || 0,
              completionTokens: direct.completionTokens || streamedUsage?.completionTokens || 0,
              totalTokens:
                direct.totalTokens ||
                (direct.promptTokens || streamedUsage?.promptTokens || 0) +
                  (direct.completionTokens || streamedUsage?.completionTokens || 0),
              cachedTokens: direct.cachedTokens || streamedUsage?.cachedTokens || 0,
              cacheCreationTokens: direct.cacheCreationTokens ?? streamedUsage?.cacheCreationTokens,
              reasoningTokens: direct.reasoningTokens ?? streamedUsage?.reasoningTokens
            }
          }
          if (json.type === 'message_start' && json.message && typeof json.message === 'object') {
            const msgUsage = extractUsageFromObject((json.message as Record<string, unknown>).usage)
            if (msgUsage) {
              streamedUsage = {
                ...msgUsage,
                completionTokens: streamedUsage?.completionTokens || msgUsage.completionTokens
              }
            }
          }
        } catch {
          // Ignore non-JSON chunk
        }
      }

      const processLine = (line: string) => {
        const trimmed = line.trim()
        if (!trimmed || trimmed.startsWith(':') || trimmed.startsWith('event:')) return
        const payload = trimmed.startsWith('data:') ? trimmed.slice(5).trim() : trimmed
        mergeStreamUsage(payload)
        const chunk = parseSseDeltaChunk(params.protocol, payload)
        if (chunk.finishReason) streamFinishReason = chunk.finishReason
        if (chunk.deltaReasoning) {
          explicitReasonAcc += chunk.deltaReasoning
          params.onChunk?.({ requestId: reqId, deltaReasoning: chunk.deltaReasoning })
        }
        if (chunk.deltaText) {
          rawTextAcc += chunk.deltaText
          // If model embeds inline <think>...</think> inside content, route inside-tag tokens to reasoning preview
          const openIdx = rawTextAcc.lastIndexOf('<think>')
          const closeIdx = rawTextAcc.lastIndexOf('</think>')
          if (openIdx > closeIdx) {
            const cleanDelta = chunk.deltaText.replace(/<\/?think>/gi, '')
            if (cleanDelta) params.onChunk?.({ requestId: reqId, deltaReasoning: cleanDelta })
          } else {
            const cleanDelta = chunk.deltaText.replace(/<\/?think>/gi, '')
            if (cleanDelta) params.onChunk?.({ requestId: reqId, deltaText: cleanDelta })
          }
        }
      }

      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        lineBuf += decoder.decode(value, { stream: true })
        const lines = lineBuf.split(/\r?\n/)
        lineBuf = lines.pop() ?? ''
        for (const l of lines) {
          processLine(l)
        }
      }
      if (lineBuf.trim()) {
        processLine(lineBuf)
      }

      const latencyMs = Math.max(1, Date.now() - t0)
      const split = splitInlineThinkTags(rawTextAcc)
      params.onChunk?.({ requestId: reqId, done: true })

      return {
        res,
        latencyMs,
        rawText: rawTextAcc,
        streamed: true,
        content: split.content,
        reasoningContent: (explicitReasonAcc.trim() || split.reasoning || '').trim(),
        usage: streamedUsage,
        finishReason: streamFinishReason,
        sentMaxTokens,
        usedDepth: opts.includeThinkingParams ? opts.thinkingDepth : ('off' as AiThinkingDepth),
        abortEntry,
        timedOut
      }
    } catch (err) {
      throw Object.assign(err instanceof Error ? err : new Error(String(err)), {
        __cancelledByUser: abortEntry.cancelledByUser,
        __timedOut: timedOut
      })
    } finally {
      clearTimeout(timer)
      activeAbortControllers.delete(reqId)
    }
  }

  try {
    let activeDepth: AiThinkingDepth = params.thinkingDepth
    let activeIncludeThinking = params.thinkingDepth !== 'off'
    let activeMaxCap: number | undefined

    let attempt = await sendAttempt({
      thinkingDepth: activeDepth,
      includeThinkingParams: activeIncludeThinking
    })

    // Graceful retry without thinking parameters if the chosen non-reasoning model rejects reasoning_effort / thinking / think
    if (
      !attempt.res.ok &&
      attempt.res.status === 400 &&
      activeIncludeThinking &&
      /reasoning|thinking|think|unsupported|unknown|invalid_request/i.test(attempt.rawText)
    ) {
      activeIncludeThinking = false
      activeDepth = 'off'
      attempt = await sendAttempt({
        thinkingDepth: 'off',
        includeThinkingParams: false,
        maxTokensCap: activeMaxCap
      })
    }

    if (!attempt.res.ok && attempt.res.status === 400) {
      const cap = extractMaxTokensCapFromError(attempt.rawText, attempt.sentMaxTokens)
      if (cap) {
        activeMaxCap = cap
        attempt = await sendAttempt({
          thinkingDepth: activeDepth,
          includeThinkingParams: activeIncludeThinking,
          maxTokensCap: activeMaxCap
        })
      }
    }

    if (!attempt.res.ok) {
      const { res, latencyMs, rawText } = attempt
      if (res.status === 401 || res.status === 403) {
        return { ok: false, latencyMs, error: `鉴权失败 (${res.status})：请检查 API Key 是否有效或有余额` }
      }
      if (res.status === 404) {
        return { ok: false, latencyMs, error: `接口或模型不存在 (404)：请检查 Base URL 与模型名 "${params.model}"` }
      }
      if (res.status === 429) {
        return { ok: false, latencyMs, error: '请求过于频繁或额度不足 (429)，请稍后再试' }
      }
      return { ok: false, latencyMs, error: `模型服务返回错误 (${res.status})：${rawText.slice(0, 200)}` }
    }

    // Auto-recover when thinking exhausted max_tokens (leaving content empty) or transient empty stream occurred
    if (!attempt.content && !params.allowReasoningOnlyReply) {
      if (activeDepth !== 'off') {
        const fallbackDepth = stepDownThinkingDepth(activeDepth)
        const retryAttempt = await sendAttempt({
          thinkingDepth: fallbackDepth,
          includeThinkingParams: fallbackDepth !== 'off',
          maxTokensCap: activeMaxCap,
          stream: false
        })
        if (retryAttempt.res.ok && retryAttempt.content) {
          attempt = retryAttempt
        }
      } else if (useStream) {
        const retryAttempt = await sendAttempt({
          thinkingDepth: 'off',
          includeThinkingParams: false,
          maxTokensCap: activeMaxCap,
          stream: false
        })
        if (retryAttempt.res.ok && retryAttempt.content) {
          attempt = retryAttempt
        }
      }
    }

    const { latencyMs, rawText, content, reasoningContent, usage, finishReason, usedDepth } = attempt
    const effectiveContent =
      content ||
      (params.allowReasoningOnlyReply
        ? reasoningContent || (hasValidCompletionEnvelope(rawText) ? 'OK (推理模型已响应)' : '')
        : '')
    if (!effectiveContent) {
      if (reasoningContent || finishReason === 'length' || finishReason === 'max_tokens') {
        return {
          ok: false,
          latencyMs,
          error: '模型深度思考耗尽了输出长度上限，未能生成正文；建议切换更低的思考深度后重试'
        }
      }
      return { ok: false, latencyMs, error: '大模型返回内容为空，请稍后重试或检查模型配置' }
    }

    return {
      ok: true,
      content: effectiveContent,
      reasoningContent: reasoningContent || undefined,
      latencyMs,
      model: params.model,
      protocol: params.protocol,
      thinkingDepth: usedDepth,
      usage
    }
  } catch (err) {
    const tagged = err as Error & { __cancelledByUser?: boolean; __timedOut?: boolean }
    if (tagged.__cancelledByUser) {
      return { ok: false, cancelled: true, error: '已手动取消本次 AI 分析' }
    }
    const msg = tagged instanceof Error ? tagged.message : String(err)
    if (tagged.__timedOut || /abort/i.test(msg)) {
      return { ok: false, error: '大模型响应超时，建议切换为「极速 (关闭思考)」档位或检查网络后重试' }
    }
    if (/ECONNREFUSED|fetch failed/i.test(msg) && params.protocol === 'ollama') {
      return { ok: false, error: '无法连接本地 Ollama（请确认已启动 ollama serve 且端口为 11434）' }
    }
    return { ok: false, error: `网络请求失败：${msg}` }
  }
}

export async function testAiGatewayConnection(
  app: App,
  override?: Partial<AiGatewaySavePayload>
): Promise<AiGatewayTestResult> {
  const stored = await readStoredConfig(app)
  const { channel, secret } = resolveChannelAndKey(stored, override?.channelId, override?.keyId)
  const protocol = (override?.protocol ?? channel.protocol) as AiApiProtocol
  const baseUrl = String(override?.baseUrl ?? channel.baseUrl)
  const model = String(override?.model ?? channel.model)
  const apiKey = override?.apiKey && override.apiKey.trim().length > 0 ? override.apiKey.trim() : secret

  const res = await callLlmRaw({
    protocol,
    baseUrl,
    model,
    apiKey,
    thinkingDepth: 'off',
    systemPrompt: '你是连通性检测助手，请仅回复 OK。',
    userPrompt: 'ping',
    maxTokens: 96,
    timeoutMs: 22000,
    stream: false,
    allowReasoningOnlyReply: true
  })

  return {
    ok: res.ok,
    latencyMs: res.latencyMs,
    replyPreview: res.content?.slice(0, 40),
    error: res.error
  }
}

export async function runExternalLlmCompletion(
  app: App,
  systemPrompt: string,
  userPrompt: string,
  options?: AiLlmCompletionOptions & { onChunk?: (chunk: AiStreamChunkEvent) => void }
): Promise<AiLlmCompletionResult> {
  const stored = await readStoredConfig(app)
  if (!stored.enabled) {
    return { ok: false, error: '尚未启用外部大模型 API，无法使用 AI 分析，请先在模型配置中开启并保存。' }
  }
  const { channel, secret: apiKey } = resolveChannelAndKey(stored)
  const depth = options?.thinkingDepthOverride ? normalizeDepth(options.thinkingDepthOverride) : channel.thinkingDepth
  return callLlmRaw({
    protocol: channel.protocol,
    baseUrl: channel.baseUrl,
    model: channel.model,
    apiKey,
    thinkingDepth: depth,
    systemPrompt,
    userPrompt,
    messages: options?.messages,
    maxTokens: options?.maxTokens ?? 2048,
    stream: Boolean(options?.onChunk),
    requestId: options?.requestId,
    onChunk: options?.onChunk
  })
}
