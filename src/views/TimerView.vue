<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  Check,
  Copy,
  Keyboard,
  MousePointerClick,
  RefreshCw,
  RotateCcw,
  Timer,
  Trash2,
  Trophy
} from 'lucide-vue-next'
import { ALL_MODES, MODE_LABELS } from '@/config/cubeModes'
import {
  computeTimerStats,
  formatKeyBindingLabel,
  formatTimerMs,
  generateScramble
} from '@/core/cubeTimer'
import { db } from '@/db'
import { useCubeModeStore } from '@/stores/cubeModeStore'
import { useSettingStore } from '@/stores/settingStore'
import { useUiStore } from '@/stores/uiStore'
import type { CubeMode, SolvePenalty, SolveRecord } from '@/types/domain'

type TimerState = 'idle' | 'holding' | 'ready' | 'running'

const HOLD_THRESHOLD_MS = 300
const POST_STOP_GUARD_MS = 200

const modeStore = useCubeModeStore()
const settings = useSettingStore()
const ui = useUiStore()

const activeMode = ref<CubeMode>(modeStore.currentMode)
const scramble = ref<string>(generateScramble(activeMode.value))
const copiedScramble = ref(false)
const solves = ref<SolveRecord[]>([])

const timerState = ref<TimerState>('idle')
const elapsedMs = ref<number>(0)
const isRecordingKey = ref<boolean>(false)

let startTimestamp = 0
let lastStopTimestamp = 0
let rafId: number | null = null
let holdTimeoutId: ReturnType<typeof setTimeout> | null = null
let activeHoldSource: 'key' | 'mouse' | null = null

const stats = computed(() => computeTimerStats(solves.value))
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

