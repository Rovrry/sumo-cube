import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { db } from '@/db'
import { resolveCanonicalMove } from '@/config/cubeModes'
import {
  ALL_WCA_COLORS,
  getValidFrontColors,
  resolveCubeColorPalette,
  type CubeColorPalette
} from '@/core/cubeColorScheme'
import { getBundledMoveSvg } from '@/core/moveAssets'
import { isAndroidNative, syncNativeStatusBar } from '@/utils/mobileEnv'
import { sanitizeSvg, svgToDataUri } from '@/core/svgSanitizer'
import type {
  AccentTheme,
  AppLocale,
  CaseCardScale,
  Cube3dStageSize,
  CubeMode,
  FontFamilyPreset,
  GlassEdgeEffect,
  GraphicScale,
  LetterImageRecord,
  ThemeMode,
  ThemeTransitionStyle,
  WcaColorId
} from '@/types/domain'

const THEME_MODE_KEY = 'cubebase-theme-mode'
const THEME_TRANSITION_STYLE_KEY = 'cubebase-theme-transition-style'
const GLASS_EDGE_EFFECT_KEY = 'cubebase-glass-edge-effect'
const ACCENT_KEY = 'cubebase-accent-theme'
const ACCENT_HUE_KEY = 'cubebase-accent-hue'
const GRAPHIC_SCALE_KEY = 'cubebase-graphic-scale'
const DETAIL_WIDTH_KEY = 'cubebase-detail-width'
const CUBE3D_SPEED_KEY = 'cubebase-3d-speed'
const CUBE3D_ZOOM_KEY = 'cubebase-3d-zoom'
const CUBE3D_STAGE_KEY = 'cubebase-3d-stage'
const TIMER_TRIGGER_KEY = 'cubebase-timer-trigger-key'
const TIMER_MOUSE_KEY = 'cubebase-timer-mouse-enabled'
const UI_FONT_SIZE_KEY = 'cubebase-ui-font-size'
const FORMULA_FONT_SIZE_KEY = 'cubebase-formula-font-size'
const FONT_FAMILY_KEY = 'cubebase-font-family'
const LOCALE_KEY = 'cubebase-locale'
const SIDEBAR_COLLAPSED_KEY = 'cubebase-sidebar-collapsed'
const FORMULA_BOTTOM_COLOR_KEY = 'cubebase-formula-bottom-color'
const FORMULA_FRONT_COLOR_KEY = 'cubebase-formula-front-color'
const FORMULA_FOCUS_MASK_KEY = 'cubebase-formula-stage-mask'
const CASE_CARD_SCALE_KEY = 'cubebase-case-card-scale'
const MICRO_FX_ENABLED_KEY = 'cubebase-micro-fx-enabled'

const VALID_ACCENTS: AccentTheme[] = ['mono', 'cobalt', 'teal', 'indigo', 'amber', 'custom']
const VALID_THEME_TRANSITION_STYLES: ThemeTransitionStyle[] = ['wave', 'band']

export const ACCENT_PRESET_HUES: Record<Exclude<AccentTheme, 'custom'>, number> = {
  mono: 211,
  cobalt: 211,
  teal: 174,
  indigo: 241,
  amber: 35
}

function normalizeHue(hue: number): number {
  if (!Number.isFinite(hue)) return 211
  return ((Math.round(hue) % 360) + 360) % 360
}

function computeCalibratedAccentTokens(hue: number, mode: ThemeMode): {
  accent: string
  hover: string
  fg: string
  soft: string
  ring: string
} {
  const h = normalizeHue(hue)
  // Perceptual luminance compensation: yellow/lime/cyan hues (42°..188°) look naturally brighter
  const isBrightHue = h >= 42 && h <= 188
  const isVeryBrightYellow = h >= 46 && h <= 88

  if (mode === 'dark') {
    const s = isVeryBrightYellow ? 92 : 88
    const l = isVeryBrightYellow ? 56 : isBrightHue ? 54 : 62
    const hoverL = Math.min(76, l + 7)
    const fg = isBrightHue ? '#0b0f19' : '#ffffff'
    return {
      accent: `hsl(${h} ${s}% ${l}%)`,
      hover: `hsl(${h} ${s}% ${hoverL}%)`,
      fg,
      soft: `hsla(${h}, ${s}%, ${l}%, 0.19)`,
      ring: `hsla(${h}, ${s}%, ${l}%, 0.65)`
    }
  }

  const s = isVeryBrightYellow ? 88 : 84
  const l = isVeryBrightYellow ? 40 : isBrightHue ? 40 : 48
  const hoverL = Math.max(28, l - 7)
  return {
    accent: `hsl(${h} ${s}% ${l}%)`,
    hover: `hsl(${h} ${s}% ${hoverL}%)`,
    fg: '#ffffff',
    soft: `hsla(${h}, ${s}%, ${l}%, 0.13)`,
    ring: `hsla(${h}, ${s}%, ${l}%, 0.55)`
  }
}
const VALID_GLASS_EDGE_EFFECTS: GlassEdgeEffect[] = ['clean', 'accent']
const VALID_SCALES: GraphicScale[] = ['sm', 'md', 'lg', 'xl']
const VALID_CASE_CARD_SCALES: CaseCardScale[] = ['compact', 'comfortable', 'large']
const VALID_STAGES: Cube3dStageSize[] = ['sm', 'md', 'lg']
const VALID_FONT_FAMILIES: FontFamilyPreset[] = ['system', 'apple', 'kaiti', 'cursive', 'songti']
const VALID_LOCALES: AppLocale[] = ['zh-CN', 'en-US']

