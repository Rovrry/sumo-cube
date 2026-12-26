<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Check, ChevronLeft, ChevronRight, RotateCcw } from 'lucide-vue-next'
import { useI18n } from '@/i18n'
import { formatTimerMs, getLocalDateKey } from '@/core/cubeTimer'
import { playWheelTickSound, unlockAudioContext } from '@/core/petSoundEngine'
import { isAndroidNative, triggerMobileHaptic, useViewportLayout } from '@/utils/mobileEnv'

export interface DateSolveDaySummary {
  count: number
  bestMs: number | null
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
const WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const WEEKDAYS_ZH = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']
const SHORT_DAYS_EN = ['M', 'T', 'W', 'T', 'F', 'S', 'S']
const SHORT_DAYS_ZH = ['一', '二', '三', '四', '五', '六', '日']

function normalizeNoon(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0, 0)
}

const viewMode = ref<'week' | 'month'>('week')
const selectedDate = ref<Date>(normalizeNoon(props.modelValue))
const dayTransitionName = ref<'cb-neu-num-up' | 'cb-neu-num-down'>('cb-neu-num-up')
const gridWrapRef = ref<HTMLElement | null>(null)
const wellBodyRef = ref<HTMLElement | null>(null)
const wellHeightPx = ref<number | null>(null)

// Gliding elevated neumorphic selection keycap coordinates inside the recessed well
const tileReady = ref(false)
const tileX = ref(0)
const tileY = ref(0)
const tileW = ref(38)
const tileH = ref(42)
const tileAnimate = ref(false)

let resizeObserver: ResizeObserver | null = null
let lastFeedbackAt = 0

function triggerTactileFeedback() {
  if (!isAndroidNative() && !isAndroidTouchMode.value) return
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
  if (now - lastFeedbackAt < 32) return
  lastFeedbackAt = now
  unlockAudioContext()
  void triggerMobileHaptic('light')
  playWheelTickSound()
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

function dotCountForSolves(count: number): number {
  if (count <= 0) return 0
  if (count <= 2) return 1
  if (count <= 5) return 2
  return 3
}

interface CalendarDayCell {
  key: string
  date: Date
  dayNum: number
  inCurrentMonth: boolean
  isSelected: boolean
  isToday: boolean
  isWeekend: boolean
  solveCount: number
  dots: number
}

const calendarCells = computed<CalendarDayCell[]>(() => {
  const cur = selectedDate.value
  const curMonth = cur.getMonth()
  const cells: CalendarDayCell[] = []

  if (viewMode.value === 'week') {
    const dow = (cur.getDay() + 6) % 7 // Mon=0..Sun=6
    const weekStart = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() - dow, 12, 0, 0, 0)
    for (let i = 0; i < 7; i++) {
      const d = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + i, 12, 0, 0, 0)
      const k = getLocalDateKey(d)
      const sc = getDayStats(k).count
      cells.push({
        key: k,
        date: d,
        dayNum: d.getDate(),
        inCurrentMonth: d.getMonth() === curMonth,
        isSelected: k === selectedDateKey.value,
        isToday: k === todayKey.value,
        isWeekend: i >= 5,
        solveCount: sc,
        dots: dotCountForSolves(sc)
      })
    }
    return cells
  }

  // Full Monday-aligned Month Grid
  const firstOfMonth = new Date(cur.getFullYear(), curMonth, 1, 12, 0, 0, 0)
  const startOffset = (firstOfMonth.getDay() + 6) % 7
  const daysInMonth = new Date(cur.getFullYear(), curMonth + 1, 0).getDate()
  const totalSlots = Math.ceil((startOffset + daysInMonth) / 7) * 7
  for (let i = 0; i < totalSlots; i++) {
    const d = new Date(cur.getFullYear(), curMonth, 1 - startOffset + i, 12, 0, 0, 0)
    const k = getLocalDateKey(d)
    const sc = getDayStats(k).count
    cells.push({
      key: k,
      date: d,
      dayNum: d.getDate(),
      inCurrentMonth: d.getMonth() === curMonth,
      isSelected: k === selectedDateKey.value,
      isToday: k === todayKey.value,
      isWeekend: i % 7 >= 5,
      solveCount: sc,
      dots: dotCountForSolves(sc)
    })
  }
  return cells
})

