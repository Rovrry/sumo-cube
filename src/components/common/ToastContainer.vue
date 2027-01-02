<script setup lang="ts">
import { useUiStore } from '@/stores/uiStore'
import { CheckCircle2, Info, AlertTriangle, XCircle } from 'lucide-vue-next'

const ui = useUiStore()
</script>

<template>
  <Teleport to="body">
    <TransitionGroup
      name="cb-toast"
      tag="div"
      class="pointer-events-none fixed left-4 right-4 z-[150] flex flex-col items-end gap-2 sm:left-auto sm:right-5"
      :style="{ top: 'calc(var(--cb-safe-top, env(safe-area-inset-top, 0px)) + 14px)' }"
    >
      <div
        v-for="item in ui.toasts"
        :key="item.id"
        class="cb-glass-pill pointer-events-auto flex items-center gap-2.5 rounded-xl px-4 py-2.5 text-sm font-medium"
        style="color: var(--text-primary)"
      >
        <CheckCircle2 v-if="item.type === 'success'" class="h-4 w-4 shrink-0 text-emerald-500" />
        <AlertTriangle v-else-if="item.type === 'warning'" class="h-4 w-4 shrink-0 text-amber-500" />
        <XCircle v-else-if="item.type === 'error'" class="h-4 w-4 shrink-0 text-red-500" />
        <Info v-else class="h-4 w-4 shrink-0 text-sky-500" />
        <span>{{ item.message }}</span>
      </div>
    </TransitionGroup>
  </Teleport>
</template>
