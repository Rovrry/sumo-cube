<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  BookOpen,
  EyeOff,
  Minus,
  Play,
  Plus,
  Shuffle,
  Sparkles,
  Square,
  Timer,
  Volume2,
  VolumeX,
  X
} from 'lucide-vue-next'
import { playPetSound } from '@/core/petSoundEngine'
import { useI18n } from '@/i18n'
import {
  getMoodMeta,
  MASCOT_IDLE_ACTION_CATALOG,
  MASCOT_MAX_SCALE,
  MASCOT_MIN_SCALE,
  MASCOT_MOOD_CATALOG,
  MASCOT_SCALE_STEP,
  useAiMascotStore,
  type MascotIdleAction,
  type MascotMood
} from '@/stores/aiMascotStore'
import { useSmartCubeStore } from '@/stores/smartCubeStore'
import { useUiStore } from '@/stores/uiStore'
import { triggerMobileHaptic, useViewportLayout } from '@/utils/mobileEnv'
import { createVelocityTracker, rubberBand, runAnalyticalSpring2D } from '@/utils/touchPhysics'
import mascotPlayImg from '@/assets/mascot/girl-play.png'
import mascotTadaImg from '@/assets/mascot/girl-tada.png'
import mascotYayImg from '@/assets/mascot/girl-yay.png'

const router = useRouter()
const { isEn } = useI18n()
const mascot = useAiMascotStore()
const smartStore = useSmartCubeStore()
const ui = useUiStore()
const { isAndroidTouchMode } = useViewportLayout()

const PET_SCALE_PRESETS = [
  { labelZh: '小', labelEn: 'S', value: 0.7 },
  { labelZh: '标准', labelEn: 'M', value: 1.0 },
  { labelZh: '大', labelEn: 'L', value: 1.4 },
  { labelZh: '超大', labelEn: 'XL', value: 1.8 }
] as const

const BASE_W = 108
const BASE_H = 110
const EDGE_MARGIN = 14
const IDLE_SLEEP_MS = 45_000
const AUTO_IDLE_ACTIONS: readonly Exclude<MascotIdleAction, 'none'>[] = ['spin', 'meditate', 'stretch', 'playCube', 'nap']

const EYE_TRACKING_MOODS = new Set<MascotMood>(['idle', 'surprised', 'confused', 'angry', 'sad', 'love'])

const rootRef = ref<HTMLDivElement | null>(null)
const avatarBtnRef = ref<HTMLButtonElement | null>(null)
const posX = ref(0)
const posY = ref(0)
const isDragging = ref(false)
const dragTilt = ref(0)
const isBlinking = ref(false)
const eyeOffsetX = ref(0)
const eyeOffsetY = ref(0)
const pupilScale = ref(1)
const headTiltDeg = ref(0)
const headShiftX = ref(0)
const showScaleBadge = ref(false)

let pointerStartX = 0
let pointerStartY = 0
let dragOriginX = 0
let dragOriginY = 0
let lastMoveX = 0
let liveDragX = 0
let liveDragY = 0
let dragRafId = 0
let dragPointerId = -1
let cancelInertiaSpring: (() => void) | null = null
const dragVelocity = createVelocityTracker(100)
let isPetPinching = false
let petPinchStartDist = 0
let petPinchStartScale = 1
let didMoveSignificantly = false
let dizzyTriggeredThisDrag = false
let blinkIntervalId: ReturnType<typeof setInterval> | null = null
let blinkResetTimer: ReturnType<typeof setTimeout> | null = null
let scaleBadgeTimer: ReturnType<typeof setTimeout> | null = null
let idleSleepTimer: ReturnType<typeof setTimeout> | null = null
let autoIdleTimer: ReturnType<typeof setTimeout> | null = null
let lastAutoIdleIdx = -1

const scaledW = computed(() => Math.round(BASE_W * mascot.scale))
const scaledH = computed(() => Math.round(BASE_H * mascot.scale))
const scalePercent = computed(() => Math.round(mascot.scale * 100))
const currentMoodMeta = computed(() => getMoodMeta(mascot.mood))

function blurAvatar(): void {
  avatarBtnRef.value?.blur()
}

function viewportBounds(w = scaledW.value, h = scaledH.value) {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800
  return {
    minX: EDGE_MARGIN,
    maxX: Math.max(EDGE_MARGIN, vw - w - EDGE_MARGIN),
    minY: EDGE_MARGIN,
    maxY: Math.max(EDGE_MARGIN, vh - h - EDGE_MARGIN),
    vw,
    vh
  }
}

function clampToViewport(x: number, y: number, w = scaledW.value, h = scaledH.value): { x: number; y: number } {
  const b = viewportBounds(w, h)
  return {
    x: Math.max(b.minX, Math.min(b.maxX, Math.round(x))),
    y: Math.max(b.minY, Math.min(b.maxY, Math.round(y)))
  }
}

function initPosition(): void {
  const b = viewportBounds()
  if (mascot.position) {
    const clamped = clampToViewport(mascot.position.x, mascot.position.y)
    posX.value = clamped.x
    posY.value = clamped.y
  } else {
    posX.value = b.maxX
    posY.value = b.maxY
  }
}

function resetSleepTimer(): void {
  if (idleSleepTimer !== null) clearTimeout(idleSleepTimer)
  idleSleepTimer = setTimeout(() => {
    mascot.enterSleepy()
  }, IDLE_SLEEP_MS)
}

function scheduleNextAutoIdle(): void {
  if (autoIdleTimer !== null) clearTimeout(autoIdleTimer)
  const delayMs = 12_000 + Math.floor(Math.random() * 6000)
  autoIdleTimer = setTimeout(() => {
    if (
      mascot.visible &&
      !isDragging.value &&
      !mascot.menuOpen &&
      !mascot.showcaseActive &&
      mascot.mood === 'idle' &&
      mascot.idleAction === 'none'
    ) {
      let nextIdx = Math.floor(Math.random() * AUTO_IDLE_ACTIONS.length)
      if (nextIdx === lastAutoIdleIdx) {
        nextIdx = (nextIdx + 1) % AUTO_IDLE_ACTIONS.length
      }
      lastAutoIdleIdx = nextIdx
      mascot.triggerIdleAction(AUTO_IDLE_ACTIONS[nextIdx], { fromAuto: true })
    }
    scheduleNextAutoIdle()
  }, delayMs)
}

function flashScaleBadge(): void {
  showScaleBadge.value = true
  if (scaleBadgeTimer !== null) clearTimeout(scaleBadgeTimer)
  scaleBadgeTimer = setTimeout(() => {
    showScaleBadge.value = false
  }, 1150)
}

const isOnRightHalf = computed(() => {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
  return posX.value + scaledW.value / 2 >= vw / 2
})

const isNearTop = computed(() => posY.value < 290)

const avatarMotionClass = computed(() => {
  if (isDragging.value) return ''
  if (mascot.idleAction === 'spin') return 'cb-idle-spin'
  if (mascot.idleAction === 'meditate') return 'cb-idle-meditate'
  if (mascot.idleAction === 'stretch') return 'cb-idle-stretch'
  if (mascot.idleAction === 'nap') return 'cb-mascot-sleepy'
  switch (mascot.mood) {
    case 'celebrate':
    case 'excited':
      return 'cb-mascot-bounce'
    case 'angry':
      return 'cb-mascot-angry'
    case 'sleepy':
      return 'cb-mascot-sleepy'
    case 'surprised':
      return 'cb-mascot-pop'
    case 'idle':
      return 'cb-mascot-float'
    default:
      return ''
  }
})

