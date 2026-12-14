<script setup lang="ts">
/**
 * GlassSegmented — Reusable Apple HIG segmented control with optional WebGL2 Liquid Glass sliding lens.
 *
 * - Accessible ARIA radiogroup (`role="radiogroup"` + `role="radio"` + roving `tabindex` + ArrowLeft/ArrowRight).
 * - Renders native flat `.cb-glass-active-tab` pill at rest (0 GPU/CPU overhead).
 * - When `glassEnabled` is true, `<GlassLens>` lazily initializes on first pointer hover/press and
 *   refracts/magnifies the icons and labels underneath as it glides or is dragged across options.
 */
import type { Component } from 'vue'
import GlassLens from './GlassLens.vue'

export interface GlassSegmentedOption {
  value: string
  label: string
  icon?: Component
  testId?: string
  ariaLabel?: string
  badgeDot?: boolean
  badgeTitle?: string
}

export interface GlassSegmentedProps {
  modelValue: string | null
  options: readonly GlassSegmentedOption[]
  groupLabel: string
  /** Enables the WebGL2 sliding liquid-glass lens (auto-falls back when false or without WebGL2). */
  glassEnabled?: boolean
  /** Visual density preset matching sidebar primary nav (stacked icon+label) or compact text pill. */
  variant?: 'stacked' | 'compact'
  /** Color of active label/icon (`accent` uses `var(--accent)`, `primary` uses `var(--text-primary)`). */
  activeTone?: 'accent' | 'primary'
  /** Color of inactive label/icon (`secondary` or `muted`). */
  inactiveTone?: 'secondary' | 'muted'
}

const props = withDefaults(defineProps<GlassSegmentedProps>(), {
  glassEnabled: true,
  variant: 'compact',
  activeTone: 'primary',
  inactiveTone: 'muted'
})

const emit = defineEmits<{
  'update:modelValue': [value: string]
  select: [value: string]
}>()

function choose(value: string) {
  emit('update:modelValue', value)
  emit('select', value)
}

function handleKeydown(event: KeyboardEvent, currentIndex: number) {
  const total = props.options.length
  if (total < 2) return
  let nextIndex = -1
  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
    nextIndex = (currentIndex + 1) % total
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
    nextIndex = (currentIndex - 1 + total) % total
  } else if (event.key === 'Home') {
    nextIndex = 0
  } else if (event.key === 'End') {
    nextIndex = total - 1
  }
  if (nextIndex === -1) return

  event.preventDefault()
  const targetOption = props.options[nextIndex]
  choose(targetOption.value)
  const container = (event.currentTarget as HTMLElement | null)?.closest('[role="radiogroup"]')
  const radios = container?.querySelectorAll<HTMLElement>('[role="radio"]')
  radios?.[nextIndex]?.focus()
}

function itemColor(selected: boolean): string {
  if (selected) {
    return props.activeTone === 'accent' ? 'var(--accent)' : 'var(--text-primary)'
  }
  return props.inactiveTone === 'secondary' ? 'var(--text-secondary)' : 'var(--text-muted)'
}

function inactiveCssColor(): string {
  return props.inactiveTone === 'secondary' ? 'var(--text-secondary)' : 'var(--text-muted)'
}
</script>

<template>
  <div
    role="radiogroup"
    aria-orientation="horizontal"
    :aria-label="groupLabel"
    data-glass-host=""
    class="cb-segmented grid gap-0.5"
    :style="{
      gridTemplateColumns: `repeat(${Math.max(1, options.length)}, minmax(0, 1fr))`,
      '--cb-segmented-inactive-color': inactiveCssColor()
    }"
  >
    <GlassLens :value="modelValue" orientation="horizontal" :disabled="!glassEnabled" />

    <button
      v-for="(opt, idx) in options"
      :key="opt.value"
      type="button"
      role="radio"
      :aria-checked="modelValue === opt.value"
      :aria-label="opt.ariaLabel || opt.label"
      :data-testid="opt.testId"
      :tabindex="modelValue === opt.value || (modelValue === null && idx === 0) ? 0 : -1"
      class="relative cursor-pointer select-none whitespace-nowrap rounded-[7px] font-medium transition-colors"
      :class="
        variant === 'stacked'
          ? 'inline-flex flex-col items-center justify-center gap-0.5 py-1.5 text-[11px]'
          : 'inline-flex items-center justify-center py-1 text-[11.5px]'
      "
      :style="{
        color: itemColor(modelValue === opt.value),
        fontWeight: modelValue === opt.value ? 600 : 500
      }"
      @click="choose(opt.value)"
      @keydown="handleKeydown($event, idx)"
    >
      <span
        v-if="modelValue === opt.value"
        aria-hidden="true"
        data-glass-highlight=""
        class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-[7px]"
      />
      <component :is="opt.icon" v-if="opt.icon" class="relative z-20 h-3.5 w-3.5 shrink-0" />
      <span class="relative z-20">{{ opt.label }}</span>
      <span
        v-if="opt.badgeDot"
        class="pointer-events-none absolute right-1.5 top-1 z-20 h-1.5 w-1.5 rounded-full bg-emerald-500"
        :title="opt.badgeTitle"
      />
    </button>
  </div>
</template>
