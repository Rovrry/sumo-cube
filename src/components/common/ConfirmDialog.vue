<script setup lang="ts">
import { computed } from 'vue'
import { AlertTriangle } from 'lucide-vue-next'
import LiquidGlassDialog from '@/components/common/LiquidGlassDialog.vue'
import { useSettingStore } from '@/stores/settingStore'
import { useUiStore } from '@/stores/uiStore'

const ui = useUiStore()
const settings = useSettingStore()
const isDark = computed(() => settings.themeMode === 'dark')
</script>

<template>
  <LiquidGlassDialog
    :open="ui.confirmState.visible"
    test-id="confirm-dialog-backdrop"
    max-width-class="max-w-[22.5rem]"
    rounded-class="rounded-[34px] sm:rounded-[38px]"
    z-index-class="z-[140]"
    :dim="0.32"
    @close="ui.resolveConfirm(false)"
  >
    <div class="flex flex-col gap-4 px-[22px] pb-3.5 pt-[23px]">
      <div class="flex items-start gap-3">
        <div
          class="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl"
          :class="ui.confirmState.options.danger ? 'bg-red-500/15 text-red-500' : 'bg-sky-500/15 text-sky-500'"
        >
          <AlertTriangle class="h-5 w-5" />
        </div>
        <div class="min-w-0 flex-1">
          <h3 class="text-[16px] font-semibold leading-snug tracking-tight" style="color: var(--text-primary)">
            {{ ui.confirmState.options.title }}
          </h3>
          <p class="mt-1.5 whitespace-pre-line text-[13.5px] leading-relaxed" style="color: var(--text-secondary)">
            {{ ui.confirmState.options.message }}
          </p>
        </div>
      </div>

      <!-- Apple HIG Concentric Capsule Action Buttons -->
      <div class="-mx-2 grid grid-cols-2 gap-2.5 pt-1">
        <button
          type="button"
          class="h-11 cursor-pointer rounded-full text-[14.5px] font-semibold transition-all active:scale-[0.97]"
          :style="{
            background: isDark ? 'rgba(255, 255, 255, 0.11)' : 'rgba(15, 23, 42, 0.08)',
            color: 'var(--text-primary)'
          }"
          @click="ui.resolveConfirm(false)"
        >
          {{ ui.confirmState.options.cancelText || '取消' }}
        </button>
        <button
          type="button"
          class="h-11 cursor-pointer rounded-full text-[14.5px] font-semibold transition-all active:scale-[0.97]"
          :class="
            ui.confirmState.options.danger
              ? isDark
                ? 'bg-red-500/20 text-[#ff453a] hover:bg-red-500/28'
                : 'bg-red-500/14 text-[#ff3b30] hover:bg-red-500/20'
              : 'bg-[#0088ff] text-white hover:brightness-105'
          "
          @click="ui.resolveConfirm(true)"
        >
          {{ ui.confirmState.options.confirmText || '确定' }}
        </button>
      </div>
    </div>
  </LiquidGlassDialog>
</template>
