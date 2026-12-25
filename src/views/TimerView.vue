<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, toRaw, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  BarChart3,
  Calendar,
  ChevronDown,
  ChevronRight,
  Cpu,
  Film,
  History,
  Keyboard,
  MousePointerClick,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Timer,
  Trash2,
  Trophy,
  X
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
import OdometerNumber from '@/components/common/OdometerNumber.vue'
import TimerChargeCapsule from '@/components/timer/TimerChargeCapsule.vue'
import TimerStatsDashboard from '@/components/timer/TimerStatsDashboard.vue'
import TimerWaterTankCanvas from '@/components/timer/TimerWaterTankCanvas.vue'
import { useUiStore } from '@/stores/uiStore'
import { triggerMobileHaptic, useViewportLayout } from '@/utils/mobileEnv'
import type { CubeMode, SolvePenalty, SolveRecord } from '@/types/domain'

type TimerState = 'idle' | 'ready' | 'running'

const POST_STOP_GUARD_MS = 220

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
const solves = ref<SolveRecord[]>([])
const allModeSolves = ref<SolveRecord[]>([])
const nowDate = ref<Date>(new Date())
const reelDate = ref<Date>(new Date())
const activeDateReel = ref<'header' | null>(null)
const headerReelWrapRef = ref<HTMLElement | null>(null)
const timerPadRef = ref<HTMLElement | null>(null)
const timerWaterGlassRef = ref<InstanceType<typeof TimerWaterTankCanvas> | null>(null)
const selectedDateFilter = ref<string>('all') // 'all' | 'YYYY-MM-DD'
const selectedSolveKey = ref<string | null>(null)
const glassEnabled = computed(() => true)

const timerState = ref<TimerState>('idle')
const elapsedMs = ref<number>(0)
const justLaunched = ref<boolean>(false)
let launchPopTimer: ReturnType<typeof setTimeout> | null = null
const isRecordingKey = ref<boolean>(false)
const pbFlashActive = ref<boolean>(false)
const pbFlashDelta = ref<string>('')

let startTimestamp = 0
let lastStopTimestamp = 0
let rafId: number | null = null
let pbFlashTimeoutId: ReturnType<typeof setTimeout> | null = null
let dateIntervalId: ReturnType<typeof setInterval> | null = null
let activeHoldSource: 'key' | 'mouse' | null = null
let activePointerId: number | null = null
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

function toggleDateReel(source: 'header') {
  activeDateReel.value = activeDateReel.value === source ? null : source
}

function handleReelDateUpdate(next: Date) {
  reelDate.value = next
}

function handleReelDateFilter(dateKey: string) {
  selectedDateFilter.value = dateKey
}