export const MIN_DETAIL_WIDTH = 360
export const MAX_DETAIL_WIDTH = 1080
export const DEFAULT_DETAIL_WIDTH = 540

export const MIN_UI_FONT_SIZE = 13
export const MAX_UI_FONT_SIZE = 20
export const DEFAULT_UI_FONT_SIZE = 16

export const MIN_FORMULA_FONT_SIZE = 15
export const MAX_FORMULA_FONT_SIZE = 30
export const DEFAULT_FORMULA_FONT_SIZE = 19

export const FONT_FAMILY_OPTIONS: ReadonlyArray<{
  id: FontFamilyPreset
  label: string
  labelEn: string
  desc: string
  descEn: string
  sans: string
  mono: string
}> = [
  {
    id: 'system',
    label: '系统默认',
    labelEn: 'System Default',
    desc: '跟随当前设备系统字体',
    descEn: 'Use native device system font',
    sans: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", "Roboto", "Noto Sans CJK SC", "Noto Sans SC", sans-serif',
    mono: 'ui-monospace, "JetBrains Mono", "Roboto Mono", "Ubuntu Mono", monospace'
  },
  {
    id: 'apple',
    label: '苹果字体',
    labelEn: 'Apple Font',
    desc: 'SF Pro / 苹方精雅无衬线风格',
    descEn: 'SF Pro & PingFang refined sans style',
    sans: '"-apple-system", "SF Pro Text", "SF Pro Display", "PingFang SC", "Hiragino Sans GB", "SuMoAppleLatin", "SuMoApple0", "SuMoApple1", "SuMoApple2", "SuMoApple3", "SuMoApple4", sans-serif',
    mono: '"SF Mono", "SuMoAppleLatin", ui-monospace, "JetBrains Mono", monospace'
  },
  {
    id: 'kaiti',
    label: '楷书字体',
    labelEn: 'Kaiti Brush',
    desc: '温润楷体笔韵（霞鹜文楷）',
    descEn: 'Classic Kaiti brush calligraphy (LXGW WenKai)',
    sans: '"Kaiti SC", "STKaiti", "SuMoKaiti0", "SuMoKaiti1", "SuMoKaiti2", "SuMoKaiti3", "SuMoKaiti4", "KaiTi", "AR PL UKai CN", serif',
    mono: '"SuMoKaiti0", "JetBrains Mono", ui-monospace, monospace'
  },
  {
    id: 'cursive',
    label: '草书字体',
    labelEn: 'Cursive Script',
    desc: '飘逸行草书风（龙藏草书）',
    descEn: 'Expressive Chinese cursive brush (Long Cang)',
    sans: '"SuMoCursive0", "SuMoCursive1", "SuMoCursive2", "SuMoCursive3", "SuMoCursive4", "Xingkai SC", "STXingkai", cursive',
    mono: '"SuMoCursive0", "JetBrains Mono", ui-monospace, monospace'
  },
  {
    id: 'songti',
    label: '宋体',
    labelEn: 'Songti Serif',
    desc: '端庄典雅印刷宋体（思源宋体）',
    descEn: 'Editorial Songti serif (Noto Serif SC)',
    sans: '"Songti SC", "STSong", "SuMoSongti0", "SuMoSongti1", "SuMoSongti2", "SuMoSongti3", "SuMoSongti4", "Noto Serif CJK SC", "AR PL UMing CN", serif',
    mono: '"SuMoSongti0", "JetBrains Mono", ui-monospace, monospace'
  }
]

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
  const raw = localStorage.getItem(key)
  if (raw === null || raw.trim() === '') return fallback
  const parsed = Number(raw)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(max, Math.max(min, parsed))
}

