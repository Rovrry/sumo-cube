<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  Box,
  Compass,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  SkipBack,
  SkipForward,
  ZoomIn,
  ZoomOut
} from 'lucide-vue-next'
import { expandFormulaMoves, invertMoveToken } from '@/core/cubeSimulator'
import {
  applyMoveToCubies,
  buildCaseCubiesFromFormula,
  createSolvedCubies,
  projectCubiesToQuads,
  projectMoveArrows3D,
  type Cubie3D
} from '@/core/cube3dEngine'
import { useSettingStore } from '@/stores/settingStore'
import type { Cube3dStageSize, CubeMode } from '@/types/domain'

const props = withDefaults(
  defineProps<{
    formula: string
    mode: CubeMode
    isScramble?: boolean
    title?: string
  }>(),
  {
    isScramble: false,
    title: ''
  }
)

const settings = useSettingStore()

const DEFAULT_YAW = -0.58
const DEFAULT_PITCH = 0.46
const SPEED_PRESETS = [0.25, 0.5, 1, 1.5, 2]
const STAGE_HEIGHTS: Record<Cube3dStageSize, number> = {
  sm: 220,
  md: 300,
  lg: 410
}

const isSupported3D = computed(() => props.mode === '2x2' || props.mode === '3x3')
const cubeSize = computed<2 | 3>(() => (props.mode === '2x2' ? 2 : 3))
const moves = computed(() => (isSupported3D.value && props.formula.trim() ? expandFormulaMoves(props.formula) : []))
const stageHeight = computed(() => STAGE_HEIGHTS[settings.cube3dStageSize])

const canvasRef = ref<HTMLCanvasElement | null>(null)
const stageWrapRef = ref<HTMLDivElement | null>(null)

const startFromSolved = ref(props.isScramble)
const loopEnabled = ref(false)
const showDirectionArrows = ref(true)
const isPlaying = ref(false)
const stepIndex = ref(0) // number of completed moves [0..moves.length]
const yaw = ref(DEFAULT_YAW)
const pitch = ref(DEFAULT_PITCH)

const cubies = ref<Cubie3D[]>(createSolvedCubies(3))
const activeAnim = ref<{
  token: string
  direction: 1 | -1
  progress: number
  startTime: number
  durationMs: number
  autoContinue: boolean
} | null>(null)

let rafId: number | null = null
let interactiveRafId: number | null = null
let resizeObserver: ResizeObserver | null = null
let draggingOrbit = false
let lastPointerX = 0
let lastPointerY = 0

function scheduleInteractiveRender() {
  if (interactiveRafId !== null) return
  if (typeof requestAnimationFrame === 'undefined') {
    renderCanvas()
    return
  }
  interactiveRafId = requestAnimationFrame(() => {
    interactiveRafId = null
    renderCanvas()
  })
}

function computeInitialCubies(): Cubie3D[] {
  if (!isSupported3D.value) return createSolvedCubies(3)
  if (!props.formula.trim() || startFromSolved.value) {
    return createSolvedCubies(cubeSize.value)
  }
  return buildCaseCubiesFromFormula(props.formula, cubeSize.value)
}

function rebuildCubiesAtStep(targetStep: number) {
  const clamped = Math.max(0, Math.min(moves.value.length, targetStep))
  let state = computeInitialCubies()
  for (let i = 0; i < clamped; i++) {
    state = applyMoveToCubies(state, moves.value[i], cubeSize.value)
  }
  cubies.value = state
  stepIndex.value = clamped
}

function stopLoop() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId)
    rafId = null
  }
  if (interactiveRafId !== null && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(interactiveRafId)
    interactiveRafId = null
  }
}

