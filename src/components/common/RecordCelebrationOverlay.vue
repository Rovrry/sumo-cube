<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Sparkles, Trophy, X } from 'lucide-vue-next'
import ModalWaterGlass from '@/components/common/ModalWaterGlass.vue'
import PrismaticShockwaveCanvas from '@/components/common/PrismaticShockwaveCanvas.vue'
import { MODE_SHORT_LABELS } from '@/config/cubeModes'
import { useI18n } from '@/i18n'
import { useCelebrationStore } from '@/stores/celebrationStore'
import { useSettingStore } from '@/stores/settingStore'

const celebration = useCelebrationStore()
const settings = useSettingStore()
const { isEn } = useI18n()

const cardRef = ref<HTMLDivElement | null>(null)
const waterGlassRef = ref<InstanceType<typeof ModalWaterGlass> | null>(null)
const shockwaveRef = ref<InstanceType<typeof PrismaticShockwaveCanvas> | null>(null)

// Pointer-tracking crystalline specular highlight & subtle 3D tilt
const sheenX = ref(50)
const sheenY = ref(28)
const tiltX = ref(0)
const tiltY = ref(0)
const isInteracting = ref(false)
const achievedTimeStr = ref('')
const chromaticFlashActive = ref(false)
let chromaticTimer: ReturnType<typeof setTimeout> | null = null

function triggerChromaticHeroFlash() {
  chromaticFlashActive.value = false
  if (chromaticTimer !== null) clearTimeout(chromaticTimer)
  chromaticFlashActive.value = true
  chromaticTimer = setTimeout(() => {
    chromaticFlashActive.value = false
    chromaticTimer = null
  }, 720)
}

function formatCurrentClock(): string {
  const now = new Date()
  const h = String(now.getHours()).padStart(2, '0')
  const m = String(now.getMinutes()).padStart(2, '0')
  return `${h}:${m}`
}

const modeBadgeText = computed(() => {
  const m = celebration.activeCelebration?.cubeMode
  return m ? MODE_SHORT_LABELS[m] : '3×3'
})

const cardTransformStyle = computed(() => ({
  '--cb-sheen-x': `${sheenX.value.toFixed(1)}%`,
  '--cb-sheen-y': `${sheenY.value.toFixed(1)}%`,
  transform: `perspective(960px) rotateX(${tiltX.value.toFixed(2)}deg) rotateY(${tiltY.value.toFixed(2)}deg)`
}))

function updatePointerOptics(clientX: number, clientY: number) {
  const el = cardRef.value
  if (!el) return
  const r = el.getBoundingClientRect()
  if (r.width < 10 || r.height < 10) return
  const nx = Math.max(0, Math.min(1, (clientX - r.left) / r.width))
  const ny = Math.max(0, Math.min(1, (clientY - r.top) / r.height))
  sheenX.value = nx * 100
  sheenY.value = ny * 100
  tiltY.value = (nx - 0.5) * 9.0
  tiltX.value = (0.5 - ny) * 8.0
}

function handleCardPointerDown(e: PointerEvent) {
  isInteracting.value = true
  updatePointerOptics(e.clientX, e.clientY)
  waterGlassRef.value?.handleTrail(e.clientX, e.clientY, true, false)

  // Replay a delicate chromatic wave pulse from the tap location
  const el = cardRef.value
  if (el) {
    const r = el.getBoundingClientRect()
    if (r.width > 10 && r.height > 10) {
      const nx = (e.clientX - r.left) / r.width
      const ny = (e.clientY - r.top) / r.height
      shockwaveRef.value?.playShockwave(nx, ny, 0.58, 1250)
    }
  }
}

function handleCardPointerMove(e: PointerEvent) {
  isInteracting.value = true
  updatePointerOptics(e.clientX, e.clientY)
  const isMouseHover = e.pointerType === 'mouse' && e.buttons === 0
  waterGlassRef.value?.handleTrail(e.clientX, e.clientY, false, isMouseHover)
}

function handleCardTouchMove(e: TouchEvent) {
  if (e.touches.length === 0) return
  const t = e.touches[0]
  isInteracting.value = true
  updatePointerOptics(t.clientX, t.clientY)
  waterGlassRef.value?.handleTrail(t.clientX, t.clientY, false, false)
}

