<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, toRaw, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  BarChart3,
  Calendar,
  Check,
  ChevronDown,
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
import GlassDateReel from '@/components/common/GlassDateReel.vue'
import GlassLens from '@/components/common/GlassLens.vue'
import ModalWaterGlass from '@/components/common/ModalWaterGlass.vue'
import OdometerNumber from '@/components/common/OdometerNumber.vue'
import TimerChargeCapsule from '@/components/timer/TimerChargeCapsule.vue'
import TimerStatsDashboard from '@/components/timer/TimerStatsDashboard.vue'
import { useUiStore } from '@/stores/uiStore'
import { triggerMobileHaptic, useViewportLayout } from '@/utils/mobileEnv'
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
const { isAndroidTouchMode, isNarrowPhone } = useViewportLayout()

const activeTimerTab = ref<'timer' | 'stats'>('timer')
const activeMode = ref<CubeMode>(modeStore.currentMode)
const scramble = ref<string>(generateScramble(activeMode.value))
const copiedScramble = ref(false)
const solves = ref<SolveRecord[]>([])
const allModeSolves = ref<SolveRecord[]>([])
const nowDate = ref<Date>(new Date())
const reelDate = ref<Date>(new Date())
const activeDateReel = ref<'header' | 'history' | null>(null)
const historyReelOpenUp = ref(false)
const headerReelWrapRef = ref<HTMLElement | null>(null)
const historyReelWrapRef = ref<HTMLElement | null>(null)
const timerWaterGlassRef = ref<InstanceType<typeof ModalWaterGlass> | null>(null)
const selectedDateFilter = ref<string>('all') // 'all' | 'YYYY-MM-DD'
const selectedSolveKey = ref<string | null>(null)
const glassEnabled = computed(() => true)

const timerState = ref<TimerState>('idle')
const elapsedMs = ref<number>(0)
const holdProgress = ref<number>(0)
const holdAbortFlash = ref<boolean>(false)
let holdAbortTimer: ReturnType<typeof setTimeout> | null = null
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
  const target = selectedDateFilter.value === 'all' ? nowDate.value : reelDate.value
  if (isEn.value) {
    return target.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      weekday: 'short'
    })
  }
  return formatChineseDateHeader(target)
})

const reelDateKey = computed(() => getLocalDateKey(reelDate.value))
const solvesCountOnReelDate = computed(
  () => solves.value.filter((s) => getLocalDateKey(s.createdAt) === reelDateKey.value).length
)

const historyDateFilterLabel = computed(() => {
  if (selectedDateFilter.value === 'all') {
    return `${t('timer.allDates')} (${solves.value.length})`
  }
  const cnt = solves.value.filter((s) => getLocalDateKey(s.createdAt) === selectedDateFilter.value).length
  if (selectedDateFilter.value === todayKey.value) {
    return `${selectedDateFilter.value} (${isEn.value ? 'Today' : '今天'} · ${cnt})`
  }
  return `${selectedDateFilter.value} (${cnt})`
})

function toggleDateReel(source: 'header' | 'history') {
  if (activeDateReel.value === source) {
    activeDateReel.value = null
    return
  }
  if (source === 'history' && historyReelWrapRef.value && typeof window !== 'undefined') {
    const rect = historyReelWrapRef.value.getBoundingClientRect()
    const spaceBelow = window.innerHeight - rect.bottom
    const spaceAbove = rect.top
    historyReelOpenUp.value = spaceBelow < 340 && spaceAbove > spaceBelow
  }
  activeDateReel.value = source
}

function handleReelDateUpdate(next: Date) {
  reelDate.value = next
}

function handleReelDateFilter(dateKey: string) {
  selectedDateFilter.value = dateKey
}

function handleDocumentPointerDown(e: PointerEvent) {
  if (!activeDateReel.value) return
  if (e.target instanceof Node) {
    if (headerReelWrapRef.value?.contains(e.target) || historyReelWrapRef.value?.contains(e.target)) {
      return
    }
  }
  activeDateReel.value = null
}

watch(selectedDateFilter, (nextKey) => {
  if (nextKey === 'all') return
  if (getLocalDateKey(reelDate.value) === nextKey) return
  const parts = nextKey.split('-').map((n) => Number(n))
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
    const updated = new Date(reelDate.value)
    updated.setFullYear(parts[0], parts[1] - 1, parts[2])
    reelDate.value = updated
  }
})

const todayCount = computed(() =>
  solves.value.filter((s) => getLocalDateKey(s.createdAt) === todayKey.value).length
)

const filteredSolves = computed(() => {
  if (selectedDateFilter.value === 'all') return solves.value
  return solves.value.filter((s) => getLocalDateKey(s.createdAt) === selectedDateFilter.value)
})

function solveRowKey(solve: SolveRecord): string {
  return String(solve.id ?? solve.createdAt)
}

