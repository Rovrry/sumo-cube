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
import { triggerClickSpark, triggerFairyDust } from '@/utils/microFx'
import { createVelocityTracker, rubberBand, runAnalyticalSpring2D } from '@/utils/touchPhysics'
import mascotIdleImg from '@/assets/mascot/idle.webp'
import mascotHappyImg from '@/assets/mascot/happy.webp'
import mascotSmugImg from '@/assets/mascot/smug.webp'
import mascotAngryImg from '@/assets/mascot/angry.webp'
import mascotSadImg from '@/assets/mascot/sad.webp'
import mascotThinkingImg from '@/assets/mascot/thinking.webp'
import mascotConfusedImg from '@/assets/mascot/confused.webp'
import mascotSurprisedImg from '@/assets/mascot/surprised.webp'
import mascotNapDeskImg from '@/assets/mascot/nap-desk.webp'
import mascotDrawCirclesImg from '@/assets/mascot/draw-circles.webp'

const router = useRouter()
const { isEn } = useI18n()
const mascot = useAiMascotStore()
const smartStore = useSmartCubeStore()
const ui = useUiStore()
const { isAndroidTouchMode, isNarrowPhone } = useViewportLayout()

const PET_SCALE_PRESETS = [
  { labelZh: '小', labelEn: 'S', value: 0.7 },
  { labelZh: '标准', labelEn: 'M', value: 1.0 },
  { labelZh: '大', labelEn: 'L', value: 1.4 },
  { labelZh: '超大', labelEn: 'XL', value: 1.8 }
] as const

const BASE_W = 108
const EDGE_MARGIN = 14
const IDLE_SLEEP_MS = 45_000
const AUTO_IDLE_ACTIONS: readonly Exclude<MascotIdleAction, 'none'>[] = ['nap', 'drawCircles']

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
const jellyBounce = ref(false)
let jellyTimer: ReturnType<typeof setTimeout> | null = null
let lastDustTs = 0

function petCenterCoords(): { x: number; y: number } {
  const rect = avatarBtnRef.value?.getBoundingClientRect()
  if (rect && rect.width > 0 && rect.height > 0) {
    return { x: rect.left + rect.width * 0.5, y: rect.top + rect.height * 0.48 }
  }
  return { x: posX.value + scaledW.value * 0.5, y: posY.value + scaledH.value * 0.48 }
}

function triggerJellyBounce(): void {
  jellyBounce.value = false
  if (jellyTimer) clearTimeout(jellyTimer)
  requestAnimationFrame(() => {
    jellyBounce.value = true
    jellyTimer = setTimeout(() => {
      jellyBounce.value = false
      jellyTimer = null
    }, 500)
  })
}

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

const isWideScene = computed(
  () =>
    mascot.idleAction === 'nap' ||
    mascot.idleAction === 'drawCircles' ||
    mascot.mood === 'sleepy' ||
    mascot.mood === 'shy'
)

const effectiveBaseSize = computed(() => (isNarrowPhone.value ? 84 : BASE_W))
const scaledW = computed(() => Math.round(effectiveBaseSize.value * mascot.scale * (isWideScene.value ? 1.2 : 1)))
const scaledH = computed(() => Math.round(effectiveBaseSize.value * mascot.scale))
const scalePercent = computed(() => Math.round(mascot.scale * 100))
const currentMoodMeta = computed(() => getMoodMeta(mascot.mood))

function blurAvatar(): void {
  avatarBtnRef.value?.blur()
}