function renderCanvas() {
  const canvas = canvasRef.value
  if (!canvas || !isSupported3D.value) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const rect = canvas.getBoundingClientRect()
  const cssW = Math.max(200, Math.round(rect.width || 320))
  const cssH = Math.max(180, Math.round(rect.height || stageHeight.value))
  const dpr = Math.min(window.devicePixelRatio || 1, 2)

  const targetW = Math.round(cssW * dpr)
  const targetH = Math.round(cssH * dpr)
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW
    canvas.height = targetH
  }

  ctx.save()
  ctx.scale(dpr, dpr)
  ctx.clearRect(0, 0, cssW, cssH)

  // Soft floor ambient shadow beneath cube
  const shadowRx = Math.min(cssW, cssH) * 0.24 * settings.cube3dZoom
  const shadowRy = shadowRx * 0.28
  const grad = ctx.createRadialGradient(
    cssW / 2,
    cssH * 0.84,
    2,
    cssW / 2,
    cssH * 0.84,
    Math.max(12, shadowRx)
  )
  grad.addColorStop(0, settings.themeMode === 'dark' ? 'rgba(0,0,0,0.48)' : 'rgba(15,23,42,0.16)')
  grad.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.ellipse(cssW / 2, cssH * 0.84, Math.max(10, shadowRx), Math.max(4, shadowRy), 0, 0, Math.PI * 2)
  ctx.fill()

  const quads = projectCubiesToQuads(cubies.value, {
    size: cubeSize.value,
    width: cssW,
    height: cssH,
    yaw: yaw.value,
    pitch: pitch.value,
    zoom: settings.cube3dZoom,
    activeMove: activeAnim.value
      ? { token: activeAnim.value.token, progress: activeAnim.value.progress }
      : null
  })

  for (const q of quads) {
    ctx.beginPath()
    ctx.moveTo(q.points[0][0], q.points[0][1])
    for (let i = 1; i < q.points.length; i++) {
      ctx.lineTo(q.points[i][0], q.points[i][1])
    }
    ctx.closePath()
    ctx.fillStyle = q.fill
    ctx.fill()
    ctx.strokeStyle = q.stroke
    ctx.lineWidth = q.strokeWidth
    ctx.lineJoin = 'round'
    ctx.stroke()
  }

  // Draw 3D turn direction arrow overlay for active move (or subtle preview of upcoming move)
  if (showDirectionArrows.value) {
    const arrowToken = activeAnim.value
      ? activeAnim.value.token
      : stepIndex.value < moves.value.length
        ? moves.value[stepIndex.value]
        : ''

    if (arrowToken) {
      const isLive = Boolean(activeAnim.value)
      const arrows = projectMoveArrows3D(arrowToken, {
        size: cubeSize.value,
        width: cssW,
        height: cssH,
        yaw: yaw.value,
        pitch: pitch.value,
        zoom: settings.cube3dZoom,
        activeMove: activeAnim.value
          ? { token: activeAnim.value.token, progress: activeAnim.value.progress }
          : null
      })

      const accentColor = settings.themeMode === 'dark' ? '#38BDF8' : '#2563EB'
      const haloColor = settings.themeMode === 'dark' ? 'rgba(9, 9, 11, 0.85)' : 'rgba(255, 255, 255, 0.92)'

      for (const arrow of arrows) {
        if (arrow.points.length < 2) continue
        ctx.save()
        ctx.globalAlpha = isLive ? 0.98 : 0.72
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'

        // High-contrast outer halo
        ctx.beginPath()
        ctx.moveTo(arrow.points[0][0], arrow.points[0][1])
        for (let i = 1; i < arrow.points.length; i++) {
          ctx.lineTo(arrow.points[i][0], arrow.points[i][1])
        }
        ctx.strokeStyle = haloColor
        ctx.lineWidth = isLive ? 8.5 : 6.5
        if (!isLive) ctx.setLineDash([7, 5])
        ctx.stroke()

        // Vivid inner directional arc
        ctx.strokeStyle = accentColor
        ctx.lineWidth = isLive ? 4.5 : 3.2
        ctx.stroke()
        ctx.setLineDash([])

        // Arrowhead
        ctx.beginPath()
        ctx.moveTo(arrow.head[0][0], arrow.head[0][1])
        ctx.lineTo(arrow.head[1][0], arrow.head[1][1])
        ctx.lineTo(arrow.head[2][0], arrow.head[2][1])
        ctx.closePath()
        ctx.fillStyle = accentColor
        ctx.fill()
        ctx.strokeStyle = haloColor
        ctx.lineWidth = 2
        ctx.stroke()

        // Move badge on arrow (e.g. R / U2)
        const badgeText = arrow.isDouble ? `${arrowToken} (180°)` : arrowToken
        ctx.font = '700 12px "JetBrains Mono", ui-monospace, monospace'
        const tw = ctx.measureText(badgeText).width
        const bx = arrow.labelPos[0] - tw / 2 - 6
        const by = arrow.labelPos[1] - 10
        ctx.fillStyle = haloColor
        ctx.beginPath()
        ctx.roundRect?.(bx, by, tw + 12, 20, 6)
        ctx.fill()
        ctx.strokeStyle = accentColor
        ctx.lineWidth = 1.2
        ctx.stroke()
        ctx.fillStyle = accentColor
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(badgeText, arrow.labelPos[0], arrow.labelPos[1])
        ctx.restore()
      }
    }
  }

  ctx.restore()
}

