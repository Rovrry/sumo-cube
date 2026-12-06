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

const router = useRouter()
const { isEn } = useI18n()
const mascot = useAiMascotStore()
const smartStore = useSmartCubeStore()
const ui = useUiStore()

const BASE_W = 86
const BASE_H = 95
const EDGE_MARGIN = 14
const IDLE_SLEEP_MS = 45_000
const AUTO_IDLE_ACTIONS: readonly Exclude<MascotIdleAction, 'none'>[] = ['spin', 'meditate', 'stretch', 'playCube', 'nap']

const EYE_TRACKING_MOODS = new Set<MascotMood>(['idle', 'surprised', 'confused', 'angry', 'sad', 'love'])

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

const earPoseMode = computed<'perk' | 'droop' | 'flat' | 'normal'>(() => {
  if (mascot.mood === 'angry') return 'flat'
  if (mascot.mood === 'sad' || mascot.mood === 'sleepy' || mascot.mood === 'shy') return 'droop'
  if (mascot.mood === 'surprised' || mascot.mood === 'excited' || mascot.mood === 'celebrate') return 'perk'
  return 'normal'
})

const leftEarTransform = computed(() => {
  if (earPoseMode.value === 'flat') return 'rotate(-24 26 22)'
  if (earPoseMode.value === 'droop') return 'rotate(-16 26 22)'
  if (earPoseMode.value === 'perk') return 'rotate(7 26 22) translate(0 -1.5)'
  return `rotate(${Number((headTiltDeg.value * 0.45).toFixed(2))} 26 22)`
})

const rightEarTransform = computed(() => {
  if (earPoseMode.value === 'flat') return 'rotate(24 62 22)'
  if (earPoseMode.value === 'droop') return 'rotate(16 62 22)'
  if (earPoseMode.value === 'perk') return 'rotate(-7 62 22) translate(0 -1.5)'
  return `rotate(${Number((headTiltDeg.value * 0.45).toFixed(2))} 62 22)`
})

const armPose = computed<'cheer' | 'shy' | 'think' | 'angry' | 'cozy' | 'cool' | 'flail' | 'meditate' | 'playCube' | 'idle'>(() => {
  if (isDragging.value || mascot.mood === 'dizzy' || mascot.mood === 'surprised') return 'flail'
  if (mascot.idleAction === 'meditate') return 'meditate'
  if (mascot.idleAction === 'playCube') return 'playCube'
  if (mascot.idleAction === 'stretch' || mascot.idleAction === 'spin') return 'cheer'
  if (mascot.idleAction === 'nap') return 'cozy'
  switch (mascot.mood) {
    case 'happy':
    case 'celebrate':
    case 'excited':
    case 'love':
      return 'cheer'
    case 'shy':
      return 'shy'
    case 'thinking':
    case 'confused':
      return 'think'
    case 'angry':
      return 'angry'
    case 'sleepy':
    case 'sad':
      return 'cozy'
    case 'cool':
      return 'cool'
    default:
      return 'idle'
  }
})

const eyeTrackTransform = computed(() => `translate(${eyeOffsetX.value} ${eyeOffsetY.value})`)
const innerPupilTransform = computed(
  () => `translate(${Number((eyeOffsetX.value * 1.25).toFixed(2))} ${Number((eyeOffsetY.value * 1.25).toFixed(2))})`
)
const headGroupTransform = computed(() =>
  headTiltDeg.value !== 0 || headShiftX.value !== 0
    ? `translate(${headShiftX.value} 0) rotate(${Number((headTiltDeg.value * 0.65).toFixed(2))} 44 40)`
    : undefined
)

// Sync CubeNeko thinking state automatically with streaming AI Solve Coach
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

function handleWindowPointerMove(e: PointerEvent): void {
  if (isDragging.value) {
    const dx = e.clientX - pointerStartX
    const dy = e.clientY - pointerStartY
    if (!didMoveSignificantly && Math.hypot(dx, dy) > 5) {
      didMoveSignificantly = true
      mascot.stopIdleAction()
      playPetSound('dragStart', mascot.soundEnabled)
    }
    const next = clampToViewport(dragOriginX + dx, dragOriginY + dy)
    const vx = e.clientX - lastMoveX
    lastMoveX = e.clientX
    posX.value = next.x
    posY.value = next.y
    dragTilt.value = Math.max(-24, Math.min(24, Math.round(vx * 1.5)))

    if (didMoveSignificantly && !dizzyTriggeredThisDrag && (Math.abs(vx) > 9 || Math.hypot(dx, dy) > 36)) {
      dizzyTriggeredThisDrag = true
      mascot.triggerDragDizzy()
    }
    return
  }

  if (!mascot.visible) return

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
  isDragging.value = false
  dragTilt.value = 0
  window.removeEventListener('pointerup', finishDrag)
  window.removeEventListener('pointercancel', finishDrag)
  blurAvatar()

  if (!didMoveSignificantly) {
    mascot.triggerClickReaction()
    resetSleepTimer()
    return
  }

  // Stay exactly where dropped (clamped within viewport bounds — no edge snapping!)
  const landed = clampToViewport(posX.value, posY.value)
  posX.value = landed.x
  posY.value = landed.y
  mascot.setPosition(landed)
  mascot.triggerDragLanded()
  resetSleepTimer()
}

function handlePointerDown(e: PointerEvent): void {
  // Prevent mouse clicks (left OR right!) from focusing the avatar button so Space never triggers the pet panel
  e.preventDefault()
  blurAvatar()
  if (e.button !== 0) return
  resetSleepTimer()
  isDragging.value = true
  didMoveSignificantly = false
  dizzyTriggeredThisDrag = false
  pointerStartX = e.clientX
  pointerStartY = e.clientY
  lastMoveX = e.clientX
  dragOriginX = posX.value
  dragOriginY = posY.value
  window.addEventListener('pointerup', finishDrag)
  window.addEventListener('pointercancel', finishDrag)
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
  flashScaleBadge()
}

function handleKeyActivate(): void {
  resetSleepTimer()
  mascot.triggerClickReaction()
}

