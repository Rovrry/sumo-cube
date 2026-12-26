<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useSettingStore } from '@/stores/settingStore'
import { createSplashAudioEngine, type SplashAudioController } from '@/utils/splashAudio'

type SplashStage = 'burst' | 'gather' | 'flip' | 'write' | 'lockup' | 'exiting' | 'done'

const props = withDefaults(
  defineProps<{
    /** 测试或预览时强制显示开屏动画（常规 Vitest 环境默认静默跳过） */
    forceShow?: boolean
  }>(),
  {
    forceShow: false
  }
)

const emit = defineEmits<{
  (e: 'done'): void
}>()

const settings = useSettingStore()

const isTestEnv = typeof import.meta !== 'undefined' && import.meta.env?.MODE === 'test'
const shouldShowOnBoot = props.forceShow || !isTestEnv

const visible = ref(shouldShowOnBoot)
const stage = ref<SplashStage>(shouldShowOnBoot ? 'burst' : 'done')
const skipHintReady = ref(false)
const reducedMotion = ref(false)

const isDark = computed(() => {
  if (settings.themeMode === 'dark') return true
  if (typeof document !== 'undefined') {
    return document.documentElement.dataset.themeMode === 'dark'
  }
  return false
})

const subtitleChars = ['素', '魔', '·', 'S', 'U', 'M', 'O']

const timers: number[] = []
let audioEngine: SplashAudioController | null = null

function clearAllTimers() {
  while (timers.length > 0) {
    const id = timers.pop()
    if (id !== undefined) {
      window.clearTimeout(id)
    }
  }
}

function schedule(fn: () => void, delayMs: number) {
  const id = window.setTimeout(fn, delayMs)
  timers.push(id)
}

function finishExit(durationMs = 380) {
  if (!visible.value || stage.value === 'exiting' || stage.value === 'done') return
  clearAllTimers()
  audioEngine?.stop(Math.min(180, durationMs))
  audioEngine = null
  stage.value = 'exiting'
  schedule(() => {
    stage.value = 'done'
    visible.value = false
    emit('done')
  }, durationMs)
}

function handleSkip() {
  if (!visible.value || stage.value === 'exiting' || stage.value === 'done') return
  finishExit(220)
}

function handleKeydown(event: KeyboardEvent) {
  if (!visible.value) return
  if (event.key === 'Escape' || event.key === ' ' || event.key === 'Enter') {
    event.preventDefault()
    handleSkip()
  }
}

onMounted(() => {
  if (!shouldShowOnBoot) return

  window.addEventListener('keydown', handleKeydown)

  const prefersReduced =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches

  reducedMotion.value = prefersReduced

  if (prefersReduced) {
    stage.value = 'lockup'
    schedule(() => finishExit(240), 920)
    return
  }

  // Act 1A (0ms): 8 die-cut 3D stickers burst outward & land elastically
  stage.value = 'burst'
  if (!isTestEnv) {
    audioEngine = createSplashAudioEngine()
    audioEngine.start()
  }
  schedule(() => {
    skipHintReady.value = true
  }, 560)

  // Act 1B (920ms): 7 satellite stickers snap-gather into center hero
  schedule(() => {
    stage.value = 'gather'
  }, 920)

  // Act 2 (1100ms): Center hero performs 3D coin flip into tilted isometric Cube Crest + comic speed pills
  schedule(() => {
    stage.value = 'flip'
  }, 1100)

  // Act 3 (1680ms): Golden ink brush unspools cursive "SuMo" + Mascot line-art pops in + Crest shrinks to "."
  schedule(() => {
    stage.value = 'write'
  }, 1680)

  // Act 4 (2620ms): Final studio lockup + bouncing subtitle "素 魔 · S U M O"
  schedule(() => {
    stage.value = 'lockup'
  }, 2620)

  // Smooth dissolve straight into app
  schedule(() => {
    finishExit(380)
  }, 3480)
})

onBeforeUnmount(() => {
  clearAllTimers()
  audioEngine?.stop(80)
  audioEngine = null
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', handleKeydown)
  }
})

