<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  KeyRound,
  Layers,
  PlugZap,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  XCircle
} from 'lucide-vue-next'
import GlassLens from '@/components/common/GlassLens.vue'
import {
  AI_MODEL_PRESETS,
  AI_THINKING_DEPTH_OPTIONS,
  type AiApiProtocol,
  type PauseThresholdMode
} from '@/core/aiSolveAnalyzer'
import { useI18n } from '@/i18n'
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
  keys: DraftKeyItem[]
  activeKeyId: string | null
}

const { isEn } = useI18n()
const smartStore = useSmartCubeStore()
const uiStore = useUiStore()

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

const apiKeyInput = ref('')
const apiKeyLabelInput = ref('')

const fetchedModels = ref<AiFetchedModelItem[]>([])
const modelFilter = ref('')
const fetchingModels = ref(false)
const fetchModelsError = ref('')
const protocolMenuOpen = ref(false)
const protocolDropdownRef = ref<HTMLElement | null>(null)

const saving = ref(false)
const testing = ref(false)
const testResult = ref<{ ok: boolean; text: string } | null>(null)

const PROTOCOL_OPTIONS: ReadonlyArray<{
  id: AiApiProtocol
  labelZh: string
  labelEn: string
  badgeZh: string
  badgeEn: string
}> = [
  {
    id: 'openai-compat',
    labelZh: 'OpenAI 兼容协议',
    labelEn: 'OpenAI Compatible',
    badgeZh: '/chat/completions',
    badgeEn: '/chat/completions'
  },
  {
    id: 'anthropic',
    labelZh: 'Claude Anthropic 原生',
    labelEn: 'Claude Anthropic Native',
    badgeZh: '/messages',
    badgeEn: '/messages'
  },
  {
    id: 'ollama',
    labelZh: '本地 Ollama',
    labelEn: 'Local Ollama',
    badgeZh: '免 API Key',
    badgeEn: 'No API Key'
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

const filteredFetchedModels = computed(() => {
  const kw = modelFilter.value.trim().toLowerCase()
  if (!kw) return fetchedModels.value
  return fetchedModels.value.filter(
    (m) => m.id.toLowerCase().includes(kw) || (m.label && m.label.toLowerCase().includes(kw))
  )
})

function selectProtocol(next: AiApiProtocol) {
  activeChannel.value.protocol = next
  protocolMenuOpen.value = false
}

function onDocumentPointerDown(e: PointerEvent) {
  if (!protocolMenuOpen.value) return
  const host = protocolDropdownRef.value
  if (host && e.target instanceof Node && !host.contains(e.target)) {
    protocolMenuOpen.value = false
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
  if (typeof document !== 'undefined') {
    document.addEventListener('pointerdown', onDocumentPointerDown, true)
  }
  if (!smartStore.aiConfigLoaded) {
    await smartStore.loadAiConfig()
  }
  syncFromStore()
})

onBeforeUnmount(() => {
  if (typeof document !== 'undefined') {
    document.removeEventListener('pointerdown', onDocumentPointerDown, true)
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
  protocolMenuOpen.value = false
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
  fetchedModels.value = []
  fetchModelsError.value = ''
  testResult.value = null
}

function handleAddApiKey(): boolean {
  const secret = apiKeyInput.value.trim()
  if (!secret) {
    uiStore.notify(isEn.value ? 'Please paste an API Key first' : '请先粘贴 API Key', 'info', 1600)
    return false
  }
  const ch = activeChannel.value
  const label =
    apiKeyLabelInput.value.trim() ||
    (isEn.value ? `Key #${ch.keys.length + 1}` : `Key #${ch.keys.length + 1}`)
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
    activeKeyId: ch.activeKeyId,
    keys: ch.keys.map((k) => ({
      id: k.id,
      label: k.label.trim() || 'Key',
      apiKey: k.pendingSecret
    }))
  }))
}

async function handleFetchModels() {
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
    uiStore.notify(
      isEn.value ? `Fetched ${res.models.length} models from gateway` : `已从网关拉取 ${res.models.length} 个可用模型`,
      'success',
      2000
    )
  } finally {
    fetchingModels.value = false
  }
}

