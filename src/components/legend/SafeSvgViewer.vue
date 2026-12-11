<script setup lang="ts">
import { computed } from 'vue'
import { getActivePinia } from 'pinia'
import { remapSvgToColorPalette } from '@/core/cubeColorScheme'
import { svgToDataUri } from '@/core/svgSanitizer'
import { useSettingStore } from '@/stores/settingStore'
import { Box } from 'lucide-vue-next'

const props = withDefaults(
  defineProps<{
    image?: string
    imageType?: string
    alt?: string
    useFormulaPalette?: boolean
  }>(),
  {
    useFormulaPalette: true
  }
)

const activePinia = getActivePinia()
const settings = activePinia ? useSettingStore(activePinia) : null

const safeSrc = computed(() => {
  const img = (props.image ?? '').trim()
  if (!img) return ''
  if (props.imageType === 'svg' || img.startsWith('<svg')) {
    const renderedSvg =
      props.useFormulaPalette && settings
        ? remapSvgToColorPalette(img, settings.formulaColorPalette)
        : img
    return svgToDataUri(renderedSvg)
  }
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(img)) {
    return img
  }
  return ''
})
</script>

<template>
  <img
    v-if="safeSrc"
    :src="safeSrc"
    :alt="alt || 'Cube Legend'"
    class="h-full w-full select-none object-contain"
    draggable="false"
  />
  <div v-else class="flex h-full w-full items-center justify-center" style="color: var(--text-muted)">
    <Box class="h-6 w-6 opacity-50" />
  </div>
</template>
