<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { Activity, Gauge, Trophy } from 'lucide-vue-next'
import { formatTimerMs, type TimerStatsSummary } from '@/core/cubeTimer'
import { playWheelTickSound, unlockAudioContext } from '@/core/petSoundEngine'
import { isAndroidNative, triggerMobileHaptic } from '@/utils/mobileEnv'

export type FloppyKpiId = 'total' | 'best' | 'mean'

interface SparklineData {
  line: string
  area: string
}

const props = defineProps<{
  penaltyCounts: {
    total: number
    ok: number
    plus2: number
    dnf: number
    validRate: number
  }
  coreStats: TimerStatsSummary
  stdDevMs: number | null
  kpiSparklines: {
    count: SparklineData
    best: SparklineData
    mean: SparklineData
  }
  isEn: boolean
}>()

// Ordered front-to-back: order[0] is front (slot 0), order[1] is middle (slot 1), order[2] is back (slot 2)
const cardOrder = ref<FloppyKpiId[]>(['total', 'best', 'mean'])
const peelingId = ref<FloppyKpiId | null>(null)
const dragX = ref(0)
const dragY = ref(0)
const isDraggingFront = ref(false)

let pointerId: number | null = null
let startX = 0
let startY = 0
let dragMoved = false
let peelTimerId: ReturnType<typeof setTimeout> | null = null

const CARD_META: Array<{
  id: FloppyKpiId
  serial: string
  driveCode: string
  themeClass: string
  shutterClass: string
  accentColor: string
}> = [
  {
    id: 'total',
    serial: 'SA 001',
    driveCode: 'SA / TOT-01',
    themeClass: 'cb-floppy--obsidian',
    shutterClass: 'cb-shutter--silver',
    accentColor: '#3B82F6'
  },
  {
    id: 'best',
    serial: 'SA 002',
    driveCode: 'SA / PB-02',
    themeClass: 'cb-floppy--cobalt',
    shutterClass: 'cb-shutter--holo',
    accentColor: '#818CF8'
  },
  {
    id: 'mean',
    serial: 'SA 003',
    driveCode: 'SA / AVG-03',
    themeClass: 'cb-floppy--ivory',
    shutterClass: 'cb-shutter--copper',
    accentColor: '#EA580C'
  }
]

const cards = computed(() => CARD_META)

function slotOf(id: FloppyKpiId): number {
  return cardOrder.value.indexOf(id)
}

function triggerDeckFeedback(): void {
  if (isAndroidNative()) {
    void triggerMobileHaptic('light')
  }
  playWheelTickSound()
}

function cycleFrontToBack(fromSwipeDir?: { x: number; y: number }): void {
  if (peelingId.value !== null) return
  const frontId = cardOrder.value[0]
  if (!frontId) return

  triggerDeckFeedback()
  peelingId.value = frontId
  if (fromSwipeDir) {
    dragX.value = fromSwipeDir.x
    dragY.value = fromSwipeDir.y
  } else {
    dragX.value = 14
    dragY.value = 112
  }

  // Phase 1: front card peels downward/out (~190ms), then Phase 2: reorder to back & spring settle into slot 2
  peelTimerId = setTimeout(() => {
    const rest = cardOrder.value.filter((item) => item !== frontId)
    cardOrder.value = [...rest, frontId]
    peelingId.value = null
    dragX.value = 0
    dragY.value = 0
    peelTimerId = null
  }, 190)
}

function bringCardToFront(id: FloppyKpiId): void {
  if (peelingId.value !== null) return
  const idx = cardOrder.value.indexOf(id)
  if (idx <= 0) {
    cycleFrontToBack()
    return
  }
  triggerDeckFeedback()
  // Rotate order so the tapped card moves cleanly to slot 0 while preserving cyclic fan order
  cardOrder.value = [...cardOrder.value.slice(idx), ...cardOrder.value.slice(0, idx)]
}

function cleanupDrag(): void {
  window.removeEventListener('pointermove', onWindowPointerMove, true)
  window.removeEventListener('pointerup', onWindowPointerUp, true)
  window.removeEventListener('pointercancel', onWindowPointerUp, true)
}

function onCardPointerDown(id: FloppyKpiId, e: PointerEvent): void {
  if (e.button !== 0 || peelingId.value !== null) return
  if (slotOf(id) !== 0) return
  unlockAudioContext()
  cleanupDrag()
  isDraggingFront.value = true
  pointerId = typeof e.pointerId === 'number' ? e.pointerId : null
  startX = e.clientX
  startY = e.clientY
  dragX.value = 0
  dragY.value = 0
  dragMoved = false

  window.addEventListener('pointermove', onWindowPointerMove, true)
  window.addEventListener('pointerup', onWindowPointerUp, true)
  window.addEventListener('pointercancel', onWindowPointerUp, true)
}