async function handleSave(clearCurrentChannelKeys = false) {
  saving.value = true
  try {
    // If user pasted a key directly without clicking "+ Add Key", include it cleanly on save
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

    <!-- Protocol + Base URL -->
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
      <div ref="protocolDropdownRef" class="flex flex-col gap-1">
        <label class="text-[11px] text-[var(--text-muted)]">{{ isEn ? 'API Protocol' : '接口协议' }}</label>
        <button
          type="button"
          role="combobox"
          data-testid="ai-protocol-select"
          :aria-expanded="protocolMenuOpen"
          class="flex h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-left text-[12px] text-[var(--text-primary)] outline-none transition-colors hover:border-[var(--accent)]"
          :class="protocolMenuOpen ? 'border-[var(--accent)]' : ''"
          @click="protocolMenuOpen = !protocolMenuOpen"
        >
          <span class="truncate">
            {{ isEn ? activeProtocolOption.labelEn : activeProtocolOption.labelZh }}
            <span class="ml-1 text-[10.5px] text-[var(--text-muted)]">
              ({{ isEn ? activeProtocolOption.badgeEn : activeProtocolOption.badgeZh }})
            </span>
          </span>
          <ChevronDown
            class="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] transition-transform duration-200"
            :class="protocolMenuOpen ? 'rotate-180 text-[var(--accent)]' : ''"
          />
        </button>

        <!-- Custom Theme-Aware Inline Protocol Picker -->
        <div
          v-if="protocolMenuOpen"
          role="listbox"
          data-testid="ai-protocol-menu"
          class="mt-1 flex flex-col gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 shadow-md"
        >
          <button
            v-for="opt in availableProtocolOptions"
            :key="opt.id"
            type="button"
            role="option"
            :aria-selected="activeChannel.protocol === opt.id"
            :data-testid="`ai-protocol-option-${opt.id}`"
            class="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] transition-colors"
            :style="
              activeChannel.protocol === opt.id
                ? { background: 'var(--accent-soft)', color: 'var(--accent)' }
                : { color: 'var(--text-primary)' }
            "
            @click="selectProtocol(opt.id)"
          >
            <div class="min-w-0 flex flex-col">
              <span class="truncate font-medium">{{ isEn ? opt.labelEn : opt.labelZh }}</span>
              <span
                class="truncate font-mono text-[10.5px]"
                :style="{ color: activeChannel.protocol === opt.id ? 'var(--accent)' : 'var(--text-muted)', opacity: activeChannel.protocol === opt.id ? 0.85 : 1 }"
              >
                {{ isEn ? opt.badgeEn : opt.badgeZh }}
              </span>
            </div>
            <Check v-if="activeChannel.protocol === opt.id" class="h-3.5 w-3.5 shrink-0" />
          </button>
        </div>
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

    <!-- Same-Endpoint Multi-Key Pool (with Remarks & Quick Switch) -->
    <div
      v-if="activeChannel.protocol !== 'ollama'"
      data-testid="ai-key-pool"
      class="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 flex flex-col gap-2"
    >
      <div class="flex items-center justify-between gap-2">
        <span class="text-[11px] font-medium text-[var(--text-secondary)] inline-flex items-center gap-1">
          <KeyRound class="w-3.5 h-3.5 text-[var(--accent)]" />
          {{ isEn ? `API Keys (${activeChannel.keys.length}) · Remarks & Multi-Key` : `API Key 池 (${activeChannel.keys.length}) · 同端点多 Key 与备注` }}
        </span>
        <button
          v-if="activeChannel.keys.length > 0"
          type="button"
          class="text-[10.5px] text-rose-500 hover:underline inline-flex items-center gap-0.5"
          @click="handleSave(true)"
        >
          <Trash2 class="w-3 h-3" />{{ isEn ? 'Clear All' : '清空本渠道 Key' }}
        </button>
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

      <!-- Add New Key Row (Remark + Secret + Add Button) -->
      <div class="grid grid-cols-1 gap-1.5 sm:grid-cols-[120px_minmax(0,1fr)_auto]">
        <input
          v-model="apiKeyLabelInput"
          data-testid="ai-apikey-label-input"
          type="text"
          :placeholder="isEn ? 'Remark (e.g. Main)' : '备注（如：主用/备用）'"
          class="h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11.5px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
        />
        <input
          v-model="apiKeyInput"
          data-testid="ai-apikey-input"
          type="password"
          autocomplete="off"
          :placeholder="
            activeChannel.keys.length > 0
              ? isEn ? 'Paste another API Key to add to this endpoint' : '粘贴新的 API Key 添加到当前端点'
              : isEn ? 'Paste your API Key (stored locally only)' : '粘贴 API Key（仅本机存储，不随备份导出）'
          "
          class="h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[12px] font-mono text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
          @keydown.enter.prevent="handleAddApiKey"
        />
        <button
          type="button"
          data-testid="ai-add-key-btn"
          class="h-8 px-3 rounded-lg border border-[var(--accent)]/50 bg-[var(--accent-soft)] text-[11px] font-semibold text-[var(--accent)] inline-flex items-center justify-center gap-1 hover:opacity-90 transition-opacity"
          @click="handleAddApiKey"
        >
          <Plus class="w-3.5 h-3.5" />
          <span>{{ isEn ? 'Add Key' : '添加 Key' }}</span>
        </button>
      </div>
    </div>

    <!-- Model Selection + Fetch Models from Gateway -->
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

      <p v-if="fetchModelsError" class="text-[11px] text-rose-500 leading-snug">
        {{ fetchModelsError }}
      </p>

      <!-- Fetched Models Picker -->
      <div
        v-if="fetchedModels.length > 0"
        class="rounded-lg border border-[var(--accent)]/35 bg-[var(--bg-surface)] p-2 flex flex-col gap-1.5"
      >
        <div class="flex items-center justify-between gap-2">
          <span class="text-[10.5px] font-semibold text-emerald-600 dark:text-emerald-400">
            {{ isEn ? `Fetched ${fetchedModels.length} models (tap to pick)` : `已拉取 ${fetchedModels.length} 个网关模型（点击即选）` }}
          </span>
          <input
            v-if="fetchedModels.length > 8"
            v-model="modelFilter"
            type="text"
            :placeholder="isEn ? 'Filter...' : '筛选模型...'"
            class="h-6 w-32 px-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[10.5px] text-[var(--text-primary)] outline-none"
          />
        </div>
        <div
          role="listbox"
          data-testid="ai-fetched-models-select"
          class="cb-scroll max-h-40 overflow-y-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-1 flex flex-col gap-0.5"
        >
          <button
            v-for="m in filteredFetchedModels"
            :key="m.id"
            type="button"
            role="option"
            :aria-selected="activeChannel.model === m.id"
            class="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left font-mono text-[11.5px] transition-colors"
            :style="
              activeChannel.model === m.id
                ? { background: 'var(--accent-soft)', color: 'var(--accent)', fontWeight: 600 }
                : { color: 'var(--text-primary)' }
            "
            @click="activeChannel.model = m.id"
          >
            <span class="truncate">{{ m.label ? `${m.id} (${m.label})` : m.id }}</span>
            <Check v-if="activeChannel.model === m.id" class="h-3.5 w-3.5 shrink-0" />
          </button>
        </div>
      </div>
    </div>

    <!-- Thinking / Reasoning Depth Selector (6 English Tiers) -->
    <div class="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 flex flex-col gap-1.5">
      <div class="flex items-center justify-between gap-2 text-[11px]">
        <span class="font-medium text-[var(--text-secondary)] inline-flex items-center gap-1">
          <Brain class="w-3.5 h-3.5 text-[var(--accent)]" />
          {{ isEn ? 'Thinking Depth' : '模型思考深度' }}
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
        class="relative grid grid-cols-3 gap-1 rounded-xl border p-1 sm:grid-cols-6"
        style="background: var(--bg-canvas); border-color: var(--border-subtle); --cb-segmented-inactive-color: var(--text-secondary)"
      >
        <GlassLens :value="activeChannel.thinkingDepth" orientation="grid" :drag-select="true" :touch-hold-ms="160" />
        <button
          v-for="opt in AI_THINKING_DEPTH_OPTIONS"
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
  </div>
</template>
