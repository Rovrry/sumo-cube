<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { triggerMobileHaptic, useViewportLayout } from '@/utils/mobileEnv'
import type { AppLocale } from '@/types/domain'

const props = withDefaults(
  defineProps<{
    locale: AppLocale
    size?: 'sm' | 'md' | 'lg'
    testId?: string
    ariaLabel?: string
    title?: string
    /** When true (e.g. Settings hero switch), exposes separate zh-CN / en-US slot testids */
    exposeSlotTestIds?: boolean
  }>(),
  {
    size: 'sm',
    testId: undefined,
    ariaLabel: undefined,
    title: undefined,
    exposeSlotTestIds: false
  }
)

const emit = defineEmits<{
  toggle: []
  select: [locale: AppLocale]
}>()

const { isAndroidTouchMode } = useViewportLayout()

const hopDir = ref<'to-en' | 'to-zh' | null>(null)
const hopSeq = ref(0)
let hopTimer: ReturnType<typeof setTimeout> | null = null

function triggerHop(dir: 'to-en' | 'to-zh') {
  hopDir.value = dir
  hopSeq.value++
  if (hopTimer) clearTimeout(hopTimer)
  hopTimer = setTimeout(() => {
    hopDir.value = null
    hopTimer = null
  }, 500)
}

watch(
  () => props.locale,
  (next, prev) => {
    if (!prev || next === prev) return
    triggerHop(next === 'en-US' ? 'to-en' : 'to-zh')
  }
)

function handleRootClick() {
  if (isAndroidTouchMode.value) {
    void triggerMobileHaptic('light')
  }
  const next: AppLocale = props.locale === 'zh-CN' ? 'en-US' : 'zh-CN'
  emit('select', next)
  emit('toggle')
}

function handleSlotClick(target: AppLocale) {
  if (isAndroidTouchMode.value) {
    void triggerMobileHaptic('light')
  }
  if (target !== props.locale) {
    emit('select', target)
    emit('toggle')
  }
}

onBeforeUnmount(() => {
  if (hopTimer) {
    clearTimeout(hopTimer)
    hopTimer = null
  }
})
</script>