const heroDayNum = computed(() => String(selectedDate.value.getDate()))
const weekdayLabel = computed(() =>
  isEn.value ? WEEKDAYS_EN[selectedDate.value.getDay()] : WEEKDAYS_ZH[selectedDate.value.getDay()]
)
const monthYearLabel = computed(() => {
  const y = selectedDate.value.getFullYear()
  const m = selectedDate.value.getMonth()
  return isEn.value ? `${MONTHS_EN[m]} ${y}` : `${y}年${m + 1}月`
})

const selectedDayStats = computed(() => getDayStats(selectedDateKey.value))

const footerInfo = computed(() => {
  const st = selectedDayStats.value
  if (st.count > 0) {
    const bestPart = st.bestMs !== null ? `${formatTimerMs(st.bestMs)}s` : ''
    return {
      hasActivity: true,
      lead: bestPart || `${st.count}`,
      title: isEn.value ? `${st.count} solves recorded` : `当日 ${st.count} 次还原`,
      meta: isEn.value ? (bestPart ? `Best ${bestPart}` : selectedDateKey.value) : bestPart ? `最佳 ${bestPart}` : selectedDateKey.value
    }
  }
  return {
    hasActivity: false,
    lead: '',
    title: isEn.value ? 'No solves recorded' : '当日暂无计时记录',
    meta: isEn.value ? `${props.totalSolves} total` : `累计 ${props.totalSolves} 条`
  }
})