const activeSolveKey = computed<string | null>(() => {
  if (filteredSolves.value.length === 0) return null
  if (selectedSolveKey.value && filteredSolves.value.some((s) => solveRowKey(s) === selectedSolveKey.value)) {
    return selectedSolveKey.value
  }
  return solveRowKey(filteredSolves.value[0])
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
  const [rows, allRows] = await Promise.all([
    db.timerSolves.where('cubeMode').equals(activeMode.value).toArray(),
    db.timerSolves.toArray()
  ])
  rows.sort((a, b) => (b.id ?? 0) - (a.id ?? 0))
  allRows.sort((a, b) => (b.id ?? 0) - (a.id ?? 0))
  solves.value = rows
  allModeSolves.value = allRows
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
  void triggerMobileHaptic('light')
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
  timerWaterGlassRef.value?.triggerRipple(0.5, 0.5, 0.95, 4.4)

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
    void triggerMobileHaptic('success')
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
  let savedPenalty: SolvePenalty = rec.penalty
  let stillPresent = false
  solves.value = solves.value.map((s) => {
    if (toRaw(s) === rec || (s.id == null && s.createdAt === rec.createdAt)) {
      stillPresent = true
      savedPenalty = s.penalty
      return { ...s, id }
    }
    return s
  })
  if (!stillPresent) {
    await db.timerSolves.delete(id)
  } else {
    if (savedPenalty !== rec.penalty) {
      await db.timerSolves.update(id, { penalty: savedPenalty })
    }
    selectedSolveKey.value = String(id)
    allModeSolves.value = [{ ...rec, id, penalty: savedPenalty }, ...allModeSolves.value.filter((s) => s.id !== id)]
  }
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
      void triggerMobileHaptic('medium')
      timerWaterGlassRef.value?.triggerRipple(0.5, 0.58, 1.05, 4.6)
    }
  }, HOLD_THRESHOLD_MS)
}