function startMoveAnimation(token: string, direction: 1 | -1, autoContinue: boolean) {
  const isDouble = token.includes('2')
  const baseDuration = isDouble ? 660 : 480
  const durationMs = Math.max(110, Math.round(baseDuration / settings.cube3dSpeed))

  activeAnim.value = {
    token,
    direction,
    progress: 0,
    startTime: performance.now(),
    durationMs,
    autoContinue
  }

  const tick = (now: number) => {
    const anim = activeAnim.value
    if (!anim) {
      rafId = null
      return
    }
    const elapsed = now - anim.startTime
    const p = Math.min(1, elapsed / anim.durationMs)
    anim.progress = p
    renderCanvas()

    if (p < 1) {
      rafId = requestAnimationFrame(tick)
      return
    }

    // Commit finished discrete move
    cubies.value = applyMoveToCubies(cubies.value, anim.token, cubeSize.value)
    stepIndex.value = Math.max(0, Math.min(moves.value.length, stepIndex.value + anim.direction))
    const shouldContinue = anim.autoContinue && isPlaying.value
    activeAnim.value = null
    renderCanvas()

    if (shouldContinue) {
      if (stepIndex.value < moves.value.length) {
        startMoveAnimation(moves.value[stepIndex.value], 1, true)
      } else if (loopEnabled.value && moves.value.length > 0) {
        rebuildCubiesAtStep(0)
        renderCanvas()
        startMoveAnimation(moves.value[0], 1, true)
      } else {
        isPlaying.value = false
        rafId = null
      }
    } else {
      rafId = null
    }
  }

  stopLoop()
  rafId = requestAnimationFrame(tick)
}

function resetPlayback() {
  isPlaying.value = false
  activeAnim.value = null
  stopLoop()
  rebuildCubiesAtStep(0)
  renderCanvas()
}

function togglePlay() {
  if (moves.value.length === 0) return
  if (isPlaying.value) {
    isPlaying.value = false
    return
  }
  if (stepIndex.value >= moves.value.length && !activeAnim.value) {
    rebuildCubiesAtStep(0)
    renderCanvas()
  }
  isPlaying.value = true
  if (activeAnim.value) {
    activeAnim.value.autoContinue = true
  } else {
    startMoveAnimation(moves.value[stepIndex.value], 1, true)
  }
}

function playFromStart() {
  if (moves.value.length === 0 || !isSupported3D.value) return
  resetPlayback()
  isPlaying.value = true
  startMoveAnimation(moves.value[0], 1, true)
}

function stepForward() {
  if (activeAnim.value || stepIndex.value >= moves.value.length) return
  isPlaying.value = false
  startMoveAnimation(moves.value[stepIndex.value], 1, false)
}

function stepBackward() {
  if (activeAnim.value || stepIndex.value <= 0) return
  isPlaying.value = false
  const prevMove = moves.value[stepIndex.value - 1]
  startMoveAnimation(invertMoveToken(prevMove), -1, false)
}

function jumpToStep(targetCount: number) {
  isPlaying.value = false
  activeAnim.value = null
  stopLoop()
  rebuildCubiesAtStep(targetCount)
  renderCanvas()
}

function resetCamera() {
  yaw.value = DEFAULT_YAW
  pitch.value = DEFAULT_PITCH
  settings.setCube3dZoom(1.0)
  renderCanvas()
}

function adjustZoom(delta: number) {
  settings.setCube3dZoom(settings.cube3dZoom + delta)
  renderCanvas()
}