const tailMotionClass = computed(() => {
  if (isDragging.value || mascot.mood === 'dizzy') return 'cb-tail-whip'
  if (mascot.idleAction === 'spin' || mascot.idleAction === 'playCube') return 'cb-tail-wag-fast'
  if (mascot.idleAction === 'meditate' || mascot.idleAction === 'nap') return 'cb-tail-droop'
  if (mascot.idleAction === 'stretch') return 'cb-tail-curious'
  switch (mascot.mood) {
    case 'happy':
    case 'love':
    case 'excited':
    case 'celebrate':
      return 'cb-tail-wag-fast'
    case 'angry':
      return 'cb-tail-puff'
    case 'sad':
    case 'sleepy':
    case 'shy':
      return 'cb-tail-droop'
    case 'thinking':
    case 'confused':
    case 'surprised':
    case 'cool':
      return 'cb-tail-curious'
    default:
      return 'cb-tail-sway'
  }
})

const tailGlowColor = computed(() => {
  switch (mascot.mood) {
    case 'thinking':
      return '#38BDF8'
    case 'celebrate':
    case 'excited':
      return '#FACC15'
    case 'love':
    case 'shy':
      return '#F472B6'
    case 'angry':
      return '#EF4444'
    case 'sad':
      return '#60A5FA'
    case 'dizzy':
    case 'surprised':
      return '#F59E0B'
    case 'cool':
      return '#A855F7'
    case 'sleepy':
      return '#94A3B8'
    default:
      return '#22C55E'
  }
})

const activePose = computed<'play' | 'tada' | 'yay'>(() => {
  if (mascot.idleAction === 'spin') return 'yay'
  if (mascot.idleAction === 'stretch') return 'tada'
  if (mascot.idleAction === 'playCube' || mascot.idleAction === 'meditate' || mascot.idleAction === 'nap') return 'play'
  switch (mascot.mood) {
    case 'celebrate':
    case 'excited':
    case 'love':
    case 'cool':
      return 'yay'
    case 'happy':
    case 'surprised':
    case 'shy':
      return 'tada'
    default:
      return 'play'
  }
})

const activePoseImg = computed(() => {
  if (activePose.value === 'yay') return mascotYayImg
  if (activePose.value === 'tada') return mascotTadaImg
  return mascotPlayImg
})

const portraitFilterStyle = computed(() => {
  if (mascot.idleAction === 'meditate') {
    return 'drop-shadow(0 6px 14px rgba(56, 189, 248, 0.42)) saturate(1.04)'
  }
  if (mascot.idleAction === 'nap' || mascot.mood === 'sleepy') {
    return 'drop-shadow(0 5px 12px rgba(15, 23, 42, 0.26)) brightness(0.93) saturate(0.88)'
  }
  switch (mascot.mood) {
    case 'celebrate':
    case 'excited':
      return 'drop-shadow(0 6px 14px rgba(250, 204, 21, 0.48)) saturate(1.08)'
    case 'love':
    case 'shy':
      return 'drop-shadow(0 6px 14px rgba(244, 114, 182, 0.44)) saturate(1.06)'
    case 'angry':
      return 'drop-shadow(0 6px 14px rgba(239, 68, 68, 0.48)) saturate(1.14) contrast(1.04)'
    case 'sad':
      return 'drop-shadow(0 5px 12px rgba(96, 165, 250, 0.36)) saturate(0.76) brightness(0.94)'
    case 'cool':
      return 'drop-shadow(0 6px 14px rgba(139, 92, 246, 0.48)) contrast(1.04)'
    default:
      return 'drop-shadow(0 6px 14px rgba(15, 23, 42, 0.28))'
  }
})

const portraitTransformStyle = computed(() => {
  const shiftX = Number((headShiftX.value * 0.85).toFixed(2))
  const shiftY = Number((eyeOffsetY.value * 0.35).toFixed(2))
  const scaleY = isBlinking.value ? 0.985 : 1
  if (shiftX === 0 && shiftY === 0 && scaleY === 1) return undefined
  return `translate3d(${shiftX}px, ${shiftY}px, 0) scaleY(${scaleY})`
})

const eyeTrackTransform = computed(() => {
  const gx = Number((eyeOffsetX.value * 0.42).toFixed(2))
  const gy = Number((eyeOffsetY.value * 0.38).toFixed(2))
  return `translate(${gx} ${gy})`
})

const showEyeGlints = computed(
  () =>
    !isBlinking.value &&
    activePose.value !== 'yay' &&
    mascot.mood !== 'cool' &&
    mascot.mood !== 'sleepy' &&
    mascot.idleAction !== 'meditate' &&
    mascot.idleAction !== 'nap'
)

// Sync AI mascot thinking state automatically with streaming AI Solve Coach
watch(
  () => smartStore.aiAnalyzing,
  (active) => {
    mascot.setAiThinking(active)
  }
)

watch(
  () => mascot.position,
  (val) => {
    if (!val && !isDragging.value) {
      const b = viewportBounds()
      posX.value = b.maxX
      posY.value = b.maxY
    }
  }
)

watch(
  () => mascot.scale,
  (newScale, oldScale) => {
    const oldW = Math.round(BASE_W * (oldScale ?? newScale))
    const oldH = Math.round(BASE_H * (oldScale ?? newScale))
    const nextW = Math.round(BASE_W * newScale)
    const nextH = Math.round(BASE_H * newScale)
    // Keep visual center anchored when scaling up/down
    const centeredX = posX.value + (oldW - nextW) / 2
    const centeredY = posY.value + (oldH - nextH) / 2
    const clamped = clampToViewport(centeredX, centeredY, nextW, nextH)
    posX.value = clamped.x
    posY.value = clamped.y
    if (mascot.position) {
      mascot.setPosition(clamped)
    }
  }
)

function flushDragFrame(): void {
  dragRafId = 0
  if (!isDragging.value) return
  if (rootRef.value) {
    const offsetX = liveDragX - dragOriginX
    const offsetY = liveDragY - dragOriginY
    rootRef.value.style.transform = `translate3d(${offsetX}px, ${offsetY}px, 0)`
  }
}

function handleDragTouchMove(e: TouchEvent): void {
  if (!isDragging.value) return
  if (e.cancelable) e.preventDefault()
}

function stopInertiaSpring(): void {
  if (cancelInertiaSpring) {
    cancelInertiaSpring()
    cancelInertiaSpring = null
  }
}

