<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  Calendar,
  Check,
  Copy,
  Cpu,
  Film,
  Keyboard,
  MousePointerClick,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Timer,
  Trash2,
  Trophy
} from 'lucide-vue-next'
import { ALL_MODES, MODE_LABELS, MODE_SHORT_LABELS } from '@/config/cubeModes'
import {
  computeTimerStats,
  formatChineseDateHeader,
  formatKeyBindingLabel,
  formatSolveDateTime,
  formatTimerMs,
  generateScramble,
  getLocalDateKey
} from '@/core/cubeTimer'
import { db } from '@/db'
import { useI18n } from '@/i18n'
import { useCubeModeStore } from '@/stores/cubeModeStore'
import { useAiMascotStore } from '@/stores/aiMascotStore'
import { useCelebrationStore } from '@/stores/celebrationStore'
import { useSettingStore } from '@/stores/settingStore'
import { useSmartCubeStore } from '@/stores/smartCubeStore'
import { useUiStore } from '@/stores/uiStore'
import type { CubeMode, SolvePenalty, SolveRecord } from '@/types/domain'

type TimerState = 'idle' | 'holding' | 'ready' | 'running'

const HOLD_THRESHOLD_MS = 1000
const POST_STOP_GUARD_MS = 200

const router = useRouter()
const { t, isEn } = useI18n()
const modeStore = useCubeModeStore()
const mascot = useAiMascotStore()
const celebration = useCelebrationStore()
const settings = useSettingStore()
const smartStore = useSmartCubeStore()
const ui = useUiStore()

const activeMode = ref<CubeMode>(modeStore.currentMode)
const scramble = ref<string>(generateScramble(activeMode.value))
const copiedScramble = ref(false)
const solves = ref<SolveRecord[]>([])
const nowDate = ref<Date>(new Date())
const selectedDateFilter = ref<string>('all') // 'all' | 'YYYY-MM-DD'

const timerState = ref<TimerState>('idle')
const elapsedMs = ref<number>(0)
const holdProgress = ref<number>(0)
const isRecordingKey = ref<boolean>(false)
const pbFlashActive = ref<boolean>(false)
const pbFlashDelta = ref<string>('')

let startTimestamp = 0
let holdStartTimestamp = 0
let lastStopTimestamp = 0
let rafId: number | null = null
let holdRafId: number | null = null
let holdTimeoutId: ReturnType<typeof setTimeout> | null = null
let pbFlashTimeoutId: ReturnType<typeof setTimeout> | null = null
let dateIntervalId: ReturnType<typeof setInterval> | null = null
let activeHoldSource: 'key' | 'mouse' | null = null
let unsubscribeSmartMoves: (() => void) | null = null
const liveSmartMoves = ref<string[]>([])

const todayKey = computed(() => getLocalDateKey(nowDate.value))
const todayHeaderText = computed(() => {
  if (isEn.value) {
    return nowDate.value.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      weekday: 'short'
    })
  }
  return formatChineseDateHeader(nowDate.value)
})

const availableDates = computed(() => {
  const set = new Set<string>([todayKey.value])
  for (const s of solves.value) {
    const key = getLocalDateKey(s.createdAt)
    if (key) set.add(key)
  }
  return Array.from(set).sort((a, b) => b.localeCompare(a))
})

const todayCount = computed(() =>
  solves.value.filter((s) => getLocalDateKey(s.createdAt) === todayKey.value).length
)

const filteredSolves = computed(() => {
  if (selectedDateFilter.value === 'all') return solves.value
  return solves.value.filter((s) => getLocalDateKey(s.createdAt) === selectedDateFilter.value)
})

const stats = computed(() => computeTimerStats(filteredSolves.value))
const latestSolve = computed(() => solves.value[0] ?? null)
const triggerKeyLabel = computed(() => formatKeyBindingLabel(settings.timerTriggerKey))

const displayText = computed(() => {
  if (timerState.value === 'running') {
    return formatTimerMs(elapsedMs.value)
  }
  if (timerState.value === 'holding' || timerState.value === 'ready') {
    return '0.00'
  }
  if (elapsedMs.value === 0 && latestSolve.value === null) {
    return '0.00'
  }
  if (latestSolve.value && elapsedMs.value === latestSolve.value.timeMs) {
    return formatTimerMs(latestSolve.value.timeMs, latestSolve.value.penalty)
  }
  return formatTimerMs(elapsedMs.value)
})

const displayColor = computed(() => {
  if (timerState.value === 'holding') return '#D97706'
  if (timerState.value === 'ready') return '#10B981'
  if (timerState.value === 'running') return 'var(--accent)'
  return 'var(--text-primary)'
})

