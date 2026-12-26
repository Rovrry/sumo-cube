<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  Box,
  ChevronDown,
  ChevronUp,
  Compass,
  Crosshair,
  Lightbulb,
  Lock,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  SkipBack,
  SkipForward,
  Unlock,
  ZoomIn,
  ZoomOut
} from 'lucide-vue-next'
import { expandFormulaMoves, invertMoveToken } from '@/core/cubeSimulator'
import { flipPaletteUpsideDown } from '@/core/cubeColorScheme'
import {
  applyMoveToCubies,
  buildCaseCubiesFromFormula,
  createSolvedCubies,
  easeInOutCubic,
  isQuatOrientationAligned,
  projectMoveArrows3D,
  projectReferencePlane3D,
  type Cubie3D,
  type ProjectedReferenceBadge3D
} from '@/core/cube3dEngine'
import { drawMaglevCube3D, type MaglevFocusKind } from '@/core/maglevCubeRenderer'
import GlassLens from '@/components/common/GlassLens.vue'
import InteractiveGridBackdrop from '@/components/common/InteractiveGridBackdrop.vue'
import LiquidGlassSlider from '@/components/common/LiquidGlassSlider.vue'
import { getStageGoalMeta, type CubeStageMask } from '@/core/cubeStageMask'
import {
  quatApplyScreenTrackballDrag,
  quatFromYawPitchRoll,
  quatSlerp,
  type Quat
} from '@/core/quaternion3d'
import { useI18n } from '@/i18n'
import { useSettingStore } from '@/stores/settingStore'
import { useViewportLayout } from '@/utils/mobileEnv'
import type { Cube3dStageSize, CubeMode } from '@/types/domain'

const props = withDefaults(
  defineProps<{
    formula: string
    mode: CubeMode
    isScramble?: boolean
    title?: string
    /** Active library module name (used for smart recognition spotlight focus mask) */
    moduleName?: string
    /** True cubie-identity stage mask for current case (masks irrelevant pieces as matte gray by default) */
    stageMask?: CubeStageMask
    /** Beginner LBL Step 1 (Cross-on-Top): flips the palette upside down so chosen Bottom color sits ON TOP */
    crossOnTop?: boolean
    /** Beginner LBL Step 1 Daisy mode hint */
    daisyMode?: boolean
    /** Dedicated touch-first layout for Android phones & tablets (pinch zoom, spacious touch controls, adaptive height). */
    mobileNative?: boolean
  }>(),
  {
    isScramble: false,
    title: '',
    moduleName: '',
    stageMask: 'full',
    crossOnTop: false,
    daisyMode: false,
    mobileNative: false
  }
)

const emit = defineEmits<{
  (e: 'step-change', activeStepZeroBased: number): void
}>()

const settings = useSettingStore()
const { isEn } = useI18n()
const { isNarrowPhone } = useViewportLayout()
const crossGuideExpanded = ref(false)

const DEFAULT_YAW = -0.58
const DEFAULT_PITCH = 0.46
const DEFAULT_VIEW_QUAT: Quat = quatFromYawPitchRoll(DEFAULT_YAW, DEFAULT_PITCH, 0)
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
const basePalette = computed(() => settings.formulaColorPalette)
const palette = computed(() =>
  props.crossOnTop ? flipPaletteUpsideDown(basePalette.value) : basePalette.value
)

const effectiveStageMask = computed<CubeStageMask>(() =>
  settings.formulaFocusMask ? props.stageMask : 'full'
)
const stageGoalMeta = computed(() => getStageGoalMeta(effectiveStageMask.value))
const isStageGoalReached = computed(
  () => !startFromSolved.value && moves.value.length > 0 && stepIndex.value >= moves.value.length && !activeAnim.value
)

const activeFocusKind = computed<MaglevFocusKind>(() => 'none')

const canvasRef = ref<HTMLCanvasElement | null>(null)
const stageWrapRef = ref<HTMLDivElement | null>(null)

const startFromSolved = ref(props.isScramble)
const loopEnabled = ref(false)
const showDirectionArrows = ref(true)
const showReferencePlane = ref(true)
const lockReferenceView = ref(false)
const maglevXray = ref(false)
const isPlaying = ref(false)
const stepIndex = ref(0) // number of completed moves [0..moves.length]
const viewQuat = ref<Quat>(DEFAULT_VIEW_QUAT)

const isViewDrifted = computed(() => !isQuatOrientationAligned(viewQuat.value, DEFAULT_VIEW_QUAT))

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
let cameraResetRafId: number | null = null
let resizeObserver: ResizeObserver | null = null
let draggingOrbit = false
let lastPointerX = 0
let lastPointerY = 0
const activePointers = new Map<number, { x: number; y: number }>()
let pinchStartDist = 0
let pinchStartZoom = 1
let lastTouchTapTs = 0