function handleWindowPointerMove(e: PointerEvent): void {
  if (isDragging.value) {
    if (dragPointerId !== -1 && e.pointerId !== dragPointerId) return
    const dx = e.clientX - pointerStartX
    const dy = e.clientY - pointerStartY
    if (!didMoveSignificantly && Math.hypot(dx, dy) > 5) {
      didMoveSignificantly = true
      mascot.stopIdleAction()
      playPetSound('dragStart', mascot.soundEnabled)
    }
    const bounds = viewportBounds()
    const rawX = dragOriginX + dx
    const rawY = dragOriginY + dy
    // Soft rubber-band resistance past viewport edges instead of a hard brick-wall clamp
    const elasticX = rubberBand(rawX, bounds.minX, bounds.maxX, 34)
    const elasticY = rubberBand(rawY, bounds.minY, bounds.maxY, 34)
    const vx = e.clientX - lastMoveX
    lastMoveX = e.clientX
    liveDragX = elasticX
    liveDragY = elasticY
    dragVelocity.push(elasticX, elasticY)

    if (rootRef.value && typeof requestAnimationFrame !== 'undefined') {
      if (!dragRafId) {
        dragRafId = requestAnimationFrame(flushDragFrame)
      }
    } else {
      const clamped = clampToViewport(rawX, rawY)
      posX.value = clamped.x
      posY.value = clamped.y
    }

    const nextTilt = Math.max(-24, Math.min(24, Math.round(vx * 1.25)))
    if (Math.abs(nextTilt - dragTilt.value) >= 2) {
      dragTilt.value = nextTilt
    }

    if (didMoveSignificantly && !dizzyTriggeredThisDrag && (Math.abs(vx) > 9 || Math.hypot(dx, dy) > 36)) {
      dizzyTriggeredThisDrag = true
      mascot.triggerDragDizzy()
    }
    return
  }

  if (!mascot.visible || e.pointerType === 'touch') return

  // Compute vector from head center to cursor for lively eye + head + ear tracking
  const cx = posX.value + scaledW.value * 0.46
  const cy = posY.value + scaledH.value * 0.38
  const rawDx = e.clientX - cx
  const rawDy = e.clientY - cy
  const distPx = Math.hypot(rawDx, rawDy)

  if ((mascot.mood === 'sleepy' || mascot.idleAction === 'nap') && distPx < Math.max(76, scaledW.value * 0.9)) {
    mascot.wakeUpFromSleep()
  }
  resetSleepTimer()

  if (!EYE_TRACKING_MOODS.has(mascot.mood) || mascot.idleAction === 'meditate' || mascot.idleAction === 'nap') {
    eyeOffsetX.value = 0
    eyeOffsetY.value = 0
    pupilScale.value = 1
    headTiltDeg.value = 0
    headShiftX.value = 0
    return
  }

  const angle = Math.atan2(rawDy, rawDx)
  const reach = Math.min(1, Math.pow(Math.min(1, distPx / 180), 0.72))
  eyeOffsetX.value = Number((Math.cos(angle) * 5.0 * reach).toFixed(2))
  eyeOffsetY.value = Number((Math.sin(angle) * 3.4 * reach).toFixed(2))

  // Dilate pupils slightly as cursor gets closer to CubeNeko
  const proximity = Math.max(0, 1 - distPx / 260)
  pupilScale.value = Number((1 + proximity * 0.18).toFixed(2))

  // Subtle head/ear tilt toward cursor
  const normX = Math.max(-1, Math.min(1, rawDx / 260))
  headTiltDeg.value = Number((normX * 6.5).toFixed(2))
  headShiftX.value = Number((normX * 2.2).toFixed(2))
}

function finishDrag(): void {
  if (!isDragging.value) return
  if (dragRafId && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(dragRafId)
    dragRafId = 0
  }
  if (dragPointerId !== -1) {
    try {
      avatarBtnRef.value?.releasePointerCapture?.(dragPointerId)
    } catch {
      // Ignore if pointer capture already released
    }
    dragPointerId = -1
  }
  isDragging.value = false
  dragTilt.value = 0
  if (rootRef.value) {
    rootRef.value.style.transform = ''
  }
  window.removeEventListener('pointerup', finishDrag)
  window.removeEventListener('pointercancel', finishDrag)
  window.removeEventListener('touchmove', handleDragTouchMove)
  blurAvatar()

  if (!didMoveSignificantly) {
    mascot.triggerClickReaction()
    resetSleepTimer()
    return
  }

  // Compute inertial glide target + elastic edge rebound when flicked or pulled past bounds
  const { vx, vy } = dragVelocity.velocity()
  dragVelocity.reset()
  const bounds = viewportBounds()
  const outOfBounds =
    liveDragX < bounds.minX || liveDragX > bounds.maxX || liveDragY < bounds.minY || liveDragY > bounds.maxY
  const speed = Math.hypot(vx, vy)
  const useSpringGlide = Boolean(rootRef.value) && (outOfBounds || speed > 140)
  const targetRawX = useSpringGlide ? liveDragX + vx * 0.14 : liveDragX
  const targetRawY = useSpringGlide ? liveDragY + vy * 0.14 : liveDragY
  const landed = clampToViewport(targetRawX, targetRawY)

  if (useSpringGlide && rootRef.value && Math.hypot(landed.x - liveDragX, landed.y - liveDragY) > 1.5) {
    const startX = liveDragX
    const startY = liveDragY
    const baseLeft = posX.value
    const baseTop = posY.value
    stopInertiaSpring()
    cancelInertiaSpring = runAnalyticalSpring2D({
      fromX: startX,
      fromY: startY,
      toX: landed.x,
      toY: landed.y,
      vx: vx * 0.65,
      vy: vy * 0.65,
      decay: 11,
      freq: 10.5,
      maxDurationSec: 0.54,
      onUpdate: (x, y) => {
        liveDragX = x
        liveDragY = y
        if (rootRef.value) {
          rootRef.value.style.transform = `translate3d(${x - baseLeft}px, ${y - baseTop}px, 0)`
        }
      },
      onComplete: (x, y) => {
        cancelInertiaSpring = null
        if (rootRef.value) {
          rootRef.value.style.transform = ''
        }
        posX.value = Math.round(x)
        posY.value = Math.round(y)
        mascot.setPosition({ x: posX.value, y: posY.value })
      }
    })
    mascot.triggerDragLanded()
    resetSleepTimer()
    return
  }

  posX.value = Math.round(landed.x)
  posY.value = Math.round(landed.y)
  mascot.setPosition({ x: posX.value, y: posY.value })
  mascot.triggerDragLanded()
  resetSleepTimer()
}

function handlePointerDown(e: PointerEvent): void {
  // Prevent mouse clicks (left OR right!) from focusing the avatar button so Space never triggers the pet panel
  e.preventDefault()
  blurAvatar()
  if (e.button !== 0) return
  if (cancelInertiaSpring) {
    stopInertiaSpring()
    if (rootRef.value) rootRef.value.style.transform = ''
    const mid = clampToViewport(liveDragX, liveDragY)
    posX.value = Math.round(mid.x)
    posY.value = Math.round(mid.y)
  }
  resetSleepTimer()
  isDragging.value = true
  didMoveSignificantly = false
  dizzyTriggeredThisDrag = false
  pointerStartX = e.clientX
  pointerStartY = e.clientY
  lastMoveX = e.clientX
  dragOriginX = posX.value
  dragOriginY = posY.value
  liveDragX = posX.value
  liveDragY = posY.value
  dragVelocity.reset()
  dragVelocity.push(posX.value, posY.value)
  dragPointerId = typeof e.pointerId === 'number' ? e.pointerId : -1
  if (dragPointerId !== -1) {
    try {
      ;(e.currentTarget as HTMLElement | null)?.setPointerCapture?.(dragPointerId)
    } catch {
      // Ignore synthetic MouseEvent / unsupported pointer capture
    }
  }
  window.addEventListener('pointerup', finishDrag)
  window.addEventListener('pointercancel', finishDrag)
  if (e.pointerType === 'touch') {
    window.addEventListener('touchmove', handleDragTouchMove, { passive: false })
  }
}

