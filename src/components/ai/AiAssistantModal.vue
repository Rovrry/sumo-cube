<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  AlertTriangle,
  ArrowRight,
  ArrowUp,
  BookOpen,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  Cpu,
  Database,
  History,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Settings2,
  Sparkles,
  Square,
  Trash2,
  Wand2,
  X
} from 'lucide-vue-next'
import GlassLens from '@/components/common/GlassLens.vue'
import { getSkillDisplayName, type AiAssistantSkillId } from '@/core/aiAssistantSkills'
import type { AiFormulaProposal } from '@/core/aiFormulaAssistant'
import { AI_THINKING_DEPTH_OPTIONS } from '@/core/aiSolveAnalyzer'
import { useI18n } from '@/i18n'
import {
  inferModelContextWindow,
  useAiAssistantStore,
  type AiChatSession,
  type AiRunStep
} from '@/stores/aiAssistantStore'
import { useCubeModeStore } from '@/stores/cubeModeStore'
import { useLibraryStore } from '@/stores/libraryStore'
import { useSettingStore } from '@/stores/settingStore'
import { useSmartCubeStore } from '@/stores/smartCubeStore'
import { useUiStore } from '@/stores/uiStore'
import { cleanReasoningText, renderAiMarkdownToHtml } from '@/utils/aiMarkdown'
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
const inputFocused = ref(false)
const scrollAreaRef = ref<HTMLDivElement | null>(null)
const textareaRef = ref<HTMLTextAreaElement | null>(null)

// Inline drawers inside upper capsule tray (mutually exclusive)
type CapsuleDrawer = 'none' | 'model' | 'depth' | 'history' | 'cache'
const activeDrawer = ref<CapsuleDrawer>('none')
const stepsCollapsed = ref(false)
const modelSearchQuery = ref('')
const customModelInput = ref('')

// Rotating editorial placeholder (matches the video's gentle cycling prompts)
const placeholderIdx = ref(0)
const ROTATING_PLACEHOLDERS = [
  { zh: '问我任何魔方问题，或直接操作公式库...', en: 'Ask anything about cubing or your library...' },
  { zh: '帮我优化三阶 F2L 观察与连贯手法...', en: 'Help me improve 3x3 F2L lookahead...' },
  { zh: '把三阶 OLL 重命名为「顶层翻色 OLL」...', en: 'Rename 3x3 OLL module to Top Orientation...' },
  { zh: '添加一条六面回字花式公式到公式库...', en: 'Add a cube-in-a-cube pattern to my library...' }
]

const starterPrompts = [
  {
    shortZh: '添加六面回字公式',
    shortEn: 'Add cube-in-a-cube',
    zh: '帮我添加一个 3×3 六面回字花式公式到公式库',
    en: 'Add a 3x3 cube-in-a-cube pattern formula to my library'
  },
  {
    shortZh: '重命名 OLL 体系',
    shortEn: 'Rename OLL module',
    zh: '把三阶 OLL 体系重命名为「顶层翻色 OLL」',
    en: 'Rename the 3x3 OLL module to "Top Orientation OLL"'
  },
  {
    shortZh: 'F2L 观察怎么练',
    shortEn: 'F2L lookahead tips',
    zh: '三阶 F2L 观察停顿多，怎么系统练习无停顿？',
    en: 'How should I drill 3x3 F2L lookahead to eliminate pauses?'
  }
]

// Ambient micro-dust starfield coordinates (subtle celestial ambiance around top spotlight halo)
const STAR_DUST: ReadonlyArray<{ x: number; y: number; s: number; d: number; o: number }> = [
  { x: 16, y: 18, s: 2, d: 0.2, o: 0.48 },
  { x: 24, y: 31, s: 1.5, d: 1.1, o: 0.35 },
  { x: 32, y: 14, s: 2, d: 2.3, o: 0.55 },
  { x: 41, y: 26, s: 1.5, d: 0.7, o: 0.42 },
  { x: 48, y: 12, s: 2.5, d: 1.6, o: 0.6 },
  { x: 54, y: 22, s: 1.5, d: 2.9, o: 0.4 },
  { x: 63, y: 16, s: 2, d: 0.5, o: 0.52 },
  { x: 71, y: 28, s: 1.5, d: 1.8, o: 0.38 },
  { x: 79, y: 19, s: 2, d: 2.5, o: 0.46 },
  { x: 85, y: 34, s: 1.5, d: 0.9, o: 0.32 },
  { x: 21, y: 66, s: 1.5, d: 1.4, o: 0.3 },
  { x: 37, y: 74, s: 2, d: 2.2, o: 0.36 },
  { x: 61, y: 72, s: 1.5, d: 0.6, o: 0.34 },
  { x: 76, y: 68, s: 2, d: 1.9, o: 0.4 }
]

// Live ticking clock for active run elapsed & per-step durations
const liveNow = ref<number>(performance.now())
const visualKeyboardInsetPx = ref<number>(0)
let tickTimer: ReturnType<typeof setInterval> | null = null
let placeholderTimer: ReturnType<typeof setInterval> | null = null

const isDark = computed(() => settings.themeMode === 'dark')
const telemetry = computed(() => assistant.contextTelemetry)

const isTouchDevice = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(pointer: coarse)').matches

const keyboardOpen = computed(
  () => visualKeyboardInsetPx.value > 80 || (isTouchDevice() && inputFocused.value)
)

const showSuggestionPills = computed(
  () =>
    !assistant.busy &&
    activeDrawer.value === 'none' &&
    !keyboardOpen.value &&
    assistant.messages.length === 0 &&
    assistant.activeRun === null
)

function updateVisualViewportInset() {
  if (typeof window === 'undefined' || !window.visualViewport) return
  const vv = window.visualViewport
  // Fallback keyboard inset when visualViewport shrinks relative to layout viewport (e.g. mobile browsers)
  const occluded = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop))
  visualKeyboardInsetPx.value = occluded > 60 ? occluded : 0
}

const hasExpandedTray = computed(
  () =>
    activeDrawer.value !== 'none' ||
    assistant.messages.length > 0 ||
    assistant.busy ||
    assistant.activeRun !== null ||
    Boolean(assistant.error) ||
    !smartStore.isAiConfigured
)

const isEngaged = computed(
  () => inputFocused.value || draftInput.value.trim().length > 0 || assistant.busy
)

const currentPlaceholder = computed(() => {
  const item = ROTATING_PLACEHOLDERS[placeholderIdx.value % ROTATING_PLACEHOLDERS.length]
  return isEn.value ? item.en : item.zh
})

const activeRunElapsedSec = computed(() => {
  const run = assistant.activeRun
  if (!run) return ''
  const end = run.finishedAt ?? liveNow.value
  const sec = Math.max(0, (end - run.startedAt) / 1000)
  return `${sec.toFixed(1)}s`
})

const taskHeaderTitle = computed(() => {
  if (activeDrawer.value === 'model') return isEn.value ? 'Channels & Models' : '切换渠道与大模型'
  if (activeDrawer.value === 'depth') return isEn.value ? 'Thinking Depth' : '模型思考深度'
  if (activeDrawer.value === 'history')
    return isEn.value ? `Saved History (${assistant.sessions.length})` : `历史对话记录（${assistant.sessions.length}）`
  if (activeDrawer.value === 'cache')
    return isEn.value ? 'Context Window · 512k Auto-Compact' : '上下文与缓存（默认 512k）'
  if (assistant.activeRun?.prompt) return assistant.activeRun.prompt
  const lastUser = [...assistant.messages].reverse().find((m) => m.role === 'user')
  if (lastUser?.content) return lastUser.content
  return isEn.value ? 'SuMo AI Assistant' : '素魔 AI 助手'
})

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

const shortModelName = computed(() => {
  const raw = smartStore.aiConfig.model || (isEn.value ? 'Model' : '选择模型')
  return raw.length > 22 ? `${raw.slice(0, 20)}…` : raw
})

function formatStepDuration(step: AiRunStep): string {
  if (step.status === 'pending') return ''
  if (step.durationMs !== undefined) return `${(step.durationMs / 1000).toFixed(1)}s`
  if (step.status === 'active' && step.startedAt !== undefined) {
    return `${Math.max(0, (liveNow.value - step.startedAt) / 1000).toFixed(1)}s`
  }
  return ''
}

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

function skillLabel(id: AiAssistantSkillId): string {
  return getSkillDisplayName(id, settings.locale)
}

function toggleDrawer(which: Exclude<CapsuleDrawer, 'none'>) {
  activeDrawer.value = activeDrawer.value === which ? 'none' : which
}

function scrollToBottom() {
  void nextTick(() => {
    const el = scrollAreaRef.value
    if (el) {
      el.scrollTop = el.scrollHeight
    }
  })
}

