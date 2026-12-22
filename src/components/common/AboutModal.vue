<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { X } from 'lucide-vue-next'
import appIconUrl from '@/assets/app-icon.png'
import AboutContent from '@/components/common/AboutContent.vue'
import TopographicContourCanvas from '@/components/common/TopographicContourCanvas.vue'
import { useI18n } from '@/i18n'
import { platformBridge } from '@/utils/platformBridge'
import type { AppRuntimeInfo } from '@/types/domain'

const props = defineProps<{
  modelValue: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [open: boolean]
}>()

const { isEn } = useI18n()
const modalCardRef = ref<HTMLElement | null>(null)
const pointerX = ref(0.56)
const pointerY = ref(0.28)
const pointerActive = ref(false)
let touchReleaseTimer: ReturnType<typeof setTimeout> | null = null

const info = ref<AppRuntimeInfo>({
  appName: '素魔 (SuMo)',
  version: '1.11.0',
  platform: 'linux',
  isElectron: false
})

onMounted(async () => {
  info.value = await platformBridge.getAppInfo()
})

function close() {
  emit('update:modelValue', false)
}

function updatePointerFromClient(clientX: number, clientY: number) {
  const el = modalCardRef.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  if (rect.width < 2 || rect.height < 2) return
  pointerX.value = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
  pointerY.value = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height))
  pointerActive.value = true
  if (touchReleaseTimer) {
    clearTimeout(touchReleaseTimer)
    touchReleaseTimer = null
  }
}

function handleHeroPointerMove(e: PointerEvent) {
  updatePointerFromClient(e.clientX, e.clientY)
}

function handleHeroPointerDown(e: PointerEvent) {
  updatePointerFromClient(e.clientX, e.clientY)
}

function handleHeroTouchMove(e: TouchEvent) {
  if (e.touches.length === 0) return
  const t = e.touches[0]
  updatePointerFromClient(t.clientX, t.clientY)
}

function handleHeroPointerLeave() {
  pointerActive.value = false
}

function handleHeroTouchEnd() {
  if (touchReleaseTimer) clearTimeout(touchReleaseTimer)
  touchReleaseTimer = setTimeout(() => {
    pointerActive.value = false
    touchReleaseTimer = null
  }, 420)
}

function onEsc(e: KeyboardEvent) {
  if (e.key === 'Escape' && props.modelValue) {
    close()
  }
}

watch(
  () => props.modelValue,
  (open) => {
    if (typeof window === 'undefined') return
    if (open) {
      pointerActive.value = false
      window.addEventListener('keydown', onEsc)
    } else {
      window.removeEventListener('keydown', onEsc)
    }
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  if (touchReleaseTimer) {
    clearTimeout(touchReleaseTimer)
    touchReleaseTimer = null
  }
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', onEsc)
  }
})
</script>