function handleContextMenu(e: MouseEvent): void {
  // Right-click performs a random emotional expression, never hides CubeNeko, and never steals keyboard focus
  e.preventDefault()
  blurAvatar()
  resetSleepTimer()
  mascot.triggerRandomExpression()
}

function handleWheelScale(e: WheelEvent): void {
  resetSleepTimer()
  const dir = e.deltaY < 0 ? 1 : -1
  mascot.adjustScale(dir * MASCOT_SCALE_STEP)
  flashScaleBadge()
}

function handleButtonScale(delta: number): void {
  resetSleepTimer()
  mascot.adjustScale(delta)
  flashScaleBadge()
}

function handleResetScale(): void {
  resetSleepTimer()
  mascot.resetScale()
  void triggerMobileHaptic('light')
  flashScaleBadge()
}

function handlePresetScale(scale: number): void {
  resetSleepTimer()
  mascot.setScale(scale)
  void triggerMobileHaptic('light')
  flashScaleBadge()
}

function handleSliderScale(e: Event): void {
  resetSleepTimer()
  const val = Number((e.target as HTMLInputElement).value)
  if (Number.isFinite(val)) {
    mascot.setScale(val)
    flashScaleBadge()
  }
}

function handleAvatarTouchStart(e: TouchEvent): void {
  if (e.touches.length === 2) {
    if (e.cancelable) e.preventDefault()
    if (isDragging.value) {
      if (dragRafId && typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(dragRafId)
        dragRafId = 0
      }
      isDragging.value = false
      dragTilt.value = 0
      if (rootRef.value) rootRef.value.style.transform = ''
      const landed = clampToViewport(liveDragX, liveDragY)
      posX.value = landed.x
      posY.value = landed.y
      window.removeEventListener('pointerup', finishDrag)
      window.removeEventListener('pointercancel', finishDrag)
      window.removeEventListener('touchmove', handleDragTouchMove)
    }
    isPetPinching = true
    didMoveSignificantly = true
    const t0 = e.touches[0]
    const t1 = e.touches[1]
    petPinchStartDist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY)
    petPinchStartScale = mascot.scale
    flashScaleBadge()
  }
}

function handleAvatarTouchMove(e: TouchEvent): void {
  if (!isPetPinching || e.touches.length < 2 || petPinchStartDist < 8) return
  if (e.cancelable) e.preventDefault()
  const t0 = e.touches[0]
  const t1 = e.touches[1]
  const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY)
  const raw = petPinchStartScale * (dist / petPinchStartDist)
  const stepped = Math.round(raw * 20) / 20
  const clamped = Math.max(MASCOT_MIN_SCALE, Math.min(MASCOT_MAX_SCALE, stepped))
  if (Math.abs(clamped - mascot.scale) >= 0.04) {
    mascot.setScale(clamped)
    flashScaleBadge()
  }
}

function handleAvatarTouchEnd(e: TouchEvent): void {
  if (!isPetPinching) return
  if (e.touches.length < 2) {
    isPetPinching = false
    petPinchStartDist = 0
    void triggerMobileHaptic('light')
  }
}

function handleKeyActivate(): void {
  resetSleepTimer()
  mascot.triggerClickReaction()
}

function handleQuickHide(): void {
  mascot.setVisible(false)
  ui.notify(
    isEn.value
      ? 'SuMo AI pet hidden — re-enable anytime in Settings → Appearance'
      : '已暂时隐藏素魔虎帽萌宠，可随时在「设置 → 语言与外观」重新开启',
    'info',
    3000
  )
}

function navigateQuick(path: string): void {
  mascot.closeMenu()
  void router.push(path)
}

function handleResize(): void {
  const clamped = clampToViewport(posX.value, posY.value)
  posX.value = clamped.x
  posY.value = clamped.y
}

function handleMascotVisibility() {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    stopInertiaSpring()
    isPetPinching = false
    if (isDragging.value) {
      finishDrag()
    }
  }
}

onMounted(() => {
  initPosition()
  resetSleepTimer()
  scheduleNextAutoIdle()
  window.addEventListener('pointermove', handleWindowPointerMove, { passive: true })
  window.addEventListener('resize', handleResize)
  document.addEventListener('visibilitychange', handleMascotVisibility)
  window.addEventListener('blur', handleMascotVisibility)
  blinkIntervalId = setInterval(() => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
    if (mascot.visible && mascot.mood === 'idle' && mascot.idleAction === 'none' && !isDragging.value) {
      isBlinking.value = true
      blinkResetTimer = setTimeout(() => {
        isBlinking.value = false
      }, 140)
    }
  }, 3800)
})

onBeforeUnmount(() => {
  stopInertiaSpring()
  if (dragRafId && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(dragRafId)
    dragRafId = 0
  }
  window.removeEventListener('pointermove', handleWindowPointerMove)
  window.removeEventListener('pointerup', finishDrag)
  window.removeEventListener('pointercancel', finishDrag)
  window.removeEventListener('touchmove', handleDragTouchMove)
  window.removeEventListener('resize', handleResize)
  document.removeEventListener('visibilitychange', handleMascotVisibility)
  window.removeEventListener('blur', handleMascotVisibility)
  if (blinkIntervalId !== null) clearInterval(blinkIntervalId)
  if (blinkResetTimer !== null) clearTimeout(blinkResetTimer)
  if (scaleBadgeTimer !== null) clearTimeout(scaleBadgeTimer)
  if (idleSleepTimer !== null) clearTimeout(idleSleepTimer)
  if (autoIdleTimer !== null) clearTimeout(autoIdleTimer)
  mascot.stopShowcase()
  mascot.stopIdleAction()
})
</script>

