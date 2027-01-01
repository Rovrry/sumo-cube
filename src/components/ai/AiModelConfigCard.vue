<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  Brain,
  Check,
  CheckCircle2,
  ChevronRight,
  Eye,
  EyeOff,
  KeyRound,
  Layers,
  PlugZap,
  Plus,
  RefreshCw,
  Save,
  Search,
  Server,
  Trash2,
  X,
  XCircle
} from 'lucide-vue-next'
import GlassLens from '@/components/common/GlassLens.vue'
import ModalWaterGlass from '@/components/common/ModalWaterGlass.vue'
import {
  AI_MODEL_PRESETS,
  AI_THINKING_DEPTH_OPTIONS,
  resolveThinkingDepthOptions,
  type AiApiProtocol,
  type PauseThresholdMode
} from '@/core/aiSolveAnalyzer'
import { useI18n } from '@/i18n'
import { useSettingStore } from '@/stores/settingStore'
import { useSmartCubeStore } from '@/stores/smartCubeStore'
import { useUiStore } from '@/stores/uiStore'
import type { AiChannelSavePayload, AiFetchedModelItem, AiThinkingDepth } from '@/types/domain'

const props = defineProps<{
  compact?: boolean
}>()

const emit = defineEmits<{
  (e: 'saved'): void
}>()

interface DraftKeyItem {
  id: string
  label: string
  maskedKey: string
  /** Set only for unsaved newly-added keys in the current editing session */
  pendingSecret?: string
}

interface DraftChannelItem {
  id: string
  name: string
  presetId: string
  protocol: AiApiProtocol
  baseUrl: string
  model: string
  thinkingDepth: AiThinkingDepth
  supportedThinkingLevels?: AiThinkingDepth[]
  keys: DraftKeyItem[]
  activeKeyId: string | null
}

const { isEn } = useI18n()
const settings = useSettingStore()
const smartStore = useSmartCubeStore()
const uiStore = useUiStore()
const isDark = computed(() => settings.themeMode === 'dark')

const enabled = ref(false)
const pauseThresholdMode = ref<PauseThresholdMode>('auto')
const customPauseThresholdMs = ref(400)

const channels = ref<DraftChannelItem[]>([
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
])
const activeChannelId = ref('ch-default')

// Secondary liquid-glass modal states
const protocolModalOpen = ref(false)
const addKeyModalOpen = ref(false)
const modelsModalOpen = ref(false)

// Add Key modal inputs
const apiKeyInput = ref('')
const apiKeyLabelInput = ref('')
const showSecretInModal = ref(false)

// Fetched Models modal state
const fetchedModels = ref<AiFetchedModelItem[]>([])
const modelFilter = ref('')
const fetchingModels = ref(false)
const fetchModelsError = ref('')

const saving = ref(false)
const testing = ref(false)
const testResult = ref<{ ok: boolean; text: string } | null>(null)

const PROTOCOL_OPTIONS: ReadonlyArray<{
  id: AiApiProtocol
  labelZh: string
  labelEn: string
  badgeZh: string
  badgeEn: string
  hintZh: string
  hintEn: string
}> = [
  {
    id: 'openai-compat',
    labelZh: 'OpenAI 兼容协议',
    labelEn: 'OpenAI Compatible',
    badgeZh: '/chat/completions',
    badgeEn: '/chat/completions',
    hintZh: '适用于 DeepSeek、OpenRouter、硅基流动、OneAPI 等绝大多数中转与官方接口',
    hintEn: 'Works with DeepSeek, OpenRouter, SiliconFlow, vLLM, and OpenAI relays'
  },
  {
    id: 'anthropic',
    labelZh: 'Claude Anthropic 原生',
    labelEn: 'Claude Anthropic Native',
    badgeZh: '/messages',
    badgeEn: '/messages',
    hintZh: '使用 x-api-key 与原生 thinking.budget_tokens 协议调用 Claude 系列模型',
    hintEn: 'Uses x-api-key and native thinking.budget_tokens for Claude models'
  },
  {
    id: 'ollama',
    labelZh: '本地 Ollama',
    labelEn: 'Local Ollama',
    badgeZh: '免 API Key',
    badgeEn: 'No API Key',
    hintZh: '直连本机或局域网 Ollama 服务（默认 http://127.0.0.1:11434/v1）',
    hintEn: 'Direct local or LAN Ollama server (default http://127.0.0.1:11434/v1)'
  }
]

function maskLocalKey(raw: string): string {
  const t = raw.trim()
  if (!t) return ''
  if (t.length <= 8) return '••••••••'
  return `${t.slice(0, 4)}••••${t.slice(-4)}`
}

const activeChannel = computed<DraftChannelItem>(() => {
  return channels.value.find((c) => c.id === activeChannelId.value) ?? channels.value[0]
})

const availableProtocolOptions = computed(() =>
  activeChannel.value.presetId === 'deepseek'
    ? PROTOCOL_OPTIONS.filter((item) => item.id !== 'ollama')
    : PROTOCOL_OPTIONS
)

const activeProtocolOption = computed(
  () =>
    availableProtocolOptions.value.find((item) => item.id === activeChannel.value.protocol) ??
    availableProtocolOptions.value[0]
)

const activeKeyEntry = computed<DraftKeyItem | null>(() => {
  const ch = activeChannel.value
  if (!ch.keys.length) return null
  return ch.keys.find((k) => k.id === ch.activeKeyId) ?? ch.keys[0]
})

const activeThinkingOptions = computed(() =>
  resolveThinkingDepthOptions(activeChannel.value.supportedThinkingLevels)
)

const isGatewayProvidedDepth = computed(
  () =>
    Array.isArray(activeChannel.value.supportedThinkingLevels) &&
    activeChannel.value.supportedThinkingLevels.length > 0
)

const thinkingGridClass = computed(() => {
  const n = activeThinkingOptions.value.length
  if (n <= 2) return 'grid-cols-2'
  if (n === 3) return 'grid-cols-3'
  if (n === 4) return 'grid-cols-2 sm:grid-cols-4'
  if (n === 5) return 'grid-cols-3 sm:grid-cols-5'
  if (n === 6) return 'grid-cols-3 sm:grid-cols-6'
  return 'grid-cols-4 sm:grid-cols-7'
})

function syncThinkingLevelsForModel(modelId: string, models: AiFetchedModelItem[]) {
  const ch = activeChannel.value
  const matched = models.find((m) => m.id === modelId.trim())
  if (matched?.thinkingLevels && matched.thinkingLevels.length > 0) {
    ch.supportedThinkingLevels = [...matched.thinkingLevels]
    if (!matched.thinkingLevels.includes(ch.thinkingDepth)) {
      ch.thinkingDepth = matched.thinkingLevels[0] ?? 'off'
    }
  } else if (matched) {
    // Gateway returned this model without thinking-level metadata -> keep all 6 default tiers
    ch.supportedThinkingLevels = undefined
  }
}