function onPointerDown(e: PointerEvent) {
  draggingOrbit = true
  lastPointerX = e.clientX
  lastPointerY = e.clientY
  ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
}

function onPointerMove(e: PointerEvent) {
  if (!draggingOrbit) return
  const dx = e.clientX - lastPointerX
  const dy = e.clientY - lastPointerY
  lastPointerX = e.clientX
  lastPointerY = e.clientY
  yaw.value += dx * 0.011
  pitch.value = Math.max(-1.35, Math.min(1.35, pitch.value + dy * 0.011))
  scheduleInteractiveRender()
}

function onPointerUp(e: PointerEvent) {
  draggingOrbit = false
  ;(e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId)
}

function onWheelZoom(e: WheelEvent) {
  e.preventDefault()
  const delta = e.deltaY < 0 ? 0.1 : -0.1
  settings.setCube3dZoom(settings.cube3dZoom + delta)
  scheduleInteractiveRender()
}

function toggleStartMode() {
  startFromSolved.value = !startFromSolved.value
  resetPlayback()
}

watch(
  () => [props.formula, props.mode, props.isScramble] as const,
  ([, , scramble]) => {
    startFromSolved.value = Boolean(scramble)
    resetPlayback()
  },
  { immediate: true }
)

watch(
  () => [settings.cube3dZoom, settings.cube3dStageSize, settings.themeMode, settings.accentTheme],
  async () => {
    await nextTick()
    renderCanvas()
  }
)

onMounted(async () => {
  await nextTick()
  renderCanvas()
  if (typeof ResizeObserver !== 'undefined' && stageWrapRef.value) {
    resizeObserver = new ResizeObserver(() => scheduleInteractiveRender())
    resizeObserver.observe(stageWrapRef.value)
  }
})

onBeforeUnmount(() => {
  stopLoop()
  resizeObserver?.disconnect()
})

defineExpose({
  playFromStart,
  resetPlayback
})
</script>