<template>
  <div
    v-if="mascot.visible"
    ref="rootRef"
    data-testid="ai-mascot-root"
    class="fixed z-40 touch-none select-none will-change-transform"
    :style="{ left: `${posX}px`, top: `${posY}px`, touchAction: 'none' }"
  >
    <!-- Temporary Scale Percentage Pill during Wheel / Button Zoom -->
    <div
      v-if="showScaleBadge"
      data-testid="mascot-scale-badge"
      class="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold shadow-sm"
      style="background: var(--bg-surface); border-color: var(--border-strong); color: var(--accent)"
    >
      {{ scalePercent }}%
    </div>

    <!-- Speech Bubble, Size Control & 14-Mood Expression Theater Popover -->
    <Transition name="cb-modal">
      <div
        v-if="mascot.bubbleText || mascot.menuOpen"
        data-testid="mascot-popover"
        class="cb-glass-modal absolute w-[296px] rounded-2xl p-3 text-xs"
        :class="isOnRightHalf ? 'right-0' : 'left-0'"
        :style="isNearTop ? { top: `${scaledH + 8}px` } : { bottom: `${scaledH + 8}px` }"
      >
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 font-semibold" style="color: var(--accent)">
            <Sparkles class="h-3.5 w-3.5 shrink-0" />
            <span>{{ isEn ? 'SuMo Pet AI' : '素魔萌宠 AI' }}</span>
            <span
              class="rounded-full px-1.5 py-0.5 text-[10px] font-medium"
              style="background: var(--bg-surface-muted); color: var(--text-secondary)"
            >
              {{ currentMoodMeta.emoji }} {{ isEn ? currentMoodMeta.labelEn : currentMoodMeta.labelZh }}
            </span>
          </div>
          <div class="flex items-center gap-1">
            <button
              type="button"
              data-testid="mascot-sound-toggle"
              :aria-label="mascot.soundEnabled ? (isEn ? 'Mute pet sounds' : '关闭宠物音效') : (isEn ? 'Enable pet sounds' : '开启宠物音效')"
              :title="mascot.soundEnabled ? (isEn ? 'Sound ON (Click to mute)' : '宠物音效已开（点击静音）') : (isEn ? 'Sound Muted (Click to enable)' : '宠物音效已静音（点击开启）')"
              class="flex h-6 w-6 items-center justify-center rounded-md hover:bg-[var(--bg-hover)]"
              :style="{ color: mascot.soundEnabled ? 'var(--accent)' : 'var(--text-muted)' }"
              @click="mascot.toggleSound()"
            >
              <Volume2 v-if="mascot.soundEnabled" class="h-3.5 w-3.5" />
              <VolumeX v-else class="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              :aria-label="isEn ? 'Close assistant bubble' : '关闭提示气泡'"
              class="flex h-6 w-6 items-center justify-center rounded-md hover:bg-[var(--bg-hover)]"
              style="color: var(--text-muted)"
              @click="mascot.closeMenu()"
            >
              <X class="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <p
          v-if="mascot.bubbleText"
          data-testid="mascot-bubble-text"
          class="mt-1.5 leading-relaxed"
          style="color: var(--text-primary)"
        >
          {{ mascot.bubbleText }}
        </p>

        <!-- Self-Controlled Pet Size Controls + Expression Theater -->
        <template v-if="mascot.menuOpen">
          <!-- Size / Scale Row (Touch Slider + Quick Presets + +/-) -->
          <div
            class="mt-2.5 space-y-2 rounded-xl border px-2.5 py-2"
            style="background: var(--bg-surface-muted); border-color: var(--border-subtle)"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="text-[11px] font-medium" style="color: var(--text-secondary)">
                {{
                  isAndroidTouchMode
                    ? isEn
                      ? 'Pet Size (Pinch / Slide)'
                      : '宠物大小（支持双指缩放）'
                    : isEn
                      ? 'Pet Size (Wheel)'
                      : '宠物大小（支持滚轮）'
                }}
              </span>
              <div class="flex items-center gap-1">
                <button
                  type="button"
                  data-testid="mascot-scale-down"
                  :disabled="mascot.scale <= MASCOT_MIN_SCALE"
                  :aria-label="isEn ? 'Shrink CubeNeko' : '缩小宠物'"
                  class="cb-btn-ghost flex items-center justify-center rounded-md disabled:opacity-40"
                  :class="isAndroidTouchMode ? 'h-8 w-8' : 'h-6 w-6'"
                  @click="handleButtonScale(-MASCOT_SCALE_STEP)"
                >
                  <Minus class="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  data-testid="mascot-scale-reset"
                  :title="isEn ? 'Click to reset to 100%' : '点击恢复 100% 默认大小'"
                  class="min-w-[46px] rounded-md px-1.5 py-0.5 text-center font-mono text-[11px] font-semibold hover:bg-[var(--bg-hover)]"
                  style="color: var(--accent)"
                  @click="handleResetScale"
                >
                  {{ scalePercent }}%
                </button>
                <button
                  type="button"
                  data-testid="mascot-scale-up"
                  :disabled="mascot.scale >= MASCOT_MAX_SCALE"
                  :aria-label="isEn ? 'Enlarge CubeNeko' : '放大宠物'"
                  class="cb-btn-ghost flex items-center justify-center rounded-md disabled:opacity-40"
                  :class="isAndroidTouchMode ? 'h-8 w-8' : 'h-6 w-6'"
                  @click="handleButtonScale(MASCOT_SCALE_STEP)"
                >
                  <Plus class="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <input
              type="range"
              data-testid="mascot-scale-slider"
              :min="MASCOT_MIN_SCALE"
              :max="MASCOT_MAX_SCALE"
              step="0.05"
              :value="mascot.scale"
              class="h-2 w-full cursor-pointer accent-current"
              style="color: var(--accent)"
              @input="handleSliderScale"
            />

            <div class="grid grid-cols-4 gap-1">
              <button
                v-for="preset in PET_SCALE_PRESETS"
                :key="preset.value"
                type="button"
                class="rounded-lg border py-1 text-[10.5px] font-medium transition-colors"
                :style="
                  Math.abs(mascot.scale - preset.value) < 0.06
                    ? { background: 'var(--accent-soft)', color: 'var(--accent)', borderColor: 'var(--accent)' }
                    : { background: 'var(--bg-surface)', color: 'var(--text-secondary)', borderColor: 'var(--border-subtle)' }
                "
                @click="handlePresetScale(preset.value)"
              >
                {{ isEn ? preset.labelEn : preset.labelZh }}
              </button>
            </div>
          </div>

          <!-- 14-Mood Expression Theater -->
          <div class="mt-2.5 border-t pt-2.5" style="border-color: var(--border-subtle)">
            <div class="mb-1.5 flex items-center justify-between gap-1.5">
              <span class="text-[11px] font-semibold" style="color: var(--text-secondary)">
                {{ isEn ? `Expression Theater (${MASCOT_MOOD_CATALOG.length})` : `情绪表情剧场（${MASCOT_MOOD_CATALOG.length} 种）` }}
              </span>
              <div class="flex items-center gap-1">
                <button
                  type="button"
                  data-testid="mascot-random-mood-btn"
                  class="cb-btn-ghost inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[10px] font-medium"
                  :title="isEn ? 'Random Expression (or Right-click pet)' : '随机表演（右键宠物也可触发）'"
                  @click="mascot.triggerRandomExpression()"
                >
                  <Shuffle class="h-2.5 w-2.5" />
                  <span>{{ isEn ? 'Random' : '随机' }}</span>
                </button>
                <button
                  type="button"
                  data-testid="mascot-showcase-btn"
                  class="inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[10px] font-semibold transition-colors"
                  :style="
                    mascot.showcaseActive
                      ? { background: 'var(--accent)', color: 'var(--accent-fg, #fff)', borderColor: 'var(--accent)' }
                      : { background: 'var(--bg-surface-muted)', color: 'var(--text-primary)', borderColor: 'var(--border-subtle)' }
                  "
                  @click="mascot.toggleShowcase()"
                >
                  <Square v-if="mascot.showcaseActive" class="h-2.5 w-2.5" />
                  <Play v-else class="h-2.5 w-2.5" />
                  <span>{{ mascot.showcaseActive ? (isEn ? 'Stop' : '停止') : (isEn ? 'Auto Demo' : '轮播演示') }}</span>
                </button>
              </div>
            </div>

            <div data-testid="mascot-mood-grid" class="grid grid-cols-4 gap-1">
              <button
                v-for="item in MASCOT_MOOD_CATALOG"
                :key="item.id"
                type="button"
                :data-testid="`mascot-mood-${item.id}`"
                class="flex flex-col items-center justify-center rounded-lg border px-1 py-1 text-[10px] font-medium transition-colors"
                :style="
                  mascot.mood === item.id && mascot.idleAction === 'none'
                    ? { background: 'var(--accent-soft)', color: 'var(--accent)', borderColor: 'var(--accent)' }
                    : { background: 'var(--bg-surface-muted)', color: 'var(--text-secondary)', borderColor: 'transparent' }
                "
                @click="mascot.triggerExpression(item.id, { keepMenu: true })"
              >
                <span class="text-sm leading-none">{{ item.emoji }}</span>
                <span class="mt-0.5 max-w-full truncate">{{ isEn ? item.labelEn : item.labelZh }}</span>
              </button>
            </div>
          </div>

          <!-- 5 Autonomous Idle Actions Theater -->
          <div class="mt-2.5 border-t pt-2.5" style="border-color: var(--border-subtle)">
            <div class="mb-1.5 flex items-center justify-between">
              <span class="text-[11px] font-semibold" style="color: var(--text-secondary)">
                {{ isEn ? 'Idle Actions (Auto & Play)' : '待机彩蛋动作（自动 / 点播）' }}
              </span>
            </div>
            <div data-testid="mascot-idle-actions" class="grid grid-cols-5 gap-1">
              <button
                v-for="act in MASCOT_IDLE_ACTION_CATALOG"
                :key="act.id"
                type="button"
                :data-testid="`mascot-idle-${act.id}`"
                class="flex flex-col items-center justify-center rounded-lg border px-1 py-1 text-[10px] font-medium transition-colors"
                :style="
                  mascot.idleAction === act.id
                    ? { background: 'var(--accent-soft)', color: 'var(--accent)', borderColor: 'var(--accent)' }
                    : { background: 'var(--bg-surface-muted)', color: 'var(--text-secondary)', borderColor: 'transparent' }
                "
                @click="mascot.triggerIdleAction(act.id, { keepMenu: true })"
              >
                <span class="text-sm leading-none">{{ act.emoji }}</span>
                <span class="mt-0.5 max-w-full truncate">{{ isEn ? act.labelEn : act.labelZh }}</span>
              </button>
            </div>
          </div>

          <!-- Quick Navigation & Hide Actions -->
          <div class="mt-2.5 flex flex-wrap gap-1.5 border-t pt-2.5" style="border-color: var(--border-subtle)">
            <button
              type="button"
              class="cb-btn-ghost inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-medium"
              @click="navigateQuick('/smart-cube')"
            >
              <Sparkles class="h-3 w-3" style="color: var(--accent)" />
              <span>{{ isEn ? 'AI Coach' : 'AI 复盘' }}</span>
            </button>
            <button
              type="button"
              class="cb-btn-ghost inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-medium"
              @click="navigateQuick('/timer')"
            >
              <Timer class="h-3 w-3" />
              <span>{{ isEn ? 'Timer' : '计时器' }}</span>
            </button>
            <button
              type="button"
              class="cb-btn-ghost inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-medium"
              @click="navigateQuick('/')"
            >
              <BookOpen class="h-3 w-3" />
              <span>{{ isEn ? 'Library' : '公式库' }}</span>
            </button>
            <button
              type="button"
              data-testid="mascot-hide-btn"
              class="ml-auto inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-medium hover:bg-[var(--bg-hover)]"
              style="color: var(--text-muted)"
              @click="handleQuickHide"
            >
              <EyeOff class="h-3 w-3" />
              <span>{{ isEn ? 'Hide' : '隐藏' }}</span>
            </button>
          </div>
        </template>
      </div>
    </Transition>

    <!-- Draggable, Resizable Chibi Tiger-Hat Rubik's Cube Girl Mascot -->
    <button
      ref="avatarBtnRef"
      type="button"
      data-testid="ai-mascot-avatar"
      :data-mood="mascot.mood"
      :data-pose="activePose"
      :data-idle-action="mascot.idleAction"
      :data-scale="mascot.scale.toFixed(1)"
      :aria-label="
        isEn
          ? 'SuMo AI Pet (Click for tips & expressions, drag freely, scroll wheel to resize, right-click for random expression)'
          : '素魔 AI 虎帽萌宠（左键互动与表情剧场、自由拖拽停驻、滚轮放大缩小、右键随机表情）'
      "
      :title="
        isEn
          ? 'Click: Panel & 14 Expressions · Drag: Move freely · Wheel: Resize · Right-click: Random mood'
          : '左键打开表情剧场与大小调节 · 拖拽停驻原地 · 滚轮放大缩小 · 右键随机表演表情'
      "
      class="cb-mascot-btn group relative flex touch-none items-center justify-center rounded-2xl outline-none"
      :class="[isDragging ? 'cursor-grabbing' : 'cursor-grab hover:brightness-105', avatarMotionClass]"
      :style="{
        width: `${scaledW}px`,
        height: `${scaledH}px`,
        touchAction: 'none',
        transform: isDragging
          ? `rotate(${dragTilt}deg) scale(1.06)`
          : headTiltDeg !== 0
            ? `rotate(${Number((headTiltDeg * 0.45).toFixed(2))}deg)`
            : undefined
      }"
      @pointerdown="handlePointerDown"
      @touchstart="handleAvatarTouchStart"
      @touchmove="handleAvatarTouchMove"
      @touchend="handleAvatarTouchEnd"
      @touchcancel="handleAvatarTouchEnd"
      @mousedown.prevent
      @wheel.prevent="handleWheelScale"
      @keydown.enter.prevent="handleKeyActivate"
      @keydown.space.prevent
      @keyup.space.prevent
      @contextmenu.prevent="handleContextMenu"
    >
      <!-- Back Interactive SVG Layer: Ground Shadow, Zen Aura & Cute Animated Tiger Tail + Mini WCA Charm -->
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 112 114"
        :width="scaledW"
        :height="scaledH"
        class="pointer-events-none absolute inset-0 overflow-visible"
      >
        <!-- Soft Ground Shadow -->
        <ellipse
          cx="60"
          cy="110"
          :rx="mascot.idleAction === 'meditate' ? 20 : 28"
          :ry="mascot.idleAction === 'meditate' ? 3 : 4.4"
          fill="rgba(0,0,0,0.22)"
        />

        <!-- Zen Meditation Levitating Aura Rings -->
        <g v-if="mascot.idleAction === 'meditate'" data-testid="mascot-zen-aura">
          <ellipse cx="60" cy="105" rx="34" ry="6.2" fill="none" stroke="#FACC15" stroke-width="1.9" class="cb-zen-ring" />
          <ellipse cx="60" cy="105" rx="23" ry="4" fill="none" stroke="#38BDF8" stroke-width="1.5" opacity="0.85" />
          <circle cx="60" cy="54" r="46" fill="none" stroke="#FACC15" stroke-width="1.4" stroke-dasharray="6 6" class="cb-zen-ring" />
          <circle cx="13" cy="54" r="2.5" fill="#38BDF8" class="cb-zen-ring" />
          <circle cx="107" cy="54" r="2.5" fill="#FACC15" class="cb-zen-ring" />
        </g>

        <!-- Spin Twirl Sparkles -->
        <g v-else-if="mascot.idleAction === 'spin'" stroke="#38BDF8" stroke-width="1.9" fill="none" stroke-linecap="round">
          <path d="M12 88 Q60 100 106 84" stroke-dasharray="5 5" />
          <circle cx="14" cy="28" r="2.6" fill="#FACC15" stroke="none" />
          <circle cx="102" cy="30" r="2.6" fill="#22C55E" stroke="none" />
        </g>

        <!-- Cute Matching Plush Tiger Tail + Mini WCA Cube Charm peeking behind right cardigan hip -->
        <g data-testid="mascot-tail" class="cb-tail-root" :class="tailMotionClass">
          <!-- Angry Puffed Glow -->
          <path
            v-if="mascot.mood === 'angry'"
            d="M70 95 C88 94, 105 84, 106 68 C106 60, 100 57, 97 62"
            fill="none"
            stroke="#FCA5A5"
            stroke-width="11"
            stroke-linecap="round"
            opacity="0.45"
          />
          <!-- Warm Brown Anime Lineart Tail Outline -->
          <path
            d="M70 95 C88 95, 105 84, 106 69 C106 61, 101 58, 98 63"
            fill="none"
            stroke="#6B4423"
            stroke-width="9.6"
            stroke-linecap="round"
          />
          <!-- Tiger-Hat Warm Golden-Amber Plush Tail Fill -->
          <path
            d="M70 95 C88 95, 105 84, 106 69 C106 61, 101 58, 98 63"
            fill="none"
            stroke="#F6A942"
            stroke-width="6.4"
            stroke-linecap="round"
          />
          <!-- Cute Tiger Stripes -->
          <path d="M94 87 L100 89.5" stroke="#5A371E" stroke-width="2.4" stroke-linecap="round" />
          <path d="M101 78 L107.5 79.2" stroke="#5A371E" stroke-width="2.4" stroke-linecap="round" />
          <!-- Fluffy Cream Tip -->
          <circle cx="98.5" cy="63" r="3.2" fill="#FFF7EB" stroke="#6B4423" stroke-width="1.3" />
          <!-- Glowing Mini WCA Cube Charm -->
          <circle cx="108.5" cy="65" r="6" :fill="tailGlowColor" opacity="0.24" />
          <line x1="101.5" y1="63.5" x2="105.5" y2="64.8" stroke="#6B4423" stroke-width="1.2" stroke-linecap="round" />
          <g transform="translate(104 60.5) rotate(12 4.2 4.2)">
            <rect x="0" y="0" width="8.5" height="8.5" rx="2" fill="#1E293B" stroke="#0F172A" stroke-width="0.9" />
            <rect x="1.0" y="1.0" width="2.9" height="2.9" rx="0.6" fill="#FACC15" />
            <rect x="4.5" y="1.0" width="2.9" height="2.9" rx="0.6" fill="#22C55E" />
            <rect x="1.0" y="4.5" width="2.9" height="2.9" rx="0.6" fill="#F97316" />
            <rect x="4.5" y="4.5" width="2.9" height="2.9" rx="0.6" fill="#3B82F6" />
          </g>
        </g>
      </svg>

      <!-- Middle Layer: High-Resolution Transparent Tiger-Hat Rubik's Cube Girl Illustration -->
      <div
        data-testid="mascot-body"
        class="cb-mascot-portrait pointer-events-none relative h-full w-full"
        :style="{ transform: portraitTransformStyle }"
      >
        <img
          :src="activePoseImg"
          alt="SuMo AI Pet"
          draggable="false"
          decoding="async"
          class="h-full w-full object-contain select-none"
          :style="{ filter: portraitFilterStyle }"
        />
      </div>

      <!-- Front Interactive SVG Overlay: Cursor-Tracking Eye Glints & 14-Mood Expressive Anime Props -->
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 112 114"
        :width="scaledW"
        :height="scaledH"
        class="pointer-events-none absolute inset-0 overflow-visible"
      >
        <!-- Cursor-Tracking Specular Anime Eye Catchlights (stays cleanly aligned over girl's eyes) -->
        <g
          class="cb-mascot-eye-track"
          :transform="eyeTrackTransform"
          :opacity="showEyeGlints ? 0.85 : 0"
        >
          <circle cx="49.8" cy="46.8" :r="1.45 * pupilScale" fill="#FFFFFF" />
          <circle cx="71.2" cy="44.8" :r="1.45 * pupilScale" fill="#FFFFFF" />
          <circle cx="51.6" cy="49.4" r="0.7" fill="#FEF08A" />
          <circle cx="73.0" cy="47.4" r="0.7" fill="#FEF08A" />
        </g>

        <!-- Play Mini-Cube Autonomous Action Trail -->
        <g v-if="mascot.idleAction === 'playCube'" data-testid="mascot-play-cube">
          <g class="cb-idle-cube-toss" transform="translate(10 56)">
            <rect x="0" y="0" width="13" height="13" rx="2.6" fill="#1E293B" stroke="#0F172A" stroke-width="1" />
            <rect x="1.5" y="1.5" width="4.5" height="4.5" rx="0.8" fill="#FACC15" />
            <rect x="7.0" y="1.5" width="4.5" height="4.5" rx="0.8" fill="#22C55E" />
            <rect x="1.5" y="7.0" width="4.5" height="4.5" rx="0.8" fill="#EF4444" />
            <rect x="7.0" y="7.0" width="4.5" height="4.5" rx="0.8" fill="#F97316" />
          </g>
          <path d="M26 54 L31 49 M28 60 L33 58" stroke="#FACC15" stroke-width="2" stroke-linecap="round" />
        </g>

        <!-- 1. CELEBRATE: Vibrant WCA Confetti & Golden Sparkles -->
        <g v-if="mascot.mood === 'celebrate'">
          <circle cx="14" cy="14" r="3.2" fill="#FACC15" />
          <circle cx="98" cy="12" r="3" fill="#22C55E" />
          <rect x="94" y="30" width="5" height="5" rx="1.2" fill="#F97316" transform="rotate(24 96 32)" />
          <rect x="10" y="32" width="4.8" height="4.8" rx="1.2" fill="#3B82F6" transform="rotate(-18 12 34)" />
          <path d="M26 5 L27.6 9 L31.6 10.6 L27.6 12.2 L26 16.2 L24.4 12.2 L20.4 10.6 L24.4 9 Z" fill="#FACC15" />
          <path d="M88 3 L89.4 6.5 L92.9 7.9 L89.4 9.3 L88 12.8 L86.6 9.3 L83.1 7.9 L86.6 6.5 Z" fill="#F472B6" />
        </g>

        <!-- 2. EXCITED: Golden Anime Energy Sparks -->
        <g v-else-if="mascot.mood === 'excited'">
          <g stroke="#FACC15" stroke-width="2.4" stroke-linecap="round">
            <line x1="8" y1="22" x2="16" y2="26" />
            <line x1="9" y1="33" x2="17" y2="33" />
            <line x1="104" y1="22" x2="96" y2="26" />
            <line x1="103" y1="33" x2="95" y2="33" />
          </g>
          <path d="M96 9 L97.8 13.5 L102.3 15.3 L97.8 17.1 L96 21.6 L94.2 17.1 L89.7 15.3 L94.2 13.5 Z" fill="#FACC15" />
        </g>

        <!-- 3. LOVE: Pulsing Pink Hearts + Extra Rosy Cheek Glow -->
        <g v-else-if="mascot.mood === 'love'">
          <ellipse cx="44" cy="54" rx="5.5" ry="2.8" fill="#FB7185" opacity="0.45" />
          <ellipse cx="77" cy="52" rx="5.5" ry="2.8" fill="#FB7185" opacity="0.45" />
          <g class="cb-mascot-heartbeat">
            <path
              d="M99 17 C99 13.8 94.8 13.2 93.5 15.8 C92.2 13.2 88 13.8 88 17 C88 20.6 93.5 24.4 93.5 24.4 C93.5 24.4 99 20.6 99 17 Z"
              fill="#F43F5E"
            />
            <path
              d="M23 22 C23 19.8 20.2 19.4 19.3 21.2 C18.4 19.4 15.6 19.8 15.6 22 C15.6 24.4 19.3 27 19.3 27 C19.3 27 23 24.4 23 22 Z"
              fill="#FB7185"
            />
          </g>
        </g>

        <!-- 4. HAPPY: Cheerful Floating Note & Sparkle -->
        <g v-else-if="mascot.mood === 'happy'">
          <path d="M92 22 L92 12 L100 10 L100 19" fill="none" stroke="#F472B6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
          <circle cx="90" cy="22.5" r="2.4" fill="#F472B6" />
          <circle cx="98" cy="19.5" r="2.4" fill="#F472B6" />
          <path d="M19 16 L20.4 19.5 L23.9 20.9 L20.4 22.3 L19 25.8 L17.6 22.3 L14.1 20.9 L17.6 19.5 Z" fill="#FACC15" />
        </g>

        <!-- 5. SURPRISED: Crisp Exclamation Pop -->
        <g v-else-if="mascot.mood === 'surprised'">
          <rect x="92" y="8" width="4.4" height="12.5" rx="2.2" fill="#FACC15" stroke="#5A371E" stroke-width="0.9" />
          <circle cx="94.2" cy="24.8" r="2.4" fill="#FACC15" stroke="#5A371E" stroke-width="0.9" />
        </g>

        <!-- 6. CONFUSED: Tilted Sky-Blue Question Mark -->
        <g v-else-if="mascot.mood === 'confused'">
          <text x="89" y="25" fill="#38BDF8" stroke="#0F172A" stroke-width="0.7" font-size="20" font-weight="900" font-family="sans-serif">?</text>
        </g>

        <!-- 7. THINKING: Floating Thought Bubble Dots -->
        <g v-else-if="mascot.mood === 'thinking'">
          <circle cx="88" cy="26" r="2.1" fill="#38BDF8" opacity="0.75" />
          <circle cx="94" cy="19" r="3" fill="#38BDF8" opacity="0.88" />
          <rect x="92" y="4" width="19" height="12" rx="6" fill="#0F172A" stroke="#38BDF8" stroke-width="1.4" />
          <circle cx="97.5" cy="10" r="1.4" fill="#38BDF8" />
          <circle cx="101.5" cy="10" r="1.4" fill="#FACC15" />
          <circle cx="105.5" cy="10" r="1.4" fill="#22C55E" />
        </g>

        <!-- 8. SLEEPY / NAP: Floating Animated Zzz Bubbles -->
        <g v-else-if="mascot.mood === 'sleepy' || mascot.idleAction === 'nap'" class="cb-mascot-zzz">
          <text x="85" y="24" fill="#94A3B8" font-size="13" font-weight="900" font-family="sans-serif">Z</text>
          <text x="95" y="15" fill="#CBD5E1" font-size="9.5" font-weight="800" font-family="sans-serif">z</text>
        </g>

        <!-- 9. ANGRY: Classic Red Anime Anger Mark + Steam -->
        <g v-else-if="mascot.mood === 'angry'">
          <g stroke="#EF4444" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round">
            <path d="M87 12 L91.5 16.5 L87 21" />
            <path d="M98 12 L93.5 16.5 L98 21" />
          </g>
          <circle cx="18" cy="24" r="3.4" fill="#FCA5A5" opacity="0.72" />
          <circle cx="13" cy="18" r="2.2" fill="#FECACA" opacity="0.78" />
        </g>

        <!-- 10. SAD: Shimmering Animated Teardrop beneath Eye -->
        <g v-else-if="mascot.mood === 'sad'">
          <path d="M47 52 Q44.8 56.5 47 58.6 Q49.2 56.5 47 52 Z" fill="#38BDF8" class="cb-mascot-tear" />
          <path d="M93 13 Q90.6 17.6 93 19.8 Q95.4 17.6 93 13 Z" fill="#60A5FA" opacity="0.85" />
        </g>

        <!-- 11. COOL: Sleek Dark-Violet Sunglasses centered cleanly over her eyes -->
        <g v-else-if="mascot.mood === 'cool'" transform="rotate(1 59 44)">
          <rect x="42.4" y="40.0" width="14.6" height="8.8" rx="2.8" fill="#0F172A" stroke="#8B5CF6" stroke-width="1.5" />
          <rect x="61.2" y="40.0" width="14.6" height="8.8" rx="2.8" fill="#0F172A" stroke="#8B5CF6" stroke-width="1.5" />
          <line x1="57.0" y1="43.8" x2="61.2" y2="43.8" stroke="#8B5CF6" stroke-width="1.9" />
          <line x1="45.2" y1="47.0" x2="50.8" y2="41.8" stroke="#38BDF8" stroke-width="1.7" opacity="0.92" stroke-linecap="round" />
          <line x1="64.0" y1="47.0" x2="69.6" y2="41.8" stroke="#38BDF8" stroke-width="1.7" opacity="0.92" stroke-linecap="round" />
        </g>

        <!-- 12. DIZZY: Orbiting Golden Stars & Halo above Tiger Hat -->
        <g v-else-if="mascot.mood === 'dizzy'">
          <ellipse cx="61" cy="7" rx="28" ry="5.5" fill="none" stroke="#F59E0B" stroke-width="1.6" stroke-dasharray="4 4" />
          <g class="cb-mascot-spin">
            <path d="M35 3 L36.4 6.2 L39.6 7.6 L36.4 9 L35 12.2 L33.6 9 L30.4 7.6 L33.6 6.2 Z" fill="#FACC15" />
          </g>
          <g class="cb-mascot-spin">
            <path d="M88 3 L89.4 6.2 L92.6 7.6 L89.4 9 L88 12.2 L86.6 9 L83.4 7.6 L86.6 6.2 Z" fill="#F59E0B" />
          </g>
        </g>

        <!-- 13. SHY: Extra Rosy Blush Stripes + Cute Sweat Drop -->
        <g v-else-if="mascot.mood === 'shy'">
          <ellipse cx="44" cy="54" rx="6" ry="3" fill="#FB7185" opacity="0.52" />
          <ellipse cx="77" cy="52" rx="6" ry="3" fill="#FB7185" opacity="0.52" />
          <g stroke="#F43F5E" stroke-width="1.2" stroke-linecap="round" opacity="0.72">
            <line x1="41" y1="55.5" x2="43" y2="52.5" />
            <line x1="44.5" y1="55.5" x2="46.5" y2="52.5" />
            <line x1="74" y1="53.5" x2="76" y2="50.5" />
            <line x1="77.5" y1="53.5" x2="79.5" y2="50.5" />
          </g>
          <path d="M89 27 Q87 30.8 89 32.8 Q91 30.8 89 27 Z" fill="#38BDF8" opacity="0.85" />
        </g>
      </svg>
    </button>
  </div>
</template>