function handleDocumentPointerDown(e: PointerEvent) {
  if (!activeDateReel.value) return
  if (e.target instanceof Node && headerReelWrapRef.value?.contains(e.target)) {
    return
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

// Daily training water tank fill ratio (0.28 resting -> 0.84 full at 10+ solves today)
const timerWaterFillRatio = computed(() =>
  Math.min(0.84, 0.28 + Math.min(todayCount.value, 10) * 0.056)
)
const showTimerWaterDuck = computed(() => todayCount.value >= 5 || pbFlashActive.value)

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
  if (timerState.value === 'ready') {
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
  if (timerState.value === 'ready') return settings.themeMode === 'dark' ? '#34D399' : '#065F46'
  if (timerState.value === 'running') {
    return settings.themeMode === 'dark' || timerWaterFillRatio.value >= 0.48 ? '#FFFFFF' : '#16131B'
  }
  return settings.themeMode === 'dark' || timerWaterFillRatio.value >= 0.52 ? '#FFFFFF' : '#18131A'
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

function stopRaf() {
  if (rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(rafId)
    rafId = null
  }
}

function startRunning() {
  activeHoldSource = null
  timerState.value = 'running'
  justLaunched.value = true
  if (launchPopTimer !== null) clearTimeout(launchPopTimer)
  launchPopTimer = setTimeout(() => {
    justLaunched.value = false
    launchPopTimer = null
  }, 280)
  void triggerMobileHaptic('medium')
  timerWaterGlassRef.value?.triggerRipple(0.5, 0.5, 1.16, 4.8)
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
  timerWaterGlassRef.value?.triggerPour(920)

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
  ui.closeTimerHistory()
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

  if (timerState.value !== 'idle') return
  timerState.value = 'ready'
  activeHoldSource = source
  void triggerMobileHaptic('light')
  if (source === 'key') {
    timerWaterGlassRef.value?.triggerRipple(0.5, 0.56, 0.92, 4.3)
  }
}

function finishTriggerUp(source: 'key' | 'mouse') {
  if (activeHoldSource !== source) return
  activeHoldSource = null

  if (timerState.value === 'ready') {
    startRunning()
  }
}

function handleWindowBlur() {
  if (timerState.value === 'ready') {
    activeHoldSource = null
    timerState.value = 'idle'
  }
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

function handleWindowKeyDown(e: KeyboardEvent) {
  if (ui.searchOpen || ui.confirmState.visible || ui.timerHistoryOpen) return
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

function isPointInsidePad(clientX: number, clientY: number): boolean {
  const el = timerPadRef.value
  if (!el) return true
  const rect = el.getBoundingClientRect()
  if (rect.width < 2 || rect.height < 2) return true
  return (
    clientX >= rect.left &&
    clientX <= rect.right &&
    clientY >= rect.top &&
    clientY <= rect.bottom
  )
}

function cancelReadyHold() {
  if (activeHoldSource === 'mouse' && timerState.value === 'ready') {
    activeHoldSource = null
    activePointerId = null
    timerState.value = 'idle'
    timerWaterGlassRef.value?.resetTrail()
    void triggerMobileHaptic('light')
  }
}

function handlePadPointerDown(e: PointerEvent) {
  if (e.button === 0 || e.pointerType !== 'mouse') {
    timerWaterGlassRef.value?.handleTrail(e.clientX, e.clientY, true, false)
  }
  if (!settings.timerMouseEnabled || isRecordingKey.value) return
  if (e.button !== 0) return
  e.preventDefault()
  activePointerId = e.pointerId
  beginTriggerDown('mouse')
}

function handlePadPointerMove(e: PointerEvent) {
  if (
    activeHoldSource === 'mouse' &&
    timerState.value === 'ready' &&
    (activePointerId === null || e.pointerId === activePointerId) &&
    !isPointInsidePad(e.clientX, e.clientY)
  ) {
    cancelReadyHold()
    return
  }
  const isMouseHover = e.pointerType === 'mouse' && e.buttons === 0
  timerWaterGlassRef.value?.handleTrail(e.clientX, e.clientY, false, isMouseHover)
}

function handlePadTouchMove(e: TouchEvent) {
  if (e.touches.length === 0) return
  const t = e.touches[0]
  if (activeHoldSource === 'mouse' && timerState.value === 'ready' && !isPointInsidePad(t.clientX, t.clientY)) {
    cancelReadyHold()
    return
  }
  timerWaterGlassRef.value?.handleTrail(t.clientX, t.clientY, false, false)
}

function handlePadPointerUp(e: PointerEvent) {
  timerWaterGlassRef.value?.resetTrail()
  if (!settings.timerMouseEnabled || isRecordingKey.value) return
  if (e.button !== 0) return
  if (activeHoldSource === 'mouse' && timerState.value === 'ready') {
    if (activePointerId !== null && e.pointerId !== activePointerId) return
    if (!isPointInsidePad(e.clientX, e.clientY)) {
      cancelReadyHold()
      return
    }
  }
  activePointerId = null
  finishTriggerUp('mouse')
}

function handlePadPointerCancel() {
  timerWaterGlassRef.value?.resetTrail()
  cancelReadyHold()
}

function handlePadPointerLeave() {
  timerWaterGlassRef.value?.resetTrail()
  cancelReadyHold()
}

function handleWindowPointerUp(e: PointerEvent) {
  if (activeHoldSource !== 'mouse' || timerState.value !== 'ready') return
  if (activePointerId !== null && e.pointerId !== activePointerId) return
  cancelReadyHold()
}

function handleWindowPointerCancel() {
  cancelReadyHold()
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
  timerWaterGlassRef.value?.triggerDrain()
  ui.notify('已清空当前阶数计时记录', 'info')
}

function switchTimerMode(mode: CubeMode) {
  if (timerState.value === 'running') return
  if (isAndroidTouchMode.value) {
    void triggerMobileHaptic('light')
  }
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
  window.addEventListener('blur', handleWindowBlur)
  window.addEventListener('pointerdown', handleDocumentPointerDown)
  window.addEventListener('pointerup', handleWindowPointerUp)
  window.addEventListener('pointercancel', handleWindowPointerCancel)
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
  ui.closeTimerHistory()
  stopRaf()
  activeHoldSource = null
  activePointerId = null
  if (launchPopTimer !== null) {
    clearTimeout(launchPopTimer)
    launchPopTimer = null
  }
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
  window.removeEventListener('blur', handleWindowBlur)
  window.removeEventListener('pointerdown', handleDocumentPointerDown)
  window.removeEventListener('pointerup', handleWindowPointerUp)
  window.removeEventListener('pointercancel', handleWindowPointerCancel)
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
                      :data-value="selectedDateFilter"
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
                class="relative inline-flex cursor-pointer select-none items-center gap-1 rounded-[7px] px-2.5 text-xs font-medium transition-colors"
                :class="isNarrowPhone ? 'min-h-[32px] py-1.5' : 'py-1'"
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
                class="relative inline-flex cursor-pointer select-none items-center gap-1 rounded-[7px] px-2.5 text-xs font-medium transition-colors"
                :class="isNarrowPhone ? 'min-h-[32px] py-1.5' : 'py-1'"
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
                :data-testid="`timer-mode-${m}`"
                class="relative cursor-pointer select-none rounded-[7px] text-xs font-medium transition-colors"
                :class="isNarrowPhone ? 'min-h-[32px] px-3 py-1.5' : 'px-3 py-1'"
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
            class="mt-2 select-none break-words text-center font-mono font-semibold leading-relaxed tracking-wider"
            :class="isNarrowPhone ? 'text-[15px]' : 'text-lg xl:text-xl'"
            style="color: var(--text-primary)"
          >
            {{ scramble }}
          </p>
        </section>

        <!-- Hero Interactive Liquid Glass Timer Pad (Fills Main Stage) -->
        <section
          ref="timerPadRef"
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
        >
          <!-- Pixel-Dithered Shallow-Water Physics Tank Background (Synced across Android & Linux Desktop) -->
          <div class="pointer-events-none absolute inset-0 z-0 overflow-hidden rounded-[16px]">
            <TimerWaterTankCanvas
              ref="timerWaterGlassRef"
              :fill-ratio="timerWaterFillRatio"
              :timer-state="timerState"
              :show-duck="showTimerWaterDuck"
              :is-dark="settings.themeMode === 'dark'"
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
            class="relative z-10 font-mono text-6xl font-bold tracking-tight tabular-nums transition-colors duration-150 sm:text-7xl xl:text-[5.75rem]"
            :class="[
              timerState === 'ready' ? 'cb-timer-armed-breathe' : '',
              justLaunched && timerState === 'running' ? 'cb-timer-launch-pop' : ''
            ]"
            :style="{
              color: pbFlashActive && timerState === 'idle' ? '#FEF08A' : displayColor,
              textShadow:
                settings.themeMode === 'dark' || timerWaterFillRatio >= 0.48
                  ? '0 3px 16px rgba(6, 36, 46, 0.45)'
                  : '0 2px 12px rgba(255, 255, 255, 0.24)'
            }"
          >
            {{ displayText }}
          </div>

          <!-- Organic Elastic Press-and-Release Timer Capsule (Synced across Android & Linux Desktop) -->
          <TimerChargeCapsule
            :state="timerState"
            :is-dark="settings.themeMode === 'dark'"
            :is-en="isEn"
            :hint-text="
              isAndroidTouchMode
                ? isEn
                  ? 'Hold to ready, release to start'
                  : '按住准备，松手开始计时'
                : isEn
                  ? `Hold ${triggerKeyLabel} / pad, release to start`
                  : `按住「${triggerKeyLabel}」或此处，松手起表`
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

        <!-- Compact Desktop Liquid Glass Keybinding & Mouse Trigger Bar -->
        <section
          v-if="!isAndroidTouchMode"
          class="cb-glass-panel flex flex-wrap items-center justify-between gap-2.5 rounded-xl px-4 py-2.5"
        >
          <div class="flex flex-wrap items-center gap-2">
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
            <div data-glass-host="" class="inline-flex">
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

        <!-- Independent Solve History Trigger Button (opens Secondary Modal) -->
        <button
          type="button"
          data-testid="timer-history-open-btn"
          class="cb-glass-panel cb-glass-panel-interactive flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-4 py-3 text-left transition-transform active:scale-[0.985]"
          @click="ui.openTimerHistory()"
        >
          <div class="flex min-w-0 items-center gap-2.5">
            <div
              class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
              style="background: var(--accent-soft); color: var(--accent)"
            >
              <History class="h-4 w-4" />
            </div>
            <div class="min-w-0">
              <div class="flex items-center gap-2">
                <span class="text-sm font-semibold" style="color: var(--text-primary)">
                  {{ t('timer.history') }}
                </span>
                <span
                  class="rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums"
                  style="background: var(--bg-surface-muted); color: var(--accent)"
                >
                  {{ filteredSolves.length }}
                </span>
              </div>
              <div class="mt-0.5 truncate text-[11px]" style="color: var(--text-muted)">
                <template v-if="filteredSolves.length > 0">
                  {{ isEn ? 'Latest:' : '最近一次：' }}
                  <span class="font-mono font-semibold tabular-nums" style="color: var(--text-secondary)">
                    {{ formatTimerMs(filteredSolves[0].timeMs, filteredSolves[0].penalty) }}
                  </span>
                </template>
                <template v-else>
                  {{ isEn ? 'Tap to view solve records' : '点击以二级弹窗查看历史计时记录' }}
                </template>
              </div>
            </div>
          </div>

          <div class="flex shrink-0 items-center gap-1 text-xs font-medium" style="color: var(--text-muted)">
            <span>{{ isEn ? 'View' : '查看' }}</span>
            <ChevronRight class="h-4 w-4" />
          </div>
        </button>
      </aside>
    </div>

    <!-- Solve History Secondary Modal -->
    <Teleport to="body">
      <Transition name="cb-about-modal">
        <div
          v-if="ui.timerHistoryOpen"
          data-testid="timer-history-modal"
          class="fixed inset-0 z-[120] flex items-center justify-center bg-black/52 px-3 py-5 sm:px-6"
          style="
            padding-top: max(1.25rem, calc(var(--cb-safe-top, env(safe-area-inset-top, 0px)) + 0.65rem));
            padding-bottom: max(1.25rem, calc(var(--cb-safe-bottom, env(safe-area-inset-bottom, 0px)) + 0.65rem));
          "
          @click.self="ui.closeTimerHistory()"
        >
          <div
            class="cb-glass-modal flex max-h-[82dvh] w-full max-w-lg flex-col overflow-hidden rounded-[22px] border shadow-2xl"
            style="background: var(--bg-surface); border-color: var(--border-subtle)"
          >
            <!-- Modal Header -->
            <div
              class="flex shrink-0 items-center justify-between gap-2 border-b px-4 py-3.5"
              style="border-color: var(--border-subtle)"
            >
              <div class="flex min-w-0 items-center gap-2">
                <History class="h-4 w-4 shrink-0" style="color: var(--accent)" />
                <h2 class="truncate text-sm font-semibold" style="color: var(--text-primary)">
                  {{ t('timer.history') }} ({{ filteredSolves.length }})
                </h2>
                <span
                  class="shrink-0 rounded-full px-2 py-0.5 font-mono text-[10.5px] font-semibold"
                  style="background: var(--bg-surface-muted); color: var(--text-muted)"
                >
                  {{ MODE_SHORT_LABELS[activeMode] }}
                </span>
              </div>
              <div class="flex shrink-0 items-center gap-1.5">
                <button
                  v-if="solves.length > 0"
                  type="button"
                  data-testid="timer-history-clear-btn"
                  class="cb-glass-action-btn inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium text-red-500 hover:border-red-500/60"
                  @click="clearAllSolves"
                >
                  <Trash2 class="h-3 w-3" />{{ t('common.clear') }}
                </button>
                <button
                  type="button"
                  data-testid="timer-history-close-btn"
                  :aria-label="t('common.close')"
                  class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border transition-colors hover:bg-black/5 dark:hover:bg-white/10"
                  style="border-color: var(--border-subtle); color: var(--text-secondary)"
                  @click="ui.closeTimerHistory()"
                >
                  <X class="h-4 w-4" />
                </button>
              </div>
            </div>

            <!-- Modal Body -->
            <div class="cb-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-4">
              <div
                v-if="filteredSolves.length === 0"
                class="flex min-h-[180px] items-center justify-center rounded-xl border border-dashed p-6 text-center text-xs"
                style="border-color: color-mix(in srgb, var(--border-strong) 55%, transparent); color: var(--text-muted)"
              >
                {{ selectedDateFilter === 'all' ? t('timer.empty') : `${selectedDateFilter} — ${isEn ? 'No solves' : '暂无计时记录'}` }}
              </div>

              <div
                v-else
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
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>