function stopCameraResetAnim() {
  if (cameraResetRafId !== null && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(cameraResetRafId)
    cameraResetRafId = null
  }
}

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
  stopCameraResetAnim()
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

  const projOpts = {
    size: cubeSize.value,
    width: cssW,
    height: cssH,
    yaw: 0,
    pitch: 0,
    roll: 0,
    rotationQuat: viewQuat.value,
    colorPalette: palette.value,
    zoom: settings.cube3dZoom,
    activeMove: activeAnim.value
      ? { token: activeAnim.value.token, progress: activeAnim.value.progress }
      : null
  }

  const refPlane = showReferencePlane.value ? projectReferencePlane3D(projOpts) : null
  const isDark = settings.themeMode === 'dark'

  const drawFrontReferenceBrackets = (pts: Array<[number, number]>, frontFacing: boolean) => {
    if (pts.length !== 4) return
    ctx.save()
    ctx.strokeStyle = frontFacing ? '#10B981' : isDark ? 'rgba(16, 185, 129, 0.4)' : 'rgba(16, 185, 129, 0.45)'
    ctx.lineWidth = frontFacing ? 2.4 : 1.5
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    if (!frontFacing) {
      ctx.setLineDash([5, 5])
      ctx.beginPath()
      ctx.moveTo(pts[0][0], pts[0][1])
      ctx.lineTo(pts[1][0], pts[1][1])
      ctx.lineTo(pts[2][0], pts[2][1])
      ctx.lineTo(pts[3][0], pts[3][1])
      ctx.closePath()
      ctx.stroke()
      ctx.restore()
      return
    }
    // Crisp corner viewfinder brackets framing the canonical Front (F) face without occluding stickers
    const frac = 0.22
    for (let i = 0; i < 4; i++) {
      const curr = pts[i]
      const prev = pts[(i + 3) % 4]
      const next = pts[(i + 1) % 4]
      const p1x = curr[0] + (prev[0] - curr[0]) * frac
      const p1y = curr[1] + (prev[1] - curr[1]) * frac
      const p2x = curr[0] + (next[0] - curr[0]) * frac
      const p2y = curr[1] + (next[1] - curr[1]) * frac
      ctx.beginPath()
      ctx.moveTo(p1x, p1y)
      ctx.lineTo(curr[0], curr[1])
      ctx.lineTo(p2x, p2y)
      ctx.stroke()
    }
    ctx.restore()
  }

  const drawReferenceBadge = (badge: ProjectedReferenceBadge3D) => {
    ctx.save()
    ctx.globalAlpha = badge.frontFacing ? 0.96 : 0.38
    ctx.font = '700 10.5px "Noto Sans SC", "Inter", system-ui, sans-serif'
    const textW = ctx.measureText(badge.label).width
    const dotSpace = 10
    const padX = 6
    const pillW = textW + dotSpace + padX * 2
    const pillH = 19
    const bx = badge.x - pillW / 2
    const by = badge.y - pillH / 2

    ctx.fillStyle = isDark ? 'rgba(15, 23, 42, 0.9)' : 'rgba(255, 255, 255, 0.94)'
    ctx.strokeStyle = badge.face === 'F' ? '#10B981' : isDark ? 'rgba(148, 163, 184, 0.4)' : 'rgba(100, 116, 139, 0.35)'
    ctx.lineWidth = badge.face === 'F' ? 1.5 : 1
    ctx.beginPath()
    if (ctx.roundRect) ctx.roundRect(bx, by, pillW, pillH, 6)
    else ctx.rect(bx, by, pillW, pillH)
    ctx.fill()
    ctx.stroke()

    // Color dot
    ctx.fillStyle = badge.hex
    ctx.beginPath()
    ctx.arc(bx + padX + 3, badge.y, 3.2, 0, Math.PI * 2)
    ctx.fill()

    // Label text
    ctx.fillStyle = isDark ? '#F8FAFC' : '#0F172A'
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(badge.label, bx + padX + dotSpace, badge.y + 0.5)
    ctx.restore()
  }

  // Draw grounded reference stage platform + Front direction triangle arrow beneath the cube
  if (refPlane) {
    ctx.save()
    ctx.beginPath()
    ctx.moveTo(refPlane.floorPlateQuad[0][0], refPlane.floorPlateQuad[0][1])
    for (let i = 1; i < refPlane.floorPlateQuad.length; i++) {
      ctx.lineTo(refPlane.floorPlateQuad[i][0], refPlane.floorPlateQuad[i][1])
    }
    ctx.closePath()
    ctx.fillStyle = isDark ? 'rgba(16, 185, 129, 0.08)' : 'rgba(16, 185, 129, 0.07)'
    ctx.fill()
    ctx.strokeStyle = isDark ? 'rgba(16, 185, 129, 0.34)' : 'rgba(16, 185, 129, 0.36)'
    ctx.lineWidth = 1.2
    ctx.setLineDash([4, 4])
    ctx.stroke()
    ctx.setLineDash([])

    // Bold Front (+Z) triangle pointer on floor mat
    ctx.beginPath()
    ctx.moveTo(refPlane.floorPointer[0][0], refPlane.floorPointer[0][1])
    ctx.lineTo(refPlane.floorPointer[1][0], refPlane.floorPointer[1][1])
    ctx.lineTo(refPlane.floorPointer[2][0], refPlane.floorPointer[2][1])
    ctx.closePath()
    ctx.fillStyle = '#10B981'
    ctx.fill()
    ctx.strokeStyle = isDark ? '#0F172A' : '#FFFFFF'
    ctx.lineWidth = 1.2
    ctx.stroke()

    ctx.font = '700 10px "Noto Sans SC", "Inter", system-ui, sans-serif'
    ctx.fillStyle = isDark ? '#34D399' : '#047857'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('正面朝向', refPlane.floorLabelPos[0], refPlane.floorLabelPos[1])
    ctx.restore()

    // Draw back-facing badges and back-side front frame behind the cube
    for (const b of refPlane.faceBadges) {
      if (!b.frontFacing) drawReferenceBadge(b)
    }
    if (!refPlane.frontFacing) {
      drawFrontReferenceBrackets(refPlane.frontFrameQuad, false)
    }
  }

  drawMaglevCube3D(ctx, cubies.value, {
    ...projOpts,
    viewMode: maglevXray.value ? 'xray' : 'solid',
    stageMask: effectiveStageMask.value,
    focusKind: activeFocusKind.value,
    isDark
  })

  // Draw camera-facing Front reference viewfinder frame & F/U/R badges in front of the cube
  if (refPlane) {
    if (refPlane.frontFacing) {
      drawFrontReferenceBrackets(refPlane.frontFrameQuad, true)
    }
    for (const b of refPlane.faceBadges) {
      if (b.frontFacing) drawReferenceBadge(b)
    }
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
        yaw: 0,
        pitch: 0,
        roll: 0,
        rotationQuat: viewQuat.value,
        colorPalette: palette.value,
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

function resetReferenceView(animate = true) {
  stopCameraResetAnim()
  const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)
  if (!animate || isJsdom || typeof requestAnimationFrame === 'undefined') {
    viewQuat.value = DEFAULT_VIEW_QUAT
    renderCanvas()
    return
  }

  const startQuat = viewQuat.value
  if (isQuatOrientationAligned(startQuat, DEFAULT_VIEW_QUAT, 0.004)) {
    viewQuat.value = DEFAULT_VIEW_QUAT
    renderCanvas()
    return
  }

  const t0 = performance.now()
  const duration = 220
  const step = (now: number) => {
    const p = Math.min(1, (now - t0) / duration)
    const eased = easeInOutCubic(p)
    viewQuat.value = quatSlerp(startQuat, DEFAULT_VIEW_QUAT, eased)
    renderCanvas()
    if (p < 1) {
      cameraResetRafId = requestAnimationFrame(step)
    } else {
      viewQuat.value = DEFAULT_VIEW_QUAT
      cameraResetRafId = null
      renderCanvas()
    }
  }
  cameraResetRafId = requestAnimationFrame(step)
}

