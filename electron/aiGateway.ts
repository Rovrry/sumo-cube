import fs from 'node:fs/promises'
import path from 'node:path'
import { safeStorage, type App } from 'electron'
import type {
  AiApiProtocol,
  AiFetchedModelItem,
  AiFetchModelsResult,
  AiGatewayPublicConfig,
  AiGatewaySavePayload,
  AiGatewayTestResult,
  AiLlmCompletionResult,
  AiThinkingDepth
} from '../src/types/domain'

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
}

const VALID_DEPTHS: readonly AiThinkingDepth[] = ['off', 'low', 'medium', 'high']

const DEFAULT_STORED: StoredAiConfigFile = {
  enabled: false,
  presetId: 'deepseek',
  protocol: 'openai-compat',
  baseUrl: 'https://api.deepseek.com/v1',
  model: 'deepseek-chat',
  thinkingDepth: 'medium',
  pauseThresholdMode: 'auto',
  customPauseThresholdMs: 400
}

function normalizeDepth(val: unknown): AiThinkingDepth {
  return VALID_DEPTHS.includes(val as AiThinkingDepth) ? (val as AiThinkingDepth) : 'medium'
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

function decryptSecret(cfg: StoredAiConfigFile): string {
  if (cfg.apiKeyEncryptedBase64) {
    try {
      if (safeStorage.isEncryptionAvailable()) {
        return safeStorage.decryptString(Buffer.from(cfg.apiKeyEncryptedBase64, 'base64'))
      }
    } catch {
      return ''
    }
  }
  if (cfg.apiKeyFallbackBase64) {
    try {
      return Buffer.from(cfg.apiKeyFallbackBase64, 'base64').toString('utf8')
    } catch {
      return ''
    }
  }
  return ''
}

function getConfigPath(app: App): string {
  return path.join(app.getPath('userData'), 'cubebase-ai-gateway.json')
}

async function readStoredConfig(app: App): Promise<StoredAiConfigFile> {
  try {
    const raw = await fs.readFile(getConfigPath(app), 'utf8')
    const parsed = JSON.parse(raw) as Partial<StoredAiConfigFile>
    return {
      ...DEFAULT_STORED,
      ...parsed,
      thinkingDepth: normalizeDepth(parsed.thinkingDepth),
      customPauseThresholdMs: Math.max(200, Math.min(1200, Math.round(Number(parsed.customPauseThresholdMs) || 400)))
    }
  } catch {
    return { ...DEFAULT_STORED }
  }
}

export async function getPublicAiConfig(app: App): Promise<AiGatewayPublicConfig> {
  const cfg = await readStoredConfig(app)
  const key = decryptSecret(cfg)
  return {
    enabled: cfg.enabled,
    presetId: cfg.presetId,
    protocol: cfg.protocol,
    baseUrl: cfg.baseUrl,
    model: cfg.model,
    thinkingDepth: cfg.thinkingDepth,
    pauseThresholdMode: cfg.pauseThresholdMode,
    customPauseThresholdMs: cfg.customPauseThresholdMs,
    hasApiKey: key.length > 0,
    maskedApiKey: maskKey(key)
  }
}

export async function saveAiConfig(app: App, payload: AiGatewaySavePayload): Promise<AiGatewayPublicConfig> {
  const prev = await readStoredConfig(app)
  const next: StoredAiConfigFile = {
    ...prev,
    enabled: Boolean(payload.enabled),
    presetId: String(payload.presetId || prev.presetId),
    protocol:
      payload.protocol === 'anthropic' || payload.protocol === 'ollama' ? payload.protocol : 'openai-compat',
    baseUrl: String(payload.baseUrl || '').trim().replace(/\/+$/, ''),
    model: String(payload.model || '').trim(),
    thinkingDepth: normalizeDepth(payload.thinkingDepth),
    pauseThresholdMode: payload.pauseThresholdMode === 'manual' ? 'manual' : 'auto',
    customPauseThresholdMs: Math.max(200, Math.min(1200, Math.round(Number(payload.customPauseThresholdMs) || 400)))
  }

  if (payload.clearApiKey) {
    delete next.apiKeyEncryptedBase64
    delete next.apiKeyFallbackBase64
  } else if (typeof payload.apiKey === 'string' && payload.apiKey.trim().length > 0) {
    const enc = encryptSecret(payload.apiKey.trim())
    next.apiKeyEncryptedBase64 = enc.encrypted
    next.apiKeyFallbackBase64 = enc.fallback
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
  const match = rawText.match(/<think>([\s\S]*?)<\/think>/i)
  if (!match) return { content: rawText.trim() }
  const reasoning = match[1].trim()
  const content = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
  return { content, reasoning: reasoning || undefined }
}

/**
 * Fetches available models dynamically from the configured OpenAI-compatible, Anthropic, or Ollama gateway.
 */
export async function fetchGatewayModels(
  app: App,
  override?: Partial<AiGatewaySavePayload>
): Promise<AiFetchModelsResult> {
  const stored = await readStoredConfig(app)
  const protocol = (override?.protocol ?? stored.protocol) as AiApiProtocol
  const baseUrl = String(override?.baseUrl ?? stored.baseUrl)
  const apiKey =
    override?.apiKey && override.apiKey.trim().length > 0 ? override.apiKey.trim() : decryptSecret(stored)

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
          ownedBy: typeof rec.owned_by === 'string' ? rec.owned_by : undefined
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
        items.push({ id })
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

export function buildThinkingRequestBody(params: {
  protocol: AiApiProtocol
  model: string
  systemPrompt: string
  userPrompt: string
  thinkingDepth: AiThinkingDepth
  maxTokens: number
  includeThinkingParams: boolean
}): Record<string, unknown> {
  const depth = params.includeThinkingParams ? params.thinkingDepth : 'off'

  if (params.protocol === 'anthropic') {
    if (depth !== 'off') {
      const budgetMap: Record<Exclude<AiThinkingDepth, 'off'>, number> = {
        low: 1024,
        medium: 4096,
        high: 8192
      }
      const budget = budgetMap[depth]
      return {
        model: params.model,
        max_tokens: budget + Math.max(1800, params.maxTokens),
        thinking: { type: 'enabled', budget_tokens: budget },
        system: params.systemPrompt,
        messages: [{ role: 'user', content: params.userPrompt }]
      }
    }
    return {
      model: params.model,
      max_tokens: params.maxTokens,
      temperature: 0.3,
      system: params.systemPrompt,
      messages: [{ role: 'user', content: params.userPrompt }]
    }
  }

  const baseBody: Record<string, unknown> = {
    model: params.model,
    max_tokens: depth === 'high' ? 4800 : depth === 'medium' ? 3400 : depth === 'low' ? 2400 : params.maxTokens,
    messages: [
      { role: 'system', content: params.systemPrompt },
      { role: 'user', content: params.userPrompt }
    ]
  }

  if (depth === 'off') {
    baseBody.temperature = 0.3
  } else if (params.protocol === 'ollama') {
    baseBody.think = true
  } else {
    baseBody.reasoning_effort = depth
  }
  return baseBody
}

async function callLlmRaw(params: {
  protocol: AiApiProtocol
  baseUrl: string
  model: string
  apiKey: string
  thinkingDepth: AiThinkingDepth
  systemPrompt: string
  userPrompt: string
  maxTokens?: number
  timeoutMs?: number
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
  if (params.protocol === 'anthropic') {
    headers['x-api-key'] = params.apiKey.trim()
    headers['anthropic-version'] = '2023-06-01'
  } else if (params.apiKey.trim()) {
    headers.Authorization = `Bearer ${params.apiKey.trim()}`
  }

  const maxTokens = params.maxTokens ?? 1800
  const timeoutMs = params.timeoutMs ?? (params.thinkingDepth === 'high' ? 90000 : 60000)

  const sendAttempt = async (includeThinkingParams: boolean) => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    const t0 = Date.now()
    try {
      const bodyObj = buildThinkingRequestBody({
        protocol: params.protocol,
        model: params.model,
        systemPrompt: params.systemPrompt,
        userPrompt: params.userPrompt,
        thinkingDepth: params.thinkingDepth,
        maxTokens,
        includeThinkingParams
      })
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(bodyObj),
        signal: controller.signal
      })
      const latencyMs = Math.max(1, Date.now() - t0)
      const rawText = await res.text()
      return { res, latencyMs, rawText }
    } finally {
      clearTimeout(timer)
    }
  }

  try {
    let attempt = await sendAttempt(params.thinkingDepth !== 'off')

    // Graceful retry without thinking parameters if the chosen non-reasoning model rejects reasoning_effort / thinking / think
    if (
      !attempt.res.ok &&
      attempt.res.status === 400 &&
      params.thinkingDepth !== 'off' &&
      /reasoning|thinking|think|unsupported|unknown|invalid_request/i.test(attempt.rawText)
    ) {
      attempt = await sendAttempt(false)
    }

    const { res, latencyMs, rawText } = attempt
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
      return { ok: false, latencyMs, error: `模型服务返回错误 (${res.status})：${rawText.slice(0, 200)}` }
    }

    const json = JSON.parse(rawText) as Record<string, unknown>
    let content = ''
    let reasoningContent = ''

    if (params.protocol === 'anthropic') {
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
      content = textParts.join('\n').trim()
      reasoningContent = thinkParts.join('\n\n').trim()
    } else {
      const choices = Array.isArray(json.choices) ? json.choices : []
      const first = choices[0] as {
        message?: { content?: unknown; reasoning_content?: unknown; reasoning?: unknown }
      } | undefined
      const rawContent = typeof first?.message?.content === 'string' ? first.message.content : ''
      const split = splitInlineThinkTags(rawContent)
      content = split.content
      const explicitReason =
        typeof first?.message?.reasoning_content === 'string'
          ? first.message.reasoning_content.trim()
          : typeof first?.message?.reasoning === 'string'
            ? first.message.reasoning.trim()
            : ''
      reasoningContent = explicitReason || split.reasoning || ''
    }

    if (!content) {
      return { ok: false, latencyMs, error: '大模型返回内容为空，请确认模型名配置正确' }
    }

    return {
      ok: true,
      content,
      reasoningContent: reasoningContent || undefined,
      latencyMs,
      model: params.model,
      protocol: params.protocol,
      thinkingDepth: params.thinkingDepth
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (/abort/i.test(msg)) {
      return { ok: false, error: '大模型思考或请求超时，请降低思考深度或检查网络后重试' }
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
  const protocol = (override?.protocol ?? stored.protocol) as AiApiProtocol
  const baseUrl = String(override?.baseUrl ?? stored.baseUrl)
  const model = String(override?.model ?? stored.model)
  const apiKey =
    override?.apiKey && override.apiKey.trim().length > 0 ? override.apiKey.trim() : decryptSecret(stored)

  const res = await callLlmRaw({
    protocol,
    baseUrl,
    model,
    apiKey,
    thinkingDepth: 'off',
    systemPrompt: '你是连通性检测助手，请仅回复 OK。',
    userPrompt: 'ping',
    maxTokens: 16,
    timeoutMs: 18000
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
  userPrompt: string
): Promise<AiLlmCompletionResult> {
  const stored = await readStoredConfig(app)
  if (!stored.enabled) {
    return { ok: false, error: '尚未启用外部大模型 API，无法使用 AI 分析，请先在模型配置中开启并保存。' }
  }
  const apiKey = decryptSecret(stored)
  return callLlmRaw({
    protocol: stored.protocol,
    baseUrl: stored.baseUrl,
    model: stored.model,
    apiKey,
    thinkingDepth: stored.thinkingDepth,
    systemPrompt,
    userPrompt,
    maxTokens: 2000
  })
}