<template>
  <div class="cb-surface cb-cube3d-surface overflow-hidden rounded-2xl">
    <!-- Top Header -->
    <div class="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5">
      <div class="flex min-w-0 items-center gap-2">
        <Box class="h-4 w-4 shrink-0" style="color: var(--accent)" />
        <span class="truncate text-xs font-semibold" style="color: var(--text-primary)">
          3D 魔方动画演练{{ title ? ` · ${title}` : '' }}
        </span>
      </div>

      <div v-if="isSupported3D" class="flex items-center gap-1.5">
        <button
          type="button"
          data-testid="cube3d-arrow-toggle"
          class="rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors"
          :style="
            showDirectionArrows
              ? { background: 'var(--accent-soft)', color: 'var(--accent)', borderColor: 'var(--accent)' }
              : { color: 'var(--text-muted)', borderColor: 'var(--border-subtle)' }
          "
          title="在 3D 魔方上显示当前/下一步转动方向箭头"
          @click="showDirectionArrows = !showDirectionArrows; renderCanvas()"
        >
          方向箭头
        </button>

        <button
          type="button"
          class="cb-btn-ghost rounded-md px-2 py-0.5 text-[11px]"
          :title="startFromSolved ? '当前：从完整魔方开始演示公式效果' : '当前：从该状态起步，播放至复原态'"
          @click="toggleStartMode"
        >
          {{ startFromSolved ? '还原态起步' : '待复原起步' }}
        </button>

        <div class="flex items-center gap-0.5 rounded-md border p-0.5" style="border-color: var(--border-subtle)">
          <button
            v-for="sz in [
              { id: 'sm', label: '小' },
              { id: 'md', label: '中' },
              { id: 'lg', label: '大' }
            ]"
            :key="sz.id"
            :data-testid="`cube3d-stage-${sz.id}`"
            type="button"
            class="rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors"
            :style="
              settings.cube3dStageSize === sz.id
                ? { background: 'var(--accent)', color: 'var(--accent-fg, #fff)' }
                : { color: 'var(--text-muted)' }
            "
            @click="settings.setCube3dStageSize(sz.id as Cube3dStageSize)"
          >
            {{ sz.label }}
          </button>
        </div>
      </div>
    </div>

    <!-- Unsupported 4x4 Fallback -->
    <div v-if="!isSupported3D" class="px-4 py-8 text-center text-xs" style="color: var(--text-muted)">
      当前 3D 实时动画引擎支持 2×2 与 3×3 魔方公式演练；四阶（4×4）可使用下方高清动作图谱逐拍对照。
    </div>

    <div v-else class="p-3.5">
      <!-- Interactive 3D Canvas Stage -->
      <div
        ref="stageWrapRef"
        class="relative w-full select-none overflow-hidden rounded-xl border transition-[height] duration-200"
        :style="{
          height: `${stageHeight}px`,
          background: 'var(--bg-surface-muted)',
          borderColor: 'var(--border-subtle)'
        }"
      >
        <canvas
          ref="canvasRef"
          data-testid="cube3d-canvas"
          class="h-full w-full cursor-grab active:cursor-grabbing"
          @pointerdown="onPointerDown"
          @pointermove="onPointerMove"
          @pointerup="onPointerUp"
          @pointercancel="onPointerUp"
          @wheel="onWheelZoom"
          @dblclick="resetCamera"
        />

        <!-- Floating Hint & Step Badge -->
        <div
          class="cb-glass-pill pointer-events-none absolute left-2.5 top-2 rounded-lg px-2 py-0.5 text-[10px]"
          style="color: var(--text-muted)"
        >
          拖拽 360° 旋转 · 滚轮缩放
        </div>

        <div
          class="cb-glass-pill pointer-events-none absolute right-2.5 top-2 rounded-lg px-2 py-0.5 font-mono text-[11px] font-semibold"
          style="color: var(--accent)"
        >
          <span v-if="activeAnim">执行中：{{ activeAnim.token }}</span>
          <span v-else-if="moves.length > 0">{{ stepIndex }} / {{ moves.length }} 步</span>
          <span v-else>就绪</span>
        </div>

        <!-- Floating Zoom & Reset Controls -->
        <div class="cb-glass-pill absolute bottom-2 right-2 flex items-center gap-1 rounded-xl px-1.5 py-1">
          <button
            type="button"
            data-testid="cube3d-zoom-out"
            class="rounded p-1 hover:bg-black/5"
            title="缩小 3D 模型"
            style="color: var(--text-secondary)"
            @click="adjustZoom(-0.15)"
          >
            <ZoomOut class="h-3.5 w-3.5" />
          </button>
          <span class="min-w-[38px] text-center font-mono text-[11px]" style="color: var(--text-primary)">
            {{ Math.round(settings.cube3dZoom * 100) }}%
          </span>
          <button
            type="button"
            data-testid="cube3d-zoom-in"
            class="rounded p-1 hover:bg-black/5"
            title="放大 3D 模型"
            style="color: var(--text-secondary)"
            @click="adjustZoom(0.15)"
          >
            <ZoomIn class="h-3.5 w-3.5" />
          </button>
          <div class="mx-0.5 h-3.5 w-px" style="background: var(--border-subtle)" />
          <button
            type="button"
            class="rounded p-1 hover:bg-black/5"
            title="重置视角与缩放（或双击画布）"
            style="color: var(--text-secondary)"
            @click="resetCamera"
          >
            <Compass class="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <!-- Playback Controls + Speed -->
      <div class="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-1.5">
          <button
            type="button"
            class="cb-btn-ghost rounded-lg p-1.5"
            title="重置到起点"
            @click="resetPlayback"
          >
            <RotateCcw class="h-4 w-4" />
          </button>
          <button
            type="button"
            class="cb-btn-ghost rounded-lg p-1.5"
            title="上一步"
            :disabled="stepIndex <= 0 || Boolean(activeAnim)"
            @click="stepBackward"
          >
            <SkipBack class="h-4 w-4" />
          </button>
          <button
            type="button"
            data-testid="cube3d-play-btn"
            class="cb-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold"
            :disabled="moves.length === 0"
            @click="togglePlay"
          >
            <Pause v-if="isPlaying" class="h-3.5 w-3.5" />
            <Play v-else class="h-3.5 w-3.5" />
            <span>{{ isPlaying ? '暂停' : '播放演示' }}</span>
          </button>
          <button
            type="button"
            class="cb-btn-ghost rounded-lg p-1.5"
            title="下一步"
            :disabled="stepIndex >= moves.length || Boolean(activeAnim)"
            @click="stepForward"
          >
            <SkipForward class="h-4 w-4" />
          </button>
          <button
            type="button"
            class="rounded-lg border p-1.5 transition-colors"
            :title="loopEnabled ? '关闭循环播放' : '开启循环播放'"
            :style="
              loopEnabled
                ? { background: 'var(--accent-soft)', color: 'var(--accent)', borderColor: 'var(--accent)' }
                : { color: 'var(--text-muted)', borderColor: 'var(--border-subtle)' }
            "
            @click="loopEnabled = !loopEnabled"
          >
            <Repeat class="h-4 w-4" />
          </button>
        </div>

        <!-- Speed Controls -->
        <div class="flex items-center gap-1.5">
          <span class="text-[11px]" style="color: var(--text-muted)">速度</span>
          <div class="flex items-center gap-0.5 rounded-lg border p-0.5" style="background: var(--bg-surface-muted); border-color: var(--border-subtle)">
            <button
              v-for="sp in SPEED_PRESETS"
              :key="sp"
              :data-testid="`cube3d-speed-${sp}`"
              type="button"
              class="rounded px-1.5 py-0.5 font-mono text-[11px] font-medium transition-colors"
              :style="
                Math.abs(settings.cube3dSpeed - sp) < 0.05
                  ? { background: 'var(--accent)', color: 'var(--accent-fg, #fff)' }
                  : { color: 'var(--text-secondary)' }
              "
              @click="settings.setCube3dSpeed(sp)"
            >
              {{ sp }}x
            </button>
          </div>
        </div>
      </div>

      <!-- Fine Sliders Row (Speed + Zoom) -->
      <div class="mt-2.5 grid grid-cols-2 gap-3 rounded-lg border px-3 py-2 text-[11px]" style="background: var(--bg-surface-muted); border-color: var(--border-subtle)">
        <label class="flex items-center gap-2">
          <span class="shrink-0" style="color: var(--text-muted)">播速 {{ settings.cube3dSpeed.toFixed(2) }}x</span>
          <input
            type="range"
            min="0.25"
            max="2.5"
            step="0.05"
            :value="settings.cube3dSpeed"
            class="h-1.5 w-full cursor-pointer accent-current"
            style="color: var(--accent)"
            @input="settings.setCube3dSpeed(Number(($event.target as HTMLInputElement).value))"
          />
        </label>
        <label class="flex items-center gap-2">
          <span class="shrink-0" style="color: var(--text-muted)">缩放 {{ Math.round(settings.cube3dZoom * 100) }}%</span>
          <input
            type="range"
            min="0.6"
            max="1.8"
            step="0.05"
            :value="settings.cube3dZoom"
            class="h-1.5 w-full cursor-pointer accent-current"
            style="color: var(--accent)"
            @input="settings.setCube3dZoom(Number(($event.target as HTMLInputElement).value))"
          />
        </label>
      </div>

      <!-- Interactive Step Timeline -->
      <div v-if="moves.length > 0" class="mt-2.5 flex flex-wrap gap-1">
        <button
          v-for="(mv, idx) in moves"
          :key="`${mv}-${idx}`"
          type="button"
          data-testid="cube3d-step-chip"
          class="rounded-md border px-2 py-0.5 font-mono text-xs font-semibold transition-all"
          :style="
            (activeAnim && activeAnim.direction === 1 && stepIndex === idx) ||
            (!activeAnim && stepIndex === idx + 1)
              ? { background: 'var(--accent)', color: 'var(--accent-fg, #fff)', borderColor: 'var(--accent)' }
              : idx < stepIndex
                ? { background: 'var(--accent-soft)', color: 'var(--accent)', borderColor: 'transparent' }
                : { background: 'var(--bg-surface-muted)', color: 'var(--text-secondary)', borderColor: 'var(--border-subtle)' }
          "
          :title="`点击跳转到第 ${idx + 1} 步之后（${mv}）`"
          @click="jumpToStep(idx + 1)"
        >
          {{ mv }}
        </button>
      </div>
    </div>
  </div>
</template>