function autoGrowTextarea() {
  const el = textareaRef.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${Math.min(112, Math.max(32, el.scrollHeight))}px`
}

function startTimers() {
  if (!tickTimer) {
    tickTimer = setInterval(() => {
      if (assistant.busy) {
        liveNow.value = performance.now()
      }
    }, 100)
  }
  if (!placeholderTimer) {
    placeholderTimer = setInterval(() => {
      if (!draftInput.value.trim()) {
        placeholderIdx.value = (placeholderIdx.value + 1) % ROTATING_PLACEHOLDERS.length
      }
    }, 4200)
  }
}

function stopTimers() {
  if (tickTimer) {
    clearInterval(tickTimer)
    tickTimer = null
  }
  if (placeholderTimer) {
    clearInterval(placeholderTimer)
    placeholderTimer = null
  }
}

function handleEscKeydown(e: KeyboardEvent) {
  if (e.key !== 'Escape' || !assistant.modalOpen) return
  if (activeDrawer.value !== 'none') {
    activeDrawer.value = 'none'
  } else {
    assistant.closeModal()
  }
}

watch(
  () => [assistant.messages.length, assistant.streamingText, assistant.streamingReasoning, assistant.modalOpen],
  () => {
    if (assistant.modalOpen && activeDrawer.value === 'none') {
      scrollToBottom()
    }
  }
)

watch(
  () => assistant.busy,
  (isBusy) => {
    if (isBusy) {
      liveNow.value = performance.now()
      stepsCollapsed.value = false
    }
  }
)

watch(
  () => assistant.modalOpen,
  (open) => {
    if (open) {
      startTimers()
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
      void nextTick(() => {
        autoGrowTextarea()
        updateVisualViewportInset()
        // Desktop auto-focuses input immediately; touch phones wait for user tap so soft keyboard never pops up unprompted
        if (import.meta.env.MODE !== 'test' && !isTouchDevice()) {
          textareaRef.value?.focus()
        }
      })
    } else {
      activeDrawer.value = 'none'
      visualKeyboardInsetPx.value = 0
      stopTimers()
    }
  }
)

watch(
  () => smartStore.aiConfig.model,
  (val) => {
    customModelInput.value = val || ''
  }
)

watch(draftInput, () => {
  void nextTick(autoGrowTextarea)
})

onMounted(() => {
  window.addEventListener('keydown', handleEscKeydown)
  window.visualViewport?.addEventListener('resize', updateVisualViewportInset)
  window.visualViewport?.addEventListener('scroll', updateVisualViewportInset)
  updateVisualViewportInset()
  if (assistant.modalOpen) {
    startTimers()
    if (!smartStore.aiConfigLoaded) {
      void smartStore.loadAiConfig()
    }
  }
})

onUnmounted(() => {
  window.removeEventListener('keydown', handleEscKeydown)
  window.visualViewport?.removeEventListener('resize', updateVisualViewportInset)
  window.visualViewport?.removeEventListener('scroll', updateVisualViewportInset)
  stopTimers()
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
  activeDrawer.value = 'none'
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
  activeDrawer.value = 'none'
  ui.notify(isEn.value ? `Model set to ${m}` : `已切换模型为 ${m}`, 'success', 1800)
}

async function handleSelectThinkingDepth(depth: AiThinkingDepth) {
  await assistant.setThinkingDepth(depth)
}

function handleSelectSession(sessionId: string) {
  assistant.selectSession(sessionId)
  activeDrawer.value = 'none'
}

function handleNewSession() {
  assistant.createNewSession()
  activeDrawer.value = 'none'
  stepsCollapsed.value = false
  void nextTick(() => textareaRef.value?.focus())
}

async function handleSend() {
  const text = draftInput.value.trim()
  if (!text || assistant.busy) return
  draftInput.value = ''
  activeDrawer.value = 'none'
  stepsCollapsed.value = false
  liveNow.value = performance.now()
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
</script>

<template>
  <Teleport to="body">
    <Transition name="ai-spotlight-modal">
      <div
        v-if="assistant.modalOpen"
        data-testid="ai-assistant-modal"
        role="dialog"
        aria-modal="true"
        :aria-label="isEn ? 'SuMo AI Assistant' : '素魔 AI 对话助手'"
        class="ai-spotlight-backdrop fixed inset-0 z-[135] flex flex-col items-center justify-center overflow-hidden px-3 sm:px-6"
        :class="isDark ? 'is-dark' : 'is-light'"
        :style="{
          paddingTop: 'max(1rem, calc(var(--cb-safe-top, env(safe-area-inset-top, 0px)) + 0.65rem))',
          paddingBottom:
            visualKeyboardInsetPx > 0
              ? `calc(${visualKeyboardInsetPx}px + 0.65rem)`
              : 'max(0.85rem, calc(max(var(--cb-safe-bottom, env(safe-area-inset-bottom, 0px)), var(--cb-ime-bottom, 0px)) + 0.65rem))'
        }"
        @click.self="assistant.closeModal()"
      >
        <!-- Ambient Starfield Micro-Dust -->
        <div aria-hidden="true" class="pointer-events-none absolute inset-0 overflow-hidden">
          <span
            v-for="(star, idx) in STAR_DUST"
            :key="idx"
            class="ai-star-speck"
            :style="{
              left: `${star.x}%`,
              top: `${star.y}%`,
              width: `${star.s}px`,
              height: `${star.s}px`,
              opacity: isDark ? star.o : star.o * 0.45,
              animationDelay: `${star.d}s`
            }"
          />
        </div>

        <!-- Centered Spotlight Stage (strictly bounded inside safe-top .. keyboard-top!) -->
        <div class="relative z-10 flex max-h-full min-h-0 w-full max-w-[660px] flex-col items-center sm:max-h-[84dvh]">
          <!-- Celestial Top Aurora Halo (intensifies when engaged / running) -->
          <div
            aria-hidden="true"
            class="ai-aurora-halo pointer-events-none"
            :class="{ 'is-engaged': isEngaged, 'is-busy': assistant.busy, 'is-expanded': hasExpandedTray }"
          />

          <!-- Floating Luminous Command Capsule -->
          <div
            data-testid="ai-command-capsule"
            class="ai-command-capsule relative flex max-h-full min-h-0 w-full flex-col overflow-hidden"
            :class="[isDark ? 'is-dark' : 'is-light', { 'is-engaged': isEngaged, 'is-expanded': hasExpandedTray }]"
          >
            <!-- Top Specular Rim Glow -->
            <div aria-hidden="true" class="ai-capsule-top-rim pointer-events-none" />

            <!-- ==================== UPWARD-EXPANDING UPPER TRAY ==================== -->
            <div class="ai-tray-grid min-h-0" :class="{ 'is-open flex-1': hasExpandedTray }">
              <div class="flex min-h-0 flex-col overflow-hidden">
                <div
                  v-if="hasExpandedTray"
                  class="flex min-h-0 flex-1 flex-col border-b"
                  :style="{ borderColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.08)' }"
                >
                  <!-- Task / Tray Top Header Bar (matches video's title + live elapsed seconds) -->
                  <div
                    class="flex shrink-0 items-center justify-between gap-3 border-b px-4 py-3"
                    :style="{ borderColor: isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(15, 23, 42, 0.06)' }"
                  >
                    <div class="flex min-w-0 items-center gap-2">
                      <span
                        v-if="assistant.busy"
                        class="inline-block h-2 w-2 shrink-0 animate-pulse rounded-full"
                        :style="{ background: isDark ? '#ffffff' : 'var(--accent)' }"
                      />
                      <h2
                        class="ai-editorial-title truncate text-[14.5px] font-medium tracking-tight"
                        :style="{ color: isDark ? 'rgba(248, 250, 252, 0.94)' : '#0f172a' }"
                      >
                        {{ taskHeaderTitle }}
                      </h2>
                    </div>

                    <div class="flex shrink-0 items-center gap-2.5">
                      <span
                        v-if="activeDrawer === 'none' && activeRunElapsedSec"
                        data-testid="ai-run-elapsed"
                        class="font-mono text-[11.5px] tabular-nums"
                        :style="{ color: isDark ? 'rgba(255, 255, 255, 0.44)' : 'rgba(15, 23, 42, 0.48)' }"
                      >
                        {{ activeRunElapsedSec }}
                      </span>

                      <button
                        v-if="activeDrawer !== 'none'"
                        type="button"
                        class="cursor-pointer rounded-full px-2 py-0.5 text-[11px] font-medium transition-colors"
                        :style="{
                          background: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.06)',
                          color: isDark ? 'rgba(255, 255, 255, 0.72)' : '#475569'
                        }"
                        @click="activeDrawer = 'none'"
                      >
                        {{ isEn ? 'Back' : '返回对话' }}
                      </button>

                      <button
                        type="button"
                        data-testid="ai-assistant-close-btn"
                        :aria-label="isEn ? 'Close' : '关闭'"
                        class="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full transition-colors"
                        :style="{ color: isDark ? 'rgba(255, 255, 255, 0.46)' : 'rgba(15, 23, 42, 0.46)' }"
                        @click="assistant.closeModal()"
                      >
                        <X class="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <!-- ========== INLINE DRAWER: MODEL & CHANNEL SWITCHER ========== -->
                  <div
                    v-if="activeDrawer === 'model'"
                    data-testid="ai-assistant-model-drawer"
                    class="cb-scroll space-y-3 overflow-y-auto px-4 py-3.5 text-xs"
                  >
                    <div v-if="(smartStore.aiConfig.channels?.length ?? 0) > 0" class="space-y-1.5">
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
                          {{ isEn ? 'Manage Channels' : '去设置管理渠道 / Key' }}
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
                              : {
                                  borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.10)',
                                  background: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.03)',
                                  color: 'var(--text-secondary)'
                                }
                          "
                          @click="handleSwitchChannel(ch.id)"
                        >
                          <Check v-if="ch.id === smartStore.aiConfig.activeChannelId" class="h-3 w-3" />
                          <span>{{ ch.name }}</span>
                        </button>
                      </div>
                    </div>

                    <div class="space-y-2">
                      <div class="flex items-center justify-between gap-2">
                        <span class="text-[11px] font-semibold" style="color: var(--text-muted)">
                          {{ isEn ? 'Switch Model' : '选择或输入模型名称' }}
                        </span>
                        <button
                          type="button"
                          data-testid="ai-chat-fetch-models-btn"
                          :disabled="assistant.fetchingModels"
                          class="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors hover:border-[var(--accent)] disabled:opacity-50"
                          :style="{
                            borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.12)',
                            background: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.8)',
                            color: 'var(--text-primary)'
                          }"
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
                          class="cb-selectable h-8 flex-1 rounded-xl border px-3 font-mono text-[11.5px] focus:border-[var(--accent)] focus:outline-none"
                          :style="{
                            background: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.85)',
                            borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.12)',
                            color: 'var(--text-primary)'
                          }"
                          @keydown.enter.prevent="handleApplyCustomModel"
                        />
                        <button
                          type="button"
                          data-testid="ai-chat-apply-model-btn"
                          class="h-8 cursor-pointer rounded-xl px-3.5 text-[11.5px] font-semibold hover:opacity-90"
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
                          :style="{
                            background: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.75)',
                            borderColor: isDark ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.10)',
                            color: 'var(--text-primary)'
                          }"
                        />
                        <div class="cb-scroll max-h-40 space-y-1 overflow-y-auto pr-0.5">
                          <button
                            v-for="m in filteredGatewayModels"
                            :key="m.id"
                            type="button"
                            :data-testid="`ai-chat-model-opt-${m.id}`"
                            class="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-left transition-colors hover:border-[var(--accent)]"
                            :style="
                              m.id === smartStore.aiConfig.model
                                ? { borderColor: 'var(--accent)', background: 'var(--accent-soft)', color: 'var(--accent)' }
                                : {
                                    borderColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)',
                                    background: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.6)',
                                    color: 'var(--text-primary)'
                                  }
                            "
                            @click="handlePickModel(m.id, m.thinkingLevels)"
                          >
                            <span class="truncate font-mono text-[11px] font-medium">{{ m.id }}</span>
                            <span
                              v-if="m.thinkingLevels && m.thinkingLevels.length > 0"
                              class="shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[9.5px]"
                              :style="{
                                background: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)',
                                color: 'var(--text-muted)'
                              }"
                            >
                              {{ m.thinkingLevels.join('/') }}
                            </span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  <!-- ========== INLINE DRAWER: THINKING DEPTH STRIP ========== -->
                  <div
                    v-else-if="activeDrawer === 'depth'"
                    class="space-y-3 px-4 py-3.5 text-xs"
                  >
                    <div class="flex items-center justify-between gap-2">
                      <span class="text-[11.5px]" style="color: var(--text-muted)">
                        {{ isEn ? 'Adjust reasoning effort (Off through Max)' : '调节当前模型思考深度（支持至 Max 满血推理）' }}
                      </span>
                      <span
                        v-if="assistant.isGatewayProvidedDepth"
                        data-testid="ai-assistant-gateway-depth-badge"
                        class="rounded-full border px-2 py-0.5 text-[10px] font-medium"
                        style="border-color: color-mix(in srgb, var(--accent) 40%, var(--border-subtle)); color: var(--accent)"
                      >
                        {{ isEn ? 'Gateway' : '网关提供' }}
                      </span>
                    </div>

                    <div
                      role="radiogroup"
                      aria-orientation="horizontal"
                      :aria-label="isEn ? 'Thinking Depth' : '模型思考深度'"
                      data-glass-host=""
                      data-testid="ai-assistant-thinking-strip"
                      class="relative grid gap-1 rounded-xl border p-1"
                      :class="thinkingGridClass"
                      :style="{
                        background: isDark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(15, 23, 42, 0.04)',
                        borderColor: isDark ? 'rgba(255, 255, 255, 0.10)' : 'rgba(15, 23, 42, 0.09)',
                        '--cb-segmented-inactive-color': 'var(--text-secondary)'
                      }"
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
                        class="relative h-8 cursor-pointer select-none rounded-lg font-mono text-[11px] transition-colors"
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
                  </div>

                  <!-- ========== INLINE DRAWER: PERSISTENT HISTORY ========== -->
                  <div
                    v-else-if="activeDrawer === 'history'"
                    data-testid="ai-assistant-history-panel"
                    class="cb-scroll space-y-2.5 overflow-y-auto px-4 py-3.5 text-xs"
                  >
                    <div class="flex items-center justify-between gap-2">
                      <span class="text-[11px]" style="color: var(--text-muted)">
                        {{ isEn ? 'Local saved conversations' : '本地持久化保存的历史对话' }}
                      </span>
                      <div class="flex items-center gap-2">
                        <button
                          type="button"
                          class="inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium hover:opacity-90"
                          style="background: var(--accent-soft); color: var(--accent)"
                          @click="handleNewSession"
                        >
                          <Plus class="h-3 w-3" />
                          <span>{{ isEn ? 'New' : '新对话' }}</span>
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

                    <div v-if="assistant.sessions.length === 0" class="py-6 text-center text-[11.5px]" style="color: var(--text-muted)">
                      {{ isEn ? 'No saved conversations yet.' : '暂无历史对话记录，发条消息后将自动保存。' }}
                    </div>

                    <div v-else class="space-y-1.5">
                      <div
                        v-for="sess in assistant.sessions"
                        :key="sess.id"
                        :data-testid="`ai-history-item-${sess.id}`"
                        class="flex items-center justify-between gap-2 rounded-xl border px-3 py-2 transition-colors"
                        :style="
                          sess.id === assistant.activeSessionId
                            ? { borderColor: 'var(--accent)', background: 'var(--accent-soft)' }
                            : {
                                borderColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)',
                                background: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.6)'
                              }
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
                            <span v-if="sess.model" class="max-w-[110px] truncate">· {{ sess.model }}</span>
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

                  <!-- ========== INLINE DRAWER: 512K CONTEXT & CACHE TELEMETRY ========== -->
                  <div
                    v-else-if="activeDrawer === 'cache'"
                    data-testid="ai-assistant-cache-panel"
                    class="cb-scroll space-y-3 overflow-y-auto px-4 py-3.5 text-xs"
                  >
                    <div class="space-y-2">
                      <div class="flex items-center justify-between gap-2">
                        <span class="text-[11px] font-medium" style="color: var(--text-muted)">
                          {{ isEn ? 'Context Window (512k Auto-Compact)' : '上下文窗口（默认 512k · 超限自动压缩）' }}
                        </span>
                        <div class="flex items-center gap-1.5">
                          <span
                            data-testid="ai-context-compression-badge"
                            class="rounded-full border px-2 py-0.5 font-mono text-[10px]"
                            :style="{
                              borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.10)',
                              background: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.04)',
                              color: 'var(--text-muted)'
                            }"
                          >
                            {{ isEn ? `Compressed ${telemetry.compressionCount}×` : `已压缩 ${telemetry.compressionCount} 次` }}
                          </span>
                          <button
                            v-if="assistant.messages.length >= 4"
                            type="button"
                            data-testid="ai-context-compress-btn"
                            class="cursor-pointer rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors hover:border-[var(--accent)]"
                            style="border-color: var(--border-subtle); color: var(--accent)"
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

                      <div
                        class="flex h-1.5 w-full overflow-hidden rounded-full"
                        :style="{ background: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)' }"
                      >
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

                      <div class="space-y-1.5 pt-1 text-[11.5px]">
                        <div class="flex items-center justify-between gap-2">
                          <span class="flex items-center gap-2" style="color: var(--text-primary)">
                            <span class="h-2 w-2 rounded-[3px]" style="background: #3B82F6" />
                            {{ isEn ? 'Messages' : '对话消息' }}
                          </span>
                          <div class="flex items-center gap-3 font-mono tabular-nums">
                            <span style="color: var(--text-muted)">{{ formatTokens(telemetry.messagesTokens) }}</span>
                            <span class="w-11 text-right font-semibold" style="color: var(--text-primary)">{{ formatPct(telemetry.messagesPercent) }}</span>
                          </div>
                        </div>

                        <div class="flex items-center justify-between gap-2">
                          <span class="flex items-center gap-2" style="color: var(--text-primary)">
                            <span class="h-2 w-2 rounded-[3px]" style="background: #F97316" />
                            {{ isEn ? 'Core Prompt' : '基础系统提示' }}
                          </span>
                          <div class="flex items-center gap-3 font-mono tabular-nums">
                            <span style="color: var(--text-muted)">{{ formatTokens(telemetry.systemTokens) }}</span>
                            <span class="w-11 text-right font-semibold" style="color: var(--text-primary)">{{ formatPct(telemetry.systemPercent) }}</span>
                          </div>
                        </div>

                        <div class="flex items-center justify-between gap-2" data-testid="ai-context-skills-row">
                          <span class="flex min-w-0 items-center gap-2" style="color: var(--text-primary)">
                            <span class="h-2 w-2 shrink-0 rounded-[3px]" style="background: #14B8A6" />
                            <span class="truncate">
                              {{ isEn ? 'On-Demand Skills' : '按需技能' }}
                              <span v-if="telemetry.loadedSkills.length > 0" class="ml-1 text-[10px] font-medium" style="color: var(--accent)">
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

                        <div v-if="telemetry.compressedSummaryTokens > 0" class="flex items-center justify-between gap-2">
                          <span class="flex items-center gap-2" style="color: var(--text-primary)">
                            <span class="h-2 w-2 rounded-[3px]" style="background: #10B981" />
                            {{ isEn ? 'Compressed Memory' : '压缩历史摘要' }}
                          </span>
                          <div class="flex items-center gap-3 font-mono tabular-nums">
                            <span style="color: var(--text-muted)">{{ formatTokens(telemetry.compressedSummaryTokens) }}</span>
                            <span class="w-11 text-right font-semibold" style="color: var(--text-primary)">{{ formatPct(telemetry.compressedSummaryPercent) }}</span>
                          </div>
                        </div>

                        <div v-if="telemetry.reasoningTokens > 0" class="flex items-center justify-between gap-2">
                          <span class="flex items-center gap-2" style="color: var(--text-primary)">
                            <span class="h-2 w-2 rounded-[3px]" style="background: #8B5CF6" />
                            {{ isEn ? 'Thinking Tokens' : '思考推理消耗' }}
                          </span>
                          <div class="flex items-center gap-3 font-mono tabular-nums">
                            <span style="color: var(--text-muted)">{{ formatTokens(telemetry.reasoningTokens) }}</span>
                            <span class="w-11 text-right font-semibold" style="color: var(--text-primary)">{{ formatPct(telemetry.reasoningPercent) }}</span>
                          </div>
                        </div>

                        <div class="flex items-center justify-between gap-2">
                          <span class="flex items-center gap-2" style="color: var(--text-muted)">
                            <span class="h-2 w-2 rounded-[3px]" :style="{ background: isDark ? 'rgba(255,255,255,0.16)' : 'rgba(15,23,42,0.16)' }" />
                            {{ isEn ? 'Remaining Space' : '剩余空间' }}
                          </span>
                          <div class="flex items-center gap-3 font-mono tabular-nums">
                            <span style="color: var(--text-muted)">{{ formatTokens(telemetry.remainingTokens) }}</span>
                            <span class="w-11 text-right font-semibold" style="color: var(--text-muted)">{{ formatPct(telemetry.remainingPercent) }}</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div
                      class="space-y-2 border-t pt-2.5"
                      :style="{ borderColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)' }"
                    >
                      <div
                        class="flex h-1.5 w-full overflow-hidden rounded-full"
                        :style="{ background: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)' }"
                      >
                        <div
                          class="h-full transition-all duration-300"
                          style="background: #3B82F6"
                          :style="{ width: `${telemetry.lastCacheHitRate}%` }"
                        />
                        <div
                          class="h-full transition-all duration-300"
                          style="background: #F59E0B"
                          :style="{ width: `${telemetry.lastPromptTokens > 0 ? 100 - telemetry.lastCacheHitRate : 0}%` }"
                        />
                      </div>

                      <div class="space-y-1 text-[11.5px]">
                        <div class="flex items-center justify-between gap-2">
                          <span class="flex items-center gap-2" style="color: var(--text-primary)">
                            <span class="h-2 w-2 rounded-full" style="background: #3B82F6" />
                            {{ isEn ? 'Cached Context Reuse' : '缓存复用上下文' }}
                            <span v-if="telemetry.lastEstimated && telemetry.turnCount > 0" class="text-[10px]" style="color: var(--text-muted)">
                              ({{ isEn ? 'est.' : '估算' }})
                            </span>
                          </span>
                          <div class="flex items-center gap-3 font-mono tabular-nums">
                            <span style="color: var(--text-muted)">{{ formatTokens(telemetry.lastCachedTokens) }}</span>
                            <span class="w-11 text-right font-semibold" style="color: var(--text-primary)">{{ formatPct(telemetry.lastCacheHitRate) }}</span>
                          </div>
                        </div>

                        <div class="flex items-center justify-between gap-2">
                          <span class="flex items-center gap-2" style="color: var(--text-primary)">
                            <span class="h-2 w-2 rounded-full" style="background: #F59E0B" />
                            {{ isEn ? 'Fresh Input This Step' : '本步新增输入' }}
                          </span>
                          <div class="flex items-center gap-3 font-mono tabular-nums">
                            <span style="color: var(--text-muted)">{{ formatTokens(telemetry.lastFreshInputTokens) }}</span>
                            <span class="w-11 text-right font-semibold" style="color: var(--text-primary)">
                              {{ formatPct(telemetry.lastPromptTokens > 0 ? 100 - telemetry.lastCacheHitRate : 0) }}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div
                      v-if="assistant.sessions.length > 0"
                      class="space-y-1.5 border-t pt-2.5"
                      :style="{ borderColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)' }"
                    >
                      <div class="flex items-center justify-between text-[11px]" style="color: var(--text-muted)">
                        <span>{{ isEn ? 'Session Cache Records' : '各会话缓存记录' }}</span>
                        <span class="font-mono">{{ assistant.sessions.length }}</span>
                      </div>
                      <div class="space-y-1.5">
                        <button
                          v-for="sess in assistant.sessions.slice(0, 6)"
                          :key="`cache-${sess.id}`"
                          type="button"
                          class="w-full cursor-pointer rounded-xl border p-2 text-left transition-colors hover:border-[var(--accent)]"
                          :style="
                            sess.id === assistant.activeSessionId
                              ? { borderColor: 'var(--accent)', background: 'var(--accent-soft)' }
                              : {
                                  borderColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)',
                                  background: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.55)'
                                }
                          "
                          @click="handleSelectSession(sess.id)"
                        >
                          <div class="flex items-center justify-between gap-2">
                            <span class="truncate text-[11.5px] font-semibold" style="color: var(--text-primary)">
                              {{ sess.title }}
                            </span>
                            <span class="shrink-0 font-mono text-[10.5px] font-semibold" style="color: var(--text-primary)">
                              {{ formatPct(sessionContextPct(sess)) }}
                            </span>
                          </div>
                          <div class="mt-1 flex flex-wrap items-center justify-between gap-1 font-mono text-[10px]" style="color: var(--text-muted)">
                            <span>{{ isEn ? 'Total' : '总' }} {{ formatTokens(sess.totalTokens) }} · {{ isEn ? 'Cache' : '缓存' }} {{ formatPct(sessionCacheHitPct(sess)) }}</span>
                            <span>{{ formatTokens(sessionUsedTokens(sess)) }} / {{ formatTokens(inferModelContextWindow(sess.model)) }}</span>
                          </div>
                        </button>
                      </div>
                    </div>
                  </div>

                  <!-- ========== MAIN EXECUTION & CONVERSATION FEED ========== -->
                  <div
                    v-else
                    ref="scrollAreaRef"
                    class="cb-scroll flex-1 space-y-3 overflow-y-auto px-4 py-3.5"
                  >
                    <!-- Unconfigured Notice Banner -->
                    <div
                      v-if="!smartStore.isAiConfigured"
                      class="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs"
                    >
                      <div class="flex items-center gap-2 text-amber-600 dark:text-amber-300">
                        <AlertTriangle class="h-4 w-4 shrink-0" />
                        <span>
                          {{
                            isEn
                              ? 'Configure and enable an LLM API key in Settings first to chat.'
                              : '请先在设置中启用并配置大模型 API Key，即可开始对话。'
                          }}
                        </span>
                      </div>
                      <button
                        type="button"
                        class="cursor-pointer rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-90"
                        @click="goToAiSettings"
                      >
                        {{ isEn ? 'Open Settings' : '前往配置' }}
                      </button>
                    </div>

                    <!-- Signature Live Agent Execution Checklist (Video Style!) -->
                    <div
                      v-if="assistant.activeRun"
                      data-testid="ai-live-steps-panel"
                      class="space-y-0.5"
                    >
                      <div
                        v-if="!assistant.busy && assistant.messages.length > 0"
                        class="mb-1 flex items-center justify-between px-0.5"
                      >
                        <button
                          type="button"
                          class="inline-flex cursor-pointer items-center gap-1 text-[10.5px] font-medium transition-opacity hover:opacity-90"
                          :style="{ color: isDark ? 'rgba(255,255,255,0.45)' : 'rgba(15,23,42,0.50)' }"
                          @click="stepsCollapsed = !stepsCollapsed"
                        >
                          <ChevronDown class="h-3 w-3 transition-transform" :class="stepsCollapsed ? '-rotate-90' : ''" />
                          <span>
                            {{
                              stepsCollapsed
                                ? isEn
                                  ? `Show ${assistant.activeRun.steps.length} execution steps`
                                  : `展开 ${assistant.activeRun.steps.length} 个执行步骤`
                                : isEn
                                  ? 'Execution trace'
                                  : '本次执行轨迹'
                            }}
                          </span>
                        </button>
                      </div>

                      <div v-if="!stepsCollapsed" class="space-y-0.5">
                        <div
                          v-for="(step, idx) in assistant.activeRun.steps"
                          :key="step.id"
                          :data-testid="`ai-run-step-${step.id}`"
                          class="ai-step-row relative flex items-center justify-between gap-2.5 rounded-xl px-2 py-2 transition-all duration-300"
                          :class="{
                            'is-active': step.status === 'active',
                            'is-done': step.status === 'done',
                            'is-pending': step.status === 'pending',
                            'is-error': step.status === 'error'
                          }"
                          :style="{ animationDelay: `${idx * 55}ms` }"
                        >
                          <!-- Left Status Icon + Verb & Detail -->
                          <div class="flex min-w-0 flex-1 items-center gap-2.5">
                            <span class="flex h-4 w-4 shrink-0 items-center justify-center">
                              <Check
                                v-if="step.status === 'done'"
                                class="h-3.5 w-3.5"
                                :style="{ color: isDark ? 'rgba(255, 255, 255, 0.72)' : '#0f172a' }"
                              />
                              <span
                                v-else-if="step.status === 'active'"
                                class="ai-step-pulse-dot h-2 w-2 rounded-full"
                                :style="{ background: isDark ? '#ffffff' : 'var(--accent)' }"
                              />
                              <AlertTriangle
                                v-else-if="step.status === 'error'"
                                class="h-3.5 w-3.5 text-rose-500"
                              />
                              <span
                                v-else
                                class="h-1.5 w-1.5 rounded-full"
                                :style="{ background: isDark ? 'rgba(255, 255, 255, 0.22)' : 'rgba(15, 23, 42, 0.22)' }"
                              />
                            </span>

                            <div class="flex min-w-0 flex-1 items-baseline gap-1.5 truncate text-[12.5px]">
                              <span
                                class="shrink-0 font-medium"
                                :style="{
                                  color:
                                    step.status === 'pending'
                                      ? isDark
                                        ? 'rgba(255, 255, 255, 0.34)'
                                        : 'rgba(15, 23, 42, 0.38)'
                                      : isDark
                                        ? 'rgba(255, 255, 255, 0.92)'
                                        : '#0f172a'
                                }"
                              >
                                {{ isEn ? step.verbEn : step.verbZh }}
                              </span>
                              <span
                                class="truncate text-[12px]"
                                :style="{
                                  color:
                                    step.status === 'active'
                                      ? isDark
                                        ? 'rgba(255, 255, 255, 0.66)'
                                        : 'rgba(15, 23, 42, 0.68)'
                                      : isDark
                                        ? 'rgba(255, 255, 255, 0.38)'
                                        : 'rgba(15, 23, 42, 0.45)'
                                }"
                              >
                                {{ isEn ? step.detailEn : step.detailZh }}
                              </span>
                            </div>
                          </div>

                          <!-- Right Module Pill Badge + Tabular Duration -->
                          <div class="flex shrink-0 items-center gap-2.5">
                            <span
                              class="inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px] font-medium"
                              :style="{
                                background: isDark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(15, 23, 42, 0.045)',
                                borderColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.08)',
                                color:
                                  step.status === 'pending'
                                    ? isDark
                                      ? 'rgba(255, 255, 255, 0.32)'
                                      : 'rgba(15, 23, 42, 0.35)'
                                    : isDark
                                      ? 'rgba(255, 255, 255, 0.68)'
                                      : '#475569'
                              }"
                            >
                              <Wand2 v-if="step.id === 'route'" class="h-2.5 w-2.5" />
                              <Cpu v-else-if="step.id === 'think'" class="h-2.5 w-2.5" />
                              <MessageSquare v-else-if="step.id === 'stream'" class="h-2.5 w-2.5" />
                              <BookOpen v-else class="h-2.5 w-2.5" />
                              <span>{{ isEn ? step.badgeEn : step.badgeZh }}</span>
                            </span>

                            <span
                              class="w-9 text-right font-mono text-[11px] tabular-nums"
                              :style="{
                                color:
                                  step.status === 'active'
                                    ? isDark
                                      ? 'rgba(255, 255, 255, 0.72)'
                                      : '#0f172a'
                                    : isDark
                                      ? 'rgba(255, 255, 255, 0.36)'
                                      : 'rgba(15, 23, 42, 0.42)'
                              }"
                            >
                              {{ formatStepDuration(step) }}
                            </span>
                          </div>

                          <!-- Animated Shimmer Progress Line under Active Step (Exact Video Signature!) -->
                          <div v-if="step.status === 'active'" aria-hidden="true" class="ai-step-shimmer-track">
                            <div class="ai-step-shimmer-bar" />
                          </div>
                        </div>
                      </div>
                    </div>

                    <!-- Conversation Messages -->
                    <div
                      v-if="assistant.messages.length > 0"
                      class="space-y-3 border-t pt-3"
                      :style="{ borderColor: isDark ? 'rgba(255, 255, 255, 0.07)' : 'rgba(15, 23, 42, 0.07)' }"
                    >
                      <div
                        v-for="msg in assistant.messages"
                        :key="msg.id"
                        class="flex flex-col gap-1.5"
                        :class="msg.role === 'user' ? 'items-end' : 'items-start'"
                      >
                        <div
                          class="cb-selectable max-w-[92%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed"
                          :style="
                            msg.role === 'user'
                              ? {
                                  background: isDark ? 'rgba(255, 255, 255, 0.11)' : 'var(--accent)',
                                  color: isDark ? '#ffffff' : 'var(--accent-fg)',
                                  border: isDark ? '1px solid rgba(255, 255, 255, 0.14)' : 'none'
                                }
                              : {
                                  background: isDark ? 'rgba(255, 255, 255, 0.035)' : 'rgba(15, 23, 42, 0.03)',
                                  color: isDark ? 'rgba(248, 250, 252, 0.92)' : '#0f172a',
                                  border: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid rgba(15, 23, 42, 0.08)'
                                }
                          "
                        >
                          <details
                            v-if="msg.role === 'assistant' && msg.reasoning"
                            class="mb-2 rounded-xl border px-2.5 py-1.5 text-[11px]"
                            :style="{
                              borderColor: isDark ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.10)',
                              background: isDark ? 'rgba(0,0,0,0.25)' : 'rgba(255,255,255,0.7)',
                              color: 'var(--text-muted)'
                            }"
                          >
                            <summary class="cursor-pointer select-none font-medium">
                              {{ isEn ? 'Thinking process' : '查看思考过程' }}
                            </summary>
                            <div class="mt-1.5 whitespace-pre-wrap font-mono text-[11px] leading-relaxed">
                              {{ cleanReasoningText(msg.reasoning) }}
                            </div>
                          </details>

                          <!-- eslint-disable-next-line vue/no-v-html -->
                          <div
                            v-if="msg.role === 'assistant'"
                            data-testid="ai-msg-rendered"
                            class="ai-md-body break-words"
                            v-html="renderAiMarkdownToHtml(msg.content)"
                          />
                          <div v-else class="whitespace-pre-wrap break-words">{{ msg.content }}</div>

                          <!-- Add Formula Action Cards -->
                          <div v-if="msg.proposals && msg.proposals.length > 0" class="mt-3 space-y-2">
                            <div
                              v-for="prop in msg.proposals"
                              :key="prop.id"
                              data-testid="ai-formula-proposal-card"
                              class="rounded-xl border p-2.5 text-left"
                              :style="{
                                background: isDark ? 'rgba(0,0,0,0.28)' : 'rgba(255,255,255,0.85)',
                                borderColor: isDark ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.10)'
                              }"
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
                                  class="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-500"
                                >
                                  <CheckCircle2 class="h-3 w-3" />
                                  {{ isEn ? 'Added' : '已自动入库' }}
                                </span>
                                <span
                                  v-else-if="prop.status === 'duplicate'"
                                  class="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-amber-500"
                                >
                                  {{ isEn ? 'Already exists' : '库中已有' }}
                                </span>
                                <span
                                  v-else-if="prop.status === 'error'"
                                  class="rounded-full bg-rose-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-rose-500"
                                >
                                  {{ isEn ? 'Invalid' : '校验未通过' }}
                                </span>
                              </div>

                              <div
                                class="mt-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-[12px] font-semibold tracking-wide"
                                :style="{
                                  background: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.03)',
                                  borderColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)',
                                  color: 'var(--accent)'
                                }"
                              >
                                {{ prop.formattedFormula || prop.formula }}
                              </div>

                              <div
                                v-if="prop.remark || prop.statusMessage"
                                class="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]"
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

                          <!-- Delete Formula Action Cards -->
                          <div v-if="msg.deleteProposals && msg.deleteProposals.length > 0" class="mt-3 space-y-2">
                            <div
                              v-for="del in msg.deleteProposals"
                              :key="del.id"
                              data-testid="ai-delete-proposal-card"
                              class="rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5 text-left"
                            >
                              <div class="flex flex-wrap items-center justify-between gap-1.5">
                                <div class="flex flex-wrap items-center gap-1.5">
                                  <span class="rounded-md bg-rose-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-rose-500">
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
                                  class="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-500"
                                >
                                  <CheckCircle2 class="h-3 w-3" />
                                  {{ isEn ? 'Deleted' : '已自动删除' }}
                                </span>
                                <span
                                  v-else-if="del.status === 'not_found'"
                                  class="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-amber-500"
                                >
                                  {{ isEn ? 'Not found' : '未找到目标' }}
                                </span>
                                <span
                                  v-else-if="del.status === 'error'"
                                  class="rounded-full bg-rose-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-rose-500"
                                >
                                  {{ isEn ? 'Failed' : '删除失败' }}
                                </span>
                              </div>

                              <div
                                v-if="del.formula"
                                class="mt-1.5 rounded-lg border border-rose-500/20 px-2.5 py-1 font-mono text-[11.5px] line-through opacity-80"
                                style="color: var(--text-secondary)"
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

                          <!-- Rename Library Action Cards -->
                          <div v-if="msg.renameProposals && msg.renameProposals.length > 0" class="mt-3 space-y-2">
                            <div
                              v-for="ren in msg.renameProposals"
                              :key="ren.id"
                              data-testid="ai-rename-proposal-card"
                              class="rounded-xl border border-sky-500/30 bg-sky-500/10 p-2.5 text-left"
                            >
                              <div class="flex flex-wrap items-center justify-between gap-1.5">
                                <div class="flex flex-wrap items-center gap-1.5">
                                  <span class="rounded-md bg-sky-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-400">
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
                                  <ArrowRight class="h-3 w-3 shrink-0 text-sky-400" />
                                  <span class="text-xs font-bold" style="color: var(--text-primary)">
                                    {{ ren.newName }}
                                  </span>
                                </div>

                                <span
                                  v-if="ren.status === 'renamed'"
                                  class="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-500"
                                >
                                  <CheckCircle2 class="h-3 w-3" />
                                  {{ isEn ? 'Renamed' : '已自动重命名' }}
                                </span>
                                <span
                                  v-else-if="ren.status === 'not_found'"
                                  class="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-amber-500"
                                >
                                  {{ isEn ? 'Not found' : '未找到目标' }}
                                </span>
                                <span
                                  v-else-if="ren.status === 'error'"
                                  class="rounded-full bg-rose-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-rose-500"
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

                        <div
                          class="flex flex-wrap items-center gap-1.5 px-1 text-[10px]"
                          :style="{ color: isDark ? 'rgba(255,255,255,0.38)' : 'rgba(15,23,42,0.45)' }"
                        >
                          <span>{{ msg.createdAt }}</span>
                          <span v-if="msg.model" class="font-mono">· {{ msg.model }}</span>
                          <span v-if="msg.thinkingDepth" class="font-mono">· {{ depthLabel(msg.thinkingDepth) }}</span>
                          <span
                            v-if="msg.loadedSkills && msg.loadedSkills.length > 0"
                            data-testid="ai-loaded-skills-badge"
                            class="rounded-full px-1.5 py-0.2 font-medium text-teal-500"
                            style="background: rgba(20, 184, 166, 0.12)"
                          >
                            Skill: {{ msg.loadedSkills.map(skillLabel).join(' / ') }}
                          </span>
                          <span v-if="msg.latencyMs">· {{ (msg.latencyMs / 1000).toFixed(1) }}s</span>
                          <span v-if="msg.usage && msg.usage.promptTokens > 0" class="font-mono text-sky-400">
                            · {{ isEn ? 'Cache' : '缓存' }} {{ formatPct((msg.usage.cachedTokens / msg.usage.promptTokens) * 100) }}
                          </span>
                          <span v-if="msg.tokPerSec" class="font-mono">· {{ msg.tokPerSec }} tok/s</span>
                        </div>
                      </div>
                    </div>

                    <!-- Live Streaming Output Bubble -->
                    <div
                      v-if="assistant.busy && (assistant.streamingText || assistant.streamingReasoning)"
                      data-testid="ai-assistant-streaming-bubble"
                      class="rounded-2xl border px-3.5 py-2.5 text-[13px] leading-relaxed"
                      :style="{
                        background: isDark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(15, 23, 42, 0.03)',
                        borderColor: isDark ? 'rgba(255, 255, 255, 0.09)' : 'rgba(15, 23, 42, 0.09)',
                        color: isDark ? 'rgba(248, 250, 252, 0.92)' : '#0f172a'
                      }"
                    >
                      <div
                        v-if="assistant.streamingReasoning"
                        class="mb-2 max-h-24 overflow-y-auto rounded-xl border px-2.5 py-1.5 font-mono text-[11px]"
                        :style="{
                          borderColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)',
                          background: isDark ? 'rgba(0,0,0,0.28)' : 'rgba(255,255,255,0.75)',
                          color: 'var(--text-muted)'
                        }"
                      >
                        {{ cleanReasoningText(assistant.streamingReasoning) }}
                      </div>
                      <!-- eslint-disable-next-line vue/no-v-html -->
                      <div
                        v-if="assistant.streamingText"
                        class="ai-md-body break-words"
                        v-html="renderAiMarkdownToHtml(assistant.streamingText)"
                      />
                    </div>

                    <!-- Error Banner -->
                    <div
                      v-if="assistant.error"
                      data-testid="ai-assistant-error"
                      class="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-500"
                    >
                      {{ assistant.error }}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <!-- ==================== COMPOSER DOCK (ALWAYS ANCHORED AT BOTTOM) ==================== -->
            <div class="relative z-10 flex shrink-0 flex-col gap-2.5 px-4 pb-3.5 pt-3.5">
              <!-- Editorial Input Area with Crossfading Italic Placeholder -->
              <div class="relative min-h-[34px]">
                <Transition name="ai-ph-fade" mode="out-in">
                  <div
                    v-if="!draftInput"
                    :key="placeholderIdx"
                    aria-hidden="true"
                    class="ai-editorial-placeholder pointer-events-none absolute inset-x-0 top-0.5 truncate text-[16px] leading-snug"
                    :style="{ color: isDark ? 'rgba(255, 255, 255, 0.34)' : 'rgba(15, 23, 42, 0.36)' }"
                  >
                    {{ currentPlaceholder }}
                  </div>
                </Transition>

                <textarea
                  ref="textareaRef"
                  v-model="draftInput"
                  data-testid="ai-assistant-input"
                  rows="1"
                  :aria-label="currentPlaceholder"
                  class="cb-selectable relative z-10 block max-h-28 min-h-[32px] w-full resize-none bg-transparent text-[15.5px] leading-snug focus:outline-none"
                  :style="{ color: isDark ? 'rgba(255, 255, 255, 0.94)' : '#0f172a' }"
                  @focus="inputFocused = true"
                  @blur="inputFocused = false"
                  @keydown="handleTextareaKeydown"
                />
              </div>

              <!-- Bottom Action Controls Row (Video Pill Bar Layout) -->
              <div class="flex items-center justify-between gap-2">
                <!-- Left Pill Cluster -->
                <div class="flex min-w-0 flex-wrap items-center gap-1.5">
                  <!-- + New Conversation Button -->
                  <button
                    type="button"
                    data-testid="ai-assistant-new-session-btn"
                    :title="isEn ? 'New chat' : '新建对话'"
                    class="ai-dock-icon-btn flex h-7 w-7 cursor-pointer items-center justify-center rounded-full transition-colors"
                    :class="isDark ? 'is-dark' : 'is-light'"
                    @click="handleNewSession"
                  >
                    <Plus class="h-3.5 w-3.5" />
                  </button>

                  <!-- Model / Agent Pill (mirrors video's "Agent" pill) -->
                  <button
                    type="button"
                    data-testid="ai-assistant-model-switcher-btn"
                    class="ai-dock-pill inline-flex h-7 max-w-[175px] cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-medium transition-all"
                    :class="[isDark ? 'is-dark' : 'is-light', { 'is-selected': activeDrawer === 'model' }]"
                    @click="toggleDrawer('model')"
                  >
                    <Sparkles class="h-3 w-3 shrink-0" :style="{ color: isDark ? 'rgba(255,255,255,0.82)' : 'var(--accent)' }" />
                    <span class="truncate">{{ shortModelName }}</span>
                  </button>

                  <!-- Thinking Depth Pill (mirrors video's "Web" toggle pill) -->
                  <button
                    type="button"
                    data-testid="ai-assistant-depth-btn"
                    class="ai-dock-pill inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11.5px] font-medium transition-all"
                    :class="[isDark ? 'is-dark' : 'is-light', { 'is-selected': activeDrawer === 'depth' || assistant.effectiveThinkingDepth !== 'off' }]"
                    @click="toggleDrawer('depth')"
                  >
                    <Brain class="h-3 w-3 shrink-0" />
                    <span data-testid="ai-assistant-current-depth" class="font-mono text-[11px]">
                      {{ depthLabel(assistant.effectiveThinkingDepth) }}
                    </span>
                  </button>

                  <!-- History Pill -->
                  <button
                    type="button"
                    data-testid="ai-assistant-history-btn"
                    :title="isEn ? 'Chat history' : '历史对话记录'"
                    class="ai-dock-pill inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2 text-[11px] font-medium transition-all"
                    :class="[isDark ? 'is-dark' : 'is-light', { 'is-selected': activeDrawer === 'history' }]"
                    @click="toggleDrawer('history')"
                  >
                    <History class="h-3 w-3 shrink-0" />
                    <span v-if="assistant.sessions.length > 0" class="font-mono text-[10.5px] tabular-nums">
                      {{ assistant.sessions.length }}
                    </span>
                  </button>

                  <!-- Cache / 512k Pill -->
                  <button
                    type="button"
                    data-testid="ai-assistant-cache-btn"
                    :title="isEn ? '512k Context & cache telemetry' : '512k 上下文与缓存记录'"
                    class="ai-dock-pill inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2 text-[11px] font-medium transition-all"
                    :class="[isDark ? 'is-dark' : 'is-light', { 'is-selected': activeDrawer === 'cache' }]"
                    @click="toggleDrawer('cache')"
                  >
                    <Database class="h-3 w-3 shrink-0" />
                    <span class="hidden font-mono text-[10.5px] tabular-nums sm:inline">
                      {{ telemetry.turnCount > 0 ? formatPct(telemetry.lastCacheHitRate) : '512k' }}
                    </span>
                  </button>
                </div>

                <!-- Right Controls: Compact Idle Close + Signature Circular Send / Stop Button -->
                <div class="flex shrink-0 items-center gap-1.5">
                  <button
                    v-if="!hasExpandedTray"
                    type="button"
                    data-testid="ai-assistant-close-btn"
                    :aria-label="isEn ? 'Close' : '关闭'"
                    class="ai-dock-icon-btn flex h-7 w-7 cursor-pointer items-center justify-center rounded-full transition-colors"
                    :class="isDark ? 'is-dark' : 'is-light'"
                    @click="assistant.closeModal()"
                  >
                    <X class="h-3.5 w-3.5" />
                  </button>

                  <button
                    v-if="assistant.busy"
                    type="button"
                    data-testid="ai-assistant-stop-btn"
                    :title="isEn ? 'Stop' : '停止生成'"
                    class="ai-circle-submit is-stop flex h-8 w-8 cursor-pointer items-center justify-center rounded-full transition-all active:scale-90"
                    :class="isDark ? 'is-dark' : 'is-light'"
                    @click="assistant.cancelActiveRequest()"
                  >
                    <Square class="h-3 w-3 fill-current" />
                  </button>
                  <button
                    v-else
                    type="button"
                    data-testid="ai-assistant-send-btn"
                    :disabled="!draftInput.trim()"
                    :title="isEn ? 'Send' : '发送'"
                    class="ai-circle-submit flex h-8 w-8 cursor-pointer items-center justify-center rounded-full transition-all active:scale-90 disabled:cursor-default"
                    :class="[
                      isDark ? 'is-dark' : 'is-light',
                      draftInput.trim() ? 'is-ready' : 'is-empty'
                    ]"
                    @click="handleSend"
                  >
                    <ArrowUp class="h-4 w-4 stroke-[2.2]" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          <!-- ==================== FLOATING SUGGESTION PILLS BELOW CAPSULE ==================== -->
          <Transition name="ai-pills-fade">
            <div
              v-if="showSuggestionPills"
              class="mt-3.5 flex shrink-0 flex-wrap items-center justify-center gap-2 px-2"
            >
              <button
                v-for="(item, idx) in starterPrompts"
                :key="idx"
                type="button"
                class="ai-suggestion-pill cursor-pointer rounded-full px-3.5 py-1.5 text-[12px] font-medium transition-all active:scale-95"
                :class="isDark ? 'is-dark' : 'is-light'"
                @click="handleStarterClick(isEn ? item.en : item.zh)"
              >
                {{ isEn ? item.shortEn : item.shortZh }}
              </button>
            </div>
          </Transition>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
/* Backdrop & Atmospheric Depth */
.ai-spotlight-backdrop.is-dark {
  background: radial-gradient(circle at 50% 44%, rgba(28, 33, 48, 0.72) 0%, rgba(8, 10, 15, 0.88) 72%);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
}

.ai-spotlight-backdrop.is-light {
  background: radial-gradient(circle at 50% 44%, rgba(255, 255, 255, 0.78) 0%, rgba(226, 232, 240, 0.82) 72%);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
}

/* Modal Enter / Leave Fluid Scale + Fade */
.ai-spotlight-modal-enter-active {
  transition: opacity 0.28s cubic-bezier(0.22, 1, 0.36, 1);
}
.ai-spotlight-modal-leave-active {
  transition: opacity 0.2s cubic-bezier(0.4, 0, 1, 1);
}
.ai-spotlight-modal-enter-from,
.ai-spotlight-modal-leave-to {
  opacity: 0;
}
.ai-spotlight-modal-enter-active .ai-command-capsule {
  transition: transform 0.34s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.28s ease;
}
.ai-spotlight-modal-leave-active .ai-command-capsule {
  transition: transform 0.2s cubic-bezier(0.4, 0, 1, 1), opacity 0.18s ease;
}
.ai-spotlight-modal-enter-from .ai-command-capsule,
.ai-spotlight-modal-leave-to .ai-command-capsule {
  transform: translateY(14px) scale(0.965);
  opacity: 0;
}

/* Celestial Top Aurora Spotlight Halo (replicates video's glowing top bloom) */
.ai-aurora-halo {
  position: absolute;
  top: -54px;
  left: 50%;
  width: 78%;
  height: 112px;
  transform: translateX(-50%) scale(0.92);
  border-radius: 9999px;
  filter: blur(34px);
  opacity: 0.42;
  transition:
    opacity 0.65s cubic-bezier(0.22, 1, 0.36, 1),
    transform 0.65s cubic-bezier(0.22, 1, 0.36, 1),
    width 0.65s cubic-bezier(0.22, 1, 0.36, 1);
  background: radial-gradient(
    ellipse at 50% 82%,
    rgba(255, 255, 255, 0.85) 0%,
    rgba(203, 213, 225, 0.42) 38%,
    rgba(148, 163, 184, 0.12) 66%,
    transparent 100%
  );
}

.is-light .ai-aurora-halo {
  background: radial-gradient(
    ellipse at 50% 82%,
    color-mix(in srgb, var(--accent) 42%, #ffffff) 0%,
    rgba(148, 163, 184, 0.24) 48%,
    transparent 100%
  );
  opacity: 0.46;
}

.ai-aurora-halo.is-engaged {
  opacity: 0.78;
  width: 88%;
  transform: translateX(-50%) scale(1.04);
}

.ai-aurora-halo.is-busy {
  opacity: 0.88;
  width: 92%;
  animation: ai-halo-breathe 2.6s ease-in-out infinite;
}

@keyframes ai-halo-breathe {
  0%, 100% {
    opacity: 0.72;
    transform: translateX(-50%) scale(1);
  }
  50% {
    opacity: 0.96;
    transform: translateX(-50%) scale(1.08);
  }
}

/* Micro Starlight Dust */
.ai-star-speck {
  position: absolute;
  border-radius: 9999px;
  background: rgba(255, 255, 255, 0.9);
  box-shadow: 0 0 6px rgba(255, 255, 255, 0.55);
  animation: ai-star-twinkle 4.8s ease-in-out infinite;
}

.is-light .ai-star-speck {
  background: color-mix(in srgb, var(--accent) 55%, #64748b);
  box-shadow: 0 0 5px color-mix(in srgb, var(--accent) 35%, transparent);
}

@keyframes ai-star-twinkle {
  0%, 100% {
    transform: translateY(0px) scale(0.85);
    opacity: 0.22;
  }
  50% {
    transform: translateY(-4px) scale(1.15);
    opacity: 0.68;
  }
}

/* Floating Command Capsule Shell */
.ai-command-capsule {
  border-radius: 24px;
  transition:
    box-shadow 0.45s cubic-bezier(0.22, 1, 0.36, 1),
    border-color 0.35s ease;
}

.ai-command-capsule.is-dark {
  background: linear-gradient(180deg, rgba(28, 30, 38, 0.92) 0%, rgba(18, 20, 26, 0.96) 100%);
  border: 1px solid rgba(255, 255, 255, 0.13);
  box-shadow:
    0 24px 64px -16px rgba(0, 0, 0, 0.78),
    0 0 0 1px rgba(255, 255, 255, 0.04),
    inset 0 1px 0 rgba(255, 255, 255, 0.18);
}

.ai-command-capsule.is-dark.is-engaged {
  border-color: rgba(255, 255, 255, 0.24);
  box-shadow:
    0 28px 72px -14px rgba(0, 0, 0, 0.84),
    0 0 42px -10px rgba(255, 255, 255, 0.14),
    inset 0 1px 0 rgba(255, 255, 255, 0.28);
}

.ai-command-capsule.is-light {
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.94) 0%, rgba(247, 249, 253, 0.97) 100%);
  border: 1px solid rgba(15, 23, 42, 0.11);
  box-shadow:
    0 24px 60px -18px rgba(15, 23, 42, 0.22),
    0 4px 16px -4px rgba(15, 23, 42, 0.08),
    inset 0 1px 0 rgba(255, 255, 255, 0.95);
}

.ai-command-capsule.is-light.is-engaged {
  border-color: color-mix(in srgb, var(--accent) 45%, rgba(15, 23, 42, 0.14));
  box-shadow:
    0 28px 66px -16px rgba(15, 23, 42, 0.25),
    0 0 36px -12px color-mix(in srgb, var(--accent) 28%, transparent),
    inset 0 1px 0 rgba(255, 255, 255, 1);
}

/* Specular Luminous Top Edge Streak */
.ai-capsule-top-rim {
  position: absolute;
  top: 0;
  left: 16%;
  right: 16%;
  height: 1px;
  z-index: 20;
  background: linear-gradient(90deg, transparent 0%, rgba(255, 255, 255, 0.65) 50%, transparent 100%);
  opacity: 0.72;
}

.is-light .ai-capsule-top-rim {
  background: linear-gradient(90deg, transparent 0%, color-mix(in srgb, var(--accent) 55%, #ffffff) 50%, transparent 100%);
  opacity: 0.8;
}

/* Smooth Upward Expansion Grid Animation */
.ai-tray-grid {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition:
    grid-template-rows 0.42s cubic-bezier(0.22, 1, 0.36, 1),
    opacity 0.28s ease;
}

.ai-tray-grid.is-open {
  grid-template-rows: minmax(0, 1fr);
  opacity: 1;
}

/* Editorial Serif/Italic Accent for Placeholder & Task Header */
.ai-editorial-placeholder {
  font-family: Georgia, 'Songti SC', 'Noto Serif SC', serif;
  font-style: italic;
  letter-spacing: 0.01em;
}

.ai-editorial-title {
  font-family: Georgia, 'Songti SC', 'Noto Serif SC', serif;
  font-style: italic;
}

.ai-ph-fade-enter-active,
.ai-ph-fade-leave-active {
  transition: opacity 0.3s ease, transform 0.3s ease;
}
.ai-ph-fade-enter-from {
  opacity: 0;
  transform: translateY(3px);
}
.ai-ph-fade-leave-to {
  opacity: 0;
  transform: translateY(-3px);
}

/* Live Agent Step Row + Active Luminous Shimmer Underline */
.ai-step-row {
  animation: ai-step-reveal 0.32s cubic-bezier(0.22, 1, 0.36, 1) both;
}

@keyframes ai-step-reveal {
  from {
    opacity: 0;
    transform: translateY(5px);
    filter: blur(2px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
    filter: blur(0);
  }
}

.ai-step-pulse-dot {
  box-shadow: 0 0 10px currentColor;
  animation: ai-dot-pulse 1.3s ease-in-out infinite;
}

@keyframes ai-dot-pulse {
  0%, 100% {
    transform: scale(0.85);
    opacity: 0.55;
  }
  50% {
    transform: scale(1.2);
    opacity: 1;
  }
}

.ai-step-shimmer-track {
  position: absolute;
  left: 8px;
  right: 8px;
  bottom: 0;
  height: 1.5px;
  overflow: hidden;
  border-radius: 9999px;
  background: rgba(255, 255, 255, 0.08);
}

.is-light .ai-step-shimmer-track {
  background: rgba(15, 23, 42, 0.08);
}

.ai-step-shimmer-bar {
  position: absolute;
  inset-block: 0;
  width: 46%;
  border-radius: 9999px;
  background: linear-gradient(
    90deg,
    transparent 0%,
    rgba(255, 255, 255, 0.85) 55%,
    transparent 100%
  );
  animation: ai-shimmer-sweep 1.45s cubic-bezier(0.4, 0, 0.2, 1) infinite;
}

.is-light .ai-step-shimmer-bar {
  background: linear-gradient(
    90deg,
    transparent 0%,
    var(--accent) 55%,
    transparent 100%
  );
}

@keyframes ai-shimmer-sweep {
  0% {
    transform: translateX(-110%);
  }
  100% {
    transform: translateX(260%);
  }
}

/* Bottom Dock Pills & Buttons */
.ai-dock-icon-btn.is-dark {
  color: rgba(255, 255, 255, 0.52);
  background: transparent;
}
.ai-dock-icon-btn.is-dark:hover {
  color: rgba(255, 255, 255, 0.9);
  background: rgba(255, 255, 255, 0.08);
}
.ai-dock-icon-btn.is-light {
  color: rgba(15, 23, 42, 0.52);
  background: transparent;
}
.ai-dock-icon-btn.is-light:hover {
  color: #0f172a;
  background: rgba(15, 23, 42, 0.06);
}

.ai-dock-pill.is-dark {
  color: rgba(255, 255, 255, 0.66);
  background: rgba(255, 255, 255, 0.045);
  border-color: rgba(255, 255, 255, 0.09);
}
.ai-dock-pill.is-dark:hover {
  color: rgba(255, 255, 255, 0.92);
  background: rgba(255, 255, 255, 0.09);
  border-color: rgba(255, 255, 255, 0.16);
}
.ai-dock-pill.is-dark.is-selected {
  color: #ffffff;
  background: rgba(255, 255, 255, 0.12);
  border-color: rgba(255, 255, 255, 0.24);
}

.ai-dock-pill.is-light {
  color: #475569;
  background: rgba(15, 23, 42, 0.04);
  border-color: rgba(15, 23, 42, 0.09);
}
.ai-dock-pill.is-light:hover {
  color: #0f172a;
  background: rgba(15, 23, 42, 0.07);
}
.ai-dock-pill.is-light.is-selected {
  color: var(--accent);
  background: var(--accent-soft);
  border-color: color-mix(in srgb, var(--accent) 40%, transparent);
}

/* Signature Circular Submit / Stop Button */
.ai-circle-submit.is-dark.is-empty {
  background: rgba(255, 255, 255, 0.09);
  color: rgba(255, 255, 255, 0.34);
}
.ai-circle-submit.is-dark.is-ready,
.ai-circle-submit.is-dark.is-stop {
  background: #ffffff;
  color: #0d0f14;
  box-shadow: 0 0 18px rgba(255, 255, 255, 0.36);
}
.ai-circle-submit.is-dark.is-ready:hover,
.ai-circle-submit.is-dark.is-stop:hover {
  transform: scale(1.05);
}

.ai-circle-submit.is-light.is-empty {
  background: rgba(15, 23, 42, 0.08);
  color: rgba(15, 23, 42, 0.32);
}
.ai-circle-submit.is-light.is-ready,
.ai-circle-submit.is-light.is-stop {
  background: #0f172a;
  color: #ffffff;
  box-shadow: 0 6px 16px rgba(15, 23, 42, 0.25);
}

/* Floating Suggestion Pills Below Capsule */
.ai-suggestion-pill.is-dark {
  color: rgba(255, 255, 255, 0.44);
  background: rgba(255, 255, 255, 0.035);
  border: 1px solid rgba(255, 255, 255, 0.07);
}
.ai-suggestion-pill.is-dark:hover {
  color: rgba(255, 255, 255, 0.9);
  background: rgba(255, 255, 255, 0.09);
  border-color: rgba(255, 255, 255, 0.16);
}
.ai-suggestion-pill.is-light {
  color: rgba(15, 23, 42, 0.56);
  background: rgba(255, 255, 255, 0.65);
  border: 1px solid rgba(15, 23, 42, 0.09);
}
.ai-suggestion-pill.is-light:hover {
  color: #0f172a;
  background: rgba(255, 255, 255, 0.92);
  border-color: rgba(15, 23, 42, 0.18);
}

.ai-pills-fade-enter-active,
.ai-pills-fade-leave-active {
  transition: opacity 0.26s ease, transform 0.26s cubic-bezier(0.22, 1, 0.36, 1);
}
.ai-pills-fade-enter-from,
.ai-pills-fade-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}

/* Clean Formatted AI Markdown Output (Zero raw * / ** / ### noise) */
.ai-md-body :deep(.ai-md-p) {
  margin: 0;
  line-height: 1.62;
}
.ai-md-body :deep(.ai-md-p + .ai-md-p),
.ai-md-body :deep(.ai-md-p + .ai-md-ul),
.ai-md-body :deep(.ai-md-p + .ai-md-ol),
.ai-md-body :deep(.ai-md-ul + .ai-md-p),
.ai-md-body :deep(.ai-md-ol + .ai-md-p),
.ai-md-body :deep(.ai-md-heading + .ai-md-p),
.ai-md-body :deep(.ai-md-heading + .ai-md-ul),
.ai-md-body :deep(.ai-md-heading + .ai-md-ol) {
  margin-top: 0.45rem;
}
.ai-md-body :deep(.ai-md-heading) {
  margin-top: 0.55rem;
  font-size: 13.5px;
  font-weight: 700;
  letter-spacing: -0.01em;
}
.ai-md-body :deep(.ai-md-heading:first-child) {
  margin-top: 0;
}
.ai-md-body :deep(.ai-md-strong) {
  font-weight: 700;
}
.ai-md-body :deep(.ai-md-ul),
.ai-md-body :deep(.ai-md-ol) {
  margin: 0.25rem 0 0;
  padding-left: 1.1rem;
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
}
.ai-md-body :deep(.ai-md-ul) {
  list-style: disc;
}
.ai-md-body :deep(.ai-md-ol) {
  list-style: decimal;
}
.ai-md-body :deep(.ai-md-ul li),
.ai-md-body :deep(.ai-md-ol li) {
  line-height: 1.58;
}
.ai-md-body :deep(.ai-md-code) {
  display: inline-block;
  padding: 0.05rem 0.35rem;
  border-radius: 6px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11.5px;
  background: rgba(148, 163, 184, 0.16);
}
.ai-md-body :deep(.ai-md-pre) {
  margin: 0.45rem 0;
  padding: 0.6rem 0.75rem;
  border-radius: 10px;
  overflow-x: auto;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11.5px;
  line-height: 1.5;
  background: rgba(0, 0, 0, 0.26);
  border: 1px solid rgba(148, 163, 184, 0.18);
}
.ai-md-body :deep(.ai-md-quote) {
  margin: 0.35rem 0;
  padding-left: 0.65rem;
  border-left: 2px solid var(--accent);
  opacity: 0.85;
}
.ai-md-body :deep(.ai-md-hr) {
  margin: 0.5rem 0;
  border: 0;
  border-top: 1px solid rgba(148, 163, 184, 0.2);
}
</style>
