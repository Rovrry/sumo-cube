<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  LIQUID_GLASS_PRESETS,
  generateLiquidGlassDisplacementMapDataUri
} from '@/core/liquidGlassShader'
import { useSettingStore } from '@/stores/settingStore'

const settings = useSettingStore()
const displacementMapUrl = ref<string>(generateLiquidGlassDisplacementMapDataUri(160, 100))

const preset = computed(() => LIQUID_GLASS_PRESETS[settings.glassIntensity] ?? LIQUID_GLASS_PRESETS.apple)
const redScale = computed(() => preset.value.displacementScale)
const greenScale = computed(() =>
  Math.round(preset.value.displacementScale * (1 - preset.value.aberrationIntensity * 0.065) * 100) / 100
)
const blueScale = computed(() =>
  Math.round(preset.value.displacementScale * (1 - preset.value.aberrationIntensity * 0.13) * 100) / 100
)

let rafId = 0
let pendingX = 0
let pendingY = 0

function flushPointerLight() {
  rafId = 0
  if (typeof document === 'undefined' || typeof window === 'undefined') return
  const vw = Math.max(1, window.innerWidth)
  const vh = Math.max(1, window.innerHeight)
  const nx = Math.max(-1, Math.min(1, (pendingX / vw - 0.5) * 2))
  const ny = Math.max(-1, Math.min(1, (pendingY / vh - 0.5) * 2))

  const rootStyle = document.documentElement.style
  rootStyle.setProperty('--glass-light-angle', `${(135 + nx * 26).toFixed(1)}deg`)
  rootStyle.setProperty('--glass-sheen-x', `${(50 + nx * 34).toFixed(1)}%`)
  rootStyle.setProperty('--glass-sheen-y', `${(8 + ny * 18).toFixed(1)}%`)
}

function handlePointerMove(e: PointerEvent) {
  if (settings.surfaceMaterial !== 'liquid') return
  pendingX = e.clientX
  pendingY = e.clientY
  if (!rafId && typeof requestAnimationFrame !== 'undefined') {
    rafId = requestAnimationFrame(flushPointerLight)
  }
}

onMounted(() => {
  if (typeof window !== 'undefined') {
    window.addEventListener('pointermove', handlePointerMove, { passive: true })
  }
})

onBeforeUnmount(() => {
  if (typeof window !== 'undefined') {
    window.removeEventListener('pointermove', handlePointerMove)
  }
  if (rafId && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(rafId)
    rafId = 0
  }
})
</script>

<template>
  <!-- Global hidden SVG optical lens refraction & RGB chromatic aberration filter (MIT-adapted from rdev/liquid-glass-react) -->
  <svg
    aria-hidden="true"
    focusable="false"
    style="position: fixed; width: 0; height: 0; pointer-events: none; overflow: hidden"
  >
    <defs>
      <filter
        id="cb-liquid-refract"
        x="-15%"
        y="-15%"
        width="130%"
        height="130%"
        color-interpolation-filters="sRGB"
      >
        <feImage
          x="0"
          y="0"
          width="100%"
          height="100%"
          preserveAspectRatio="none"
          :href="displacementMapUrl"
          result="DISP_MAP"
        />

        <!-- Red channel meniscus refraction -->
        <feDisplacementMap
          in="SourceGraphic"
          in2="DISP_MAP"
          :scale="redScale"
          xChannelSelector="R"
          yChannelSelector="G"
          result="DISP_R"
        />
        <feColorMatrix
          in="DISP_R"
          type="matrix"
          values="1 0 0 0 0
                  0 0 0 0 0
                  0 0 0 0 0
                  0 0 0 1 0"
          result="CH_R"
        />

        <!-- Green channel slightly offset for realistic optical dispersion -->
        <feDisplacementMap
          in="SourceGraphic"
          in2="DISP_MAP"
          :scale="greenScale"
          xChannelSelector="R"
          yChannelSelector="G"
          result="DISP_G"
        />
        <feColorMatrix
          in="DISP_G"
          type="matrix"
          values="0 0 0 0 0
                  0 1 0 0 0
                  0 0 0 0 0
                  0 0 0 1 0"
          result="CH_G"
        />

        <!-- Blue channel offset for subtle Apple Liquid Glass prismatic rim -->
        <feDisplacementMap
          in="SourceGraphic"
          in2="DISP_MAP"
          :scale="blueScale"
          xChannelSelector="R"
          yChannelSelector="G"
          result="DISP_B"
        />
        <feColorMatrix
          in="DISP_B"
          type="matrix"
          values="0 0 0 0 0
                  0 0 0 0 0
                  0 0 1 0 0
                  0 0 0 1 0"
          result="CH_B"
        />

        <!-- Recombine channels losslessly at center and prismatically along beveled rims -->
        <feBlend in="CH_R" in2="CH_G" mode="screen" result="CH_RG" />
        <feBlend in="CH_RG" in2="CH_B" mode="screen" result="CH_RGB" />
      </filter>
    </defs>
  </svg>
</template>