function onWindowPointerMove(e: PointerEvent): void {
  if (!isDraggingFront.value) return
  if (pointerId !== null && typeof e.pointerId === 'number' && e.pointerId !== pointerId) return
  const dx = e.clientX - startX
  const dy = e.clientY - startY
  if (Math.hypot(dx, dy) > 8) {
    dragMoved = true
  }
  // Elastic damping on upward pull, fluid follow on downward / horizontal peel
  dragX.value = dx * 0.85
  dragY.value = dy < 0 ? dy * 0.25 : dy * 0.92
}

function onWindowPointerUp(e: PointerEvent): void {
  if (!isDraggingFront.value) return
  if (pointerId !== null && typeof e.pointerId === 'number' && e.pointerId !== pointerId) return
  cleanupDrag()
  isDraggingFront.value = false
  pointerId = null

  const pulledEnough = dragY.value > 48 || Math.abs(dragX.value) > 72
  if (dragMoved && pulledEnough) {
    const outX = Math.abs(dragX.value) > 72 ? Math.sign(dragX.value) * 140 : dragX.value + 16
    const outY = dragY.value > 48 ? Math.max(115, dragY.value + 44) : dragY.value + 72
    cycleFrontToBack({ x: outX, y: outY })
  } else {
    dragX.value = 0
    dragY.value = 0
  }
}

function onCardClick(id: FloppyKpiId): void {
  if (dragMoved) {
    dragMoved = false
    return
  }
  bringCardToFront(id)
}

function cardStyle(id: FloppyKpiId): Record<string, string | number> {
  const slot = slotOf(id)
  const isPeeling = peelingId.value === id

  if (isPeeling) {
    const rot = 6 + dragX.value * 0.06
    return {
      zIndex: 40,
      opacity: 0.22,
      transform: `translate3d(${dragX.value.toFixed(1)}px, ${dragY.value.toFixed(1)}px, 0) rotate(${rot.toFixed(2)}deg) scale(0.92)`,
      transition: 'transform 190ms cubic-bezier(0.32, 0, 0.67, 0), opacity 190ms ease'
    }
  }

  if (slot === 0) {
    if (isDraggingFront.value) {
      const rot = 1.6 + dragX.value * 0.045
      return {
        zIndex: 30,
        opacity: 1,
        transform: `translate3d(${dragX.value.toFixed(1)}px, ${dragY.value.toFixed(1)}px, 0) rotate(${rot.toFixed(2)}deg) scale(1.01)`,
        transition: 'none'
      }
    }
    return {
      zIndex: 30,
      opacity: 1,
      transform: 'translate3d(0px, 0px, 0) rotate(1.6deg) scale(1)',
      transition: 'transform 420ms cubic-bezier(0.22, 1.12, 0.36, 1), opacity 280ms ease, filter 280ms ease'
    }
  }

  // While front card is peeling out, rear cards proactively spring forward by 1 visual slot!
  const effectiveSlot = peelingId.value !== null ? Math.max(0, slot - 1) : slot

  if (effectiveSlot === 0) {
    return {
      zIndex: 25,
      opacity: 1,
      transform: 'translate3d(0px, 0px, 0) rotate(1.6deg) scale(1)',
      transition: 'transform 380ms cubic-bezier(0.22, 1.12, 0.36, 1), filter 280ms ease'
    }
  }

  if (effectiveSlot === 1) {
    return {
      zIndex: 20,
      opacity: 1,
      filter: 'brightness(0.92)',
      transform: 'translate3d(-7px, -24px, 0) rotate(-3.2deg) scale(0.955)',
      transition: 'transform 420ms cubic-bezier(0.22, 1.12, 0.36, 1), filter 280ms ease'
    }
  }

  return {
    zIndex: 10,
    opacity: 0.96,
    filter: 'brightness(0.84)',
    transform: 'translate3d(-14px, -46px, 0) rotate(-7.2deg) scale(0.91)',
    transition: 'transform 420ms cubic-bezier(0.22, 1.12, 0.36, 1), filter 280ms ease'
  }
}

