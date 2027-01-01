<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  AlertTriangle,
  ArrowRight,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  Database,
  History,
  MessageSquarePlus,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Settings2,
  Sparkles,
  Square,
  Trash2,
  X
} from 'lucide-vue-next'
import GlassLens from '@/components/common/GlassLens.vue'
import ModalWaterGlass from '@/components/common/ModalWaterGlass.vue'
import { getSkillDisplayName, type AiAssistantSkillId } from '@/core/aiAssistantSkills'
import type { AiFormulaProposal } from '@/core/aiFormulaAssistant'
import { AI_THINKING_DEPTH_OPTIONS } from '@/core/aiSolveAnalyzer'
import { useI18n } from '@/i18n'
import { inferModelContextWindow, useAiAssistantStore, type AiChatSession } from '@/stores/aiAssistantStore'
import { useCubeModeStore } from '@/stores/cubeModeStore'
import { useLibraryStore } from '@/stores/libraryStore'
import { useSettingStore } from '@/stores/settingStore'
import { useSmartCubeStore } from '@/stores/smartCubeStore'
import { useUiStore } from '@/stores/uiStore'
import { modalMorphHooks } from '@/utils/modalMorph'
import type { AiThinkingDepth } from '@/types/domain'

const router = useRouter()
const { isEn } = useI18n()
const assistant = useAiAssistantStore()
const smartStore = useSmartCubeStore()
const library = useLibraryStore()
const modeStore = useCubeModeStore()
const settings = useSettingStore()
const ui = useUiStore()

const draftInput = ref('')
const scrollAreaRef = ref<HTMLDivElement | null>(null)
const waterGlassRef = ref<InstanceType<typeof ModalWaterGlass> | null>(null)

// Inline drawers inside modal (mutually exclusive for clean mobile ergonomics)
const showModelSwitcher = ref(false)
const showHistoryPanel = ref(false)
const showCachePanel = ref(false)
const modelSearchQuery = ref('')
const customModelInput = ref('')

const starterPrompts = [
  {
    zh: '帮我添加一个 3×3 六面回字花式公式到公式库',
    en: 'Add a 3x3 cube-in-a-cube pattern formula to my library'
  },
  {
    zh: '给 OLL 小鱼补充一条顺手的左手替代公式',
    en: 'Add a smooth left-hand Sune alternative to OLL'
  },
  {
    zh: '帮我删除 4x4 公式库',
    en: 'Delete the 4x4 formula library'
  },
  {
    zh: '把三阶 OLL 体系重命名为「顶层翻色 OLL」',
    en: 'Rename the 3x3 OLL module to "Top Orientation OLL"'
  }
]

const thinkingGridClass = computed(() => {
  const n = assistant.availableThinkingOptions.length
  if (n <= 2) return 'grid-cols-2'
  if (n === 3) return 'grid-cols-3'
  if (n === 4) return 'grid-cols-4'
  if (n === 5) return 'grid-cols-5'
  if (n === 6) return 'grid-cols-3 sm:grid-cols-6'
  return 'grid-cols-4 sm:grid-cols-7'
})

const filteredGatewayModels = computed(() => {
  const q = modelSearchQuery.value.trim().toLowerCase()
  const list = assistant.activeChannelModels
  if (!q) return list
  return list.filter(
    (m) => m.id.toLowerCase().includes(q) || (m.label && m.label.toLowerCase().includes(q))
  )
})

const telemetry = computed(() => assistant.contextTelemetry)

