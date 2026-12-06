import { defineStore } from 'pinia'
import { ref } from 'vue'
import { db } from '@/db'
import { resolveCanonicalMove } from '@/config/cubeModes'
import { getBundledMoveSvg } from '@/core/moveAssets'
import { sanitizeSvg, svgToDataUri } from '@/core/svgSanitizer'
import type {
  AccentTheme,
  Cube3dStageSize,
  CubeMode,
  GraphicScale,
  LetterImageRecord,
  ThemeMode,
  TimerStartMode
} from '@/types/domain'

const THEME_MODE_KEY = 'cubebase-theme-mode'
const ACCENT_KEY = 'cubebase-accent-theme'
const GRAPHIC_SCALE_KEY = 'cubebase-graphic-scale'
const DETAIL_WIDTH_KEY = 'cubebase-detail-width'
const CUBE3D_SPEED_KEY = 'cubebase-3d-speed'
const CUBE3D_ZOOM_KEY = 'cubebase-3d-zoom'
const CUBE3D_STAGE_KEY = 'cubebase-3d-stage'
const TIMER_TRIGGER_KEY = 'cubebase-timer-trigger-key'
const TIMER_MOUSE_KEY = 'cubebase-timer-mouse-enabled'
const TIMER_START_MODE_KEY = 'cubebase-timer-start-mode'

const VALID_ACCENTS: AccentTheme[] = ['mono', 'cobalt', 'teal', 'indigo', 'amber']
const VALID_SCALES: GraphicScale[] = ['sm', 'md', 'lg', 'xl']
const VALID_STAGES: Cube3dStageSize[] = ['sm', 'md', 'lg']
const VALID_TIMER_START_MODES: TimerStartMode[] = ['instant', 'hold']

export const MIN_DETAIL_WIDTH = 360
export const MAX_DETAIL_WIDTH = 1080
export const DEFAULT_DETAIL_WIDTH = 540

function readStored<T extends string>(key: string, valid: readonly T[], fallback: T): T {
  if (typeof localStorage === 'undefined') return fallback
  const val = localStorage.getItem(key) as T | null
  return val && valid.includes(val) ? val : fallback
}

function readStoredWidth(): number {
  if (typeof localStorage === 'undefined') return DEFAULT_DETAIL_WIDTH
  const parsed = Number(localStorage.getItem(DETAIL_WIDTH_KEY))
  if (!Number.isFinite(parsed) || parsed < MIN_DETAIL_WIDTH) return DEFAULT_DETAIL_WIDTH
  return Math.min(MAX_DETAIL_WIDTH, Math.max(MIN_DETAIL_WIDTH, Math.round(parsed)))
}

function readStoredNumber(key: string, min: number, max: number, fallback: number): number {
  if (typeof localStorage === 'undefined') return fallback
  const parsed = Number(localStorage.getItem(key))
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(max, Math.max(min, parsed))
}

