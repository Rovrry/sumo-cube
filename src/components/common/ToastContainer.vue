<script setup lang="ts">
import { useUiStore } from '@/stores/uiStore'
import { CheckCircle2, Info, AlertTriangle, XCircle } from 'lucide-vue-next'

const ui = useUiStore()
</script>

<template>
  <Teleport to="body">
    <TransitionGroup name="cb-toast" tag="div" class="pointer-events-none fixed right-5 top-5 z-50 flex flex-col gap-2">
      <div
        v-for="item in ui.toasts"
        :key="item.id"
        class="pointer-events-auto flex items-center gap-2.5 rounded-lg px-4 py-2.5 text-sm font-medium shadow-lg"
        style="background: var(--bg-surface); border: 1px solid var(--border-subtle); color: var(--text-primary)"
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
