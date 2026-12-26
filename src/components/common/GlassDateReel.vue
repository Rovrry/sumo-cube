<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight, Sparkles } from 'lucide-vue-next'
import { useI18n } from '@/i18n'
import { formatTimerMs, getLocalDateKey } from '@/core/cubeTimer'
import { playWheelTickSound, unlockAudioContext } from '@/core/petSoundEngine'
import { isAndroidNative, triggerMobileHaptic, useViewportLayout } from '@/utils/mobileEnv'

export interface DateSolveDaySummary {
  count: number
  bestMs: number | null
}

interface SheetSnapshot {
  monthLabel: string
  weekdaySub: string
  dayNum: string
  hasSolves: boolean
  isToday: boolean
  badgeText: string
  footerTitle: string
  footerSub: string
}

const props = withDefaults(
  defineProps<{
    modelValue: Date
    activeFilter: string
    solveCountOnDate?: number
    totalSolves?: number
    solveStatsByDate?: Record<string, DateSolveDaySummary>
    glassEnabled?: boolean
  }>(),
  {
    solveCountOnDate: 0,
    totalSolves: 0,
    solveStatsByDate: () => ({}),
    glassEnabled: true
  }
)

const emit = defineEmits<{
  'update:modelValue': [value: Date]
  'select-date-filter': [dateKey: string]
  close: []
}>()

const { isEn } = useI18n()
const { isAndroidTouchMode } = useViewportLayout()

const MONTHS_EN = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
]
const WEEKDAYS_EN = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY']
const WEEKDAYS_ZH = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']
const SHORT_DAYS_EN = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']
const SHORT_DAYS_ZH = ['一', '二', '三', '四', '五', '六', '日']

const COIL_INDICES = [0, 1, 2, 3, 4, 5]

const selectedDate = ref<Date>(
  new Date(props.modelValue.getFullYear(), props.modelValue.getMonth(), props.modelValue.getDate(), 12, 0, 0, 0)
)
const showFullMonth = ref(false)
const cornerHovered = ref(false)

// 3D Page-turn animation state
const flipDir = ref<'next' | 'prev' | null>(null)
const flipSeq = ref(0)
const outgoingSnapshot = ref<SheetSnapshot | null>(null)
let flipTimer: ReturnType<typeof setTimeout> | null = null
let lastFeedbackAt = 0

// Touch / drag vertical swipe state
let swipeStartY = 0
let swipeStartX = 0
let swipeTracking = false
let swipeTriggered = false

function triggerFlipFeedback() {
  if (!isAndroidNative() && !isAndroidTouchMode.value) return
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
  if (now - lastFeedbackAt < 38) return
  lastFeedbackAt = now
  void triggerMobileHaptic('light')
  playWheelTickSound()
}

function normalizeNoon(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0, 0)
}

const todayKey = computed(() => getLocalDateKey(new Date()))
const selectedDateKey = computed(() => getLocalDateKey(selectedDate.value))

function getDayStats(dateKey: string): DateSolveDaySummary {
  const fromMap = props.solveStatsByDate?.[dateKey]
  if (fromMap) return fromMap
  if (dateKey === selectedDateKey.value && props.solveCountOnDate > 0) {
    return { count: props.solveCountOnDate, bestMs: null }
  }
  return { count: 0, bestMs: null }
}

