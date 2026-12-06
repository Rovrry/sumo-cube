<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import {
  Brain,
  CheckCircle2,
  KeyRound,
  PlugZap,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  XCircle
} from 'lucide-vue-next'
import {
  AI_MODEL_PRESETS,
  AI_THINKING_DEPTH_OPTIONS,
  type AiApiProtocol,
  type PauseThresholdMode
} from '@/core/aiSolveAnalyzer'
import { useI18n } from '@/i18n'
import { useSmartCubeStore } from '@/stores/smartCubeStore'
import { useUiStore } from '@/stores/uiStore'
import type { AiFetchedModelItem, AiThinkingDepth } from '@/types/domain'

const props = defineProps<{
  compact?: boolean
}>()

const emit = defineEmits<{
  (e: 'saved'): void
}>()

const { isEn } = useI18n()
const smartStore = useSmartCubeStore()
const uiStore = useUiStore()

const enabled = ref(false)
const presetId = ref('deepseek')
const protocol = ref<AiApiProtocol>('openai-compat')
const baseUrl = ref('https://api.deepseek.com/v1')
const model = ref('deepseek-chat')
const thinkingDepth = ref<AiThinkingDepth>('off')
const apiKeyInput = ref('')
const pauseThresholdMode = ref<PauseThresholdMode>('auto')
const customPauseThresholdMs = ref(400)

const fetchedModels = ref<AiFetchedModelItem[]>([])
const modelFilter = ref('')
const fetchingModels = ref(false)
const fetchModelsError = ref('')

const saving = ref(false)
const testing = ref(false)
const testResult = ref<{ ok: boolean; text: string } | null>(null)

const filteredFetchedModels = computed(() => {
  const kw = modelFilter.value.trim().toLowerCase()
  if (!kw) return fetchedModels.value
  return fetchedModels.value.filter(
    (m) => m.id.toLowerCase().includes(kw) || (m.label && m.label.toLowerCase().includes(kw))
  )
})

function syncFromStore() {
  const c = smartStore.aiConfig
  enabled.value = c.enabled
  presetId.value = c.presetId
  protocol.value = c.protocol
  baseUrl.value = c.baseUrl
  model.value = c.model
  thinkingDepth.value = c.thinkingDepth || 'off'
  pauseThresholdMode.value = c.pauseThresholdMode
  customPauseThresholdMs.value = c.customPauseThresholdMs
}

watch(
  () => smartStore.aiConfig,
  () => syncFromStore(),
  { deep: true }
)

onMounted(async () => {
  if (!smartStore.aiConfigLoaded) {
    await smartStore.loadAiConfig()
  }
  syncFromStore()
})

function applyPreset(id: string) {
  presetId.value = id
  const found = AI_MODEL_PRESETS.find((p) => p.id === id)
  if (!found) return
  protocol.value = found.protocol
  if (found.baseUrl) baseUrl.value = found.baseUrl
  if (found.defaultModel) model.value = found.defaultModel
  fetchedModels.value = []
  fetchModelsError.value = ''
  testResult.value = null
}

async function handleFetchModels() {
  fetchingModels.value = true
  fetchModelsError.value = ''
  try {
    const res = await smartStore.fetchAiGatewayModels({
      protocol: protocol.value,
      baseUrl: baseUrl.value,
      apiKey: apiKeyInput.value.trim() || undefined
    })
    if (!res.ok) {
      fetchModelsError.value = res.error || '未能拉取模型列表'
      return
    }
    fetchedModels.value = res.models
    modelFilter.value = ''
    if (!model.value.trim() && res.models[0]) {
      model.value = res.models[0].id
    }
    uiStore.notify(`已从网关拉取 ${res.models.length} 个可用模型`, 'success', 2000)
  } finally {
    fetchingModels.value = false
  }
}

