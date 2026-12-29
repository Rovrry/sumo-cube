<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Mic,
  MicOff,
  Plus,
  Send,
  Settings2,
  Sparkles,
  Square,
  Trash2,
  X
} from 'lucide-vue-next'
import ModalWaterGlass from '@/components/common/ModalWaterGlass.vue'
import type { AiFormulaProposal } from '@/core/aiFormulaAssistant'
import { useI18n } from '@/i18n'
import { useAiAssistantStore } from '@/stores/aiAssistantStore'
import { useCubeModeStore } from '@/stores/cubeModeStore'
import { useLibraryStore } from '@/stores/libraryStore'
import { useSettingStore } from '@/stores/settingStore'
import { useSmartCubeStore } from '@/stores/smartCubeStore'
import { useUiStore } from '@/stores/uiStore'
import { modalMorphHooks } from '@/utils/modalMorph'

const router = useRouter()
const { isEn } = useI18n()
const assistant = useAiAssistantStore()
const smartStore = useSmartCubeStore()
const library = useLibraryStore()
const modeStore = useCubeModeStore()
const settings = useSettingStore()
const ui = useUiStore()

const draftInput = ref('')
const lastInputWasVoice = ref(false)
const scrollAreaRef = ref<HTMLDivElement | null>(null)
const inputTextareaRef = ref<HTMLTextAreaElement | null>(null)
const waterGlassRef = ref<InstanceType<typeof ModalWaterGlass> | null>(null)

// Inline Voice STT Setup form state
const sttFormMode = ref<'auto' | 'custom'>(assistant.sttConfig.mode)
const sttFormBaseUrl = ref(assistant.sttConfig.baseUrl)
const sttFormModel = ref(assistant.sttConfig.model)
const sttFormApiKey = ref('')

function syncSttFormFromStore() {
  sttFormMode.value = assistant.sttConfig.mode
  sttFormBaseUrl.value = assistant.sttConfig.baseUrl
  sttFormModel.value = assistant.sttConfig.model
  sttFormApiKey.value = ''
}

function applySttPreset(preset: 'auto' | 'siliconflow' | 'groq') {
  if (preset === 'auto') {
    sttFormMode.value = 'auto'
    return
  }
  sttFormMode.value = 'custom'
  if (preset === 'siliconflow') {
    sttFormBaseUrl.value = 'https://api.siliconflow.cn/v1'
    sttFormModel.value = 'FunAudioLLM/SenseVoiceSmall'
  } else if (preset === 'groq') {
    sttFormBaseUrl.value = 'https://api.groq.com/openai/v1'
    sttFormModel.value = 'whisper-large-v3-turbo'
  }
}

async function handleSaveSttConfig() {
  await assistant.updateSttConfig({
    mode: sttFormMode.value,
    baseUrl: sttFormBaseUrl.value,
    model: sttFormModel.value,
    apiKey: sttFormApiKey.value.trim() || undefined
  })
  sttFormApiKey.value = ''
  assistant.showSttSetup = false
  ui.notify(
    isEn.value ? 'Voice STT settings saved — tap Mic to record!' : '语音转文字配置已保存，点击麦克风即可应用内录音识别',
    'success',
    2400
  )
}

function focusKeyboardForImeVoice() {
  assistant.showSttSetup = false
  void nextTick(() => {
    inputTextareaRef.value?.focus()
  })
}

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
    zh: '帮我添加一条 4×4 翻单棱特殊情况公式',
    en: 'Add a 4x4 OLL parity algorithm to my library'
  },
  {
    zh: '推荐并添加两条 2×2 Ortega 面先法核心公式',
    en: 'Recommend and add 2 core 2x2 Ortega formulas'
  }
]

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
      void assistant.refreshSttConfig().then(() => syncSttFormFromStore())
    } else if (assistant.voiceMode !== 'idle') {
      void assistant.cancelVoice()
    }
  }
)

watch(
  () => assistant.showSttSetup,
  (open) => {
    if (open) syncSttFormFromStore()
  }
)

onMounted(() => {
  if (assistant.modalOpen && !smartStore.aiConfigLoaded) {
    void smartStore.loadAiConfig()
  }
})