let silentProbeToken = 0
async function probeGatewayThinkingLevelsSilently() {
  if (typeof import.meta !== 'undefined' && import.meta.env?.MODE === 'test') return
  const ch = activeChannel.value
  if (!ch.baseUrl.trim()) return
  if (ch.protocol !== 'ollama' && ch.keys.length === 0 && !apiKeyInput.value.trim()) return
  const token = ++silentProbeToken
  const targetChannelId = ch.id
  try {
    const res = await smartStore.fetchAiGatewayModels({
      channelId: ch.id,
      keyId: ch.activeKeyId ?? undefined,
      protocol: ch.protocol,
      baseUrl: ch.baseUrl,
      apiKey: resolveOverrideApiKey()
    })
    if (token !== silentProbeToken || activeChannel.value.id !== targetChannelId) return
    if (!res.ok || res.models.length === 0) return
    fetchedModels.value = res.models
    syncThinkingLevelsForModel(activeChannel.value.model, res.models)
  } catch {
    // Silent background probe: keep existing default tiers on any error
  }
}

const filteredFetchedModels = computed(() => {
  const kw = modelFilter.value.trim().toLowerCase()
  if (!kw) return fetchedModels.value
  return fetchedModels.value.filter(
    (m) => m.id.toLowerCase().includes(kw) || (m.label && m.label.toLowerCase().includes(kw))
  )
})

function selectProtocol(next: AiApiProtocol) {
  activeChannel.value.protocol = next
  protocolModalOpen.value = false
}

function handleEscKeydown(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  if (modelsModalOpen.value) {
    modelsModalOpen.value = false
  } else if (addKeyModalOpen.value) {
    addKeyModalOpen.value = false
  } else if (protocolModalOpen.value) {
    protocolModalOpen.value = false
  }
}

function syncFromStore() {
  const c = smartStore.aiConfig
  enabled.value = c.enabled
  pauseThresholdMode.value = c.pauseThresholdMode
  customPauseThresholdMs.value = c.customPauseThresholdMs

  if (Array.isArray(c.channels) && c.channels.length > 0) {
    channels.value = c.channels.map((ch) => ({
      id: ch.id,
      name: ch.name,
      presetId: ch.presetId,
      protocol: ch.presetId === 'deepseek' && ch.protocol === 'ollama' ? 'openai-compat' : ch.protocol,
      baseUrl: ch.baseUrl,
      model: ch.model,
      thinkingDepth: ch.thinkingDepth || 'off',
      supportedThinkingLevels: ch.supportedThinkingLevels ? [...ch.supportedThinkingLevels] : undefined,
      keys: ch.keys.map((k) => ({
        id: k.id,
        label: k.label,
        maskedKey: k.maskedKey
      })),
      activeKeyId: ch.activeKeyId
    }))
    activeChannelId.value =
      c.activeChannelId && channels.value.some((ch) => ch.id === c.activeChannelId)
        ? c.activeChannelId
        : channels.value[0].id
  } else {
    const fallbackProtocol = c.presetId === 'deepseek' && c.protocol === 'ollama' ? 'openai-compat' : c.protocol
    const fallbackKeys: DraftKeyItem[] = c.hasApiKey
      ? [{ id: 'key-default', label: isEn.value ? 'Default Key' : '默认 Key', maskedKey: c.maskedApiKey || '••••••••' }]
      : []
    channels.value = [
      {
        id: c.activeChannelId || 'ch-default',
        name: c.presetId === 'deepseek' ? 'DeepSeek' : isEn.value ? 'Custom Channel 1' : '自定义渠道 1',
        presetId: c.presetId,
        protocol: fallbackProtocol,
        baseUrl: c.baseUrl,
        model: c.model,
        thinkingDepth: c.thinkingDepth || 'off',
        supportedThinkingLevels: c.supportedThinkingLevels ? [...c.supportedThinkingLevels] : undefined,
        keys: fallbackKeys,
        activeKeyId: fallbackKeys[0]?.id ?? null
      }
    ]
    activeChannelId.value = channels.value[0].id
  }
}

watch(
  () => smartStore.aiConfig,
  () => syncFromStore(),
  { deep: true }
)

onMounted(async () => {
  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', handleEscKeydown)
  }
  if (!smartStore.aiConfigLoaded) {
    await smartStore.loadAiConfig()
  }
  syncFromStore()
  void probeGatewayThinkingLevelsSilently()
})

onBeforeUnmount(() => {
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', handleEscKeydown)
  }
})

function switchChannel(id: string) {
  if (activeChannelId.value === id) return
  activeChannelId.value = id
  apiKeyInput.value = ''
  apiKeyLabelInput.value = ''
  fetchedModels.value = []
  fetchModelsError.value = ''
  testResult.value = null
  protocolModalOpen.value = false
  addKeyModalOpen.value = false
  modelsModalOpen.value = false
  void probeGatewayThinkingLevelsSilently()
}