function toggleLockReferenceView() {
  lockReferenceView.value = !lockReferenceView.value
  if (lockReferenceView.value && isViewDrifted.value) {
    resetReferenceView(true)
  }
}

function resetCamera() {
  settings.setCube3dZoom(1.0)
  resetReferenceView(true)
}

function adjustZoom(delta: number) {
  settings.setCube3dZoom(settings.cube3dZoom + delta)
  renderCanvas()
}

function getPinchDistance(): number {
  const pts = Array.from(activePointers.values())
  if (pts.length < 2) return 0
  return Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y)
}

function onPointerDown(e: PointerEvent) {
  if (e.pointerType === 'touch') {
    e.preventDefault()
  }
  stopCameraResetAnim()
  ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY })

  if (activePointers.size === 1) {
    if (e.pointerType === 'touch') {
      const now = performance.now()
      if (now - lastTouchTapTs < 280) {
        lastTouchTapTs = 0
        resetReferenceView(true)
        return
      }
      lastTouchTapTs = now
    }
    if (!lockReferenceView.value) {
      draggingOrbit = true
      lastPointerX = e.clientX
      lastPointerY = e.clientY
    }
  } else if (activePointers.size === 2) {
    draggingOrbit = false
    pinchStartDist = getPinchDistance()
    pinchStartZoom = settings.cube3dZoom
  }
}

function onPointerMove(e: PointerEvent) {
  if (!activePointers.has(e.pointerId)) return
  if (e.pointerType === 'touch') {
    e.preventDefault()
  }
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY })

  if (activePointers.size >= 2 && pinchStartDist > 8) {
    const dist = getPinchDistance()
    if (dist > 0) {
      const nextZoom = Math.max(0.6, Math.min(1.8, Number((pinchStartZoom * (dist / pinchStartDist)).toFixed(2))))
      settings.setCube3dZoom(nextZoom)
      scheduleInteractiveRender()
    }
    return
  }

  if (!draggingOrbit || lockReferenceView.value) return
  const dx = e.clientX - lastPointerX
  const dy = e.clientY - lastPointerY
  lastPointerX = e.clientX
  lastPointerY = e.clientY
  const sensitivity = e.pointerType === 'touch' ? 0.0135 : 0.011
  viewQuat.value = quatApplyScreenTrackballDrag(viewQuat.value, dx, dy, sensitivity)
  scheduleInteractiveRender()
}