function handleCardPointerReset() {
  isInteracting.value = false
  tiltX.value = 0
  tiltY.value = 0
  sheenX.value = 50
  sheenY.value = 28
  waterGlassRef.value?.resetTrail()
}

function handleEscKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && celebration.activeCelebration) {
    celebration.dismissCelebration()
  }
}

watch(
  () => celebration.burstCounter,
  (n) => {
    if (n > 0) {
      achievedTimeStr.value = formatCurrentClock()
      handleCardPointerReset()
      triggerChromaticHeroFlash()
    }
  }
)

watch(
  () => celebration.activeCelebration,
  (active) => {
    if (typeof window === 'undefined') return
    if (active) {
      window.addEventListener('keydown', handleEscKey)
      triggerChromaticHeroFlash()
    } else {
      window.removeEventListener('keydown', handleEscKey)
    }
  }
)

onBeforeUnmount(() => {
  if (chromaticTimer !== null) {
    clearTimeout(chromaticTimer)
    chromaticTimer = null
  }
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', handleEscKey)
  }
})
</script>

<template>
  <div class="pointer-events-none fixed inset-0 z-[130] overflow-hidden">
    <!-- Centered Vertical Crystal Liquid-Glass Secondary Modal with Prismatic Shockwave Expansion -->
    <Transition name="cb-pb-crystal">
      <div
        v-if="celebration.activeCelebration"
        data-testid="record-celebration-banner"
        class="pointer-events-auto fixed inset-0 z-10 flex items-center justify-center bg-black/48 px-5"
        @click.self="celebration.dismissCelebration()"
      >
        <div
          class="cb-pb-crystal-shell relative w-[min(86vw,328px)] will-change-transform"
          :class="isInteracting ? 'transition-transform duration-75 ease-out' : 'transition-transform duration-500 ease-out'"
          :style="cardTransformStyle"
        >
          <div
            ref="cardRef"
            data-water-glass-modal="true"
            class="cb-pb-crystal-card relative flex min-h-[416px] w-full flex-col justify-between overflow-hidden rounded-[28px] select-none"
            @pointerdown="handleCardPointerDown"
            @pointermove="handleCardPointerMove"
            @pointerup="handleCardPointerReset"
            @pointercancel="handleCardPointerReset"
            @pointerleave="handleCardPointerReset"
            @touchmove.passive="handleCardTouchMove"
            @touchend="handleCardPointerReset"
          >
            <!-- Layer 0: Live Shallow-Water Glass Refraction Backdrop -->
            <ModalWaterGlass
              ref="waterGlassRef"
              :source-el="null"
              :is-dark="settings.themeMode === 'dark'"
            />

            <!-- Layer 1: Clean Smoked Obsidian Crystal Veil -->
            <div
              aria-hidden="true"
              class="pointer-events-none absolute inset-0 z-[1]"
              :style="{
                background:
                  settings.themeMode === 'dark'
                    ? 'linear-gradient(180deg, rgba(16, 18, 24, 0.72) 0%, rgba(14, 16, 22, 0.62) 45%, rgba(11, 13, 18, 0.86) 76%, rgba(9, 11, 16, 0.94) 100%)'
                    : 'linear-gradient(180deg, rgba(22, 26, 36, 0.68) 0%, rgba(18, 22, 32, 0.58) 45%, rgba(12, 15, 22, 0.84) 76%, rgba(10, 12, 18, 0.92) 100%)'
              }"
            />

            <!-- Layer 2: Subtle Pointer-Tracking Specular Crystal Sheen -->
            <div
              aria-hidden="true"
              class="pointer-events-none absolute inset-0 z-[2]"
              style="
                background: radial-gradient(
                  230px circle at var(--cb-sheen-x, 50%) var(--cb-sheen-y, 28%),
                  rgba(255, 255, 255, 0.16) 0%,
                  rgba(255, 255, 255, 0.04) 40%,
                  transparent 72%
                );
              "
            />

            <!-- Layer 3: Expanding Chromatic-Aberration Shockwave Dome + Refractive Rim Dissipation -->
            <PrismaticShockwaveCanvas
              ref="shockwaveRef"
              :burst-key="celebration.burstCounter"
              :corner-radius="28"
            />

            <!-- Layer 4: Upper Editorial Record Hero -->
            <div class="relative z-10 px-6 pt-6">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <div
                    class="font-mono text-[48px] font-light leading-none tracking-tight text-white tabular-nums drop-shadow-[0_2px_12px_rgba(0,0,0,0.32)]"
                    :class="chromaticFlashActive ? 'cb-pb-chromatic-text' : ''"
                  >
                    {{ celebration.activeCelebration.timeText }}
                  </div>
                  <div class="mt-2.5 text-[16px] font-semibold leading-snug text-white/95 drop-shadow-[0_1px_6px_rgba(0,0,0,0.3)]">
                    {{ celebration.activeCelebration.title }}
                  </div>
                </div>

                <button
                  type="button"
                  data-testid="record-celebration-dismiss"
                  aria-label="Close celebration modal"
                  class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white/85 transition-colors hover:bg-white/20 active:scale-95"
                  @click.stop="celebration.dismissCelebration()"
                >
                  <X class="h-4 w-4" />
                </button>
              </div>

              <!-- Two Delicate Editorial Metadata Rows -->
              <div class="mt-3.5 space-y-1.5 text-[12px] text-white/82">
                <div class="flex items-center gap-2">
                  <Sparkles class="h-3.5 w-3.5 shrink-0 text-amber-300" />
                  <span class="opacity-85">
                    {{ celebration.activeCelebration.kind === 'wr-demo' ? 'WR DEMO' : isEn ? 'New Personal Best' : '突破新纪录' }}
                  </span>
                  <span
                    v-if="celebration.activeCelebration.deltaText"
                    data-testid="record-celebration-delta"
                    class="rounded-full border border-emerald-300/35 bg-emerald-400/20 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-200 tabular-nums"
                  >
                    {{ celebration.activeCelebration.deltaText }}
                  </span>
                </div>

                <div class="flex items-center gap-2">
                  <Trophy class="h-3.5 w-3.5 shrink-0 text-sky-200/90" />
                  <span class="truncate opacity-85">{{ celebration.activeCelebration.subtitle }}</span>
                </div>
              </div>
            </div>

            <!-- Open Luminous Crystal Breathing Center -->
            <div class="relative z-10 min-h-[76px] flex-1" />

            <!-- Layer 5: Lower Smoked Telemetry Chamber with Glowing Breakthrough Curve -->
            <div class="relative z-10 border-t border-white/10 px-6 pb-5 pt-4">
              <div class="flex items-center justify-between text-[9.5px] font-semibold uppercase tracking-[0.14em] text-white/55">
                <span>{{ isEn ? 'RECORD BREAKTHROUGH' : '个人纪录突破曲线' }}</span>
                <span class="font-mono text-white/75">{{ modeBadgeText }}</span>
              </div>

              <div class="mt-2.5">
                <svg viewBox="0 0 280 56" class="h-[54px] w-full overflow-visible" aria-hidden="true">
                  <defs>
                    <linearGradient id="cb-pb-curve-grad" x1="0%" y1="0%" x2="100%" y2="0%">
                      <stop offset="0%" stop-color="rgba(255, 255, 255, 0.24)" />
                      <stop offset="55%" stop-color="rgba(255, 255, 255, 0.78)" />
                      <stop offset="100%" stop-color="#6EE7B7" />
                    </linearGradient>
                    <linearGradient id="cb-pb-area-grad" x1="0%" y1="0%" x2="0%" y2="100%">
                      <stop offset="0%" stop-color="rgba(110, 231, 183, 0.22)" />
                      <stop offset="100%" stop-color="rgba(110, 231, 183, 0)" />
                    </linearGradient>
                    <filter id="cb-pb-dot-glow" x="-80%" y="-80%" width="260%" height="260%">
                      <feGaussianBlur stdDeviation="3.2" result="blur" />
                      <feMerge>
                        <feMergeNode in="blur" />
                        <feMergeNode in="SourceGraphic" />
                      </feMerge>
                    </filter>
                  </defs>

                  <line
                    x1="0"
                    y1="38"
                    x2="280"
                    y2="38"
                    stroke="rgba(255, 255, 255, 0.14)"
                    stroke-width="1"
                    stroke-dasharray="3 4"
                  />

                  <path
                    d="M 4 38 C 68 38, 108 35, 148 24 C 184 14, 224 12, 272 11 L 272 48 L 4 48 Z"
                    fill="url(#cb-pb-area-grad)"
                  />

                  <path
                    d="M 4 38 C 68 38, 108 35, 148 24 C 184 14, 224 12, 272 11"
                    fill="none"
                    stroke="url(#cb-pb-curve-grad)"
                    stroke-width="2.2"
                    stroke-linecap="round"
                  />

                  <circle cx="212" cy="13.5" r="4.2" fill="#FFFFFF" filter="url(#cb-pb-dot-glow)" />
                  <circle cx="212" cy="13.5" r="9" fill="rgba(255, 255, 255, 0.16)" />

                  <text x="4" y="54" fill="rgba(255,255,255,0.45)" font-size="8.5" font-family="ui-monospace, monospace">
                    PREV
                  </text>
                  <text x="128" y="54" fill="rgba(255,255,255,0.45)" font-size="8.5" font-family="ui-monospace, monospace">
                    SOLVE
                  </text>
                  <text x="200" y="54" fill="rgba(167,243,208,0.9)" font-size="8.5" font-weight="600" font-family="ui-monospace, monospace">
                    NEW PB
                  </text>
                </svg>
              </div>

              <!-- Bottom Timestamp & Dismiss Hint -->
              <div class="mt-2 flex items-end justify-between gap-2">
                <div>
                  <div class="font-mono text-[19px] font-medium leading-tight tracking-tight text-white/95 tabular-nums">
                    {{ achievedTimeStr || 'NOW' }}
                  </div>
                  <div class="mt-1 flex items-center gap-1.5 text-[11px] text-white/65">
                    <span class="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#34D399]" />
                    <span>{{ isEn ? 'Saved to records · Tap outside to continue' : '已归档至成绩记录 · 点击空白处继续' }}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.cb-pb-crystal-card {
  border: 1px solid rgba(255, 255, 255, 0.14);
  box-shadow:
    0 30px 72px -18px rgba(0, 0, 0, 0.68),
    0 8px 24px -8px rgba(0, 0, 0, 0.42),
    inset 0 1px 0 rgba(255, 255, 255, 0.22),
    inset 0 -1px 0 rgba(255, 255, 255, 0.06);
}

