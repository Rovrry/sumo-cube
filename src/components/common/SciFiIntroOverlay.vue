<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from '@/i18n'
import {
  evaluateSciFiTimeline,
  SCIFI_INTRO_DURATION_MS,
  SciFiIntroScene,
  type SciFiIntroPhase
} from '@/core/sciFiIntroRenderer'
import { playSciFiIntroSound } from '@/core/sciFiSoundEngine'
import { useSettingStore } from '@/stores/settingStore'

const emit = defineEmits<{
  (e: 'state-change', active: boolean): void
}>()

const { isEn } = useI18n()
const settings = useSettingStore()

const canvasRef = ref<HTMLCanvasElement | null>(null)
const visible = ref<boolean>(false)
const phase = ref<SciFiIntroPhase>('solve')
const revealOpacity = ref<number>(1)
const overallProgress = ref<number>(0)

const scene = new SciFiIntroScene()
let rafId: number | null = null
let startPerfMs = 0
let lastSoundMoveIdx = -1
let playedLock = false
let playedUnseal = false
let playedWhoosh = false

const telemetryLine = computed(() => {
  switch (phase.value) {
    case 'solve':
      return isEn.value ? 'PHASE 01 // ORBITAL APPROACH & SOLVE' : 'PHASE 01 // 星云轨道推进 · 魔方复原'
    case 'lock':
      return isEn.value ? 'PHASE 02 // QUANTUM CORE LOCK' : 'PHASE 02 // WCA 矩阵锁紧 · 能量充能'
    case 'open':
      return isEn.value ? 'PHASE 03 // VAULT UNSEAL' : 'PHASE 03 // 六面装甲展开 · 卫星飞掠'
    default:
      return isEn.value ? 'CUBEBASE LINUX // SYSTEM READY' : 'CUBEBASE LINUX // 工作台就绪'
  }
})

function stopLoop(): void {
  if (rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(rafId)
    rafId = null
  }
}

function finishIntro(): void {
  stopLoop()
  visible.value = false
  phase.value = 'done'
  revealOpacity.value = 0
  emit('state-change', false)
}

function skipIntro(): void {
  if (!visible.value) return
  finishIntro()
}

function syncAudioCues(curPhase: SciFiIntroPhase, moveIndex: number): void {
  const soundOn = settings.startupIntroSound
  if (curPhase === 'solve' && moveIndex >= 0 && moveIndex !== lastSoundMoveIdx) {
    lastSoundMoveIdx = moveIndex
    playSciFiIntroSound('layerTurn', soundOn, moveIndex)
  } else if (curPhase === 'lock' && !playedLock) {
    playedLock = true
    playSciFiIntroSound('quantumLock', soundOn)
  } else if (curPhase === 'open' && !playedUnseal) {
    playedUnseal = true
    playSciFiIntroSound('vaultUnseal', soundOn)
  } else if (curPhase === 'reveal' && !playedWhoosh) {
    playedWhoosh = true
    playSciFiIntroSound('revealWhoosh', soundOn)
  }
}

function renderFrame(elapsedMs: number): void {
  const canvas = canvasRef.value
  const state = evaluateSciFiTimeline(elapsedMs)
  phase.value = state.phase
  overallProgress.value = state.overallProgress
  revealOpacity.value = state.phase === 'reveal' ? Math.max(0, 1 - state.revealProgress) : state.phase === 'done' ? 0 : 1
  syncAudioCues(state.phase, state.moveIndex)

  if (canvas) {
    try {
      const ctx = canvas.getContext('2d')
      if (ctx) {
        const dpr = Math.min(2, window.devicePixelRatio || 1)
        const vw = window.innerWidth || 1280
        const vh = window.innerHeight || 800
        const targetW = Math.round(vw * dpr)
        const targetH = Math.round(vh * dpr)
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW
          canvas.height = targetH
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        scene.render(ctx, vw, vh, elapsedMs)
      }
    } catch {
      // Gracefully ignore missing 2D canvas context in jsdom environments
    }
  }
}