function onPointerUp(e: PointerEvent) {
  activePointers.delete(e.pointerId)
  ;(e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId)
  if (activePointers.size === 1 && !lockReferenceView.value) {
    const remaining = Array.from(activePointers.values())[0]
    draggingOrbit = true
    lastPointerX = remaining.x
    lastPointerY = remaining.y
    pinchStartDist = 0
  } else {
    draggingOrbit = false
    pinchStartDist = 0
  }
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
  () => [
    settings.cube3dZoom,
    settings.cube3dStageSize,
    settings.themeMode,
    settings.accentTheme,
    settings.formulaBottomColor,
    settings.formulaFrontColor,
    settings.formulaFocusMask,
    props.moduleName,
    props.stageMask,
    props.crossOnTop,
    props.daisyMode
  ],
  async () => {
    await nextTick()
    renderCanvas()
  }
)

watch(
  () => [stepIndex.value, activeAnim.value?.direction ?? 0] as const,
  ([idx, dir]) => {
    if (activeAnim.value && dir === 1) {
      emit('step-change', idx)
    } else if (idx > 0) {
      emit('step-change', idx - 1)
    } else {
      emit('step-change', -1)
    }
  },
  { immediate: true }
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
  resetPlayback,
  jumpToStep
})
</script>

<template>
  <div
    class="cb-surface cb-cube3d-surface overflow-hidden rounded-2xl"
    :class="mobileNative ? (isNarrowPhone ? 'flex flex-col' : 'flex h-full min-h-0 flex-col') : ''"
  >
    <!-- Top Header -->
    <div
      class="flex shrink-0 items-center justify-between gap-2 border-b"
      :class="mobileNative ? 'flex-nowrap overflow-x-auto px-2.5 py-2 sm:px-3' : 'flex-wrap px-4 py-2.5'"
      :style="mobileNative ? { scrollbarWidth: 'none' } : undefined"
    >
      <div v-if="!mobileNative" class="flex min-w-0 items-center gap-2">
        <Box class="h-4 w-4 shrink-0" style="color: var(--accent)" />
        <span class="truncate text-xs font-semibold" style="color: var(--text-primary)">
          3D 魔方动画演练{{ title ? ` · ${title}` : '' }}
        </span>
      </div>

      <div
        v-if="isSupported3D"
        class="flex items-center gap-1.5"
        :class="mobileNative ? 'flex-nowrap shrink-0 pr-2' : 'flex-wrap'"
      >
        <button
          type="button"
          data-testid="cube3d-ref-toggle"
          class="shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors"
          :style="
            showReferencePlane
              ? { background: 'rgba(16, 185, 129, 0.14)', color: '#059669', borderColor: '#10B981' }
              : { color: 'var(--text-muted)', borderColor: 'var(--border-subtle)' }
          "
          title="在 3D 魔方周围显示固定正面 F / 顶面 U / 右面 R 参考方向"
          @click="showReferencePlane = !showReferencePlane; renderCanvas()"
        >
          参考面
        </button>

        <button
          type="button"
          data-testid="cube3d-lock-view-btn"
          class="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors"
          :style="
            lockReferenceView
              ? { background: 'var(--accent-soft)', color: 'var(--accent)', borderColor: 'var(--accent)' }
              : { color: 'var(--text-muted)', borderColor: 'var(--border-subtle)' }
          "
          title="锁定当前参考面视角，防止误拖动丢失公式起点方向"
          @click="toggleLockReferenceView"
        >
          <Lock v-if="lockReferenceView" class="h-3 w-3" />
          <Unlock v-else class="h-3 w-3" />
          <span>{{ lockReferenceView ? (isNarrowPhone ? '已锁' : '已锁定') : isNarrowPhone ? '锁定' : '锁定视角' }}</span>
        </button>

        <button
          type="button"
          data-testid="cube3d-reset-ref-btn"
          class="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors"
          :style="
            isViewDrifted
              ? { background: 'rgba(245, 158, 11, 0.16)', color: '#D97706', borderColor: '#F59E0B' }
              : { color: 'var(--text-secondary)', borderColor: 'var(--border-subtle)' }
          "
          :title="`一键平滑复原到公式默认起始参考面视角（正面 F ${palette.faceLabelsZh.F} · 顶面 U ${palette.faceLabelsZh.U} · 底面 D ${palette.faceLabelsZh.D}）`"
          @click="resetReferenceView(true)"
        >
          <Crosshair class="h-3 w-3" />
          <span>{{ isNarrowPhone ? '复原' : '复原参考面' }}</span>
        </button>

        <button
          type="button"
          data-testid="cube3d-focus-toggle"
          class="shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors"
          :style="
            settings.formulaFocusMask
              ? { background: 'var(--accent-soft)', color: 'var(--accent)', borderColor: 'var(--accent)' }
              : { color: 'var(--text-muted)', borderColor: 'var(--border-subtle)' }
          "
          :title="
            isEn
              ? 'Stage Masking: masks pieces irrelevant to the current step in matte gray (click to inspect all 6 colors)'
              : '阶段遮罩：自动灰化当前层无关色块，消除干扰与全魔方复原误导（点击可切换全彩模式）'
          "
          @click="settings.toggleFormulaFocusMask()"
        >
          {{
            isEn
              ? settings.formulaFocusMask
                ? isNarrowPhone
                  ? 'Mask: ON'
                  : 'Stage Mask: ON'
                : 'Full'
              : settings.formulaFocusMask
                ? isNarrowPhone
                  ? '遮罩:开'
                  : '阶段遮罩：开'
                : isNarrowPhone
                  ? '全彩'
                  : '全彩模式'
          }}
        </button>

        <button
          type="button"
          data-testid="cube3d-maglev-xray-btn"
          class="shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors"
          :style="
            maglevXray
              ? { background: 'var(--accent-soft)', color: 'var(--accent)', borderColor: 'var(--accent)' }
              : { color: 'var(--text-muted)', borderColor: 'var(--border-subtle)' }
          "
          title="切换实机 UV 磁悬浮外观 / 半透明透视内部球轴与双斥力磁悬浮环"
          @click="maglevXray = !maglevXray; renderCanvas()"
        >
          {{ maglevXray ? (isNarrowPhone ? '透视:开' : '透视内核：开') : isNarrowPhone ? '透视' : '透视内核' }}
        </button>

        <button
          type="button"
          data-testid="cube3d-arrow-toggle"
          class="shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors"
          :style="
            showDirectionArrows
              ? { background: 'var(--accent-soft)', color: 'var(--accent)', borderColor: 'var(--accent)' }
              : { color: 'var(--text-muted)', borderColor: 'var(--border-subtle)' }
          "
          title="在 3D 魔方上显示当前/下一步转动方向箭头"
          @click="showDirectionArrows = !showDirectionArrows; renderCanvas()"
        >
          {{ isNarrowPhone ? '箭头' : '方向箭头' }}
        </button>

        <button
          type="button"
          class="cb-btn-ghost shrink-0 whitespace-nowrap rounded-md px-2 py-0.5 text-[11px]"
          :title="startFromSolved ? '当前：从完整魔方开始演示公式效果' : '当前：从该状态起步，播放至复原态'"
          @click="toggleStartMode"
        >
          {{ startFromSolved ? (isNarrowPhone ? '还原态' : '还原态起步') : isNarrowPhone ? '待复原' : '待复原起步' }}
        </button>

        <div
          v-if="!mobileNative"
          role="radiogroup"
          aria-orientation="horizontal"
          aria-label="3D 舞台尺寸"
          data-glass-host=""
          class="flex items-center gap-0.5 rounded-md border p-0.5"
          style="border-color: var(--border-subtle); background: var(--bg-surface-muted); --cb-segmented-inactive-color: var(--text-muted)"
        >
          <GlassLens
            :value="settings.cube3dStageSize"
            orientation="horizontal"
          />
          <button
            v-for="sz in [
              { id: 'sm', label: '小' },
              { id: 'md', label: '中' },
              { id: 'lg', label: '大' }
            ]"
            :key="sz.id"
            :data-testid="`cube3d-stage-${sz.id}`"
            type="button"
            role="radio"
            :aria-checked="settings.cube3dStageSize === sz.id"
            class="relative cursor-pointer select-none rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors"
            :style="
              settings.cube3dStageSize === sz.id
                ? { color: 'var(--accent)', fontWeight: 600 }
                : { color: 'var(--text-muted)' }
            "
            @click="settings.setCube3dStageSize(sz.id as Cube3dStageSize)"
          >
            <span
              v-if="settings.cube3dStageSize === sz.id"
              aria-hidden="true"
              data-glass-highlight=""
              class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded"
            />
            <span class="relative z-20">{{ sz.label }}</span>
          </button>
        </div>
      </div>
    </div>

    <!-- Unsupported 4x4 Fallback -->
    <div v-if="!isSupported3D" class="px-4 py-8 text-center text-xs" style="color: var(--text-muted)">
      当前 3D 实时动画引擎支持 2×2 与 3×3 魔方公式演练；四阶（4×4）可使用下方高清动作图谱逐拍对照。
    </div>

    <div v-else :class="mobileNative ? (isNarrowPhone ? 'flex flex-col p-2.5' : 'flex min-h-0 flex-1 flex-col p-2.5 sm:p-3') : 'p-3.5'">
      <!-- Beginner LBL Step 1 Orientation Guidance Banner (Collapsible 1-line pill on narrow phones) -->
      <div
        v-if="crossOnTop || daisyMode"
        data-testid="cube3d-cross-guide-banner"
        class="mb-2 rounded-xl border border-teal-500/35 bg-teal-500/10 text-teal-800 dark:text-teal-200"
        :class="isNarrowPhone ? 'px-2.5 py-1.5 text-[11px]' : 'mb-2.5 px-3 py-2 text-[11.5px] leading-relaxed'"
      >
        <template v-if="isNarrowPhone">
          <button
            type="button"
            class="flex w-full items-center justify-between gap-2 text-left font-semibold"
            @click="crossGuideExpanded = !crossGuideExpanded"
          >
            <span class="inline-flex min-w-0 items-center gap-1.5 truncate">
              <Lightbulb class="h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-300" />
              <span class="truncate">
                {{
                  crossOnTop
                    ? isEn
                      ? 'Beginner Cross-on-Top View'
                      : '新手拼十字视角（底色朝上）'
                    : isEn
                      ? 'Daisy Method View'
                      : '小花法视角（免翻魔方）'
                }}
              </span>
            </span>
            <ChevronUp v-if="crossGuideExpanded" class="h-3.5 w-3.5 shrink-0 opacity-75" />
            <ChevronDown v-else class="h-3.5 w-3.5 shrink-0 opacity-75" />
          </button>
          <p v-if="crossGuideExpanded" class="mt-1.5 leading-relaxed opacity-90">
            {{
              crossOnTop
                ? isEn
                  ? `Keep ${basePalette.faceLabelsEn.D} on TOP while building the 4 cross edges so you can watch every sticker directly. Once all 4 edges match side centers, flip ${basePalette.faceLabelsEn.D} to the bottom (z2) for Step 2.`
                  : `拼十字时将目标底色（${basePalette.faceLabelsZh.D}色）放在顶面方便直视观察；4 条棱拼齐并对准侧面中心色后，整体翻到底部（z2）即可进入第 2 步。`
                : isEn
                  ? `Hold ${basePalette.faceLabelsEn.U} center on top, gather 4 ${basePalette.faceLabelsEn.D} petals around it, align each petal with its side center, then turn F2 to drop it straight into the bottom cross.`
                  : `将顶色（${basePalette.faceLabelsZh.U}色）中心朝上，先把 4 瓣${basePalette.faceLabelsZh.D}棱围成小花，逐一对准侧面中心色后做 F2 即可落入底面十字。`
            }}
          </p>
        </template>
        <template v-else-if="crossOnTop">
          <strong>{{ isEn ? 'Beginner Cross-on-Top View:' : '新手拼十字视角（底色朝上）：' }}</strong>
          {{
            isEn
              ? `Keep ${basePalette.faceLabelsEn.D} on TOP while building the 4 cross edges so you can watch every sticker directly. Once all 4 edges match side centers, flip ${basePalette.faceLabelsEn.D} to the bottom (z2) for Step 2.`
              : `拼十字时将目标底色（${basePalette.faceLabelsZh.D}色）放在顶面方便直视观察；4 条棱拼齐并对准侧面中心色后，整体翻到底部（z2）即可进入第 2 步。`
          }}
        </template>
        <template v-else>
          <strong>{{ isEn ? 'Daisy Method View:' : '小花法视角（全程免翻魔方）：' }}</strong>
          {{
            isEn
              ? `Hold ${basePalette.faceLabelsEn.U} center on top, gather 4 ${basePalette.faceLabelsEn.D} petals around it, align each petal with its side center, then turn F2 to drop it straight into the bottom cross.`
              : `将顶色（${basePalette.faceLabelsZh.U}色）中心朝上，先把 4 瓣${basePalette.faceLabelsZh.D}棱围成小花，逐一对准侧面中心色后做 F2 即可落入底面十字。`
          }}
        </template>
      </div>

      <!-- Interactive 3D Canvas Stage -->
      <div
        ref="stageWrapRef"
        class="relative w-full touch-none select-none overflow-hidden rounded-xl border transition-[height] duration-200"
        :class="mobileNative ? (isNarrowPhone ? 'h-[246px] shrink-0' : 'min-h-[220px] flex-1') : ''"
        :style="{
          height: mobileNative ? undefined : `${stageHeight}px`,
          background: mobileNative ? 'color-mix(in srgb, var(--bg-surface-muted) 26%, transparent)' : 'var(--bg-surface-muted)',
          borderColor: 'var(--border-subtle)',
          touchAction: 'none',
          overscrollBehavior: 'contain'
        }"
      >
        <InteractiveGridBackdrop
          variant="cubes"
          :active="isPlaying || Boolean(activeAnim)"
          :disabled="!settings.microFxEnabled"
        />
        <canvas
          ref="canvasRef"
          data-testid="cube3d-canvas"
          class="relative z-10 h-full w-full touch-none"
          style="touch-action: none"
          :class="lockReferenceView ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'"
          @pointerdown="onPointerDown"
          @pointermove="onPointerMove"
          @pointerup="onPointerUp"
          @pointercancel="onPointerUp"
          @wheel="onWheelZoom"
          @dblclick="resetReferenceView(true)"
        />

        <!-- Top-Left Dynamic Active Orientation Legend (Compact on narrow phones to avoid colliding with step pill) -->
        <div
          data-testid="cube3d-orientation-legend"
          class="cb-glass-pill pointer-events-none absolute left-2 top-2 flex flex-wrap items-center rounded-lg text-[10px]"
          :class="isNarrowPhone ? 'max-w-[calc(100%-88px)] gap-x-1.5 gap-y-0.5 px-1.5 py-0.5' : 'left-2.5 gap-2 px-2 py-1'"
          style="color: var(--text-secondary)"
        >
          <span class="inline-flex items-center gap-1 font-medium">
            <span
              class="h-2 w-2 rounded-full border border-slate-500/40"
              :style="{ backgroundColor: palette.faceHex.D }"
            />{{ isNarrowPhone ? `D${palette.faceLabelsZh.D}` : isEn ? `D ${palette.faceLabelsEn.D}` : `底面 D ${palette.faceLabelsZh.D}` }}
          </span>
          <span class="inline-flex items-center gap-1 font-medium">
            <span
              class="h-2 w-2 rounded-full border border-slate-500/40"
              :style="{ backgroundColor: palette.faceHex.U }"
            />{{ isNarrowPhone ? `U${palette.faceLabelsZh.U}` : isEn ? `U ${palette.faceLabelsEn.U}` : `顶面 U ${palette.faceLabelsZh.U}` }}
          </span>
          <span class="inline-flex items-center gap-1 font-medium">
            <span
              class="h-2 w-2 rounded-full border border-slate-500/40"
              :style="{ backgroundColor: palette.faceHex.F }"
            />{{ isNarrowPhone ? `F${palette.faceLabelsZh.F}` : isEn ? `F ${palette.faceLabelsEn.F}` : `正面 F ${palette.faceLabelsZh.F}` }}
          </span>
          <span class="inline-flex items-center gap-1 font-medium">
            <span
              class="h-2 w-2 rounded-full border border-slate-500/40"
              :style="{ backgroundColor: palette.faceHex.R }"
            />{{ isNarrowPhone ? `R${palette.faceLabelsZh.R}` : isEn ? `R ${palette.faceLabelsEn.R}` : `右面 R ${palette.faceLabelsZh.R}` }}
          </span>
        </div>

        <div class="pointer-events-none absolute right-2 top-2 flex flex-col items-end gap-1 sm:right-2.5">
          <div
            class="cb-glass-pill rounded-lg px-2 py-0.5 font-mono text-[11px] font-semibold"
            style="color: var(--accent)"
          >
            <span v-if="activeAnim">{{ isNarrowPhone ? activeAnim.token : `执行中：${activeAnim.token}` }}</span>
            <span v-else-if="moves.length > 0">{{ stepIndex }} / {{ moves.length }}{{ isNarrowPhone ? '' : ' 步' }}</span>
            <span v-else>就绪</span>
          </div>
          <div
            v-if="effectiveStageMask !== 'full'"
            data-testid="cube3d-stage-scope-pill"
            class="cb-glass-pill rounded-md px-1.5 py-0.5 text-[10px] font-medium sm:px-2"
            style="color: var(--text-secondary)"
          >
            {{ isEn ? stageGoalMeta.shortEn : stageGoalMeta.shortZh }}
          </div>
        </div>

        <!-- Stage Completion Goal Banner (clarifies exact step goal reached instead of implying full cube solve) -->
        <div
          v-if="isStageGoalReached"
          data-testid="cube3d-stage-goal-badge"
          class="pointer-events-none absolute left-1/2 top-11 -translate-x-1/2 whitespace-nowrap rounded-full border border-emerald-500/45 bg-emerald-500/15 px-3 py-1 text-[11px] font-semibold text-emerald-700 shadow-sm dark:text-emerald-300"
        >
          ✓ {{ isEn ? `Step Goal: ${stageGoalMeta.en}` : `本步达成：${stageGoalMeta.zh}` }}
        </div>

        <!-- Bottom-Left Orientation Alignment Status / One-Click Reset Reference Banner -->
        <button
          v-if="isViewDrifted"
          type="button"
          data-testid="cube3d-reset-ref-banner"
          class="absolute bottom-2 left-2 inline-flex items-center gap-1.5 rounded-lg border border-amber-500/70 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-600 shadow-sm transition-colors hover:bg-amber-500/25 dark:text-amber-300 sm:left-2.5"
          @click="resetReferenceView(true)"
        >
          <Crosshair class="h-3.5 w-3.5" />
          <span>{{ isNarrowPhone ? '一键复原参考面' : '视角已偏移 · 一键复原参考面' }}</span>
        </button>
        <div
          v-else
          class="cb-glass-pill pointer-events-none absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] sm:left-2.5"
          style="color: var(--text-muted)"
        >
          <Lock v-if="lockReferenceView" class="h-3 w-3 text-emerald-500" />
          <span>
            {{
              isNarrowPhone
                ? lockReferenceView
                  ? '已锁定参考面 · 双指缩放'
                  : '单指 360° 拖动 · 双指缩放'
                : lockReferenceView
                  ? '已锁定参考面视角 · 滚轮可缩放'
                  : '已对准参考面 · 支持 360° 全向拖拽 / 双击复原'
            }}
          </span>
        </div>

        <!-- Floating Zoom & Reset Controls (Hidden on narrow phones where pinch-to-zoom is native and avoids bottom HUD collisions) -->
        <div
          v-if="!isNarrowPhone"
          class="cb-glass-pill absolute bottom-2 right-2 flex items-center gap-1 rounded-xl px-1.5 py-1"
        >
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

      <!-- Playback Controls -->
      <div class="mt-2.5 flex shrink-0 items-center justify-between gap-2">
        <div class="flex w-full items-center gap-1.5" :class="isNarrowPhone ? 'justify-between' : ''">
          <button
            type="button"
            data-fx-spark="accent"
            class="cb-btn-ghost flex items-center justify-center rounded-lg"
            :class="mobileNative ? 'h-9 w-9' : 'p-1.5'"
            title="重置到起点"
            @click="resetPlayback"
          >
            <RotateCcw class="h-4 w-4" />
          </button>
          <button
            type="button"
            data-fx-spark="accent"
            class="cb-btn-ghost flex items-center justify-center rounded-lg"
            :class="mobileNative ? 'h-9 w-9' : 'p-1.5'"
            title="上一步"
            :disabled="stepIndex <= 0 || Boolean(activeAnim)"
            @click="stepBackward"
          >
            <SkipBack class="h-4 w-4" />
          </button>
          <button
            type="button"
            data-testid="cube3d-play-btn"
            data-fx-spark="boom:accent"
            data-fx-magnetic="4"
            class="cb-btn-primary inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold"
            :class="mobileNative ? 'h-9 flex-1 px-4 text-xs' : 'px-3.5 py-1.5 text-xs'"
            :disabled="moves.length === 0"
            @click="togglePlay"
          >
            <Pause v-if="isPlaying" class="h-3.5 w-3.5" />
            <Play v-else class="h-3.5 w-3.5" />
            <span>{{ isPlaying ? '暂停' : '播放演示' }}</span>
          </button>
          <button
            type="button"
            data-fx-spark="accent"
            class="cb-btn-ghost flex items-center justify-center rounded-lg"
            :class="mobileNative ? 'h-9 w-9' : 'p-1.5'"
            title="下一步"
            :disabled="stepIndex >= moves.length || Boolean(activeAnim)"
            @click="stepForward"
          >
            <SkipForward class="h-4 w-4" />
          </button>
          <button
            type="button"
            class="flex items-center justify-center rounded-lg border transition-colors"
            :class="mobileNative ? 'h-9 w-9' : 'p-1.5'"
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

          <!-- Compact Desktop Zoom Slider inline on wide screens (Android uses pinch-to-zoom) -->
          <label
            v-if="!mobileNative"
            class="ml-auto hidden items-center gap-2 rounded-lg border px-2.5 py-1 text-[11px] sm:flex"
            style="background: var(--bg-surface-muted); border-color: var(--border-subtle)"
          >
            <span class="shrink-0 tabular-nums" style="color: var(--text-muted)">缩放 {{ Math.round(settings.cube3dZoom * 100) }}%</span>
            <input
              type="range"
              min="0.6"
              max="1.8"
              step="0.05"
              :value="settings.cube3dZoom"
              class="h-1.5 w-24 cursor-pointer accent-current"
              style="color: var(--accent)"
              @input="settings.setCube3dZoom(Number(($event.target as HTMLInputElement).value))"
            />
          </label>
        </div>
      </div>

      <!-- Liquid Glass Magnifying Speed Slider (Synced on Android & Linux Desktop) -->
      <div class="mt-2.5">
        <LiquidGlassSlider
          :model-value="settings.cube3dSpeed"
          :min="0.25"
          :max="2.5"
          :step="0.05"
          :label="isEn ? 'Playback Speed' : '演示速度'"
          unit="x"
          :decimals="2"
          :presets="SPEED_PRESETS"
          preset-test-id-prefix="cube3d-speed-"
          :compact="isNarrowPhone"
          @update:model-value="settings.setCube3dSpeed($event)"
        />
      </div>

      <!-- Interactive Step Timeline -->
      <div
        v-if="moves.length > 0"
        class="mt-2.5 flex gap-1"
        :class="isNarrowPhone ? 'flex-nowrap overflow-x-auto pb-0.5' : 'flex-wrap'"
        :style="isNarrowPhone ? { scrollbarWidth: 'none' } : undefined"
      >
        <button
          v-for="(mv, idx) in moves"
          :key="`${mv}-${idx}`"
          type="button"
          data-testid="cube3d-step-chip"
          class="shrink-0 rounded-md border px-2 py-0.5 font-mono text-xs font-semibold transition-all"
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
