<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { BookOpen, EyeOff, Sparkles, Timer, X } from 'lucide-vue-next'
import { useI18n } from '@/i18n'
import { useAiMascotStore } from '@/stores/aiMascotStore'
import { useSmartCubeStore } from '@/stores/smartCubeStore'
import { useUiStore } from '@/stores/uiStore'

const router = useRouter()
const { isEn } = useI18n()
const mascot = useAiMascotStore()
const smartStore = useSmartCubeStore()
const ui = useUiStore()

const MASCOT_W = 64
const MASCOT_H = 70
const EDGE_MARGIN = 18

const posX = ref(0)
const posY = ref(0)
const isDragging = ref(false)
const dragTilt = ref(0)
const isBlinking = ref(false)
const eyeOffsetX = ref(0)
const eyeOffsetY = ref(0)

let pointerStartX = 0
let pointerStartY = 0
let dragOriginX = 0
let dragOriginY = 0
let lastMoveX = 0
let didMoveSignificantly = false
let dizzyTriggeredThisDrag = false
let blinkIntervalId: ReturnType<typeof setInterval> | null = null
let blinkResetTimer: ReturnType<typeof setTimeout> | null = null

function viewportBounds() {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800
  return {
    minX: EDGE_MARGIN,
    maxX: Math.max(EDGE_MARGIN, vw - MASCOT_W - EDGE_MARGIN),
    minY: EDGE_MARGIN,
    maxY: Math.max(EDGE_MARGIN, vh - MASCOT_H - EDGE_MARGIN),
    vw,
    vh
  }
}

function clampToViewport(x: number, y: number): { x: number; y: number } {
  const b = viewportBounds()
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

const isOnRightHalf = computed(() => {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
  return posX.value + MASCOT_W / 2 >= vw / 2
})

const isNearTop = computed(() => posY.value < 180)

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
    dragTilt.value = Math.max(-22, Math.min(22, Math.round(vx * 1.4)))

    if (didMoveSignificantly && !dizzyTriggeredThisDrag && (Math.abs(vx) > 9 || Math.hypot(dx, dy) > 36)) {
      dizzyTriggeredThisDrag = true
      mascot.triggerDragDizzy()
    }
    return
  }

  // Gentle cursor eye-tracking when idle
  if (!mascot.visible || mascot.mood !== 'idle') {
    eyeOffsetX.value = 0
    eyeOffsetY.value = 0
    return
  }
  const cx = posX.value + MASCOT_W / 2
  const cy = posY.value + MASCOT_H / 2
  const angle = Math.atan2(e.clientY - cy, e.clientX - cx)
  const dist = Math.min(1, Math.hypot(e.clientX - cx, e.clientY - cy) / 220)
  eyeOffsetX.value = Number((Math.cos(angle) * 2.4 * dist).toFixed(2))
  eyeOffsetY.value = Number((Math.sin(angle) * 1.8 * dist).toFixed(2))
}

function finishDrag(): void {
  if (!isDragging.value) return
  isDragging.value = false
  dragTilt.value = 0
  window.removeEventListener('pointerup', finishDrag)
  window.removeEventListener('pointercancel', finishDrag)

  if (!didMoveSignificantly) {
    mascot.triggerClickReaction()
    return
  }

  // Snap smoothly to nearest left or right viewport edge
  const b = viewportBounds()
  const snapX = posX.value + MASCOT_W / 2 < b.vw / 2 ? b.minX : b.maxX
  const snapped = clampToViewport(snapX, posY.value)
  posX.value = snapped.x
  posY.value = snapped.y
  mascot.setPosition(snapped)
  mascot.triggerDragLanded()
}

function handlePointerDown(e: PointerEvent): void {
  if (e.button !== 0) return
  e.preventDefault()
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

function handleKeyActivate(): void {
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
  window.addEventListener('pointermove', handleWindowPointerMove, { passive: true })
  window.addEventListener('resize', handleResize)
  blinkIntervalId = setInterval(() => {
    if (mascot.mood === 'idle' && !isDragging.value) {
      isBlinking.value = true
      blinkResetTimer = setTimeout(() => {
        isBlinking.value = false
      }, 145)
    }
  }, 4200)
})

onBeforeUnmount(() => {
  window.removeEventListener('pointermove', handleWindowPointerMove)
  window.removeEventListener('pointerup', finishDrag)
  window.removeEventListener('pointercancel', finishDrag)
  window.removeEventListener('resize', handleResize)
  if (blinkIntervalId !== null) clearInterval(blinkIntervalId)
  if (blinkResetTimer !== null) clearTimeout(blinkResetTimer)
})
</script>

