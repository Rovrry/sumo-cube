import { defineStore } from 'pinia'
import { ref } from 'vue'

export interface ToastItem {
  id: number
  type: 'success' | 'info' | 'warning' | 'error'
  message: string
}

export interface ConfirmOptions {
  title: string
  message: string
  confirmText?: string
  cancelText?: string
  danger?: boolean
}

export interface OriginCardRect {
  left: number
  top: number
  width: number
  height: number
}

export const useUiStore = defineStore('ui', () => {
  const toasts = ref<ToastItem[]>([])
  const searchOpen = ref(false)
  const aboutOpen = ref(false)
  const timerHistoryOpen = ref(false)
  const datePickerOpen = ref(false)
  const bottomColorOpen = ref(false)
  const mobileLibraryPicker = ref<'mode' | 'method' | 'set' | null>(null)
  const smartCubeGuideOpen = ref(false)
  const mobileDrawerOpen = ref(false)
  const mobileDetailOpen = ref(false)
  const mobileDetailOriginRect = ref<OriginCardRect | null>(null)

  function openAbout() {
    aboutOpen.value = true
  }

  function closeAbout() {
    aboutOpen.value = false
  }

  function openTimerHistory() {
    timerHistoryOpen.value = true
  }

  function closeTimerHistory() {
    timerHistoryOpen.value = false
  }

  function openDatePicker() {
    datePickerOpen.value = true
  }

  function closeDatePicker() {
    datePickerOpen.value = false
  }

  function openBottomColor() {
    bottomColorOpen.value = true
  }

  function closeBottomColor() {
    bottomColorOpen.value = false
  }

  function openMobileLibraryPicker(kind: 'mode' | 'method' | 'set') {
    mobileLibraryPicker.value = kind
  }

  function closeMobileLibraryPicker() {
    mobileLibraryPicker.value = null
  }

  function openSmartCubeGuide() {
    smartCubeGuideOpen.value = true
  }

  function closeSmartCubeGuide() {
    smartCubeGuideOpen.value = false
  }

  function openMobileDrawer() {
    mobileDrawerOpen.value = true
  }

  function closeMobileDrawer() {
    mobileDrawerOpen.value = false
  }

  function openMobileDetail(originRect?: OriginCardRect | null) {
    mobileDetailOriginRect.value = originRect ?? null
    mobileDetailOpen.value = true
  }

  function requestCloseMobileDetail() {
    closeMobileDetail()
  }

  function closeMobileDetail() {
    mobileDetailOpen.value = false
    mobileDetailOriginRect.value = null
  }

  const confirmState = ref<{
    visible: boolean
    options: ConfirmOptions
    resolver: ((ok: boolean) => void) | null
  }>({
    visible: false,
    options: { title: '', message: '' },
    resolver: null
  })

  let toastSeq = 1

  function notify(message: string, type: ToastItem['type'] = 'info', durationMs = 2600) {
    const id = toastSeq++
    toasts.value.push({ id, type, message })
    setTimeout(() => {
      toasts.value = toasts.value.filter((t) => t.id !== id)
    }, durationMs)
  }

  function confirm(options: ConfirmOptions): Promise<boolean> {
    return new Promise((resolve) => {
      confirmState.value = {
        visible: true,
        options: {
          confirmText: '确定',
          cancelText: '取消',
          danger: false,
          ...options
        },
        resolver: resolve
      }
    })
  }

  function resolveConfirm(ok: boolean) {
    const fn = confirmState.value.resolver
    confirmState.value.visible = false
    confirmState.value.resolver = null
    fn?.(ok)
  }

  return {
    toasts,
    searchOpen,
    aboutOpen,
    openAbout,
    closeAbout,
    timerHistoryOpen,
    openTimerHistory,
    closeTimerHistory,
    datePickerOpen,
    openDatePicker,
    closeDatePicker,
    bottomColorOpen,
    openBottomColor,
    closeBottomColor,
    mobileLibraryPicker,
    openMobileLibraryPicker,
    closeMobileLibraryPicker,
    smartCubeGuideOpen,
    openSmartCubeGuide,
    closeSmartCubeGuide,
    confirmState,
    mobileDrawerOpen,
    mobileDetailOpen,
    mobileDetailOriginRect,
    openMobileDrawer,
    closeMobileDrawer,
    openMobileDetail,
    requestCloseMobileDetail,
    closeMobileDetail,
    notify,
    confirm,
    resolveConfirm
  }
})