async function loadSolves() {
  const rows = await db.timerSolves.where('cubeMode').equals(activeMode.value).toArray()
  rows.sort((a, b) => (b.id ?? 0) - (a.id ?? 0))
  solves.value = rows
}

function refreshScramble() {
  scramble.value = generateScramble(activeMode.value)
}

async function copyScramble() {
  try {
    await navigator.clipboard.writeText(scramble.value)
    copiedScramble.value = true
    ui.notify('打乱公式已复制到剪贴板', 'success', 1500)
    setTimeout(() => {
      copiedScramble.value = false
    }, 1500)
  } catch {
    ui.notify('请手动选中打乱公式复制', 'warning')
  }
}

function clearHoldTimer() {
  if (holdTimeoutId !== null) {
    clearTimeout(holdTimeoutId)
    holdTimeoutId = null
  }
  if (holdRafId !== null && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(holdRafId)
    holdRafId = null
  }
  holdProgress.value = 0
  activeHoldSource = null
}

function stopRaf() {
  if (rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(rafId)
    rafId = null
  }
}

function startRunning() {
  clearHoldTimer()
  timerState.value = 'running'
  startTimestamp = performance.now()
  elapsedMs.value = 0

  const tick = () => {
    if (timerState.value !== 'running') {
      rafId = null
      return
    }
    elapsedMs.value = Math.max(0, performance.now() - startTimestamp)
    if (typeof requestAnimationFrame !== 'undefined') {
      rafId = requestAnimationFrame(tick)
    }
  }
  stopRaf()
  if (typeof requestAnimationFrame !== 'undefined') {
    rafId = requestAnimationFrame(tick)
  }
}

async function stopRunningAndSave(capturedSolution?: string, solveSource: 'manual' | 'smart-cube' = 'manual') {
  stopRaf()
  const finalMs = Math.max(10, Math.round(performance.now() - startTimestamp))
  elapsedMs.value = finalMs
  timerState.value = 'idle'
  lastStopTimestamp = performance.now()
  nowDate.value = new Date()

  const solutionStr = (capturedSolution ?? liveSmartMoves.value.join(' ')).trim()
  liveSmartMoves.value = []

  const rec: SolveRecord = {
    cubeMode: activeMode.value,
    timeMs: finalMs,
    penalty: 'ok',
    scramble: scramble.value,
    solution: solutionStr || undefined,
    source: solutionStr ? solveSource : 'manual',
    createdAt: nowDate.value.toISOString()
  }
  const prevBest = stats.value.best
  const isNewBest = prevBest === null || finalMs < prevBest

  refreshScramble()
  solves.value = [rec, ...solves.value]

  if (isNewBest) {
    const timeText = `${formatTimerMs(finalMs)}s`
    const deltaMs = prevBest !== null ? prevBest - finalMs : 0
    const deltaText = deltaMs > 0 ? `-${(deltaMs / 1000).toFixed(2)}s` : undefined
    const modeLabel = isEn.value ? MODE_SHORT_LABELS[activeMode.value] : MODE_LABELS[activeMode.value]
    pbFlashActive.value = true
    pbFlashDelta.value = deltaText ?? ''
    if (pbFlashTimeoutId !== null) clearTimeout(pbFlashTimeoutId)
    pbFlashTimeoutId = setTimeout(() => {
      pbFlashActive.value = false
    }, 3800)

    celebration.triggerRecordCelebration({
      source: 'timer',
      kind: 'pb',
      cubeMode: activeMode.value,
      title: isEn.value ? `${modeLabel} Single Record!` : `刷新${modeLabel}单次最佳纪录！`,
      subtitle:
        prevBest !== null
          ? isEn.value
            ? `Beat previous PB ${formatTimerMs(prevBest)}s`
            : `打破原纪录 ${formatTimerMs(prevBest)}s`
          : isEn.value
            ? 'First personal record unlocked!'
            : '首个个人最佳纪录已诞生！',
      timeText,
      deltaText
    })
  } else {
    mascot.celebrateSolve(finalMs, false)
  }

  const id = await db.timerSolves.add({ ...rec })
  solves.value = solves.value.map((s) => (s === rec ? { ...rec, id } : s))
}

function openSolveInSmartCubeStudio(solve: SolveRecord) {
  smartStore.loadSolveDraft({
    presetId: 'custom',
    title: `我的 ${MODE_LABELS[solve.cubeMode]} 复原 · ${formatTimerMs(solve.timeMs, solve.penalty)}s`,
    subtitle: formatSolveDateTime(solve.createdAt).fullStr,
    dateLabel: getLocalDateKey(solve.createdAt),
    scramble: solve.scramble,
    solution: solve.solution || '',
    durationMs: solve.timeMs
  })
  void router.push('/smart-cube')
}