function shortLabel(id: FloppyKpiId): string {
  if (id === 'total') return props.isEn ? 'Solves' : '还原次数'
  if (id === 'best') return props.isEn ? 'Best' : '最佳单次'
  return props.isEn ? 'Mean' : '平均成绩'
}

onBeforeUnmount(() => {
  cleanupDrag()
  if (peelTimerId !== null) {
    clearTimeout(peelTimerId)
    peelTimerId = null
  }
})
</script>

<template>
  <section
    data-testid="stats-kpi-drawer-deck"
    class="relative z-[1] isolate flex flex-col items-center px-2 pb-1 pt-[50px]"
  >
    <!-- Fanned 3.5" HD Floppy Collector Deck Stage -->
    <div class="relative mx-auto h-[248px] w-full max-w-[322px] select-none">
      <article
        v-for="card in cards"
        :key="card.id"
        :data-testid="`stats-kpi-card-${card.id}`"
        :data-slot="slotOf(card.id)"
        :data-active="slotOf(card.id) === 0 ? 'true' : 'false'"
        :data-expanded="slotOf(card.id) === 0 ? 'true' : 'false'"
        role="button"
        tabindex="0"
        :aria-label="shortLabel(card.id)"
        class="cb-floppy-card absolute inset-0 flex cursor-pointer flex-col justify-between p-3 touch-pan-x will-change-transform"
        :class="[card.themeClass, slotOf(card.id) === 0 ? 'is-front-card touch-none' : '']"
        :style="cardStyle(card.id)"
        @pointerdown="(e) => onCardPointerDown(card.id, e)"
        @click="onCardClick(card.id)"
        @keydown.enter.prevent="bringCardToFront(card.id)"
        @keydown.space.prevent="bringCardToFront(card.id)"
      >
        <!-- Top Hardware Rim: Track Arrow + Metallic Sliding Shutter + HD Chamfer Badge -->
        <div class="relative flex items-start justify-between gap-2">
          <!-- Left Recessed Grip & Direction Triangle -->
          <div class="flex flex-col items-start gap-1 pt-0.5">
            <span class="cb-floppy-arrow text-[7px] leading-none opacity-65">▲</span>
            <div class="cb-floppy-vents flex gap-[2px] rounded-[3px] px-1 py-0.5">
              <span v-for="i in 5" :key="i" class="h-2.5 w-[2px] rounded-full opacity-55" style="background: currentColor" />
            </div>
          </div>

          <!-- Center Brushed Metallic / Holographic Sliding Shutter -->
          <div
            class="cb-floppy-shutter relative -mt-3 flex h-[60px] w-[144px] items-stretch justify-between overflow-hidden rounded-b-[7px] px-2.5 py-1.5"
            :class="card.shutterClass"
          >
            <!-- Left Side of Shutter: Micro Globe Grid + 3.5" 2HD Spec -->
            <div class="flex flex-col justify-between">
              <svg viewBox="0 0 24 14" class="h-[13px] w-[22px] opacity-80" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true">
                <ellipse cx="12" cy="7" rx="10" ry="5.5" />
                <ellipse cx="12" cy="7" rx="5.2" ry="5.5" />
                <line x1="2" y1="7" x2="22" y2="7" />
                <line x1="12" y1="1.5" x2="12" y2="12.5" />
              </svg>
              <div class="font-mono text-[6.5px] font-bold leading-tight tracking-wider opacity-75">
                <div>3.5" 2HD</div>
                <div>{{ card.driveCode }}</div>
              </div>
            </div>

            <!-- Right Magnetic Read Slot Window -->
            <div class="cb-shutter-window my-0.5 w-[22px] rounded-[2px]" />
          </div>

          <!-- Top-Right Industrial HD Mark + Micro Status Bar -->
          <div class="flex flex-col items-end gap-1.5 pr-1.5 pt-0.5">
            <span class="font-mono text-[13px] font-black italic leading-none tracking-tighter opacity-75">HD</span>
            <div class="flex items-center gap-0.5">
              <span class="h-[3px] w-4 rounded-full" :style="{ background: card.accentColor }" />
              <span class="h-[3px] w-[3px] rounded-full opacity-45" style="background: currentColor" />
              <span class="h-[3px] w-[3px] rounded-full opacity-45" style="background: currentColor" />
            </div>
          </div>
        </div>

        <!-- Lower Recessed Telemetry Label Screen -->
        <div class="cb-floppy-screen relative mt-2.5 flex flex-1 flex-col justify-between overflow-hidden rounded-[10px] px-3.5 py-2.5">
          <!-- Subtle Topographic Contour Background Lines -->
          <svg
            viewBox="0 0 280 120"
            class="pointer-events-none absolute inset-0 h-full w-full opacity-[0.12]"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path d="M-10 42 Q 70 10, 140 52 T 290 44" fill="none" stroke="currentColor" stroke-width="1" />
            <path d="M-10 56 Q 70 24, 140 66 T 290 58" fill="none" stroke="currentColor" stroke-width="1" />
            <path d="M-10 70 Q 70 38, 140 80 T 290 72" fill="none" stroke="currentColor" stroke-width="1" />
          </svg>

          <!-- Registration Crosshair Ticks -->
          <span aria-hidden="true" class="pointer-events-none absolute left-2 top-1.5 font-mono text-[9px] opacity-35">+</span>
          <span aria-hidden="true" class="pointer-events-none absolute right-2 top-1.5 font-mono text-[9px] opacity-35">+</span>

          <!-- Card 1 Content: Total Solves -->
          <template v-if="card.id === 'total'">
            <div class="relative z-10 flex items-start justify-between gap-2 pt-1">
              <div>
                <div class="text-[11px] font-semibold tracking-wide opacity-70">
                  {{ isEn ? 'Total Solves' : '还原次数' }}
                </div>
                <div data-testid="stats-kpi-total" class="mt-0.5 font-mono text-[32px] font-bold leading-none tracking-tight tabular-nums">
                  {{ penaltyCounts.total }}
                </div>
                <div class="mt-2 flex flex-wrap items-center gap-2 text-[10.5px] font-medium tabular-nums">
                  <span class="inline-flex items-center gap-1 text-emerald-400">
                    <span class="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    {{ penaltyCounts.ok }} {{ isEn ? 'OK' : '有效' }}
                  </span>
                  <span class="inline-flex items-center gap-1 text-amber-400">
                    <span class="h-1.5 w-1.5 rounded-full bg-amber-400" />
                    {{ penaltyCounts.plus2 }} +2
                  </span>
                  <span class="inline-flex items-center gap-1 text-rose-400">
                    <span class="h-1.5 w-1.5 rounded-full bg-rose-400" />
                    {{ penaltyCounts.dnf }} DNF
                  </span>
                </div>
              </div>
              <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-500/20 text-blue-300">
                <Activity class="h-4 w-4" />
              </div>
            </div>

            <svg viewBox="0 0 260 32" class="relative z-10 mt-1 h-7 w-full overflow-visible" preserveAspectRatio="none">
              <defs>
                <linearGradient id="cb-floppy-spark-blue" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="#60A5FA" stop-opacity="0.38" />
                  <stop offset="100%" stop-color="#60A5FA" stop-opacity="0" />
                </linearGradient>
              </defs>
              <path :d="kpiSparklines.count.area" fill="url(#cb-floppy-spark-blue)" />
              <path :d="kpiSparklines.count.line" fill="none" stroke="#60A5FA" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </template>

          <!-- Card 2 Content: Best Single -->
          <template v-else-if="card.id === 'best'">
            <div class="relative z-10 flex items-start justify-between gap-2 pt-1">
              <div>
                <div class="text-[11px] font-semibold tracking-wide opacity-75">
                  {{ isEn ? 'Best Single' : '最佳单次' }}
                </div>
                <div data-testid="stats-kpi-best" class="mt-0.5 font-mono text-[32px] font-bold leading-none tracking-tight tabular-nums">
                  {{ formatTimerMs(coreStats.best) }}<span v-if="coreStats.best !== null" class="ml-0.5 text-sm font-medium opacity-75">s</span>
                </div>
                <div class="mt-2 space-y-0.5 text-[10.5px] tabular-nums opacity-85">
                  <div>
                    {{ isEn ? 'Best Ao5' : '最佳 Ao5' }} <span class="font-mono font-semibold">{{ formatTimerMs(coreStats.bestAo5) }}</span>
                    · Ao12 <span class="font-mono font-semibold">{{ formatTimerMs(coreStats.ao12) }}</span>
                  </div>
                  <div class="text-emerald-300">
                    {{ isEn ? 'Valid rate' : '有效复原率' }} <span class="font-mono font-semibold">{{ penaltyCounts.validRate }}%</span>
                  </div>
                </div>
              </div>
              <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/15 text-amber-200">
                <Trophy class="h-4 w-4" />
              </div>
            </div>

            <svg viewBox="0 0 260 32" class="relative z-10 mt-1 h-7 w-full overflow-visible" preserveAspectRatio="none">
              <defs>
                <linearGradient id="cb-floppy-spark-holo" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stop-color="#F472B6" />
                  <stop offset="50%" stop-color="#38BDF8" />
                  <stop offset="100%" stop-color="#FACC15" />
                </linearGradient>
                <linearGradient id="cb-floppy-area-holo" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="#38BDF8" stop-opacity="0.3" />
                  <stop offset="100%" stop-color="#38BDF8" stop-opacity="0" />
                </linearGradient>
              </defs>
              <path :d="kpiSparklines.best.area" fill="url(#cb-floppy-area-holo)" />
              <path :d="kpiSparklines.best.line" fill="none" stroke="url(#cb-floppy-spark-holo)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </template>

          <!-- Card 3 Content: Global Mean -->
          <template v-else>
            <div class="relative z-10 flex items-start justify-between gap-2 pt-1">
              <div>
                <div class="text-[11px] font-semibold tracking-wide opacity-65">
                  {{ isEn ? 'Global Mean' : '平均成绩' }}
                </div>
                <div data-testid="stats-kpi-mean" class="mt-0.5 font-mono text-[32px] font-bold leading-none tracking-tight tabular-nums">
                  {{ formatTimerMs(coreStats.mean) }}<span v-if="coreStats.mean !== null" class="ml-0.5 text-sm font-medium opacity-65">s</span>
                </div>
                <div class="mt-2 space-y-0.5 text-[10.5px] tabular-nums opacity-75">
                  <div>
                    {{ isEn ? 'Current Ao5' : '当前 Ao5' }} <span class="font-mono font-semibold">{{ formatTimerMs(coreStats.ao5) }}</span>
                  </div>
                  <div>
                    {{ isEn ? 'Std Dev' : '稳定波动' }} <span class="font-mono font-semibold">±{{ formatTimerMs(stdDevMs) }}s</span>
                  </div>
                </div>
              </div>
              <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-orange-500/15 text-orange-600">
                <Gauge class="h-4 w-4" />
              </div>
            </div>

            <svg viewBox="0 0 260 32" class="relative z-10 mt-1 h-7 w-full overflow-visible" preserveAspectRatio="none">
              <defs>
                <linearGradient id="cb-floppy-spark-copper" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="#EA580C" stop-opacity="0.28" />
                  <stop offset="100%" stop-color="#EA580C" stop-opacity="0" />
                </linearGradient>
              </defs>
              <path :d="kpiSparklines.mean.area" fill="url(#cb-floppy-spark-copper)" />
              <path :d="kpiSparklines.mean.line" fill="none" stroke="#EA580C" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </template>

          <!-- Bottom Collector Footer: Label Title + Barcode + Serial Number -->
          <div class="relative z-10 mt-1 flex items-center justify-between gap-2 pt-0.5">
            <span class="font-serif text-[12px] font-semibold tracking-tight opacity-85">
              {{ shortLabel(card.id) }}
            </span>
            <div class="flex items-center gap-1.5 opacity-70">
              <span class="cb-floppy-barcode inline-block h-[10px] w-[42px]" aria-hidden="true" />
              <span class="font-mono text-[8.5px] font-bold tracking-wider">{{ card.serial }}</span>
            </div>
          </div>
        </div>
      </article>
    </div>

    <!-- Compact Deck Index Pills + Swipe/Tap Hint -->
    <div class="mt-4 flex flex-wrap items-center justify-center gap-1.5">
      <button
        v-for="card in cards"
        :key="`pill-${card.id}`"
        type="button"
        class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-all active:scale-95"
        :style="
          slotOf(card.id) === 0
            ? {
                background: 'var(--accent-soft)',
                color: 'var(--accent)',
                borderColor: 'color-mix(in srgb, var(--accent) 48%, transparent)'
              }
            : {
                background: 'var(--bg-surface-muted)',
                color: 'var(--text-muted)',
                borderColor: 'var(--border-subtle)'
              }
        "
        @click="bringCardToFront(card.id)"
      >
        <span class="h-1.5 w-1.5 rounded-full" :style="{ background: card.accentColor }" />
        <span>{{ shortLabel(card.id) }}</span>
      </button>
    </div>
  </section>