<template>
  <div
    v-if="mascot.visible"
    data-testid="ai-mascot-root"
    class="fixed z-40 select-none"
    :class="isDragging ? '' : 'transition-[left,top] duration-200 ease-out'"
    :style="{ left: `${posX}px`, top: `${posY}px` }"
  >
    <!-- Speech Bubble & Quick Action Popover -->
    <Transition name="cb-modal">
      <div
        v-if="mascot.bubbleText || mascot.menuOpen"
        data-testid="mascot-popover"
        class="cb-glass-modal absolute w-64 rounded-2xl p-3 text-xs"
        :class="[
          isOnRightHalf ? 'right-0' : 'left-0',
          isNearTop ? 'top-[76px]' : 'bottom-[76px]'
        ]"
      >
        <div class="flex items-start justify-between gap-2">
          <div class="flex items-center gap-1.5 font-semibold" style="color: var(--accent)">
            <Sparkles class="h-3.5 w-3.5 shrink-0" />
            <span>CubeBot AI</span>
          </div>
          <button
            type="button"
            :aria-label="isEn ? 'Close assistant bubble' : '关闭提示气泡'"
            class="flex h-5 w-5 items-center justify-center rounded-md hover:bg-[var(--bg-hover)]"
            style="color: var(--text-muted)"
            @click="mascot.closeMenu()"
          >
            <X class="h-3 w-3" />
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

        <!-- Quick Navigation & Hide Actions -->
        <div v-if="mascot.menuOpen" class="mt-2.5 flex flex-wrap gap-1.5 border-t pt-2.5" style="border-color: var(--border-subtle)">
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
      </div>
    </Transition>

    <!-- Draggable & Clickable CubeBot Vector Avatar -->
    <button
      type="button"
      data-testid="ai-mascot-avatar"
      :data-mood="mascot.mood"
      :aria-label="isEn ? 'CubeBot AI Assistant (Click for tips, drag to move, right-click to hide)' : 'CubeBot AI 魔方小精灵（点击互动、拖动移动、右键隐藏）'"
      :title="isEn ? 'Click for tips · Drag to move · Right-click to hide' : '点击互动 · 拖动贴边 · 右键隐藏'"
      class="cb-mascot-btn group relative flex h-[70px] w-[64px] items-center justify-center rounded-2xl outline-none"
      :class="[
        isDragging ? 'cursor-grabbing scale-105' : 'cursor-grab hover:scale-105',
        mascot.mood === 'celebrate' ? 'cb-mascot-bounce' : mascot.mood === 'idle' && !isDragging ? 'cb-mascot-float' : ''
      ]"
      :style="{
        transform: isDragging ? `rotate(${dragTilt}deg) scale(1.06)` : undefined
      }"
      @pointerdown="handlePointerDown"
      @keydown.enter.prevent="handleKeyActivate"
      @keydown.space.prevent="handleKeyActivate"
      @contextmenu.prevent="handleQuickHide"
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 64 70"
        width="64"
        height="70"
        class="drop-shadow-md"
      >
        <!-- Soft Ground Shadow -->
        <ellipse cx="32" cy="65" rx="18" ry="3.2" fill="rgba(0,0,0,0.22)" />

        <!-- Celebratory Sparkles -->
        <g v-if="mascot.mood === 'celebrate'">
          <circle cx="9" cy="14" r="2.6" fill="#FACC15" />
          <circle cx="56" cy="12" r="2.4" fill="#22C55E" />
          <circle cx="57" cy="30" r="2" fill="#F97316" />
          <circle cx="7" cy="29" r="2" fill="#3B82F6" />
        </g>

        <!-- Sensor Antenna -->
        <line x1="32" y1="6" x2="32" y2="14" stroke="#64748B" stroke-width="2.4" stroke-linecap="round" />
        <circle
          cx="32"
          cy="5"
          r="3.4"
          :fill="mascot.mood === 'thinking' ? '#38BDF8' : mascot.mood === 'celebrate' ? '#FACC15' : '#22C55E'"
          stroke="#1E293B"
          stroke-width="1.2"
        />

        <!-- CubeBot Top Crown (Authentic WCA BOY Yellow / Green / Orange / Red Mini Tiles) -->
        <rect x="13" y="13" width="38" height="9" rx="4" fill="#1E293B" />
        <rect x="16" y="15" width="7" height="5" rx="1.4" fill="#FACC15" />
        <rect x="24.5" y="15" width="7" height="5" rx="1.4" fill="#22C55E" />
        <rect x="33" y="15" width="7" height="5" rx="1.4" fill="#F97316" />
        <rect x="41.5" y="15" width="6.5" height="5" rx="1.4" fill="#EF4444" />

        <!-- Main Cube Chassis -->
        <rect
          x="10"
          y="20"
          width="44"
          height="38"
          rx="11"
          fill="#262933"
          stroke="#475569"
          stroke-width="1.6"
        />

        <!-- Side Ear Tiles (WCA Red Left / Orange Right) -->
        <rect x="5" y="31" width="5.5" height="14" rx="2.6" fill="#EF4444" stroke="#1E293B" stroke-width="1.2" />
        <rect x="53.5" y="31" width="5.5" height="14" rx="2.6" fill="#F97316" stroke="#1E293B" stroke-width="1.2" />

        <!-- LED Visor Face Screen -->
        <rect x="15" y="25" width="34" height="24" rx="7" fill="#0F172A" stroke="#334155" stroke-width="1.2" />

        <!-- Eyes & Expressions by Mood -->
        <!-- Dizzy Eyes (@ @) -->
        <g v-if="mascot.mood === 'dizzy'" stroke="#F59E0B" stroke-width="2" fill="none" stroke-linecap="round">
          <circle cx="25" cy="36" r="4.2" />
          <circle cx="25" cy="36" r="1.4" fill="#F59E0B" />
          <circle cx="39" cy="36" r="4.2" />
          <circle cx="39" cy="36" r="1.4" fill="#F59E0B" />
          <path d="M27 44 Q32 41 37 44" stroke="#F59E0B" stroke-width="1.8" />
        </g>

        <!-- Shy / Poked Eyes (> < + rosy cheeks) -->
        <g v-else-if="mascot.mood === 'shy'">
          <path d="M21 33 L27 36.5 L21 40" stroke="#F472B6" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M43 33 L37 36.5 L43 40" stroke="#F472B6" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round" />
          <ellipse cx="20.5" cy="42.5" rx="3" ry="1.6" fill="#FB7185" opacity="0.7" />
          <ellipse cx="43.5" cy="42.5" rx="3" ry="1.6" fill="#FB7185" opacity="0.7" />
          <path d="M29 43.5 Q32 45.5 35 43.5" stroke="#F8FAFC" stroke-width="1.6" fill="none" stroke-linecap="round" />
        </g>

        <!-- Thinking Eyes (Pulsing Cyan Scan Bars) -->
        <g v-else-if="mascot.mood === 'thinking'">
          <rect x="20.5" y="34" width="9" height="4" rx="2" fill="#38BDF8" />
          <rect x="34.5" y="34" width="9" height="4" rx="2" fill="#38BDF8" />
          <circle cx="27" cy="43.5" r="1.4" fill="#38BDF8" />
          <circle cx="32" cy="43.5" r="1.4" fill="#38BDF8" />
          <circle cx="37" cy="43.5" r="1.4" fill="#38BDF8" />
        </g>

        <!-- Happy / Celebrate Eyes (^ ^) -->
        <g v-else-if="mascot.mood === 'happy' || mascot.mood === 'celebrate'" fill="none" stroke-linecap="round">
          <path d="M21 37.5 Q25 32 29 37.5" :stroke="mascot.mood === 'celebrate' ? '#FACC15' : '#34D399'" stroke-width="2.4" />
          <path d="M35 37.5 Q39 32 43 37.5" :stroke="mascot.mood === 'celebrate' ? '#FACC15' : '#34D399'" stroke-width="2.4" />
          <path d="M27.5 42.5 Q32 46.5 36.5 42.5" stroke="#F8FAFC" stroke-width="1.8" />
        </g>

        <!-- Idle Expressive Cursor-Tracking Eyes (with natural blink) -->
        <g v-else>
          <template v-if="isBlinking">
            <line x1="21" y1="36.5" x2="29" y2="36.5" stroke="#38BDF8" stroke-width="2.2" stroke-linecap="round" />
            <line x1="35" y1="36.5" x2="43" y2="36.5" stroke="#38BDF8" stroke-width="2.2" stroke-linecap="round" />
          </template>
          <template v-else>
            <circle :cx="25 + eyeOffsetX" :cy="36 + eyeOffsetY" r="3.6" fill="#38BDF8" />
            <circle :cx="23.8 + eyeOffsetX" :cy="34.8 + eyeOffsetY" r="1.2" fill="#FFFFFF" />
            <circle :cx="39 + eyeOffsetX" :cy="36 + eyeOffsetY" r="3.6" fill="#38BDF8" />
            <circle :cx="37.8 + eyeOffsetX" :cy="34.8 + eyeOffsetY" r="1.2" fill="#FFFFFF" />
          </template>
          <path d="M29 43 Q32 45 35 43" stroke="#94A3B8" stroke-width="1.6" fill="none" stroke-linecap="round" />
        </g>

        <!-- Bottom WCA Color Accent Trim (Blue + White) -->
        <rect x="20" y="52.5" width="11" height="3.2" rx="1.6" fill="#3B82F6" />
        <rect x="33" y="52.5" width="11" height="3.2" rx="1.6" fill="#F8FAFC" />
      </svg>
    </button>
  </div>
</template>