function viewportBounds(w = scaledW.value, h = scaledH.value) {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800
  const safeTopPx =
    typeof document !== 'undefined'
      ? parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--cb-safe-top')) || 0
      : 0
  const topMargin = EDGE_MARGIN + (isAndroidTouchMode.value ? safeTopPx : 0)
  const bottomMargin = isAndroidTouchMode.value ? 94 : EDGE_MARGIN
  return {
    minX: EDGE_MARGIN,
    maxX: Math.max(EDGE_MARGIN, vw - w - EDGE_MARGIN),
    minY: topMargin,
    maxY: Math.max(topMargin, vh - h - bottomMargin),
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

const popoverPositionStyle = computed(() => {
  const vertical = isNearTop.value ? { top: `${scaledH.value + 8}px` } : { bottom: `${scaledH.value + 8}px` }
  if (!isNarrowPhone.value || typeof window === 'undefined') {
    return vertical
  }
  const vw = window.innerWidth
  const margin = 12
  const popW = Math.min(296, vw - margin * 2)
  const desiredLeft = isOnRightHalf.value ? posX.value + scaledW.value - popW : posX.value
  const clampedViewportLeft = Math.max(margin, Math.min(vw - margin - popW, desiredLeft))
  return {
    ...vertical,
    left: `${Math.round(clampedViewportLeft - posX.value)}px`,
    right: 'auto',
    width: `${popW}px`
  }
})

const avatarMotionClass = computed(() => {
  if (isDragging.value) return ''
  if (mascot.idleAction === 'nap') return 'cb-mascot-sleepy'
  if (mascot.idleAction === 'drawCircles') return 'cb-mascot-float'
  switch (mascot.mood) {
    case 'celebrate':
    case 'excited':
    case 'happy':
    case 'love':
      return 'cb-mascot-bounce'
    case 'angry':
      return 'cb-mascot-angry'
    case 'sleepy':
      return 'cb-mascot-sleepy'
    case 'surprised':
    case 'dizzy':
      return 'cb-mascot-pop'
    case 'idle':
      return 'cb-mascot-float'
    default:
      return ''
  }
})

const activeSpriteKey = computed(() => {
  if (mascot.idleAction === 'nap') return 'nap-desk'
  if (mascot.idleAction === 'drawCircles') return 'draw-circles'
  switch (mascot.mood) {
    case 'happy':
    case 'celebrate':
    case 'excited':
    case 'love':
      return 'happy'
    case 'cool':
      return 'smug'
    case 'angry':
      return 'angry'
    case 'sad':
      return 'sad'
    case 'thinking':
      return 'thinking'
    case 'confused':
      return 'confused'
    case 'surprised':
    case 'dizzy':
      return 'surprised'
    case 'sleepy':
      return 'nap-desk'
    case 'shy':
      return 'draw-circles'
    default:
      return 'idle'
  }
})

const activeSpriteImg = computed(() => {
  switch (activeSpriteKey.value) {
    case 'happy':
      return mascotHappyImg
    case 'smug':
      return mascotSmugImg
    case 'angry':
      return mascotAngryImg
    case 'sad':
      return mascotSadImg
    case 'thinking':
      return mascotThinkingImg
    case 'confused':
      return mascotConfusedImg
    case 'surprised':
      return mascotSurprisedImg
    case 'nap-desk':
      return mascotNapDeskImg
    case 'draw-circles':
      return mascotDrawCirclesImg
    default:
      return mascotIdleImg
  }
})

const portraitTransformStyle = computed(() => {
  const shiftX = Number((headShiftX.value * 0.75).toFixed(2))
  const shiftY = Number((eyeOffsetY.value * 0.3).toFixed(2))
  const scaleY = isBlinking.value && activeSpriteKey.value === 'idle' ? 0.975 : 1
  if (shiftX === 0 && shiftY === 0 && scaleY === 1) return undefined
  return `translate3d(${shiftX}px, ${shiftY}px, 0) scaleY(${scaleY})`
})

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
    const base = effectiveBaseSize.value
    const oldW = Math.round(base * (oldScale ?? newScale))
    const oldH = Math.round(base * (oldScale ?? newScale))
    const nextW = Math.round(base * newScale)
    const nextH = Math.round(base * newScale)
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
    if (didMoveSignificantly && performance.now() - lastDustTs > 110) {
      lastDustTs = performance.now()
      triggerFairyDust(liveDragX + scaledW.value * 0.5, liveDragY + scaledH.value * 0.6, {
        count: 2,
        spread: 24
      })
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

  if (!EYE_TRACKING_MOODS.has(mascot.mood) || mascot.idleAction === 'nap') {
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
    triggerJellyBounce()
    const pt = petCenterCoords()
    triggerClickSpark(pt.x, pt.y, { color: 'amber', count: 6, radius: 22 })
    triggerFairyDust(pt.x, pt.y, { count: 7, spread: 34 })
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
        triggerJellyBounce()
        triggerFairyDust(posX.value + scaledW.value * 0.5, posY.value + scaledH.value * 0.55, {
          count: 5,
          spread: 28
        })
      }
    })
    mascot.triggerDragLanded()
    resetSleepTimer()
    return
  }

  posX.value = Math.round(landed.x)
  posY.value = Math.round(landed.y)
  mascot.setPosition({ x: posX.value, y: posY.value })
  triggerJellyBounce()
  triggerFairyDust(posX.value + scaledW.value * 0.5, posY.value + scaledH.value * 0.55, {
    count: 5,
    spread: 28
  })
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
  // Right-click performs a random emotional expression, never hides pet, and never steals keyboard focus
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
  if (jellyTimer !== null) clearTimeout(jellyTimer)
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
        class="cb-glass-modal absolute w-[296px] max-w-[calc(100vw-24px)] rounded-2xl p-3 text-xs"
        :class="isNarrowPhone ? '' : isOnRightHalf ? 'right-0' : 'left-0'"
        :style="popoverPositionStyle"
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

          <!-- 2 Bespoke Idle Actions (Desk Nap / Draw Circles) -->
          <div class="mt-2.5 border-t pt-2.5" style="border-color: var(--border-subtle)">
            <div class="mb-1.5 flex items-center justify-between">
              <span class="text-[11px] font-semibold" style="color: var(--text-secondary)">
                {{ isEn ? 'Idle Actions (Auto & Play)' : '待机动作（自动 / 点播）' }}
              </span>
            </div>
            <div data-testid="mascot-idle-actions" class="grid grid-cols-2 gap-1.5">
              <button
                v-for="act in MASCOT_IDLE_ACTION_CATALOG"
                :key="act.id"
                type="button"
                :data-testid="`mascot-idle-${act.id}`"
                class="flex items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors"
                :style="
                  mascot.idleAction === act.id
                    ? { background: 'var(--accent-soft)', color: 'var(--accent)', borderColor: 'var(--accent)' }
                    : { background: 'var(--bg-surface-muted)', color: 'var(--text-secondary)', borderColor: 'transparent' }
                "
                @click="mascot.triggerIdleAction(act.id, { keepMenu: true })"
              >
                <span class="text-sm leading-none">{{ act.emoji }}</span>
                <span class="truncate">{{ isEn ? act.labelEn : act.labelZh }}</span>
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

    <!-- Draggable, Resizable Pure 2D Pink-Haired Tiger-Hat Girl Mascot -->
    <button
      ref="avatarBtnRef"
      type="button"
      data-testid="ai-mascot-avatar"
      :data-mood="mascot.mood"
      :data-sprite="activeSpriteKey"
      :data-idle-action="mascot.idleAction"
      :data-scale="mascot.scale.toFixed(1)"
      :aria-label="
        isEn
          ? 'SuMo AI Pet (Click for tips & expressions, drag freely, scroll wheel to resize, right-click for random expression)'
          : '素魔 AI 虎帽萌宠（左键互动与表情剧场、自由拖拽停驻、滚轮放大缩小、右键随机表情）'
      "
      :title="
        isEn
          ? 'Click: Panel & Expressions · Drag: Move freely · Wheel: Resize · Right-click: Random mood'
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
            ? `rotate(${Number((headTiltDeg * 0.4).toFixed(2))}deg)`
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
      <div
        data-testid="mascot-body"
        data-render-mode="2d-pure"
        class="cb-mascot-portrait pointer-events-none relative flex h-full w-full items-end justify-center"
        :class="jellyBounce ? 'cb-pet-jelly' : ''"
        :style="{ transform: portraitTransformStyle }"
      >
        <img
          :src="activeSpriteImg"
          alt="SuMo AI Pet"
          draggable="false"
          decoding="async"
          class="h-full w-full object-contain select-none"
          style="filter: drop-shadow(0 6px 12px rgba(15, 23, 42, 0.24))"
        />
      </div>
    </button>
  </div>
</template>
