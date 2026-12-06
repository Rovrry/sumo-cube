import { defineStore } from 'pinia'
import { ref } from 'vue'
import { playPetSound } from '@/core/petSoundEngine'
import { useAiMascotStore } from '@/stores/aiMascotStore'
import type { CubeMode } from '@/types/domain'

export type RecordCelebrationSource = 'timer' | 'smart-cube'
export type RecordCelebrationKind = 'pb' | 'ao5' | 'wr-demo'

export interface RecordCelebrationPayload {
  id: number
  source: RecordCelebrationSource
  kind: RecordCelebrationKind
  cubeMode: CubeMode
  title: string
  subtitle: string
  timeText: string
  deltaText?: string
}

export const useCelebrationStore = defineStore('celebration', () => {
  const activeCelebration = ref<RecordCelebrationPayload | null>(null)
  const burstCounter = ref(0)

  let dismissTimer: ReturnType<typeof setTimeout> | null = null

  function clearTimer(): void {
    if (dismissTimer !== null) {
      clearTimeout(dismissTimer)
      dismissTimer = null
    }
  }

  function dismissCelebration(): void {
    clearTimer()
    activeCelebration.value = null
  }

  function triggerRecordCelebration(
    payload: Omit<RecordCelebrationPayload, 'id'>,
    durationMs = 4600
  ): void {
    clearTimer()
    burstCounter.value += 1
    activeCelebration.value = {
      ...payload,
      id: burstCounter.value
    }

    const mascot = useAiMascotStore()
    playPetSound('recordFanfare', mascot.soundEnabled)
    mascot.celebrateRecord(payload.title, payload.timeText, payload.deltaText)

    if (durationMs > 0) {
      dismissTimer = setTimeout(() => {
        activeCelebration.value = null
      }, durationMs)
    }
  }

  return {
    activeCelebration,
    burstCounter,
    triggerRecordCelebration,
    dismissCelebration
  }
})