function handleQuickHide(): void {
  mascot.setVisible(false)
  ui.notify(
    isEn.value
      ? 'CubeNeko hidden — re-enable anytime in Settings → Appearance'
      : '已暂时隐藏魔方小猫 CubeNeko，可随时在「设置 → 语言与外观」重新开启',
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

onMounted(() => {
  initPosition()
  resetSleepTimer()
  scheduleNextAutoIdle()
  window.addEventListener('pointermove', handleWindowPointerMove, { passive: true })
  window.addEventListener('resize', handleResize)
  blinkIntervalId = setInterval(() => {
    if (mascot.mood === 'idle' && mascot.idleAction === 'none' && !isDragging.value) {
      isBlinking.value = true
      blinkResetTimer = setTimeout(() => {
        isBlinking.value = false
      }, 140)
    }
  }, 3800)
})

onBeforeUnmount(() => {
  window.removeEventListener('pointermove', handleWindowPointerMove)
  window.removeEventListener('pointerup', finishDrag)
  window.removeEventListener('pointercancel', finishDrag)
  window.removeEventListener('resize', handleResize)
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
    data-testid="ai-mascot-root"
    class="fixed z-40 select-none"
    :style="{ left: `${posX}px`, top: `${posY}px` }"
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
            <span>CubeNeko AI</span>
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
          <!-- Size / Scale Row -->
          <div
            class="mt-2.5 flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5"
            style="background: var(--bg-surface-muted); border-color: var(--border-subtle)"
          >
            <span class="text-[11px] font-medium" style="color: var(--text-secondary)">
              {{ isEn ? 'Pet Size (Wheel)' : '宠物大小（支持滚轮）' }}
            </span>
            <div class="flex items-center gap-1">
              <button
                type="button"
                data-testid="mascot-scale-down"
                :disabled="mascot.scale <= MASCOT_MIN_SCALE"
                :aria-label="isEn ? 'Shrink CubeNeko' : '缩小宠物'"
                class="cb-btn-ghost flex h-6 w-6 items-center justify-center rounded-md disabled:opacity-40"
                @click="handleButtonScale(-MASCOT_SCALE_STEP)"
              >
                <Minus class="h-3 w-3" />
              </button>
              <button
                type="button"
                data-testid="mascot-scale-reset"
                :title="isEn ? 'Click to reset to 100%' : '点击恢复 100% 默认大小'"
                class="min-w-[44px] rounded-md px-1.5 py-0.5 text-center font-mono text-[11px] font-semibold hover:bg-[var(--bg-hover)]"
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
                class="cb-btn-ghost flex h-6 w-6 items-center justify-center rounded-md disabled:opacity-40"
                @click="handleButtonScale(MASCOT_SCALE_STEP)"
              >
                <Plus class="h-3 w-3" />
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

    <!-- Draggable, Resizable & Anthropomorphic CubeNeko Chibi Cat Avatar -->
    <button
      ref="avatarBtnRef"
      type="button"
      data-testid="ai-mascot-avatar"
      :data-mood="mascot.mood"
      :data-idle-action="mascot.idleAction"
      :data-scale="mascot.scale.toFixed(1)"
      :aria-label="
        isEn
          ? 'CubeNeko AI Pet (Click for tips & expressions, drag freely, scroll wheel to resize, right-click for random expression)'
          : 'CubeNeko AI 魔方小猫（左键互动与表情剧场、自由拖拽停驻、滚轮放大缩小、右键随机表情）'
      "
      :title="
        isEn
          ? 'Click: Panel & 14 Expressions · Drag: Move freely · Wheel: Resize · Right-click: Random mood'
          : '左键打开表情剧场与大小调节 · 拖拽停驻原地 · 滚轮放大缩小 · 右键随机表演表情'
      "
      class="cb-mascot-btn group relative flex items-center justify-center rounded-2xl outline-none"
      :class="[isDragging ? 'cursor-grabbing' : 'cursor-grab hover:brightness-105', avatarMotionClass]"
      :style="{
        width: `${scaledW}px`,
        height: `${scaledH}px`,
        transform: isDragging
          ? `rotate(${dragTilt}deg) scale(1.06)`
          : headTiltDeg !== 0
            ? `rotate(${Number((headTiltDeg * 0.45).toFixed(2))}deg)`
            : undefined
      }"
      @pointerdown="handlePointerDown"
      @mousedown.prevent
      @wheel.prevent="handleWheelScale"
      @keydown.enter.prevent="handleKeyActivate"
      @keydown.space.prevent
      @keyup.space.prevent
      @contextmenu.prevent="handleContextMenu"
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 96 106"
        :width="scaledW"
        :height="scaledH"
        class="overflow-visible drop-shadow-md"
      >
        <!-- Soft Ground Shadow (shrinks gently when levitating in meditation) -->
        <ellipse
          cx="44"
          cy="99"
          :rx="mascot.idleAction === 'meditate' ? 16 : 22"
          :ry="mascot.idleAction === 'meditate' ? 2.6 : 3.8"
          fill="rgba(0,0,0,0.22)"
        />

        <!-- Zen Meditation Levitating Aura Rings -->
        <g v-if="mascot.idleAction === 'meditate'" data-testid="mascot-zen-aura">
          <ellipse cx="44" cy="92" rx="26" ry="5.5" fill="none" stroke="#FACC15" stroke-width="1.8" class="cb-zen-ring" />
          <ellipse cx="44" cy="92" rx="18" ry="3.6" fill="none" stroke="#38BDF8" stroke-width="1.4" opacity="0.85" />
          <circle cx="44" cy="40" r="30" fill="none" stroke="#FACC15" stroke-width="1.4" stroke-dasharray="5 5" class="cb-zen-ring" />
          <circle cx="12" cy="46" r="2.2" fill="#38BDF8" class="cb-zen-ring" />
          <circle cx="76" cy="46" r="2.2" fill="#FACC15" class="cb-zen-ring" />
        </g>

        <!-- Spin Twirl Sparkles -->
        <g v-else-if="mascot.idleAction === 'spin'" stroke="#38BDF8" stroke-width="1.8" fill="none" stroke-linecap="round">
          <path d="M12 68 Q44 76 76 68" stroke-dasharray="4 4" />
          <circle cx="14" cy="24" r="2.2" fill="#FACC15" stroke="none" />
          <circle cx="74" cy="28" r="2.2" fill="#22C55E" stroke="none" />
        </g>

        <!-- ===================== CUTE ANIMATED CAT TAIL + MINI CUBE CHARM ===================== -->
        <g data-testid="mascot-tail" class="cb-tail-root" :class="tailMotionClass">
          <!-- Angry Puffed Fur Aura -->
          <path
            v-if="mascot.mood === 'angry'"
            d="M57 76 C70 74, 83 62, 82 47 C81 39, 74 37, 72 42"
            fill="none"
            stroke="#FCA5A5"
            stroke-width="11"
            stroke-linecap="round"
            opacity="0.45"
          />
          <!-- Main Cream Plush Tail Outline -->
          <path
            d="M57 76 C71 76, 84 65, 83 51 C82.5 44, 77 41, 74 45"
            fill="none"
            stroke="#2D3342"
            stroke-width="10.2"
            stroke-linecap="round"
          />
          <!-- Main Cream Plush Tail Fill -->
          <path
            d="M57 76 C71 76, 84 65, 83 51 C82.5 44, 77 41, 74 45"
            fill="none"
            stroke="#FFFDF9"
            stroke-width="6.8"
            stroke-linecap="round"
          />
          <!-- Cute Tail Stripes (Soft Slate Accent) -->
          <path d="M74 68 L79.5 70.5" stroke="#475569" stroke-width="2.6" stroke-linecap="round" />
          <path d="M79.5 59.5 L85 60.5" stroke="#475569" stroke-width="2.6" stroke-linecap="round" />
          <!-- Fluffy Tip Highlight -->
          <circle cx="74" cy="45" r="3.4" fill="#FFFDF9" stroke="#2D3342" stroke-width="1.4" />
          <!-- Glowing Mini WCA Cube Charm on Tail Tip -->
          <circle cx="85" cy="48" r="6.4" :fill="tailGlowColor" opacity="0.22" />
          <line x1="77" y1="46" x2="82" y2="47.5" stroke="#64748B" stroke-width="1.3" stroke-linecap="round" />
          <g transform="translate(80.5 43.5) rotate(12 4.5 4.5)">
            <rect x="0" y="0" width="9" height="9" rx="2" fill="#1E293B" stroke="#0F172A" stroke-width="0.9" />
            <rect x="1.1" y="1.1" width="3.1" height="3.1" rx="0.6" fill="#FACC15" />
            <rect x="4.8" y="1.1" width="3.1" height="3.1" rx="0.6" fill="#22C55E" />
            <rect x="1.1" y="4.8" width="3.1" height="3.1" rx="0.6" fill="#F97316" />
            <rect x="4.8" y="4.8" width="3.1" height="3.1" rx="0.6" fill="#3B82F6" />
          </g>
        </g>

        <!-- ===================== ANTHROPOMORPHIC LEGS & LITTLE PAWS ===================== -->
        <g data-testid="mascot-body">
          <!-- Crossed Lotus Legs during Zen Meditation -->
          <template v-if="mascot.idleAction === 'meditate'">
            <ellipse cx="36" cy="87" rx="10" ry="4.8" fill="#FFFDF9" stroke="#2D3342" stroke-width="1.8" transform="rotate(-14 36 87)" />
            <ellipse cx="52" cy="87" rx="10" ry="4.8" fill="#FFFDF9" stroke="#2D3342" stroke-width="1.8" transform="rotate(14 52 87)" />
            <circle cx="33" cy="87.5" r="2.2" fill="#3B82F6" />
            <circle cx="55" cy="87.5" r="2.2" fill="#F97316" />
          </template>
          <template v-else>
            <!-- Left Leg / Sneaker Paw -->
            <g :class="isDragging ? 'cb-foot-left-dangle' : ''">
              <rect x="31" y="83" width="10.5" height="12.5" rx="5.2" fill="#FFFDF9" stroke="#2D3342" stroke-width="1.8" />
              <path d="M31.5 90.5 Q36.2 95.5 41 90.5 L41 93 Q36.2 97 31.5 93 Z" fill="#3B82F6" />
              <ellipse cx="36.2" cy="91.8" rx="3" ry="1.4" fill="#2D3342" opacity="0.2" />
            </g>
            <!-- Right Leg / Sneaker Paw -->
            <g :class="isDragging ? 'cb-foot-right-dangle' : ''">
              <rect x="46.5" y="83" width="10.5" height="12.5" rx="5.2" fill="#FFFDF9" stroke="#2D3342" stroke-width="1.8" />
              <path d="M47 90.5 Q51.8 95.5 56.5 90.5 L56.5 93 Q51.8 97 47 93 Z" fill="#F97316" />
              <ellipse cx="51.8" cy="91.8" rx="3" ry="1.4" fill="#2D3342" opacity="0.2" />
            </g>
          </template>

          <!-- ===================== CHIBI TORSO & WCA HOODIE ===================== -->
          <!-- Main Dark Graphite Hoodie Body -->
          <path
            d="M27 63 C27 57, 61 57, 61 63 L63 81 C63 85.5, 58 87.5, 44 87.5 C30 87.5, 25 85.5, 25 81 Z"
            fill="#252A36"
            stroke="#1E293B"
            stroke-width="2"
          />
          <!-- Cozy Hoodie Collar & Cream Inner Front -->
          <path d="M35 61.5 Q44 67.5 53 61.5" fill="none" stroke="#475569" stroke-width="2.2" stroke-linecap="round" />
          <rect x="35" y="66.5" width="18" height="16.5" rx="6" fill="#334155" opacity="0.55" />
          <!-- Hoodie Drawstrings -->
          <line x1="39.5" y1="64.5" x2="38.5" y2="71.5" stroke="#F8FAFC" stroke-width="1.3" stroke-linecap="round" />
          <circle cx="38.5" cy="72" r="1.4" fill="#38BDF8" />
          <line x1="48.5" y1="64.5" x2="49.5" y2="71.5" stroke="#F8FAFC" stroke-width="1.3" stroke-linecap="round" />
          <circle cx="49.5" cy="72" r="1.4" fill="#FACC15" />

          <!-- Authentic WCA 4-Tile Chest Emblem (Yellow / Green / Orange / Red) -->
          <g transform="translate(38.5 72.5)">
            <rect x="-0.5" y="-0.5" width="12" height="10" rx="2.4" fill="#0F172A" />
            <rect x="0.8" y="0.8" width="4.4" height="3.8" rx="0.8" fill="#FACC15" />
            <rect x="5.8" y="0.8" width="4.4" height="3.8" rx="0.8" fill="#22C55E" />
            <rect x="0.8" y="5.1" width="4.4" height="3.8" rx="0.8" fill="#EF4444" />
            <rect x="5.8" y="5.1" width="4.4" height="3.8" rx="0.8" fill="#F97316" />
          </g>
        </g>

        <!-- ===================== MOOD-REACTIVE ARMS & LITTLE CAT PAWS ===================== -->
        <!-- Cheer Pose (Happy / Celebrate / Excited / Love): both arms raised high! -->
        <g v-if="armPose === 'cheer'" class="cb-paw-cheer">
          <path d="M27 66 C18 62, 14 55, 16 49" fill="none" stroke="#252A36" stroke-width="7.5" stroke-linecap="round" />
          <circle cx="15.5" cy="48.5" r="4.6" fill="#FFFDF9" stroke="#2D3342" stroke-width="1.7" />
          <circle cx="15.5" cy="48.5" r="1.6" fill="#FBCFE8" />
          <path d="M61 66 C70 62, 74 55, 72 49" fill="none" stroke="#252A36" stroke-width="7.5" stroke-linecap="round" />
          <circle cx="72.5" cy="48.5" r="4.6" fill="#FFFDF9" stroke="#2D3342" stroke-width="1.7" />
          <circle cx="72.5" cy="48.5" r="1.6" fill="#FBCFE8" />
        </g>

        <!-- Flail Pose (Dragging / Dizzy / Surprised): arms spread wide! -->
        <g v-else-if="armPose === 'flail'">
          <path d="M27 66 C18 66, 12 63, 10 58" fill="none" stroke="#252A36" stroke-width="7.2" stroke-linecap="round" />
          <circle cx="9.5" cy="57.5" r="4.5" fill="#FFFDF9" stroke="#2D3342" stroke-width="1.7" />
          <path d="M61 66 C70 66, 76 63, 78 58" fill="none" stroke="#252A36" stroke-width="7.2" stroke-linecap="round" />
          <circle cx="78.5" cy="57.5" r="4.5" fill="#FFFDF9" stroke="#2D3342" stroke-width="1.7" />
        </g>

        <!-- Angry Pose: fists clenched & raised -->
        <g v-else-if="armPose === 'angry'">
          <path d="M27 67 C18 69, 17 61, 21 57" fill="none" stroke="#252A36" stroke-width="7.2" stroke-linecap="round" />
          <circle cx="21" cy="56.5" r="4.5" fill="#FFFDF9" stroke="#2D3342" stroke-width="1.8" />
          <path d="M61 67 C70 69, 71 61, 67 57" fill="none" stroke="#252A36" stroke-width="7.2" stroke-linecap="round" />
          <circle cx="67" cy="56.5" r="4.5" fill="#FFFDF9" stroke="#2D3342" stroke-width="1.8" />
        </g>

        <!-- Think / Confused Pose: right paw to chin, left paw relaxed -->
        <g v-else-if="armPose === 'think'">
          <path d="M27 66 C21 70, 21 76, 25 78" fill="none" stroke="#252A36" stroke-width="7.2" stroke-linecap="round" />
          <circle cx="25.5" cy="78.5" r="4.3" fill="#FFFDF9" stroke="#2D3342" stroke-width="1.7" />
          <path d="M60 66 C65 61, 59 56, 54 57" fill="none" stroke="#252A36" stroke-width="7" stroke-linecap="round" />
          <circle cx="53.5" cy="56.8" r="4.3" fill="#FFFDF9" stroke="#2D3342" stroke-width="1.7" />
        </g>

        <!-- Cool Pose: left arm on hip, right paw adjusting shades -->
        <g v-else-if="armPose === 'cool'">
          <path d="M27 67 C19 71, 20 77, 26 78" fill="none" stroke="#252A36" stroke-width="7.2" stroke-linecap="round" />
          <circle cx="26" cy="78" r="4.2" fill="#FFFDF9" stroke="#2D3342" stroke-width="1.7" />
          <path d="M60 65 C68 58, 66 47, 59 43" fill="none" stroke="#252A36" stroke-width="6.8" stroke-linecap="round" />
          <circle cx="58.5" cy="42.5" r="4.2" fill="#FFFDF9" stroke="#2D3342" stroke-width="1.7" />
        </g>

        <!-- Meditate Zen Mudra Pose: paws resting calmly on knees with glowing orbs -->
        <g v-else-if="armPose === 'meditate'">
          <path d="M27 66 C22 73, 24 81, 31 82" fill="none" stroke="#252A36" stroke-width="7" stroke-linecap="round" />
          <circle cx="31.5" cy="82" r="4.3" fill="#FFFDF9" stroke="#2D3342" stroke-width="1.7" />
          <circle cx="31.5" cy="80" r="2.2" fill="#38BDF8" opacity="0.7" class="cb-zen-ring" />
          <path d="M61 66 C66 73, 64 81, 57 82" fill="none" stroke="#252A36" stroke-width="7" stroke-linecap="round" />
          <circle cx="56.5" cy="82" r="4.3" fill="#FFFDF9" stroke="#2D3342" stroke-width="1.7" />
          <circle cx="56.5" cy="80" r="2.2" fill="#FACC15" opacity="0.7" class="cb-zen-ring" />
        </g>

        <!-- Play Mini-Cube Pose: paws tossing a spinning miniature WCA Rubik's Cube! -->
        <g v-else-if="armPose === 'playCube'" data-testid="mascot-play-cube">
          <path d="M27 66 C20 68, 22 75, 29 74" fill="none" stroke="#252A36" stroke-width="7" stroke-linecap="round" />
          <circle cx="29.5" cy="74" r="4.3" fill="#FFFDF9" stroke="#2D3342" stroke-width="1.7" />
          <path d="M61 66 C68 68, 66 75, 59 74" fill="none" stroke="#252A36" stroke-width="7" stroke-linecap="round" />
          <circle cx="58.5" cy="74" r="4.3" fill="#FFFDF9" stroke="#2D3342" stroke-width="1.7" />
          <g class="cb-idle-cube-toss" transform="translate(38 64)">
            <rect x="0" y="0" width="12" height="12" rx="2.4" fill="#1E293B" stroke="#0F172A" stroke-width="1" />
            <rect x="1.4" y="1.4" width="4.2" height="4.2" rx="0.8" fill="#FACC15" />
            <rect x="6.4" y="1.4" width="4.2" height="4.2" rx="0.8" fill="#22C55E" />
            <rect x="1.4" y="6.4" width="4.2" height="4.2" rx="0.8" fill="#EF4444" />
            <rect x="6.4" y="6.4" width="4.2" height="4.2" rx="0.8" fill="#F97316" />
          </g>
        </g>

        <!-- Cozy Pose (Sleepy / Sad / Nap): paws tucked softly in front -->
        <g v-else-if="armPose === 'cozy'">
          <path d="M27 66 C23 73, 28 78, 35 77" fill="none" stroke="#252A36" stroke-width="7" stroke-linecap="round" />
          <circle cx="35.5" cy="77" r="4.2" fill="#FFFDF9" stroke="#2D3342" stroke-width="1.6" />
          <path d="M61 66 C65 73, 60 78, 53 77" fill="none" stroke="#252A36" stroke-width="7" stroke-linecap="round" />
          <circle cx="52.5" cy="77" r="4.2" fill="#FFFDF9" stroke="#2D3342" stroke-width="1.6" />
        </g>

        <!-- Idle Relaxed Cute Paws (Shy paws render on top of head below!) -->
        <g v-else-if="armPose === 'idle'">
          <path d="M27 66 C20 70, 19 77, 23 80" fill="none" stroke="#252A36" stroke-width="7.2" stroke-linecap="round" />
          <circle cx="23.5" cy="80.5" r="4.4" fill="#FFFDF9" stroke="#2D3342" stroke-width="1.7" />
          <circle cx="23.5" cy="80.5" r="1.4" fill="#FBCFE8" />
          <path d="M61 66 C68 70, 69 77, 65 80" fill="none" stroke="#252A36" stroke-width="7.2" stroke-linecap="round" />
          <circle cx="64.5" cy="80.5" r="4.4" fill="#FFFDF9" stroke="#2D3342" stroke-width="1.7" />
          <circle cx="64.5" cy="80.5" r="1.4" fill="#FBCFE8" />
        </g>

        <!-- ===================== BIG CHIBI CAT HEAD + EARS + 14 EXPRESSIVE FACES ===================== -->
        <g :transform="headGroupTransform">
          <!-- Mood Side Props / Floating Badges -->
          <!-- Celebrate Confetti -->
          <g v-if="mascot.mood === 'celebrate'">
            <circle cx="8" cy="14" r="3" fill="#FACC15" />
            <circle cx="80" cy="12" r="2.8" fill="#22C55E" />
            <rect x="77" y="29" width="4.6" height="4.6" rx="1" fill="#F97316" transform="rotate(22 79 31)" />
            <rect x="6" y="29" width="4.4" height="4.4" rx="1" fill="#3B82F6" transform="rotate(-18 8 31)" />
            <circle cx="17" cy="4" r="2.2" fill="#EF4444" />
            <circle cx="71" cy="5" r="2.2" fill="#F472B6" />
          </g>

          <!-- Excited Side Energy Sparks -->
          <g v-else-if="mascot.mood === 'excited'" stroke="#FACC15" stroke-width="2.2" stroke-linecap="round">
            <line x1="6" y1="22" x2="12" y2="25" />
            <line x1="7" y1="31" x2="13" y2="31" />
            <line x1="82" y1="22" x2="76" y2="25" />
            <line x1="81" y1="31" x2="75" y2="31" />
          </g>

          <!-- Love Floating Heart -->
          <g v-else-if="mascot.mood === 'love'" class="cb-mascot-heartbeat">
            <path
              d="M78 13 C78 10.5 74.5 10.1 73.5 12.2 C72.5 10.1 69 10.5 69 13 C69 15.8 73.5 18.8 73.5 18.8 C73.5 18.8 78 15.8 78 13 Z"
              fill="#F43F5E"
            />
          </g>

          <!-- Surprised Exclamation Mark -->
          <g v-else-if="mascot.mood === 'surprised'">
            <rect x="75" y="7" width="3.5" height="10" rx="1.7" fill="#FACC15" stroke="#1E293B" stroke-width="0.6" />
            <circle cx="76.75" cy="20.5" r="2" fill="#FACC15" stroke="#1E293B" stroke-width="0.6" />
          </g>

          <!-- Confused Floating Question Mark -->
          <g v-else-if="mascot.mood === 'confused'">
            <text x="72" y="21" fill="#38BDF8" font-size="16" font-weight="900" font-family="sans-serif">?</text>
          </g>

          <!-- Sleepy Animated Zzz -->
          <g v-else-if="mascot.mood === 'sleepy'" class="cb-mascot-zzz">
            <text x="68" y="18" fill="#94A3B8" font-size="11" font-weight="800" font-family="sans-serif">Z</text>
            <text x="76" y="11" fill="#CBD5E1" font-size="8.2" font-weight="800" font-family="sans-serif">z</text>
          </g>

          <!-- Angry Red Vein Mark -->
          <g v-else-if="mascot.mood === 'angry'" stroke="#EF4444" stroke-width="2.2" fill="none" stroke-linecap="round">
            <path d="M70 11 L73.5 14.5 L70 18" />
            <path d="M79 11 L75.5 14.5 L79 18" />
          </g>

          <!-- Dizzy Orbiting Stars -->
          <g v-else-if="mascot.mood === 'dizzy'">
            <circle cx="12" cy="14" r="2.4" fill="#FACC15" />
            <circle cx="76" cy="13" r="2.4" fill="#F59E0B" />
            <path d="M18 9 Q44 1 70 9" stroke="#F59E0B" stroke-width="1.5" stroke-dasharray="3.2 3.2" fill="none" />
          </g>

          <!-- Left Plush Cat Ear -->
          <g :transform="leftEarTransform">
            <path
              d="M21 28 C17 16, 19 8, 25 9 C30 10, 35 16, 36 22 Z"
              fill="#FFFDF9"
              stroke="#2D3342"
              stroke-width="2"
              stroke-linejoin="round"
            />
            <path d="M23.5 23 C21.5 16, 23 12.5, 25.8 13 C28.5 13.5, 31 17, 32 21 Z" fill="#FBCFE8" />
          </g>

          <!-- Right Plush Cat Ear -->
          <g :transform="rightEarTransform">
            <path
              d="M67 28 C71 16, 69 8, 63 9 C58 10, 53 16, 52 22 Z"
              fill="#FFFDF9"
              stroke="#2D3342"
              stroke-width="2"
              stroke-linejoin="round"
            />
            <path d="M64.5 23 C66.5 16, 65 12.5, 62.2 13 C59.5 13.5, 57 17, 56 21 Z" fill="#FBCFE8" />
          </g>

          <!-- Round Cream-White Anthropomorphic Chibi Head -->
          <ellipse cx="44" cy="40" rx="25.5" ry="22.5" fill="#FFFDF9" stroke="#2D3342" stroke-width="2.1" />

          <!-- Soft Forehead Cat Stripes -->
          <path d="M40.5 18.8 L40.5 23" stroke="#CBD5E1" stroke-width="2" stroke-linecap="round" />
          <path d="M44 18.2 L44 24" stroke="#94A3B8" stroke-width="2.2" stroke-linecap="round" />
          <path d="M47.5 18.8 L47.5 23" stroke="#CBD5E1" stroke-width="2" stroke-linecap="round" />

          <!-- WCA Six-Color Mini Cube Hairpin Clip (perched cutely by right ear) -->
          <g transform="translate(53.5 17) rotate(14 6 4)">
            <rect x="0" y="0" width="13.5" height="8.6" rx="2.4" fill="#1E293B" stroke="#0F172A" stroke-width="0.9" />
            <rect x="1.2" y="1.2" width="3.4" height="2.8" rx="0.6" fill="#FACC15" />
            <rect x="5.1" y="1.2" width="3.4" height="2.8" rx="0.6" fill="#22C55E" />
            <rect x="9.0" y="1.2" width="3.3" height="2.8" rx="0.6" fill="#F97316" />
            <rect x="1.2" y="4.6" width="3.4" height="2.8" rx="0.6" fill="#EF4444" />
            <rect x="5.1" y="4.6" width="3.4" height="2.8" rx="0.6" fill="#3B82F6" />
            <rect x="9.0" y="4.6" width="3.3" height="2.8" rx="0.6" fill="#F8FAFC" />
          </g>

          <!-- Subtle Cute Cat Whiskers -->
          <g stroke="#94A3B8" stroke-width="1.2" stroke-linecap="round" opacity="0.75">
            <line x1="16" y1="43" x2="21.5" y2="43.8" />
            <line x1="16.5" y1="46.8" x2="21.5" y2="46.2" />
            <line x1="72" y1="43" x2="66.5" y2="43.8" />
            <line x1="71.5" y1="46.8" x2="66.5" y2="46.2" />
          </g>

          <!-- Soft Rosy Blush Base -->
          <ellipse cx="26.5" cy="46.2" rx="3.8" ry="2" fill="#FDA4AF" opacity="0.52" />
          <ellipse cx="61.5" cy="46.2" rx="3.8" ry="2" fill="#FDA4AF" opacity="0.52" />

          <!-- ===================== 14 HIGH-CONTRAST EXPRESSIVE FACES ===================== -->

          <!-- 0. ZEN MEDITATION FACE (Serene closed eyes + peaceful smile) -->
          <g v-if="mascot.idleAction === 'meditate'" fill="none" stroke-linecap="round">
            <path d="M28 40 Q33.5 43.2 39 40" stroke="#1E293B" stroke-width="2.3" />
            <path d="M49 40 Q54.5 43.2 60 40" stroke="#1E293B" stroke-width="2.3" />
            <path d="M39.5 49.5 Q44 52.5 48.5 49.5" stroke="#2D3342" stroke-width="1.8" />
          </g>

          <!-- 0b. STRETCHING COMFY YAWN FACE -->
          <g v-else-if="mascot.idleAction === 'stretch'" fill="none" stroke-linecap="round">
            <path d="M28 40.5 Q33.5 35.5 39 40.5" stroke="#1E293B" stroke-width="2.4" />
            <path d="M49 40.5 Q54.5 35.5 60 40.5" stroke="#1E293B" stroke-width="2.4" />
            <ellipse cx="44" cy="50.5" rx="3.5" ry="4" fill="#FB7185" stroke="#2D3342" stroke-width="1.6" />
          </g>

          <!-- 1. DIZZY (@ @ spinning spirals) -->
          <g v-else-if="mascot.mood === 'dizzy'" stroke="#D97706" stroke-width="2.1" fill="none" stroke-linecap="round">
            <g class="cb-mascot-spin">
              <path d="M33.5 39.5 m-4.6 0 a4.6 4.6 0 1 0 9.2 0 a3.1 3.1 0 1 0 -6.2 0 a1.6 1.6 0 1 0 3.2 0" />
            </g>
            <g class="cb-mascot-spin">
              <path d="M54.5 39.5 m-4.6 0 a4.6 4.6 0 1 0 9.2 0 a3.1 3.1 0 1 0 -6.2 0 a1.6 1.6 0 1 0 3.2 0" />
            </g>
            <path d="M37 51.5 Q40.5 48.2 44 51.5 Q47.5 54.8 51 51.5" stroke="#2D3342" stroke-width="1.9" />
          </g>

          <!-- 2. SHY (> < + glowing blush + paws covering cheeks!) -->
          <g v-else-if="mascot.mood === 'shy'">
            <path d="M28.5 35.5 L35.5 39.5 L28.5 43.5" stroke="#EC4899" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round" />
            <path d="M59.5 35.5 L52.5 39.5 L59.5 43.5" stroke="#EC4899" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round" />
            <ellipse cx="27" cy="46.2" rx="4.8" ry="2.5" fill="#FB7185" opacity="0.82" />
            <ellipse cx="61" cy="46.2" rx="4.8" ry="2.5" fill="#FB7185" opacity="0.82" />
            <path d="M40.5 49.5 Q44 52 47.5 49.5" stroke="#2D3342" stroke-width="1.8" fill="none" stroke-linecap="round" />
            <!-- Cute shy paws tucked up to cheeks -->
            <circle cx="25" cy="54" r="5" fill="#FFFDF9" stroke="#2D3342" stroke-width="1.8" />
            <circle cx="25" cy="54" r="1.7" fill="#FBCFE8" />
            <circle cx="63" cy="54" r="5" fill="#FFFDF9" stroke="#2D3342" stroke-width="1.8" />
            <circle cx="63" cy="54" r="1.7" fill="#FBCFE8" />
          </g>

          <!-- 3. LOVE (Heart eyes tracking cursor + bright blush) -->
          <g v-else-if="mascot.mood === 'love'">
            <g class="cb-mascot-eye-track" :transform="eyeTrackTransform">
              <path
                d="M38.2 37.5 C38.2 34.8 34.7 34.4 33.5 36.6 C32.3 34.4 28.8 34.8 28.8 37.5 C28.8 40.8 33.5 44.2 33.5 44.2 C33.5 44.2 38.2 40.8 38.2 37.5 Z"
                fill="#F43F5E"
              />
              <path
                d="M59.2 37.5 C59.2 34.8 55.7 34.4 54.5 36.6 C53.3 34.4 49.8 34.8 49.8 37.5 C49.8 40.8 54.5 44.2 54.5 44.2 C54.5 44.2 59.2 40.8 59.2 37.5 Z"
                fill="#F43F5E"
              />
            </g>
            <ellipse cx="26.5" cy="46.5" rx="4.5" ry="2.3" fill="#FB7185" opacity="0.78" />
            <ellipse cx="61.5" cy="46.5" rx="4.5" ry="2.3" fill="#FB7185" opacity="0.78" />
            <path d="M38.5 49.5 Q41.2 52.8 44 50 Q46.8 52.8 49.5 49.5" stroke="#2D3342" stroke-width="1.9" fill="none" stroke-linecap="round" />
          </g>

          <!-- 4. EXCITED (Golden 4-point star eyes + open joyful laugh) -->
          <g v-else-if="mascot.mood === 'excited'">
            <path d="M33.5 33 L35.2 37.6 L39.8 39.3 L35.2 41 L33.5 45.6 L31.8 41 L27.2 39.3 L31.8 37.6 Z" fill="#F59E0B" />
            <path d="M54.5 33 L56.2 37.6 L60.8 39.3 L56.2 41 L54.5 45.6 L52.8 41 L48.2 39.3 L52.8 37.6 Z" fill="#F59E0B" />
            <path d="M38 48.5 Q44 56 50 48.5 Z" fill="#FB7185" stroke="#2D3342" stroke-width="1.5" stroke-linejoin="round" />
          </g>

          <!-- 5. SURPRISED (Wide eyes + cursor-tracking pupils + O mouth) -->
          <g v-else-if="mascot.mood === 'surprised'">
            <circle cx="33.5" cy="39.5" r="6" fill="#FFFFFF" stroke="#2D3342" stroke-width="2" />
            <circle cx="54.5" cy="39.5" r="6" fill="#FFFFFF" stroke="#2D3342" stroke-width="2" />
            <g class="cb-mascot-eye-track" :transform="eyeTrackTransform">
              <circle cx="33.5" cy="39.5" r="2.7" fill="#0F172A" />
              <circle cx="54.5" cy="39.5" r="2.7" fill="#0F172A" />
              <circle cx="32.4" cy="38.2" r="1.1" fill="#FFFFFF" />
              <circle cx="53.4" cy="38.2" r="1.1" fill="#FFFFFF" />
            </g>
            <ellipse cx="44" cy="51.2" rx="3.2" ry="3.8" fill="#FB7185" stroke="#2D3342" stroke-width="1.8" />
          </g>

          <!-- 6. THINKING (Focused eyes + subtle brow + thinking dots) -->
          <g v-else-if="mascot.mood === 'thinking'">
            <line x1="28" y1="33.5" x2="38.5" y2="34.5" stroke="#334155" stroke-width="1.9" stroke-linecap="round" />
            <line x1="49.5" y1="34.5" x2="60" y2="33.5" stroke="#334155" stroke-width="1.9" stroke-linecap="round" />
            <rect x="28.5" y="37.5" width="10" height="4.8" rx="2.4" fill="#0EA5E9" />
            <rect x="49.5" y="37.5" width="10" height="4.8" rx="2.4" fill="#0EA5E9" />
            <circle cx="31.5" cy="39" r="1.1" fill="#FFFFFF" />
            <circle cx="52.5" cy="39" r="1.1" fill="#FFFFFF" />
            <path d="M40.5 50.5 L47.5 49.5" stroke="#2D3342" stroke-width="1.9" stroke-linecap="round" />
          </g>

          <!-- 7. CONFUSED (Asymmetric brows + mismatched cursor-tracking eyes + squiggle mouth) -->
          <g v-else-if="mascot.mood === 'confused'">
            <line x1="27.5" y1="33.5" x2="38" y2="35.5" stroke="#334155" stroke-width="2" stroke-linecap="round" />
            <path d="M49.5 34 Q54.5 30 59.5 33.5" stroke="#334155" stroke-width="2" fill="none" stroke-linecap="round" />
            <g class="cb-mascot-eye-track" :transform="eyeTrackTransform">
              <circle cx="33.5" cy="40.5" r="3.4" fill="#1E293B" />
              <circle cx="54.5" cy="40.2" r="4.8" fill="#1E293B" />
              <circle cx="32.4" cy="39.3" r="1.2" fill="#FFFFFF" />
              <circle cx="53.1" cy="38.6" r="1.5" fill="#FFFFFF" />
            </g>
            <path d="M38.5 50.5 Q41.5 48.2 44.2 50.5 Q47 52.8 49.8 50" stroke="#2D3342" stroke-width="1.9" fill="none" stroke-linecap="round" />
          </g>

          <!-- 8. SLEEPY (Droopy peaceful arcs + tiny breathing mouth) -->
          <g v-else-if="mascot.mood === 'sleepy'" fill="none" stroke-linecap="round">
            <path d="M28 40 Q33.5 44.2 39 40" stroke="#334155" stroke-width="2.4" />
            <path d="M49 40 Q54.5 44.2 60 40" stroke="#334155" stroke-width="2.4" />
            <ellipse cx="44" cy="50.5" rx="2.5" ry="2" fill="#FDA4AF" stroke="#2D3342" stroke-width="1.5" />
          </g>

          <!-- 9. ANGRY (Fierce V-brows + fiery cursor-tracking eyes + grumble mouth) -->
          <g v-else-if="mascot.mood === 'angry'">
            <g class="cb-mascot-eye-track" :transform="eyeTrackTransform">
              <circle cx="33.5" cy="41.2" r="4.4" fill="#DC2626" />
              <circle cx="54.5" cy="41.2" r="4.4" fill="#DC2626" />
              <circle cx="33.5" cy="41.2" r="1.8" fill="#FEF08A" />
              <circle cx="54.5" cy="41.2" r="1.8" fill="#FEF08A" />
            </g>
            <line x1="27" y1="33.8" x2="39" y2="38" stroke="#1E293B" stroke-width="2.6" stroke-linecap="round" />
            <line x1="61" y1="33.8" x2="49" y2="38" stroke="#1E293B" stroke-width="2.6" stroke-linecap="round" />
            <path d="M38.5 52.2 Q44 48 49.5 52.2" stroke="#2D3342" stroke-width="2.1" fill="none" stroke-linecap="round" />
          </g>

          <!-- 10. SAD (Worried brows + watery cursor-tracking eyes + animated tear) -->
          <g v-else-if="mascot.mood === 'sad'">
            <line x1="27.5" y1="36.2" x2="37.5" y2="33" stroke="#334155" stroke-width="2" stroke-linecap="round" />
            <line x1="60.5" y1="36.2" x2="50.5" y2="33" stroke="#334155" stroke-width="2" stroke-linecap="round" />
            <g class="cb-mascot-eye-track" :transform="eyeTrackTransform">
              <circle cx="33.5" cy="40.8" r="4.8" fill="#2563EB" />
              <circle cx="54.5" cy="40.8" r="4.8" fill="#2563EB" />
              <circle cx="32.2" cy="39" r="1.7" fill="#FFFFFF" />
              <circle cx="53.2" cy="39" r="1.7" fill="#FFFFFF" />
              <circle cx="35.3" cy="42.6" r="0.9" fill="#DBEAFE" />
              <circle cx="56.3" cy="42.6" r="0.9" fill="#DBEAFE" />
            </g>
            <path d="M30.5 46 Q28.8 49.2 30.5 50.8 Q32.2 49.2 30.5 46 Z" fill="#38BDF8" class="cb-mascot-tear" />
            <path d="M39 51.8 Q44 48.5 49 51.8" stroke="#2D3342" stroke-width="1.9" fill="none" stroke-linecap="round" />
          </g>

          <!-- 11. COOL (Sleek dark-violet shades + confident smirk) -->
          <g v-else-if="mascot.mood === 'cool'">
            <rect x="25.5" y="34.5" width="16" height="9.8" rx="3" fill="#0F172A" stroke="#7C3AED" stroke-width="1.6" />
            <rect x="46.5" y="34.5" width="16" height="9.8" rx="3" fill="#0F172A" stroke="#7C3AED" stroke-width="1.6" />
            <line x1="41.5" y1="38.5" x2="46.5" y2="38.5" stroke="#7C3AED" stroke-width="2" />
            <line x1="28.5" y1="42" x2="34.5" y2="36.2" stroke="#38BDF8" stroke-width="1.8" opacity="0.9" />
            <line x1="49.5" y1="42" x2="55.5" y2="36.2" stroke="#38BDF8" stroke-width="1.8" opacity="0.9" />
            <path d="M39.5 50.2 Q45 52.5 50.5 48.5" stroke="#2D3342" stroke-width="2" fill="none" stroke-linecap="round" />
          </g>

          <!-- 12 & 13. HAPPY / CELEBRATE (^ ^ joyful arcs + cute cat smile / open laugh) -->
          <g v-else-if="mascot.mood === 'happy' || mascot.mood === 'celebrate'" fill="none" stroke-linecap="round">
            <path
              d="M28 41 Q33.5 34 39 41"
              :stroke="mascot.mood === 'celebrate' ? '#D97706' : '#0F172A'"
              stroke-width="2.7"
            />
            <path
              d="M49 41 Q54.5 34 60 41"
              :stroke="mascot.mood === 'celebrate' ? '#D97706' : '#0F172A'"
              stroke-width="2.7"
            />
            <path
              v-if="mascot.mood === 'celebrate'"
              d="M38 48 Q44 55.5 50 48 Z"
              fill="#FB7185"
              stroke="#2D3342"
              stroke-width="1.5"
            />
            <path v-else d="M38.5 48.8 Q41.3 52 44 49.4 Q46.7 52 49.5 48.8" stroke="#2D3342" stroke-width="2" />
          </g>

          <!-- 14. IDLE (Vivid Anime Cat Eyes with 1.25x Parallax Pupil + Dual Catchlights + Natural Blink + Cute ω Smile) -->
          <g v-else>
            <template v-if="isBlinking">
              <path d="M28 40 Q33.5 42.5 39 40" stroke="#1E293B" stroke-width="2.4" fill="none" stroke-linecap="round" />
              <path d="M49 40 Q54.5 42.5 60 40" stroke="#1E293B" stroke-width="2.4" fill="none" stroke-linecap="round" />
            </template>
            <template v-else>
              <!-- Crisp White Sclera Socket -->
              <ellipse cx="33.5" cy="40" rx="6.6" ry="6.8" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1" />
              <ellipse cx="54.5" cy="40" rx="6.6" ry="6.8" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1" />

              <!-- Outer Deep-Navy + Sky-Blue Anime Iris (tracks cursor up to ±5px) -->
              <g class="cb-mascot-eye-track" :transform="eyeTrackTransform">
                <circle cx="33.5" cy="40" :r="4.7 * pupilScale" fill="#1E293B" />
                <circle cx="54.5" cy="40" :r="4.7 * pupilScale" fill="#1E293B" />
                <path
                  d="M30.1 41.8 A3.8 3.8 0 0 0 36.9 41.8"
                  fill="none"
                  stroke="#38BDF8"
                  stroke-width="2.1"
                  stroke-linecap="round"
                />
                <path
                  d="M51.1 41.8 A3.8 3.8 0 0 0 57.9 41.8"
                  fill="none"
                  stroke="#38BDF8"
                  stroke-width="2.1"
                  stroke-linecap="round"
                />
              </g>

              <!-- Inner Core Pupil + Dual Anime Specular Catchlights (1.25x parallax!) -->
              <g class="cb-mascot-eye-track" :transform="innerPupilTransform">
                <circle cx="33.5" cy="40" :r="2.1 * pupilScale" fill="#020617" />
                <circle cx="54.5" cy="40" :r="2.1 * pupilScale" fill="#020617" />
                <circle cx="31.8" cy="38.1" r="1.65" fill="#FFFFFF" />
                <circle cx="52.8" cy="38.1" r="1.65" fill="#FFFFFF" />
                <circle cx="35.1" cy="41.8" r="0.75" fill="#E0F2FE" />
                <circle cx="56.1" cy="41.8" r="0.75" fill="#E0F2FE" />
              </g>
            </template>
            <!-- Cute Pink Cat Nose + :3 (ω) Smile -->
            <polygon points="44,47.5 42.3,45.8 45.7,45.8" fill="#FB7185" />
            <path d="M39.2 49.4 Q41.6 51.8 44 49.2 Q46.4 51.8 48.8 49.4" stroke="#2D3342" stroke-width="1.7" fill="none" stroke-linecap="round" />
          </g>
        </g>
      </svg>
    </button>
  </div>
</template>