function buildSnapshot(d: Date): SheetSnapshot {
  const key = getLocalDateKey(d)
  const stat = getDayStats(key)
  const isToday = key === todayKey.value
  const year = d.getFullYear()
  const monthIdx = d.getMonth()
  const day = d.getDate()
  const weekday = isEn.value ? WEEKDAYS_EN[d.getDay()] : WEEKDAYS_ZH[d.getDay()]
  const monthLabel = isEn.value ? `${MONTHS_EN[monthIdx]} ${year}` : `${year}年${monthIdx + 1}月`
  const dayNum = String(day).padStart(2, '0')

  const statusTag = isToday
    ? isEn.value
      ? 'TODAY'
      : '今日'
    : stat.count > 0
      ? isEn.value
        ? `${stat.count} SOLVES`
        : `${stat.count} 次训练`
      : isEn.value
        ? 'NO SOLVES'
        : '休息日'

  const weekdaySub = `${weekday} · ${statusTag}`
  const badgeText =
    stat.count > 0
      ? isEn.value
        ? `${stat.count} Solves`
        : `${stat.count} 次训练`
      : isToday
        ? isEn.value
          ? 'Today'
          : '今日'
        : isEn.value
          ? 'Jump Today'
          : '回到今日'

  const footerTitle =
    stat.count > 0
      ? isEn.value
        ? `${stat.count} solves recorded`
        : `当日完成 ${stat.count} 次还原`
      : isEn.value
        ? 'No solves on this day'
        : '当日暂无计时记录'

  const footerSub =
    stat.count > 0 && stat.bestMs !== null
      ? isEn.value
        ? `${key} · Best ${formatTimerMs(stat.bestMs)}s`
        : `${key} · 最佳 ${formatTimerMs(stat.bestMs)}s`
      : isEn.value
        ? `${key} · ${props.totalSolves} total`
        : `${key} · 累计 ${props.totalSolves} 条记录`

  return {
    monthLabel,
    weekdaySub,
    dayNum,
    hasSolves: stat.count > 0,
    isToday,
    badgeText,
    footerTitle,
    footerSub
  }
}

const currentSheet = computed<SheetSnapshot>(() => buildSnapshot(selectedDate.value))

