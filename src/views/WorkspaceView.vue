<script setup lang="ts">
import StateWorkspace from '@/components/layout/StateWorkspace.vue'
import StateDetailPane from '@/components/layout/StateDetailPane.vue'
</script>

<template>
  <div class="flex h-full min-w-0 flex-1 overflow-hidden">
    <StateWorkspace />
    <StateDetailPane />
  </div>
</template>