export const useSettingStore = defineStore('setting', () => {
  const themeMode = ref<ThemeMode>(readStored(THEME_MODE_KEY, ['light', 'dark'] as const, 'light'))
  const themeTransitionStyle = ref<ThemeTransitionStyle>(
    readStored(THEME_TRANSITION_STYLE_KEY, VALID_THEME_TRANSITION_STYLES, 'wave')
  )
  const glassEdgeEffect = ref<GlassEdgeEffect>(
    readStored(GLASS_EDGE_EFFECT_KEY, VALID_GLASS_EDGE_EFFECTS, 'accent')
  )
  const microFxEnabled = ref<boolean>(
    typeof localStorage !== 'undefined' ? localStorage.getItem(MICRO_FX_ENABLED_KEY) !== 'false' : true
  )
  const accentTheme = ref<AccentTheme>(readStored(ACCENT_KEY, VALID_ACCENTS, 'cobalt'))
  const accentHue = ref<number>(
    normalizeHue(
      readStoredNumber(
        ACCENT_HUE_KEY,
        0,
        359,
        accentTheme.value === 'custom' ? 211 : ACCENT_PRESET_HUES[accentTheme.value]
      )
    )
  )
  const graphicScale = ref<GraphicScale>(readStored(GRAPHIC_SCALE_KEY, VALID_SCALES, 'md'))
  const caseCardScale = ref<CaseCardScale>(readStored(CASE_CARD_SCALE_KEY, VALID_CASE_CARD_SCALES, 'comfortable'))
  const detailPaneWidth = ref<number>(readStoredWidth())
  const detailExpanded = ref<boolean>(false)
  const sidebarCollapsed = ref<boolean>(false)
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
  const uiFontSize = ref<number>(
    Math.round(readStoredNumber(UI_FONT_SIZE_KEY, MIN_UI_FONT_SIZE, MAX_UI_FONT_SIZE, DEFAULT_UI_FONT_SIZE))
  )
  const formulaFontSize = ref<number>(
    Math.round(
      readStoredNumber(FORMULA_FONT_SIZE_KEY, MIN_FORMULA_FONT_SIZE, MAX_FORMULA_FONT_SIZE, DEFAULT_FORMULA_FONT_SIZE)
    )
  )
  const fontFamilyPreset = ref<FontFamilyPreset>(readStored(FONT_FAMILY_KEY, VALID_FONT_FAMILIES, 'system'))
  const locale = ref<AppLocale>(readStored(LOCALE_KEY, VALID_LOCALES, 'zh-CN'))
  const formulaBottomColor = ref<WcaColorId>(readStored(FORMULA_BOTTOM_COLOR_KEY, ALL_WCA_COLORS, 'white'))
  const formulaFrontColor = ref<WcaColorId>(
    (() => {
      const validFronts = getValidFrontColors(formulaBottomColor.value)
      const stored = readStored(FORMULA_FRONT_COLOR_KEY, ALL_WCA_COLORS, validFronts[0])
      return validFronts.includes(stored) ? stored : validFronts[0]
    })()
  )
  // Default ON: stage-based neutral gray masking hides irrelevant pieces so beginners never get misled
  const formulaFocusMask = ref<boolean>(
    typeof localStorage !== 'undefined' ? localStorage.getItem(FORMULA_FOCUS_MASK_KEY) !== 'false' : true
  )
  const validFormulaFrontColors = computed<readonly WcaColorId[]>(() => getValidFrontColors(formulaBottomColor.value))
  const formulaColorPalette = computed<CubeColorPalette>(() =>
    resolveCubeColorPalette(formulaBottomColor.value, formulaFrontColor.value)
  )
  const customLetterImages = ref<Record<string, LetterImageRecord>>({})

  function applyThemeToDocument() {
    if (typeof document === 'undefined') return
    const root = document.documentElement
    root.setAttribute('data-theme-mode', themeMode.value)
    root.setAttribute('data-accent', accentTheme.value)
    root.setAttribute('data-glass-style', themeTransitionStyle.value)
    root.setAttribute('data-glass-edge', glassEdgeEffect.value)
    root.setAttribute('data-micro-fx', microFxEnabled.value ? 'on' : 'off')
    root.setAttribute('data-font-family', fontFamilyPreset.value)
    root.setAttribute('data-locale', locale.value)
    root.setAttribute('data-platform', isAndroidNative() ? 'android' : 'desktop')
    root.lang = locale.value
    root.removeAttribute('data-material')
    root.removeAttribute('data-glass-intensity')

    const family = FONT_FAMILY_OPTIONS.find((item) => item.id === fontFamilyPreset.value) ?? FONT_FAMILY_OPTIONS[0]
    root.style.fontSize = `${uiFontSize.value}px`
    root.style.setProperty('--cb-formula-font-size', `${formulaFontSize.value}px`)
    root.style.setProperty('--cb-font-sans', family.sans)
    root.style.setProperty('--cb-font-mono', family.mono)

    if (accentTheme.value === 'custom') {
      const tokens = computeCalibratedAccentTokens(accentHue.value, themeMode.value)
      root.style.setProperty('--accent', tokens.accent)
      root.style.setProperty('--accent-hover', tokens.hover)
      root.style.setProperty('--accent-fg', tokens.fg)
      root.style.setProperty('--accent-soft', tokens.soft)
      root.style.setProperty('--focus-ring', tokens.ring)
    } else {
      root.style.removeProperty('--accent')
      root.style.removeProperty('--accent-hover')
      root.style.removeProperty('--accent-fg')
      root.style.removeProperty('--accent-soft')
      root.style.removeProperty('--focus-ring')
    }

    void syncNativeStatusBar(themeMode.value)
  }

  function setThemeMode(mode: ThemeMode) {
    themeMode.value = mode
    if (typeof localStorage !== 'undefined') localStorage.setItem(THEME_MODE_KEY, mode)
    applyThemeToDocument()
  }

  function setThemeTransitionStyle(style: ThemeTransitionStyle) {
    if (!VALID_THEME_TRANSITION_STYLES.includes(style)) return
    themeTransitionStyle.value = style
    if (typeof localStorage !== 'undefined') localStorage.setItem(THEME_TRANSITION_STYLE_KEY, style)
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-glass-style', style)
    }
  }

  function setGlassEdgeEffect(effect: GlassEdgeEffect) {
    if (!VALID_GLASS_EDGE_EFFECTS.includes(effect)) return
    glassEdgeEffect.value = effect
    if (typeof localStorage !== 'undefined') localStorage.setItem(GLASS_EDGE_EFFECT_KEY, effect)
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-glass-edge', effect)
    }
  }

  function setAccentTheme(accent: AccentTheme) {
    accentTheme.value = accent
    if (accent !== 'custom' && accent !== 'mono') {
      accentHue.value = ACCENT_PRESET_HUES[accent]
      if (typeof localStorage !== 'undefined') localStorage.setItem(ACCENT_HUE_KEY, String(accentHue.value))
    }
    if (typeof localStorage !== 'undefined') localStorage.setItem(ACCENT_KEY, accent)
    applyThemeToDocument()
  }

  function setAccentHue(hue: number) {
    const normalized = normalizeHue(hue)
    accentHue.value = normalized
    accentTheme.value = 'custom'
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ACCENT_HUE_KEY, String(normalized))
      localStorage.setItem(ACCENT_KEY, 'custom')
    }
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

  function setCaseCardScale(scale: CaseCardScale) {
    if (!VALID_CASE_CARD_SCALES.includes(scale)) return
    caseCardScale.value = scale
    if (typeof localStorage !== 'undefined') localStorage.setItem(CASE_CARD_SCALE_KEY, scale)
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

  function toggleSidebarCollapsed(force?: boolean) {
    sidebarCollapsed.value = typeof force === 'boolean' ? force : !sidebarCollapsed.value
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(sidebarCollapsed.value))
    }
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

  function setUiFontSize(size: number) {
    const clamped = Math.min(MAX_UI_FONT_SIZE, Math.max(MIN_UI_FONT_SIZE, Math.round(size)))
    uiFontSize.value = clamped
    if (typeof localStorage !== 'undefined') localStorage.setItem(UI_FONT_SIZE_KEY, String(clamped))
    applyThemeToDocument()
  }

  function setFormulaFontSize(size: number) {
    const clamped = Math.min(MAX_FORMULA_FONT_SIZE, Math.max(MIN_FORMULA_FONT_SIZE, Math.round(size)))
    formulaFontSize.value = clamped
    if (typeof localStorage !== 'undefined') localStorage.setItem(FORMULA_FONT_SIZE_KEY, String(clamped))
    applyThemeToDocument()
  }

  function setFontFamilyPreset(preset: FontFamilyPreset) {
    fontFamilyPreset.value = preset
    if (typeof localStorage !== 'undefined') localStorage.setItem(FONT_FAMILY_KEY, preset)
    applyThemeToDocument()
  }

  function setLocale(next: AppLocale) {
    locale.value = next
    if (typeof localStorage !== 'undefined') localStorage.setItem(LOCALE_KEY, next)
    applyThemeToDocument()
  }

  function toggleLocale() {
    setLocale(locale.value === 'zh-CN' ? 'en-US' : 'zh-CN')
  }

  function setFormulaBottomColor(bottom: WcaColorId) {
    if (!ALL_WCA_COLORS.includes(bottom)) return
    formulaBottomColor.value = bottom
    const validFronts = getValidFrontColors(bottom)
    if (!validFronts.includes(formulaFrontColor.value)) {
      formulaFrontColor.value = validFronts[0]
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(FORMULA_BOTTOM_COLOR_KEY, formulaBottomColor.value)
      localStorage.setItem(FORMULA_FRONT_COLOR_KEY, formulaFrontColor.value)
    }
  }

  function setFormulaFrontColor(front: WcaColorId) {
    const validFronts = getValidFrontColors(formulaBottomColor.value)
    if (!validFronts.includes(front)) return
    formulaFrontColor.value = front
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(FORMULA_FRONT_COLOR_KEY, front)
    }
  }

  function resetFormulaColorScheme() {
    formulaBottomColor.value = 'white'
    formulaFrontColor.value = 'green'
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(FORMULA_BOTTOM_COLOR_KEY, 'white')
      localStorage.setItem(FORMULA_FRONT_COLOR_KEY, 'green')
    }
  }

  function setFormulaFocusMask(enabled: boolean) {
    formulaFocusMask.value = Boolean(enabled)
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(FORMULA_FOCUS_MASK_KEY, String(formulaFocusMask.value))
    }
  }

  function setMicroFxEnabled(enabled: boolean) {
    microFxEnabled.value = Boolean(enabled)
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(MICRO_FX_ENABLED_KEY, String(microFxEnabled.value))
    }
    applyThemeToDocument()
  }

  function toggleFormulaFocusMask() {
    setFormulaFocusMask(!formulaFocusMask.value)
  }

  function resetTypographyDefaults() {
    uiFontSize.value = DEFAULT_UI_FONT_SIZE
    formulaFontSize.value = DEFAULT_FORMULA_FONT_SIZE
    fontFamilyPreset.value = 'system'
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(UI_FONT_SIZE_KEY, String(DEFAULT_UI_FONT_SIZE))
      localStorage.setItem(FORMULA_FONT_SIZE_KEY, String(DEFAULT_FORMULA_FONT_SIZE))
      localStorage.setItem(FONT_FAMILY_KEY, 'system')
    }
    applyThemeToDocument()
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
    themeTransitionStyle,
    glassEdgeEffect,
    microFxEnabled,
    accentTheme,
    accentHue,
    graphicScale,
    caseCardScale,
    detailPaneWidth,
    detailExpanded,
    sidebarCollapsed,
    cube3dSpeed,
    cube3dZoom,
    cube3dStageSize,
    timerTriggerKey,
    timerMouseEnabled,
    uiFontSize,
    formulaFontSize,
    fontFamilyPreset,
    locale,
    formulaBottomColor,
    formulaFrontColor,
    formulaFocusMask,
    validFormulaFrontColors,
    formulaColorPalette,
    customLetterImages,
    applyThemeToDocument,
    setThemeMode,
    setThemeTransitionStyle,
    setGlassEdgeEffect,
    setMicroFxEnabled,
    setAccentTheme,
    setAccentHue,
    applyMonochromePreset,
    setGraphicScale,
    setCaseCardScale,
    setDetailPaneWidth,
    toggleDetailExpanded,
    toggleSidebarCollapsed,
    setCube3dSpeed,
    setCube3dZoom,
    setCube3dStageSize,
    setTimerTriggerKey,
    setTimerMouseEnabled,
    setUiFontSize,
    setFormulaFontSize,
    setFontFamilyPreset,
    setLocale,
    toggleLocale,
    setFormulaBottomColor,
    setFormulaFrontColor,
    resetFormulaColorScheme,
    setFormulaFocusMask,
    toggleFormulaFocusMask,
    resetTypographyDefaults,
    loadLetterImages,
    saveCustomLetterImage,
    resetCustomLetterImage,
    resolveMoveIconSrc
  }
})