const formattedSummary = computed(() => {
  const d = selectedDate.value
  const weekday = isEn.value ? WEEKDAYS_EN[d.getDay()] : WEEKDAYS_ZH[d.getDay()]
  if (isEn.value) {
    return `${MONTHS_EN[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()} · ${weekday}`
  }
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 · ${weekday}`
})

interface CalendarCell {
  key: string
  date: Date
  dayNum: number
  inCurrentMonth: boolean
  isSelected: boolean
  isToday: boolean
  solveCount: number
}

// Build either the video-faithful 2-week strip (14 days) or the full month grid
const calendarCells = computed<CalendarCell[]>(() => {
  const cur = selectedDate.value
  const curMonth = cur.getMonth()
  const cells: CalendarCell[] = []

  if (!showFullMonth.value) {
    // Find Monday of current date's week
    const dow = (cur.getDay() + 6) % 7 // Mon=0 .. Sun=6
    const weekStart = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() - dow, 12, 0, 0, 0)
    // Show previous week + current week when in second half of month, else current week + next week
    const offsetDays = cur.getDate() > 21 ? -7 : 0
    const start = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + offsetDays, 12, 0, 0, 0)
    for (let i = 0; i < 14; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i, 12, 0, 0, 0)
      const k = getLocalDateKey(d)
      cells.push({
        key: k,
        date: d,
        dayNum: d.getDate(),
        inCurrentMonth: d.getMonth() === curMonth,
        isSelected: k === selectedDateKey.value,
        isToday: k === todayKey.value,
        solveCount: getDayStats(k).count
      })
    }
    return cells
  }

  // Full month grid (Monday-aligned)
  const firstOfMonth = new Date(cur.getFullYear(), curMonth, 1, 12, 0, 0, 0)
  const startOffset = (firstOfMonth.getDay() + 6) % 7
  const daysInMonth = new Date(cur.getFullYear(), curMonth + 1, 0).getDate()
  const totalSlots = Math.ceil((startOffset + daysInMonth) / 7) * 7
  for (let i = 0; i < totalSlots; i++) {
    const d = new Date(cur.getFullYear(), curMonth, 1 - startOffset + i, 12, 0, 0, 0)
    const k = getLocalDateKey(d)
    cells.push({
      key: k,
      date: d,
      dayNum: d.getDate(),
      inCurrentMonth: d.getMonth() === curMonth,
      isSelected: k === selectedDateKey.value,
      isToday: k === todayKey.value,
      solveCount: getDayStats(k).count
    })
  }
  return cells
})

function startPageFlip(nextDate: Date, forcedDir?: 'next' | 'prev') {
  const cleanNext = normalizeNoon(nextDate)
  const prevTime = selectedDate.value.getTime()
  const nextTime = cleanNext.getTime()
  if (prevTime === nextTime) {
    emit('update:modelValue', cleanNext)
    return
  }

  const dir: 'next' | 'prev' = forcedDir ?? (nextTime > prevTime ? 'next' : 'prev')
  outgoingSnapshot.value = buildSnapshot(selectedDate.value)
  selectedDate.value = cleanNext
  flipDir.value = dir
  flipSeq.value++
  triggerFlipFeedback()

  if (flipTimer) clearTimeout(flipTimer)
  flipTimer = setTimeout(() => {
    flipDir.value = null
    outgoingSnapshot.value = null
    flipTimer = null
  }, 440)

  emit('update:modelValue', cleanNext)
}

function stepDays(delta: number) {
  const cur = selectedDate.value
  const next = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + delta, 12, 0, 0, 0)
  startPageFlip(next, delta >= 0 ? 'next' : 'prev')
}

function stepMonths(delta: number) {
  const cur = selectedDate.value
  const targetMonth = cur.getMonth() + delta
  const maxDay = new Date(cur.getFullYear(), targetMonth + 1, 0).getDate()
  const next = new Date(cur.getFullYear(), targetMonth, Math.min(cur.getDate(), maxDay), 12, 0, 0, 0)
  startPageFlip(next, delta >= 0 ? 'next' : 'prev')
}

function jumpToToday() {
  startPageFlip(new Date())
}

function handleCellClick(cell: CalendarCell) {
  startPageFlip(cell.date)
}

function applyPreset(preset: 'all' | 'confirm') {
  if (isAndroidNative() || isAndroidTouchMode.value) {
    void triggerMobileHaptic('light')
  }
  if (preset === 'all') {
    const now = normalizeNoon(new Date())
    selectedDate.value = now
    emit('update:modelValue', now)
    emit('select-date-filter', 'all')
    emit('close')
  } else {
    emit('update:modelValue', selectedDate.value)
    emit('select-date-filter', selectedDateKey.value)
    emit('close')
  }
}

function handleWheel(e: WheelEvent) {
  if (Math.abs(e.deltaY) < 8) return
  e.preventDefault()
  stepDays(e.deltaY > 0 ? 1 : -1)
}

function handlePointerDown(e: PointerEvent) {
  if (e.button !== 0) return
  if (isAndroidNative() || isAndroidTouchMode.value) {
    unlockAudioContext()
  }
  swipeStartY = e.clientY
  swipeStartX = e.clientX
  swipeTracking = true
  swipeTriggered = false
}

function handlePointerMove(e: PointerEvent) {
  if (!swipeTracking || swipeTriggered) return
  const dy = e.clientY - swipeStartY
  const dx = e.clientX - swipeStartX
  if (Math.abs(dy) >= 34 && Math.abs(dy) > Math.abs(dx) * 1.25) {
    swipeTriggered = true
    swipeTracking = false
    // Swipe up peels current sheet upward -> next day; swipe down drops previous sheet -> prev day
    stepDays(dy < 0 ? 1 : -1)
  }
}

function handlePointerUp() {
  swipeTracking = false
}

function handleKeydown(e: KeyboardEvent) {
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
    e.preventDefault()
    stepDays(1)
  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
    e.preventDefault()
    stepDays(-1)
  } else if (e.key === 'Enter') {
    e.preventDefault()
    applyPreset('confirm')
  } else if (e.key === 'Escape') {
    e.preventDefault()
    emit('close')
  }
}

watch(
  () => props.modelValue.getTime(),
  () => {
    const incoming = normalizeNoon(props.modelValue)
    if (incoming.getTime() !== selectedDate.value.getTime()) {
      selectedDate.value = incoming
    }
  }
)

onBeforeUnmount(() => {
  if (flipTimer) {
    clearTimeout(flipTimer)
    flipTimer = null
  }
})
</script>

<template>
  <div
    data-testid="glass-date-reel"
    tabindex="0"
    class="cb-flip-cal-root relative w-[328px] max-w-[calc(100vw-24px)] select-none pt-3.5 outline-none"
    @wheel="handleWheel"
    @pointerdown="handlePointerDown"
    @pointermove="handlePointerMove"
    @pointerup="handlePointerUp"
    @pointercancel="handlePointerUp"
    @keydown="handleKeydown"
  >
    <!-- Top Twin-Wire Metallic Spiral Binding Coils (6 double rings) -->
    <div class="pointer-events-none absolute inset-x-7 top-0 z-40 flex items-start justify-between">
      <div v-for="idx in COIL_INDICES" :key="idx" class="cb-flip-coil-pair">
        <span class="cb-flip-coil-rod" />
        <span class="cb-flip-coil-rod" />
      </div>
    </div>

    <!-- Physical Layered Desk Calendar Paper Stack Frame -->
    <div class="cb-flip-cal-deck relative">
      <!-- Base Live Interactive Calendar Sheet -->
      <div
        class="cb-flip-sheet relative z-20 overflow-hidden rounded-[22px] px-4 pb-4 pt-6"
        :class="[
          currentSheet.hasSolves ? 'is-active-day' : '',
          flipDir === 'prev' ? 'cb-sheet-drop-in' : ''
        ]"
        :key="`base-${flipDir === 'prev' ? flipSeq : 'static'}`"
      >
        <!-- Punch Holes under Metallic Rings -->
        <div class="pointer-events-none absolute inset-x-7 top-2.5 flex items-center justify-between">
          <div v-for="idx in COIL_INDICES" :key="`hole-${idx}`" class="cb-flip-punch-hole" />
        </div>

        <!-- Row 1: Month/Year Header + Status/Today Pill -->
        <div class="mt-2 flex items-center justify-between gap-2">
          <div class="flex items-center gap-1">
            <button
              type="button"
              data-testid="calendar-prev-month"
              class="cb-flip-nav-btn flex h-6 w-6 cursor-pointer items-center justify-center rounded-full"
              :aria-label="isEn ? 'Previous month' : '上个月'"
              @click.stop="stepMonths(-1)"
            >
              <ChevronLeft class="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              data-testid="calendar-month-toggle"
              class="cursor-pointer rounded-md px-1.5 py-0.5 text-[13.5px] font-bold tracking-tight transition-opacity hover:opacity-75"
              style="color: var(--flip-ink)"
              :title="isEn ? 'Toggle 2-week / full month view' : '点击切换双周 / 整月视图'"
              @click.stop="showFullMonth = !showFullMonth"
            >
              {{ currentSheet.monthLabel }}
            </button>
            <button
              type="button"
              data-testid="calendar-next-month"
              class="cb-flip-nav-btn flex h-6 w-6 cursor-pointer items-center justify-center rounded-full"
              :aria-label="isEn ? 'Next month' : '下个月'"
              @click.stop="stepMonths(1)"
            >
              <ChevronRight class="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            data-testid="calendar-today-badge"
            class="cb-flip-pill inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold tracking-wide transition-transform active:scale-95"
            @click.stop="jumpToToday"
          >
            <Sparkles v-if="currentSheet.hasSolves" class="h-2.5 w-2.5" />
            <span>{{ currentSheet.badgeText }}</span>
          </button>
        </div>

        <!-- Row 2: Weekday Header + Compact 2-Week / Full-Month Calendar Strip -->
        <div class="mt-3">
          <div class="grid grid-cols-7 text-center text-[9.5px] font-semibold uppercase tracking-wider" style="color: var(--flip-muted)">
            <span v-for="(lbl, idx) in isEn ? SHORT_DAYS_EN : SHORT_DAYS_ZH" :key="idx">{{ lbl }}</span>
          </div>

          <div data-testid="calendar-days-grid" class="mt-1.5 grid grid-cols-7 gap-y-1 text-center">
            <button
              v-for="cell in calendarCells"
              :key="cell.key"
              type="button"
              data-testid="calendar-day-btn"
              :data-date="cell.key"
              :aria-pressed="cell.isSelected"
              class="cb-flip-day-cell relative mx-auto flex h-7 w-8 cursor-pointer flex-col items-center justify-center rounded-full font-mono text-[11.5px] font-semibold tabular-nums transition-all"
              :class="[
                cell.isSelected ? 'is-selected' : '',
                !cell.isSelected && cell.solveCount > 0 ? 'has-solves' : '',
                !cell.inCurrentMonth && !cell.isSelected ? 'opacity-35' : ''
              ]"
              @click.stop="handleCellClick(cell)"
            >
              <span>{{ cell.dayNum }}</span>
              <span
                v-if="cell.solveCount > 0 && !cell.isSelected"
                class="cb-flip-day-dot"
              />
            </button>
          </div>
        </div>

        <!-- Row 3: Hero Giant Editorial Day Numeral -->
        <div
          class="flex flex-col items-center justify-center text-center"
          :class="showFullMonth ? 'py-2.5' : 'py-5'"
        >
          <div
            data-testid="date-reel-summary"
            class="text-[10px] font-semibold uppercase tracking-[0.18em]"
            style="color: var(--flip-muted)"
          >
            {{ currentSheet.weekdaySub }}
          </div>
          <div
            data-testid="calendar-hero-day"
            class="mt-1 font-mono font-extrabold leading-none tracking-[-0.05em] tabular-nums"
            :class="showFullMonth ? 'text-[56px]' : 'text-[82px]'"
            style="color: var(--flip-ink)"
          >
            {{ currentSheet.dayNum }}
          </div>
          <div class="sr-only">{{ formattedSummary }}</div>
        </div>

        <!-- Row 4: Bottom Inset Frosted Info & Action Capsule -->
        <div class="cb-flip-footer relative z-20 mb-3 flex items-center justify-between gap-2 rounded-[14px] px-3 py-2.5">
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 text-[11.5px] font-semibold leading-tight" style="color: var(--flip-ink)">
              <span
                class="h-1.5 w-1.5 shrink-0 rounded-full"
                :style="{ backgroundColor: currentSheet.hasSolves ? '#10B981' : 'var(--accent)' }"
              />
              <span class="truncate">{{ currentSheet.footerTitle }}</span>
            </div>
            <div class="mt-0.5 truncate font-mono text-[10px] tabular-nums" style="color: var(--flip-muted)">
              {{ currentSheet.footerSub }}
            </div>
          </div>

          <div class="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              data-testid="date-reel-preset-all"
              class="cb-flip-action-ghost cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-semibold transition-transform active:scale-95"
              @click.stop="applyPreset('all')"
            >
              {{ isEn ? 'All' : '全部' }}
            </button>
            <button
              type="button"
              data-testid="date-reel-preset-confirm"
              class="cb-flip-action-primary cursor-pointer rounded-full px-3 py-1 text-[11px] font-semibold transition-transform active:scale-95"
              @click.stop="applyPreset('confirm')"
            >
              {{ isEn ? 'Confirm' : '确定' }}
            </button>
          </div>
        </div>

        <!-- Tactile Bottom-Right Paper Curl Corner (click to flip next day!) -->
        <button
          type="button"
          data-testid="calendar-peel-corner"
          class="cb-flip-peel-corner"
          :class="cornerHovered ? 'is-peeled' : ''"
          :title="isEn ? 'Flip to next day' : '翻至下一天'"
          :aria-label="isEn ? 'Flip to next day' : '翻至下一天'"
          @mouseenter="cornerHovered = true"
          @mouseleave="cornerHovered = false"
          @click.stop="stepDays(1)"
        >
          <span class="cb-flip-peel-under" />
          <span class="cb-flip-peel-flap" />
        </button>
      </div>

      <!-- Outgoing 3D Peeling Paper Sheet Overlay (Forward upward flip around top spiral rings) -->
      <div
        v-if="flipDir === 'next' && outgoingSnapshot"
        :key="`out-${flipSeq}`"
        aria-hidden="true"
        class="cb-flip-sheet cb-sheet-peel-up pointer-events-none absolute inset-0 z-30 overflow-hidden rounded-[22px] px-4 pb-4 pt-6"
        :class="outgoingSnapshot.hasSolves ? 'is-active-day' : ''"
      >
        <div class="pointer-events-none absolute inset-x-7 top-2.5 flex items-center justify-between">
          <div v-for="idx in COIL_INDICES" :key="`out-hole-${idx}`" class="cb-flip-punch-hole" />
        </div>
        <div class="mt-2 flex items-center justify-between gap-2">
          <span class="px-1.5 text-[13.5px] font-bold tracking-tight" style="color: var(--flip-ink)">
            {{ outgoingSnapshot.monthLabel }}
          </span>
          <span class="cb-flip-pill rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold">
            {{ outgoingSnapshot.badgeText }}
          </span>
        </div>
        <div class="flex flex-col items-center justify-center py-12 text-center">
          <div class="text-[10px] font-semibold uppercase tracking-[0.18em]" style="color: var(--flip-muted)">
            {{ outgoingSnapshot.weekdaySub }}
          </div>
          <div class="mt-1 font-mono text-[82px] font-extrabold leading-none tracking-[-0.05em] tabular-nums" style="color: var(--flip-ink)">
            {{ outgoingSnapshot.dayNum }}
          </div>
        </div>
        <div class="cb-sheet-gloss pointer-events-none absolute inset-0" />
      </div>

      <!-- Receding Cast Shadow on Base Sheet during Forward Flip -->
      <div
        v-if="flipDir === 'next'"
        :key="`shadow-${flipSeq}`"
        aria-hidden="true"
        class="cb-sheet-cast-shadow pointer-events-none absolute inset-0 z-25 rounded-[22px]"
      />
    </div>

    <!-- Minimal Bottom Hint Dots (matching video bottom indicator) -->
    <div class="mt-3 flex items-center justify-center gap-1.5">
      <button
        type="button"
        class="h-1.5 w-1.5 cursor-pointer rounded-full opacity-45 transition-opacity hover:opacity-90"
        style="background: var(--text-primary)"
        :title="isEn ? 'Previous day' : '前一天'"
        @click.stop="stepDays(-1)"
      />
      <span class="h-1.5 w-4 rounded-full" style="background: var(--accent)" />
      <button
        type="button"
        class="h-1.5 w-1.5 cursor-pointer rounded-full opacity-45 transition-opacity hover:opacity-90"
        style="background: var(--text-primary)"
        :title="isEn ? 'Next day' : '后一天'"
        @click.stop="stepDays(1)"
      />
    </div>
  </div>
</template>

<style scoped>
.cb-flip-cal-root {
  perspective: 1150px;
}

/* Twin-wire metallic spiral coils */
.cb-flip-coil-pair {
  display: flex;
  align-items: flex-start;
  gap: 3px;
}

.cb-flip-coil-rod {
  width: 4.5px;
  height: 24px;
  border-radius: 999px;
  background: linear-gradient(
    90deg,
    #717884 0%,
    #e9edf2 34%,
    #ffffff 50%,
    #8c93a0 76%,
    #525864 100%
  );
  box-shadow:
    0 3px 5px rgba(0, 0, 0, 0.32),
    inset 0 1px 1px rgba(255, 255, 255, 0.75);
}

/* Layered physical desk paper stack */
.cb-flip-cal-deck {
  transform-style: preserve-3d;
}

.cb-flip-cal-deck::before,
.cb-flip-cal-deck::after {
  content: '';
  position: absolute;
  left: 6px;
  right: 6px;
  bottom: -5px;
  height: 18px;
  border-radius: 0 0 20px 20px;
  pointer-events: none;
}

.cb-flip-cal-deck::before {
  z-index: 10;
  background: color-mix(in srgb, var(--bg-surface) 92%, #000 8%);
  border: 1px solid color-mix(in srgb, var(--border-strong) 55%, transparent);
  box-shadow: 0 12px 28px -8px rgba(0, 0, 0, 0.42);
}

.cb-flip-cal-deck::after {
  z-index: 5;
  left: 12px;
  right: 12px;
  bottom: -9px;
  background: color-mix(in srgb, var(--bg-surface) 84%, #000 16%);
  border: 1px solid color-mix(in srgb, var(--border-strong) 40%, transparent);
  box-shadow: 0 18px 36px -10px rgba(0, 0, 0, 0.48);
}

/* Sheet Surface Tokens: Light Paper vs Dark Obsidian + Training Day Rich Accent */
.cb-flip-sheet {
  --flip-ink: #f8fafc;
  --flip-muted: rgba(203, 213, 225, 0.64);
  --flip-surface: linear-gradient(175deg, #21252e 0%, #171a21 100%);
  --flip-border: rgba(255, 255, 255, 0.12);
  --flip-pill-bg: rgba(255, 255, 255, 0.08);
  --flip-footer-bg: rgba(255, 255, 255, 0.055);
  background: var(--flip-surface);
  border: 1px solid var(--flip-border);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.16),
    0 20px 44px -16px rgba(0, 0, 0, 0.65);
}

.cb-flip-sheet.is-active-day {
  --flip-surface: linear-gradient(165deg, #1b342b 0%, #12241e 58%, #0e1c18 100%);
  --flip-border: rgba(52, 211, 153, 0.32);
  --flip-pill-bg: rgba(52, 211, 153, 0.16);
  --flip-footer-bg: rgba(16, 185, 129, 0.12);
}

:global(html[data-theme-mode='light']) .cb-flip-sheet {
  --flip-ink: #181b20;
  --flip-muted: rgba(71, 85, 105, 0.72);
  --flip-surface: linear-gradient(175deg, #ffffff 0%, #f6f5f1 100%);
  --flip-border: rgba(15, 23, 42, 0.1);
  --flip-pill-bg: rgba(15, 23, 42, 0.06);
  --flip-footer-bg: rgba(15, 23, 42, 0.045);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.98),
    0 22px 44px -18px rgba(15, 23, 42, 0.24);
}

:global(html[data-theme-mode='light']) .cb-flip-sheet.is-active-day {
  --flip-ink: #f8fafc;
  --flip-muted: rgba(226, 242, 234, 0.74);
  --flip-surface: linear-gradient(165deg, #1f4d3b 0%, #15392c 60%, #102d23 100%);
  --flip-border: rgba(52, 211, 153, 0.28);
  --flip-pill-bg: rgba(255, 255, 255, 0.14);
  --flip-footer-bg: rgba(255, 255, 255, 0.11);
}

.cb-flip-punch-hole {
  width: 13px;
  height: 11px;
  border-radius: 999px;
  background: radial-gradient(circle at 50% 35%, rgba(0, 0, 0, 0.56), rgba(0, 0, 0, 0.82));
  box-shadow:
    inset 0 1.5px 2px rgba(0, 0, 0, 0.7),
    0 1px 0 rgba(255, 255, 255, 0.22);
}

.cb-flip-nav-btn {
  color: var(--flip-muted);
  transition: background-color 140ms ease, color 140ms ease;
}

.cb-flip-nav-btn:hover {
  background: var(--flip-pill-bg);
  color: var(--flip-ink);
}

.cb-flip-pill {
  background: var(--flip-pill-bg);
  color: var(--flip-ink);
  border: 1px solid color-mix(in srgb, var(--flip-ink) 14%, transparent);
}

.cb-flip-day-cell {
  color: var(--flip-ink);
}

.cb-flip-day-cell:hover:not(.is-selected) {
  background: var(--flip-pill-bg);
}

.cb-flip-day-cell.has-solves {
  background: rgba(245, 198, 92, 0.24);
  color: var(--flip-ink);
}

.cb-flip-day-cell.is-selected {
  background: var(--flip-ink);
  color: #14171d;
  box-shadow: 0 3px 10px -2px rgba(0, 0, 0, 0.35);
}

:global(html[data-theme-mode='light']) .cb-flip-sheet:not(.is-active-day) .cb-flip-day-cell.is-selected {
  background: #181b20;
  color: #ffffff;
}

.cb-flip-day-dot {
  position: absolute;
  bottom: 2px;
  width: 3.5px;
  height: 3.5px;
  border-radius: 999px;
  background: #f59e0b;
}

.cb-flip-footer {
  background: var(--flip-footer-bg);
  border: 1px solid color-mix(in srgb, var(--flip-ink) 10%, transparent);
}

.cb-flip-action-ghost {
  color: var(--flip-muted);
  background: transparent;
  border: 1px solid color-mix(in srgb, var(--flip-ink) 16%, transparent);
}

.cb-flip-action-ghost:hover {
  color: var(--flip-ink);
  background: var(--flip-pill-bg);
}

.cb-flip-action-primary {
  color: #12171d;
  background: linear-gradient(180deg, #f3d27a 0%, #dfb44f 100%);
  border: 1px solid rgba(255, 241, 195, 0.55);
  box-shadow: 0 4px 12px -4px rgba(217, 159, 34, 0.55);
}

/* Tactile Curled Paper Corner (Bottom-Right) */
.cb-flip-peel-corner {
  position: absolute;
  right: 0;
  bottom: 0;
  z-index: 25;
  width: 30px;
  height: 30px;
  cursor: pointer;
  border: 0;
  padding: 0;
  background: transparent;
  overflow: hidden;
  border-bottom-right-radius: 22px;
}

.cb-flip-peel-under {
  position: absolute;
  inset: 0;
  background: linear-gradient(135deg, transparent 48%, #102e23 50%, #091a14 100%);
  opacity: 0.92;
  transition: transform 200ms cubic-bezier(0.22, 1, 0.36, 1);
  transform-origin: bottom right;
}

.cb-flip-peel-flap {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    315deg,
    transparent 49%,
    rgba(255, 255, 255, 0.88) 51%,
    rgba(218, 222, 228, 0.92) 72%,
    rgba(130, 138, 148, 0.55) 100%
  );
  filter: drop-shadow(-2px -2px 4px rgba(0, 0, 0, 0.22));
  transition: transform 200ms cubic-bezier(0.22, 1, 0.36, 1);
  transform-origin: bottom right;
}

.cb-flip-peel-corner.is-peeled .cb-flip-peel-under,
.cb-flip-peel-corner.is-peeled .cb-flip-peel-flap {
  transform: scale(1.22);
}

/* 3D Page Flip Keyframes (Upward Peel + Downward Drop around top spiral binding) */
.cb-sheet-peel-up {
  transform-origin: 50% 6%;
  backface-visibility: hidden;
  will-change: transform, opacity;
  animation: cb-calendar-peel-up 430ms cubic-bezier(0.32, 0.72, 0.16, 1) forwards;
}

.cb-sheet-drop-in {
  transform-origin: 50% 6%;
  backface-visibility: hidden;
  will-change: transform, opacity;
  animation: cb-calendar-drop-in 390ms cubic-bezier(0.22, 1.06, 0.36, 1) both;
}

.cb-sheet-gloss {
  background: linear-gradient(
    180deg,
    rgba(255, 255, 255, 0.28) 0%,
    rgba(255, 255, 255, 0.04) 45%,
    rgba(0, 0, 0, 0.22) 100%
  );
  animation: cb-calendar-gloss 430ms ease-out forwards;
}

.cb-sheet-cast-shadow {
  background: linear-gradient(180deg, rgba(0, 0, 0, 0.34) 0%, rgba(0, 0, 0, 0.06) 55%, transparent 100%);
  animation: cb-calendar-shadow 430ms ease-out forwards;
}

@keyframes cb-calendar-peel-up {
  0% {
    transform: rotateX(0deg) translateZ(1px);
    opacity: 1;
  }
  58% {
    transform: rotateX(78deg) translateZ(4px);
    opacity: 0.96;
  }
  100% {
    transform: rotateX(116deg) translateZ(6px);
    opacity: 0;
  }
}

@keyframes cb-calendar-drop-in {
  0% {
    transform: rotateX(104deg) translateZ(4px);
    opacity: 0.2;
  }
  70% {
    transform: rotateX(-3deg) translateZ(1px);
    opacity: 1;
  }
  100% {
    transform: rotateX(0deg) translateZ(0px);
    opacity: 1;
  }
}

@keyframes cb-calendar-gloss {
  0% {
    opacity: 0;
  }
  45% {
    opacity: 1;
  }
  100% {
    opacity: 0.2;
  }
}

@keyframes cb-calendar-shadow {
  0% {
    opacity: 0.95;
  }
  100% {
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .cb-sheet-peel-up,
  .cb-sheet-drop-in,
  .cb-sheet-gloss,
  .cb-sheet-cast-shadow {
    animation: none !important;
  }
}
</style>
