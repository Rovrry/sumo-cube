<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from '@/i18n'
import { getLocalDateKey } from '@/core/cubeTimer'
import { playWheelTickSound, unlockAudioContext } from '@/core/petSoundEngine'
import { isAndroidNative, triggerMobileHaptic, useViewportLayout } from '@/utils/mobileEnv'

export interface GlassDateReelPreset {
  id: 'all' | 'confirm'
  labelZh: string
  labelEn: string
  tone: 'orange' | 'crystal'
}

const props = withDefaults(
  defineProps<{
    modelValue: Date
    activeFilter: string
    solveCountOnDate?: number
    totalSolves?: number
    glassEnabled?: boolean
  }>(),
  {
    solveCountOnDate: 0,
    totalSolves: 0,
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

const ROW_H = 34
const VISIBLE_RADIUS = 3
const YEAR_START = 2020
const YEAR_END = 2032

const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTHS_ZH = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月']
const WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const WEEKDAYS_ZH = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']

const YEARS = Array.from({ length: YEAR_END - YEAR_START + 1 }, (_, i) => YEAR_START + i)

type ColumnKey = 'year' | 'month' | 'day'

const selectedYear = ref(props.modelValue.getFullYear())
const selectedMonth = ref(props.modelValue.getMonth()) // 0..11
const selectedDay = ref(props.modelValue.getDate()) // 1..31

const daysInSelectedMonth = computed(() => new Date(selectedYear.value, selectedMonth.value + 1, 0).getDate())
const DAYS = computed(() => Array.from({ length: daysInSelectedMonth.value }, (_, i) => i + 1))

const animPos = ref<Record<ColumnKey, number>>({
  year: Math.max(0, YEARS.indexOf(selectedYear.value)),
  month: selectedMonth.value,
  day: selectedDay.value - 1
})

const targetPos = ref<Record<ColumnKey, number>>({ ...animPos.value })
const velocity: Record<ColumnKey, number> = {
  year: 0,
  month: 0,
  day: 0
}

let draggingCol: ColumnKey | null = null
let activePointerId: number | null = null
let dragStartY = 0
let dragStartPos = 0
let lastDragY = 0
let lastDragTime = 0
let dragVelocity = 0
let dragMoved = false
let rafId: number | null = null
let lastFrameTime = 0
let lastTickFeedbackAt = 0
const lastDetentSlot: Record<ColumnKey, number> = {
  year: Math.round(animPos.value.year),
  month: Math.round(animPos.value.month),
  day: Math.round(animPos.value.day)
}

function maybeTriggerWheelDetent(col: ColumnKey, pos: number, force = false) {
  const snapped = Math.round(pos)
  if (!force && snapped === lastDetentSlot[col]) return
  lastDetentSlot[col] = snapped

  if (!isAndroidNative() && !isAndroidTouchMode.value) return
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
  if (now - lastTickFeedbackAt < 26) return
  lastTickFeedbackAt = now

  void triggerMobileHaptic('light')
  playWheelTickSound()
}

interface ColumnConfig {
  key: ColumnKey
  widthClass: string
  items: string[]
  loop: boolean
}

const columns = computed<ColumnConfig[]>(() => {
  const yearItems = YEARS.map((y) => (isEn.value ? String(y) : `${y}年`))
  const monthItems = isEn.value ? MONTHS_EN : MONTHS_ZH
  const dayItems = DAYS.value.map((d) => (isEn.value ? String(d) : `${d}日`))

  if (isEn.value) {
    return [
      { key: 'month', widthClass: 'w-[64px]', items: monthItems, loop: true },
      { key: 'day', widthClass: 'w-[54px]', items: dayItems, loop: true },
      { key: 'year', widthClass: 'w-[76px]', items: yearItems, loop: false }
    ]
  }
  return [
    { key: 'year', widthClass: 'w-[86px]', items: yearItems, loop: false },
    { key: 'month', widthClass: 'w-[66px]', items: monthItems, loop: true },
    { key: 'day', widthClass: 'w-[66px]', items: dayItems, loop: true }
  ]
})

function columnCount(col: ColumnKey): number {
  if (col === 'year') return YEARS.length
  if (col === 'month') return 12
  return daysInSelectedMonth.value
}

function columnLoop(col: ColumnKey): boolean {
  return col !== 'year'
}

function wrapIndex(idx: number, len: number): number {
  return ((idx % len) + len) % len
}

function clampIndex(idx: number, len: number): number {
  return Math.max(0, Math.min(len - 1, idx))
}

function shortestDelta(from: number, to: number, len: number): number {
  let d = (((to - from) % len) + len) % len
  if (d > len / 2) d -= len
  return d
}

function emitCurrentDate(syncFilter = true) {
  const maxD = daysInSelectedMonth.value
  if (selectedDay.value > maxD) {
    selectedDay.value = maxD
    targetPos.value.day = maxD - 1
  }
  const next = new Date(selectedYear.value, selectedMonth.value, selectedDay.value, 12, 0, 0, 0)
  emit('update:modelValue', next)
  if (syncFilter) {
    emit('select-date-filter', getLocalDateKey(next))
  }
}

function commitColumnIndex(col: ColumnKey, rawIdx: number, syncFilter = true) {
  const len = columnCount(col)
  const loop = columnLoop(col)
  const norm = loop ? wrapIndex(Math.round(rawIdx), len) : clampIndex(Math.round(rawIdx), len)

  if (col === 'year') {
    selectedYear.value = YEARS[norm] ?? YEARS[0]
  } else if (col === 'month') {
    selectedMonth.value = norm
  } else {
    selectedDay.value = norm + 1
  }

  const maxDay = daysInSelectedMonth.value
  if (selectedDay.value > maxDay) {
    selectedDay.value = maxDay
    targetPos.value.day = maxDay - 1
  }

  if (loop) {
    const cur = animPos.value[col]
    targetPos.value[col] = cur + shortestDelta(cur, norm, len)
  } else {
    targetPos.value[col] = norm
  }
  wakeAnimation()
  emitCurrentDate(syncFilter)
}

function syncFromDate(d: Date, animate = true) {
  const yIdx = clampIndex(YEARS.indexOf(d.getFullYear()), YEARS.length)
  const mIdx = d.getMonth()
  const dIdx = d.getDate() - 1

  selectedYear.value = YEARS[yIdx] ?? d.getFullYear()
  selectedMonth.value = mIdx
  selectedDay.value = dIdx + 1

  const nextTargets: Record<ColumnKey, number> = {
    year: yIdx,
    month: animate ? animPos.value.month + shortestDelta(animPos.value.month, mIdx, 12) : mIdx,
    day: animate ? animPos.value.day + shortestDelta(animPos.value.day, dIdx, daysInSelectedMonth.value) : dIdx
  }

  targetPos.value = nextTargets
  if (!animate) {
    animPos.value = { ...nextTargets }
  } else {
    wakeAnimation()
  }
  lastDetentSlot.year = Math.round(nextTargets.year)
  lastDetentSlot.month = Math.round(nextTargets.month)
  lastDetentSlot.day = Math.round(nextTargets.day)
}

watch(
  () => props.modelValue.getTime(),
  () => {
    if (draggingCol) return
    const same =
      props.modelValue.getFullYear() === selectedYear.value &&
      props.modelValue.getMonth() === selectedMonth.value &&
      props.modelValue.getDate() === selectedDay.value
    if (!same) {
      syncFromDate(props.modelValue, true)
    }
  }
)

function wakeAnimation() {
  if (rafId !== null || typeof requestAnimationFrame === 'undefined') return
  lastFrameTime = performance.now()
  rafId = requestAnimationFrame(stepSpring)
}

function stepSpring(now: number) {
  const dt = Math.min(0.032, Math.max(0.001, (now - lastFrameTime) / 1000))
  lastFrameTime = now
  let active = false

  const cols: ColumnKey[] = ['year', 'month', 'day']
  const stiffness = 210
  const damping = 26

  for (const col of cols) {
    if (draggingCol === col) continue
    const x = animPos.value[col]
    const target = targetPos.value[col]
    const v = velocity[col]
    const force = (target - x) * stiffness - v * damping
    const nextV = v + force * dt
    const nextX = x + nextV * dt

    if (Math.abs(target - nextX) < 0.002 && Math.abs(nextV) < 0.008) {
      const len = columnCount(col)
      const settled = columnLoop(col) ? wrapIndex(Math.round(target), len) : clampIndex(Math.round(target), len)
      animPos.value[col] = settled
      targetPos.value[col] = settled
      velocity[col] = 0
      lastDetentSlot[col] = Math.round(settled)
    } else {
      animPos.value[col] = nextX
      velocity[col] = nextV
      maybeTriggerWheelDetent(col, nextX)
      active = true
    }
  }

  if (active) {
    rafId = requestAnimationFrame(stepSpring)
  } else {
    rafId = null
  }
}

function visibleSlots(col: ColumnConfig) {
  const pos = animPos.value[col.key]
  const centerIdx = Math.round(pos)
  const len = col.items.length
  const slots: Array<{
    key: string
    label: string
    rawIndex: number
    isCenter: boolean
    style: Record<string, string | number>
  }> = []

  for (let d = -VISIBLE_RADIUS; d <= VISIBLE_RADIUS; d++) {
    const raw = centerIdx + d
    if (!col.loop && (raw < 0 || raw >= len)) continue
    const idx = col.loop ? wrapIndex(raw, len) : raw
    const offset = raw - pos
    const absOff = Math.abs(offset)
    if (absOff > VISIBLE_RADIUS + 0.4) continue

    const angleDeg = -offset * 21.5
    const translateY = Math.sin((offset * 21.5 * Math.PI) / 180) * 90
    const scale = Math.max(0.76, 1.04 - absOff * 0.085)
    const opacity = absOff < 0.45 ? 1 : Math.max(0.14, 0.72 - (absOff - 0.45) * 0.23)

    slots.push({
      key: `${col.key}-${raw}`,
      label: col.items[idx] ?? '',
      rawIndex: raw,
      isCenter: absOff < 0.45,
      style: {
        transform: `translate3d(0, ${translateY.toFixed(2)}px, 0) rotateX(${angleDeg.toFixed(2)}deg) scale(${scale.toFixed(3)})`,
        opacity: Number(opacity.toFixed(3))
      }
    })
  }
  return slots
}

function cleanupDragListeners() {
  window.removeEventListener('pointermove', onWindowPointerMove, true)
  window.removeEventListener('pointerup', onWindowPointerUp, true)
  window.removeEventListener('pointercancel', onWindowPointerUp, true)
  window.removeEventListener('blur', onWindowBlur)
}

function endDrag(commitInertia: boolean) {
  if (!draggingCol) return
  const col = draggingCol
  const moved = dragMoved
  draggingCol = null
  activePointerId = null
  cleanupDragListeners()

  if (!moved || !commitInertia) return
  const projected = animPos.value[col] + Math.max(-5, Math.min(5, dragVelocity * 0.14))
  velocity[col] = Math.max(-14, Math.min(14, dragVelocity * 0.35))
  commitColumnIndex(col, Math.round(projected), true)
}

function onColPointerDown(col: ColumnKey, e: PointerEvent) {
  if (e.button !== 0) return
  e.preventDefault()
  if (isAndroidNative() || isAndroidTouchMode.value) {
    unlockAudioContext()
  }
  cleanupDragListeners()
  draggingCol = col
  activePointerId = e.pointerId
  dragStartY = e.clientY
  lastDragY = e.clientY
  lastDragTime = performance.now()
  dragStartPos = animPos.value[col]
  lastDetentSlot[col] = Math.round(dragStartPos)
  dragVelocity = 0
  dragMoved = false
  velocity[col] = 0
  // Capture-phase listeners guarantee drag ALWAYS ends even if any container stops pointerup bubbling
  window.addEventListener('pointermove', onWindowPointerMove, true)
  window.addEventListener('pointerup', onWindowPointerUp, true)
  window.addEventListener('pointercancel', onWindowPointerUp, true)
  window.addEventListener('blur', onWindowBlur)
}

function onWindowPointerMove(e: PointerEvent) {
  if (!draggingCol) return
  if (activePointerId !== null && e.pointerId !== activePointerId) return
  // Safety guard: if primary button is no longer pressed, terminate drag immediately so hover never spins the wheel
  if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
    endDrag(true)
    return
  }

  const dy = e.clientY - dragStartY
  if (Math.abs(dy) > 4) dragMoved = true

  const now = performance.now()
  const dt = Math.max(8, now - lastDragTime)
  dragVelocity = (lastDragY - e.clientY) / ROW_H / (dt / 1000)
  lastDragY = e.clientY
  lastDragTime = now

  const col = draggingCol
  const len = columnCount(col)
  let nextPos = dragStartPos - dy / ROW_H
  if (!columnLoop(col)) {
    if (nextPos < 0) nextPos = nextPos * 0.25
    else if (nextPos > len - 1) nextPos = len - 1 + (nextPos - (len - 1)) * 0.25
  }
  animPos.value[col] = nextPos
  targetPos.value[col] = nextPos
  maybeTriggerWheelDetent(col, nextPos)
}

function onWindowPointerUp(e: PointerEvent) {
  if (!draggingCol) return
  if (activePointerId !== null && e.pointerId !== activePointerId) return
  endDrag(true)
}

function onWindowBlur() {
  endDrag(false)
}

function onColWheel(col: ColumnKey, e: WheelEvent) {
  e.preventDefault()
  const step = e.deltaY > 0 ? 1 : -1
  const nextIdx = Math.round(targetPos.value[col]) + step
  maybeTriggerWheelDetent(col, nextIdx)
  commitColumnIndex(col, nextIdx, true)
}

function onSlotClick(col: ColumnKey, rawIndex: number) {
  if (dragMoved) {
    dragMoved = false
    return
  }
  endDrag(false)
  maybeTriggerWheelDetent(col, rawIndex)
  commitColumnIndex(col, rawIndex, true)
}

function onColKeydown(col: ColumnKey, e: KeyboardEvent) {
  if (e.key === 'ArrowUp') {
    e.preventDefault()
    const nextIdx = Math.round(targetPos.value[col]) - 1
    maybeTriggerWheelDetent(col, nextIdx)
    commitColumnIndex(col, nextIdx, true)
  } else if (e.key === 'ArrowDown') {
    e.preventDefault()
    const nextIdx = Math.round(targetPos.value[col]) + 1
    maybeTriggerWheelDetent(col, nextIdx)
    commitColumnIndex(col, nextIdx, true)
  }
}

function applyPreset(preset: 'all' | 'confirm') {
  endDrag(false)
  if (isAndroidNative() || isAndroidTouchMode.value) {
    void triggerMobileHaptic('light')
  }
  if (preset === 'all') {
    const now = new Date()
    syncFromDate(now, true)
    emit('update:modelValue', now)
    emit('select-date-filter', 'all')
    emit('close')
  } else {
    emitCurrentDate(true)
    emit('close')
  }
}

const currentSelectedDateKey = computed(() => {
  const m = String(selectedMonth.value + 1).padStart(2, '0')
  const d = String(selectedDay.value).padStart(2, '0')
  return `${selectedYear.value}-${m}-${d}`
})

const formattedSummary = computed(() => {
  const d = new Date(selectedYear.value, selectedMonth.value, selectedDay.value)
  const weekday = isEn.value ? WEEKDAYS_EN[d.getDay()] : WEEKDAYS_ZH[d.getDay()]
  if (isEn.value) {
    return `${weekday}, ${MONTHS_EN[selectedMonth.value]} ${selectedDay.value}, ${selectedYear.value}`
  }
  return `${selectedYear.value}年${selectedMonth.value + 1}月${selectedDay.value}日 · ${weekday}`
})

const presets: GlassDateReelPreset[] = [
  { id: 'all', labelZh: '全部日期', labelEn: 'All Dates', tone: 'crystal' },
  { id: 'confirm', labelZh: '确定', labelEn: 'Confirm', tone: 'orange' }
]

function isPresetActive(id: 'all' | 'confirm'): boolean {
  if (id === 'all') return props.activeFilter === 'all'
  return props.activeFilter === currentSelectedDateKey.value
}

onMounted(() => {
  syncFromDate(props.modelValue, false)
})

onBeforeUnmount(() => {
  if (rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(rafId)
    rafId = null
  }
  cleanupDragListeners()
})
</script>

<template>
  <div
    data-testid="glass-date-reel"
    class="cb-date-reel-card w-[296px] max-w-[calc(100vw-24px)] select-none rounded-2xl p-4"
  >
    <!-- 3D Cylindrical Drum Stage (Year · Month · Day) -->
    <div class="cb-date-reel-stage relative mx-auto flex h-[204px] items-center justify-center overflow-hidden">
      <!-- Centered Liquid Glass Magnifying Selection Bar -->
      <div
        data-glass-host=""
        class="cb-date-reel-lens pointer-events-none absolute inset-x-1 top-1/2 z-10 h-[36px] -translate-y-1/2 rounded-[11px]"
      >
        <span
          v-if="glassEnabled"
          aria-hidden="true"
          data-glass-highlight=""
          class="pointer-events-none absolute -inset-[1px] rounded-[11px]"
        />
      </div>

      <!-- 3 Rotating 3D Date Columns -->
      <div class="relative z-20 flex items-center justify-center gap-1.5">
        <div
          v-for="col in columns"
          :key="col.key"
          :data-testid="`date-reel-col-${col.key}`"
          role="spinbutton"
          tabindex="0"
          :aria-label="col.key"
          class="cb-date-reel-col relative h-[204px] cursor-ns-resize outline-none"
          :class="col.widthClass"
          @pointerdown="(e) => onColPointerDown(col.key, e)"
          @wheel="(e) => onColWheel(col.key, e)"
          @keydown="(e) => onColKeydown(col.key, e)"
        >
          <button
            v-for="slot in visibleSlots(col)"
            :key="slot.key"
            type="button"
            tabindex="-1"
            class="cb-date-reel-slot absolute inset-x-0 top-1/2 -mt-[17px] flex h-[34px] items-center justify-center text-center font-mono tabular-nums"
            :class="slot.isCenter ? 'is-center text-[15.5px] font-semibold' : 'text-[14px] font-medium'"
            :style="slot.style"
            @click="onSlotClick(col.key, slot.rawIndex)"
          >
            {{ slot.label }}
          </button>
        </div>
      </div>
    </div>

    <!-- Tactile Glossy Liquid Glass Action Pills (All Dates / Confirm) -->
    <div class="mt-3 flex items-center justify-center gap-2.5">
      <button
        v-for="p in presets"
        :key="p.id"
        type="button"
        :data-testid="`date-reel-preset-${p.id}`"
        class="cb-reel-pill relative min-w-[92px] rounded-full px-4 py-1.5 text-[12px] font-semibold transition-transform active:scale-95"
        :class="[`cb-reel-pill--${p.tone}`, isPresetActive(p.id) ? 'is-active' : '']"
        @click="applyPreset(p.id)"
      >
        {{ isEn ? p.labelEn : p.labelZh }}
      </button>
    </div>

    <!-- Live Formatted Date Summary & Solve Count Footer -->
    <div class="mt-3 flex flex-col items-center gap-1 text-center">
      <div data-testid="date-reel-summary" class="text-[12px] font-medium tabular-nums" style="color: var(--text-secondary)">
        {{ formattedSummary }}
      </div>
      <div class="text-[10.5px] tabular-nums" style="color: var(--text-muted)">
        <template v-if="activeFilter === 'all'">
          {{ isEn ? `All dates (${totalSolves} solves) · Scroll or drag to filter` : `全部日期（共 ${totalSolves} 条成绩）· 滚轮或拖拽筛选日期` }}
        </template>
        <template v-else>
          {{
            isEn
              ? `Filtered ${currentSelectedDateKey} · ${solveCountOnDate} solves`
              : `已按 ${currentSelectedDateKey} 筛选 · 当日 ${solveCountOnDate} 条成绩`
          }}
        </template>
      </div>
    </div>
  </div>
</template>