function beginTriggerDown(source: 'key' | 'mouse') {
  if (timerState.value === 'running') {
    void stopRunningAndSave()
    return
  }

  if (performance.now() - lastStopTimestamp < POST_STOP_GUARD_MS) {
    return
  }

  if (settings.timerStartMode === 'instant') {
    startRunning()
    return
  }

  if (timerState.value !== 'idle') return
  timerState.value = 'holding'
  activeHoldSource = source
  holdStartTimestamp = performance.now()
  holdProgress.value = 0

  const tickHold = () => {
    if (timerState.value !== 'holding' || activeHoldSource !== source) {
      holdRafId = null
      return
    }
    const elapsed = Math.max(0, performance.now() - holdStartTimestamp)
    holdProgress.value = Math.min(100, Math.round((elapsed / HOLD_THRESHOLD_MS) * 100))
    if (elapsed < HOLD_THRESHOLD_MS && typeof requestAnimationFrame !== 'undefined') {
      holdRafId = requestAnimationFrame(tickHold)
    }
  }
  if (typeof requestAnimationFrame !== 'undefined') {
    holdRafId = requestAnimationFrame(tickHold)
  }

  holdTimeoutId = setTimeout(() => {
    holdTimeoutId = null
    if (timerState.value === 'holding' && activeHoldSource === source) {
      holdProgress.value = 100
      timerState.value = 'ready'
    }
  }, HOLD_THRESHOLD_MS)
}

