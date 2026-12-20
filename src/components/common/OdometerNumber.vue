<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  value: string | number
}>()

interface OdometerToken {
  key: string
  isDigit: boolean
  digit: number
  char: string
}

const textValue = computed(() => String(props.value ?? ''))

const tokens = computed<OdometerToken[]>(() => {
  const str = textValue.value
  const chars = Array.from(str)
  // Key digits from the right so units/tenths/hundredths columns preserve identity when digit count changes
  return chars.map((ch, idx) => {
    const isDigit = ch >= '0' && ch <= '9'
    return {
      key: `${chars.length - idx}-${isDigit ? 'd' : ch}`,
      isDigit,
      digit: isDigit ? Number(ch) : 0,
      char: ch
    }
  })
})
</script>

<template>
  <span
    class="cb-odometer inline-flex items-baseline tabular-nums"
    :data-odometer-value="textValue"
    :aria-label="textValue"
  >
    <span class="sr-only">{{ textValue }}</span>
    <span aria-hidden="true" class="inline-flex items-baseline">
      <template v-for="tok in tokens" :key="tok.key">
        <span v-if="tok.isDigit" class="cb-odometer-slot">
          <span
            class="cb-odometer-track"
            :style="{ transform: `translate3d(0, ${-tok.digit * 10}%, 0)` }"
          >
            <span v-for="d in 10" :key="d - 1" class="cb-odometer-digit">{{ d - 1 }}</span>
          </span>
        </span>
        <span v-else class="cb-odometer-static">{{ tok.char }}</span>
      </template>
    </span>
  </span>
</template>