export const useSettingStore = defineStore('setting', () => {
  const themeMode = ref<ThemeMode>(readStored(THEME_MODE_KEY, ['light', 'dark'] as const, 'light'))
  const accentTheme = ref<AccentTheme>(readStored(ACCENT_KEY, VALID_ACCENTS, 'cobalt'))
  const graphicScale = ref<GraphicScale>(readStored(GRAPHIC_SCALE_KEY, VALID_SCALES, 'md'))
  const detailPaneWidth = ref<number>(readStoredWidth())
  const detailExpanded = ref<boolean>(false)
  const cube3dSpeed = ref<number>(readStoredNumber(CUBE3D_SPEED_KEY, 0.25, 2.5, 1.0))
  const cube3dZoom = ref<number>(readStoredNumber(CUBE3D_ZOOM_KEY, 0.6, 1.8, 1.0))
  const cube3dStageSize = ref<Cube3dStageSize>(readStored(CUBE3D_STAGE_KEY, VALID_STAGES, 'md'))
  const timerTriggerKey = ref<string>(
    typeof localStorage !== 'undefined' && localStorage.getItem(TIMER_TRIGGER_KEY)
      ? localStorage.getItem(TIMER_TRIGGER_KEY)!
      : 'Space'
  )
  const timerMouseEnabled = ref<boolean>(
    typeof localStorage !== 'undefined' ? localStorage.getItem(TIMER_MOUSE_KEY) !== 'false' : true
  )
  const timerStartMode = ref<TimerStartMode>(
    readStored(TIMER_START_MODE_KEY, VALID_TIMER_START_MODES, 'instant')
  )
  const customLetterImages = ref<Record<string, LetterImageRecord>>({})

  function applyThemeToDocument() {
    if (typeof document === 'undefined') return
    const root = document.documentElement
    root.setAttribute('data-theme-mode', themeMode.value)
    root.setAttribute('data-accent', accentTheme.value)
    root.removeAttribute('data-material')
    root.removeAttribute('data-glass-intensity')
  }

  function setThemeMode(mode: ThemeMode) {
    themeMode.value = mode
    if (typeof localStorage !== 'undefined') localStorage.setItem(THEME_MODE_KEY, mode)
    applyThemeToDocument()
  }

  function setAccentTheme(accent: AccentTheme) {
    accentTheme.value = accent
    if (typeof localStorage !== 'undefined') localStorage.setItem(ACCENT_KEY, accent)
    applyThemeToDocument()
  }

  /**
   * Quick one-click pure black/white monochrome theme switcher.
   */
  function applyMonochromePreset(mode: ThemeMode) {
    accentTheme.value = 'mono'
    themeMode.value = mode
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ACCENT_KEY, 'mono')
      localStorage.setItem(THEME_MODE_KEY, mode)
    }
    applyThemeToDocument()
  }

  function setGraphicScale(scale: GraphicScale) {
    graphicScale.value = scale
    if (typeof localStorage !== 'undefined') localStorage.setItem(GRAPHIC_SCALE_KEY, scale)
  }

  function setDetailPaneWidth(width: number, persist = true) {
    const clamped = Math.min(MAX_DETAIL_WIDTH, Math.max(MIN_DETAIL_WIDTH, Math.round(width)))
    detailPaneWidth.value = clamped
    if (persist && typeof localStorage !== 'undefined') {
      localStorage.setItem(DETAIL_WIDTH_KEY, String(clamped))
    }
  }

  function toggleDetailExpanded(force?: boolean) {
    detailExpanded.value = typeof force === 'boolean' ? force : !detailExpanded.value
  }

  function setCube3dSpeed(speed: number) {
    const clamped = Math.round(Math.min(2.5, Math.max(0.25, speed)) * 100) / 100
    cube3dSpeed.value = clamped
    if (typeof localStorage !== 'undefined') localStorage.setItem(CUBE3D_SPEED_KEY, String(clamped))
  }

  function setCube3dZoom(zoom: number) {
    const clamped = Math.round(Math.min(1.8, Math.max(0.6, zoom)) * 100) / 100
    cube3dZoom.value = clamped
    if (typeof localStorage !== 'undefined') localStorage.setItem(CUBE3D_ZOOM_KEY, String(clamped))
  }

  function setCube3dStageSize(stage: Cube3dStageSize) {
    cube3dStageSize.value = stage
    if (typeof localStorage !== 'undefined') localStorage.setItem(CUBE3D_STAGE_KEY, stage)
  }

  function setTimerTriggerKey(code: string) {
    const clean = code.trim() || 'Space'
    timerTriggerKey.value = clean
    if (typeof localStorage !== 'undefined') localStorage.setItem(TIMER_TRIGGER_KEY, clean)
  }

  function setTimerMouseEnabled(enabled: boolean) {
    timerMouseEnabled.value = enabled
    if (typeof localStorage !== 'undefined') localStorage.setItem(TIMER_MOUSE_KEY, String(enabled))
  }

  function setTimerStartMode(mode: TimerStartMode) {
    timerStartMode.value = mode
    if (typeof localStorage !== 'undefined') localStorage.setItem(TIMER_START_MODE_KEY, mode)
  }

  async function loadLetterImages() {
    const rows = await db.letterImages.toArray()
    const map: Record<string, LetterImageRecord> = {}
    for (const row of rows) map[row.key] = row
    customLetterImages.value = map
  }

  async function saveCustomLetterImage(
    mode: CubeMode,
    letter: string,
    image: string,
    imageType: LetterImageRecord['imageType']
  ) {
    const clean = imageType === 'svg' ? sanitizeSvg(image) : image
    if (!clean) throw new Error('图片内容无效')
    const rec: LetterImageRecord = {
      key: `${mode}_${letter}`,
      mode,
      letter,
      image: clean,
      imageType,
      updateTime: new Date().toISOString()
    }
    await db.letterImages.put(rec)
    customLetterImages.value = { ...customLetterImages.value, [rec.key]: rec }
  }

  async function resetCustomLetterImage(mode: CubeMode, letter: string) {
    const key = `${mode}_${letter}`
    await db.letterImages.delete(key)
    const next = { ...customLetterImages.value }
    delete next[key]
    customLetterImages.value = next
  }

  function resolveMoveIconSrc(mode: CubeMode, token: string): string | null {
    const canonical = resolveCanonicalMove(token, mode)
    const custom =
      customLetterImages.value[`${mode}_${token}`] ??
      customLetterImages.value[`${mode}_${canonical}`]
    if (custom) {
      return custom.imageType === 'svg' ? svgToDataUri(custom.image) : custom.image
    }
    return getBundledMoveSvg(mode, token)
  }

  return {
    themeMode,
    accentTheme,
    graphicScale,
    detailPaneWidth,
    detailExpanded,
    cube3dSpeed,
    cube3dZoom,
    cube3dStageSize,
    timerTriggerKey,
    timerMouseEnabled,
    timerStartMode,
    customLetterImages,
    applyThemeToDocument,
    setThemeMode,
    setAccentTheme,
    applyMonochromePreset,
    setGraphicScale,
    setDetailPaneWidth,
    toggleDetailExpanded,
    setCube3dSpeed,
    setCube3dZoom,
    setCube3dStageSize,
    setTimerTriggerKey,
    setTimerMouseEnabled,
    setTimerStartMode,
    loadLetterImages,
    saveCustomLetterImage,
    resetCustomLetterImage,
    resolveMoveIconSrc
  }
})