function finishTriggerUp(source: 'key' | 'mouse') {
  if (settings.timerStartMode !== 'hold') return
  if (activeHoldSource !== source) return

  if (timerState.value === 'ready') {
    startRunning()
  } else if (timerState.value === 'holding') {
    const abortedMidHold = holdProgress.value >= 12
    clearHoldTimer()
    timerState.value = 'idle'
    if (abortedMidHold) {
      holdAbortFlash.value = true
      if (holdAbortTimer) clearTimeout(holdAbortTimer)
      holdAbortTimer = setTimeout(() => {
        holdAbortFlash.value = false
        holdAbortTimer = null
      }, 280)
      void triggerMobileHaptic('light')
    }
  }
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

function handleWindowKeyDown(e: KeyboardEvent) {
  if (ui.searchOpen || ui.confirmState.visible) return
  if (activeTimerTab.value === 'stats') return

  if (activeDateReel.value) {
    if (e.code === 'Escape') {
      e.preventDefault()
      activeDateReel.value = null
    }
    return
  }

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
  if (e.button === 0 || e.pointerType !== 'mouse') {
    timerWaterGlassRef.value?.handleTrail(e.clientX, e.clientY, true, false)
  }
  if (!settings.timerMouseEnabled || isRecordingKey.value) return
  if (e.button !== 0) return
  e.preventDefault()
  beginTriggerDown('mouse')
}

function handlePadPointerMove(e: PointerEvent) {
  const isMouseHover = e.pointerType === 'mouse' && e.buttons === 0
  timerWaterGlassRef.value?.handleTrail(e.clientX, e.clientY, false, isMouseHover)
}

function handlePadTouchMove(e: TouchEvent) {
  if (e.touches.length === 0) return
  const t = e.touches[0]
  timerWaterGlassRef.value?.handleTrail(t.clientX, t.clientY, false, false)
}

function handlePadPointerUp(e: PointerEvent) {
  timerWaterGlassRef.value?.resetTrail()
  if (!settings.timerMouseEnabled || isRecordingKey.value) return
  if (e.button !== 0) return
  finishTriggerUp('mouse')
}

function handlePadPointerCancel() {
  timerWaterGlassRef.value?.resetTrail()
  if (activeHoldSource === 'mouse' && timerState.value === 'holding') {
    clearHoldTimer()
    timerState.value = 'idle'
  }
}

function handlePadPointerLeave() {
  timerWaterGlassRef.value?.resetTrail()
}

async function setSolvePenalty(solve: SolveRecord, penalty: SolvePenalty) {
  const targetKey = solveRowKey(solve)
  solves.value = solves.value.map((s) => (solveRowKey(s) === targetKey ? { ...s, penalty } : s))
  allModeSolves.value = allModeSolves.value.map((s) => (solveRowKey(s) === targetKey ? { ...s, penalty } : s))
  if (solve.id != null) {
    await db.timerSolves.update(solve.id, { penalty })
  }
}

async function deleteSolve(solve: SolveRecord) {
  const targetKey = solveRowKey(solve)
  solves.value = solves.value.filter((s) => solveRowKey(s) !== targetKey)
  allModeSolves.value = allModeSolves.value.filter((s) => solveRowKey(s) !== targetKey)
  if (solves.value.length === 0) {
    elapsedMs.value = 0
  }
  if (solve.id != null) {
    await db.timerSolves.delete(solve.id)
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
  allModeSolves.value = allModeSolves.value.filter((s) => s.cubeMode !== activeMode.value)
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
  window.addEventListener('pointerdown', handleDocumentPointerDown)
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
    if (!activeDateReel.value && selectedDateFilter.value === 'all') {
      reelDate.value = nowDate.value
    }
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
  window.removeEventListener('pointerdown', handleDocumentPointerDown)
})
</script>

<template>
  <div
    class="cb-scroll flex h-full flex-1 overflow-y-auto overflow-x-hidden lg:overflow-hidden lg:p-6"
    :class="isNarrowPhone ? 'px-3 pb-24 pt-2.5' : 'p-3.5 sm:p-5'"
  >
    <div
      class="mx-auto grid h-auto w-full max-w-6xl content-start lg:h-full lg:min-h-0 lg:content-stretch"
      :class="[
        activeTimerTab === 'timer' ? 'grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_360px]' : 'grid-cols-[minmax(0,1fr)]',
        isNarrowPhone ? 'gap-3' : 'gap-5'
      ]"
    >
      <!-- Left Column: Training Stage OR Full-Width Analytics Dashboard -->
      <div class="flex min-w-0 flex-col lg:min-h-0" :class="isNarrowPhone ? 'gap-2.5' : 'gap-4'">
        <!-- Header Bar with Prominent Year-Month-Day -->
        <div class="relative z-[70] flex flex-wrap items-center justify-between" :class="isNarrowPhone ? 'gap-2' : 'gap-3'">
          <div class="flex items-center" :class="isNarrowPhone ? 'gap-2' : 'gap-3'">
            <div
              class="cb-glass-chip flex shrink-0 items-center justify-center rounded-xl"
              :class="isNarrowPhone ? 'h-8 w-8' : 'h-10 w-10'"
              style="color: var(--accent)"
            >
              <Timer :class="isNarrowPhone ? 'h-4 w-4' : 'h-5 w-5'" />
            </div>
            <div>
              <div class="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <h1 class="font-bold leading-tight" :class="isNarrowPhone ? 'text-base' : 'text-lg'" style="color: var(--text-primary)">{{ t('timer.title') }}</h1>
                <div ref="headerReelWrapRef" class="relative z-50 inline-flex">
                  <span data-glass-host="" class="inline-flex">
                    <button
                      type="button"
                      data-testid="timer-date-header"
                      :aria-expanded="activeDateReel === 'header'"
                      class="cb-glass-action-btn relative inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium tabular-nums"
                      :style="{ color: activeDateReel === 'header' ? 'var(--text-primary)' : 'var(--text-secondary)' }"
                      :title="isEn ? 'Click to open 3D Liquid Glass Date Reel' : '点击打开 3D 液态玻璃日期滚轮'"
                      @click="toggleDateReel('header')"
                    >
                      <span
                        v-if="(activeDateReel === 'header' || selectedDateFilter !== 'all') && glassEnabled"
                        aria-hidden="true"
                        data-glass-highlight=""
                        class="cb-glass-active-tab pointer-events-none absolute -inset-[1px] rounded-full"
                      />
                      <Calendar class="relative z-20 h-3 w-3" style="color: var(--accent)" />
                      <span class="relative z-20">{{ todayHeaderText }}</span>
                      <ChevronDown
                        class="relative z-20 h-3 w-3 transition-transform duration-200"
                        :class="activeDateReel === 'header' ? 'rotate-180' : ''"
                        style="color: var(--text-muted)"
                      />
                    </button>
                  </span>

                  <Transition name="cb-modal">
                    <div
                      v-if="activeDateReel === 'header'"
                      :class="
                        isNarrowPhone
                          ? 'fixed inset-0 z-[80] flex items-center justify-center bg-black/32 px-4'
                          : 'absolute left-0 top-full z-[80] mt-2'
                      "
                      @click.self="activeDateReel = null"
                    >
                      <GlassDateReel
                        :model-value="reelDate"
                        :active-filter="selectedDateFilter"
                        :solve-count-on-date="solvesCountOnReelDate"
                        :total-solves="solves.length"
                        :glass-enabled="glassEnabled"
                        @update:model-value="handleReelDateUpdate"
                        @select-date-filter="handleReelDateFilter"
                        @close="activeDateReel = null"
                      />
                    </div>
                  </Transition>
                </div>
                <span
                  class="cb-glass-chip rounded-full px-2.5 py-0.5 text-[11px] font-medium tabular-nums"
                  style="color: var(--accent); border-color: color-mix(in srgb, var(--accent) 42%, transparent)"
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
              <p v-if="!isNarrowPhone" class="mt-0.5 text-xs" style="color: var(--text-muted)">
                {{ t('timer.subtitle') }}
              </p>
            </div>
          </div>

          <!-- Top Right Controls: Timer / Stats Tab Switcher + Cube Mode Selector -->
          <div class="flex flex-wrap items-center justify-between gap-2" :class="isNarrowPhone ? 'w-full' : ''">
            <!-- Timer vs Analytics Dashboard Liquid Glass Switcher -->
            <div
              role="radiogroup"
              aria-orientation="horizontal"
              :aria-label="isEn ? 'Timer View Mode' : '计时视图切换'"
              data-glass-host=""
              class="cb-segmented flex items-center gap-0.5"
              style="--cb-segmented-inactive-color: var(--text-muted)"
            >
              <GlassLens
                :value="activeTimerTab"
                orientation="horizontal"
                :disabled="!glassEnabled"
              />
              <button
                type="button"
                role="radio"
                :aria-checked="activeTimerTab === 'timer'"
                data-testid="timer-tab-timer"
                class="relative inline-flex cursor-pointer select-none items-center gap-1 rounded-[7px] px-2.5 py-1 text-xs font-medium transition-colors"
                :style="activeTimerTab === 'timer' ? { color: 'var(--text-primary)', fontWeight: 600 } : { color: 'var(--text-muted)' }"
                @click="activeTimerTab = 'timer'"
              >
                <span
                  v-if="activeTimerTab === 'timer'"
                  aria-hidden="true"
                  data-glass-highlight=""
                  class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-[7px]"
                />
                <Timer class="relative z-20 h-3.5 w-3.5" />
                <span class="relative z-20">{{ isEn ? 'Timer' : '计时台' }}</span>
              </button>
              <button
                type="button"
                role="radio"
                :aria-checked="activeTimerTab === 'stats'"
                data-testid="timer-tab-stats"
                class="relative inline-flex cursor-pointer select-none items-center gap-1 rounded-[7px] px-2.5 py-1 text-xs font-medium transition-colors"
                :style="activeTimerTab === 'stats' ? { color: 'var(--text-primary)', fontWeight: 600 } : { color: 'var(--text-muted)' }"
                @click="activeTimerTab = 'stats'"
              >
                <span
                  v-if="activeTimerTab === 'stats'"
                  aria-hidden="true"
                  data-glass-highlight=""
                  class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-[7px]"
                />
                <BarChart3 class="relative z-20 h-3.5 w-3.5" />
                <span class="relative z-20">{{ isEn ? 'Analytics' : '统计概览' }}</span>
              </button>
            </div>

            <!-- Mode Selector (shown on Timer stage) -->
            <div
              v-if="activeTimerTab === 'timer'"
              role="radiogroup"
              aria-orientation="horizontal"
              :aria-label="isEn ? 'Cube Mode' : '魔方阶数'"
              data-glass-host=""
              class="cb-segmented flex items-center gap-0.5"
              style="--cb-segmented-inactive-color: var(--text-muted)"
            >
              <GlassLens
                :value="activeMode"
                orientation="horizontal"
                :disabled="!glassEnabled"
              />
              <button
                v-for="m in ALL_MODES"
                :key="m"
                type="button"
                role="radio"
                :aria-checked="activeMode === m"
                class="relative cursor-pointer select-none rounded-[7px] py-1 text-xs font-medium transition-colors"
                :class="isNarrowPhone ? 'px-2.5' : 'px-3'"
                :style="activeMode === m ? { color: 'var(--text-primary)', fontWeight: 600 } : { color: 'var(--text-muted)' }"
                @click="switchTimerMode(m)"
              >
                <span
                  v-if="activeMode === m"
                  aria-hidden="true"
                  data-glass-highlight=""
                  class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-[7px]"
                />
                <span class="relative z-20">{{ isEn || isNarrowPhone ? MODE_SHORT_LABELS[m] : MODE_LABELS[m] }}</span>
              </button>
            </div>
          </div>
        </div>

        <!-- Full-Width Training Analytics Dashboard View -->
        <TimerStatsDashboard
          v-if="activeTimerTab === 'stats'"
          :solves="allModeSolves"
          :glass-enabled="glassEnabled"
        />

        <template v-else>
        <!-- Liquid Glass Scramble Card -->
        <section class="cb-glass-panel rounded-xl" :class="isNarrowPhone ? 'px-3 py-2.5' : 'px-4 py-3.5'">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-[11px] font-semibold uppercase tracking-wider" style="color: var(--text-muted)">
              {{ t('timer.scrambleLabel') }} ({{ isEn || isNarrowPhone ? MODE_SHORT_LABELS[activeMode] : MODE_LABELS[activeMode] }})
            </span>
            <div class="flex items-center gap-1.5">
              <button
                type="button"
                class="cb-glass-action-btn inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs"
                @click="copyScramble"
              >
                <Check v-if="copiedScramble" class="h-3.5 w-3.5 text-emerald-500" />
                <Copy v-else class="h-3.5 w-3.5" />
                <span>{{ copiedScramble ? t('common.copied') : t('common.copy') }}</span>
              </button>
              <button
                type="button"
                data-testid="timer-new-scramble-btn"
                class="cb-glass-action-btn inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs"
                @click="refreshScramble"
              >
                <RefreshCw class="h-3.5 w-3.5" />
                <span>{{ t('timer.newScramble') }}</span>
              </button>
            </div>
          </div>
          <p
            data-testid="timer-scramble"
            class="mt-2 select-all break-words text-center font-mono font-semibold leading-relaxed tracking-wider"
            :class="isNarrowPhone ? 'text-[15px]' : 'text-lg xl:text-xl'"
            style="color: var(--text-primary)"
          >
            {{ scramble }}
          </p>
        </section>

        <!-- Hero Interactive Liquid Glass Timer Pad (Fills Main Stage) -->
        <section
          data-testid="timer-pad"
          data-glass-host=""
          :data-state="timerState"
          class="cb-glass-stage flex touch-none select-none flex-col items-center justify-center rounded-2xl lg:flex-1"
          :class="[
            isNarrowPhone
              ? 'min-h-[250px] px-3 py-6'
              : isAndroidTouchMode
                ? 'min-h-[300px] px-4 py-8 sm:min-h-[340px] sm:px-8 sm:py-10'
                : 'min-h-[240px] px-4 py-8 sm:min-h-[260px] sm:px-8 sm:py-10',
            settings.timerMouseEnabled ? 'cursor-pointer' : 'cursor-default',
            pbFlashActive && timerState === 'idle' ? 'cb-pb-glow' : ''
          ]"
          @pointerdown="handlePadPointerDown"
          @pointermove="handlePadPointerMove"
          @pointerup="handlePadPointerUp"
          @pointercancel="handlePadPointerCancel"
          @pointerleave="handlePadPointerLeave"
          @touchmove.passive="handlePadTouchMove"
          @touchend="handlePadPointerLeave"
        >
          <!-- Real-Time Shallow-Water Ripple Glass Layer (Synced across Android & Linux Desktop) -->
          <div class="pointer-events-none absolute inset-0 z-0 overflow-hidden rounded-[16px]">
            <ModalWaterGlass
              ref="timerWaterGlassRef"
              :ambient-only="true"
              :is-dark="settings.themeMode === 'dark'"
              :accent-key="settings.accentTheme"
            />
          </div>

          <!-- Optical Edge Rim Layer (Transparent Center, Synced with Global clean / accent / wca Presets) -->
          <span
            v-if="glassEnabled"
            aria-hidden="true"
            data-glass-highlight=""
            class="cb-glass-stage-rim pointer-events-none absolute -inset-[1px] rounded-[16px]"
          />

          <!-- Inline Personal Best Celebration Pill -->
          <div
            v-if="pbFlashActive && timerState === 'idle'"
            data-testid="timer-pb-badge"
            class="relative z-10 mb-2 inline-flex items-center gap-1.5 rounded-full border border-amber-400/60 bg-amber-400/15 px-3 py-1 text-xs font-bold text-amber-500"
          >
            <Sparkles class="h-3.5 w-3.5" />
            <span>{{ isEn ? 'NEW PERSONAL BEST!' : '刷新个人最佳纪录 NEW PB!' }}</span>
            <span v-if="pbFlashDelta" class="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[11px] text-emerald-500">
              {{ pbFlashDelta }}
            </span>
          </div>

          <div
            data-testid="timer-display"
            class="relative z-10 font-mono text-6xl font-bold tracking-tight tabular-nums sm:text-7xl xl:text-[5.75rem]"
            :class="[
              timerState === 'holding' && holdProgress >= 75 ? 'cb-timer-tremble' : '',
              timerState === 'ready' ? 'cb-timer-ready-pop' : '',
              holdAbortFlash && timerState === 'idle' ? 'cb-timer-hold-abort' : ''
            ]"
            :style="{ color: pbFlashActive && timerState === 'idle' ? '#F59E0B' : displayColor }"
          >
            {{ displayText }}
          </div>

          <!-- Organic Elastic-Bulge Peristaltic Hold Charge Capsule (Synced across Android & Linux Desktop) -->
          <TimerChargeCapsule
            :state="timerState"
            :progress="holdProgress"
            :start-mode="settings.timerStartMode"
            :abort-flash="holdAbortFlash"
            :is-dark="settings.themeMode === 'dark'"
            :is-en="isEn"
            :hint-text="
              settings.timerStartMode === 'hold'
                ? isAndroidTouchMode
                  ? isEn
                    ? 'Hold 1.0s to charge'
                    : '长按此处 1.0s 蓄力起表'
                  : isEn
                    ? `Hold ${triggerKeyLabel} / click 1.0s`
                    : `长按「${triggerKeyLabel}」或此处 1.0s`
                : isAndroidTouchMode
                  ? isEn
                    ? 'Tap to start / stop'
                    : '轻触此处立即起停'
                  : isEn
                    ? `Press ${triggerKeyLabel} / click`
                    : `按「${triggerKeyLabel}」或点击起停`
            "
          />

          <!-- Latest Solve Quick Penalty Bar (Liquid Glass Segmented Pill) -->
          <div
            v-if="latestSolve && timerState === 'idle'"
            class="relative z-10 mt-5 flex flex-wrap items-center justify-center gap-2"
            @pointerdown.stop
            @pointerup.stop
          >
            <span class="font-mono text-[11px] tabular-nums" style="color: var(--text-muted)">
              {{ formatSolveDateTime(latestSolve.createdAt).fullStr }}
            </span>
            <span style="color: var(--border-strong)">·</span>
            <div
              role="radiogroup"
              aria-orientation="horizontal"
              :aria-label="isEn ? 'Latest Solve Penalty' : '最近成绩判罚'"
              data-glass-host=""
              class="cb-segmented flex items-center gap-0.5"
              style="--cb-segmented-inactive-color: var(--text-secondary)"
            >
              <GlassLens
                :value="latestSolve.penalty"
                orientation="horizontal"
                :disabled="!glassEnabled"
              />
              <button
                type="button"
                role="radio"
                :aria-checked="latestSolve.penalty === 'ok'"
                class="relative cursor-pointer select-none rounded-[7px] px-2.5 py-1 text-xs font-medium transition-colors"
                :style="latestSolve.penalty === 'ok' ? { color: 'var(--accent)', fontWeight: 600 } : { color: 'var(--text-secondary)' }"
                @click="setSolvePenalty(latestSolve, 'ok')"
              >
                <span
                  v-if="latestSolve.penalty === 'ok'"
                  aria-hidden="true"
                  data-glass-highlight=""
                  class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-[7px]"
                />
                <span class="relative z-20">OK</span>
              </button>
              <button
                type="button"
                role="radio"
                :aria-checked="latestSolve.penalty === '+2'"
                data-testid="timer-penalty-plus2"
                class="relative cursor-pointer select-none rounded-[7px] px-2.5 py-1 text-xs font-medium transition-colors"
                :style="latestSolve.penalty === '+2' ? { color: '#D97706', fontWeight: 600 } : { color: 'var(--text-secondary)' }"
                @click="setSolvePenalty(latestSolve, latestSolve.penalty === '+2' ? 'ok' : '+2')"
              >
                <span
                  v-if="latestSolve.penalty === '+2'"
                  aria-hidden="true"
                  data-glass-highlight=""
                  class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-[7px]"
                />
                <span class="relative z-20">+2</span>
              </button>
              <button
                type="button"
                role="radio"
                :aria-checked="latestSolve.penalty === 'DNF'"
                data-testid="timer-penalty-dnf"
                class="relative cursor-pointer select-none rounded-[7px] px-2.5 py-1 text-xs font-medium transition-colors"
                :style="latestSolve.penalty === 'DNF' ? { color: '#DC2626', fontWeight: 600 } : { color: 'var(--text-secondary)' }"
                @click="setSolvePenalty(latestSolve, latestSolve.penalty === 'DNF' ? 'ok' : 'DNF')"
              >
                <span
                  v-if="latestSolve.penalty === 'DNF'"
                  aria-hidden="true"
                  data-glass-highlight=""
                  class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-[7px]"
                />
                <span class="relative z-20">DNF</span>
              </button>
            </div>
            <button
              type="button"
              class="cb-glass-action-btn rounded-lg px-2 py-1 text-xs text-red-500 hover:border-red-500/60 hover:text-red-400"
              title="删除本次成绩"
              @click="deleteSolve(latestSolve)"
            >
              <Trash2 class="h-3.5 w-3.5" />
            </button>
          </div>
        </section>

        <!-- Compact Bottom Liquid Glass Keybinding & Trigger Mode Bar -->
        <section
          class="cb-glass-panel flex flex-wrap items-center gap-2.5 rounded-xl px-4 py-2.5"
          :class="isAndroidTouchMode ? 'justify-center' : 'justify-between'"
        >
          <div v-if="!isAndroidTouchMode" class="flex flex-wrap items-center gap-2">
            <div data-glass-host="" class="inline-flex">
              <button
                type="button"
                data-testid="timer-rebind-btn"
                class="cb-glass-action-btn relative inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium"
                :style="
                  isRecordingKey
                    ? { color: '#F59E0B', borderColor: 'rgba(245, 158, 11, 0.7)' }
                    : { color: 'var(--text-primary)' }
                "
                @click="isRecordingKey = !isRecordingKey"
              >
                <span
                  v-if="isRecordingKey && glassEnabled"
                  aria-hidden="true"
                  data-glass-highlight=""
                  class="cb-glass-active-tab pointer-events-none absolute -inset-[1px] rounded-lg"
                />
                <Keyboard class="relative z-20 h-3.5 w-3.5" />
                <span v-if="isRecordingKey" class="relative z-20">{{ isEn ? 'Press any key... (Esc to cancel)' : '请按下任意按键...（Esc 取消）' }}</span>
                <span v-else class="relative z-20">
                  {{ isEn ? 'Trigger:' : '触发键：' }}<strong>{{ triggerKeyLabel }}</strong> {{ isEn ? '(Rebind)' : '（修改）' }}
                </span>
              </button>
            </div>

            <button
              v-if="settings.timerTriggerKey !== 'Space'"
              type="button"
              class="cb-glass-action-btn inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs"
              @click="settings.setTimerTriggerKey('Space'); ui.notify(isEn ? 'Trigger key reset to Space' : '已恢复默认空格键触发', 'info', 1400)"
            >
              <RotateCcw class="h-3.5 w-3.5" />{{ isEn ? 'Reset Space' : '恢复空格' }}
            </button>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <div v-if="!isAndroidTouchMode" data-glass-host="" class="inline-flex">
              <button
                type="button"
                data-testid="timer-mouse-toggle"
                class="cb-glass-action-btn relative inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium"
                :style="
                  settings.timerMouseEnabled
                    ? { color: 'var(--text-primary)', fontWeight: 600 }
                    : { color: 'var(--text-muted)' }
                "
                @click="settings.setTimerMouseEnabled(!settings.timerMouseEnabled)"
              >
                <span
                  v-if="settings.timerMouseEnabled"
                  aria-hidden="true"
                  data-glass-highlight=""
                  class="cb-glass-active-tab pointer-events-none absolute -inset-[1px] rounded-lg"
                />
                <MousePointerClick class="relative z-20 h-3.5 w-3.5" :style="settings.timerMouseEnabled ? { color: 'var(--accent)' } : undefined" />
                <span class="relative z-20">{{ t('timer.mouseToggle') }}: {{ settings.timerMouseEnabled ? (isEn ? 'ON' : '开') : (isEn ? 'OFF' : '关') }}</span>
              </button>
            </div>

            <div
              role="radiogroup"
              aria-orientation="horizontal"
              :aria-label="isEn ? 'Timer Start Mode' : '计时器起表模式'"
              data-glass-host=""
              class="cb-segmented flex items-center gap-0.5"
              style="--cb-segmented-inactive-color: var(--text-muted)"
            >
              <GlassLens
                :value="settings.timerStartMode"
                orientation="horizontal"
                :disabled="!glassEnabled"
              />
              <button
                type="button"
                role="radio"
                :aria-checked="settings.timerStartMode === 'instant'"
                data-testid="timer-mode-instant"
                class="relative cursor-pointer select-none rounded-[7px] px-2.5 py-1 text-xs font-medium transition-colors"
                :style="settings.timerStartMode === 'instant' ? { color: 'var(--text-primary)', fontWeight: 600 } : { color: 'var(--text-muted)' }"
                @click="settings.setTimerStartMode('instant')"
              >
                <span
                  v-if="settings.timerStartMode === 'instant'"
                  aria-hidden="true"
                  data-glass-highlight=""
                  class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-[7px]"
                />
                <span class="relative z-20">{{ t('timer.instantMode') }}</span>
              </button>
              <button
                type="button"
                role="radio"
                :aria-checked="settings.timerStartMode === 'hold'"
                data-testid="timer-mode-hold"
                class="relative cursor-pointer select-none rounded-[7px] px-2.5 py-1 text-xs font-medium transition-colors"
                :style="settings.timerStartMode === 'hold' ? { color: 'var(--text-primary)', fontWeight: 600 } : { color: 'var(--text-muted)' }"
                title="长按 1.0 秒变绿后松手起表"
                @click="settings.setTimerStartMode('hold')"
              >
                <span
                  v-if="settings.timerStartMode === 'hold'"
                  aria-hidden="true"
                  data-glass-highlight=""
                  class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-[7px]"
                />
                <span class="relative z-20">{{ t('timer.holdMode') }}</span>
              </button>
            </div>
          </div>
        </section>
        </template>
      </div>

      <!-- Right Column: Liquid Glass WCA Stats + Full-Height Dated Solve History -->
      <aside v-if="activeTimerTab === 'timer'" class="flex min-w-0 flex-col gap-3 lg:min-h-0 lg:gap-4">
        <!-- 2x2 Liquid Glass Stats Grid (with Odometer Rolling Digits) -->
        <section class="grid grid-cols-2 gap-2.5">
          <div class="cb-glass-panel cb-glass-panel-interactive rounded-xl p-3.5">
            <div class="flex items-center gap-1 text-[11px]" style="color: var(--text-muted)">
              <Trophy class="h-3.5 w-3.5 text-amber-500" />{{ t('timer.best') }}
            </div>
            <div class="mt-1 font-mono text-xl font-bold tabular-nums" style="color: var(--text-primary)">
              <OdometerNumber :value="formatTimerMs(stats.best)" />
            </div>
          </div>
          <div class="cb-glass-panel cb-glass-panel-interactive rounded-xl p-3.5">
            <div class="text-[11px]" style="color: var(--text-muted)">{{ t('timer.mean') }} ({{ stats.count }})</div>
            <div class="mt-1 font-mono text-xl font-bold tabular-nums" style="color: var(--text-primary)">
              <OdometerNumber :value="formatTimerMs(stats.mean)" />
            </div>
          </div>
          <div class="cb-glass-panel cb-glass-panel-interactive rounded-xl p-3.5">
            <div class="text-[11px]" style="color: var(--text-muted)">{{ t('timer.ao5') }} {{ formatTimerMs(stats.bestAo5) }}</div>
            <div class="mt-1 font-mono text-xl font-bold tabular-nums" style="color: var(--accent)">
              <OdometerNumber :value="formatTimerMs(stats.ao5)" />
            </div>
          </div>
          <div class="cb-glass-panel cb-glass-panel-interactive rounded-xl p-3.5">
            <div class="text-[11px]" style="color: var(--text-muted)">{{ t('timer.ao12') }}</div>
            <div class="mt-1 font-mono text-xl font-bold tabular-nums" style="color: var(--text-primary)">
              <OdometerNumber :value="formatTimerMs(stats.ao12)" />
            </div>
          </div>
        </section>

        <!-- Liquid Glass Solve History with Year-Month-Day Timestamps & Sliding GlassLens Selection -->
        <section class="cb-glass-panel flex min-w-0 flex-col rounded-xl p-4 lg:min-h-0 lg:flex-1">
          <div class="flex items-center justify-between gap-2">
            <h2 class="text-sm font-semibold">{{ t('timer.history') }} ({{ filteredSolves.length }})</h2>
            <button
              v-if="solves.length > 0"
              type="button"
              class="cb-glass-action-btn inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] text-red-500 hover:border-red-500/60"
              @click="clearAllSolves"
            >
              <Trash2 class="h-3 w-3" />{{ t('common.clear') }}
            </button>
          </div>

          <!-- Date Filter Row (3D Liquid Glass Date Reel Trigger) -->
          <div ref="historyReelWrapRef" class="relative z-40 mt-2.5">
            <span data-glass-host="" class="block w-full">
              <button
                type="button"
                data-testid="timer-date-filter"
                :data-value="selectedDateFilter"
                :aria-expanded="activeDateReel === 'history'"
                class="cb-glass-action-btn relative flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 font-mono text-xs outline-none"
                style="color: var(--text-primary)"
                :title="isEn ? 'Click to open 3D Liquid Glass Date Reel' : '点击打开 3D 液态玻璃日期滚轮'"
                @click="toggleDateReel('history')"
              >
                <span
                  v-if="(activeDateReel === 'history' || selectedDateFilter !== 'all') && glassEnabled"
                  aria-hidden="true"
                  data-glass-highlight=""
                  class="cb-glass-active-tab pointer-events-none absolute -inset-[1px] rounded-lg"
                />
                <span class="relative z-20 inline-flex min-w-0 items-center gap-2 truncate">
                  <Calendar class="h-3.5 w-3.5 shrink-0" style="color: var(--accent)" />
                  <span class="truncate">{{ historyDateFilterLabel }}</span>
                </span>
                <ChevronDown
                  class="relative z-20 h-3.5 w-3.5 shrink-0 transition-transform duration-200"
                  :class="activeDateReel === 'history' ? 'rotate-180' : ''"
                  style="color: var(--text-muted)"
                />
              </button>
            </span>

            <Transition name="cb-modal">
              <div
                v-if="activeDateReel === 'history'"
                :class="
                  isNarrowPhone
                    ? 'fixed inset-0 z-[80] flex items-center justify-center bg-black/32 px-4'
                    : ['absolute right-0 z-[80]', historyReelOpenUp ? 'bottom-full mb-2' : 'top-full mt-2']
                "
                @click.self="activeDateReel = null"
              >
                <GlassDateReel
                  :model-value="reelDate"
                  :active-filter="selectedDateFilter"
                  :solve-count-on-date="solvesCountOnReelDate"
                  :total-solves="solves.length"
                  :glass-enabled="glassEnabled"
                  @update:model-value="handleReelDateUpdate"
                  @select-date-filter="handleReelDateFilter"
                  @close="activeDateReel = null"
                />
              </div>
            </Transition>
          </div>

          <div
            v-if="filteredSolves.length === 0"
            class="mt-3 flex flex-1 items-center justify-center rounded-lg border border-dashed p-6 text-center text-xs"
            style="border-color: color-mix(in srgb, var(--border-strong) 55%, transparent); color: var(--text-muted)"
          >
            {{ selectedDateFilter === 'all' ? t('timer.empty') : `${selectedDateFilter} — ${isEn ? 'No solves' : '暂无计时记录'}` }}
          </div>

          <div
            v-else
            class="cb-scroll mt-3 min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-1 py-1"
          >
            <div
              role="radiogroup"
              aria-orientation="vertical"
              :aria-label="t('timer.history')"
              data-glass-host=""
              class="relative space-y-2"
            >
              <GlassLens
                :value="activeSolveKey"
                orientation="grid"
                :layout-key="filteredSolves.length"
                :touch-hold-ms="280"
                :disabled="!glassEnabled"
              />
              <div
                v-for="(s, idx) in filteredSolves"
                :key="s.id ?? s.createdAt"
                role="radio"
                :aria-checked="activeSolveKey === solveRowKey(s)"
                data-testid="timer-solve-row"
                class="cb-glass-panel relative min-w-0 cursor-pointer select-none overflow-hidden rounded-lg px-3 py-2 text-xs"
                @click="selectedSolveKey = solveRowKey(s)"
              >
                <span
                  v-if="activeSolveKey === solveRowKey(s)"
                  aria-hidden="true"
                  data-glass-highlight=""
                  class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-lg"
                />
              <div class="relative z-20 flex items-center justify-between gap-2">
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
                    data-glass-no-drag=""
                    class="rounded px-1.5 py-0.5 text-[11px] font-medium hover:bg-black/5"
                    :style="s.penalty === '+2' ? { color: '#D97706', fontWeight: 700 } : { color: 'var(--text-muted)' }"
                    @click.stop="setSolvePenalty(s, s.penalty === '+2' ? 'ok' : '+2')"
                  >
                    +2
                  </button>
                  <button
                    type="button"
                    data-glass-no-drag=""
                    class="rounded px-1.5 py-0.5 text-[11px] font-medium hover:bg-black/5"
                    :style="s.penalty === 'DNF' ? { color: '#DC2626', fontWeight: 700 } : { color: 'var(--text-muted)' }"
                    @click.stop="setSolvePenalty(s, s.penalty === 'DNF' ? 'ok' : 'DNF')"
                  >
                    DNF
                  </button>
                  <button
                    type="button"
                    data-glass-no-drag=""
                    class="rounded p-1 text-red-500 hover:bg-red-500/10"
                    title="删除此记录"
                    @click.stop="deleteSolve(s)"
                  >
                    <Trash2 class="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div class="relative z-20 mt-1 flex items-center justify-between gap-2 text-[11px]" style="color: var(--text-muted)">
                <span class="shrink-0 font-mono tabular-nums">{{ formatSolveDateTime(s.createdAt).fullStr }}</span>
                <button
                  v-if="s.solution"
                  type="button"
                  data-glass-no-drag=""
                  class="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-semibold transition-colors"
                  style="background: var(--accent-soft); color: var(--accent)"
                  title="前往智能魔方工作台回放并导出复原视频"
                  @click.stop="openSolveInSmartCubeStudio(s)"
                >
                  <Film class="h-3 w-3" />
                  <span>{{ t('timer.replayExport') }}</span>
                </button>
              </div>
              <p class="relative z-20 mt-1 truncate font-mono text-[10.5px]" style="color: var(--text-muted)" :title="s.scramble">
                {{ s.scramble }}
              </p>
              <p
                v-if="s.solution"
                class="relative z-20 mt-0.5 truncate font-mono text-[10px]"
                style="color: var(--text-secondary)"
                :title="`还原步骤：${s.solution}`"
              >
                解法：{{ s.solution }}
              </p>
              </div>
            </div>
          </div>
        </section>
      </aside>
    </div>
  </div>
</template>
