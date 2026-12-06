import fs from 'node:fs/promises'
import path from 'node:path'
import { safeStorage, type App } from 'electron'
import type {
  AiApiProtocol,
  AiGatewayPublicConfig,
  AiGatewaySavePayload,
  AiGatewayTestResult,
  AiLlmCompletionResult
} from '../src/types/domain'

interface StoredAiConfigFile {
  enabled: boolean
  presetId: string
  protocol: AiApiProtocol
  baseUrl: string
  model: string
  pauseThresholdMode: 'auto' | 'manual'
  customPauseThresholdMs: number
  apiKeyEncryptedBase64?: string
  apiKeyFallbackBase64?: string
}

const DEFAULT_STORED: StoredAiConfigFile = {
  enabled: false,
  presetId: 'deepseek',
  protocol: 'openai-compat',
  baseUrl: 'https://api.deepseek.com/v1',
  model: 'deepseek-chat',
  pauseThresholdMode: 'auto',
  customPauseThresholdMs: 400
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
    // Fall through to local base64 obfuscation if Linux keyring is unavailable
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

async function callLlmRaw(params: {
  protocol: AiApiProtocol
  baseUrl: string
  model: string
  apiKey: string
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
    return { ok: false, error: '请填写模型名称（例如 deepseek-chat / qwen-plus / claude-sonnet-4-20250514 / qwen2.5:7b）' }
  }
  if (params.protocol !== 'ollama' && !params.apiKey.trim()) {
    return { ok: false, error: '尚未填写 API Key，请先配置密钥或切换为本地 Ollama 免 Key 模式' }
  }

  const endpoint = buildCompletionEndpoint(params.protocol, urlCheck.normalized)
  const t0 = Date.now()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 45000)

  try {
    let headers: Record<string, string>
    let body: string

    if (params.protocol === 'anthropic') {
      headers = {
        'Content-Type': 'application/json',
        'x-api-key': params.apiKey,
        'anthropic-version': '2023-06-01'
      }
      body = JSON.stringify({
        model: params.model,
        max_tokens: params.maxTokens ?? 1400,
        temperature: 0.3,
        system: params.systemPrompt,
        messages: [{ role: 'user', content: params.userPrompt }]
      })
    } else {
      headers = {
        'Content-Type': 'application/json'
      }
      if (params.apiKey.trim()) {
        headers.Authorization = `Bearer ${params.apiKey.trim()}`
      }
      body = JSON.stringify({
        model: params.model,
        temperature: 0.3,
        max_tokens: params.maxTokens ?? 1400,
        messages: [
          { role: 'system', content: params.systemPrompt },
          { role: 'user', content: params.userPrompt }
        ]
      })
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body,
      signal: controller.signal
    })

    const latencyMs = Math.max(1, Date.now() - t0)
    const rawText = await res.text()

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
      return { ok: false, latencyMs, error: `模型服务返回错误 (${res.status})：${rawText.slice(0, 180)}` }
    }

    const json = JSON.parse(rawText) as Record<string, unknown>
    let content = ''

    if (params.protocol === 'anthropic') {
      const blocks = Array.isArray(json.content) ? json.content : []
      content = blocks
        .map((b) => (b && typeof b === 'object' && 'text' in b ? String((b as { text: unknown }).text) : ''))
        .join('\n')
        .trim()
    } else {
      const choices = Array.isArray(json.choices) ? json.choices : []
      const first = choices[0] as { message?: { content?: unknown } } | undefined
      content = typeof first?.message?.content === 'string' ? first.message.content.trim() : ''
    }

    if (!content) {
      return { ok: false, latencyMs, error: '大模型返回内容为空，请确认模型名配置正确' }
    }

    return {
      ok: true,
      content,
      latencyMs,
      model: params.model,
      protocol: params.protocol
    }
  } catch (err) {
    const latencyMs = Math.max(1, Date.now() - t0)
    const msg = err instanceof Error ? err.message : String(err)
    if (/abort/i.test(msg)) {
      return { ok: false, latencyMs, error: '请求超时（45秒无响应），请检查网络或模型服务状态' }
    }
    if (/ECONNREFUSED|fetch failed/i.test(msg) && params.protocol === 'ollama') {
      return { ok: false, latencyMs, error: '无法连接本地 Ollama（请确认已启动 ollama serve 且端口为 11434）' }
    }
    return { ok: false, latencyMs, error: `网络请求失败：${msg}` }
  } finally {
    clearTimeout(timer)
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
    return { ok: false, error: '未启用外部大模型（已自动使用本地 L1–L3 离线引擎）' }
  }
  const apiKey = decryptSecret(stored)
  return callLlmRaw({
    protocol: stored.protocol,
    baseUrl: stored.baseUrl,
    model: stored.model,
    apiKey,
    systemPrompt,
    userPrompt,
    maxTokens: 1500,
    timeoutMs: 45000
  })
}