<template>
  <!-- Hero Dual-Slot Mode (Settings Card) -->
  <div
    v-if="exposeSlotTestIds"
    :data-testid="testId"
    :data-locale="locale"
    role="radiogroup"
    aria-orientation="horizontal"
    :aria-label="ariaLabel || 'Language'"
    class="cb-keycap-toggle relative inline-flex shrink-0 select-none items-center"
    :class="[`cb-kt--${size}`, locale === 'en-US' ? 'is-en' : 'is-zh']"
  >
    <div class="cb-keycap-track relative flex h-full w-full items-center">
      <!-- Recessed Base Slots (Clickable directly) -->
      <button
        type="button"
        role="radio"
        :aria-checked="locale === 'zh-CN'"
        data-testid="locale-zh-CN"
        class="cb-keycap-slot relative z-10 flex h-full w-1/2 cursor-pointer items-center justify-center border-0 bg-transparent p-0"
        @click="handleSlotClick('zh-CN')"
      >
        <span class="cb-keycap-slot-label">中</span>
      </button>
      <button
        type="button"
        role="radio"
        :aria-checked="locale === 'en-US'"
        data-testid="locale-en-US"
        class="cb-keycap-slot relative z-10 flex h-full w-1/2 cursor-pointer items-center justify-center border-0 bg-transparent p-0"
        @click="handleSlotClick('en-US')"
      >
        <span class="cb-keycap-slot-label">EN</span>
      </button>

      <!-- Dynamic Ground Shadow underneath leaping 3D Keycap -->
      <span
        aria-hidden="true"
        class="cb-keycap-shadow pointer-events-none"
        :class="[
          locale === 'en-US' ? 'is-right' : 'is-left',
          hopDir === 'to-en' ? 'is-hop-right' : hopDir === 'to-zh' ? 'is-hop-left' : ''
        ]"
        :key="`sh-${hopSeq}`"
      />

      <!-- Physical 3D Matte Keycap Block (Double-sided ONLY during active 3D hop so 2D theme-sweep snapshots never paint the hidden back face) -->
      <span
        aria-hidden="true"
        class="cb-keycap-stage pointer-events-none"
      >
        <span
          class="cb-keycap-block"
          :class="[
            locale === 'en-US' ? 'is-right' : 'is-left',
            hopDir === 'to-en' ? 'is-hop-right' : hopDir === 'to-zh' ? 'is-hop-left' : ''
          ]"
          :key="`kc-${hopSeq}`"
        >
          <template v-if="hopDir !== null">
            <span class="cb-keycap-face cb-keycap-face--front">中</span>
            <span class="cb-keycap-face cb-keycap-face--back">EN</span>
          </template>
          <span v-else class="cb-keycap-face">{{ locale === 'en-US' ? 'EN' : '中' }}</span>
        </span>
      </span>
    </div>
  </div>

  <!-- Compact Single-Button Toggle Mode (Desktop Sidebar & Mobile Header) -->
  <button
    v-else
    type="button"
    role="switch"
    :aria-checked="locale === 'en-US'"
    :data-testid="testId"
    :data-locale="locale"
    :aria-label="ariaLabel"
    :title="title"
    class="cb-keycap-toggle relative inline-flex shrink-0 cursor-pointer select-none items-center border-0 bg-transparent p-0 outline-none"
    :class="[`cb-kt--${size}`, locale === 'en-US' ? 'is-en' : 'is-zh']"
    @click="handleRootClick"
  >
    <span class="cb-keycap-track relative flex h-full w-full items-center">
      <span class="cb-keycap-slot relative z-10 flex h-full w-1/2 items-center justify-center">
        <span class="cb-keycap-slot-label">中</span>
      </span>
      <span class="cb-keycap-slot relative z-10 flex h-full w-1/2 items-center justify-center">
        <span class="cb-keycap-slot-label">EN</span>
      </span>

      <span
        aria-hidden="true"
        class="cb-keycap-shadow pointer-events-none"
        :class="[
          locale === 'en-US' ? 'is-right' : 'is-left',
          hopDir === 'to-en' ? 'is-hop-right' : hopDir === 'to-zh' ? 'is-hop-left' : ''
        ]"
        :key="`sh-b-${hopSeq}`"
      />

      <span aria-hidden="true" class="cb-keycap-stage pointer-events-none">
        <span
          class="cb-keycap-block"
          :class="[
            locale === 'en-US' ? 'is-right' : 'is-left',
            hopDir === 'to-en' ? 'is-hop-right' : hopDir === 'to-zh' ? 'is-hop-left' : ''
          ]"
          :key="`kc-b-${hopSeq}`"
        >
          <template v-if="hopDir !== null">
            <span class="cb-keycap-face cb-keycap-face--front">中</span>
            <span class="cb-keycap-face cb-keycap-face--back">EN</span>
          </template>
          <span v-else class="cb-keycap-face">{{ locale === 'en-US' ? 'EN' : '中' }}</span>
        </span>
      </span>
    </span>
  </button>
</template>

<style scoped>
.cb-keycap-toggle {
  overflow: visible;
  vertical-align: middle;
}

.cb-kt--sm {
  --kt-w: 48px;
  --kt-h: 26px;
  --kt-pad: 2.5px;
  --kt-cap-w: 22px;
  --kt-cap-h: 21px;
  --kt-travel: 21px;
  --kt-jump: -10px;
  --kt-font: 10px;
  --kt-radius: 10px;
  --kt-cap-radius: 7.5px;
  width: var(--kt-w);
  height: var(--kt-h);
}

.cb-kt--md {
  --kt-w: 58px;
  --kt-h: 30px;
  --kt-pad: 2.5px;
  --kt-cap-w: 27px;
  --kt-cap-h: 25px;
  --kt-travel: 26px;
  --kt-jump: -13px;
  --kt-font: 11px;
  --kt-radius: 12px;
  --kt-cap-radius: 9px;
  width: var(--kt-w);
  height: var(--kt-h);
}

.cb-kt--lg {
  --kt-w: 128px;
  --kt-h: 62px;
  --kt-pad: 5px;
  --kt-cap-w: 59px;
  --kt-cap-h: 52px;
  --kt-travel: 59px;
  --kt-jump: -28px;
  --kt-font: 22px;
  --kt-radius: 21px;
  --kt-cap-radius: 16px;
  width: var(--kt-w);
  height: var(--kt-h);
}