</template>

<style scoped>
/* 3.5" 2HD Floppy Disk Hardware Chassis */
.cb-floppy-card {
  border-radius: 13px 4px 13px 13px;
  clip-path: polygon(0 0, calc(100% - 16px) 0, 100% 16px, 100% 100%, 0 100%);
  box-shadow:
    0 18px 34px -12px rgba(0, 0, 0, 0.56),
    0 4px 12px -4px rgba(0, 0, 0, 0.34),
    inset 0 1px 0 rgba(255, 255, 255, 0.24),
    inset 0 -2px 0 rgba(0, 0, 0, 0.28);
}

/* Shell 1: Obsidian Matte Graphite (Figma-inspired dark floppy) */
.cb-floppy--obsidian {
  color: #f1f5f9;
  background: linear-gradient(155deg, #252830 0%, #171920 55%, #111318 100%);
  border: 1px solid rgba(255, 255, 255, 0.14);
}
.cb-floppy--obsidian .cb-floppy-screen {
  color: #f8fafc;
  background: linear-gradient(180deg, #101218 0%, #0b0d12 100%);
  border: 1px solid rgba(255, 255, 255, 0.1);
  box-shadow: inset 0 2px 8px rgba(0, 0, 0, 0.55);
}

/* Shell 2: Electric Cobalt / Royal Indigo (Slack-inspired vibrant floppy) */
.cb-floppy--cobalt {
  color: #eef2ff;
  background: linear-gradient(155deg, #4b43e8 0%, #372fc8 52%, #261f9e 100%);
  border: 1px solid rgba(199, 210, 254, 0.26);
}
.cb-floppy--cobalt .cb-floppy-screen {
  color: #f8fafc;
  background: linear-gradient(180deg, rgba(20, 16, 66, 0.92) 0%, rgba(13, 10, 48, 0.96) 100%);
  border: 1px solid rgba(165, 180, 252, 0.22);
  box-shadow: inset 0 2px 10px rgba(8, 6, 36, 0.6);
}

/* Shell 3: Warm Retro Titanium Ivory (Claude-inspired iconic floppy) */
.cb-floppy--ivory {
  color: #292524;
  background: linear-gradient(155deg, #f3efe6 0%, #e5dfd2 56%, #d5cec0 100%);
  border: 1px solid rgba(255, 255, 255, 0.72);
  box-shadow:
    0 18px 34px -12px rgba(0, 0, 0, 0.42),
    inset 0 1px 0 rgba(255, 255, 255, 0.92),
    inset 0 -2px 0 rgba(120, 113, 108, 0.24);
}
.cb-floppy--ivory .cb-floppy-screen {
  color: #1c1917;
  background: linear-gradient(180deg, #faf8f3 0%, #efebe1 100%);
  border: 1px solid rgba(120, 113, 108, 0.22);
  box-shadow: inset 0 1px 4px rgba(120, 113, 108, 0.16);
}

/* Brushed Metallic & Holographic Shutters */
.cb-floppy-shutter {
  box-shadow:
    0 4px 10px rgba(0, 0, 0, 0.32),
    inset 0 1px 0 rgba(255, 255, 255, 0.65),
    inset 0 -1px 2px rgba(0, 0, 0, 0.28);
}

.cb-shutter--silver {
  color: #0f172a;
  background: linear-gradient(115deg, #cbd5e1 0%, #f8fafc 32%, #94a3b8 62%, #e2e8f0 84%, #64748b 100%);
}
.cb-shutter--silver .cb-shutter-window {
  background: linear-gradient(180deg, #0f172a 0%, #1e293b 100%);
  box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.8);
}

.cb-shutter--holo {
  color: #1e1b4b;
  background: linear-gradient(112deg, #c084fc 0%, #f472b6 28%, #fde047 58%, #67e8f9 84%, #a78bfa 100%);
}
.cb-shutter--holo .cb-shutter-window {
  background: linear-gradient(180deg, #1e1b4b 0%, #312e81 100%);
  box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.7);
}

.cb-shutter--copper {
  color: #2c1205;
  background: linear-gradient(115deg, #fb923c 0%, #fdba74 28%, #ea580c 60%, #f97316 84%, #9a3412 100%);
}
.cb-shutter--copper .cb-shutter-window {
  background: linear-gradient(180deg, #b8b0a2 0%, #989082 100%);
  box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.35);
}

/* Barcode Stripe Texture */
.cb-floppy-barcode {
  background-image: repeating-linear-gradient(
    90deg,
    currentColor 0px,
    currentColor 1.5px,
    transparent 1.5px,
    transparent 3px,
    currentColor 3px,
    currentColor 3.8px,
    transparent 3.8px,
    transparent 5.5px,
    currentColor 5.5px,
    currentColor 7.5px,
    transparent 7.5px,
    transparent 9px
  );
}
</style>
