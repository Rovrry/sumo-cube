<script setup lang="ts">
import { computed } from 'vue'
import { svgToDataUri } from '@/core/svgSanitizer'
import { Box } from 'lucide-vue-next'

const props = defineProps<{
  image?: string
  imageType?: string
  alt?: string
}>()

const safeSrc = computed(() => {
  const img = (props.image ?? '').trim()
  if (!img) return ''
  if (props.imageType === 'svg' || img.startsWith('<svg')) {
    return svgToDataUri(img)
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