function handleAddChannel() {
  const hasDeepseek = channels.value.some((c) => c.presetId === 'deepseek')
  const preset = hasDeepseek
    ? AI_MODEL_PRESETS.find((p) => p.id === 'custom') ?? AI_MODEL_PRESETS[0]
    : AI_MODEL_PRESETS.find((p) => p.id === 'deepseek') ?? AI_MODEL_PRESETS[0]
  const nextIndex = channels.value.length + 1
  const newId = `ch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  const newChannel: DraftChannelItem = {
    id: newId,
    name: preset.id === 'deepseek' ? 'DeepSeek' : isEn.value ? `Custom Channel ${nextIndex}` : `自定义渠道 ${nextIndex}`,
    presetId: preset.id,
    protocol: preset.protocol,
    baseUrl: preset.baseUrl,
    model: preset.defaultModel,
    thinkingDepth: 'off',
    keys: [],
    activeKeyId: null
  }
  channels.value.push(newChannel)
  switchChannel(newId)
}

function handleDeleteActiveChannel() {
  if (channels.value.length <= 1) return
  const idx = channels.value.findIndex((c) => c.id === activeChannelId.value)
  if (idx < 0) return
  channels.value.splice(idx, 1)
  const fallback = channels.value[Math.max(0, idx - 1)] ?? channels.value[0]
  switchChannel(fallback.id)
}

function applyPreset(id: string) {
  const ch = activeChannel.value
  ch.presetId = id
  const found = AI_MODEL_PRESETS.find((p) => p.id === id)
  if (!found) return
  ch.protocol = found.protocol
  if (id === 'deepseek') {
    if (!ch.name.trim() || ch.name.startsWith('自定义渠道') || ch.name.startsWith('Custom Channel')) {
      ch.name = 'DeepSeek'
    }
  } else if (ch.name === 'DeepSeek') {
    const idx = Math.max(1, channels.value.findIndex((c) => c.id === ch.id) + 1)
    ch.name = isEn.value ? `Custom Channel ${idx}` : `自定义渠道 ${idx}`
  }
  if (found.baseUrl) ch.baseUrl = found.baseUrl
  if (found.defaultModel) ch.model = found.defaultModel
  ch.supportedThinkingLevels = undefined
  fetchedModels.value = []
  fetchModelsError.value = ''
  testResult.value = null
}

function openAddKeyModal() {
  apiKeyInput.value = ''
  apiKeyLabelInput.value = ''
  showSecretInModal.value = false
  addKeyModalOpen.value = true
}

function handleAddApiKey(): boolean {
  const secret = apiKeyInput.value.trim()
  if (!secret) {
    uiStore.notify(isEn.value ? 'Please paste an API Key first' : '请先粘贴 API Key', 'info', 1600)
    return false
  }
  const ch = activeChannel.value
  const label = apiKeyLabelInput.value.trim() || `Key #${ch.keys.length + 1}`
  const newKey: DraftKeyItem = {
    id: `key-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    label,
    maskedKey: maskLocalKey(secret),
    pendingSecret: secret
  }
  ch.keys.push(newKey)
  ch.activeKeyId = newKey.id
  apiKeyInput.value = ''
  apiKeyLabelInput.value = ''
  addKeyModalOpen.value = false
  uiStore.notify(isEn.value ? `Added key "${label}"` : `已添加密钥「${label}」`, 'success', 1500)
  return true
}

function selectActiveKey(keyId: string) {
  activeChannel.value.activeKeyId = keyId
  testResult.value = null
}

function removeKey(keyId: string) {
  const ch = activeChannel.value
  const idx = ch.keys.findIndex((k) => k.id === keyId)
  if (idx < 0) return
  ch.keys.splice(idx, 1)
  if (ch.activeKeyId === keyId) {
    ch.activeKeyId = ch.keys[Math.max(0, idx - 1)]?.id ?? ch.keys[0]?.id ?? null
  }
}

function resolveOverrideApiKey(): string | undefined {
  const typed = apiKeyInput.value.trim()
  if (typed) return typed
  return activeKeyEntry.value?.pendingSecret
}

function buildSaveChannelsPayload(): AiChannelSavePayload[] {
  return channels.value.map((ch) => ({
    id: ch.id,
    name: ch.name.trim() || (ch.presetId === 'deepseek' ? 'DeepSeek' : '自定义渠道'),
    presetId: ch.presetId,
    protocol: ch.protocol,
    baseUrl: ch.baseUrl.trim(),
    model: ch.model.trim(),
    thinkingDepth: ch.thinkingDepth,
    supportedThinkingLevels: ch.supportedThinkingLevels ? [...ch.supportedThinkingLevels] : [],
    activeKeyId: ch.activeKeyId,
    keys: ch.keys.map((k) => ({
      id: k.id,
      label: k.label.trim() || 'Key',
      apiKey: k.pendingSecret
    }))
  }))
}

async function handleFetchModels() {
  modelsModalOpen.value = true
  fetchingModels.value = true
  fetchModelsError.value = ''
  try {
    const ch = activeChannel.value
    const res = await smartStore.fetchAiGatewayModels({
      channelId: ch.id,
      keyId: ch.activeKeyId ?? undefined,
      protocol: ch.protocol,
      baseUrl: ch.baseUrl,
      apiKey: resolveOverrideApiKey()
    })
    if (!res.ok) {
      fetchModelsError.value = res.error || (isEn.value ? 'Failed to fetch gateway models' : '未能拉取模型列表')
      return
    }
    fetchedModels.value = res.models
    modelFilter.value = ''
    if (!ch.model.trim() && res.models[0]) {
      ch.model = res.models[0].id
    }
    syncThinkingLevelsForModel(ch.model, res.models)
    uiStore.notify(
      isEn.value ? `Fetched ${res.models.length} models from gateway` : `已从网关拉取 ${res.models.length} 个可用模型`,
      'success',
      1800
    )
  } finally {
    fetchingModels.value = false
  }
}

function pickFetchedModel(modelId: string) {
  activeChannel.value.model = modelId
  syncThinkingLevelsForModel(modelId, fetchedModels.value)
  modelsModalOpen.value = false
}

async function handleSave(clearCurrentChannelKeys = false) {
  saving.value = true
  try {
    if (!clearCurrentChannelKeys && apiKeyInput.value.trim()) {
      handleAddApiKey()
    }
    if (clearCurrentChannelKeys) {
      activeChannel.value.keys = []
      activeChannel.value.activeKeyId = null
    }

    const ch = activeChannel.value
    await smartStore.saveAiGatewayConfig({
      enabled: enabled.value,
      presetId: ch.presetId,
      protocol: ch.protocol,
      baseUrl: ch.baseUrl,
      model: ch.model,
      thinkingDepth: ch.thinkingDepth,
      pauseThresholdMode: pauseThresholdMode.value,
      customPauseThresholdMs: customPauseThresholdMs.value,
      activeChannelId: ch.id,
      channels: buildSaveChannelsPayload(),
      clearApiKey: clearCurrentChannelKeys
    })
    apiKeyInput.value = ''
    apiKeyLabelInput.value = ''
    uiStore.notify(
      clearCurrentChannelKeys
        ? isEn.value
          ? 'Cleared API keys for current channel'
          : '已清除当前渠道的 API Key'
        : isEn.value
          ? 'AI channels & keys saved locally'
          : 'AI 多渠道与密钥配置已保存',
      'success',
      2000
    )
    emit('saved')
  } catch (err) {
    uiStore.notify(`保存失败：${err instanceof Error ? err.message : String(err)}`, 'error')
  } finally {
    saving.value = false
  }
}

async function handleTestConnection() {
  testing.value = true
  testResult.value = null
  try {
    const ch = activeChannel.value
    const res = await smartStore.testAiGatewayConfig({
      channelId: ch.id,
      keyId: ch.activeKeyId ?? undefined,
      protocol: ch.protocol,
      baseUrl: ch.baseUrl,
      model: ch.model,
      apiKey: resolveOverrideApiKey()
    })
    if (res.ok) {
      testResult.value = {
        ok: true,
        text: isEn.value
          ? `Connected (${res.latencyMs ?? 0} ms · Reply: ${res.replyPreview || 'OK'})`
          : `连通成功（${res.latencyMs ?? 0} ms · 回复: ${res.replyPreview || 'OK'}）`
      }
    } else {
      testResult.value = {
        ok: false,
        text: res.error || (isEn.value ? 'Connection test failed' : '连通性测试失败')
      }
    }
  } finally {
    testing.value = false
  }
}

function liquidModalShellStyle() {
  return {
    isolation: 'isolate' as const,
    transform: 'translateZ(0)',
    background: isDark.value ? '#12151f' : '#f4f7fc',
    borderColor: isDark.value ? 'rgba(255, 255, 255, 0.2)' : 'rgba(255, 255, 255, 0.72)'
  }
}

function liquidVeilStyle() {
  return {
    background: isDark.value
      ? 'linear-gradient(165deg, rgba(22, 26, 36, 0.58) 0%, rgba(14, 17, 25, 0.74) 100%)'
      : 'linear-gradient(165deg, rgba(255, 255, 255, 0.68) 0%, rgba(242, 246, 252, 0.80) 100%)'
  }
}

function liquidRimStyle() {
  return {
    boxShadow: isDark.value
      ? 'inset 0 1px 0 rgba(255, 255, 255, 0.28), inset 0 -1px 0 rgba(255, 255, 255, 0.06)'
      : 'inset 0 1px 0 rgba(255, 255, 255, 0.95), inset 0 -1px 0 rgba(15, 23, 42, 0.06)'
  }
}

function modalDividerStyle() {
  return {
    borderColor: isDark.value ? 'rgba(255, 255, 255, 0.12)' : 'rgba(15, 23, 42, 0.09)'
  }
}
</script>

<template>
  <div
    data-testid="ai-model-config-card"
    class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex flex-col gap-3"
    :class="props.compact ? 'p-3' : 'p-4'"
  >
    <!-- Enable External LLM Toggle -->
    <div class="flex items-center justify-between gap-2">
      <div class="min-w-0">
        <div class="text-[12.5px] font-semibold text-[var(--text-primary)]">
          {{ isEn ? 'Enable External LLM API' : '启用外部大模型 API' }}
        </div>
        <div class="text-[11px] text-[var(--text-muted)]">
          {{ isEn ? 'Supports multi-channel LLM endpoints & multi-key pools on Desktop & Android.' : '支持多渠道大模型切换与同端点多 Key 备注管理（桌面端与手机端均可直连）' }}
        </div>
      </div>
      <button
        type="button"
        data-testid="ai-enable-toggle"
        class="shrink-0 h-7 px-3 rounded-full text-[11px] font-semibold border transition-colors"
        :class="
          enabled
            ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
        "
        @click="enabled = !enabled"
      >
        {{ enabled ? (isEn ? 'Enabled' : '已开启') : (isEn ? 'Disabled' : '未开启') }}
      </button>
    </div>

    <!-- Multi-Channel Switcher Bar -->
    <div class="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 flex flex-col gap-2">
      <div class="flex items-center justify-between gap-2">
        <span class="text-[11px] font-semibold text-[var(--text-secondary)] inline-flex items-center gap-1.5">
          <Layers class="w-3.5 h-3.5 text-[var(--accent)]" />
          {{ isEn ? `AI Channels (${channels.length})` : `大模型渠道 (${channels.length})` }}
        </span>
        <div class="flex items-center gap-1.5">
          <button
            v-if="channels.length > 1"
            type="button"
            data-testid="ai-delete-channel-btn"
            class="h-6 px-2 rounded-md border border-rose-500/30 text-[10.5px] font-medium text-rose-500 hover:bg-rose-500/10 inline-flex items-center gap-1 transition-colors"
            @click="handleDeleteActiveChannel"
          >
            <Trash2 class="w-3 h-3" />
            <span>{{ isEn ? 'Delete' : '删除当前' }}</span>
          </button>
          <button
            type="button"
            data-testid="ai-add-channel-btn"
            class="h-6 px-2.5 rounded-md border border-[var(--accent)]/45 bg-[var(--accent-soft)] text-[10.5px] font-semibold text-[var(--accent)] hover:opacity-90 inline-flex items-center gap-1 transition-opacity"
            @click="handleAddChannel"
          >
            <Plus class="w-3 h-3" />
            <span>{{ isEn ? 'Add Channel' : '添加渠道' }}</span>
          </button>
        </div>
      </div>

      <div class="flex flex-wrap gap-1.5" data-testid="ai-channel-list">
        <button
          v-for="ch in channels"
          :key="ch.id"
          type="button"
          :data-testid="`ai-channel-tab-${ch.id}`"
          class="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-left text-[11px] transition-colors"
          :class="
            activeChannel.id === ch.id
              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
              : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--accent)]/60'
          "
          @click="switchChannel(ch.id)"
        >
          <span
            class="h-1.5 w-1.5 shrink-0 rounded-full"
            :class="ch.keys.length > 0 || ch.protocol === 'ollama' ? 'bg-emerald-500' : 'bg-slate-400/60'"
          />
          <span class="truncate max-w-[118px]">{{ ch.name }}</span>
          <span
            v-if="ch.protocol !== 'ollama'"
            class="shrink-0 rounded px-1 py-0.5 font-mono text-[9.5px] opacity-80"
            style="background: rgba(148, 163, 184, 0.14)"
          >
            {{ ch.keys.length }}K
          </span>
        </button>
      </div>
    </div>

    <!-- Active Channel Name + Quick Vendor Presets -->
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
      <div class="flex flex-col gap-1">
        <label class="text-[11px] text-[var(--text-muted)]">{{ isEn ? 'Channel Name' : '当前渠道名称' }}</label>
        <input
          v-model="activeChannel.name"
          data-testid="ai-channel-name-input"
          type="text"
          :placeholder="isEn ? 'e.g. DeepSeek / OpenRouter' : '如：DeepSeek / 硅基流动 / 中转站'"
          class="h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[12px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
        />
      </div>

      <div class="flex flex-col gap-1">
        <span class="text-[11px] text-[var(--text-muted)]">{{ isEn ? 'Quick Template' : '快速套用模板' }}</span>
        <div class="flex flex-wrap items-center gap-1.5 h-8">
          <button
            v-for="p in AI_MODEL_PRESETS"
            :key="p.id"
            type="button"
            :data-testid="`ai-preset-${p.id}`"
            class="h-8 px-2.5 rounded-lg border text-[11px] font-medium transition-colors"
            :class="
              activeChannel.presetId === p.id
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--accent)]'
            "
            :title="p.hint"
            @click="applyPreset(p.id)"
          >
            {{ p.label }}
          </button>
        </div>
      </div>
    </div>

    <!-- Protocol (Triggers Secondary Modal) + Base URL -->
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
      <div class="flex flex-col gap-1">
        <label class="text-[11px] text-[var(--text-muted)]">{{ isEn ? 'API Protocol' : '接口协议' }}</label>
        <button
          type="button"
          role="combobox"
          data-testid="ai-protocol-select"
          :aria-expanded="protocolModalOpen"
          class="flex h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-left text-[12px] text-[var(--text-primary)] outline-none transition-colors hover:border-[var(--accent)]"
          @click="protocolModalOpen = true"
        >
          <span class="truncate">
            {{ isEn ? activeProtocolOption.labelEn : activeProtocolOption.labelZh }}
            <span class="ml-1 text-[10.5px] text-[var(--text-muted)]">
              ({{ isEn ? activeProtocolOption.badgeEn : activeProtocolOption.badgeZh }})
            </span>
          </span>
          <ChevronRight class="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
        </button>
      </div>

      <div class="flex flex-col gap-1">
        <label class="text-[11px] text-[var(--text-muted)]">{{ isEn ? 'Base URL' : '接口地址 (Base URL)' }}</label>
        <input
          v-model="activeChannel.baseUrl"
          data-testid="ai-baseurl-input"
          type="text"
          placeholder="https://api.deepseek.com/v1"
          class="h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[12px] font-mono text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
        />
      </div>
    </div>

    <!-- Compact Same-Endpoint Multi-Key Pool (+ Secondary Modal for Adding Keys) -->
    <div
      v-if="activeChannel.protocol !== 'ollama'"
      data-testid="ai-key-pool"
      class="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 flex flex-col gap-2"
    >
      <div class="flex items-center justify-between gap-2">
        <span class="text-[11px] font-medium text-[var(--text-secondary)] inline-flex items-center gap-1">
          <KeyRound class="w-3.5 h-3.5 text-[var(--accent)]" />
          {{ isEn ? `API Keys (${activeChannel.keys.length})` : `API Key 池 (${activeChannel.keys.length})` }}
        </span>
        <div class="flex items-center gap-2">
          <button
            v-if="activeChannel.keys.length > 0"
            type="button"
            class="text-[10.5px] text-rose-500 hover:underline inline-flex items-center gap-0.5"
            @click="handleSave(true)"
          >
            <Trash2 class="w-3 h-3" />{{ isEn ? 'Clear' : '清空' }}
          </button>
          <button
            type="button"
            data-testid="ai-open-add-key-btn"
            class="h-6 px-2.5 rounded-md border border-[var(--accent)]/45 bg-[var(--accent-soft)] text-[10.5px] font-semibold text-[var(--accent)] hover:opacity-90 inline-flex items-center gap-1 transition-opacity"
            @click="openAddKeyModal"
          >
            <Plus class="w-3 h-3" />
            <span>{{ isEn ? 'Add Key' : '添加 Key' }}</span>
          </button>
        </div>
      </div>

      <!-- Existing / Pending Keys for This Channel -->
      <div v-if="activeChannel.keys.length > 0" class="flex flex-col gap-1.5" data-testid="ai-key-list">
        <div
          v-for="k in activeChannel.keys"
          :key="k.id"
          :data-testid="`ai-key-item-${k.id}`"
          class="flex items-center gap-2 rounded-lg border px-2 py-1.5 transition-colors"
          :class="
            activeChannel.activeKeyId === k.id
              ? 'border-[var(--accent)]/70 bg-[var(--accent-soft)]'
              : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]'
          "
        >
          <button
            type="button"
            :data-testid="`ai-key-select-${k.id}`"
            class="flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors"
            :class="
              activeChannel.activeKeyId === k.id
                ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
                : 'border-[var(--border-strong)] bg-transparent'
            "
            :title="isEn ? 'Use this key' : '切换为当前使用 Key'"
            @click="selectActiveKey(k.id)"
          >
            <Check v-if="activeChannel.activeKeyId === k.id" class="h-2.5 w-2.5 stroke-[3]" />
          </button>

          <input
            v-model="k.label"
            :data-testid="`ai-key-remark-${k.id}`"
            type="text"
            :placeholder="isEn ? 'Remark' : '备注'"
            class="min-w-0 flex-1 bg-transparent text-[11.5px] font-medium text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
            @focus="selectActiveKey(k.id)"
          />

          <span class="shrink-0 font-mono text-[10.5px] text-[var(--text-muted)]">
            {{ k.maskedKey }}
          </span>

          <span
            v-if="k.pendingSecret"
            class="shrink-0 rounded bg-amber-500/15 px-1 py-0.5 text-[9.5px] font-medium text-amber-500"
          >
            {{ isEn ? 'Unsaved' : '待保存' }}
          </span>
          <span
            v-else-if="activeChannel.activeKeyId === k.id"
            class="shrink-0 rounded bg-emerald-500/15 px-1 py-0.5 text-[9.5px] font-semibold text-emerald-500"
          >
            {{ isEn ? 'Active' : '使用中' }}
          </span>

          <button
            type="button"
            :data-testid="`ai-key-delete-${k.id}`"
            class="shrink-0 rounded p-1 text-[var(--text-muted)] hover:bg-rose-500/10 hover:text-rose-500 transition-colors"
            :title="isEn ? 'Delete key' : '删除此 Key'"
            @click="removeKey(k.id)"
          >
            <Trash2 class="h-3 w-3" />
          </button>
        </div>
      </div>

      <button
        v-else
        type="button"
        class="flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11.5px] text-[var(--text-muted)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
        @click="openAddKeyModal"
      >
        <Plus class="h-3.5 w-3.5" />
        <span>{{ isEn ? 'Tap to add your first API Key with remark' : '点击添加 API Key（支持同端点多 Key 与备注）' }}</span>
      </button>
    </div>

    <!-- Model Selection + Fetch Models (Triggers Secondary Modal) -->
    <div class="flex flex-col gap-1.5">
      <div class="flex items-center justify-between gap-2">
        <label class="text-[11px] text-[var(--text-muted)]">{{ isEn ? 'Model Name' : '模型名称 (Model)' }}</label>
        <button
          type="button"
          data-testid="ai-fetch-models-btn"
          class="text-[11px] font-semibold text-[var(--accent)] hover:underline inline-flex items-center gap-1 disabled:opacity-60"
          :disabled="fetchingModels"
          @click="handleFetchModels"
        >
          <RefreshCw class="w-3 h-3" :class="fetchingModels ? 'animate-spin' : ''" />
          {{
            fetchingModels
              ? isEn ? 'Fetching models...' : '正在拉取网关模型...'
              : isEn ? 'Fetch Gateway Models' : '拉取网关模型'
          }}
        </button>
      </div>

      <input
        v-model="activeChannel.model"
        data-testid="ai-model-input"
        type="text"
        :placeholder="isEn ? 'Enter model name or click Fetch Gateway Models' : '手动填写或点右上角「拉取网关模型」选择'"
        class="h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[12px] font-mono text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
      />
    </div>

    <!-- Thinking / Reasoning Depth Selector (Gateway-Advertised Levels First, Fallback to 6 English Tiers) -->
    <div class="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 flex flex-col gap-1.5">
      <div class="flex items-center justify-between gap-2 text-[11px]">
        <span class="font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5">
          <Brain class="w-3.5 h-3.5 text-[var(--accent)]" />
          <span>{{ isEn ? 'Thinking Depth' : '模型思考深度' }}</span>
          <span
            v-if="isGatewayProvidedDepth"
            data-testid="ai-thinking-gateway-badge"
            class="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-emerald-500"
          >
            {{ isEn ? 'From Gateway' : '网关提供' }}
          </span>
        </span>
        <span class="text-[10px] text-[var(--text-muted)]">
          {{
            isEn
              ? AI_THINKING_DEPTH_OPTIONS.find((o) => o.id === activeChannel.thinkingDepth)?.descEn
              : AI_THINKING_DEPTH_OPTIONS.find((o) => o.id === activeChannel.thinkingDepth)?.desc
          }}
        </span>
      </div>
      <div
        role="radiogroup"
        aria-orientation="horizontal"
        :aria-label="isEn ? 'Thinking Depth' : '模型思考深度'"
        data-glass-host=""
        data-testid="ai-thinking-group"
        class="relative grid gap-1 rounded-xl border p-1"
        :class="thinkingGridClass"
        style="background: var(--bg-canvas); border-color: var(--border-subtle); --cb-segmented-inactive-color: var(--text-secondary)"
      >
        <GlassLens
          :value="activeChannel.thinkingDepth"
          orientation="grid"
          :drag-select="true"
          :touch-hold-ms="160"
          :layout-key="activeThinkingOptions.map((o) => o.id).join(',')"
        />
        <button
          v-for="opt in activeThinkingOptions"
          :key="opt.id"
          type="button"
          role="radio"
          :aria-checked="activeChannel.thinkingDepth === opt.id"
          :data-testid="`ai-thinking-${opt.id}`"
          class="relative h-7 cursor-pointer select-none rounded-lg font-mono text-[11px] font-medium transition-colors"
          :style="{
            color: activeChannel.thinkingDepth === opt.id ? 'var(--accent)' : 'var(--text-secondary)',
            fontWeight: activeChannel.thinkingDepth === opt.id ? 600 : 500
          }"
          @click="activeChannel.thinkingDepth = opt.id"
        >
          <span
            v-if="activeChannel.thinkingDepth === opt.id"
            aria-hidden="true"
            data-glass-highlight=""
            class="cb-glass-color-active pointer-events-none absolute inset-0 rounded-lg"
            style="background: var(--accent-soft)"
          />
          <span class="relative z-20 truncate">{{ opt.label }}</span>
        </button>
      </div>
    </div>

    <!-- L1 Pause Threshold Control -->
    <div class="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 flex flex-col gap-2">
      <div class="flex items-center justify-between gap-2 text-[11px]">
        <span class="font-medium text-[var(--text-secondary)]">{{ isEn ? 'L1 Pause Detection Threshold' : 'L1 停顿观察判定阈值' }}</span>
        <div class="flex items-center gap-1">
          <button
            type="button"
            class="px-2 py-0.5 rounded text-[10.5px] font-medium border"
            :class="
              pauseThresholdMode === 'auto'
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'border-[var(--border-subtle)] text-[var(--text-muted)]'
            "
            @click="pauseThresholdMode = 'auto'"
          >
            {{ isEn ? 'Auto (2.5× avg)' : '自适应 (2.5× 均步)' }}
          </button>
          <button
            type="button"
            class="px-2 py-0.5 rounded text-[10.5px] font-medium border"
            :class="
              pauseThresholdMode === 'manual'
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'border-[var(--border-subtle)] text-[var(--text-muted)]'
            "
            @click="pauseThresholdMode = 'manual'"
          >
            {{ isEn ? 'Manual' : '手动' }} {{ customPauseThresholdMs }}ms
          </button>
        </div>
      </div>
      <div v-if="pauseThresholdMode === 'manual'" class="flex items-center gap-2">
        <input
          v-model.number="customPauseThresholdMs"
          type="range"
          min="200"
          max="1200"
          step="50"
          class="flex-1 cursor-pointer accent-[var(--accent)]"
        />
        <span class="font-mono text-[11px] font-semibold text-[var(--accent)] w-14 text-right">
          {{ customPauseThresholdMs }} ms
        </span>
      </div>
    </div>

    <!-- Test Connection Feedback -->
    <div
      v-if="testResult"
      data-testid="ai-test-result"
      class="rounded-lg border px-2.5 py-2 text-[11.5px] flex items-start gap-1.5"
      :class="
        testResult.ok
          ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
          : 'border-rose-500/35 bg-rose-500/10 text-rose-600 dark:text-rose-400'
      "
    >
      <CheckCircle2 v-if="testResult.ok" class="w-4 h-4 shrink-0 mt-0.5" />
      <XCircle v-else class="w-4 h-4 shrink-0 mt-0.5" />
      <span class="leading-relaxed break-all">{{ testResult.text }}</span>
    </div>

    <!-- Action Buttons -->
    <div class="flex flex-wrap items-center justify-end gap-2 pt-0.5">
      <div class="flex items-center gap-2">
        <button
          type="button"
          data-testid="ai-test-conn-btn"
          class="h-8 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11.5px] font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 hover:border-[var(--accent)] disabled:opacity-60"
          :disabled="testing"
          @click="handleTestConnection"
        >
          <PlugZap class="w-3.5 h-3.5 text-[var(--accent)]" />
          {{ testing ? (isEn ? 'Testing...' : '测试中...') : (isEn ? 'Test Connection' : '测试连通性') }}
        </button>
        <button
          type="button"
          data-testid="ai-save-config-btn"
          class="h-8 px-3.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-[11.5px] font-semibold inline-flex items-center gap-1.5 hover:opacity-90 disabled:opacity-60"
          :disabled="saving"
          @click="handleSave(false)"
        >
          <Save class="w-3.5 h-3.5" />
          {{ saving ? (isEn ? 'Saving...' : '保存中...') : (isEn ? 'Save Config' : '保存配置') }}
        </button>
      </div>
    </div>

    <!-- ==================== SECONDARY MODAL 1: API PROTOCOL PICKER ==================== -->
    <Teleport to="body">
      <Transition name="cb-about-modal">
        <div
          v-if="protocolModalOpen"
          data-testid="ai-protocol-modal"
          class="fixed inset-0 z-[130] flex items-center justify-center bg-black/52 px-3 py-5 sm:px-6"
          style="
            padding-top: max(1.25rem, calc(var(--cb-safe-top, env(safe-area-inset-top, 0px)) + 0.65rem));
            padding-bottom: max(1.25rem, calc(var(--cb-safe-bottom, env(safe-area-inset-bottom, 0px)) + 0.65rem));
          "
          @click.self="protocolModalOpen = false"
        >
          <div
            data-water-glass-modal="true"
            class="relative flex max-h-[80dvh] w-full max-w-md flex-col overflow-hidden rounded-[26px] border shadow-2xl"
            :style="liquidModalShellStyle()"
          >
            <ModalWaterGlass :source-el="null" :is-dark="isDark" />
            <div aria-hidden="true" data-modal-bg-layer="true" class="pointer-events-none absolute inset-0 z-[1]" :style="liquidVeilStyle()" />
            <div aria-hidden="true" data-modal-bg-layer="true" class="pointer-events-none absolute inset-0 z-[2] rounded-[26px]" :style="liquidRimStyle()" />

            <div class="relative z-10 flex min-h-0 flex-1 flex-col">
              <div class="flex shrink-0 items-center justify-between gap-2 border-b px-4 py-3.5" :style="modalDividerStyle()">
                <div class="flex min-w-0 items-center gap-2">
                  <Server class="h-4 w-4 shrink-0" style="color: var(--accent)" />
                  <h3 class="truncate text-sm font-semibold" style="color: var(--text-primary)">
                    {{ isEn ? 'Select API Protocol' : '选择接口协议' }}
                  </h3>
                </div>
                <button
                  type="button"
                  :aria-label="isEn ? 'Close' : '关闭'"
                  class="cb-glass-action-btn flex h-8 w-8 cursor-pointer items-center justify-center rounded-full"
                  @click="protocolModalOpen = false"
                >
                  <X class="h-4 w-4" />
                </button>
              </div>

              <div role="listbox" data-testid="ai-protocol-menu" class="cb-scroll flex flex-col gap-2 overflow-y-auto p-4">
                <button
                  v-for="opt in availableProtocolOptions"
                  :key="opt.id"
                  type="button"
                  role="option"
                  :aria-selected="activeChannel.protocol === opt.id"
                  :data-testid="`ai-protocol-option-${opt.id}`"
                  class="flex w-full cursor-pointer items-start justify-between gap-3 rounded-2xl border p-3 text-left transition-colors"
                  :style="
                    activeChannel.protocol === opt.id
                      ? {
                          background: 'var(--accent-soft)',
                          borderColor: 'var(--accent)',
                          color: 'var(--text-primary)'
                        }
                      : {
                          background: isDark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(255, 255, 255, 0.5)',
                          borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(15, 23, 42, 0.09)',
                          color: 'var(--text-primary)'
                        }
                  "
                  @click="selectProtocol(opt.id)"
                >
                  <div class="min-w-0 flex-1">
                    <div class="flex items-center gap-2">
                      <span class="text-[13px] font-semibold">{{ isEn ? opt.labelEn : opt.labelZh }}</span>
                      <span
                        class="rounded-md px-1.5 py-0.5 font-mono text-[10px]"
                        :style="{
                          background: activeChannel.protocol === opt.id ? 'var(--accent)' : 'rgba(148, 163, 184, 0.18)',
                          color: activeChannel.protocol === opt.id ? 'var(--accent-fg)' : 'var(--text-secondary)'
                        }"
                      >
                        {{ isEn ? opt.badgeEn : opt.badgeZh }}
                      </span>
                    </div>
                    <p class="mt-1 text-[11px] leading-relaxed" style="color: var(--text-muted)">
                      {{ isEn ? opt.hintEn : opt.hintZh }}
                    </p>
                  </div>
                  <Check
                    v-if="activeChannel.protocol === opt.id"
                    class="mt-0.5 h-4 w-4 shrink-0"
                    style="color: var(--accent)"
                  />
                </button>
              </div>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- ==================== SECONDARY MODAL 2: ADD API KEY WITH REMARK ==================== -->
    <Teleport to="body">
      <Transition name="cb-about-modal">
        <div
          v-if="addKeyModalOpen"
          data-testid="ai-add-key-modal"
          class="fixed inset-0 z-[130] flex items-center justify-center bg-black/52 px-3 py-5 sm:px-6"
          style="
            padding-top: max(1.25rem, calc(var(--cb-safe-top, env(safe-area-inset-top, 0px)) + 0.65rem));
            padding-bottom: max(1.25rem, calc(var(--cb-safe-bottom, env(safe-area-inset-bottom, 0px)) + 0.65rem));
          "
          @click.self="addKeyModalOpen = false"
        >
          <div
            data-water-glass-modal="true"
            class="relative flex max-h-[80dvh] w-full max-w-md flex-col overflow-hidden rounded-[26px] border shadow-2xl"
            :style="liquidModalShellStyle()"
          >
            <ModalWaterGlass :source-el="null" :is-dark="isDark" />
            <div aria-hidden="true" data-modal-bg-layer="true" class="pointer-events-none absolute inset-0 z-[1]" :style="liquidVeilStyle()" />
            <div aria-hidden="true" data-modal-bg-layer="true" class="pointer-events-none absolute inset-0 z-[2] rounded-[26px]" :style="liquidRimStyle()" />

            <div class="relative z-10 flex min-h-0 flex-1 flex-col">
              <div class="flex shrink-0 items-center justify-between gap-2 border-b px-4 py-3.5" :style="modalDividerStyle()">
                <div class="flex min-w-0 items-center gap-2">
                  <KeyRound class="h-4 w-4 shrink-0" style="color: var(--accent)" />
                  <h3 class="truncate text-sm font-semibold" style="color: var(--text-primary)">
                    {{ isEn ? `Add API Key · ${activeChannel.name}` : `添加 API Key · ${activeChannel.name}` }}
                  </h3>
                </div>
                <button
                  type="button"
                  :aria-label="isEn ? 'Close' : '关闭'"
                  class="cb-glass-action-btn flex h-8 w-8 cursor-pointer items-center justify-center rounded-full"
                  @click="addKeyModalOpen = false"
                >
                  <X class="h-4 w-4" />
                </button>
              </div>

              <div class="flex flex-col gap-3 p-4">
                <div class="flex flex-col gap-1.5">
                  <label class="text-[11.5px] font-medium" style="color: var(--text-secondary)">
                    {{ isEn ? 'Key Remark (Optional)' : '密钥备注（选填）' }}
                  </label>
                  <input
                    v-model="apiKeyLabelInput"
                    data-testid="ai-apikey-label-input"
                    type="text"
                    :placeholder="isEn ? 'e.g. Primary / Backup / Work' : '例如：主用 Key / 备用额度 / 个人账号'"
                    class="h-9 rounded-xl border px-3 text-[12.5px] outline-none transition-colors focus:border-[var(--accent)]"
                    :style="{
                      background: isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(255, 255, 255, 0.62)',
                      borderColor: isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(15, 23, 42, 0.12)',
                      color: 'var(--text-primary)'
                    }"
                  />
                </div>

                <div class="flex flex-col gap-1.5">
                  <label class="text-[11.5px] font-medium" style="color: var(--text-secondary)">
                    {{ isEn ? 'API Key Secret' : 'API Key 密钥' }}
                  </label>
                  <div class="relative flex items-center">
                    <input
                      v-model="apiKeyInput"
                      data-testid="ai-apikey-input"
                      :type="showSecretInModal ? 'text' : 'password'"
                      autocomplete="off"
                      :placeholder="isEn ? 'Paste your API Key (sk-...)' : '粘贴你的 API Key（仅本机存储，不随备份导出）'"
                      class="h-9 w-full rounded-xl border pl-3 pr-9 font-mono text-[12px] outline-none transition-colors focus:border-[var(--accent)]"
                      :style="{
                        background: isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(255, 255, 255, 0.62)',
                        borderColor: isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(15, 23, 42, 0.12)',
                        color: 'var(--text-primary)'
                      }"
                      @keydown.enter.prevent="handleAddApiKey"
                    />
                    <button
                      type="button"
                      class="absolute right-2.5 flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      :aria-label="showSecretInModal ? 'Hide key' : 'Show key'"
                      @click="showSecretInModal = !showSecretInModal"
                    >
                      <EyeOff v-if="showSecretInModal" class="h-3.5 w-3.5" />
                      <Eye v-else class="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <p class="text-[10.5px] leading-relaxed" style="color: var(--text-muted)">
                    {{ isEn ? 'Stored locally only and excluded from JSON backups. Remember to tap Save Config after adding.' : '密钥仅保存在本机并自动排除在备份导出外；添加后请点击卡片底部的「保存配置」持久落盘。' }}
                  </p>
                </div>
              </div>

              <div class="flex shrink-0 items-center justify-end gap-2 border-t px-4 py-3" :style="modalDividerStyle()">
                <button
                  type="button"
                  class="cb-glass-action-btn rounded-xl px-3.5 py-1.5 text-xs font-medium"
                  @click="addKeyModalOpen = false"
                >
                  {{ isEn ? 'Cancel' : '取消' }}
                </button>
                <button
                  type="button"
                  data-testid="ai-add-key-btn"
                  class="cb-btn-primary inline-flex items-center gap-1 rounded-xl px-4 py-1.5 text-xs font-semibold shadow-lg"
                  @click="handleAddApiKey"
                >
                  <Plus class="h-3.5 w-3.5" />
                  <span>{{ isEn ? 'Confirm Add' : '确认添加' }}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- ==================== SECONDARY MODAL 3: GATEWAY MODELS PICKER ==================== -->
    <Teleport to="body">
      <Transition name="cb-about-modal">
        <div
          v-if="modelsModalOpen"
          data-testid="ai-models-modal"
          class="fixed inset-0 z-[130] flex items-center justify-center bg-black/52 px-3 py-5 sm:px-6"
          style="
            padding-top: max(1.25rem, calc(var(--cb-safe-top, env(safe-area-inset-top, 0px)) + 0.65rem));
            padding-bottom: max(1.25rem, calc(var(--cb-safe-bottom, env(safe-area-inset-bottom, 0px)) + 0.65rem));
          "
          @click.self="modelsModalOpen = false"
        >
          <div
            data-water-glass-modal="true"
            class="relative flex max-h-[82dvh] w-full max-w-md flex-col overflow-hidden rounded-[26px] border shadow-2xl"
            :style="liquidModalShellStyle()"
          >
            <ModalWaterGlass :source-el="null" :is-dark="isDark" />
            <div aria-hidden="true" data-modal-bg-layer="true" class="pointer-events-none absolute inset-0 z-[1]" :style="liquidVeilStyle()" />
            <div aria-hidden="true" data-modal-bg-layer="true" class="pointer-events-none absolute inset-0 z-[2] rounded-[26px]" :style="liquidRimStyle()" />

            <div class="relative z-10 flex min-h-0 flex-1 flex-col">
              <div class="flex shrink-0 items-center justify-between gap-2 border-b px-4 py-3.5" :style="modalDividerStyle()">
                <div class="flex min-w-0 items-center gap-2">
                  <RefreshCw class="h-4 w-4 shrink-0" :class="fetchingModels ? 'animate-spin' : ''" style="color: var(--accent)" />
                  <h3 class="truncate text-sm font-semibold" style="color: var(--text-primary)">
                    {{ isEn ? `Gateway Models · ${activeChannel.name}` : `网关模型列表 · ${activeChannel.name}` }}
                  </h3>
                </div>
                <div class="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    class="cb-glass-action-btn inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium disabled:opacity-50"
                    :disabled="fetchingModels"
                    @click="handleFetchModels"
                  >
                    <RefreshCw class="h-3 w-3" :class="fetchingModels ? 'animate-spin' : ''" />
                    <span>{{ isEn ? 'Refresh' : '刷新' }}</span>
                  </button>
                  <button
                    type="button"
                    :aria-label="isEn ? 'Close' : '关闭'"
                    class="cb-glass-action-btn flex h-8 w-8 cursor-pointer items-center justify-center rounded-full"
                    @click="modelsModalOpen = false"
                  >
                    <X class="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div class="flex min-h-0 flex-1 flex-col gap-2.5 p-4">
                <!-- Search Filter -->
                <div v-if="fetchedModels.length > 0" class="relative flex shrink-0 items-center">
                  <Search class="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[var(--text-muted)]" />
                  <input
                    v-model="modelFilter"
                    type="text"
                    :placeholder="isEn ? `Filter ${fetchedModels.length} models...` : `筛选 ${fetchedModels.length} 个可用模型...`"
                    class="h-9 w-full rounded-xl border pl-8 pr-3 text-[12px] outline-none transition-colors focus:border-[var(--accent)]"
                    :style="{
                      background: isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(255, 255, 255, 0.62)',
                      borderColor: isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(15, 23, 42, 0.12)',
                      color: 'var(--text-primary)'
                    }"
                  />
                </div>

                <!-- Loading State -->
                <div
                  v-if="fetchingModels && fetchedModels.length === 0"
                  class="flex flex-col items-center justify-center gap-2 py-10 text-center"
                >
                  <RefreshCw class="h-5 w-5 animate-spin" style="color: var(--accent)" />
                  <span class="text-xs font-medium" style="color: var(--text-secondary)">
                    {{ isEn ? 'Fetching available models from gateway...' : '正在连接网关拉取可用模型列表...' }}
                  </span>
                </div>

                <!-- Error State -->
                <div
                  v-else-if="fetchModelsError"
                  class="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-500 flex flex-col gap-2"
                >
                  <div class="flex items-start gap-2">
                    <XCircle class="mt-0.5 h-4 w-4 shrink-0" />
                    <span class="leading-relaxed break-all">{{ fetchModelsError }}</span>
                  </div>
                  <div class="flex justify-end">
                    <button
                      type="button"
                      class="rounded-lg border border-rose-500/40 px-2.5 py-1 text-[11px] font-semibold hover:bg-rose-500/15"
                      @click="handleFetchModels"
                    >
                      {{ isEn ? 'Retry' : '重新拉取' }}
                    </button>
                  </div>
                </div>

                <!-- Model List -->
                <div
                  v-if="fetchedModels.length > 0"
                  role="listbox"
                  data-testid="ai-fetched-models-select"
                  class="cb-scroll min-h-0 flex-1 overflow-y-auto rounded-2xl border p-1.5 flex flex-col gap-1"
                  :style="{
                    background: isDark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(255, 255, 255, 0.45)',
                    borderColor: isDark ? 'rgba(255, 255, 255, 0.1)' : 'rgba(15, 23, 42, 0.08)'
                  }"
                >
                  <button
                    v-for="m in filteredFetchedModels"
                    :key="m.id"
                    type="button"
                    role="option"
                    :aria-selected="activeChannel.model === m.id"
                    class="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-2 text-left font-mono text-[12px] transition-colors"
                    :style="
                      activeChannel.model === m.id
                        ? { background: 'var(--accent-soft)', color: 'var(--accent)', fontWeight: 600 }
                        : { color: 'var(--text-primary)' }
                    "
                    @click="pickFetchedModel(m.id)"
                  >
                    <span class="min-w-0 flex-1 truncate">{{ m.label ? `${m.id} (${m.label})` : m.id }}</span>
                    <span
                      v-if="m.thinkingLevels && m.thinkingLevels.length > 0"
                      class="shrink-0 rounded-md bg-emerald-500/15 px-1.5 py-0.5 font-sans text-[9.5px] font-semibold text-emerald-500"
                    >
                      {{ m.thinkingLevels.filter((d) => d !== 'off').length }} {{ isEn ? 'lv' : '档思考' }}
                    </span>
                    <Check v-if="activeChannel.model === m.id" class="h-3.5 w-3.5 shrink-0" />
                  </button>
                  <div v-if="filteredFetchedModels.length === 0" class="py-6 text-center text-xs" style="color: var(--text-muted)">
                    {{ isEn ? 'No matching models' : '未找到匹配的模型' }}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>