async function handleSave(clearApiKey = false) {
  saving.value = true
  try {
    await smartStore.saveAiGatewayConfig({
      enabled: enabled.value,
      presetId: presetId.value,
      protocol: protocol.value,
      baseUrl: baseUrl.value,
      model: model.value,
      thinkingDepth: thinkingDepth.value,
      pauseThresholdMode: pauseThresholdMode.value,
      customPauseThresholdMs: customPauseThresholdMs.value,
      apiKey: apiKeyInput.value.trim() || undefined,
      clearApiKey
    })
    apiKeyInput.value = ''
    uiStore.notify(clearApiKey ? '已清除本地加密 API Key' : 'AI 大模型配置已加密保存', 'success', 2000)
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
    const res = await smartStore.testAiGatewayConfig({
      protocol: protocol.value,
      baseUrl: baseUrl.value,
      model: model.value,
      apiKey: apiKeyInput.value.trim() || undefined
    })
    if (res.ok) {
      testResult.value = {
        ok: true,
        text: `连通成功（${res.latencyMs ?? 0} ms · 回复: ${res.replyPreview || 'OK'}）`
      }
    } else {
      testResult.value = {
        ok: false,
        text: res.error || '连通性测试失败'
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
          {{ isEn ? 'Configure & enable an external LLM API or local Ollama for AI Solve Coaching.' : 'AI 复盘分析需先配置并开启外部大模型接口（支持云端 API 或本地 Ollama）' }}
        </div>
      </div>
      <button
        type="button"
        data-testid="ai-enable-toggle"
        class="shrink-0 h-7 px-3 rounded-full text-[11px] font-semibold border transition-colors"
        :class="
          enabled
            ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg, #ffffff)]'
            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
        "
        @click="enabled = !enabled"
      >
        {{ enabled ? (isEn ? 'Enabled' : '已开启') : (isEn ? 'Disabled' : '未开启') }}
      </button>
    </div>

    <!-- Quick Vendor Presets -->
    <div class="flex flex-col gap-1.5">
      <span class="text-[11px] font-medium text-[var(--text-muted)]">{{ isEn ? 'Provider Preset' : '快速选择模型服务商' }}</span>
      <div class="flex flex-wrap gap-1.5">
        <button
          v-for="p in AI_MODEL_PRESETS"
          :key="p.id"
          type="button"
          :data-testid="`ai-preset-${p.id}`"
          class="px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors"
          :class="
            presetId === p.id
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

    <!-- Protocol + Base URL -->
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
      <div class="flex flex-col gap-1">
        <label class="text-[11px] text-[var(--text-muted)]">{{ isEn ? 'API Protocol' : '接口协议' }}</label>
        <select
          v-model="protocol"
          data-testid="ai-protocol-select"
          class="h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[12px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
        >
          <option value="openai-compat">{{ isEn ? 'OpenAI Compatible (/chat/completions)' : 'OpenAI 兼容协议 (/chat/completions)' }}</option>
          <option value="anthropic">{{ isEn ? 'Claude Anthropic Native (/messages)' : 'Claude Anthropic 原生 (/messages)' }}</option>
          <option value="ollama">{{ isEn ? 'Local Ollama (No API Key)' : '本地 Ollama（免 API Key）' }}</option>
        </select>
      </div>

      <div class="flex flex-col gap-1">
        <label class="text-[11px] text-[var(--text-muted)]">{{ isEn ? 'Base URL' : '接口地址 (Base URL)' }}</label>
        <input
          v-model="baseUrl"
          data-testid="ai-baseurl-input"
          type="text"
          placeholder="https://api.deepseek.com/v1"
          class="h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[12px] font-mono text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
        />
      </div>
    </div>

    <!-- Encrypted API Key Input -->
    <div v-if="protocol !== 'ollama'" class="flex flex-col gap-1">
      <div class="flex items-center justify-between gap-2">
        <label class="text-[11px] text-[var(--text-muted)] inline-flex items-center gap-1">
          <KeyRound class="w-3 h-3" />
          {{ isEn ? 'API Key (encrypted locally, excluded from backups)' : 'API Key（仅本机加密存储，导出备份自动排除）' }}
        </label>
        <div v-if="smartStore.aiConfig.hasApiKey" class="inline-flex items-center gap-1.5 text-[10.5px]">
          <span class="font-mono text-emerald-600 dark:text-emerald-400">
            {{ isEn ? 'Saved' : '已保存' }} {{ smartStore.aiConfig.maskedApiKey }}
          </span>
          <button
            type="button"
            class="text-rose-500 hover:underline inline-flex items-center gap-0.5"
            @click="handleSave(true)"
          >
            <Trash2 class="w-3 h-3" />{{ isEn ? 'Clear' : '清除' }}
          </button>
        </div>
      </div>
      <input
        v-model="apiKeyInput"
        data-testid="ai-apikey-input"
        type="password"
        autocomplete="off"
        :placeholder="
          smartStore.aiConfig.hasApiKey
            ? isEn ? 'Leave empty to keep saved key, or enter new key' : '留空继续使用已保存密钥，输入新值可覆盖'
            : isEn ? 'Paste your API Key' : '粘贴你的 API Key'
        "
        class="h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[12px] font-mono text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
      />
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
        v-model="model"
        data-testid="ai-model-input"
        type="text"
        :placeholder="isEn ? 'Enter model name or click Fetch Gateway Models' : '手动填写或点右上角「拉取网关模型」选择'"
        class="h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[12px] font-mono text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
      />

      <p v-if="fetchModelsError" class="text-[11px] text-rose-500 leading-snug">
        {{ fetchModelsError }}
      </p>

      <!-- Fetched Models Dropdown Picker -->
      <div
        v-if="fetchedModels.length > 0"
        class="rounded-lg border border-[var(--accent)]/35 bg-[var(--bg-surface)] p-2 flex flex-col gap-1.5"
      >
        <div class="flex items-center justify-between gap-2">
          <span class="text-[10.5px] font-semibold text-emerald-600 dark:text-emerald-400">
            已拉取 {{ fetchedModels.length }} 个网关模型（点击即选）
          </span>
          <input
            v-if="fetchedModels.length > 8"
            v-model="modelFilter"
            type="text"
            placeholder="筛选模型..."
            class="h-6 w-32 px-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[10.5px] text-[var(--text-primary)] outline-none"
          />
        </div>
        <select
          data-testid="ai-fetched-models-select"
          :value="model"
          class="h-8 px-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11.5px] font-mono text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
          @change="model = ($event.target as HTMLSelectElement).value"
        >
          <option v-for="m in filteredFetchedModels" :key="m.id" :value="m.id">
            {{ m.label ? `${m.id} (${m.label})` : m.id }}
          </option>
        </select>
      </div>
    </div>

    <!-- Thinking / Reasoning Depth Selector -->
    <div class="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 flex flex-col gap-1.5">
      <div class="flex items-center justify-between gap-2 text-[11px]">
        <span class="font-medium text-[var(--text-secondary)] inline-flex items-center gap-1">
          <Brain class="w-3.5 h-3.5 text-[var(--accent)]" />
          {{ isEn ? 'Thinking Depth' : '模型思考深度' }}
        </span>
        <span class="text-[10px] text-[var(--text-muted)]">
          {{
            isEn
              ? AI_THINKING_DEPTH_OPTIONS.find((o) => o.id === thinkingDepth)?.descEn
              : AI_THINKING_DEPTH_OPTIONS.find((o) => o.id === thinkingDepth)?.desc
          }}
        </span>
      </div>
      <div class="grid grid-cols-4 gap-1">
        <button
          v-for="opt in AI_THINKING_DEPTH_OPTIONS"
          :key="opt.id"
          type="button"
          :data-testid="`ai-thinking-${opt.id}`"
          class="h-7 rounded-lg border text-[11px] font-medium transition-colors"
          :class="
            thinkingDepth === opt.id
              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
              : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--accent)]'
          "
          @click="thinkingDepth = opt.id"
        >
          {{ isEn ? opt.labelEn : opt.label }}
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
    <div class="flex flex-wrap items-center justify-between gap-2 pt-0.5">
      <span class="text-[10.5px] text-[var(--text-muted)] inline-flex items-center gap-1">
        <ShieldCheck class="w-3.5 h-3.5 text-emerald-500" />
        {{ isEn ? 'Direct Electron main-process gateway · No CORS' : 'Electron 主进程直连 · 无 CORS 限制' }}
      </span>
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
          class="h-8 px-3.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg, #ffffff)] text-[11.5px] font-semibold inline-flex items-center gap-1.5 hover:opacity-90 disabled:opacity-60"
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