defineExpose({
  stage,
  visible,
  skip: handleSkip
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="visible"
      data-testid="launch-splash-overlay"
      :data-splash-stage="stage"
      :data-splash-theme="isDark ? 'dark' : 'light'"
      class="sumo-splash-root"
      :class="[
        `is-stage-${stage}`,
        isDark ? 'is-dark' : 'is-light',
        reducedMotion ? 'is-reduced' : ''
      ]"
      role="presentation"
      @click="handleSkip"
    >
      <div class="sumo-splash-stage" aria-hidden="true">
        <!-- Soft Studio Floor Shadow & Ambient Spotlight Bloom -->
        <div class="sumo-splash-ambient-glow" />
        <div class="sumo-splash-floor-shadow" />

        <!-- ACT 1: 3D Die-Cut Sticker Cluster Burst & Snap Gather -->
        <div
          v-if="stage === 'burst' || stage === 'gather'"
          class="sumo-sticker-cluster"
          :class="stage === 'gather' ? 'is-gathering' : 'is-bursting'"
        >
          <!-- Satellite 1: Top-Left 3x3 Isometric Cube -->
          <div class="sumo-sticker sumo-sticker-sat sumo-sat-cube3" data-testid="splash-sticker">
            <svg viewBox="0 0 88 88" class="sumo-sticker-svg">
              <path
                class="st-diecut"
                d="M 44 8 L 76 26 L 76 62 L 44 80 L 12 62 L 12 26 Z"
              />
              <g class="st-ink">
                <path d="M 44 17 L 68 30.5 L 68 57.5 L 44 71 L 20 57.5 L 20 30.5 Z" fill="var(--st-fill)" />
                <path d="M 44 44 L 44 71 M 44 44 L 68 30.5 M 44 44 L 20 30.5" />
                <path d="M 28 26 L 52 39.5 L 52 66.5 M 36 21.5 L 60 35 L 60 62" stroke-width="2.4" />
                <path d="M 60 26 L 36 39.5 L 36 66.5 M 52 21.5 L 28 35 L 28 62" stroke-width="2.4" />
                <path d="M 20 39.5 L 44 53 L 68 39.5 M 20 48.5 L 44 62 L 68 48.5" stroke-width="2.4" />
              </g>
            </svg>
          </div>

          <!-- Satellite 2: Top-Right Hand-lettered "SuMo." Pill -->
          <div class="sumo-sticker sumo-sticker-sat sumo-sat-word" data-testid="splash-sticker">
            <svg viewBox="0 0 112 60" class="sumo-sticker-svg">
              <rect class="st-diecut" x="6" y="8" width="100" height="44" rx="22" />
              <rect class="st-ink-thin" x="12" y="14" width="88" height="32" rx="16" fill="var(--st-fill)" />
              <text
                x="56"
                y="36.5"
                text-anchor="middle"
                class="st-label-text"
              >SuMo.</text>
            </svg>
          </div>

          <!-- Satellite 3: Mid-Left WCA Stopwatch -->
          <div class="sumo-sticker sumo-sticker-sat sumo-sat-timer" data-testid="splash-sticker">
            <svg viewBox="0 0 84 88" class="sumo-sticker-svg">
              <circle class="st-diecut" cx="42" cy="49" r="31" />
              <rect class="st-diecut" x="34" y="10" width="16" height="10" rx="4" />
              <g class="st-ink">
                <circle cx="42" cy="49" r="24" fill="var(--st-fill)" />
                <path d="M 36 17 L 48 17 M 42 17 L 42 25 M 58 29 L 63 24" />
                <path d="M 42 49 L 42 35 M 42 49 L 53 43" />
                <circle cx="42" cy="49" r="2.6" fill="var(--st-ink-color)" />
              </g>
            </svg>
          </div>

          <!-- Satellite 4: Mid-Right 2x2 Pocket Cube -->
          <div class="sumo-sticker sumo-sticker-sat sumo-sat-cube2" data-testid="splash-sticker">
            <svg viewBox="0 0 80 80" class="sumo-sticker-svg">
              <path class="st-diecut" d="M 40 9 L 68 25 L 68 55 L 40 71 L 12 55 L 12 25 Z" />
              <g class="st-ink">
                <path d="M 40 17 L 60 28.5 L 60 51.5 L 40 63 L 20 51.5 L 20 28.5 Z" fill="var(--st-fill)" />
                <path d="M 40 40 L 40 63 M 40 40 L 60 28.5 M 40 40 L 20 28.5" />
                <path d="M 30 22.8 L 50 34.2 L 50 57.2 M 50 22.8 L 30 34.2 L 30 57.2 M 20 40 L 40 51.5 L 60 40" stroke-width="2.6" />
              </g>
            </svg>
          </div>

          <!-- Satellite 5: Bottom-Left Playful "- ◡ -" Zen Badge -->
          <div class="sumo-sticker sumo-sticker-sat sumo-sat-wink" data-testid="splash-sticker">
            <svg viewBox="0 0 80 80" class="sumo-sticker-svg">
              <circle class="st-diecut" cx="40" cy="40" r="31" />
              <g class="st-ink">
                <circle cx="40" cy="40" r="24" fill="var(--st-fill)" />
                <path d="M 27 38 L 33 38 M 47 38 L 53 38" stroke-width="3.6" />
                <path d="M 34 45 C 36.5 49, 43.5 49, 46 45" stroke-width="3.2" />
              </g>
            </svg>
          </div>

          <!-- Satellite 6: Bottom-Center Formula Turn Arrow -->
          <div class="sumo-sticker sumo-sticker-sat sumo-sat-algo" data-testid="splash-sticker">
            <svg viewBox="0 0 104 62" class="sumo-sticker-svg">
              <rect class="st-diecut" x="6" y="8" width="92" height="46" rx="18" />
              <rect class="st-ink-thin" x="12" y="14" width="80" height="34" rx="12" fill="var(--st-fill)" />
              <text x="52" y="36.5" text-anchor="middle" class="st-algo-text">R U R'</text>
            </svg>
          </div>

          <!-- Satellite 7: Bottom-Right PB Crown Spark -->
          <div class="sumo-sticker sumo-sticker-sat sumo-sat-crown" data-testid="splash-sticker">
            <svg viewBox="0 0 80 74" class="sumo-sticker-svg">
              <path
                class="st-diecut"
                d="M 14 58 L 10 24 L 28 36 L 40 16 L 52 36 L 70 24 L 66 58 Z"
              />
              <g class="st-ink">
                <path
                  d="M 20 52 L 17 29 L 30 39 L 40 23 L 50 39 L 63 29 L 60 52 Z"
                  fill="var(--st-fill)"
                />
                <circle cx="40" cy="43" r="3" fill="var(--st-gold)" stroke="none" />
              </g>
            </svg>
          </div>

          <!-- Center Hero Sticker: Tiger-Hat Mascot ("素魔") -->
          <div class="sumo-sticker sumo-sticker-hero" data-testid="splash-sticker">
            <svg viewBox="0 0 120 120" class="sumo-sticker-svg">
              <!-- Thick die-cut silhouette -->
              <path
                class="st-diecut-hero"
                d="M 32 34 C 24 20, 42 14, 48 25 C 55 22, 65 22, 72 25 C 78 14, 96 20, 88 34 C 102 44, 106 62, 100 78 C 93 95, 78 103, 60 103 C 42 103, 27 95, 20 78 C 14 62, 18 44, 32 34 Z"
              />
              <g class="st-ink-hero">
                <!-- Ears & Head -->
                <path
                  d="M 35 38 C 28 26, 42 20, 48 30 C 55 27, 65 27, 72 30 C 78 20, 92 26, 85 38 C 96 47, 99 63, 93 77 C 87 90, 74 96, 60 96 C 46 96, 33 90, 27 77 C 21 63, 24 47, 35 38 Z"
                  fill="var(--st-fill)"
                />
                <!-- Forehead Tiger "王" Mark -->
                <path d="M 52 38 L 68 38 M 54 44 L 66 44 M 60 35 L 60 47" stroke-width="3.2" />
                <!-- Cheerful Eyes -->
                <circle cx="45" cy="61" r="4" fill="var(--st-ink-color)" stroke="none" />
                <circle cx="75" cy="61" r="4" fill="var(--st-ink-color)" stroke="none" />
                <!-- Rosy Gold Cheeks -->
                <ellipse cx="35" cy="70" rx="5.2" ry="3.2" fill="var(--st-gold)" opacity="0.55" stroke="none" />
                <ellipse cx="85" cy="70" rx="5.2" ry="3.2" fill="var(--st-gold)" opacity="0.55" stroke="none" />
                <!-- Playful Smile -->
                <path d="M 50 69 C 53 75, 58 75, 60 70 C 62 75, 67 75, 70 69" stroke-width="3.4" />
              </g>
            </svg>
          </div>
        </div>

        <!-- ACT 2: 3D Y-Axis Coin Flip -> Tilted Isometric Cube Crest + Speed Pills -->
        <div v-if="stage === 'flip'" class="sumo-coin-flip-wrap">
          <!-- Comic Horizontal Speed Pills -->
          <span class="sumo-speed-pill is-left-top" />
          <span class="sumo-speed-pill is-left-bot" />
          <span class="sumo-speed-pill is-right-top" />
          <span class="sumo-speed-pill is-right-bot" />
          <span class="sumo-gold-spark is-spark-left" />
          <span class="sumo-gold-spark is-spark-right" />

          <div class="sumo-coin-card">
            <!-- Front Face: Mascot Sticker -->
            <div class="sumo-coin-face is-front">
              <svg viewBox="0 0 120 120" class="sumo-sticker-svg">
                <path
                  class="st-diecut-hero"
                  d="M 32 34 C 24 20, 42 14, 48 25 C 55 22, 65 22, 72 25 C 78 14, 96 20, 88 34 C 102 44, 106 62, 100 78 C 93 95, 78 103, 60 103 C 42 103, 27 95, 20 78 C 14 62, 18 44, 32 34 Z"
                />
                <g class="st-ink-hero">
                  <path
                    d="M 35 38 C 28 26, 42 20, 48 30 C 55 27, 65 27, 72 30 C 78 20, 92 26, 85 38 C 96 47, 99 63, 93 77 C 87 90, 74 96, 60 96 C 46 96, 33 90, 27 77 C 21 63, 24 47, 35 38 Z"
                    fill="var(--st-fill)"
                  />
                  <path d="M 52 38 L 68 38 M 54 44 L 66 44 M 60 35 L 60 47" stroke-width="3.2" />
                  <circle cx="45" cy="61" r="4" fill="var(--st-ink-color)" stroke="none" />
                  <circle cx="75" cy="61" r="4" fill="var(--st-ink-color)" stroke="none" />
                  <path d="M 50 69 C 53 75, 58 75, 60 70 C 62 75, 67 75, 70 69" stroke-width="3.4" />
                </g>
              </svg>
            </div>

            <!-- Back Face: Tilted Isometric Cube Crest Badge -->
            <div class="sumo-coin-face is-back">
              <svg viewBox="0 0 120 120" class="sumo-sticker-svg sumo-crest-tilt">
                <path
                  class="st-diecut-hero"
                  d="M 60 12 L 104 37 L 104 83 L 60 108 L 16 83 L 16 37 Z"
                />
                <g class="st-ink-hero">
                  <path d="M 60 22 L 94 41.5 L 94 78.5 L 60 98 L 26 78.5 L 26 41.5 Z" fill="var(--st-fill)" />
                  <path d="M 60 60 L 60 98 M 60 60 L 94 41.5 M 60 60 L 26 41.5" stroke-width="3.8" />
                  <!-- Accent golden top face highlight -->
                  <path d="M 60 26 L 88 42 L 60 57 L 32 42 Z" fill="var(--st-gold)" opacity="0.22" stroke="none" />
                  <path d="M 37.5 35 L 71.5 54 L 71.5 91.5 M 48.8 28.5 L 82.8 47.5 L 82.8 85" stroke-width="2.6" />
                  <path d="M 82.5 35 L 48.5 54 L 48.5 91.5 M 71.2 28.5 L 37.2 47.5 L 37.2 85" stroke-width="2.6" />
                  <path d="M 26 53.8 L 60 73 L 94 53.8 M 26 66.2 L 60 85.4 L 94 66.2" stroke-width="2.6" />
                </g>
              </svg>
            </div>
          </div>
        </div>

        <!-- ACT 3 & ACT 4: Golden Ink Brush "SuMo." + Mascot Emblem + Bouncing Subtitle -->
        <div
          v-if="stage === 'write' || stage === 'lockup' || stage === 'exiting'"
          class="sumo-lockup-wrap"
          :class="stage === 'lockup' || stage === 'exiting' ? 'is-settled' : 'is-writing'"
        >
          <svg
            viewBox="0 0 420 132"
            class="sumo-brand-svg"
            role="img"
            aria-label="SuMo 素魔"
          >
            <!-- Crest badge swooping smoothly into the trailing "." dot in exact SVG space -->
            <g v-if="stage === 'write'" class="sumo-crest-to-dot-svg">
              <path
                d="M 210 24 L 246 45 L 246 87 L 210 108 L 174 87 L 174 45 Z"
                fill="var(--st-fill)"
                stroke="var(--st-ink-color)"
                stroke-width="5.2"
                stroke-linejoin="round"
              />
              <path
                d="M 210 66 L 210 108 M 210 66 L 246 45 M 210 66 L 174 45"
                stroke="var(--st-ink-color)"
                stroke-width="4"
                stroke-linecap="round"
              />
            </g>
            <!-- Left Minimalist Tiger-Hat Line-Art Mark -->
            <g class="sumo-emblem-group">
              <path
                class="sumo-emblem-stroke"
                d="M 41 44 C 35 31, 49 25, 55 35 C 62 32, 72 32, 79 35 C 85 25, 99 31, 93 44 C 103 52, 106 67, 100 81 C 94 94, 81 100, 67 100 C 53 100, 40 94, 34 81 C 28 67, 31 52, 41 44 Z"
              />
              <!-- Tiger forehead mark -->
              <path class="sumo-emblem-detail" d="M 59 44 L 75 44 M 61 50 L 73 50 M 67 41 L 67 53" />
              <!-- Eyes & smile -->
              <circle cx="53" cy="66" r="3.6" class="sumo-emblem-fill" />
              <circle cx="81" cy="66" r="3.6" class="sumo-emblem-fill" />
              <path class="sumo-emblem-detail" d="M 58 74 C 61 79.5, 65 79.5, 67 75 C 69 79.5, 73 79.5, 76 74" />
              <!-- Subtle warm amber cheeks -->
              <circle cx="43.5" cy="74.5" r="3.4" class="sumo-emblem-gold" />
              <circle cx="90.5" cy="74.5" r="3.4" class="sumo-emblem-gold" />
            </g>

            <!-- Cursive "SuMo" Dual-Layer Golden Brush + Bold Ink Calligraphy -->
            <g class="sumo-calligraphy-group">
              <!-- Layer 1: Leading Golden Ink Brush (runs slightly ahead of primary ink) -->
              <path
                pathLength="1000"
                class="sumo-stroke-gold is-letter-s"
                d="M 176 37 C 170 25, 144 24, 139 39 C 134 53, 180 55, 177 75 C 175 90, 146 92, 135 80"
              />
              <path
                pathLength="1000"
                class="sumo-stroke-gold is-letter-u"
                d="M 196 56 C 194 74, 196 89, 209 89 C 221 89, 228 75, 231 56 C 229 73, 228 87, 236 89"
              />
              <path
                pathLength="1000"
                class="sumo-stroke-gold is-letter-m"
                d="M 250 88 C 252 67, 256 47, 261 33 C 267 49, 274 66, 282 75 C 290 65, 297 48, 303 33 C 307 50, 310 69, 313 88"
              />
              <path
                pathLength="1000"
                class="sumo-stroke-gold is-letter-o"
                d="M 359 63 C 353 53, 332 54, 328 70 C 324 85, 339 93, 353 87 C 366 81, 366 64, 355 59"
              />

              <!-- Layer 2: Primary Crisp Ink (follows golden tip with 72ms lag) -->
              <path
                pathLength="1000"
                class="sumo-stroke-ink is-letter-s"
                d="M 176 37 C 170 25, 144 24, 139 39 C 134 53, 180 55, 177 75 C 175 90, 146 92, 135 80"
              />
              <path
                pathLength="1000"
                class="sumo-stroke-ink is-letter-u"
                d="M 196 56 C 194 74, 196 89, 209 89 C 221 89, 228 75, 231 56 C 229 73, 228 87, 236 89"
              />
              <path
                pathLength="1000"
                class="sumo-stroke-ink is-letter-m"
                d="M 250 88 C 252 67, 256 47, 261 33 C 267 49, 274 66, 282 75 C 290 65, 297 48, 303 33 C 307 50, 310 69, 313 88"
              />
              <path
                pathLength="1000"
                class="sumo-stroke-ink is-letter-o"
                d="M 359 63 C 353 53, 332 54, 328 70 C 324 85, 339 93, 353 87 C 366 81, 366 64, 355 59"
              />

              <!-- Trailing Period Dot "." + Dual Golden Spark Rings -->
              <circle cx="381" cy="84" r="11" class="sumo-dot-burst" />
              <circle cx="381" cy="84" r="11" class="sumo-dot-burst-outer" />
              <circle cx="381" cy="84" r="6.2" class="sumo-dot-core" />
            </g>
          </svg>

          <!-- Act 4: Bouncing Subtitle under "SuMo." -->
          <div class="sumo-subtitle-row" data-testid="splash-subtitle">
            <span
              v-for="(ch, idx) in subtitleChars"
              :key="`${ch}-${idx}`"
              class="sumo-subtitle-char"
              :class="ch === '·' ? 'is-dot' : ''"
              :style="{ '--char-idx': idx }"
            >{{ ch }}</span>
          </div>
        </div>
      </div>

      <!-- Subtle whisper-quiet tap-to-skip hint -->
      <div class="sumo-skip-hint" :class="skipHintReady ? 'is-visible' : ''">
        轻触跳过 · Tap to skip
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.sumo-splash-root {
  --st-bg: radial-gradient(ellipse 76% 62% at 50% 48%, #ffffff 0%, #f5f7fa 62%, #eaeef4 100%);
  --st-fill: #ffffff;
  --st-diecut: #ffffff;
  --st-ink-color: #181b22;
  --st-gold: #f59e0b;
  --st-gold-glow: rgba(245, 158, 11, 0.5);
  --st-shadow-drop: rgba(15, 23, 42, 0.16);
  --st-floor-shadow: rgba(15, 23, 42, 0.12);
  --st-sub-color: rgba(24, 27, 34, 0.56);
  --st-hint-color: rgba(24, 27, 34, 0.36);

  position: fixed;
  inset: 0;
  z-index: 220;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--st-bg);
  user-select: none;
  -webkit-user-select: none;
  touch-action: manipulation;
  cursor: pointer;
  overflow: hidden;
  opacity: 1;
  transition: opacity 380ms cubic-bezier(0.22, 1, 0.36, 1);
  will-change: opacity;
}

.sumo-splash-root.is-dark {
  --st-bg: radial-gradient(ellipse 76% 62% at 50% 48%, #181c27 0%, #10131c 62%, #080a0f 100%);
  --st-fill: #1c2130;
  --st-diecut: #272e42;
  --st-ink-color: #f8fafc;
  --st-gold: #fbbf24;
  --st-gold-glow: rgba(251, 191, 36, 0.58);
  --st-shadow-drop: rgba(0, 0, 0, 0.52);
  --st-floor-shadow: rgba(0, 0, 0, 0.45);
  --st-sub-color: rgba(248, 250, 252, 0.58);
  --st-hint-color: rgba(248, 250, 252, 0.34);
}

.sumo-splash-root.is-stage-exiting {
  opacity: 0;
  pointer-events: none;
}

.sumo-splash-stage {
  position: relative;
  width: min(500px, 92vw);
  height: min(320px, 60vw);
  min-height: 210px;
  display: flex;
  align-items: center;
  justify-content: center;
  perspective: 960px;
  transition: transform 380ms cubic-bezier(0.22, 1, 0.36, 1);
  will-change: transform;
}

.sumo-splash-root.is-stage-exiting .sumo-splash-stage {
  transform: scale(1.045);
}

.sumo-splash-ambient-glow {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 78%;
  height: 78%;
  border-radius: 999px;
  background: radial-gradient(
    ellipse at center,
    rgba(251, 191, 36, 0.14) 0%,
    rgba(248, 250, 252, 0.05) 38%,
    transparent 72%
  );
  transform: translate(-50%, -50%) scale(0.55);
  opacity: 0;
  pointer-events: none;
  filter: blur(22px);
  transition: opacity 640ms ease, transform 720ms cubic-bezier(0.22, 1, 0.36, 1);
}

.is-light .sumo-splash-ambient-glow {
  background: radial-gradient(
    ellipse at center,
    rgba(245, 158, 11, 0.13) 0%,
    rgba(255, 255, 255, 0.45) 42%,
    transparent 72%
  );
}

.is-stage-write .sumo-splash-ambient-glow,
.is-stage-lockup .sumo-splash-ambient-glow {
  opacity: 1;
  transform: translate(-50%, -50%) scale(1.08);
}

.sumo-splash-floor-shadow {
  position: absolute;
  bottom: 14%;
  left: 50%;
  width: 62%;
  height: 22px;
  border-radius: 999px;
  background: radial-gradient(ellipse at center, var(--st-floor-shadow) 0%, transparent 72%);
  transform: translateX(-50%) scaleX(0.45);
  opacity: 0;
  filter: blur(8px);
  animation: sumo-floor-breathe 920ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
}

.is-stage-flip .sumo-splash-floor-shadow {
  animation: sumo-floor-coin 560ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
}

.is-stage-write .sumo-splash-floor-shadow,
.is-stage-lockup .sumo-splash-floor-shadow,
.is-stage-exiting .sumo-splash-floor-shadow {
  opacity: 0.45;
  transform: translateX(-50%) scaleX(1.06);
  transition: transform 480ms ease, opacity 480ms ease;
}

/* ==================== ACT 1: 3D DIE-CUT STICKERS ==================== */
.sumo-sticker-cluster {
  position: relative;
  width: 100%;
  height: 100%;
  transform-style: preserve-3d;
}

.sumo-sticker {
  position: absolute;
  top: 50%;
  left: 50%;
  transform-style: preserve-3d;
  filter: drop-shadow(0 10px 18px var(--st-shadow-drop)) drop-shadow(0 2px 4px rgba(0, 0, 0, 0.08));
  will-change: transform, opacity;
}

.sumo-sticker-svg {
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
}

.st-diecut {
  fill: var(--st-diecut);
  stroke: var(--st-diecut);
  stroke-width: 9;
  stroke-linejoin: round;
  stroke-linecap: round;
}

.st-diecut-hero {
  fill: var(--st-diecut);
  stroke: var(--st-diecut);
  stroke-width: 11;
  stroke-linejoin: round;
  stroke-linecap: round;
}

.st-ink {
  fill: none;
  stroke: var(--st-ink-color);
  stroke-width: 3.4;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.st-ink-thin {
  stroke: var(--st-ink-color);
  stroke-width: 3.2;
  stroke-linejoin: round;
}

.st-ink-hero {
  fill: none;
  stroke: var(--st-ink-color);
  stroke-width: 4.2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.st-label-text {
  fill: var(--st-ink-color);
  font-family: 'Georgia', 'Times New Roman', serif;
  font-style: italic;
  font-weight: 700;
  font-size: 20px;
  letter-spacing: 0.02em;
}

.st-algo-text {
  fill: var(--st-ink-color);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-weight: 800;
  font-size: 16.5px;
  letter-spacing: 0.04em;
}

/* Sticker sizes & landing coordinates */
.sumo-sticker-hero {
  width: clamp(92px, 21vw, 114px);
  height: clamp(92px, 21vw, 114px);
  margin-left: calc(clamp(92px, 21vw, 114px) / -2);
  margin-top: calc(clamp(92px, 21vw, 114px) / -2);
  z-index: 8;
  animation: sumo-hero-burst 640ms cubic-bezier(0.22, 1.32, 0.36, 1) both;
}

.sumo-sticker-sat {
  z-index: 4;
  animation: sumo-sat-burst 680ms cubic-bezier(0.22, 1.28, 0.36, 1) var(--st-delay, 0ms) both;
}

.sumo-sat-cube3 {
  width: clamp(62px, 14vw, 76px);
  height: clamp(62px, 14vw, 76px);
  margin: -38px 0 0 -38px;
  --tx: -116px;
  --ty: -56px;
  --tz: 26px;
  --rz: -14deg;
  --st-delay: 40ms;
}

.sumo-sat-word {
  width: clamp(82px, 18.5vw, 102px);
  height: clamp(44px, 10vw, 55px);
  margin: -27px 0 0 -51px;
  --tx: 112px;
  --ty: -54px;
  --tz: 32px;
  --rz: 11deg;
  --st-delay: 75ms;
}

.sumo-sat-timer {
  width: clamp(58px, 13.5vw, 72px);
  height: clamp(61px, 14vw, 75px);
  margin: -37px 0 0 -36px;
  --tx: -148px;
  --ty: 18px;
  --tz: 14px;
  --rz: -19deg;
  --st-delay: 110ms;
}

.sumo-sat-cube2 {
  width: clamp(56px, 13vw, 68px);
  height: clamp(56px, 13vw, 68px);
  margin: -34px 0 0 -34px;
  --tx: 148px;
  --ty: 16px;
  --tz: 18px;
  --rz: 17deg;
  --st-delay: 95ms;
}

.sumo-sat-wink {
  width: clamp(54px, 12.5vw, 66px);
  height: clamp(54px, 12.5vw, 66px);
  margin: -33px 0 0 -33px;
  --tx: -84px;
  --ty: 68px;
  --tz: 36px;
  --rz: -9deg;
  --st-delay: 130ms;
}

.sumo-sat-algo {
  width: clamp(78px, 17vw, 94px);
  height: clamp(46px, 10vw, 56px);
  margin: -28px 0 0 -47px;
  --tx: 26px;
  --ty: 78px;
  --tz: 22px;
  --rz: 5deg;
  --st-delay: 145ms;
}

.sumo-sat-crown {
  width: clamp(56px, 13vw, 68px);
  height: clamp(52px, 12vw, 63px);
  margin: -31px 0 0 -34px;
  --tx: 108px;
  --ty: 68px;
  --tz: 28px;
  --rz: 13deg;
  --st-delay: 120ms;
}

@media (max-width: 480px) {
  .sumo-sat-cube3 { --tx: -90px; --ty: -50px; }
  .sumo-sat-word { --tx: 88px; --ty: -48px; }
  .sumo-sat-timer { --tx: -116px; --ty: 14px; }
  .sumo-sat-cube2 { --tx: 116px; --ty: 14px; }
  .sumo-sat-wink { --tx: -68px; --ty: 60px; }
  .sumo-sat-algo { --tx: 18px; --ty: 68px; }
  .sumo-sat-crown { --tx: 88px; --ty: 58px; }
}

/* Act 1B: Snap Gather into Center */
.sumo-sticker-cluster.is-gathering .sumo-sticker-sat {
  animation: sumo-sat-gather 175ms cubic-bezier(0.58, 0.04, 0.88, 0.28) forwards;
}

.sumo-sticker-cluster.is-gathering .sumo-sticker-hero {
  animation: sumo-hero-gather 175ms cubic-bezier(0.35, 0.04, 0.25, 1) forwards;
}

/* ==================== ACT 2: 3D COIN FLIP & SPEED PILLS ==================== */
.sumo-coin-flip-wrap {
  position: relative;
  width: clamp(104px, 24vw, 128px);
  height: clamp(104px, 24vw, 128px);
  perspective: 900px;
}

.sumo-coin-card {
  position: relative;
  width: 100%;
  height: 100%;
  transform-style: preserve-3d;
  animation: sumo-coin-flip 560ms cubic-bezier(0.22, 1.24, 0.36, 1) forwards;
  will-change: transform;
}

.sumo-coin-face {
  position: absolute;
  inset: 0;
  backface-visibility: hidden;
  -webkit-backface-visibility: hidden;
  filter: drop-shadow(0 14px 22px var(--st-shadow-drop));
}

.sumo-coin-face.is-back {
  transform: rotateY(180deg);
}

.sumo-crest-tilt {
  transform: rotate(-14deg);
}

.sumo-speed-pill {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 24px;
  height: 6px;
  border-radius: 999px;
  background: var(--st-ink-color);
  opacity: 0;
  pointer-events: none;
}

.sumo-speed-pill.is-left-top {
  --sx: -92px;
  --sy: -20px;
  width: 28px;
  animation: sumo-pill-shoot 380ms cubic-bezier(0.16, 1, 0.3, 1) 80ms forwards;
}

.sumo-speed-pill.is-left-bot {
  --sx: -72px;
  --sy: 24px;
  width: 16px;
  animation: sumo-pill-shoot 360ms cubic-bezier(0.16, 1, 0.3, 1) 115ms forwards;
}

.sumo-speed-pill.is-right-top {
  --sx: 86px;
  --sy: -24px;
  width: 18px;
  animation: sumo-pill-shoot 360ms cubic-bezier(0.16, 1, 0.3, 1) 100ms forwards;
}

.sumo-speed-pill.is-right-bot {
  --sx: 96px;
  --sy: 18px;
  width: 26px;
  animation: sumo-pill-shoot 380ms cubic-bezier(0.16, 1, 0.3, 1) 75ms forwards;
}

.sumo-gold-spark {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 10px;
  height: 10px;
  border-radius: 999px;
  background: var(--st-gold);
  box-shadow: 0 0 14px var(--st-gold-glow);
  opacity: 0;
}

.sumo-gold-spark.is-spark-left {
  --sx: -64px;
  --sy: 4px;
  animation: sumo-pill-shoot 420ms ease-out 130ms forwards;
}

.sumo-gold-spark.is-spark-right {
  --sx: 66px;
  --sy: -4px;
  animation: sumo-pill-shoot 420ms ease-out 130ms forwards;
}

/* ==================== ACT 3 & 4: GOLDEN CALLIGRAPHY LOCKUP ==================== */
.sumo-lockup-wrap {
  position: relative;
  width: min(440px, 88vw);
  display: flex;
  flex-direction: column;
  align-items: center;
}

.sumo-brand-svg {
  width: 100%;
  height: auto;
  overflow: visible;
}

.sumo-crest-to-dot-svg {
  transform-origin: 210px 66px;
  animation: sumo-crest-shrink-svg 800ms cubic-bezier(0.32, 0.04, 0.2, 1) forwards;
}

/* Left Tiger-Hat Line-Art Emblem */
.sumo-emblem-group {
  transform-origin: 67px 66px;
  animation: sumo-emblem-pop 560ms cubic-bezier(0.22, 1.34, 0.36, 1) 60ms both;
}

.sumo-emblem-stroke {
  fill: var(--st-fill);
  stroke: var(--st-ink-color);
  stroke-width: 5.2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.sumo-emblem-detail {
  fill: none;
  stroke: var(--st-ink-color);
  stroke-width: 3.4;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.sumo-emblem-fill {
  fill: var(--st-ink-color);
}

.sumo-emblem-gold {
  fill: var(--st-gold);
  opacity: 0.6;
}

/* Golden Leading Brush + Bold Ink Calligraphy Strokes */
.sumo-stroke-gold,
.sumo-stroke-ink {
  fill: none;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-dasharray: 1005;
  stroke-dashoffset: 1005;
}

.sumo-stroke-gold {
  stroke: var(--st-gold);
  stroke-width: 10.6;
  filter: drop-shadow(0 0 7px var(--st-gold-glow));
}

.sumo-stroke-ink {
  stroke: var(--st-ink-color);
  stroke-width: 11.4;
}

.is-writing .sumo-stroke-gold.is-letter-s,
.is-settled .sumo-stroke-gold.is-letter-s {
  animation: sumo-draw-stroke-gold 340ms cubic-bezier(0.32, 0.02, 0.2, 1) 40ms forwards;
}
.is-writing .sumo-stroke-ink.is-letter-s,
.is-settled .sumo-stroke-ink.is-letter-s {
  animation: sumo-draw-stroke 280ms cubic-bezier(0.32, 0.02, 0.2, 1) 110ms forwards;
}

.is-writing .sumo-stroke-gold.is-letter-u,
.is-settled .sumo-stroke-gold.is-letter-u {
  animation: sumo-draw-stroke-gold 300ms cubic-bezier(0.32, 0.02, 0.2, 1) 230ms forwards;
}
.is-writing .sumo-stroke-ink.is-letter-u,
.is-settled .sumo-stroke-ink.is-letter-u {
  animation: sumo-draw-stroke 240ms cubic-bezier(0.32, 0.02, 0.2, 1) 300ms forwards;
}

.is-writing .sumo-stroke-gold.is-letter-m,
.is-settled .sumo-stroke-gold.is-letter-m {
  animation: sumo-draw-stroke-gold 360ms cubic-bezier(0.32, 0.02, 0.2, 1) 390ms forwards;
}
.is-writing .sumo-stroke-ink.is-letter-m,
.is-settled .sumo-stroke-ink.is-letter-m {
  animation: sumo-draw-stroke 300ms cubic-bezier(0.32, 0.02, 0.2, 1) 465ms forwards;
}

.is-writing .sumo-stroke-gold.is-letter-o,
.is-settled .sumo-stroke-gold.is-letter-o {
  animation: sumo-draw-stroke-gold 300ms cubic-bezier(0.32, 0.02, 0.2, 1) 610ms forwards;
}
.is-writing .sumo-stroke-ink.is-letter-o,
.is-settled .sumo-stroke-ink.is-letter-o {
  animation: sumo-draw-stroke 240ms cubic-bezier(0.32, 0.02, 0.2, 1) 685ms forwards;
}

/* Trailing Period Dot & Spark */
.sumo-dot-core {
  fill: var(--st-ink-color);
  transform-origin: 381px 84px;
  transform: scale(0);
  animation: sumo-dot-pop 320ms cubic-bezier(0.22, 1.45, 0.36, 1) 770ms forwards;
}

.sumo-dot-burst {
  fill: none;
  stroke: var(--st-gold);
  stroke-width: 3.4;
  transform-origin: 381px 84px;
  opacity: 0;
  transform: scale(0.3);
  animation: sumo-dot-ring 480ms cubic-bezier(0.16, 1, 0.3, 1) 760ms forwards;
}

.sumo-dot-burst-outer {
  fill: none;
  stroke: var(--st-gold);
  stroke-width: 2;
  stroke-dasharray: 4 6;
  transform-origin: 381px 84px;
  opacity: 0;
  transform: scale(0.35);
  animation: sumo-dot-ring-outer 620ms cubic-bezier(0.16, 1, 0.3, 1) 795ms forwards;
}

/* Act 4: Bouncing Subtitle */
.sumo-subtitle-row {
  margin-top: -6px;
  padding-left: 16%;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.42em;
  font-size: clamp(13px, 3.2vw, 15.5px);
  font-weight: 600;
  letter-spacing: 0.08em;
  color: var(--st-sub-color);
}

.sumo-subtitle-char {
  display: inline-block;
  opacity: 0;
  transform: translateY(14px) scale(0.75);
}

.sumo-subtitle-char.is-dot {
  color: var(--st-gold);
  font-weight: 800;
}

.is-settled .sumo-subtitle-char {
  animation: sumo-char-bounce 420ms cubic-bezier(0.22, 1.38, 0.36, 1)
    calc(var(--char-idx, 0) * 38ms) forwards;
}

/* Subtle Skip Hint */
.sumo-skip-hint {
  position: absolute;
  bottom: max(22px, env(safe-area-inset-bottom, 22px));
  left: 50%;
  transform: translateX(-50%);
  font-size: 11px;
  letter-spacing: 0.14em;
  color: var(--st-hint-color);
  opacity: 0;
  transition: opacity 420ms ease;
  pointer-events: none;
}

.sumo-skip-hint.is-visible {
  opacity: 1;
}

/* Reduced Motion Mode */
.sumo-splash-root.is-reduced .sumo-stroke-gold {
  opacity: 0;
  animation: none;
}

.sumo-splash-root.is-reduced .sumo-stroke-ink {
  stroke-dashoffset: 0;
  animation: none;
}

.sumo-splash-root.is-reduced .sumo-dot-core,
.sumo-splash-root.is-reduced .sumo-emblem-group,
.sumo-splash-root.is-reduced .sumo-subtitle-char {
  opacity: 1;
  transform: none;
  animation: none;
}

/* ==================== KEYFRAMES ==================== */
@keyframes sumo-floor-breathe {
  0% {
    opacity: 0;
    transform: translateX(-50%) scaleX(0.35);
  }
  40% {
    opacity: 0.72;
    transform: translateX(-50%) scaleX(1.12);
  }
  100% {
    opacity: 0.56;
    transform: translateX(-50%) scaleX(0.95);
  }
}

@keyframes sumo-floor-coin {
  0% {
    opacity: 0.52;
    transform: translateX(-50%) scaleX(0.42);
  }
  45% {
    opacity: 0.28;
    transform: translateX(-50%) scaleX(0.28);
  }
  100% {
    opacity: 0.58;
    transform: translateX(-50%) scaleX(0.5);
  }
}

@keyframes sumo-hero-burst {
  0% {
    opacity: 0;
    transform: translate3d(0, 26px, -160px) scale(0.32) rotateX(48deg) rotateZ(-18deg);
  }
  58% {
    opacity: 1;
    transform: translate3d(0, -10px, 44px) scale(1.08) rotateX(-8deg) rotateZ(4deg);
  }
  100% {
    opacity: 1;
    transform: translate3d(0, 0, 28px) scale(1) rotateX(0deg) rotateZ(-2deg);
  }
}

@keyframes sumo-sat-burst {
  0% {
    opacity: 0;
    transform: translate3d(0, 14px, -140px) scale(0.22) rotateX(55deg) rotateY(-42deg) rotateZ(0deg);
  }
  55% {
    opacity: 1;
    transform: translate3d(calc(var(--tx) * 1.07), calc(var(--ty) * 1.07 - 8px), calc(var(--tz) + 26px))
      scale(1.06) rotateX(-10deg) rotateY(10deg) rotateZ(calc(var(--rz) * 1.15));
  }
  100% {
    opacity: 1;
    transform: translate3d(var(--tx), var(--ty), var(--tz)) scale(1) rotateX(0deg) rotateY(0deg)
      rotateZ(var(--rz));
  }
}

@keyframes sumo-sat-gather {
  0% {
    opacity: 1;
    transform: translate3d(var(--tx), var(--ty), var(--tz)) scale(1) rotateZ(var(--rz));
  }
  100% {
    opacity: 0;
    transform: translate3d(0, 0, -40px) scale(0.34) rotateZ(0deg);
  }
}

@keyframes sumo-hero-gather {
  0% {
    transform: translate3d(0, 0, 28px) scale(1) rotateZ(-2deg);
  }
  65% {
    transform: translate3d(0, 2px, 12px) scale(0.9) rotateZ(0deg);
  }
  100% {
    transform: translate3d(0, -4px, 32px) scale(1.05) rotateZ(0deg);
  }
}

@keyframes sumo-coin-flip {
  0% {
    transform: translate3d(0, -4px, 0) scale(1.04) rotateY(0deg) rotateZ(0deg);
  }
  45% {
    transform: translate3d(0, -26px, 50px) scale(1.16) rotateY(112deg) rotateZ(6deg);
  }
  78% {
    transform: translate3d(0, 4px, 14px) scale(0.96) rotateY(194deg) rotateZ(-3deg);
  }
  100% {
    transform: translate3d(0, 0, 0) scale(1) rotateY(180deg) rotateZ(0deg);
  }
}

@keyframes sumo-pill-shoot {
  0% {
    opacity: 0;
    transform: translate(-50%, -50%) translate3d(0, 0, 0) scaleX(0.35);
  }
  30% {
    opacity: 0.92;
  }
  100% {
    opacity: 0;
    transform: translate(-50%, -50%) translate3d(var(--sx), var(--sy), 0) scaleX(1.15);
  }
}

@keyframes sumo-crest-shrink-svg {
  0% {
    opacity: 1;
    transform: translate(0px, 0px) scale(1.1) rotate(-14deg);
  }
  44% {
    opacity: 0.96;
    transform: translate(96px, -8px) scale(0.62) rotate(10deg);
  }
  88% {
    opacity: 0.88;
    transform: translate(168px, 16px) scale(0.22) rotate(26deg);
  }
  100% {
    opacity: 0;
    transform: translate(171px, 18px) scale(0.08) rotate(32deg);
  }
}

@keyframes sumo-draw-stroke-gold {
  0% {
    stroke-dashoffset: 1005;
    opacity: 1;
  }
  78% {
    stroke-dashoffset: 0;
    opacity: 1;
  }
  100% {
    stroke-dashoffset: 0;
    opacity: 0;
  }
}

@keyframes sumo-emblem-pop {
  0% {
    opacity: 0;
    transform: scale(0.38) rotate(-18deg);
  }
  65% {
    opacity: 1;
    transform: scale(1.08) rotate(4deg);
  }
  100% {
    opacity: 1;
    transform: scale(1) rotate(0deg);
  }
}

@keyframes sumo-draw-stroke {
  0% {
    stroke-dashoffset: 1005;
  }
  100% {
    stroke-dashoffset: 0;
  }
}

@keyframes sumo-dot-pop {
  0% {
    transform: scale(0);
  }
  65% {
    transform: scale(1.36);
  }
  100% {
    transform: scale(1);
  }
}

@keyframes sumo-dot-ring {
  0% {
    opacity: 0.95;
    transform: scale(0.35);
    stroke-width: 4;
  }
  100% {
    opacity: 0;
    transform: scale(2.3);
    stroke-width: 0.5;
  }
}

@keyframes sumo-dot-ring-outer {
  0% {
    opacity: 0.85;
    transform: scale(0.4) rotate(0deg);
  }
  100% {
    opacity: 0;
    transform: scale(3.1) rotate(54deg);
  }
}

@keyframes sumo-char-bounce {
  0% {
    opacity: 0;
    transform: translateY(14px) scale(0.72);
  }
  62% {
    opacity: 1;
    transform: translateY(-4px) scale(1.08);
  }
  100% {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}
</style>