const formattedSummary = computed(() => {
  const d = selectedDate.value
  if (isEn.value) {
    return `${WEEKDAYS_EN[d.getDay()]}, ${MONTHS_EN[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`
  }
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 · ${WEEKDAYS_ZH[d.getDay()]}`
})

function syncGlidingTile(animate = true) {
  const wrap = gridWrapRef.value
  if (!wrap) return
  const activeBtn = wrap.querySelector<HTMLElement>('[data-selected-day="true"]')
  if (!activeBtn) {
    tileReady.value = false
    return
  }
  const w = activeBtn.offsetWidth
  const h = activeBtn.offsetHeight
  if (w <= 0 || h <= 0) {
    // Fallback for jsdom where offset dimensions are 0
    tileReady.value = true
    return
  }
  tileAnimate.value = animate && tileReady.value
  tileX.value = activeBtn.offsetLeft
  tileY.value = activeBtn.offsetTop
  tileW.value = w
  tileH.value = h
  tileReady.value = true
}

function syncWellHeight() {
  const el = wellBodyRef.value
  if (!el) return
  const h = el.scrollHeight
  if (h > 0) {
    wellHeightPx.value = h
  }
}

function selectDate(next: Date) {
  const clean = normalizeNoon(next)
  const prevMs = selectedDate.value.getTime()
  const nextMs = clean.getTime()
  if (prevMs === nextMs) {
    emit('update:modelValue', clean)
    return
  }
  dayTransitionName.value = nextMs > prevMs ? 'cb-neu-num-up' : 'cb-neu-num-down'
  selectedDate.value = clean
  triggerTactileFeedback()
  emit('update:modelValue', clean)
  void nextTick(() => {
    syncWellHeight()
    syncGlidingTile(true)
  })
}

function switchViewMode(mode: 'week' | 'month') {
  if (viewMode.value === mode) return
  viewMode.value = mode
  triggerTactileFeedback()
  void nextTick(() => {
    syncWellHeight()
    syncGlidingTile(true)
  })
}

function stepPeriod(delta: number) {
  const cur = selectedDate.value
  if (viewMode.value === 'week') {
    selectDate(new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + delta * 7, 12, 0, 0, 0))
  } else {
    const targetMonth = cur.getMonth() + delta
    const maxDay = new Date(cur.getFullYear(), targetMonth + 1, 0).getDate()
    selectDate(new Date(cur.getFullYear(), targetMonth, Math.min(cur.getDate(), maxDay), 12, 0, 0, 0))
  }
}

function applyPreset(preset: 'all' | 'confirm') {
  triggerTactileFeedback()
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

function handleKeydown(e: KeyboardEvent) {
  if (e.key === 'ArrowRight') {
    e.preventDefault()
    selectDate(new Date(selectedDate.value.getFullYear(), selectedDate.value.getMonth(), selectedDate.value.getDate() + 1))
  } else if (e.key === 'ArrowLeft') {
    e.preventDefault()
    selectDate(new Date(selectedDate.value.getFullYear(), selectedDate.value.getMonth(), selectedDate.value.getDate() - 1))
  } else if (e.key === 'ArrowDown') {
    e.preventDefault()
    selectDate(new Date(selectedDate.value.getFullYear(), selectedDate.value.getMonth(), selectedDate.value.getDate() + 7))
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    selectDate(new Date(selectedDate.value.getFullYear(), selectedDate.value.getMonth(), selectedDate.value.getDate() - 7))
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
      void nextTick(() => {
        syncWellHeight()
        syncGlidingTile(false)
      })
    }
  }
)

onMounted(() => {
  void nextTick(() => {
    syncWellHeight()
    syncGlidingTile(false)
  })
  if (typeof ResizeObserver !== 'undefined' && gridWrapRef.value) {
    resizeObserver = new ResizeObserver(() => {
      syncWellHeight()
      syncGlidingTile(false)
    })
    resizeObserver.observe(gridWrapRef.value)
  }
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
})
</script>

<template>
  <div
    data-testid="glass-date-reel"
    tabindex="0"
    class="cb-neu-cal w-[344px] max-w-[calc(100vw-24px)] select-none rounded-[28px] p-5 outline-none"
    @keydown="handleKeydown"
  >
    <!-- Row 1: Recessed Week / Month Sliding Capsule + Raised Circular Reset (All Dates) Button -->
    <div class="flex items-center justify-between gap-3">
      <div
        role="radiogroup"
        aria-orientation="horizontal"
        :aria-label="isEn ? 'Calendar View Mode' : '日历视图切换'"
        class="cb-neu-seg relative grid h-9 w-[156px] grid-cols-2 items-center rounded-full p-1"
      >
        <span
          aria-hidden="true"
          class="cb-neu-seg-thumb pointer-events-none absolute left-1 top-1 h-7 w-[calc(50%-4px)] rounded-full"
          :style="{ transform: viewMode === 'month' ? 'translate3d(100%, 0, 0)' : 'translate3d(0, 0, 0)' }"
        />
        <button
          type="button"
          role="radio"
          :aria-checked="viewMode === 'week'"
          data-testid="calendar-mode-week"
          class="relative z-10 h-7 cursor-pointer rounded-full text-[12px] font-semibold transition-colors"
          :style="{ color: viewMode === 'week' ? 'var(--neu-ink)' : 'var(--neu-muted)' }"
          @click="switchViewMode('week')"
        >
          {{ isEn ? 'Week' : '周视图' }}
        </button>
        <button
          type="button"
          role="radio"
          :aria-checked="viewMode === 'month'"
          data-testid="calendar-mode-month"
          class="relative z-10 h-7 cursor-pointer rounded-full text-[12px] font-semibold transition-colors"
          :style="{ color: viewMode === 'month' ? 'var(--neu-ink)' : 'var(--neu-muted)' }"
          @click="switchViewMode('month')"
        >
          {{ isEn ? 'Month' : '月视图' }}
        </button>
      </div>

      <button
        type="button"
        data-testid="date-reel-preset-all"
        class="cb-neu-circle-btn flex h-9 cursor-pointer items-center justify-center gap-1 rounded-full px-3 text-[11px] font-semibold transition-transform active:scale-95"
        :class="activeFilter === 'all' ? 'is-active' : ''"
        :title="isEn ? 'Show all dates' : '恢复全部日期'"
        @click="applyPreset('all')"
      >
        <RotateCcw class="h-3.5 w-3.5" />
        <span>{{ isEn ? 'All' : '全部' }}</span>
      </button>
    </div>

    <!-- Row 2: Hero Thin Numeral (Left) + Weekday & Month-Year Navigation (Right) -->
    <div class="mt-5 flex items-end justify-between gap-2 px-0.5">
      <div class="relative h-[62px] min-w-[78px] overflow-hidden">
        <Transition :name="dayTransitionName" mode="out-in">
          <div
            :key="selectedDateKey"
            data-testid="calendar-hero-day"
            class="font-sans text-[58px] font-light leading-[62px] tracking-[-0.04em] tabular-nums"
            style="color: var(--neu-ink)"
          >
            {{ heroDayNum }}
          </div>
        </Transition>
      </div>

      <div class="flex flex-col items-end pb-1 text-right">
        <Transition name="cb-neu-fade" mode="out-in">
          <div
            :key="weekdayLabel"
            class="text-[14.5px] font-semibold tracking-tight"
            style="color: var(--neu-ink)"
          >
            {{ weekdayLabel }}
          </div>
        </Transition>
        <div class="mt-1 flex items-center gap-1">
          <button
            type="button"
            data-testid="calendar-prev-period"
            class="cb-neu-step-btn flex h-5 w-5 cursor-pointer items-center justify-center rounded-full"
            :aria-label="isEn ? 'Previous period' : '上一周期'"
            @click="stepPeriod(-1)"
          >
            <ChevronLeft class="h-3.5 w-3.5" />
          </button>
          <span
            data-testid="date-reel-summary"
            class="min-w-[82px] text-center text-[11.5px] font-medium tabular-nums"
            style="color: var(--neu-muted)"
          >
            {{ monthYearLabel }}
          </span>
          <button
            type="button"
            data-testid="calendar-next-period"
            class="cb-neu-step-btn flex h-5 w-5 cursor-pointer items-center justify-center rounded-full"
            :aria-label="isEn ? 'Next period' : '下一周期'"
            @click="stepPeriod(1)"
          >
            <ChevronRight class="h-3.5 w-3.5" />
          </button>
        </div>
        <span class="sr-only">{{ formattedSummary }}</span>
      </div>
    </div>

    <!-- Row 3: Recessed Molded Calendar Well with Smooth Height Accordion & Gliding Elevated Day Tile -->
    <div
      class="cb-neu-well mt-4 overflow-hidden rounded-[20px] transition-[height] duration-300"
      style="transition-timing-function: cubic-bezier(0.22, 1, 0.36, 1)"
      :style="wellHeightPx ? { height: `${wellHeightPx}px` } : undefined"
    >
      <div ref="wellBodyRef" class="px-2.5 pb-3 pt-2.5">
        <!-- Weekday Initials (Mon-Fri neutral, Sat-Sun coral-orange) -->
        <div class="grid grid-cols-7 text-center text-[9.5px] font-semibold uppercase tracking-wider">
          <span
            v-for="(lbl, idx) in isEn ? SHORT_DAYS_EN : SHORT_DAYS_ZH"
            :key="idx"
            :style="{ color: idx >= 5 ? 'var(--neu-coral)' : 'var(--neu-muted)' }"
          >
            {{ lbl }}
          </span>
        </div>

        <!-- Interactive Days Grid + Gliding Elevated Keycap -->
        <div ref="gridWrapRef" data-testid="calendar-days-grid" class="relative mt-2 grid grid-cols-7 gap-y-1">
          <!-- Gliding Sculpted Keycap Thumb -->
          <span
            v-if="tileReady"
            aria-hidden="true"
            class="cb-neu-day-thumb pointer-events-none absolute left-0 top-0 z-10 rounded-[13px]"
            :class="tileAnimate ? 'is-gliding' : ''"
            :style="{
              width: `${tileW}px`,
              height: `${tileH}px`,
              transform: `translate3d(${tileX}px, ${tileY}px, 0)`
            }"
          />

          <button
            v-for="cell in calendarCells"
            :key="cell.key"
            type="button"
            data-testid="calendar-day-btn"
            :data-date="cell.key"
            :data-selected-day="cell.isSelected ? 'true' : 'false'"
            :aria-pressed="cell.isSelected"
            class="relative z-20 mx-auto flex h-[42px] w-[38px] cursor-pointer flex-col items-center justify-center rounded-[13px] transition-opacity"
            :class="!cell.inCurrentMonth && !cell.isSelected ? 'opacity-30' : ''"
            @click="selectDate(cell.date)"
          >
            <span
              class="font-sans text-[13.5px] leading-none tabular-nums transition-colors duration-200"
              :style="{
                color: cell.isSelected ? 'var(--neu-coral)' : 'var(--neu-ink)',
                fontWeight: cell.isSelected ? 700 : 500
              }"
            >
              {{ cell.dayNum }}
            </span>

            <!-- 1-3 Coral-Orange Daily Solve Activity Dots -->
            <span class="mt-1.5 flex h-[4px] items-center justify-center gap-[2.5px]">
              <span
                v-for="dotIdx in cell.dots"
                :key="dotIdx"
                class="h-[3.5px] w-[3.5px] rounded-full"
                style="background-color: var(--neu-coral)"
              />
            </span>
          </button>
        </div>
      </div>
    </div>

    <!-- Row 4: Bottom Recessed Summary Pill + Raised Circular Coral Confirm Button -->
    <div class="mt-4 flex items-center gap-3">
      <div class="cb-neu-footer-pill flex h-11 min-w-0 flex-1 items-center gap-2.5 overflow-hidden rounded-full px-3.5">
        <span
          v-if="footerInfo.hasActivity"
          class="h-4 w-[3px] shrink-0 rounded-full"
          style="background-color: var(--neu-coral)"
        />
        <Transition name="cb-neu-fade" mode="out-in">
          <div :key="`${selectedDateKey}-${footerInfo.title}`" class="flex min-w-0 items-baseline gap-2 truncate text-[12px]">
            <span
              class="truncate font-semibold"
              :style="{ color: footerInfo.hasActivity ? 'var(--neu-ink)' : 'var(--neu-muted)' }"
            >
              {{ footerInfo.title }}
            </span>
            <span class="shrink-0 font-mono text-[10.5px] tabular-nums" style="color: var(--neu-muted)">
              {{ footerInfo.meta }}
            </span>
          </div>
        </Transition>
      </div>

      <button
        type="button"
        data-testid="date-reel-preset-confirm"
        :aria-label="isEn ? 'Confirm selected date' : '确定筛选该日期'"
        :title="isEn ? 'Confirm date filter' : '确定'"
        class="cb-neu-confirm-btn flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full transition-transform active:scale-92"
        @click="applyPreset('confirm')"
      >
        <Check class="h-5 w-5 stroke-[2.4]" style="color: var(--neu-coral)" />
      </button>
    </div>
  </div>
</template>

<style scoped>
/* Sculpted Ceramic Neumorphic Tokens (Dark Obsidian default + Light Gallery Ceramic) */
.cb-neu-cal {
  --neu-bg: linear-gradient(155deg, #242832 0%, #1b1f27 100%);
  --neu-ink: #f1f5f9;
  --neu-muted: rgba(186, 198, 218, 0.56);
  --neu-coral: #f96846;
  --neu-well-bg: #15181f;
  --neu-raised-bg: linear-gradient(150deg, #2c313d 0%, #222630 100%);
  --neu-raised-shadow:
    -3px -3px 8px rgba(255, 255, 255, 0.055),
    4px 5px 12px rgba(0, 0, 0, 0.55),
    inset 0 1px 1px rgba(255, 255, 255, 0.12);
  --neu-well-shadow:
    inset 3px 4px 10px rgba(0, 0, 0, 0.58),
    inset -2px -2px 6px rgba(255, 255, 255, 0.045);

  background: var(--neu-bg);
  border: 1px solid rgba(255, 255, 255, 0.08);
  box-shadow:
    inset 0 1.5px 2px rgba(255, 255, 255, 0.12),
    0 24px 56px -14px rgba(0, 0, 0, 0.72);
}

:global(html[data-theme-mode='light']) .cb-neu-cal {
  --neu-bg: linear-gradient(155deg, #f5f7fa 0%, #eaedf2 100%);
  --neu-ink: #222731;
  --neu-muted: #98a1b0;
  --neu-coral: #ef5a3c;
  --neu-well-bg: #e6eaf0;
  --neu-raised-bg: linear-gradient(150deg, #ffffff 0%, #f1f3f7 100%);
  --neu-raised-shadow:
    -4px -4px 10px rgba(255, 255, 255, 0.92),
    4px 6px 13px rgba(15, 23, 42, 0.13),
    inset 0 1px 1px rgba(255, 255, 255, 0.98);
  --neu-well-shadow:
    inset 3px 4px 9px rgba(15, 23, 42, 0.1),
    inset -3px -3px 8px rgba(255, 255, 255, 0.88);

  border: 1px solid rgba(255, 255, 255, 0.85);
  box-shadow:
    inset 0 2px 3px rgba(255, 255, 255, 0.98),
    0 24px 54px -16px rgba(15, 23, 42, 0.24);
}

/* Recessed Week/Month Channel + Gliding Pill */
.cb-neu-seg {
  background: var(--neu-well-bg);
  box-shadow: var(--neu-well-shadow);
}

.cb-neu-seg-thumb {
  background: var(--neu-raised-bg);
  box-shadow: var(--neu-raised-shadow);
  transition: transform 300ms cubic-bezier(0.22, 1.12, 0.34, 1);
  will-change: transform;
}

/* Top-Right Reset / All Button & Bottom-Right Confirm Button */
.cb-neu-circle-btn,
.cb-neu-confirm-btn {
  background: var(--neu-raised-bg);
  color: var(--neu-muted);
  box-shadow: var(--neu-raised-shadow);
}

.cb-neu-circle-btn:hover,
.cb-neu-confirm-btn:hover {
  color: var(--neu-ink);
}

.cb-neu-circle-btn.is-active {
  color: var(--neu-coral);
}

.cb-neu-step-btn {
  color: var(--neu-muted);
  transition: color 150ms ease, background-color 150ms ease;
}

.cb-neu-step-btn:hover {
  color: var(--neu-ink);
  background: color-mix(in srgb, var(--neu-ink) 8%, transparent);
}

/* Recessed Molded Calendar Well & Bottom Info Pill */
.cb-neu-well,
.cb-neu-footer-pill {
  background: var(--neu-well-bg);
  box-shadow: var(--neu-well-shadow);
}

/* Gliding Sculpted Day Keycap inside the Well */
.cb-neu-day-thumb {
  background: var(--neu-raised-bg);
  box-shadow: var(--neu-raised-shadow);
  will-change: transform;
}

.cb-neu-day-thumb.is-gliding {
  transition: transform 340ms cubic-bezier(0.22, 1.08, 0.32, 1);
}

/* Editorial Hero Day Number Cross-Slide Transitions */
.cb-neu-num-up-enter-active,
.cb-neu-num-up-leave-active,
.cb-neu-num-down-enter-active,
.cb-neu-num-down-leave-active {
  transition: transform 200ms cubic-bezier(0.22, 1, 0.36, 1), opacity 170ms ease;
}

.cb-neu-num-up-enter-from {
  opacity: 0;
  transform: translate3d(0, 14px, 0);
}

.cb-neu-num-up-leave-to {
  opacity: 0;
  transform: translate3d(0, -14px, 0);
}

.cb-neu-num-down-enter-from {
  opacity: 0;
  transform: translate3d(0, -14px, 0);
}

.cb-neu-num-down-leave-to {
  opacity: 0;
  transform: translate3d(0, 14px, 0);
}

.cb-neu-fade-enter-active,
.cb-neu-fade-leave-active {
  transition: opacity 160ms ease, transform 180ms ease;
}

.cb-neu-fade-enter-from,
.cb-neu-fade-leave-to {
  opacity: 0;
  transform: translate3d(0, 4px, 0);
}

@media (prefers-reduced-motion: reduce) {
  .cb-neu-seg-thumb,
  .cb-neu-day-thumb.is-gliding,
  .cb-neu-well {
    transition-duration: 1ms !important;
  }
}
</style>