function finishTriggerUp(source: 'key' | 'mouse') {
  if (settings.timerStartMode !== 'hold') return
  if (activeHoldSource !== source) return

  if (timerState.value === 'ready') {
    startRunning()
  } else if (timerState.value === 'holding') {
    clearHoldTimer()
    timerState.value = 'idle'
  }
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

function handleWindowKeyDown(e: KeyboardEvent) {
  if (ui.searchOpen || ui.confirmState.visible) return

  if (isRecordingKey.value) {
    e.preventDefault()
    e.stopPropagation()
    if (e.code === 'Escape') {
      isRecordingKey.value = false
      ui.notify('已取消按键修改', 'info', 1400)
      return
    }
    if (e.code) {
      settings.setTimerTriggerKey(e.code)
      isRecordingKey.value = false
      ui.notify(`已将计时触发键设为「${formatKeyBindingLabel(e.code)}」`, 'success', 2000)
    }
    return
  }

  if (isEditableElement(e.target)) return
  if (e.ctrlKey || e.metaKey || e.altKey) return

  if (timerState.value === 'running' && e.code === 'Escape') {
    e.preventDefault()
    stopRaf()
    timerState.value = 'idle'
    elapsedMs.value = 0
    lastStopTimestamp = performance.now()
    ui.notify('已取消本次计时', 'info', 1400)
    return
  }

  if (e.code !== settings.timerTriggerKey) return
  e.preventDefault()
  if (e.repeat) return

  if (document.activeElement instanceof HTMLElement) {
    document.activeElement.blur()
  }

  beginTriggerDown('key')
}

function handleWindowKeyUp(e: KeyboardEvent) {
  if (isRecordingKey.value) return
  if (e.code !== settings.timerTriggerKey) return
  e.preventDefault()
  finishTriggerUp('key')
}

function handlePadPointerDown(e: PointerEvent) {
  if (!settings.timerMouseEnabled || isRecordingKey.value) return
  if (e.button !== 0) return
  e.preventDefault()
  beginTriggerDown('mouse')
}

function handlePadPointerUp(e: PointerEvent) {
  if (!settings.timerMouseEnabled || isRecordingKey.value) return
  if (e.button !== 0) return
  finishTriggerUp('mouse')
}

function handlePadPointerCancel() {
  if (activeHoldSource === 'mouse' && timerState.value === 'holding') {
    clearHoldTimer()
    timerState.value = 'idle'
  }
}

async function setSolvePenalty(solve: SolveRecord, penalty: SolvePenalty) {
  if (!solve.id) return
  await db.timerSolves.update(solve.id, { penalty })
  solves.value = solves.value.map((s) => (s.id === solve.id ? { ...s, penalty } : s))
}

async function deleteSolve(solve: SolveRecord) {
  if (!solve.id) return
  await db.timerSolves.delete(solve.id)
  solves.value = solves.value.filter((s) => s.id !== solve.id)
  if (solves.value.length === 0) {
    elapsedMs.value = 0
  }
}

async function clearAllSolves() {
  if (solves.value.length === 0) return
  const ok = await ui.confirm({
    title: `清空 ${MODE_LABELS[activeMode.value]} 计时记录`,
    message: `确定清空当前阶数全部 ${solves.value.length} 条训练成绩？此操作不可撤销。`,
    confirmText: '确认清空',
    danger: true
  })
  if (!ok) return
  await db.timerSolves.where('cubeMode').equals(activeMode.value).delete()
  solves.value = []
  elapsedMs.value = 0
  selectedDateFilter.value = 'all'
  ui.notify('已清空当前阶数计时记录', 'info')
}

function switchTimerMode(mode: CubeMode) {
  if (timerState.value === 'running') return
  activeMode.value = mode
  modeStore.setMode(mode)
  elapsedMs.value = 0
  selectedDateFilter.value = 'all'
  refreshScramble()
  void loadSolves()
}

watch(
  () => modeStore.currentMode,
  (m) => {
    if (m !== activeMode.value && timerState.value !== 'running') {
      activeMode.value = m
      elapsedMs.value = 0
      selectedDateFilter.value = 'all'
      refreshScramble()
      void loadSolves()
    }
  }
)

onMounted(() => {
  window.addEventListener('keydown', handleWindowKeyDown)
  window.addEventListener('keyup', handleWindowKeyUp)
  unsubscribeSmartMoves = smartStore.subscribeMoves((move, isSolvedAfter) => {
    if (!smartStore.isConnected || activeMode.value !== '3x3') return
    if (timerState.value === 'idle') {
      if (performance.now() - lastStopTimestamp < POST_STOP_GUARD_MS) return
      liveSmartMoves.value = [move]
      startRunning()
      return
    }
    if (timerState.value === 'running') {
      liveSmartMoves.value = [...liveSmartMoves.value, move]
      if (isSolvedAfter) {
        void stopRunningAndSave(liveSmartMoves.value.join(' '), 'smart-cube')
      }
    }
  })
  dateIntervalId = setInterval(() => {
    nowDate.value = new Date()
  }, 30000)
  void loadSolves()
})

onBeforeUnmount(() => {
  stopRaf()
  clearHoldTimer()
  if (pbFlashTimeoutId !== null) {
    clearTimeout(pbFlashTimeoutId)
    pbFlashTimeoutId = null
  }
  unsubscribeSmartMoves?.()
  unsubscribeSmartMoves = null
  if (dateIntervalId !== null) {
    clearInterval(dateIntervalId)
    dateIntervalId = null
  }
  window.removeEventListener('keydown', handleWindowKeyDown)
  window.removeEventListener('keyup', handleWindowKeyUp)
})
</script>

<template>
  <div class="flex h-full flex-1 overflow-hidden p-5 lg:p-6">
    <div class="mx-auto grid h-full w-full max-w-6xl min-h-0 gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
      <!-- Left Column: Training Stage (Header + Scramble + Hero Timer Pad + Keybind Controls) -->
      <div class="flex min-h-0 flex-col gap-4">
        <!-- Header Bar with Prominent Year-Month-Day -->
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-3">
            <div
              class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
              style="background: var(--accent-soft); color: var(--accent)"
            >
              <Timer class="h-5 w-5" />
            </div>
            <div>
              <div class="flex flex-wrap items-center gap-2">
                <h1 class="text-lg font-bold leading-tight" style="color: var(--text-primary)">{{ t('timer.title') }}</h1>
                <span
                  data-testid="timer-date-header"
                  class="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium tabular-nums"
                  style="background: var(--bg-surface); border-color: var(--border-subtle); color: var(--text-secondary)"
                >
                  <Calendar class="h-3 w-3" style="color: var(--accent)" />
                  <span>{{ todayHeaderText }}</span>
                </span>
                <span
                  class="rounded-md px-2 py-0.5 text-[11px] font-medium tabular-nums"
                  style="background: var(--accent-soft); color: var(--accent)"
                >
                  {{ t('timer.todayCount', { n: todayCount }) }}
                </span>
                <button
                  v-if="smartStore.isConnected"
                  type="button"
                  class="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400"
                  title="智能魔方已联动：首步自动起表，六面复原自动停表并保存还原步骤"
                  @click="router.push('/smart-cube')"
                >
                  <Cpu class="h-3 w-3" />
                  <span>{{ t('timer.smartLinked') }}{{ liveSmartMoves.length ? ` · ${liveSmartMoves.length}` : '' }}</span>
                </button>
              </div>
              <p class="mt-0.5 text-xs" style="color: var(--text-muted)">
                {{ t('timer.subtitle') }}
              </p>
            </div>
          </div>

          <!-- Mode Selector -->
          <div class="cb-segmented flex items-center gap-0.5">
            <button
              v-for="m in ALL_MODES"
              :key="m"
              type="button"
              class="rounded-[7px] px-3 py-1 text-xs font-medium transition-colors"
              :class="activeMode === m ? 'cb-glass-active-tab' : ''"
              :style="activeMode === m ? undefined : { color: 'var(--text-muted)' }"
              @click="switchTimerMode(m)"
            >
              {{ isEn ? MODE_SHORT_LABELS[m] : MODE_LABELS[m] }}
            </button>
          </div>
        </div>

        <!-- Scramble Card -->
        <section class="cb-surface rounded-xl px-4 py-3.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-[11px] font-semibold uppercase tracking-wider" style="color: var(--text-muted)">
              {{ t('timer.scrambleLabel') }} ({{ isEn ? MODE_SHORT_LABELS[activeMode] : MODE_LABELS[activeMode] }})
            </span>
            <div class="flex items-center gap-1.5">
              <button
                type="button"
                class="cb-btn-ghost inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs"
                @click="copyScramble"
              >
                <Check v-if="copiedScramble" class="h-3.5 w-3.5 text-emerald-500" />
                <Copy v-else class="h-3.5 w-3.5" />
                <span>{{ copiedScramble ? t('common.copied') : t('common.copy') }}</span>
              </button>
              <button
                type="button"
                data-testid="timer-new-scramble-btn"
                class="cb-btn-ghost inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs"
                @click="refreshScramble"
              >
                <RefreshCw class="h-3.5 w-3.5" />
                <span>{{ t('timer.newScramble') }}</span>
              </button>
            </div>
          </div>
          <p
            data-testid="timer-scramble"
            class="mt-2 select-all break-words text-center font-mono text-lg font-semibold leading-relaxed tracking-wider xl:text-xl"
            style="color: var(--text-primary)"
          >
            {{ scramble }}
          </p>
        </section>

        <!-- Hero Interactive Timer Pad (Fills Main Stage) -->
        <section
          data-testid="timer-pad"
          :data-state="timerState"
          class="cb-surface flex min-h-[260px] flex-1 select-none flex-col items-center justify-center rounded-2xl px-8 py-10 transition-colors"
          :class="[settings.timerMouseEnabled ? 'cursor-pointer' : 'cursor-default', pbFlashActive && timerState === 'idle' ? 'cb-pb-glow' : '']"
          :style="{
            borderColor:
              timerState === 'ready'
                ? '#10B981'
                : timerState === 'holding'
                  ? '#F59E0B'
                  : timerState === 'running'
                    ? 'var(--accent)'
                    : pbFlashActive
                      ? '#F59E0B'
                      : undefined,
            boxShadow:
              timerState === 'ready'
                ? '0 0 0 2px rgba(16, 185, 129, 0.25)'
                : timerState === 'holding'
                  ? '0 0 0 2px rgba(245, 158, 11, 0.25)'
                  : timerState === 'running'
                    ? '0 0 0 2px var(--accent-soft)'
                    : undefined
          }"
          @pointerdown="handlePadPointerDown"
          @pointerup="handlePadPointerUp"
          @pointercancel="handlePadPointerCancel"
        >
          <!-- Inline Personal Best Celebration Pill -->
          <div
            v-if="pbFlashActive && timerState === 'idle'"
            data-testid="timer-pb-badge"
            class="mb-2 inline-flex items-center gap-1.5 rounded-full border border-amber-400/60 bg-amber-400/15 px-3 py-1 text-xs font-bold text-amber-500"
          >
            <Sparkles class="h-3.5 w-3.5" />
            <span>{{ isEn ? 'NEW PERSONAL BEST!' : '刷新个人最佳纪录 NEW PB!' }}</span>
            <span v-if="pbFlashDelta" class="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[11px] text-emerald-500">
              {{ pbFlashDelta }}
            </span>
          </div>

          <div
            data-testid="timer-display"
            class="font-mono text-7xl font-bold tracking-tight tabular-nums xl:text-[5.75rem]"
            :style="{ color: pbFlashActive && timerState === 'idle' ? '#F59E0B' : displayColor }"
          >
            {{ displayText }}
          </div>

          <!-- 0 -> 1.0s Hold Charge Progress Bar -->
          <div
            v-if="timerState === 'holding' || timerState === 'ready'"
            data-testid="timer-hold-progress"
            class="mt-4 w-56 max-w-full"
          >
            <div class="h-1.5 w-full overflow-hidden rounded-full" style="background: var(--bg-surface-muted)">
              <div
                class="h-full rounded-full transition-[width] duration-75"
                :style="{
                  width: `${timerState === 'ready' ? 100 : holdProgress}%`,
                  backgroundColor: timerState === 'ready' ? '#10B981' : '#F59E0B'
                }"
              />
            </div>
          </div>

          <p class="mt-4 text-xs font-medium" style="color: var(--text-muted)">
            <template v-if="timerState === 'running'">
              {{
                isEn
                  ? `Timing · Press "${triggerKeyLabel}"${settings.timerMouseEnabled ? ' or click here' : ''} to stop (Esc to cancel)`
                  : `计时中 · 再按「${triggerKeyLabel}」${settings.timerMouseEnabled ? '或点击此处' : ''}停止（Esc 取消）`
              }}
            </template>
            <template v-else-if="timerState === 'holding'">
              {{
                isEn
                  ? `Holding ${(holdProgress / 100).toFixed(1)}s / 1.0s... wait for green then release`
                  : `长按蓄力中 ${(holdProgress / 100).toFixed(1)}s / 1.0s，变绿后松手起表...`
              }}
            </template>
            <template v-else-if="timerState === 'ready'">
              {{ isEn ? 'Ready (1.0s)! Release to start' : '蓄力完成（1.0s）！松手立即开始计时' }}
            </template>
            <template v-else-if="settings.timerStartMode === 'hold'">
              {{
                isEn
                  ? `Hold "${triggerKeyLabel}"${settings.timerMouseEnabled ? ' or press here' : ''} for 1.0s until green, release to start`
                  : `长按「${triggerKeyLabel}」${settings.timerMouseEnabled ? '或按住此处' : ''} 1.0 秒变绿，松手开始计时`
              }}
            </template>
            <template v-else>
              {{
                isEn
                  ? `Press "${triggerKeyLabel}"${settings.timerMouseEnabled ? ' or click here' : ''} to start / stop`
                  : `按「${triggerKeyLabel}」${settings.timerMouseEnabled ? '或点击此处' : ''}立即开始 / 停止计时`
              }}
            </template>
          </p>

          <!-- Latest Solve Quick Penalty Bar -->
          <div
            v-if="latestSolve && timerState === 'idle'"
            class="mt-5 flex flex-wrap items-center justify-center gap-2"
            @pointerdown.stop
            @pointerup.stop
          >
            <span class="font-mono text-[11px] tabular-nums" style="color: var(--text-muted)">
              {{ formatSolveDateTime(latestSolve.createdAt).fullStr }}
            </span>
            <span style="color: var(--border-strong)">·</span>
            <button
              type="button"
              class="rounded-md border px-2.5 py-1 text-xs font-medium transition-colors"
              :style="
                latestSolve.penalty === 'ok'
                  ? { background: 'var(--accent-soft)', color: 'var(--accent)', borderColor: 'var(--accent)' }
                  : { color: 'var(--text-secondary)', borderColor: 'var(--border-subtle)' }
              "
              @click="setSolvePenalty(latestSolve, 'ok')"
            >
              OK
            </button>
            <button
              type="button"
              data-testid="timer-penalty-plus2"
              class="rounded-md border px-2.5 py-1 text-xs font-medium transition-colors"
              :style="
                latestSolve.penalty === '+2'
                  ? { background: 'rgba(245, 158, 11, 0.16)', color: '#D97706', borderColor: '#F59E0B' }
                  : { color: 'var(--text-secondary)', borderColor: 'var(--border-subtle)' }
              "
              @click="setSolvePenalty(latestSolve, latestSolve.penalty === '+2' ? 'ok' : '+2')"
            >
              +2
            </button>
            <button
              type="button"
              data-testid="timer-penalty-dnf"
              class="rounded-md border px-2.5 py-1 text-xs font-medium transition-colors"
              :style="
                latestSolve.penalty === 'DNF'
                  ? { background: 'rgba(239, 68, 68, 0.16)', color: '#DC2626', borderColor: '#EF4444' }
                  : { color: 'var(--text-secondary)', borderColor: 'var(--border-subtle)' }
              "
              @click="setSolvePenalty(latestSolve, latestSolve.penalty === 'DNF' ? 'ok' : 'DNF')"
            >
              DNF
            </button>
            <button
              type="button"
              class="rounded-md border border-red-500/35 px-2 py-1 text-xs text-red-500 hover:bg-red-500/10"
              title="删除本次成绩"
              @click="deleteSolve(latestSolve)"
            >
              <Trash2 class="h-3.5 w-3.5" />
            </button>
          </div>
        </section>

        <!-- Compact Bottom Keybinding & Trigger Mode Bar -->
        <section class="cb-surface flex flex-wrap items-center justify-between gap-2.5 rounded-xl px-4 py-2.5">
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="timer-rebind-btn"
              class="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors"
              :style="
                isRecordingKey
                  ? { background: 'rgba(245, 158, 11, 0.16)', borderColor: '#F59E0B', color: '#D97706' }
                  : { background: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }
              "
              @click="isRecordingKey = !isRecordingKey"
            >
              <Keyboard class="h-3.5 w-3.5" />
              <span v-if="isRecordingKey">{{ isEn ? 'Press any key... (Esc to cancel)' : '请按下任意按键...（Esc 取消）' }}</span>
              <span v-else>
                {{ isEn ? 'Trigger:' : '触发键：' }}<strong>{{ triggerKeyLabel }}</strong> {{ isEn ? '(Rebind)' : '（修改）' }}
              </span>
            </button>

            <button
              v-if="settings.timerTriggerKey !== 'Space'"
              type="button"
              class="cb-btn-ghost inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs"
              @click="settings.setTimerTriggerKey('Space'); ui.notify(isEn ? 'Trigger key reset to Space' : '已恢复默认空格键触发', 'info', 1400)"
            >
              <RotateCcw class="h-3.5 w-3.5" />{{ isEn ? 'Reset Space' : '恢复空格' }}
            </button>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="timer-mouse-toggle"
              class="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors"
              :style="
                settings.timerMouseEnabled
                  ? { background: 'var(--accent-soft)', color: 'var(--accent)', borderColor: 'var(--accent)' }
                  : { color: 'var(--text-muted)', borderColor: 'var(--border-subtle)' }
              "
              @click="settings.setTimerMouseEnabled(!settings.timerMouseEnabled)"
            >
              <MousePointerClick class="h-3.5 w-3.5" />
              <span>{{ t('timer.mouseToggle') }}: {{ settings.timerMouseEnabled ? (isEn ? 'ON' : '开') : (isEn ? 'OFF' : '关') }}</span>
            </button>

            <div class="cb-segmented flex items-center gap-0.5">
              <button
                type="button"
                data-testid="timer-mode-instant"
                class="rounded-[7px] px-2.5 py-1 text-xs font-medium transition-colors"
                :class="settings.timerStartMode === 'instant' ? 'cb-glass-active-tab' : ''"
                :style="settings.timerStartMode === 'instant' ? undefined : { color: 'var(--text-muted)' }"
                @click="settings.setTimerStartMode('instant')"
              >
                {{ t('timer.instantMode') }}
              </button>
              <button
                type="button"
                data-testid="timer-mode-hold"
                class="rounded-[7px] px-2.5 py-1 text-xs font-medium transition-colors"
                :class="settings.timerStartMode === 'hold' ? 'cb-glass-active-tab' : ''"
                :style="settings.timerStartMode === 'hold' ? undefined : { color: 'var(--text-muted)' }"
                title="长按 1.0 秒变绿后松手起表"
                @click="settings.setTimerStartMode('hold')"
              >
                {{ t('timer.holdMode') }}
              </button>
            </div>
          </div>
        </section>
      </div>

      <!-- Right Column: WCA Stats + Full-Height Dated Solve History -->
      <aside class="flex min-h-0 flex-col gap-4">
        <!-- 2x2 Stats Grid -->
        <section class="grid grid-cols-2 gap-2.5">
          <div class="cb-surface rounded-xl p-3.5">
            <div class="flex items-center gap-1 text-[11px]" style="color: var(--text-muted)">
              <Trophy class="h-3.5 w-3.5 text-amber-500" />{{ t('timer.best') }}
            </div>
            <div class="mt-1 font-mono text-xl font-bold tabular-nums" style="color: var(--text-primary)">
              {{ formatTimerMs(stats.best) }}
            </div>
          </div>
          <div class="cb-surface rounded-xl p-3.5">
            <div class="text-[11px]" style="color: var(--text-muted)">{{ t('timer.mean') }} ({{ stats.count }})</div>
            <div class="mt-1 font-mono text-xl font-bold tabular-nums" style="color: var(--text-primary)">
              {{ formatTimerMs(stats.mean) }}
            </div>
          </div>
          <div class="cb-surface rounded-xl p-3.5">
            <div class="text-[11px]" style="color: var(--text-muted)">{{ t('timer.ao5') }} {{ formatTimerMs(stats.bestAo5) }}</div>
            <div class="mt-1 font-mono text-xl font-bold tabular-nums" style="color: var(--accent)">
              {{ formatTimerMs(stats.ao5) }}
            </div>
          </div>
          <div class="cb-surface rounded-xl p-3.5">
            <div class="text-[11px]" style="color: var(--text-muted)">{{ t('timer.ao12') }}</div>
            <div class="mt-1 font-mono text-xl font-bold tabular-nums" style="color: var(--text-primary)">
              {{ formatTimerMs(stats.ao12) }}
            </div>
          </div>
        </section>

        <!-- Solve History with Year-Month-Day Timestamps & Date Filter -->
        <section class="cb-surface flex min-h-0 flex-1 flex-col rounded-xl p-4">
          <div class="flex items-center justify-between gap-2">
            <h2 class="text-sm font-semibold">{{ t('timer.history') }} ({{ filteredSolves.length }})</h2>
            <button
              v-if="solves.length > 0"
              type="button"
              class="inline-flex items-center gap-1 rounded-md border border-red-500/35 px-2 py-0.5 text-[11px] text-red-500 hover:bg-red-500/10"
              @click="clearAllSolves"
            >
              <Trash2 class="h-3 w-3" />{{ t('common.clear') }}
            </button>
          </div>

          <!-- Date Filter Row (Year-Month-Day) -->
          <div class="mt-2.5 flex items-center gap-2">
            <Calendar class="h-3.5 w-3.5 shrink-0" style="color: var(--text-muted)" />
            <select
              v-model="selectedDateFilter"
              data-testid="timer-date-filter"
              class="w-full rounded-lg border px-2.5 py-1.5 font-mono text-xs outline-none"
              style="background: var(--bg-surface-muted); border-color: var(--border-subtle); color: var(--text-primary)"
            >
              <option value="all">{{ t('timer.allDates') }} ({{ solves.length }})</option>
              <option v-for="d in availableDates" :key="d" :value="d">
                {{ d === todayKey ? `${d} (${isEn ? 'Today' : '今天'} · ${todayCount})` : d }}
              </option>
            </select>
          </div>

          <div
            v-if="filteredSolves.length === 0"
            class="mt-3 flex flex-1 items-center justify-center rounded-lg border border-dashed p-6 text-center text-xs"
            style="color: var(--text-muted)"
          >
            {{ selectedDateFilter === 'all' ? t('timer.empty') : `${selectedDateFilter} — ${isEn ? 'No solves' : '暂无计时记录'}` }}
          </div>

          <div v-else class="cb-scroll mt-3 flex-1 space-y-2 overflow-y-auto pr-1">
            <div
              v-for="(s, idx) in filteredSolves"
              :key="s.id ?? s.createdAt"
              data-testid="timer-solve-row"
              class="rounded-lg border px-3 py-2 text-xs"
              style="background: var(--bg-surface-muted); border-color: var(--border-subtle)"
            >
              <div class="flex items-center justify-between gap-2">
                <div class="flex items-center gap-2">
                  <span class="font-mono text-[11px] tabular-nums" style="color: var(--text-muted)">
                    #{{ filteredSolves.length - idx }}
                  </span>
                  <span
                    class="font-mono text-sm font-bold tabular-nums"
                    :style="{ color: s.penalty === 'DNF' ? '#DC2626' : s.penalty === '+2' ? '#D97706' : 'var(--text-primary)' }"
                  >
                    {{ formatTimerMs(s.timeMs, s.penalty) }}
                  </span>
                </div>

                <div class="flex items-center gap-1">
                  <button
                    type="button"
                    class="rounded px-1.5 py-0.5 text-[11px] font-medium hover:bg-black/5"
                    :style="s.penalty === '+2' ? { color: '#D97706', fontWeight: 700 } : { color: 'var(--text-muted)' }"
                    @click="setSolvePenalty(s, s.penalty === '+2' ? 'ok' : '+2')"
                  >
                    +2
                  </button>
                  <button
                    type="button"
                    class="rounded px-1.5 py-0.5 text-[11px] font-medium hover:bg-black/5"
                    :style="s.penalty === 'DNF' ? { color: '#DC2626', fontWeight: 700 } : { color: 'var(--text-muted)' }"
                    @click="setSolvePenalty(s, s.penalty === 'DNF' ? 'ok' : 'DNF')"
                  >
                    DNF
                  </button>
                  <button
                    type="button"
                    class="rounded p-1 text-red-500 hover:bg-red-500/10"
                    title="删除此记录"
                    @click="deleteSolve(s)"
                  >
                    <Trash2 class="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div class="mt-1 flex items-center justify-between gap-2 text-[11px]" style="color: var(--text-muted)">
                <span class="shrink-0 font-mono tabular-nums">{{ formatSolveDateTime(s.createdAt).fullStr }}</span>
                <button
                  v-if="s.solution"
                  type="button"
                  class="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-semibold transition-colors"
                  style="background: var(--accent-soft); color: var(--accent)"
                  title="前往智能魔方工作台回放并导出复原视频"
                  @click="openSolveInSmartCubeStudio(s)"
                >
                  <Film class="h-3 w-3" />
                  <span>{{ t('timer.replayExport') }}</span>
                </button>
              </div>
              <p class="mt-1 truncate font-mono text-[10.5px]" style="color: var(--text-muted)" :title="s.scramble">
                {{ s.scramble }}
              </p>
              <p
                v-if="s.solution"
                class="mt-0.5 truncate font-mono text-[10px]"
                style="color: var(--text-secondary)"
                :title="`还原步骤：${s.solution}`"
              >
                解法：{{ s.solution }}
              </p>
            </div>
          </div>
        </section>
      </aside>
    </div>
  </div>
</template>
