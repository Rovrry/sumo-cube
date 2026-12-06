<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { BookOpen, EyeOff, Minus, Play, Plus, Shuffle, Sparkles, Square, Timer, X } from 'lucide-vue-next'
import { useI18n } from '@/i18n'
import {
  getMoodMeta,
  MASCOT_MAX_SCALE,
  MASCOT_MIN_SCALE,
  MASCOT_MOOD_CATALOG,
  MASCOT_SCALE_STEP,
  useAiMascotStore,
  type MascotMood
} from '@/stores/aiMascotStore'
import { useSmartCubeStore } from '@/stores/smartCubeStore'
import { useUiStore } from '@/stores/uiStore'

const router = useRouter()
const { isEn } = useI18n()
const mascot = useAiMascotStore()
const smartStore = useSmartCubeStore()
const ui = useUiStore()

const BASE_W = 68
const BASE_H = 74
const EDGE_MARGIN = 14
const IDLE_SLEEP_MS = 45_000

const EYE_TRACKING_MOODS = new Set<MascotMood>(['idle', 'surprised', 'confused', 'angry', 'sad', 'love'])

const posX = ref(0)
const posY = ref(0)
const isDragging = ref(false)
const dragTilt = ref(0)
const isBlinking = ref(false)
const eyeOffsetX = ref(0)
const eyeOffsetY = ref(0)
const pupilScale = ref(1)
const headTiltDeg = ref(0)
const antennaLeanX = ref(0)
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

const scaledW = computed(() => Math.round(BASE_W * mascot.scale))
const scaledH = computed(() => Math.round(BASE_H * mascot.scale))
const scalePercent = computed(() => Math.round(mascot.scale * 100))
const currentMoodMeta = computed(() => getMoodMeta(mascot.mood))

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

const antennaColor = computed(() => {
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
    case 'sleepy':
      return '#94A3B8'
    case 'cool':
      return '#A855F7'
    default:
      return '#22C55E'
  }
})

const eyeTrackTransform = computed(() => `translate(${eyeOffsetX.value} ${eyeOffsetY.value})`)
const innerPupilTransform = computed(
  () => `translate(${Number((eyeOffsetX.value * 1.24).toFixed(2))} ${Number((eyeOffsetY.value * 1.24).toFixed(2))})`
)

// Sync CubeBot thinking state automatically with streaming AI Solve Coach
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

  // Compute vector from pet center to mouse cursor for rich eye + head + antenna tracking
  const cx = posX.value + scaledW.value / 2
  const cy = posY.value + scaledH.value / 2
  const rawDx = e.clientX - cx
  const rawDy = e.clientY - cy
  const distPx = Math.hypot(rawDx, rawDy)

  if (mascot.mood === 'sleepy' && distPx < Math.max(70, scaledW.value * 0.9)) {
    mascot.wakeUpFromSleep()
  }
  resetSleepTimer()

  if (!EYE_TRACKING_MOODS.has(mascot.mood)) {
    eyeOffsetX.value = 0
    eyeOffsetY.value = 0
    pupilScale.value = 1
    headTiltDeg.value = 0
    antennaLeanX.value = 0
    return
  }

  const angle = Math.atan2(rawDy, rawDx)
  // Fast response curve so eyes lock clearly even at short distances
  const reach = Math.min(1, Math.pow(Math.min(1, distPx / 180), 0.72))
  eyeOffsetX.value = Number((Math.cos(angle) * 5.0 * reach).toFixed(2))
  eyeOffsetY.value = Number((Math.sin(angle) * 3.4 * reach).toFixed(2))

  // Dilate pupils slightly as cursor gets closer to CubeBot
  const proximity = Math.max(0, 1 - distPx / 260)
  pupilScale.value = Number((1 + proximity * 0.18).toFixed(2))

  // Subtle head/chassis lean and antenna tracking toward cursor
  const normX = Math.max(-1, Math.min(1, rawDx / 260))
  headTiltDeg.value = Number((normX * 6.5).toFixed(2))
  antennaLeanX.value = Number((normX * 5.2).toFixed(2))
}