function startIntro(force = false): void {
  if (!force && !settings.startupIntroEnabled) {
    finishIntro()
    return
  }

  // Respect OS reduced-motion preference on automatic boot (manual replay always plays)
  if (
    !force &&
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    finishIntro()
    return
  }

  stopLoop()
  lastSoundMoveIdx = -1
  playedLock = false
  playedUnseal = false
  playedWhoosh = false
  visible.value = true
  phase.value = 'solve'
  revealOpacity.value = 1
  overallProgress.value = 0
  emit('state-change', true)

  startPerfMs = typeof performance !== 'undefined' ? performance.now() : Date.now()
  renderFrame(0)

  if (typeof requestAnimationFrame === 'undefined') {
    finishIntro()
    return
  }

  const tick = () => {
    if (!visible.value) return
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const elapsed = now - startPerfMs
    renderFrame(elapsed)
    if (elapsed >= SCIFI_INTRO_DURATION_MS) {
      finishIntro()
      return
    }
    rafId = requestAnimationFrame(tick)
  }

  rafId = requestAnimationFrame(tick)
}

function handleGlobalSkipKey(e: KeyboardEvent): void {
  if (!visible.value) return
  if (e.key === 'Escape' || e.code === 'Space' || e.key === 'Enter') {
    e.preventDefault()
    e.stopPropagation()
    skipIntro()
  }
}

watch(
  () => settings.introReplayNonce,
  (n) => {
    if (n > 0) {
      startIntro(true)
    }
  }
)

onMounted(() => {
  window.addEventListener('keydown', handleGlobalSkipKey, true)
  startIntro(false)
})

onBeforeUnmount(() => {
  stopLoop()
  window.removeEventListener('keydown', handleGlobalSkipKey, true)
})
</script>

<template>
  <div
    v-if="visible"
    data-testid="scifi-intro-overlay"
    :data-phase="phase"
    class="fixed inset-0 z-[100] select-none overflow-hidden"
    :style="{
      backgroundColor: '#03060D',
      opacity: revealOpacity,
      pointerEvents: phase === 'reveal' ? 'none' : 'auto'
    }"
    @click="skipIntro"
  >
    <canvas
      ref="canvasRef"
      data-testid="scifi-intro-canvas"
      class="block h-full w-full"
    />

    <!-- Crisp Minimal Sci-Fi Telemetry HUD Overlay (Bottom Bar) -->
    <div class="pointer-events-none absolute inset-x-0 bottom-8 flex flex-col items-center gap-2.5 px-6">
      <div class="flex items-center gap-2.5">
        <span
          class="h-1.5 w-1.5 rounded-full"
          :style="{
            backgroundColor: phase === 'open' || phase === 'reveal' ? '#FACC15' : '#38BDF8',
            boxShadow: phase === 'open' || phase === 'reveal' ? '0 0 10px #FACC15' : '0 0 10px #38BDF8'
          }"
        />
        <span
          data-testid="scifi-intro-telemetry"
          class="font-mono text-[11px] font-semibold uppercase tracking-[0.26em] text-sky-200/90"
        >
          {{ telemetryLine }}
        </span>
      </div>

      <!-- Thin Precision Progress Line -->
      <div class="h-[2px] w-56 overflow-hidden rounded-full bg-slate-800/90">
        <div
          class="h-full rounded-full"
          :style="{
            width: `${Math.round(overallProgress * 100)}%`,
            background: 'linear-gradient(90deg, #0284C7 0%, #38BDF8 65%, #FACC15 100%)'
          }"
        />
      </div>
    </div>

    <!-- Subtle Corner Skip Button -->
    <button
      type="button"
      data-testid="intro-skip-btn"
      class="absolute bottom-6 right-6 rounded-lg border border-slate-700/80 bg-slate-900/85 px-3 py-1.5 font-mono text-[11px] font-medium tracking-wider text-slate-300 transition-colors hover:border-sky-400/70 hover:text-sky-300"
      @click.stop="skipIntro"
    >
      {{ isEn ? 'SKIP [ESC]' : '跳过 [ESC]' }}
    </button>
  </div>
</template>
