<script setup lang="ts">
import { useUiStore } from '@/stores/uiStore'
import { modalMorphHooks } from '@/utils/modalMorph'
import { AlertTriangle } from 'lucide-vue-next'

const ui = useUiStore()
</script>

<template>
  <Teleport to="body">
    <Transition :css="false" v-bind="modalMorphHooks">
      <div
        v-if="ui.confirmState.visible"
        data-testid="confirm-dialog-backdrop"
        class="fixed inset-0 z-[140] flex items-center justify-center bg-black/48 p-4"
        @click.self="ui.resolveConfirm(false)"
      >
      <div class="cb-glass-modal w-full max-w-md rounded-2xl p-6">
        <div class="flex items-start gap-3">
          <div
            class="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg"
            :class="ui.confirmState.options.danger ? 'bg-red-500/15 text-red-500' : 'bg-blue-500/15 text-blue-500'"
          >
            <AlertTriangle class="h-5 w-5" />
          </div>
          <div class="min-w-0 flex-1">
            <h3 class="text-base font-semibold" style="color: var(--text-primary)">
              {{ ui.confirmState.options.title }}
            </h3>
            <p class="mt-2 whitespace-pre-line text-sm leading-relaxed" style="color: var(--text-secondary)">
              {{ ui.confirmState.options.message }}
            </p>
          </div>
        </div>
        <div class="mt-6 flex justify-end gap-2.5">
          <button
            type="button"
            class="cb-btn-ghost rounded-lg px-4 py-2 text-sm font-medium"
            @click="ui.resolveConfirm(false)"
          >
            {{ ui.confirmState.options.cancelText || '取消' }}
          </button>
          <button
            type="button"
            class="rounded-lg px-4 py-2 text-sm font-medium transition-colors"
            :class="ui.confirmState.options.danger ? 'bg-red-600 text-white hover:bg-red-700' : 'cb-btn-primary'"
            @click="ui.resolveConfirm(true)"
          >
            {{ ui.confirmState.options.confirmText || '确定' }}
          </button>
        </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