async function handleSend() {
  const text = draftInput.value.trim()
  if (!text || assistant.busy) return
  const source: 'text' | 'voice' = lastInputWasVoice.value ? 'voice' : 'text'
  draftInput.value = ''
  lastInputWasVoice.value = false
  const reply = await assistant.sendMessage(text, source)
  if (reply?.proposals?.length) {
    const addedCount = reply.proposals.filter((p) => p.status === 'added').length
    if (addedCount > 0) {
      ui.notify(
        isEn.value
          ? `AI Assistant added ${addedCount} formula(s) to your library`
          : `AI 助手已自动将 ${addedCount} 条公式加入公式库`,
        'success',
        2600
      )
    }
  }
}

function handleStarterClick(promptText: string) {
  draftInput.value = promptText
  lastInputWasVoice.value = false
  void handleSend()
}

async function handleVoiceClick() {
  if (assistant.busy || assistant.voiceMode === 'transcribing') return
  const transcript = await assistant.captureVoiceInput()
  if (transcript) {
    draftInput.value = draftInput.value.trim() ? `${draftInput.value.trim()} ${transcript}` : transcript
    lastInputWasVoice.value = true
    ui.notify(isEn.value ? 'Voice recognized — tap Send or edit text' : '语音识别完成，可直接发送或微调', 'info', 2000)
    return
  }
  // If ROM had no system speech service & only text-only gateway, focus input so keyboard voice button is 1 tap away!
  if (assistant.voiceHint && assistant.voiceMode === 'idle') {
    void nextTick(() => {
      inputTextareaRef.value?.focus()
    })
  }
}