<template>
  <Teleport to="body">
    <Transition name="cb-about-modal">
      <div
        v-if="modelValue"
        data-testid="about-secondary-modal"
        class="fixed inset-0 z-[120] flex items-center justify-center bg-black/62 px-3 py-5 sm:px-6"
        style="padding-top: max(1.25rem, calc(var(--cb-safe-top, env(safe-area-inset-top, 0px)) + 0.65rem))"
        @click.self="close"
      >
        <div
          ref="modalCardRef"
          data-topo-about-modal="true"
          class="cb-about-modal-card relative flex max-h-[86vh] w-full max-w-[540px] flex-col overflow-hidden rounded-[26px]"
          @pointerdown="handleHeroPointerDown"
          @pointermove="handleHeroPointerMove"
          @pointerleave="handleHeroPointerLeave"
          @touchstart.passive="handleHeroTouchMove"
          @touchmove.passive="handleHeroTouchMove"
          @touchend.passive="handleHeroTouchEnd"
          @touchcancel.passive="handleHeroPointerLeave"
        >
          <!-- Unified Full-Modal Obsidian Iridescent Topographic Contour Canvas -->
          <TopographicContourCanvas
            :pointer-x="pointerX"
            :pointer-y="pointerY"
            :pointer-active="pointerActive"
            :intensity="1.05"
          />

          <!-- Subtle Soft Vertical Readability Veil (Contours Shine Through the Entire Modal) -->
          <div
            aria-hidden="true"
            class="pointer-events-none absolute inset-0 z-[1]"
            style="background: linear-gradient(180deg, rgba(10, 9, 16, 0.04) 0%, rgba(10, 9, 16, 0.22) 34%, rgba(10, 9, 16, 0.38) 100%)"
          />

          <!-- Subtle Top-Edge Specular Rim Highlight -->
          <div
            aria-hidden="true"
            class="pointer-events-none absolute inset-x-0 top-0 z-[2] h-px"
            style="background: linear-gradient(90deg, transparent 8%, rgba(255, 255, 255, 0.26) 50%, transparent 92%)"
          />

          <!-- Centered Top Hero Header (Seamless over Full-Modal Topographic Field) -->
          <div
            data-testid="about-topo-hero"
            class="relative z-10 shrink-0 select-none border-b px-6 pb-4 pt-5 sm:pb-5 sm:pt-6"
            style="border-color: rgba(255, 255, 255, 0.09)"
          >
            <button
              type="button"
              data-testid="about-modal-close"
              aria-label="Close about modal"
              class="absolute right-4 top-4 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border text-white/80 transition-all hover:bg-white/15 hover:text-white active:scale-90 sm:right-5 sm:top-5"
              style="background: rgba(16, 15, 24, 0.56); border-color: rgba(255, 255, 255, 0.18)"
              @click.stop="close"
            >
              <X class="h-4 w-4" />
            </button>

            <div class="flex flex-col items-center text-center">
              <div
                class="flex h-14 w-14 items-center justify-center overflow-hidden rounded-full border shadow-xl"
                style="background: rgba(255, 255, 255, 0.94); border-color: rgba(255, 255, 255, 0.34); box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45), 0 0 0 4px rgba(255, 255, 255, 0.06)"
              >
                <img :src="appIconUrl" :alt="info.appName" class="h-full w-full object-cover" />
              </div>

              <h2
                class="mt-3 text-[26px] font-bold tracking-[0.08em] text-white/95 sm:text-[28px]"
                style="line-height: 1.1; text-shadow: 0 2px 16px rgba(0, 0, 0, 0.6)"
              >
                {{ isEn ? 'SuMo' : '素魔' }}
              </h2>

              <p class="mt-1.5 font-mono text-[10.5px] tracking-[0.18em] text-white/50">
                {{ info.platform.toUpperCase() }} · MIT LICENSE · OFFLINE
              </p>
            </div>
          </div>

          <!-- Transparent Scrollable Obsidian Info Sheet (Contours Visible Underneath) -->
          <div class="cb-scroll relative z-10 flex-1 overflow-y-auto p-4 sm:p-5">
            <AboutContent :compact="true" :obsidian="true" :hide-hero="true" />
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.cb-about-modal-card {
  background: #0c0b10;
  border: 1px solid rgba(255, 255, 255, 0.12);
  box-shadow:
    0 32px 76px -14px rgba(0, 0, 0, 0.78),
    0 10px 28px -8px rgba(0, 0, 0, 0.52),
    inset 0 1px 0 rgba(255, 255, 255, 0.14);
}

.cb-about-modal-enter-active,
.cb-about-modal-leave-active {
  transition: opacity 230ms ease;
}

.cb-about-modal-enter-active .cb-about-modal-card,
.cb-about-modal-leave-active .cb-about-modal-card {
  transition:
    transform 360ms cubic-bezier(0.22, 1.12, 0.36, 1),
    opacity 220ms ease;
}

.cb-about-modal-enter-from,
.cb-about-modal-leave-to {
  opacity: 0;
}

.cb-about-modal-enter-from .cb-about-modal-card {
  opacity: 0;
  transform: translate3d(0, 24px, 0) scale(0.9);
}

.cb-about-modal-leave-to .cb-about-modal-card {
  opacity: 0;
  transform: translate3d(0, 12px, 0) scale(0.95);
}
</style>
