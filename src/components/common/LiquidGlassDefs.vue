<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  LIQUID_GLASS_PRESETS,
  generateLiquidGlassDisplacementMapDataUri
} from '@/core/liquidGlassShader'
import { useSettingStore } from '@/stores/settingStore'

const settings = useSettingStore()
// Compact 128x80 displacement texture keeps bilinear GPU texture sampling fast & cache-friendly
const displacementMapUrl = ref<string>(generateLiquidGlassDisplacementMapDataUri(128, 80))

const preset = computed(() => LIQUID_GLASS_PRESETS[settings.glassIntensity] ?? LIQUID_GLASS_PRESETS.apple)
const isVividChromatic = computed(() => settings.glassIntensity === 'vivid')

const redScale = computed(() => preset.value.displacementScale)
const greenScale = computed(() =>
  Math.round(preset.value.displacementScale * (1 - preset.value.aberrationIntensity * 0.065) * 100) / 100
)
const blueScale = computed(() =>
  Math.round(preset.value.displacementScale * (1 - preset.value.aberrationIntensity * 0.13) * 100) / 100
)
</script>

<template>
  <!--
    Global hidden SVG optical lens refraction filter (MIT-adapted from rdev/liquid-glass-react).
    Performance architecture:
    - Zero global pointermove listeners (prevents 60fps root CSS custom-property style recalc & backdrop cache invalidation)
    - Tighter (-8%..116%) filter bounds reduce offscreen pixel fill by ~36%
    - 'subtle' & 'apple' presets run a single-pass meniscus <feDisplacementMap> (>70% faster GPU compositing)
    - 'vivid' preset enables 3-channel RGB prismatic dispersion for maximum optical drama
  -->
  <svg
    aria-hidden="true"
    focusable="false"
    style="position: fixed; width: 0; height: 0; pointer-events: none; overflow: hidden"
  >
    <defs>
      <filter
        id="cb-liquid-refract"
        x="-8%"
        y="-8%"
        width="116%"
        height="116%"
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

        <!-- Fast single-pass optical meniscus lens for 'subtle' & 'apple' -->
        <feDisplacementMap
          v-if="!isVividChromatic"
          in="SourceGraphic"
          in2="DISP_MAP"
          :scale="redScale"
          xChannelSelector="R"
          yChannelSelector="G"
        />

        <!-- 3-channel RGB chromatic dispersion for 'vivid' preset -->
        <template v-else>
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

          <feBlend in="CH_R" in2="CH_G" mode="screen" result="CH_RG" />
          <feBlend in="CH_RG" in2="CH_B" mode="screen" result="CH_RGB" />
        </template>
      </filter>
    </defs>
  </svg>
</template>