function finishDrag(): void {
  if (!isDragging.value) return
  isDragging.value = false
  dragTilt.value = 0
  window.removeEventListener('pointerup', finishDrag)
  window.removeEventListener('pointercancel', finishDrag)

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
  if (e.button !== 0) return
  e.preventDefault()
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

function handleContextMenu(): void {
  // Right-click performs a random emotional expression instead of hiding CubeBot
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
      ? 'CubeBot hidden — re-enable anytime in Settings → Appearance'
      : '已暂时隐藏 AI 魔方小精灵，可随时在「设置 → 语言与外观」重新开启',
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
  window.addEventListener('pointermove', handleWindowPointerMove, { passive: true })
  window.addEventListener('resize', handleResize)
  blinkIntervalId = setInterval(() => {
    if (mascot.mood === 'idle' && !isDragging.value) {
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
  mascot.stopShowcase()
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
            <span>CubeBot AI</span>
            <span
              class="rounded-full px-1.5 py-0.5 text-[10px] font-medium"
              style="background: var(--bg-surface-muted); color: var(--text-secondary)"
            >
              {{ currentMoodMeta.emoji }} {{ isEn ? currentMoodMeta.labelEn : currentMoodMeta.labelZh }}
            </span>
          </div>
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
                :aria-label="isEn ? 'Shrink CubeBot' : '缩小宠物'"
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
                :aria-label="isEn ? 'Enlarge CubeBot' : '放大宠物'"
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
                  mascot.mood === item.id
                    ? { background: 'var(--accent-soft)', color: 'var(--accent)', borderColor: 'var(--accent)' }
                    : { background: 'var(--bg-surface-muted)', color: 'var(--text-secondary)', borderColor: 'transparent' }
                "
                @click="mascot.triggerExpression(item.id, { keepMenu: true })"
              >
                <span class="text-sm leading-none">{{ item.emoji }}</span>
                <span class="mt-0.5 truncate max-w-full">{{ isEn ? item.labelEn : item.labelZh }}</span>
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

    <!-- Draggable, Resizable & Expressive CubeBot Vector Avatar -->
    <button
      type="button"
      data-testid="ai-mascot-avatar"
      :data-mood="mascot.mood"
      :data-scale="mascot.scale.toFixed(1)"
      :aria-label="
        isEn
          ? 'CubeBot AI Pet (Click for tips & expressions, drag freely, scroll wheel to resize, right-click for random expression)'
          : 'CubeBot AI 魔方宠物（左键互动与表情剧场、自由拖拽停驻、滚轮放大缩小、右键随机表情）'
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
            ? `rotate(${headTiltDeg}deg)`
            : undefined
      }"
      @pointerdown="handlePointerDown"
      @wheel.prevent="handleWheelScale"
      @keydown.enter.prevent="handleKeyActivate"
      @keydown.space.prevent="handleKeyActivate"
      @contextmenu.prevent="handleContextMenu"
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 68 74"
        :width="scaledW"
        :height="scaledH"
        class="drop-shadow-md overflow-visible"
      >
        <!-- Soft Ground Shadow -->
        <ellipse cx="34" cy="69" rx="19" ry="3.4" fill="rgba(0,0,0,0.24)" />

        <!-- Mood Side Props / Floating Badges -->
        <!-- Celebrate Confetti -->
        <g v-if="mascot.mood === 'celebrate'">
          <circle cx="8" cy="14" r="2.8" fill="#FACC15" />
          <circle cx="60" cy="12" r="2.6" fill="#22C55E" />
          <rect x="57" y="29" width="4.4" height="4.4" rx="1" fill="#F97316" transform="rotate(22 59 31)" />
          <rect x="5" y="28" width="4.2" height="4.2" rx="1" fill="#3B82F6" transform="rotate(-18 7 30)" />
          <circle cx="14" cy="6" r="2" fill="#EF4444" />
          <circle cx="53" cy="6" r="2" fill="#F472B6" />
        </g>

        <!-- Excited Side Energy Sparks -->
        <g v-else-if="mascot.mood === 'excited'" stroke="#FACC15" stroke-width="2" stroke-linecap="round">
          <line x1="5" y1="22" x2="10" y2="25" />
          <line x1="6" y1="30" x2="11" y2="30" />
          <line x1="63" y1="22" x2="58" y2="25" />
          <line x1="62" y1="30" x2="57" y2="30" />
        </g>

        <!-- Love Floating Heart -->
        <g v-else-if="mascot.mood === 'love'" class="cb-mascot-heartbeat">
          <path
            d="M57 12 C57 9.8 54 9.5 53 11.4 C52 9.5 49 9.8 49 12 C49 14.5 53 17 53 17 C53 17 57 14.5 57 12 Z"
            fill="#F43F5E"
          />
        </g>

        <!-- Surprised Exclamation Mark -->
        <g v-else-if="mascot.mood === 'surprised'">
          <rect x="56" y="8" width="3.2" height="9" rx="1.6" fill="#FACC15" />
          <circle cx="57.6" cy="20.5" r="1.8" fill="#FACC15" />
        </g>

        <!-- Confused Floating Question Mark -->
        <g v-else-if="mascot.mood === 'confused'">
          <text x="53" y="20" fill="#38BDF8" font-size="14" font-weight="800" font-family="sans-serif">?</text>
        </g>

        <!-- Sleepy Animated Zzz -->
        <g v-else-if="mascot.mood === 'sleepy'" class="cb-mascot-zzz">
          <text x="48" y="18" fill="#94A3B8" font-size="10" font-weight="800" font-family="sans-serif">Z</text>
          <text x="55" y="12" fill="#CBD5E1" font-size="7.5" font-weight="800" font-family="sans-serif">z</text>
        </g>

        <!-- Angry Red Vein Mark -->
        <g v-else-if="mascot.mood === 'angry'" stroke="#EF4444" stroke-width="2" fill="none" stroke-linecap="round">
          <path d="M53 11 L56 14 L53 17" />
          <path d="M61 11 L58 14 L61 17" />
        </g>

        <!-- Dizzy Orbiting Stars -->
        <g v-else-if="mascot.mood === 'dizzy'">
          <circle cx="10" cy="15" r="2.2" fill="#FACC15" />
          <circle cx="58" cy="14" r="2.2" fill="#F59E0B" />
          <path d="M16 11 Q34 3 52 11" stroke="#F59E0B" stroke-width="1.4" stroke-dasharray="3 3" fill="none" />
        </g>

        <!-- Cursor-Reactive Sensor Antenna -->
        <line
          x1="34"
          y1="15"
          :x2="34 + antennaLeanX"
          y2="6.5"
          stroke="#64748B"
          stroke-width="2.5"
          stroke-linecap="round"
        />
        <circle
          :cx="34 + antennaLeanX"
          cy="5.5"
          r="3.7"
          :fill="antennaColor"
          stroke="#1E293B"
          stroke-width="1.2"
        />

        <!-- CubeBot Top Crown (Authentic WCA BOY Yellow / Green / Orange / Red Mini Tiles) -->
        <rect x="14" y="14" width="40" height="9.5" rx="4.2" fill="#1E293B" />
        <rect x="17" y="16.2" width="7.4" height="5.2" rx="1.4" fill="#FACC15" />
        <rect x="26" y="16.2" width="7.4" height="5.2" rx="1.4" fill="#22C55E" />
        <rect x="35" y="16.2" width="7.4" height="5.2" rx="1.4" fill="#F97316" />
        <rect x="44" y="16.2" width="7" height="5.2" rx="1.4" fill="#EF4444" />

        <!-- Main Cube Chassis -->
        <rect
          x="11"
          y="21.5"
          width="46"
          height="40"
          rx="11.5"
          fill="#262933"
          stroke="#475569"
          stroke-width="1.6"
        />

        <!-- Side Ear Tiles (WCA Red Left / Orange Right) -->
        <rect x="5.5" y="33" width="5.8" height="15" rx="2.8" fill="#EF4444" stroke="#1E293B" stroke-width="1.2" />
        <rect x="56.7" y="33" width="5.8" height="15" rx="2.8" fill="#F97316" stroke="#1E293B" stroke-width="1.2" />

        <!-- LED Visor Face Screen -->
        <rect x="15.5" y="26.5" width="37" height="26.5" rx="7.5" fill="#0B1220" stroke="#334155" stroke-width="1.3" />

        <!-- ===================== 14 EXPRESSIVE MOOD FACES ===================== -->

        <!-- 1. DIZZY (@ @ spinning spirals) -->
        <g v-if="mascot.mood === 'dizzy'" stroke="#F59E0B" stroke-width="2" fill="none" stroke-linecap="round">
          <g class="cb-mascot-spin">
            <path d="M26 38 m-4.2 0 a4.2 4.2 0 1 0 8.4 0 a3 3 0 1 0 -6 0 a1.6 1.6 0 1 0 3.2 0" />
          </g>
          <g class="cb-mascot-spin">
            <path d="M42 38 m-4.2 0 a4.2 4.2 0 1 0 8.4 0 a3 3 0 1 0 -6 0 a1.6 1.6 0 1 0 3.2 0" />
          </g>
          <path d="M27.5 47.5 Q31 44.5 34 47.5 Q37 50.5 40.5 47.5" stroke="#F59E0B" stroke-width="1.8" />
        </g>

        <!-- 2. SHY (> < + rosy cheeks) -->
        <g v-else-if="mascot.mood === 'shy'">
          <path d="M21 34.5 L27.5 38 L21 41.5" stroke="#F472B6" stroke-width="2.3" fill="none" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M47 34.5 L40.5 38 L47 41.5" stroke="#F472B6" stroke-width="2.3" fill="none" stroke-linecap="round" stroke-linejoin="round" />
          <ellipse cx="21.5" cy="44.5" rx="3.5" ry="1.8" fill="#FB7185" opacity="0.78" />
          <ellipse cx="46.5" cy="44.5" rx="3.5" ry="1.8" fill="#FB7185" opacity="0.78" />
          <path d="M31 46.2 Q34 48.2 37 46.2" stroke="#F8FAFC" stroke-width="1.6" fill="none" stroke-linecap="round" />
        </g>

        <!-- 3. LOVE (Heart eyes tracking cursor + blush) -->
        <g v-else-if="mascot.mood === 'love'">
          <g class="cb-mascot-eye-track" :transform="eyeTrackTransform">
            <path
              d="M29.8 36.2 C29.8 33.8 26.8 33.4 25.8 35.4 C24.8 33.4 21.8 33.8 21.8 36.2 C21.8 39 25.8 41.8 25.8 41.8 C25.8 41.8 29.8 39 29.8 36.2 Z"
              fill="#F43F5E"
            />
            <path
              d="M46.2 36.2 C46.2 33.8 43.2 33.4 42.2 35.4 C41.2 33.4 38.2 33.8 38.2 36.2 C38.2 39 42.2 41.8 42.2 41.8 C42.2 41.8 46.2 39 46.2 36.2 Z"
              fill="#F43F5E"
            />
          </g>
          <ellipse cx="21" cy="44.5" rx="3.2" ry="1.6" fill="#FB7185" opacity="0.7" />
          <ellipse cx="47" cy="44.5" rx="3.2" ry="1.6" fill="#FB7185" opacity="0.7" />
          <path d="M29.5 46 Q34 50 38.5 46" stroke="#F8FAFC" stroke-width="1.9" fill="none" stroke-linecap="round" />
        </g>

        <!-- 4. EXCITED (Golden 4-point star eyes + open laugh) -->
        <g v-else-if="mascot.mood === 'excited'">
          <path d="M25.5 32.5 L27 36.5 L31 38 L27 39.5 L25.5 43.5 L24 39.5 L20 38 L24 36.5 Z" fill="#FACC15" />
          <path d="M42.5 32.5 L44 36.5 L48 38 L44 39.5 L42.5 43.5 L41 39.5 L37 38 L41 36.5 Z" fill="#FACC15" />
          <path d="M28.5 45.5 Q34 51.5 39.5 45.5 Z" fill="#FACC15" />
        </g>

        <!-- 5. SURPRISED (Wide rings + cursor-tracking pupils + O mouth) -->
        <g v-else-if="mascot.mood === 'surprised'">
          <circle cx="25.5" cy="37.5" r="5.1" fill="#0F172A" stroke="#38BDF8" stroke-width="2" />
          <circle cx="42.5" cy="37.5" r="5.1" fill="#0F172A" stroke="#38BDF8" stroke-width="2" />
          <g class="cb-mascot-eye-track" :transform="eyeTrackTransform">
            <circle cx="25.5" cy="37.5" r="2.2" fill="#FFFFFF" />
            <circle cx="42.5" cy="37.5" r="2.2" fill="#FFFFFF" />
          </g>
          <ellipse cx="34" cy="47.2" rx="2.8" ry="3.2" fill="none" stroke="#FACC15" stroke-width="2" />
        </g>

        <!-- 6. THINKING (Cyan scan bars + thinking dots) -->
        <g v-else-if="mascot.mood === 'thinking'">
          <rect x="20.5" y="35.5" width="10" height="4.2" rx="2.1" fill="#38BDF8" />
          <rect x="37.5" y="35.5" width="10" height="4.2" rx="2.1" fill="#38BDF8" />
          <circle cx="28.5" cy="46.5" r="1.5" fill="#38BDF8" />
          <circle cx="34" cy="46.5" r="1.5" fill="#7DD3FC" />
          <circle cx="39.5" cy="46.5" r="1.5" fill="#38BDF8" />
        </g>

        <!-- 7. CONFUSED (Asymmetric brows + cursor-tracking eyes + squiggle mouth) -->
        <g v-else-if="mascot.mood === 'confused'">
          <line x1="20.5" y1="32" x2="29.5" y2="33.8" stroke="#94A3B8" stroke-width="1.8" stroke-linecap="round" />
          <path d="M38 32.5 Q42.5 29.5 47 32.5" stroke="#94A3B8" stroke-width="1.8" fill="none" stroke-linecap="round" />
          <g class="cb-mascot-eye-track" :transform="eyeTrackTransform">
            <circle cx="25.5" cy="38.2" r="3.1" fill="#38BDF8" />
            <circle cx="42.5" cy="38.2" r="4.1" fill="#38BDF8" />
            <circle cx="24.5" cy="37.2" r="1" fill="#FFFFFF" />
            <circle cx="41.2" cy="36.8" r="1.3" fill="#FFFFFF" />
          </g>
          <path d="M29 47 Q32 45 34.5 47 Q37 49 39.5 46.5" stroke="#CBD5E1" stroke-width="1.7" fill="none" stroke-linecap="round" />
        </g>

        <!-- 8. SLEEPY (Droopy closed arcs + calm mouth) -->
        <g v-else-if="mascot.mood === 'sleepy'" fill="none" stroke-linecap="round">
          <path d="M21 38 Q25.5 41.5 30 38" stroke="#94A3B8" stroke-width="2.2" />
          <path d="M38 38 Q42.5 41.5 47 38" stroke="#94A3B8" stroke-width="2.2" />
          <ellipse cx="34" cy="46.8" rx="2.4" ry="1.8" stroke="#64748B" stroke-width="1.5" />
        </g>

        <!-- 9. ANGRY (Slanted crimson brows + fiery cursor-tracking eyes + frown) -->
        <g v-else-if="mascot.mood === 'angry'">
          <g class="cb-mascot-eye-track" :transform="eyeTrackTransform">
            <circle cx="25.5" cy="39" r="3.6" fill="#EF4444" />
            <circle cx="42.5" cy="39" r="3.6" fill="#EF4444" />
            <circle cx="25.5" cy="39" r="1.5" fill="#FEF08A" />
            <circle cx="42.5" cy="39" r="1.5" fill="#FEF08A" />
          </g>
          <line x1="20" y1="32.5" x2="30" y2="36.2" stroke="#FCA5A5" stroke-width="2.4" stroke-linecap="round" />
          <line x1="48" y1="32.5" x2="38" y2="36.2" stroke="#FCA5A5" stroke-width="2.4" stroke-linecap="round" />
          <path d="M28.5 48.2 Q34 44.5 39.5 48.2" stroke="#FCA5A5" stroke-width="2" fill="none" stroke-linecap="round" />
        </g>

        <!-- 10. SAD (Worried brows + watery cursor-tracking eyes + animated tear) -->
        <g v-else-if="mascot.mood === 'sad'">
          <line x1="20.5" y1="34.5" x2="29" y2="31.8" stroke="#93C5FD" stroke-width="1.8" stroke-linecap="round" />
          <line x1="47.5" y1="34.5" x2="39" y2="31.8" stroke="#93C5FD" stroke-width="1.8" stroke-linecap="round" />
          <g class="cb-mascot-eye-track" :transform="eyeTrackTransform">
            <circle cx="25.5" cy="38.5" r="3.8" fill="#60A5FA" />
            <circle cx="42.5" cy="38.5" r="3.8" fill="#60A5FA" />
            <circle cx="24.2" cy="37" r="1.4" fill="#FFFFFF" />
            <circle cx="41.2" cy="37" r="1.4" fill="#FFFFFF" />
          </g>
          <path d="M23.5 43.2 Q22 45.8 23.5 47 Q25 45.8 23.5 43.2 Z" fill="#38BDF8" class="cb-mascot-tear" />
          <path d="M29.5 48 Q34 45.2 38.5 48" stroke="#93C5FD" stroke-width="1.8" fill="none" stroke-linecap="round" />
        </g>

        <!-- 11. COOL (Reflective dark shades + confident smirk) -->
        <g v-else-if="mascot.mood === 'cool'">
          <rect x="19" y="33" width="13.5" height="8.5" rx="2.6" fill="#020617" stroke="#A855F7" stroke-width="1.4" />
          <rect x="35.5" y="33" width="13.5" height="8.5" rx="2.6" fill="#020617" stroke="#A855F7" stroke-width="1.4" />
          <line x1="32.5" y1="36.5" x2="35.5" y2="36.5" stroke="#A855F7" stroke-width="1.8" />
          <line x1="21.5" y1="39.5" x2="26.5" y2="34.5" stroke="#38BDF8" stroke-width="1.5" opacity="0.85" />
          <line x1="38" y1="39.5" x2="43" y2="34.5" stroke="#38BDF8" stroke-width="1.5" opacity="0.85" />
          <path d="M29.5 46.5 Q35 48.5 40 45" stroke="#F8FAFC" stroke-width="1.9" fill="none" stroke-linecap="round" />
        </g>

        <!-- 12 & 13. HAPPY / CELEBRATE (^ ^ arcs + smile / open laugh) -->
        <g v-else-if="mascot.mood === 'happy' || mascot.mood === 'celebrate'" fill="none" stroke-linecap="round">
          <path d="M21 39 Q25.5 33 30 39" :stroke="mascot.mood === 'celebrate' ? '#FACC15' : '#34D399'" stroke-width="2.6" />
          <path d="M38 39 Q42.5 33 47 39" :stroke="mascot.mood === 'celebrate' ? '#FACC15' : '#34D399'" stroke-width="2.6" />
          <ellipse cx="20.5" cy="43.8" rx="2.8" ry="1.4" fill="#FB7185" opacity="0.45" />
          <ellipse cx="47.5" cy="43.8" rx="2.8" ry="1.4" fill="#FB7185" opacity="0.45" />
          <path
            v-if="mascot.mood === 'celebrate'"
            d="M28.5 44.5 Q34 50.8 39.5 44.5 Z"
            fill="#FACC15"
            stroke="none"
          />
          <path v-else d="M29 45 Q34 49 39 45" stroke="#F8FAFC" stroke-width="2" />
        </g>

        <!-- 14. IDLE (Enhanced Double-Layer Parallax Cursor-Tracking Eyes + Natural Blink) -->
        <g v-else>
          <template v-if="isBlinking">
            <line x1="21" y1="38" x2="30" y2="38" stroke="#38BDF8" stroke-width="2.4" stroke-linecap="round" />
            <line x1="38" y1="38" x2="47" y2="38" stroke="#38BDF8" stroke-width="2.4" stroke-linecap="round" />
          </template>
          <template v-else>
            <!-- Soft Eyeball Socket Glow -->
            <ellipse cx="25.5" cy="38" rx="6" ry="6.2" fill="#0EA5E9" opacity="0.16" />
            <ellipse cx="42.5" cy="38" rx="6" ry="6.2" fill="#0EA5E9" opacity="0.16" />

            <!-- Outer Iris Layer (tracks mouse up to ±5px) -->
            <g class="cb-mascot-eye-track" :transform="eyeTrackTransform">
              <circle cx="25.5" cy="38" :r="4.3 * pupilScale" fill="#38BDF8" />
              <circle cx="42.5" cy="38" :r="4.3 * pupilScale" fill="#38BDF8" />
            </g>

            <!-- Inner Deep Pupil + Dual Specular Catchlights (1.24x parallax for vivid 3D eye depth!) -->
            <g class="cb-mascot-eye-track" :transform="innerPupilTransform">
              <circle cx="25.5" cy="38" :r="2.0 * pupilScale" fill="#082F49" />
              <circle cx="42.5" cy="38" :r="2.0 * pupilScale" fill="#082F49" />
              <circle cx="24.1" cy="36.4" r="1.4" fill="#FFFFFF" />
              <circle cx="41.1" cy="36.4" r="1.4" fill="#FFFFFF" />
              <circle cx="26.9" cy="39.4" r="0.6" fill="#E0F2FE" />
              <circle cx="43.9" cy="39.4" r="0.6" fill="#E0F2FE" />
            </g>
          </template>
          <path d="M30 46.2 Q34 48.5 38 46.2" stroke="#94A3B8" stroke-width="1.7" fill="none" stroke-linecap="round" />
        </g>

        <!-- Bottom WCA Color Accent Trim (Blue + White) -->
        <rect x="21.5" y="55.5" width="11.5" height="3.4" rx="1.7" fill="#3B82F6" />
        <rect x="35" y="55.5" width="11.5" height="3.4" rx="1.7" fill="#F8FAFC" />
      </svg>
    </button>
  </div>
</template>