/* Soft-Molded Pill Track Base (Dark obsidian well + Light alabaster ceramic pill) */
.cb-keycap-track {
  border-radius: var(--kt-radius);
  overflow: visible;
  background: linear-gradient(180deg, #1f232d 0%, #161922 72%, #10121a 100%);
  border: 1px solid rgba(255, 255, 255, 0.14);
  box-shadow:
    inset 0 1.5px 2.5px rgba(0, 0, 0, 0.52),
    inset 0 -1px 1.5px rgba(255, 255, 255, 0.08),
    0 4px 12px -4px rgba(0, 0, 0, 0.56);
  transition: background 220ms ease, border-color 220ms ease, box-shadow 220ms ease;
}

:global(html[data-theme-mode='light'] .cb-keycap-toggle .cb-keycap-track) {
  background: linear-gradient(180deg, #f3f5f9 0%, #e7ebf2 70%, #d8dee9 100%);
  border: 1px solid rgba(15, 23, 42, 0.12);
  box-shadow:
    inset 0 2px 3px rgba(15, 23, 42, 0.09),
    inset 0 -1.5px 2px rgba(255, 255, 255, 0.94),
    0 4px 12px -4px rgba(15, 23, 42, 0.18);
}

.cb-keycap-slot-label {
  font-family: var(--cb-font-sans, system-ui, sans-serif);
  font-size: var(--kt-font);
  font-weight: 800;
  line-height: 1;
  letter-spacing: -0.02em;
  color: rgba(226, 232, 240, 0.68);
  transition: color 200ms ease, opacity 160ms ease;
}

:global(html[data-theme-mode='light'] .cb-keycap-toggle .cb-keycap-slot-label) {
  color: #475569;
}

/* 3D Perspective Stage holding the leaping Keycap */
.cb-keycap-stage {
  position: absolute;
  inset: 0;
  z-index: 20;
  perspective: 360px;
  overflow: visible;
}

/* Dynamic Ground Shadow on Track */
.cb-keycap-shadow {
  position: absolute;
  left: var(--kt-pad);
  top: calc(var(--kt-pad) + 2px);
  z-index: 15;
  width: var(--kt-cap-w);
  height: var(--kt-cap-h);
  border-radius: var(--kt-cap-radius);
  background: rgba(0, 0, 0, 0.36);
  filter: blur(3px);
  opacity: 0.45;
  transform: translate3d(0, 0, 0) scale(0.95);
  will-change: transform, opacity, filter;
}

.cb-keycap-shadow.is-right {
  transform: translate3d(var(--kt-travel), 0, 0) scale(0.95);
}

.cb-keycap-shadow.is-hop-right {
  animation: cb-kt-shadow-right 480ms cubic-bezier(0.32, 0.72, 0.22, 1) forwards;
}

.cb-keycap-shadow.is-hop-left {
  animation: cb-kt-shadow-left 480ms cubic-bezier(0.32, 0.72, 0.22, 1) forwards;
}

/* Physical 3D Matte Keycap Block (Pure 2D at rest; Double-Sided 3D during active hop) */
.cb-keycap-block {
  position: absolute;
  left: var(--kt-pad);
  top: var(--kt-pad);
  width: var(--kt-cap-w);
  height: var(--kt-cap-h);
  transform-style: preserve-3d;
  will-change: transform;
  transform: translate3d(0, 0, 0);
}

.cb-keycap-block.is-right {
  transform: translate3d(var(--kt-travel), 0, 0);
}

.cb-keycap-block.is-hop-right {
  animation: cb-kt-hop-right 480ms cubic-bezier(0.32, 0.72, 0.2, 1) forwards;
}

.cb-keycap-block.is-hop-left {
  animation: cb-kt-hop-left 480ms cubic-bezier(0.32, 0.72, 0.2, 1) forwards;
}

.cb-keycap-face {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--kt-cap-radius);
  backface-visibility: hidden;
  -webkit-backface-visibility: hidden;
  font-family: var(--cb-font-sans, system-ui, sans-serif);
  font-size: var(--kt-font);
  font-weight: 800;
  line-height: 1;
  letter-spacing: -0.02em;
  /* Dark mode: Ceramic ivory sculptural keycap with crisp obsidian ink */
  color: #14171f;
  background: linear-gradient(175deg, #ffffff 0%, #eef2f7 62%, #d7dfec 100%);
  border: 1px solid rgba(255, 255, 255, 0.92);
  box-shadow:
    inset 0 1.5px 1.5px rgba(255, 255, 255, 0.98),
    inset 0 -2.5px 3px rgba(15, 23, 42, 0.2),
    0 3px 8px -2px rgba(0, 0, 0, 0.48);
  transition: background 220ms ease, color 200ms ease, border-color 220ms ease, box-shadow 220ms ease;
}

:global(html[data-theme-mode='light'] .cb-keycap-toggle .cb-keycap-face) {
  /* Light mode: Iconic matte charcoal 3D keycap with luminous white glyph */
  color: #ffffff;
  background: linear-gradient(175deg, #3f4552 0%, #262a34 62%, #171a21 100%);
  border: 1px solid rgba(255, 255, 255, 0.18);
  box-shadow:
    inset 0 1.5px 1.5px rgba(255, 255, 255, 0.26),
    inset 0 -2.5px 4px rgba(0, 0, 0, 0.58),
    0 4px 10px -2px rgba(15, 23, 42, 0.36);
}

.cb-keycap-face--front {
  transform: rotateY(0deg) translateZ(1px);
}

.cb-keycap-face--back {
  transform: rotateY(180deg) translateZ(1px);
}

/* Hover subtle lift */
.cb-keycap-toggle:hover .cb-keycap-block:not(.is-hop-right):not(.is-hop-left).is-left {
  transform: translate3d(0, -1px, 0);
  transition: transform 140ms ease;
}

.cb-keycap-toggle:hover .cb-keycap-block:not(.is-hop-right):not(.is-hop-left).is-right {
  transform: translate3d(var(--kt-travel), -1px, 0);
  transition: transform 140ms ease;
}

/* Signature 3D Leap-Tilt-Flip Arc: Left (中) -> Right (EN) */
@keyframes cb-kt-hop-right {
  0% {
    transform: translate3d(0, 0, 0) rotateY(0deg) rotateZ(0deg) scale(1);
  }
  14% {
    transform: translate3d(0, 1.5px, 0) rotateY(8deg) rotateZ(-4deg) scale(1.04, 0.92);
  }
  48% {
    transform: translate3d(calc(var(--kt-travel) * 0.5), var(--kt-jump), 24px) rotateY(92deg) rotateZ(20deg) rotateX(-16deg) scale(1.1);
  }
  82% {
    transform: translate3d(var(--kt-travel), 1.5px, 0) rotateY(180deg) rotateZ(-3deg) scale(1.05, 0.93);
  }
  100% {
    transform: translate3d(var(--kt-travel), 0, 0) rotateY(180deg) rotateZ(0deg) scale(1);
  }
}

/* Signature 3D Leap-Tilt-Flip Arc: Right (EN) -> Left (中) */
@keyframes cb-kt-hop-left {
  0% {
    transform: translate3d(var(--kt-travel), 0, 0) rotateY(180deg) rotateZ(0deg) scale(1);
  }
  14% {
    transform: translate3d(var(--kt-travel), 1.5px, 0) rotateY(172deg) rotateZ(4deg) scale(1.04, 0.92);
  }
  48% {
    transform: translate3d(calc(var(--kt-travel) * 0.5), var(--kt-jump), 24px) rotateY(88deg) rotateZ(-20deg) rotateX(-16deg) scale(1.1);
  }
  82% {
    transform: translate3d(0, 1.5px, 0) rotateY(0deg) rotateZ(3deg) scale(1.05, 0.93);
  }
  100% {
    transform: translate3d(0, 0, 0) rotateY(0deg) rotateZ(0deg) scale(1);
  }
}

@keyframes cb-kt-shadow-right {
  0% {
    transform: translate3d(0, 0, 0) scale(0.95);
    opacity: 0.45;
  }
  48% {
    transform: translate3d(calc(var(--kt-travel) * 0.5), 4px, 0) scale(0.68);
    opacity: 0.22;
  }
  100% {
    transform: translate3d(var(--kt-travel), 0, 0) scale(0.95);
    opacity: 0.45;
  }
}

@keyframes cb-kt-shadow-left {
  0% {
    transform: translate3d(var(--kt-travel), 0, 0) scale(0.95);
    opacity: 0.45;
  }
  48% {
    transform: translate3d(calc(var(--kt-travel) * 0.5), 4px, 0) scale(0.68);
    opacity: 0.22;
  }
  100% {
    transform: translate3d(0, 0, 0) scale(0.95);
    opacity: 0.45;
  }
}

@media (prefers-reduced-motion: reduce) {
  .cb-keycap-block.is-hop-right,
  .cb-keycap-block.is-hop-left,
  .cb-keycap-shadow.is-hop-right,
  .cb-keycap-shadow.is-hop-left {
    animation: none !important;
  }
}
</style>