async function stopRunningAndSave() {
  stopRaf()
  const finalMs = Math.max(10, Math.round(performance.now() - startTimestamp))
  elapsedMs.value = finalMs
  timerState.value = 'idle'
  lastStopTimestamp = performance.now()

  const rec: SolveRecord = {
    cubeMode: activeMode.value,
    timeMs: finalMs,
    penalty: 'ok',
    scramble: scramble.value,
    createdAt: new Date().toISOString()
  }
  refreshScramble()
  solves.value = [rec, ...solves.value]
  const id = await db.timerSolves.add({ ...rec })
  solves.value = solves.value.map((s) => (s === rec ? { ...rec, id } : s))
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

  // WCA hold-to-ready mode (300ms amber -> green -> release to start)
  if (timerState.value !== 'idle') return
  timerState.value = 'holding'
  activeHoldSource = source
  holdTimeoutId = setTimeout(() => {
    holdTimeoutId = null
    if (timerState.value === 'holding' && activeHoldSource === source) {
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

  // While running, pressing the configured key (or Escape to cancel) stops cleanly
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

  // Blur any focused button so Space never accidentally clicks toolbar buttons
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
  ui.notify('已清空当前阶数计时记录', 'info')
}

function switchTimerMode(mode: CubeMode) {
  if (timerState.value === 'running') return
  activeMode.value = mode
  modeStore.setMode(mode)
  elapsedMs.value = 0
  refreshScramble()
  void loadSolves()
}

watch(
  () => modeStore.currentMode,
  (m) => {
    if (m !== activeMode.value && timerState.value !== 'running') {
      activeMode.value = m
      elapsedMs.value = 0
      refreshScramble()
      void loadSolves()
    }
  }
)

onMounted(() => {
  window.addEventListener('keydown', handleWindowKeyDown)
  window.addEventListener('keyup', handleWindowKeyUp)
  void loadSolves()
})

onBeforeUnmount(() => {
  stopRaf()
  clearHoldTimer()
  window.removeEventListener('keydown', handleWindowKeyDown)
  window.removeEventListener('keyup', handleWindowKeyUp)
})
</script>

<template>
  <div class="cb-scroll flex h-full flex-1 flex-col overflow-y-auto p-6">
    <div class="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-5">
      <!-- Top Header & Controls -->
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-3">
          <div
            class="flex h-10 w-10 items-center justify-center rounded-xl"
            style="background: var(--accent-soft); color: var(--accent)"
          >
            <Timer class="h-5 w-5" />
          </div>
          <div>
            <h1 class="text-lg font-bold" style="color: var(--text-primary)">魔方训练计时器</h1>
            <p class="text-xs" style="color: var(--text-muted)">
              支持键盘快捷键与鼠标启停、自动生成标准打乱并本地统计 Ao5 / Ao12 成绩
            </p>
          </div>
        </div>

        <!-- Mode Selector -->
        <div class="flex items-center gap-1 rounded-lg border p-1" style="background: var(--bg-surface-muted); border-color: var(--border-subtle)">
          <button
            v-for="m in ALL_MODES"
            :key="m"
            type="button"
            class="rounded-md px-3 py-1 text-xs font-semibold transition-colors"
            :class="activeMode === m ? 'cb-glass-active-tab' : ''"
            :style="activeMode === m ? undefined : { color: 'var(--text-muted)' }"
            @click="switchTimerMode(m)"
          >
            {{ MODE_LABELS[m] }}
          </button>
        </div>
      </div>

      <!-- Scramble Card -->
      <section class="cb-surface rounded-xl p-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-xs font-semibold uppercase tracking-wider" style="color: var(--text-muted)">
            随机打乱公式（{{ MODE_LABELS[activeMode] }}）
          </span>
          <div class="flex items-center gap-1.5">
            <button
              type="button"
              class="cb-btn-ghost inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs"
              @click="copyScramble"
            >
              <Check v-if="copiedScramble" class="h-3.5 w-3.5 text-emerald-500" />
              <Copy v-else class="h-3.5 w-3.5" />
              <span>{{ copiedScramble ? '已复制' : '复制' }}</span>
            </button>
            <button
              type="button"
              data-testid="timer-new-scramble-btn"
              class="cb-btn-ghost inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs"
              @click="refreshScramble"
            >
              <RefreshCw class="h-3.5 w-3.5" />
              <span>换一条打乱</span>
            </button>
          </div>
        </div>
        <p
          data-testid="timer-scramble"
          class="mt-2.5 select-all break-words text-center font-mono text-lg font-semibold tracking-wider md:text-xl"
          style="color: var(--text-primary)"
        >
          {{ scramble }}
        </p>
      </section>

      <!-- Keybinding & Trigger Mode Bar -->
      <section class="cb-surface flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3">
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
            <span v-if="isRecordingKey">请按下任意按键设为触发键...（Esc 取消）</span>
            <span v-else>触发按键：<strong>{{ triggerKeyLabel }}</strong>（点击修改）</span>
          </button>

          <button
            v-if="settings.timerTriggerKey !== 'Space'"
            type="button"
            class="cb-btn-ghost inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs"
            @click="settings.setTimerTriggerKey('Space'); ui.notify('已恢复默认空格键触发', 'info', 1400)"
          >
            <RotateCcw class="h-3.5 w-3.5" />恢复空格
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
            <span>鼠标点击启停：{{ settings.timerMouseEnabled ? '开' : '关' }}</span>
          </button>

          <div class="flex items-center gap-0.5 rounded-lg border p-0.5" style="background: var(--bg-surface-muted); border-color: var(--border-subtle)">
            <button
              type="button"
              data-testid="timer-mode-instant"
              class="rounded-md px-2.5 py-1 text-xs font-medium transition-colors"
              :class="settings.timerStartMode === 'instant' ? 'cb-glass-active-tab' : ''"
              :style="settings.timerStartMode === 'instant' ? undefined : { color: 'var(--text-muted)' }"
              @click="settings.setTimerStartMode('instant')"
            >
              轻按即启停
            </button>
            <button
              type="button"
              data-testid="timer-mode-hold"
              class="rounded-md px-2.5 py-1 text-xs font-medium transition-colors"
              :class="settings.timerStartMode === 'hold' ? 'cb-glass-active-tab' : ''"
              :style="settings.timerStartMode === 'hold' ? undefined : { color: 'var(--text-muted)' }"
              title="WCA 标准：长按 0.3 秒变绿后松手起表"
              @click="settings.setTimerStartMode('hold')"
            >
              WCA 长按蓄力
            </button>
          </div>
        </div>
      </section>

      <!-- Main Timer Pad -->
      <section
        data-testid="timer-pad"
        :data-state="timerState"
        class="cb-surface flex min-h-[240px] select-none flex-col items-center justify-center rounded-2xl px-6 py-10 transition-colors"
        :class="settings.timerMouseEnabled ? 'cursor-pointer' : 'cursor-default'"
        :style="{
          borderColor:
            timerState === 'ready'
              ? '#10B981'
              : timerState === 'holding'
                ? '#F59E0B'
                : timerState === 'running'
                  ? 'var(--accent)'
                  : undefined
        }"
        @pointerdown="handlePadPointerDown"
        @pointerup="handlePadPointerUp"
        @pointercancel="handlePadPointerCancel"
      >
        <div
          data-testid="timer-display"
          class="font-mono text-7xl font-bold tracking-tight tabular-nums sm:text-8xl"
          :style="{ color: displayColor }"
        >
          {{ displayText }}
        </div>

        <p class="mt-4 text-xs font-medium" style="color: var(--text-muted)">
          <template v-if="timerState === 'running'">
            计时进行中 · 再按「{{ triggerKeyLabel }}」{{ settings.timerMouseEnabled ? '或点击此处' : '' }}停止（Esc 取消）
          </template>
          <template v-else-if="timerState === 'holding'">
            继续按住蓄力中，变绿后松手开始计时...
          </template>
          <template v-else-if="timerState === 'ready'">
            已就绪！松开即可开始计时
          </template>
          <template v-else-if="settings.timerStartMode === 'hold'">
            长按「{{ triggerKeyLabel }}」{{ settings.timerMouseEnabled ? '或按住此处' : '' }} 0.3 秒变绿，松手开始计时
          </template>
          <template v-else>
            按「{{ triggerKeyLabel }}」{{ settings.timerMouseEnabled ? '或点击此处' : '' }}立即开始 / 停止计时
          </template>
        </p>

        <!-- Latest Solve Quick Penalty Bar -->
        <div
          v-if="latestSolve && timerState === 'idle'"
          class="mt-5 flex items-center gap-2"
          @pointerdown.stop
          @pointerup.stop
        >
          <span class="text-[11px]" style="color: var(--text-muted)">本次标记：</span>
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

      <!-- Stats Summary Grid -->
      <section class="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div class="cb-surface rounded-xl p-3.5">
          <div class="flex items-center gap-1.5 text-[11px]" style="color: var(--text-muted)">
            <Trophy class="h-3.5 w-3.5 text-amber-500" />最佳单次 (Best)
          </div>
          <div class="mt-1.5 font-mono text-2xl font-bold tabular-nums" style="color: var(--text-primary)">
            {{ formatTimerMs(stats.best) }}
          </div>
        </div>
        <div class="cb-surface rounded-xl p-3.5">
          <div class="text-[11px]" style="color: var(--text-muted)">总平均 (Mean · {{ stats.count }} 次)</div>
          <div class="mt-1.5 font-mono text-2xl font-bold tabular-nums" style="color: var(--text-primary)">
            {{ formatTimerMs(stats.mean) }}
          </div>
        </div>
        <div class="cb-surface rounded-xl p-3.5">
          <div class="text-[11px]" style="color: var(--text-muted)">当前 Ao5（最佳 {{ formatTimerMs(stats.bestAo5) }}）</div>
          <div class="mt-1.5 font-mono text-2xl font-bold tabular-nums" style="color: var(--accent)">
            {{ formatTimerMs(stats.ao5) }}
          </div>
        </div>
        <div class="cb-surface rounded-xl p-3.5">
          <div class="text-[11px]" style="color: var(--text-muted)">当前 Ao12（去头尾）</div>
          <div class="mt-1.5 font-mono text-2xl font-bold tabular-nums" style="color: var(--text-primary)">
            {{ formatTimerMs(stats.ao12) }}
          </div>
        </div>
      </section>

      <!-- Solve History List -->
      <section class="cb-surface rounded-xl p-4">
        <div class="flex items-center justify-between">
          <h2 class="text-sm font-semibold">历史成绩记录（{{ solves.length }}）</h2>
          <button
            v-if="solves.length > 0"
            type="button"
            class="inline-flex items-center gap-1 rounded-lg border border-red-500/35 px-2.5 py-1 text-xs text-red-500 hover:bg-red-500/10"
            @click="clearAllSolves"
          >
            <Trash2 class="h-3.5 w-3.5" />清空当前阶数
          </button>
        </div>

        <div v-if="solves.length === 0" class="mt-3 rounded-lg border border-dashed py-8 text-center text-xs" style="color: var(--text-muted)">
          还没有计时记录。按「{{ triggerKeyLabel }}」{{ settings.timerMouseEnabled ? '或点击上方计时面板' : '' }}开始第一次复原计时！
        </div>

        <div v-else class="cb-scroll mt-3 max-h-64 space-y-1.5 overflow-y-auto pr-1">
          <div
            v-for="(s, idx) in solves"
            :key="s.id ?? s.createdAt"
            data-testid="timer-solve-row"
            class="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-xs"
            style="background: var(--bg-surface-muted); border-color: var(--border-subtle)"
          >
            <div class="flex min-w-0 items-center gap-3">
              <span class="w-7 shrink-0 font-mono text-[11px] tabular-nums" style="color: var(--text-muted)">
                #{{ solves.length - idx }}
              </span>
              <span
                class="w-20 shrink-0 font-mono text-sm font-bold tabular-nums"
                :style="{ color: s.penalty === 'DNF' ? '#DC2626' : s.penalty === '+2' ? '#D97706' : 'var(--text-primary)' }"
              >
                {{ formatTimerMs(s.timeMs, s.penalty) }}
              </span>
              <span class="truncate font-mono text-[11px]" style="color: var(--text-muted)">
                {{ s.scramble }}
              </span>
            </div>

            <div class="flex shrink-0 items-center gap-1">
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
        </div>
      </section>
    </div>
  </div>
</template>
