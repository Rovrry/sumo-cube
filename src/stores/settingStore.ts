import { defineStore } from 'pinia'
import { ref } from 'vue'
import { db } from '@/db'
import { resolveCanonicalMove } from '@/config/cubeModes'
import { getBundledMoveSvg } from '@/core/moveAssets'
import { sanitizeSvg, svgToDataUri } from '@/core/svgSanitizer'
import type { AccentTheme, CubeMode, LetterImageRecord, ThemeMode } from '@/types/domain'

const THEME_MODE_KEY = 'cubebase-theme-mode'
const ACCENT_KEY = 'cubebase-accent-theme'

export const useSettingStore = defineStore('setting', () => {
  const themeMode = ref<ThemeMode>(
    (typeof localStorage !== 'undefined' && localStorage.getItem(THEME_MODE_KEY) === 'dark') ? 'dark' : 'light'
  )
  const accentTheme = ref<AccentTheme>(
    ((typeof localStorage !== 'undefined' ? localStorage.getItem(ACCENT_KEY) : null) as AccentTheme) || 'cobalt'
  )
  const customLetterImages = ref<Record<string, LetterImageRecord>>({})

  function applyThemeToDocument() {
    if (typeof document === 'undefined') return
    const root = document.documentElement
    root.setAttribute('data-theme-mode', themeMode.value)
    root.setAttribute('data-accent', accentTheme.value)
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
    customLetterImages,
    applyThemeToDocument,
    setThemeMode,
    setAccentTheme,
    loadLetterImages,
    saveCustomLetterImage,
    resetCustomLetterImage,
    resolveMoveIconSrc
  }
})
