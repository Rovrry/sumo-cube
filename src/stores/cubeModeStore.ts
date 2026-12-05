import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { CubeMode } from '@/types/domain'

const STORAGE_KEY = 'cubebase-linux-cube-mode'

export const useCubeModeStore = defineStore('cubeMode', () => {
  const initial = (typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null) as CubeMode | null
  const currentMode = ref<CubeMode>(initial === '2x2' || initial === '3x3' || initial === '4x4' ? initial : '3x3')

  function setMode(mode: CubeMode) {
    currentMode.value = mode
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, mode)
    }
  }

  return { currentMode, setMode }
})
