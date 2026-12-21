import { computed, ref } from 'vue'
import { Capacitor } from '@capacitor/core'
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics'
import { StatusBar, Style } from '@capacitor/status-bar'

export const COMPACT_NAV_BREAKPOINT = 900
export const LANDSCAPE_SPLIT_BREAKPOINT = 840
export const NARROW_PHONE_BREAKPOINT = 640

export function isCapacitorNative(): boolean {
  try {
    return typeof Capacitor !== 'undefined' && typeof Capacitor.isNativePlatform === 'function' && Capacitor.isNativePlatform()
  } catch {
    return false
  }
}

export function isAndroidNative(): boolean {
  try {
    return isCapacitorNative() && Capacitor.getPlatform() === 'android'
  } catch {
    return false
  }
}

let statusBarTimer: ReturnType<typeof setTimeout> | null = null

export async function syncNativeStatusBar(themeMode: 'light' | 'dark'): Promise<void> {
  if (!isCapacitorNative()) return
  if (statusBarTimer !== null) {
    clearTimeout(statusBarTimer)
    statusBarTimer = null
  }
  // Defer slightly so native Android WindowInsets/StatusBar updates never abort an active CSS View Transition
  statusBarTimer = setTimeout(async () => {
    statusBarTimer = null
    try {
      // Immersive edge-to-edge transparent status bar overlaid cleanly over the app header
      await StatusBar.setOverlaysWebView({ overlay: true })
      // Style.Dark = light status bar icons (for dark app background)
      // Style.Light = dark status bar icons (for light app background)
      await StatusBar.setStyle({ style: themeMode === 'dark' ? Style.Dark : Style.Light })
    } catch {
      // Ignore on unsupported environments
    }
  }, 260)
}

export async function triggerMobileHaptic(kind: 'light' | 'medium' | 'heavy' | 'success'): Promise<void> {
  if (!isCapacitorNative()) return
  try {
    if (kind === 'success') {
      await Haptics.notification({ type: NotificationType.Success })
      return
    }
    const style =
      kind === 'heavy' ? ImpactStyle.Heavy : kind === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light
    await Haptics.impact({ style })
  } catch {
    // Ignore haptic unavailability
  }
}

const sharedViewportWidth = ref<number>(typeof window !== 'undefined' ? window.innerWidth : 1280)
let resizeListenerAttached = false

function updateViewportWidth() {
  if (typeof window !== 'undefined') {
    sharedViewportWidth.value = window.innerWidth
  }
}

export function useViewportLayout() {
  if (typeof window !== 'undefined' && !resizeListenerAttached) {
    resizeListenerAttached = true
    window.addEventListener('resize', updateViewportWidth, { passive: true })
  }
  updateViewportWidth()

  const isAndroidTouchMode = computed(
    () => isAndroidNative() || sharedViewportWidth.value < COMPACT_NAV_BREAKPOINT
  )
  const isCompactNav = isAndroidTouchMode
  const isCompactWorkspace = isAndroidTouchMode
  const isLandscapeWide = computed(() => sharedViewportWidth.value >= LANDSCAPE_SPLIT_BREAKPOINT)
  const isNarrowPhone = computed(() => sharedViewportWidth.value < NARROW_PHONE_BREAKPOINT)

  return {
    viewportWidth: sharedViewportWidth,
    isAndroidTouchMode,
    isCompactNav,
    isCompactWorkspace,
    isLandscapeWide,
    isNarrowPhone,
    syncViewportNow: updateViewportWidth
  }
}