async function handleFinishVoiceRecording() {
  const transcript = await assistant.finishVoiceRecording()
  if (transcript) {
    draftInput.value = draftInput.value.trim() ? `${draftInput.value.trim()} ${transcript}` : transcript
    lastInputWasVoice.value = true
    ui.notify(isEn.value ? 'Voice transcribed!' : '语音转文字完成，可直接发送', 'success', 2000)
  }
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
          class="cb-glass-modal relative flex h-[86dvh] max-h-[760px] w-full max-w-2xl flex-col overflow-hidden rounded-[24px] border shadow-2xl"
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
            class="relative z-10 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-4 py-3.5"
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
                <div class="flex items-center gap-2">
                  <h2 class="truncate text-sm font-bold" style="color: var(--text-primary)">
                    {{ isEn ? 'SuMo AI Assistant' : '素魔 AI 对话助手' }}
                  </h2>
                  <span
                    v-if="smartStore.isAiConfigured"
                    class="hidden max-w-[160px] truncate rounded-full border px-2 py-0.5 font-mono text-[10px] sm:inline-block"
                    style="border-color: var(--border-subtle); background: var(--bg-surface-muted); color: var(--text-secondary)"
                  >
                    {{ smartStore.aiConfig.model }}
                  </span>
                </div>
                <p class="truncate text-[11px]" style="color: var(--text-muted)">
                  {{
                    isEn
                      ? 'Text & voice chat · AI can autonomously create & save formulas'
                      : '支持文字 / 语音对话 · AI 可按需自由添加公式到公式库'
                  }}
                </p>
              </div>
            </div>

            <div class="flex shrink-0 items-center gap-1.5">
              <!-- Auto-add Formulas Toggle -->
              <button
                type="button"
                data-testid="ai-assistant-autoadd-toggle"
                class="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium transition-colors"
                :style="
                  assistant.autoAddFormulas
                    ? {
                        borderColor: 'var(--accent)',
                        background: 'var(--accent-soft)',
                        color: 'var(--accent)'
                      }
                    : {
                        borderColor: 'var(--border-subtle)',
                        background: 'var(--bg-surface-muted)',
                        color: 'var(--text-muted)'
                      }
                "
                @click="assistant.setAutoAddFormulas(!assistant.autoAddFormulas)"
              >
                <Plus class="h-3 w-3" />
                <span>{{ isEn ? (assistant.autoAddFormulas ? 'Auto-Add: ON' : 'Auto-Add: OFF') : assistant.autoAddFormulas ? '自由加公式：开' : '自由加公式：关' }}</span>
              </button>

              <button
                type="button"
                data-testid="ai-assistant-stt-toggle"
                :title="isEn ? 'Voice STT Engine Settings' : '语音识别引擎设置'"
                class="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border transition-colors hover:bg-black/5 dark:hover:bg-white/10"
                :style="
                  assistant.showSttSetup
                    ? { borderColor: 'var(--accent)', background: 'var(--accent-soft)', color: 'var(--accent)' }
                    : { borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }
                "
                @click="assistant.showSttSetup = !assistant.showSttSetup"
              >
                <Mic class="h-3.5 w-3.5" />
              </button>

              <button
                v-if="assistant.hasHistory"
                type="button"
                data-testid="ai-assistant-clear-btn"
                :title="isEn ? 'Clear chat' : '清空对话'"
                class="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border transition-colors hover:bg-black/5 dark:hover:bg-white/10"
                style="border-color: var(--border-subtle); color: var(--text-muted)"
                @click="assistant.clearHistory()"
              >
                <Trash2 class="h-3.5 w-3.5" />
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

          <!-- API Unconfigured Warning Bar -->
          <div
            v-if="!smartStore.isAiConfigured"
            class="relative z-10 mx-4 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/12 px-3 py-2 text-[11.5px] text-amber-800 dark:text-amber-200"
          >
            <div class="flex items-center gap-2 min-w-0">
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
            <div v-if="!assistant.hasHistory && !assistant.busy" class="flex flex-col items-center justify-center py-6 text-center">
              <div
                class="flex h-12 w-12 items-center justify-center rounded-2xl"
                style="background: var(--accent-soft); color: var(--accent)"
              >
                <Sparkles class="h-6 w-6" />
              </div>
              <h3 class="mt-3 text-sm font-bold" style="color: var(--text-primary)">
                {{ isEn ? 'Ask anything about cubing or add new formulas' : '随时提问手法技巧，或让我帮你自由添加新公式' }}
              </h3>
              <p class="mt-1 max-w-md text-xs leading-relaxed" style="color: var(--text-muted)">
                {{
                  isEn
                    ? 'Type or tap the mic button to speak. When you ask for new algorithms (2x2 / 3x3 / 4x4, OLL, PLL, patterns, parity), I validate the notation and save them directly to your library.'
                    : '支持打字或点击左下角麦克风语音输入。当你需要补充 2×2 / 3×3 / 4×4 公式、替代手法或花式图案时，我会自动校验符号规范并直接写入公式库。'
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
                <!-- Optional Collapsible Reasoning Block -->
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

                <!-- Structured AI Formula Cards -->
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
              </div>

              <div class="flex items-center gap-1.5 px-1 text-[10px]" style="color: var(--text-muted)">
                <Mic v-if="msg.inputSource === 'voice'" class="h-2.5 w-2.5" />
                <span>{{ msg.createdAt }}</span>
                <span v-if="msg.latencyMs">· {{ (msg.latencyMs / 1000).toFixed(1) }}s</span>
              </div>
            </div>

            <!-- Live Streaming Bubble (Works on BOTH Linux Desktop & Android Native SSE!) -->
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
                  <span>{{ isEn ? 'AI is thinking...' : 'AI 正在思考并生成回复...' }}</span>
                </div>
              </div>
            </div>

            <!-- Error Banner -->
            <div
              v-if="assistant.error || assistant.voiceError"
              data-testid="ai-assistant-error"
              class="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-400"
            >
              {{ assistant.error || assistant.voiceError }}
            </div>

            <!-- Friendly Voice Hint Banner (Domestic ROM without Google Voice) -->
            <div
              v-if="assistant.voiceHint"
              data-testid="ai-assistant-voice-hint"
              class="rounded-xl border border-sky-500/35 bg-sky-500/10 px-3 py-2 text-[11.5px] leading-relaxed text-sky-700 dark:text-sky-300"
            >
              <div>{{ assistant.voiceHint }}</div>
              <button
                type="button"
                class="mt-1.5 inline-flex cursor-pointer items-center gap-1 rounded-lg bg-sky-500/20 px-2.5 py-1 text-[11px] font-semibold hover:bg-sky-500/30"
                @click="focusKeyboardForImeVoice"
              >
                {{ isEn ? 'Use Phone Keyboard Voice Key' : '直接唤起手机输入法语音键' }}
              </button>
            </div>

            <!-- Inline Voice STT Engine Config Card (For ROMs without System Speech Recognition) -->
            <div
              v-if="assistant.showSttSetup"
              data-testid="ai-assistant-stt-panel"
              class="space-y-2.5 rounded-2xl border p-3.5 text-xs"
              style="background: var(--bg-surface); border-color: var(--border-subtle)"
            >
              <div class="flex items-center justify-between gap-2">
                <div class="flex items-center gap-1.5 font-semibold" style="color: var(--text-primary)">
                  <Mic class="h-3.5 w-3.5" style="color: var(--accent)" />
                  <span>{{ isEn ? 'In-App Voice STT Engine (No Google Voice Required)' : '应用内语音转文字引擎（免系统语音服务）' }}</span>
                </div>
                <button
                  type="button"
                  class="cursor-pointer text-[11px] hover:underline"
                  style="color: var(--text-muted)"
                  @click="assistant.showSttSetup = false"
                >
                  {{ isEn ? 'Close' : '收起' }}
                </button>
              </div>

              <div class="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  class="cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors"
                  :style="
                    sttFormMode === 'custom' && sttFormBaseUrl.includes('siliconflow')
                      ? { borderColor: 'var(--accent)', background: 'var(--accent-soft)', color: 'var(--accent)' }
                      : { borderColor: 'var(--border-subtle)', background: 'var(--bg-canvas)', color: 'var(--text-secondary)' }
                  "
                  @click="applySttPreset('siliconflow')"
                >
                  {{ isEn ? 'SiliconFlow SenseVoice (Free)' : '硅基流动 SenseVoice（免费）' }}
                </button>
                <button
                  type="button"
                  class="cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors"
                  :style="
                    sttFormMode === 'custom' && sttFormBaseUrl.includes('groq')
                      ? { borderColor: 'var(--accent)', background: 'var(--accent-soft)', color: 'var(--accent)' }
                      : { borderColor: 'var(--border-subtle)', background: 'var(--bg-canvas)', color: 'var(--text-secondary)' }
                  "
                  @click="applySttPreset('groq')"
                >
                  Groq Whisper
                </button>
                <button
                  type="button"
                  class="cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors"
                  :style="
                    sttFormMode === 'auto'
                      ? { borderColor: 'var(--accent)', background: 'var(--accent-soft)', color: 'var(--accent)' }
                      : { borderColor: 'var(--border-subtle)', background: 'var(--bg-canvas)', color: 'var(--text-secondary)' }
                  "
                  @click="applySttPreset('auto')"
                >
                  {{ isEn ? 'Auto (Active Gateway)' : '自动复用当前网关' }}
                </button>
              </div>

              <div v-if="sttFormMode === 'custom'" class="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  v-model="sttFormBaseUrl"
                  type="text"
                  placeholder="Base URL (如 https://api.siliconflow.cn/v1)"
                  class="cb-selectable h-8 rounded-lg border px-2.5 font-mono text-[11.5px] focus:border-[var(--accent)] focus:outline-none"
                  style="background: var(--bg-canvas); border-color: var(--border-subtle); color: var(--text-primary)"
                />
                <input
                  v-model="sttFormModel"
                  type="text"
                  placeholder="STT Model (如 FunAudioLLM/SenseVoiceSmall)"
                  class="cb-selectable h-8 rounded-lg border px-2.5 font-mono text-[11.5px] focus:border-[var(--accent)] focus:outline-none"
                  style="background: var(--bg-canvas); border-color: var(--border-subtle); color: var(--text-primary)"
                />
                <input
                  v-model="sttFormApiKey"
                  type="password"
                  :placeholder="
                    assistant.sttConfig.hasApiKey
                      ? `已保存 (${assistant.sttConfig.maskedApiKey})，留空保持不变`
                      : '填入语音接口 API Key'
                  "
                  class="cb-selectable h-8 rounded-lg border px-2.5 font-mono text-[11.5px] focus:border-[var(--accent)] focus:outline-none sm:col-span-2"
                  style="background: var(--bg-canvas); border-color: var(--border-subtle); color: var(--text-primary)"
                />
              </div>

              <div class="flex items-center justify-end gap-2">
                <button
                  type="button"
                  class="h-7 cursor-pointer rounded-lg border px-2.5 text-[11px]"
                  style="border-color: var(--border-subtle); color: var(--text-secondary)"
                  @click="focusKeyboardForImeVoice"
                >
                  {{ isEn ? 'Use Keyboard Mic' : '用输入法语音' }}
                </button>
                <button
                  type="button"
                  data-testid="ai-assistant-stt-save-btn"
                  class="h-7 cursor-pointer rounded-lg px-3 text-[11px] font-semibold hover:opacity-90"
                  style="background: var(--accent); color: var(--accent-fg)"
                  @click="handleSaveSttConfig"
                >
                  {{ isEn ? 'Save STT Config' : '保存语音配置' }}
                </button>
              </div>
            </div>
          </div>

          <!-- Dual Text + Voice Composer Footer -->
          <div
            class="relative z-10 shrink-0 border-t px-3.5 py-3"
            style="border-color: var(--border-subtle); background: color-mix(in srgb, var(--bg-surface) 88%, transparent)"
          >
            <!-- Live Voice Listening / Recording Waveform Bar -->
            <div
              v-if="assistant.voiceMode !== 'idle'"
              data-testid="ai-assistant-voice-bar"
              class="mb-2.5 flex items-center justify-between gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs"
            >
              <div class="flex min-w-0 items-center gap-2.5">
                <div class="flex h-4 items-end gap-0.5">
                  <span
                    v-for="bar in 5"
                    :key="bar"
                    class="w-1 rounded-full bg-rose-500 transition-all duration-75"
                    :style="{
                      height: `${Math.round(4 + Math.max(0.15, assistant.voiceRms) * (8 + (bar % 3) * 4))}px`
                    }"
                  />
                </div>
                <span class="truncate font-medium text-rose-600 dark:text-rose-300">
                  <template v-if="assistant.voiceMode === 'transcribing'">
                    {{ isEn ? 'Transcribing audio...' : '正在识别语音内容...' }}
                  </template>
                  <template v-else-if="assistant.voicePartialText">
                    {{ assistant.voicePartialText }}
                  </template>
                  <template v-else-if="assistant.voiceMode === 'recording'">
                    {{ isEn ? 'Recording... tap Done when finished' : '正在录音，说完点击右侧「完成识别」' }}
                  </template>
                  <template v-else>
                    {{ isEn ? 'Listening... speak now' : '正在聆听语音，请说话...' }}
                  </template>
                </span>
              </div>

              <div class="flex shrink-0 items-center gap-1.5">
                <button
                  v-if="assistant.voiceMode === 'recording'"
                  type="button"
                  data-testid="ai-assistant-voice-finish-btn"
                  class="cursor-pointer rounded-lg bg-rose-500 px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-90"
                  @click="handleFinishVoiceRecording"
                >
                  {{ isEn ? 'Done' : '完成识别' }}
                </button>
                <button
                  v-if="assistant.voiceMode !== 'transcribing'"
                  type="button"
                  class="cursor-pointer rounded-lg border border-rose-500/35 px-2 py-1 text-[11px] text-rose-600 dark:text-rose-300"
                  @click="assistant.cancelVoice()"
                >
                  {{ isEn ? 'Cancel' : '取消' }}
                </button>
              </div>
            </div>

            <div class="flex items-end gap-2">
              <button
                type="button"
                data-testid="ai-assistant-voice-btn"
                :title="assistant.voiceMode === 'recording' ? (isEn ? 'Stop & transcribe' : '停止录音并识别') : isEn ? 'Voice input' : '语音输入'"
                :aria-label="isEn ? 'Voice input' : '语音输入'"
                :disabled="assistant.busy || assistant.voiceMode === 'transcribing'"
                class="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border transition-all active:scale-95 disabled:opacity-50"
                :class="assistant.voiceListening ? 'animate-pulse border-rose-500 bg-rose-500 text-white' : ''"
                :style="
                  assistant.voiceListening
                    ? undefined
                    : {
                        background: 'var(--bg-canvas)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)'
                      }
                "
                @click="handleVoiceClick"
              >
                <MicOff v-if="assistant.voiceListening" class="h-4 w-4" />
                <Mic v-else class="h-4 w-4" />
              </button>

              <textarea
                ref="inputTextareaRef"
                v-model="draftInput"
                data-testid="ai-assistant-input"
                rows="1"
                :placeholder="
                  assistant.voiceListening
                    ? isEn
                      ? 'Listening...'
                      : '正在聆听语音...'
                    : isEn
                      ? 'Type a question or ask AI to add formulas...'
                      : '输入魔方问题，或让 AI 自由添加任意公式...'
                "
                class="cb-selectable max-h-28 min-h-[40px] flex-1 resize-none rounded-xl border px-3 py-2 text-[13px] leading-snug focus:outline-none"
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