@keyframes cb-pb-chromatic-aberration {
  0% {
    text-shadow:
      -4px 0 10px rgba(251, 146, 60, 0.92),
      4px 0 10px rgba(56, 189, 248, 0.92),
      0 0 16px rgba(244, 114, 182, 0.65);
    filter: blur(1.4px);
    transform: scale(1.03);
  }
  42% {
    text-shadow:
      -3px 0 8px rgba(251, 146, 60, 0.78),
      3px 0 8px rgba(56, 189, 248, 0.78),
      0 0 10px rgba(244, 114, 182, 0.42);
    filter: blur(0.6px);
    transform: scale(1.01);
  }
  100% {
    text-shadow: 0 2px 12px rgba(0, 0, 0, 0.32);
    filter: blur(0px);
    transform: scale(1);
  }
}

.cb-pb-chromatic-text {
  animation: cb-pb-chromatic-aberration 680ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
}

.cb-pb-crystal-enter-active,
.cb-pb-crystal-leave-active {
  transition: opacity 260ms ease;
}

.cb-pb-crystal-enter-active .cb-pb-crystal-shell,
.cb-pb-crystal-leave-active .cb-pb-crystal-shell {
  transition:
    transform 400ms cubic-bezier(0.22, 1.12, 0.36, 1),
    opacity 240ms ease;
}

.cb-pb-crystal-enter-from,
.cb-pb-crystal-leave-to {
  opacity: 0;
}

.cb-pb-crystal-enter-from .cb-pb-crystal-shell {
  opacity: 0;
  transform: perspective(960px) translate3d(0, 22px, 0) scale(0.9);
}

.cb-pb-crystal-leave-to .cb-pb-crystal-shell {
  opacity: 0;
  transform: perspective(960px) translate3d(0, 12px, 0) scale(0.95);
}
</style>