function formatTokens(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0'
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`
  return String(Math.round(n))
}

function formatPct(p: number): string {
  if (!Number.isFinite(p) || p <= 0) return '0.0%'
  return `${Math.min(100, p).toFixed(1)}%`
}

function sessionCacheHitPct(sess: AiChatSession): number {
  if (!sess.totalPromptTokens) return 0
  return Math.min(100, (sess.totalCachedTokens / sess.totalPromptTokens) * 100)
}

function sessionContextPct(sess: AiChatSession): number {
  const lim = inferModelContextWindow(sess.model)
  if (!lim) return 0
  const lastAssistant = [...sess.messages].reverse().find((m) => m.role === 'assistant')
  const used = lastAssistant?.usage?.totalTokens ?? sess.totalTokens
  return Math.min(100, (used / lim) * 100)
}

function sessionUsedTokens(sess: AiChatSession): number {
  const lastAssistant = [...sess.messages].reverse().find((m) => m.role === 'assistant')
  return lastAssistant?.usage?.totalTokens ?? sess.totalTokens
}

function depthLabel(depth?: AiThinkingDepth): string {
  const opt = AI_THINKING_DEPTH_OPTIONS.find((o) => o.id === (depth ?? 'off'))
  return opt?.label ?? 'Off'
}

function togglePanel(which: 'model' | 'history' | 'cache') {
  showModelSwitcher.value = which === 'model' ? !showModelSwitcher.value : false
  showHistoryPanel.value = which === 'history' ? !showHistoryPanel.value : false
  showCachePanel.value = which === 'cache' ? !showCachePanel.value : false
}

function scrollToBottom() {
  void nextTick(() => {
    const el = scrollAreaRef.value
    if (el) {
      el.scrollTop = el.scrollHeight
    }
  })
}

watch(
  () => [assistant.messages.length, assistant.streamingText, assistant.streamingReasoning, assistant.modalOpen],
  () => {
    if (assistant.modalOpen) {
      scrollToBottom()
    }
  }
)

watch(
  () => assistant.modalOpen,
  (open) => {
    if (open) {
      if (!smartStore.aiConfigLoaded) {
        void smartStore.loadAiConfig()
      }
      customModelInput.value = smartStore.aiConfig.model || ''
      if (
        import.meta.env.MODE !== 'test' &&
        smartStore.isAiConfigured &&
        assistant.activeChannelModels.length === 0 &&
        !assistant.fetchingModels
      ) {
        void assistant.fetchActiveChannelModels()
      }
    } else {
      showModelSwitcher.value = false
      showHistoryPanel.value = false
      showCachePanel.value = false
    }
  }
)

watch(
  () => smartStore.aiConfig.model,
  (val) => {
    customModelInput.value = val || ''
  }
)

onMounted(() => {
  if (assistant.modalOpen && !smartStore.aiConfigLoaded) {
    void smartStore.loadAiConfig()
  }
})

async function handleSwitchChannel(channelId: string) {
  await assistant.switchChannel(channelId)
  modelSearchQuery.value = ''
  if (assistant.activeChannelModels.length === 0 && smartStore.isAiConfigured) {
    void assistant.fetchActiveChannelModels()
  }
}

async function handlePickModel(modelId: string, thinkingLevels?: AiThinkingDepth[]) {
  await assistant.switchModel(modelId, thinkingLevels)
  showModelSwitcher.value = false
  ui.notify(
    isEn.value ? `Switched model to ${modelId}` : `已切换模型为 ${modelId}`,
    'success',
    1800
  )
}

async function handleApplyCustomModel() {
  const m = customModelInput.value.trim()
  if (!m) return
  await assistant.switchModel(m)
  showModelSwitcher.value = false
  ui.notify(isEn.value ? `Model set to ${m}` : `已切换模型为 ${m}`, 'success', 1800)
}

async function handleSelectThinkingDepth(depth: AiThinkingDepth) {
  await assistant.setThinkingDepth(depth)
}

function handleSelectSession(sessionId: string) {
  assistant.selectSession(sessionId)
  showHistoryPanel.value = false
  showCachePanel.value = false
}

function handleNewSession() {
  assistant.createNewSession()
  showHistoryPanel.value = false
  showCachePanel.value = false
}

async function handleSend() {
  const text = draftInput.value.trim()
  if (!text || assistant.busy) return
  draftInput.value = ''
  showHistoryPanel.value = false
  showCachePanel.value = false
  const reply = await assistant.sendMessage(text)
  if (!reply) return

  const addedCount = reply.proposals?.filter((p) => p.status === 'added').length ?? 0
  const deletedCount = reply.deleteProposals?.filter((d) => d.status === 'deleted').length ?? 0
  const renamedCount = reply.renameProposals?.filter((r) => r.status === 'renamed').length ?? 0
  const summaryParts: string[] = []
  if (addedCount > 0) summaryParts.push(isEn.value ? `added ${addedCount}` : `新增 ${addedCount} 条`)
  if (renamedCount > 0) summaryParts.push(isEn.value ? `renamed ${renamedCount}` : `重命名 ${renamedCount} 项`)
  if (deletedCount > 0) summaryParts.push(isEn.value ? `deleted ${deletedCount}` : `删除 ${deletedCount} 项`)
  if (summaryParts.length > 0) {
    ui.notify(
      isEn.value
        ? `AI Assistant ${summaryParts.join(', ')} in your library`
        : `AI 助手已自动${summaryParts.join('、')}`,
      'success',
      2800
    )
  }
}

function skillLabel(id: AiAssistantSkillId): string {
  return getSkillDisplayName(id, settings.locale)
}

function handleStarterClick(promptText: string) {
  draftInput.value = promptText
  void handleSend()
}

function handleTextareaKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    void handleSend()
  }
}

async function handleManualAddProposal(msgId: string, propId: string) {
  const updated = await assistant.addProposalToLibrary(msgId, propId)
  if (updated?.status === 'added') {
    ui.notify(
      isEn.value ? `Added "${updated.stateName}" to library` : `已将「${updated.stateName}」加入公式库`,
      'success',
      2200
    )
  } else if (updated?.status === 'duplicate') {
    ui.notify(isEn.value ? 'Formula already exists in library' : '公式库中已存在相同公式', 'info', 2000)
  } else if (updated?.statusMessage) {
    ui.notify(updated.statusMessage, 'warning', 3000)
  }
}

async function handleManualDeleteProposal(msgId: string, delId: string) {
  const updated = await assistant.deleteProposalFromLibrary(msgId, delId)
  if (updated?.status === 'deleted') {
    ui.notify(
      updated.statusMessage || (isEn.value ? 'Deleted from library' : '已从公式库删除'),
      'success',
      2200
    )
  } else if (updated?.statusMessage) {
    ui.notify(updated.statusMessage, 'warning', 3000)
  }
}

async function handleManualRenameProposal(msgId: string, renId: string) {
  const updated = await assistant.renameProposalInLibrary(msgId, renId)
  if (updated?.status === 'renamed') {
    ui.notify(
      updated.statusMessage || (isEn.value ? 'Renamed in library' : '已重命名公式库条目'),
      'success',
      2200
    )
  } else if (updated?.statusMessage) {
    ui.notify(updated.statusMessage, 'warning', 3000)
  }
}

async function jumpToProposalInLibrary(prop: AiFormulaProposal) {
  assistant.closeModal()
  if (modeStore.currentMode !== prop.cubeMode) {
    modeStore.setMode(prop.cubeMode)
  }
  await library.loadMode(prop.cubeMode)
  if (prop.targetModuleId !== undefined) {
    library.selectedModuleId = prop.targetModuleId
  }
  if (prop.targetSetId !== undefined) {
    library.selectedSetId = prop.targetSetId
  }
  if (prop.targetStateId !== undefined) {
    library.selectedStateId = prop.targetStateId
  }
  await router.push('/')
}

async function goToAiSettings() {
  assistant.closeModal()
  await router.push('/settings')
}

function onSurfacePointerMove(e: PointerEvent) {
  const isDown = e.buttons > 0 || e.pointerType !== 'mouse'
  waterGlassRef.value?.handleTrail(e.clientX, e.clientY, isDown, e.pointerType === 'mouse' && !isDown)
}

function onSurfacePointerLeave() {
  waterGlassRef.value?.resetTrail()
}
</script>

<template>
  <Teleport to="body">
    <Transition :css="false" v-bind="modalMorphHooks">
      <div
        v-if="assistant.modalOpen"
        data-testid="ai-assistant-modal"
        role="dialog"
        aria-modal="true"
        :aria-label="isEn ? 'SuMo AI Assistant' : '素魔 AI 对话助手'"
        class="fixed inset-0 z-[135] flex items-center justify-center bg-black/52 p-3 sm:p-5"
        @click.self="assistant.closeModal()"
      >
        <div
          class="cb-glass-modal relative flex h-[88dvh] max-h-[780px] w-full max-w-2xl flex-col overflow-hidden rounded-[24px] border shadow-2xl"
          style="border-color: var(--border-subtle)"
          @pointermove="onSurfacePointerMove"
          @pointerleave="onSurfacePointerLeave"
        >
          <ModalWaterGlass
            ref="waterGlassRef"
            :active="assistant.modalOpen"
            :is-dark="settings.themeMode === 'dark'"
            :border-radius="24"
          />

          <!-- Modal Header -->
          <div
            class="relative z-10 flex shrink-0 items-center justify-between gap-2 border-b px-4 py-3"
            style="border-color: var(--border-subtle)"
          >
            <div class="flex min-w-0 items-center gap-2.5">
              <div
                class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
                style="background: var(--accent-soft); color: var(--accent)"
              >
                <Sparkles class="h-4 w-4" />
              </div>
              <div class="min-w-0">
                <h2 class="truncate text-sm font-bold" style="color: var(--text-primary)">
                  {{ isEn ? 'SuMo AI Assistant' : '素魔 AI 对话助手' }}
                </h2>
                <p class="truncate text-[11px]" style="color: var(--text-muted)">
                  {{
                    isEn
                      ? 'IME chat · Add/delete formulas across 2x2 / 3x3 / 4x4'
                      : '默认输入法对话 · 自由增删 2×2 / 3×3 / 4×4 公式库'
                  }}
                </p>
              </div>
            </div>

            <div class="flex shrink-0 items-center gap-1.5">
              <!-- New Chat Button -->
              <button
                type="button"
                data-testid="ai-assistant-new-session-btn"
                :title="isEn ? 'New chat' : '新建对话'"
                class="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border transition-colors hover:bg-black/5 dark:hover:bg-white/10"
                style="border-color: var(--border-subtle); color: var(--text-secondary)"
                @click="handleNewSession"
              >
                <MessageSquarePlus class="h-3.5 w-3.5" />
              </button>

              <!-- Chat History Drawer Button -->
              <button
                type="button"
                data-testid="ai-assistant-history-btn"
                :title="isEn ? 'Chat history' : '历史对话记录'"
                class="relative flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2 text-[11px] font-medium transition-colors hover:bg-black/5 dark:hover:bg-white/10"
                :style="
                  showHistoryPanel
                    ? { borderColor: 'var(--accent)', background: 'var(--accent-soft)', color: 'var(--accent)' }
                    : { borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }
                "
                @click="togglePanel('history')"
              >
                <History class="h-3.5 w-3.5" />
                <span class="hidden sm:inline">{{ isEn ? 'History' : '历史' }}</span>
                <span
                  v-if="assistant.sessions.length > 0"
                  class="rounded-full px-1 font-mono text-[9.5px] tabular-nums"
                  style="background: var(--bg-surface-muted); color: var(--text-muted)"
                >
                  {{ assistant.sessions.length }}
                </span>
              </button>

              <!-- Context & Cache Telemetry Button -->
              <button
                type="button"
                data-testid="ai-assistant-cache-btn"
                :title="isEn ? 'Context & prompt cache telemetry' : '上下文与缓存记录'"
                class="flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2 text-[11px] font-medium transition-colors hover:bg-black/5 dark:hover:bg-white/10"
                :style="
                  showCachePanel
                    ? { borderColor: 'var(--accent)', background: 'var(--accent-soft)', color: 'var(--accent)' }
                    : { borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }
                "
                @click="togglePanel('cache')"
              >
                <Database class="h-3.5 w-3.5" />
                <span class="font-mono text-[10.5px] tabular-nums">
                  {{ telemetry.turnCount > 0 ? formatPct(telemetry.lastCacheHitRate) : isEn ? 'Cache' : '缓存' }}
                </span>
              </button>

              <button
                type="button"
                data-testid="ai-assistant-close-btn"
                :aria-label="isEn ? 'Close' : '关闭'"
                class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border transition-colors hover:bg-black/5 dark:hover:bg-white/10"
                style="border-color: var(--border-subtle); color: var(--text-secondary)"
                @click="assistant.closeModal()"
              >
                <X class="h-4 w-4" />
              </button>
            </div>
          </div>

          <!-- Live Model / Channel Switcher + Thinking Depth Toolbar -->
          <div
            class="relative z-10 shrink-0 space-y-2 border-b px-4 py-2.5"
            style="border-color: var(--border-subtle); background: color-mix(in srgb, var(--bg-surface) 76%, transparent)"
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <!-- Channel + Model Switcher Button -->
              <button
                type="button"
                data-testid="ai-assistant-model-switcher-btn"
                class="inline-flex h-7 max-w-full cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-medium transition-colors hover:border-[var(--accent)]"
                style="background: var(--bg-canvas); border-color: var(--border-subtle); color: var(--text-primary)"
                @click="togglePanel('model')"
              >
                <span class="shrink-0 text-[10.5px] font-semibold" style="color: var(--accent)">
                  {{ assistant.activeChannel?.name || 'AI' }}
                </span>
                <span class="opacity-40">·</span>
                <span class="truncate font-mono text-[11px]">
                  {{ smartStore.aiConfig.model || (isEn ? 'Select model' : '选择模型') }}
                </span>
                <ChevronDown
                  class="h-3.5 w-3.5 shrink-0 transition-transform duration-150"
                  :class="showModelSwitcher ? 'rotate-180' : ''"
                  style="color: var(--text-muted)"
                />
              </button>

              <!-- Current Thinking Depth Readout Badge -->
              <div class="flex items-center gap-1.5 text-[11px]" style="color: var(--text-muted)">
                <Brain class="h-3.5 w-3.5" style="color: var(--accent)" />
                <span>{{ isEn ? 'Depth:' : '思考深度：' }}</span>
                <span
                  data-testid="ai-assistant-current-depth"
                  class="rounded-md px-1.5 py-0.5 font-mono text-[10.5px] font-semibold"
                  style="background: var(--accent-soft); color: var(--accent)"
                >
                  {{ depthLabel(assistant.effectiveThinkingDepth) }}
                </span>
                <span
                  v-if="assistant.isGatewayProvidedDepth"
                  data-testid="ai-assistant-gateway-depth-badge"
                  class="rounded-full border px-1.5 py-0.2 text-[9.5px] font-medium"
                  style="border-color: color-mix(in srgb, var(--accent) 40%, var(--border-subtle)); color: var(--accent)"
                >
                  {{ isEn ? 'Gateway' : '网关提供' }}
                </span>
              </div>
            </div>

            <!-- Live Thinking Depth Segmented Selector -->
            <div
              role="radiogroup"
              aria-orientation="horizontal"
              :aria-label="isEn ? 'Thinking Depth' : '模型思考深度'"
              data-glass-host=""
              data-testid="ai-assistant-thinking-strip"
              class="relative grid gap-1 rounded-xl border p-1"
              :class="thinkingGridClass"
              style="background: var(--bg-canvas); border-color: var(--border-subtle); --cb-segmented-inactive-color: var(--text-secondary)"
            >
              <GlassLens
                :value="assistant.effectiveThinkingDepth"
                orientation="grid"
                :drag-select="true"
                :touch-hold-ms="150"
                :layout-key="assistant.availableThinkingOptions.map((o) => o.id).join(',')"
              />
              <button
                v-for="opt in assistant.availableThinkingOptions"
                :key="opt.id"
                type="button"
                role="radio"
                :aria-checked="assistant.effectiveThinkingDepth === opt.id"
                :data-testid="`ai-chat-depth-${opt.id}`"
                class="relative h-7 cursor-pointer select-none rounded-lg font-mono text-[11px] transition-colors"
                :style="{
                  color: assistant.effectiveThinkingDepth === opt.id ? 'var(--accent)' : 'var(--text-secondary)',
                  fontWeight: assistant.effectiveThinkingDepth === opt.id ? 600 : 500
                }"
                @click="handleSelectThinkingDepth(opt.id)"
              >
                <span
                  v-if="assistant.effectiveThinkingDepth === opt.id"
                  aria-hidden="true"
                  data-glass-highlight=""
                  class="cb-glass-color-active pointer-events-none absolute inset-0 rounded-lg"
                  style="background: var(--accent-soft)"
                />
                <span class="relative z-20 truncate">{{ opt.label }}</span>
              </button>
            </div>

            <!-- Drawer A: Channel & Model Switcher -->
            <div
              v-if="showModelSwitcher"
              data-testid="ai-assistant-model-drawer"
              class="space-y-2.5 rounded-xl border p-3 text-xs"
              style="background: var(--bg-surface); border-color: var(--border-subtle)"
            >
              <div v-if="(smartStore.aiConfig.channels?.length ?? 0) > 0" class="space-y-1">
                <div class="flex items-center justify-between">
                  <span class="text-[11px] font-semibold" style="color: var(--text-muted)">
                    {{ isEn ? 'Channels' : '切换大模型渠道' }}
                  </span>
                  <button
                    type="button"
                    class="inline-flex cursor-pointer items-center gap-1 text-[11px] hover:underline"
                    style="color: var(--accent)"
                    @click="goToAiSettings"
                  >
                    <Settings2 class="h-3 w-3" />
                    {{ isEn ? 'Manage Channels' : '去设置管理渠道/Key' }}
                  </button>
                </div>
                <div class="flex flex-wrap gap-1.5">
                  <button
                    v-for="ch in smartStore.aiConfig.channels"
                    :key="ch.id"
                    type="button"
                    :data-testid="`ai-chat-channel-${ch.id}`"
                    class="inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors"
                    :style="
                      ch.id === smartStore.aiConfig.activeChannelId
                        ? { borderColor: 'var(--accent)', background: 'var(--accent-soft)', color: 'var(--accent)' }
                        : { borderColor: 'var(--border-subtle)', background: 'var(--bg-canvas)', color: 'var(--text-secondary)' }
                    "
                    @click="handleSwitchChannel(ch.id)"
                  >
                    <Check v-if="ch.id === smartStore.aiConfig.activeChannelId" class="h-3 w-3" />
                    <span>{{ ch.name }}</span>
                  </button>
                </div>
              </div>

              <div class="space-y-1.5">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-[11px] font-semibold" style="color: var(--text-muted)">
                    {{ isEn ? 'Switch Model' : '选择或输入模型名称' }}
                  </span>
                  <button
                    type="button"
                    data-testid="ai-chat-fetch-models-btn"
                    :disabled="assistant.fetchingModels"
                    class="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-medium transition-colors hover:border-[var(--accent)] disabled:opacity-50"
                    style="border-color: var(--border-subtle); background: var(--bg-canvas); color: var(--text-primary)"
                    @click="assistant.fetchActiveChannelModels()"
                  >
                    <RefreshCw class="h-3 w-3" :class="assistant.fetchingModels ? 'animate-spin' : ''" />
                    <span>{{ assistant.fetchingModels ? (isEn ? 'Fetching...' : '拉取中...') : isEn ? 'Fetch Models' : '拉取网关模型' }}</span>
                  </button>
                </div>

                <div class="flex items-center gap-1.5">
                  <input
                    v-model="customModelInput"
                    data-testid="ai-chat-custom-model-input"
                    type="text"
                    :placeholder="isEn ? 'Enter model ID...' : '输入模型名（如 deepseek-reasoner）'"
                    class="cb-selectable h-8 flex-1 rounded-lg border px-2.5 font-mono text-[11.5px] focus:border-[var(--accent)] focus:outline-none"
                    style="background: var(--bg-canvas); border-color: var(--border-subtle); color: var(--text-primary)"
                    @keydown.enter.prevent="handleApplyCustomModel"
                  />
                  <button
                    type="button"
                    data-testid="ai-chat-apply-model-btn"
                    class="h-8 cursor-pointer rounded-lg px-3 text-[11.5px] font-semibold hover:opacity-90"
                    style="background: var(--accent); color: var(--accent-fg)"
                    @click="handleApplyCustomModel"
                  >
                    {{ isEn ? 'Apply' : '切换' }}
                  </button>
                </div>

                <div v-if="assistant.fetchModelsError" class="text-[11px] text-rose-500">
                  {{ assistant.fetchModelsError }}
                </div>

                <div v-if="assistant.activeChannelModels.length > 0" class="space-y-1.5 pt-1">
                  <input
                    v-model="modelSearchQuery"
                    type="text"
                    :placeholder="isEn ? 'Filter fetched models...' : '筛选已拉取模型...'"
                    class="cb-selectable h-7 w-full rounded-lg border px-2.5 text-[11px] focus:border-[var(--accent)] focus:outline-none"
                    style="background: var(--bg-canvas); border-color: var(--border-subtle); color: var(--text-primary)"
                  />
                  <div class="cb-scroll max-h-36 space-y-1 overflow-y-auto pr-0.5">
                    <button
                      v-for="m in filteredGatewayModels"
                      :key="m.id"
                      type="button"
                      :data-testid="`ai-chat-model-opt-${m.id}`"
                      class="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left transition-colors hover:border-[var(--accent)]"
                      :style="
                        m.id === smartStore.aiConfig.model
                          ? { borderColor: 'var(--accent)', background: 'var(--accent-soft)', color: 'var(--accent)' }
                          : { borderColor: 'var(--border-subtle)', background: 'var(--bg-canvas)', color: 'var(--text-primary)' }
                      "
                      @click="handlePickModel(m.id, m.thinkingLevels)"
                    >
                      <span class="truncate font-mono text-[11px] font-medium">{{ m.id }}</span>
                      <span
                        v-if="m.thinkingLevels && m.thinkingLevels.length > 0"
                        class="shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[9.5px]"
                        style="background: var(--bg-surface); color: var(--text-muted)"
                      >
                        {{ m.thinkingLevels.join('/') }}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <!-- Drawer B: Persistent Multi-Session Chat History -->
            <div
              v-if="showHistoryPanel"
              data-testid="ai-assistant-history-panel"
              class="space-y-2 rounded-xl border p-3 text-xs"
              style="background: var(--bg-surface); border-color: var(--border-subtle)"
            >
              <div class="flex items-center justify-between gap-2">
                <span class="font-semibold" style="color: var(--text-primary)">
                  {{ isEn ? `Saved Conversations (${assistant.sessions.length})` : `历史对话记录（${assistant.sessions.length}）` }}
                </span>
                <div class="flex items-center gap-2">
                  <button
                    type="button"
                    class="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium hover:opacity-90"
                    style="background: var(--accent-soft); color: var(--accent)"
                    @click="handleNewSession"
                  >
                    <Plus class="h-3 w-3" />
                    <span>{{ isEn ? 'New' : '新建' }}</span>
                  </button>
                  <button
                    v-if="assistant.sessions.length > 0"
                    type="button"
                    data-testid="ai-history-clear-all-btn"
                    class="cursor-pointer text-[11px] text-rose-500 hover:underline"
                    @click="assistant.clearAllSessions()"
                  >
                    {{ isEn ? 'Clear All' : '清空全部' }}
                  </button>
                </div>
              </div>

              <div v-if="assistant.sessions.length === 0" class="py-4 text-center text-[11.5px]" style="color: var(--text-muted)">
                {{ isEn ? 'No saved conversations yet.' : '暂无历史对话记录，发条消息后将自动保存。' }}
              </div>

              <div v-else class="cb-scroll max-h-52 space-y-1.5 overflow-y-auto pr-0.5">
                <div
                  v-for="sess in assistant.sessions"
                  :key="sess.id"
                  :data-testid="`ai-history-item-${sess.id}`"
                  class="flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 transition-colors"
                  :style="
                    sess.id === assistant.activeSessionId
                      ? { borderColor: 'var(--accent)', background: 'var(--accent-soft)' }
                      : { borderColor: 'var(--border-subtle)', background: 'var(--bg-canvas)' }
                  "
                >
                  <button
                    type="button"
                    class="min-w-0 flex-1 cursor-pointer text-left"
                    @click="handleSelectSession(sess.id)"
                  >
                    <div class="truncate text-[12px] font-semibold" style="color: var(--text-primary)">
                      {{ sess.title }}
                    </div>
                    <div class="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px]" style="color: var(--text-muted)">
                      <span>{{ sess.updatedAt }}</span>
                      <span>· {{ Math.ceil(sess.messages.length / 2) }} {{ isEn ? 'turns' : '轮' }}</span>
                      <span v-if="sess.model" class="truncate max-w-[110px]">· {{ sess.model }}</span>
                      <span v-if="sess.totalPromptTokens > 0" class="text-sky-500">
                        · {{ isEn ? 'Cache' : '缓存' }} {{ formatPct(sessionCacheHitPct(sess)) }}
                      </span>
                    </div>
                  </button>
                  <button
                    type="button"
                    :data-testid="`ai-history-delete-${sess.id}`"
                    :title="isEn ? 'Delete conversation' : '删除该条历史'"
                    class="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-rose-500/80 transition-colors hover:bg-rose-500/12 hover:text-rose-500"
                    @click.stop="assistant.deleteSession(sess.id)"
                  >
                    <Trash2 class="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>

            <!-- Drawer C: Context Window & Prompt Cache Telemetry (Inspired by IDE Context Monitor) -->
            <div
              v-if="showCachePanel"
              data-testid="ai-assistant-cache-panel"
              class="cb-scroll max-h-[54dvh] space-y-3 overflow-y-auto rounded-2xl border p-3.5 text-xs"
              style="background: var(--bg-canvas); border-color: var(--border-subtle)"
            >
              <!-- Section 1: Context Window Usage (Default 512k, Auto-Compresses When Exceeded) -->
              <div class="space-y-2">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-[11px] font-medium" style="color: var(--text-muted)">
                    {{ isEn ? 'Context Window (512k Auto-Compact)' : '上下文窗口（默认 512k · 超限自动压缩）' }}
                  </span>
                  <div class="flex items-center gap-1.5">
                    <span
                      data-testid="ai-context-compression-badge"
                      class="rounded-full border px-2 py-0.5 font-mono text-[10px]"
                      style="border-color: var(--border-subtle); background: var(--bg-surface); color: var(--text-muted)"
                    >
                      {{
                        isEn
                          ? `Compressed ${telemetry.compressionCount}×`
                          : `已压缩 ${telemetry.compressionCount} 次`
                      }}
                    </span>
                    <button
                      v-if="assistant.messages.length >= 4"
                      type="button"
                      data-testid="ai-context-compress-btn"
                      class="cursor-pointer rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors hover:border-[var(--accent)]"
                      style="border-color: var(--border-subtle); background: var(--bg-surface); color: var(--accent)"
                      @click="assistant.compressContextNow()"
                    >
                      {{ isEn ? 'Compact' : '压缩' }}
                    </button>
                  </div>
                </div>

                <div class="flex items-baseline justify-between gap-2">
                  <span class="text-[15px] font-bold tracking-tight" style="color: var(--text-primary)">
                    {{ isEn ? `Used ${formatPct(telemetry.usedPercent)}` : `已使用 ${formatPct(telemetry.usedPercent)}` }}
                  </span>
                  <span class="font-mono text-[12px] tabular-nums" style="color: var(--text-muted)">
                    {{ formatTokens(telemetry.usedTokens) }} / {{ formatTokens(telemetry.limitTokens) }}
                  </span>
                </div>

                <!-- Multi-segment Context Progress Bar -->
                <div class="flex h-2 w-full overflow-hidden rounded-full" style="background: var(--bg-surface-muted)">
                  <div
                    class="h-full transition-all duration-300"
                    style="background: #3B82F6"
                    :style="{ width: `${Math.max(telemetry.messagesTokens > 0 ? 1.5 : 0, telemetry.messagesPercent)}%` }"
                  />
                  <div
                    class="h-full transition-all duration-300"
                    style="background: #F97316"
                    :style="{ width: `${Math.max(telemetry.systemTokens > 0 ? 1 : 0, telemetry.systemPercent)}%` }"
                  />
                  <div
                    v-if="telemetry.skillTokens > 0"
                    class="h-full transition-all duration-300"
                    style="background: #14B8A6"
                    :style="{ width: `${Math.max(1, telemetry.skillPercent)}%` }"
                  />
                  <div
                    v-if="telemetry.reasoningTokens > 0"
                    class="h-full transition-all duration-300"
                    style="background: #8B5CF6"
                    :style="{ width: `${Math.max(1, telemetry.reasoningPercent)}%` }"
                  />
                </div>

                <!-- Breakdown Rows -->
                <div class="space-y-1.5 pt-0.5 text-[11.5px]">
                  <div class="flex items-center justify-between gap-2">
                    <span class="flex items-center gap-2" style="color: var(--text-primary)">
                      <span class="h-2.5 w-2.5 rounded-[3px]" style="background: #3B82F6" />
                      {{ isEn ? 'Messages' : '对话消息' }}
                    </span>
                    <div class="flex items-center gap-3 font-mono tabular-nums">
                      <span style="color: var(--text-muted)">{{ formatTokens(telemetry.messagesTokens) }}</span>
                      <span class="w-11 text-right font-semibold" style="color: var(--text-primary)">{{ formatPct(telemetry.messagesPercent) }}</span>
                    </div>
                  </div>

                  <div class="flex items-center justify-between gap-2">
                    <span class="flex items-center gap-2" style="color: var(--text-primary)">
                      <span class="h-2.5 w-2.5 rounded-[3px]" style="background: #F97316" />
                      {{ isEn ? 'System Prompt' : '系统提示' }}
                    </span>
                    <div class="flex items-center gap-3 font-mono tabular-nums">
                      <span style="color: var(--text-muted)">{{ formatTokens(telemetry.systemTokens) }}</span>
                      <span class="w-11 text-right font-semibold" style="color: var(--text-primary)">{{ formatPct(telemetry.systemPercent) }}</span>
                    </div>
                  </div>

                  <div class="flex items-center justify-between gap-2" data-testid="ai-context-skills-row">
                    <span class="flex min-w-0 items-center gap-2" style="color: var(--text-primary)">
                      <span class="h-2.5 w-2.5 shrink-0 rounded-[3px]" style="background: #14B8A6" />
                      <span class="truncate">
                        {{ isEn ? 'On-Demand Skills' : '按需技能' }}
                        <span
                          v-if="telemetry.loadedSkills.length > 0"
                          class="ml-1 text-[10px] font-medium"
                          style="color: var(--accent)"
                        >
                          ({{ telemetry.loadedSkills.map(skillLabel).join(' / ') }})
                        </span>
                        <span v-else class="ml-1 text-[10px]" style="color: var(--text-muted)">
                          ({{ isEn ? 'Idle · 0 overhead' : '未加载 · 零干扰' }})
                        </span>
                      </span>
                    </span>
                    <div class="flex shrink-0 items-center gap-3 font-mono tabular-nums">
                      <span style="color: var(--text-muted)">{{ formatTokens(telemetry.skillTokens) }}</span>
                      <span class="w-11 text-right font-semibold" style="color: var(--text-primary)">{{ formatPct(telemetry.skillPercent) }}</span>
                    </div>
                  </div>

                  <div
                    v-if="telemetry.compressedSummaryTokens > 0"
                    class="flex items-center justify-between gap-2"
                  >
                    <span class="flex items-center gap-2" style="color: var(--text-primary)">
                      <span class="h-2.5 w-2.5 rounded-[3px]" style="background: #10B981" />
                      {{ isEn ? 'Compressed Memory' : '压缩历史摘要' }}
                    </span>
                    <div class="flex items-center gap-3 font-mono tabular-nums">
                      <span style="color: var(--text-muted)">{{ formatTokens(telemetry.compressedSummaryTokens) }}</span>
                      <span class="w-11 text-right font-semibold" style="color: var(--text-primary)">{{ formatPct(telemetry.compressedSummaryPercent) }}</span>
                    </div>
                  </div>

                  <div class="flex items-center justify-between gap-2">
                    <span class="flex items-center gap-2" style="color: var(--text-primary)">
                      <span class="h-2.5 w-2.5 rounded-[3px]" style="background: #8B5CF6" />
                      {{ isEn ? 'Reasoning Tokens' : '思考推理消耗' }}
                    </span>
                    <div class="flex items-center gap-3 font-mono tabular-nums">
                      <span style="color: var(--text-muted)">{{ formatTokens(telemetry.reasoningTokens) }}</span>
                      <span class="w-11 text-right font-semibold" style="color: var(--text-primary)">{{ formatPct(telemetry.reasoningPercent) }}</span>
                    </div>
                  </div>

                  <div class="flex items-center justify-between gap-2">
                    <span class="flex items-center gap-2" style="color: var(--text-secondary)">
                      <span class="h-2.5 w-2.5 rounded-[3px]" style="background: var(--border-strong)" />
                      {{ isEn ? 'Remaining Space' : '剩余空间' }}
                    </span>
                    <div class="flex items-center gap-3 font-mono tabular-nums">
                      <span style="color: var(--text-muted)">{{ formatTokens(telemetry.remainingTokens) }}</span>
                      <span class="w-11 text-right font-semibold" style="color: var(--text-secondary)">{{ formatPct(telemetry.remainingPercent) }}</span>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Section 2: Prompt Cache Reuse vs Fresh Input (Blue + Amber Dual Bar) -->
              <div class="space-y-2 border-t pt-2.5" style="border-color: var(--border-subtle)">
                <div class="flex h-2 w-full overflow-hidden rounded-full" style="background: var(--bg-surface-muted)">
                  <div
                    class="h-full transition-all duration-300"
                    style="background: #3B82F6"
                    :style="{ width: `${telemetry.lastPromptTokens > 0 ? telemetry.lastCacheHitRate : 0}%` }"
                  />
                  <div
                    class="h-full transition-all duration-300"
                    style="background: #F59E0B"
                    :style="{ width: `${telemetry.lastPromptTokens > 0 ? Math.max(0, 100 - telemetry.lastCacheHitRate) : 0}%` }"
                  />
                </div>

                <div class="space-y-1.5 text-[11.5px]">
                  <div class="flex items-center justify-between gap-2">
                    <span class="flex items-center gap-2" style="color: var(--text-primary)">
                      <span class="h-2.5 w-2.5 rounded-full" style="background: #3B82F6" />
                      {{ isEn ? 'Cached Context Reused' : '缓存复用上下文' }}
                    </span>
                    <div class="flex items-center gap-3 font-mono tabular-nums">
                      <span style="color: var(--text-muted)">{{ formatTokens(telemetry.lastCachedTokens) }}</span>
                      <span class="w-11 text-right font-semibold" style="color: var(--text-primary)">{{ formatPct(telemetry.lastCacheHitRate) }}</span>
                    </div>
                  </div>

                  <div class="flex items-center justify-between gap-2">
                    <span class="flex items-center gap-2" style="color: var(--text-primary)">
                      <span class="h-2.5 w-2.5 rounded-full" style="background: #F59E0B" />
                      {{ isEn ? 'Fresh Input This Step' : '本步新增输入' }}
                    </span>
                    <div class="flex items-center gap-3 font-mono tabular-nums">
                      <span style="color: var(--text-muted)">{{ formatTokens(telemetry.lastFreshInputTokens) }}</span>
                      <span class="w-11 text-right font-semibold" style="color: var(--text-primary)">
                        {{ formatPct(telemetry.lastPromptTokens > 0 ? Math.max(0, 100 - telemetry.lastCacheHitRate) : 0) }}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Section 3: Saved Session Cache Records -->
              <div class="space-y-2 border-t pt-2.5" style="border-color: var(--border-subtle)">
                <div class="flex items-center gap-1.5 text-[11px] font-semibold" style="color: var(--text-muted)">
                  <Database class="h-3.5 w-3.5" />
                  <span>{{ isEn ? 'Session Cache Records' : '会话缓存记录' }}</span>
                  <span
                    class="rounded-full px-1.5 py-0.2 font-mono text-[10px]"
                    style="background: var(--bg-surface); color: var(--text-secondary)"
                  >
                    {{ assistant.sessions.length }}
                  </span>
                </div>

                <div v-if="assistant.sessions.length === 0" class="py-2 text-center text-[11px]" style="color: var(--text-muted)">
                  {{ isEn ? 'Send a message to start tracking prompt cache hits.' : '发送对话后将自动记录每轮上下文与缓存命中数据。' }}
                </div>

                <div v-else class="space-y-1.5">
                  <button
                    v-for="sess in assistant.sessions.slice(0, 6)"
                    :key="sess.id"
                    type="button"
                    class="w-full cursor-pointer rounded-xl border p-2.5 text-left transition-colors hover:border-[var(--accent)]"
                    :style="
                      sess.id === assistant.activeSessionId
                        ? { borderColor: 'var(--accent)', background: 'var(--bg-surface)' }
                        : { borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }
                    "
                    @click="handleSelectSession(sess.id)"
                  >
                    <div class="flex items-center justify-between gap-2">
                      <div class="flex min-w-0 items-center gap-1.5">
                        <span
                          class="h-2 w-2 shrink-0 rounded-full"
                          :style="{ background: sess.id === assistant.activeSessionId ? '#3B82F6' : '#10B981' }"
                        />
                        <span class="truncate text-[12px] font-semibold" style="color: var(--text-primary)">
                          {{ sess.title }}
                        </span>
                      </div>
                      <div class="flex shrink-0 items-center gap-1.5 font-mono text-[10px]">
                        <span
                          class="max-w-[92px] truncate rounded border px-1.5 py-0.5"
                          style="border-color: var(--border-subtle); color: var(--text-muted)"
                        >
                          {{ sess.model || 'AI' }}
                        </span>
                        <span
                          class="rounded-full px-1.5 py-0.5 font-semibold"
                          style="background: var(--bg-canvas); color: var(--text-secondary)"
                        >
                          {{ Math.ceil(sess.messages.length / 2) }}
                        </span>
                        <span class="font-bold" style="color: var(--text-primary)">
                          {{ Math.round(sessionContextPct(sess)) }}%
                        </span>
                      </div>
                    </div>

                    <div class="mt-1.5 flex items-center gap-2">
                      <div class="h-1.5 flex-1 overflow-hidden rounded-full" style="background: var(--bg-surface-muted)">
                        <div
                          class="h-full rounded-full"
                          :style="{
                            width: `${Math.max(2, sessionContextPct(sess))}%`,
                            background: sess.id === assistant.activeSessionId ? '#3B82F6' : '#10B981'
                          }"
                        />
                      </div>
                      <span class="shrink-0 font-mono text-[10px] tabular-nums" style="color: var(--text-muted)">
                        {{ formatTokens(sessionUsedTokens(sess)) }} / {{ formatTokens(inferModelContextWindow(sess.model)) }}
                      </span>
                    </div>

                    <div class="mt-1 flex flex-wrap items-center gap-3 font-mono text-[10.5px] tabular-nums" style="color: var(--text-muted)">
                      <span>{{ isEn ? 'Total' : '总' }} {{ formatTokens(sess.totalTokens) }}</span>
                      <span>{{ isEn ? 'Cache' : '缓存' }} {{ formatPct(sessionCacheHitPct(sess)) }}</span>
                      <span v-if="sess.avgTokPerSec > 0">{{ sess.avgTokPerSec.toFixed(1) }} tok/s</span>
                    </div>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <!-- API Unconfigured Warning Bar -->
          <div
            v-if="!smartStore.isAiConfigured"
            class="relative z-10 mx-4 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/12 px-3 py-2 text-[11.5px] text-amber-800 dark:text-amber-200"
          >
            <div class="flex min-w-0 items-center gap-2">
              <AlertTriangle class="h-4 w-4 shrink-0 text-amber-500" />
              <span>{{ isEn ? 'Configure & enable an LLM API key first to start chatting.' : '尚未开启外部大模型接口，请先配置 API Key 后再对话。' }}</span>
            </div>
            <button
              type="button"
              class="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-90"
              @click="goToAiSettings"
            >
              <Settings2 class="h-3 w-3" />
              {{ isEn ? 'Open Settings' : '去配置' }}
            </button>
          </div>

          <!-- Chat History Area -->
          <div
            ref="scrollAreaRef"
            class="cb-scroll relative z-10 min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3.5"
          >
            <!-- Empty Welcome & Starter Chips -->
            <div v-if="!assistant.hasHistory && !assistant.busy" class="flex flex-col items-center justify-center py-5 text-center">
              <div
                class="flex h-12 w-12 items-center justify-center rounded-2xl"
                style="background: var(--accent-soft); color: var(--accent)"
              >
                <Sparkles class="h-6 w-6" />
              </div>
              <h3 class="mt-3 text-sm font-bold" style="color: var(--text-primary)">
                {{ isEn ? 'Ask cubing questions or let AI manage your formulas' : '随时提问魔方手法，或让 AI 自由添加与删除公式' }}
              </h3>
              <p class="mt-1 max-w-md text-xs leading-relaxed" style="color: var(--text-muted)">
                {{
                  isEn
                    ? 'Formula add / delete / rename skills load strictly on demand with zero prompt clutter during regular chat.'
                    : '添加、删除、重命名公式库均已封装为按需 Skill：仅在需要操作公式库时动态加载，普通魔方问答零提示词干扰。'
                }}
              </p>

              <div class="mt-4 grid w-full max-w-lg grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  v-for="(item, idx) in starterPrompts"
                  :key="idx"
                  type="button"
                  class="cursor-pointer rounded-xl border p-2.5 text-left text-xs transition-colors hover:border-[var(--accent)]"
                  style="background: var(--bg-surface-muted); border-color: var(--border-subtle); color: var(--text-primary)"
                  @click="handleStarterClick(isEn ? item.en : item.zh)"
                >
                  {{ isEn ? item.en : item.zh }}
                </button>
              </div>
            </div>

            <!-- Message Bubbles -->
            <div
              v-for="msg in assistant.messages"
              :key="msg.id"
              class="flex flex-col gap-1.5"
              :class="msg.role === 'user' ? 'items-end' : 'items-start'"
            >
              <div
                class="cb-selectable max-w-[90%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed"
                :style="
                  msg.role === 'user'
                    ? { background: 'var(--accent)', color: 'var(--accent-fg)' }
                    : {
                        background: 'var(--bg-surface)',
                        color: 'var(--text-primary)',
                        border: '1px solid var(--border-subtle)'
                      }
                "
              >
                <details
                  v-if="msg.role === 'assistant' && msg.reasoning"
                  class="mb-2 rounded-xl border px-2.5 py-1.5 text-[11px]"
                  style="border-color: var(--border-subtle); background: var(--bg-canvas); color: var(--text-muted)"
                >
                  <summary class="cursor-pointer select-none font-medium">
                    {{ isEn ? 'Thinking process' : '查看思考过程' }}
                  </summary>
                  <div class="mt-1.5 whitespace-pre-wrap font-mono text-[11px] leading-relaxed">
                    {{ msg.reasoning }}
                  </div>
                </details>

                <div class="whitespace-pre-wrap break-words">{{ msg.content }}</div>

                <!-- Structured AI Add Formula Cards -->
                <div v-if="msg.proposals && msg.proposals.length > 0" class="mt-3 space-y-2">
                  <div
                    v-for="prop in msg.proposals"
                    :key="prop.id"
                    data-testid="ai-formula-proposal-card"
                    class="rounded-xl border p-2.5 text-left"
                    style="background: var(--bg-canvas); border-color: var(--border-subtle)"
                  >
                    <div class="flex flex-wrap items-center justify-between gap-1.5">
                      <div class="flex flex-wrap items-center gap-1.5">
                        <span
                          class="rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold"
                          style="background: var(--accent-soft); color: var(--accent)"
                        >
                          {{ prop.cubeMode }}
                        </span>
                        <span
                          class="rounded-md border px-1.5 py-0.5 text-[10px] font-semibold"
                          style="border-color: var(--border-subtle); color: var(--text-secondary)"
                        >
                          {{ prop.moduleName }}
                        </span>
                        <span class="text-xs font-bold" style="color: var(--text-primary)">
                          {{ prop.stateName }}
                        </span>
                      </div>

                      <span
                        v-if="prop.status === 'added'"
                        class="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-600 dark:text-emerald-400"
                      >
                        <CheckCircle2 class="h-3 w-3" />
                        {{ isEn ? 'Added' : '已自动入库' }}
                      </span>
                      <span
                        v-else-if="prop.status === 'duplicate'"
                        class="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-amber-600 dark:text-amber-400"
                      >
                        {{ isEn ? 'Already exists' : '库中已有' }}
                      </span>
                      <span
                        v-else-if="prop.status === 'error'"
                        class="rounded-full bg-rose-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-rose-600 dark:text-rose-400"
                      >
                        {{ isEn ? 'Invalid' : '校验未通过' }}
                      </span>
                    </div>

                    <div
                      class="mt-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-[12px] font-semibold tracking-wide"
                      style="background: var(--bg-surface); border-color: var(--border-subtle); color: var(--accent)"
                    >
                      {{ prop.formattedFormula || prop.formula }}
                    </div>

                    <div
                      v-if="prop.remark || prop.statusMessage"
                      class="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                      style="color: var(--text-muted)"
                    >
                      <span>{{ prop.statusMessage || prop.remark }}</span>
                      <button
                        v-if="prop.status === 'added' || prop.status === 'duplicate'"
                        type="button"
                        data-testid="ai-proposal-jump-btn"
                        class="inline-flex cursor-pointer items-center gap-1 font-semibold hover:underline"
                        style="color: var(--accent)"
                        @click="jumpToProposalInLibrary(prop)"
                      >
                        <span>{{ isEn ? 'Open in Library' : '前往公式库查看' }}</span>
                        <ArrowRight class="h-3 w-3" />
                      </button>
                      <button
                        v-else-if="prop.status === 'pending' && prop.valid"
                        type="button"
                        data-testid="ai-proposal-add-btn"
                        class="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold hover:opacity-90"
                        style="background: var(--accent); color: var(--accent-fg)"
                        @click="handleManualAddProposal(msg.id, prop.id)"
                      >
                        <Plus class="h-3 w-3" />
                        <span>{{ isEn ? 'Add to Library' : '添加到公式库' }}</span>
                      </button>
                    </div>
                  </div>
                </div>

                <!-- Structured AI Delete Formula Cards -->
                <div v-if="msg.deleteProposals && msg.deleteProposals.length > 0" class="mt-3 space-y-2">
                  <div
                    v-for="del in msg.deleteProposals"
                    :key="del.id"
                    data-testid="ai-delete-proposal-card"
                    class="rounded-xl border border-rose-500/30 bg-rose-500/8 p-2.5 text-left"
                  >
                    <div class="flex flex-wrap items-center justify-between gap-1.5">
                      <div class="flex flex-wrap items-center gap-1.5">
                        <span class="rounded-md bg-rose-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-rose-600 dark:text-rose-400">
                          {{ del.cubeMode }} · {{
                            del.targetType === 'mode'
                              ? isEn ? 'Full Mode' : '整阶公式库'
                              : del.targetType === 'module'
                                ? isEn ? 'Module' : '体系'
                                : del.targetType === 'state'
                                  ? isEn ? 'Case' : '状态'
                                  : isEn ? 'Formula' : '公式'
                          }}
                        </span>
                        <span class="text-xs font-bold" style="color: var(--text-primary)">
                          {{ del.stateName || del.moduleName || del.code || del.formula || `${del.cubeMode} 全部公式库` }}
                        </span>
                      </div>

                      <span
                        v-if="del.status === 'deleted'"
                        class="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-600 dark:text-emerald-400"
                      >
                        <CheckCircle2 class="h-3 w-3" />
                        {{ isEn ? 'Deleted' : '已自动删除' }}
                      </span>
                      <span
                        v-else-if="del.status === 'not_found'"
                        class="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-amber-600 dark:text-amber-400"
                      >
                        {{ isEn ? 'Not found' : '未找到目标' }}
                      </span>
                      <span
                        v-else-if="del.status === 'error'"
                        class="rounded-full bg-rose-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-rose-600 dark:text-rose-400"
                      >
                        {{ isEn ? 'Failed' : '删除失败' }}
                      </span>
                    </div>

                    <div
                      v-if="del.formula"
                      class="mt-1.5 rounded-lg border border-rose-500/20 px-2.5 py-1 font-mono text-[11.5px] line-through opacity-80"
                      style="background: var(--bg-surface); color: var(--text-secondary)"
                    >
                      {{ del.formula }}
                    </div>

                    <div class="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px]" style="color: var(--text-muted)">
                      <span>{{ del.statusMessage || del.reason }}</span>
                      <button
                        v-if="del.status === 'pending'"
                        type="button"
                        data-testid="ai-proposal-delete-btn"
                        class="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-rose-500 px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-90"
                        @click="handleManualDeleteProposal(msg.id, del.id)"
                      >
                        <Trash2 class="h-3 w-3" />
                        <span>{{ isEn ? 'Confirm Delete' : '确认删除' }}</span>
                      </button>
                    </div>
                  </div>
                </div>

                <!-- Structured AI Rename Library Cards -->
                <div v-if="msg.renameProposals && msg.renameProposals.length > 0" class="mt-3 space-y-2">
                  <div
                    v-for="ren in msg.renameProposals"
                    :key="ren.id"
                    data-testid="ai-rename-proposal-card"
                    class="rounded-xl border border-sky-500/30 bg-sky-500/8 p-2.5 text-left"
                  >
                    <div class="flex flex-wrap items-center justify-between gap-1.5">
                      <div class="flex flex-wrap items-center gap-1.5">
                        <span class="rounded-md bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-600 dark:text-sky-400">
                          {{ ren.cubeMode }} · {{
                            ren.targetType === 'module'
                              ? isEn ? 'Module' : '体系'
                              : ren.targetType === 'set'
                                ? isEn ? 'Group' : '分组'
                                : isEn ? 'Case' : '状态'
                          }}
                        </span>
                        <span class="text-xs font-medium line-through opacity-70" style="color: var(--text-secondary)">
                          {{ ren.oldName || ren.moduleName || ren.setName || ren.stateName || ren.code }}
                        </span>
                        <ArrowRight class="h-3 w-3 shrink-0 text-sky-500" />
                        <span class="text-xs font-bold" style="color: var(--text-primary)">
                          {{ ren.newName }}
                        </span>
                      </div>

                      <span
                        v-if="ren.status === 'renamed'"
                        class="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-600 dark:text-emerald-400"
                      >
                        <CheckCircle2 class="h-3 w-3" />
                        {{ isEn ? 'Renamed' : '已自动重命名' }}
                      </span>
                      <span
                        v-else-if="ren.status === 'not_found'"
                        class="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-amber-600 dark:text-amber-400"
                      >
                        {{ isEn ? 'Not found' : '未找到目标' }}
                      </span>
                      <span
                        v-else-if="ren.status === 'error'"
                        class="rounded-full bg-rose-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-rose-600 dark:text-rose-400"
                      >
                        {{ isEn ? 'Failed' : '重命名失败' }}
                      </span>
                    </div>

                    <div class="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px]" style="color: var(--text-muted)">
                      <span>{{ ren.statusMessage || ren.reason }}</span>
                      <button
                        v-if="ren.status === 'pending'"
                        type="button"
                        data-testid="ai-proposal-rename-btn"
                        class="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-sky-500 px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-90"
                        @click="handleManualRenameProposal(msg.id, ren.id)"
                      >
                        <Pencil class="h-3 w-3" />
                        <span>{{ isEn ? 'Confirm Rename' : '确认重命名' }}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-1.5 px-1 text-[10px]" style="color: var(--text-muted)">
                <span>{{ msg.createdAt }}</span>
                <span v-if="msg.model" class="font-mono">· {{ msg.model }}</span>
                <span v-if="msg.thinkingDepth" class="font-mono">· {{ depthLabel(msg.thinkingDepth) }}</span>
                <span
                  v-if="msg.loadedSkills && msg.loadedSkills.length > 0"
                  data-testid="ai-loaded-skills-badge"
                  class="rounded-full px-1.5 py-0.2 font-medium text-teal-600 dark:text-teal-400"
                  style="background: rgba(20, 184, 166, 0.12)"
                >
                  Skill: {{ msg.loadedSkills.map(skillLabel).join(' / ') }}
                </span>
                <span v-if="msg.latencyMs">· {{ (msg.latencyMs / 1000).toFixed(1) }}s</span>
                <span v-if="msg.usage && msg.usage.promptTokens > 0" class="font-mono text-sky-500">
                  · {{ isEn ? 'Cache' : '缓存' }} {{ formatPct((msg.usage.cachedTokens / msg.usage.promptTokens) * 100) }}
                </span>
                <span v-if="msg.tokPerSec" class="font-mono">· {{ msg.tokPerSec }} tok/s</span>
              </div>
            </div>

            <!-- Live Streaming Bubble -->
            <div v-if="assistant.busy" class="flex flex-col items-start gap-1">
              <div
                data-testid="ai-assistant-streaming-bubble"
                class="max-w-[90%] rounded-2xl border px-3.5 py-2.5 text-[13px] leading-relaxed"
                style="background: var(--bg-surface); border-color: var(--border-subtle); color: var(--text-primary)"
              >
                <div
                  v-if="assistant.streamingReasoning"
                  class="mb-2 max-h-28 overflow-y-auto rounded-xl border px-2.5 py-1.5 font-mono text-[11px]"
                  style="border-color: var(--border-subtle); background: var(--bg-canvas); color: var(--text-muted)"
                >
                  {{ assistant.streamingReasoning }}
                </div>
                <div v-if="assistant.streamingText" class="whitespace-pre-wrap break-words">
                  {{ assistant.streamingText }}
                </div>
                <div v-else class="flex items-center gap-2 text-xs" style="color: var(--text-muted)">
                  <span class="inline-block h-2 w-2 animate-pulse rounded-full" style="background: var(--accent)" />
                  <span>
                    {{
                      isEn
                        ? `AI is thinking (${depthLabel(assistant.effectiveThinkingDepth)})...`
                        : `AI 正在思考（${depthLabel(assistant.effectiveThinkingDepth)}）...`
                    }}
                  </span>
                </div>
              </div>
            </div>

            <!-- Error Banner -->
            <div
              v-if="assistant.error"
              data-testid="ai-assistant-error"
              class="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-400"
            >
              {{ assistant.error }}
            </div>
          </div>

          <!-- Clean IME Keyboard Composer Footer -->
          <div
            class="relative z-10 shrink-0 border-t px-3.5 py-3"
            style="border-color: var(--border-subtle); background: color-mix(in srgb, var(--bg-surface) 88%, transparent)"
          >
            <div class="flex items-end gap-2">
              <textarea
                v-model="draftInput"
                data-testid="ai-assistant-input"
                rows="1"
                :placeholder="
                  isEn
                    ? 'Type a question, or ask AI to add / delete / rename library items...'
                    : '输入魔方问题，或让 AI 自由添加 / 删除 / 重命名公式库...'
                "
                class="cb-selectable max-h-28 min-h-[40px] flex-1 resize-none rounded-xl border px-3 py-2 text-[13px] leading-snug focus:border-[var(--accent)] focus:outline-none"
                style="background: var(--bg-canvas); border-color: var(--border-subtle); color: var(--text-primary)"
                @keydown="handleTextareaKeydown"
              />

              <button
                v-if="assistant.busy"
                type="button"
                data-testid="ai-assistant-stop-btn"
                :title="isEn ? 'Stop' : '停止生成'"
                class="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-rose-500 text-white transition-opacity hover:opacity-90 active:scale-95"
                @click="assistant.cancelActiveRequest()"
              >
                <Square class="h-4 w-4 fill-current" />
              </button>
              <button
                v-else
                type="button"
                data-testid="ai-assistant-send-btn"
                :disabled="!draftInput.trim()"
                :title="isEn ? 'Send' : '发送'"
                class="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl transition-all active:scale-95 disabled:opacity-45"
                style="background: var(--accent); color: var(--accent-fg)"
                @click="handleSend"
              >
                <Send class="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
