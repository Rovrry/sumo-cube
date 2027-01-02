<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { AlertTriangle, Check, ChevronDown, ChevronRight, Download, Info, Languages, Palette, RefreshCw, RotateCcw, Save, ShieldCheck, Sparkles, Trash2, Type, Upload, Waves, X } from 'lucide-vue-next'
import AiModelConfigCard from '@/components/ai/AiModelConfigCard.vue'
import BottomColorBar from '@/components/common/BottomColorBar.vue'
import GlassLens from '@/components/common/GlassLens.vue'
import GravityFontSlider from '@/components/common/GravityFontSlider.vue'
import KeycapLocaleToggle from '@/components/common/KeycapLocaleToggle.vue'
import LiquidGlassDialog from '@/components/common/LiquidGlassDialog.vue'
import LiquidHueSlider from '@/components/common/LiquidHueSlider.vue'
import PixelThemeToggle from '@/components/common/PixelThemeToggle.vue'
import { ALL_MODES, MODE_LABELS, MODE_SHORT_LABELS, getModeLetters } from '@/config/cubeModes'
import { db } from '@/db'
import { resetCubeModesData, restoreMissingPresets } from '@/db/seed'
import { useI18n } from '@/i18n'
import { useAiMascotStore } from '@/stores/aiMascotStore'
import { useCubeModeStore } from '@/stores/cubeModeStore'
import { useLibraryStore } from '@/stores/libraryStore'
import {
  FONT_FAMILY_OPTIONS,
  MAX_FORMULA_FONT_SIZE,
  MAX_UI_FONT_SIZE,
  MIN_FORMULA_FONT_SIZE,
  MIN_UI_FONT_SIZE,
  useSettingStore
} from '@/stores/settingStore'
import { useUiStore } from '@/stores/uiStore'
import { createLocalSnapshot, exportAllDataJson, importDataJsonWithSnapshot } from '@/utils/backupCodec'
import { processUploadedImage } from '@/utils/imageHandler'
import { useViewportLayout } from '@/utils/mobileEnv'
import { useCylinderScroll } from '@/utils/useCylinderScroll'
import { platformBridge } from '@/utils/platformBridge'
import { ACCENT_SWEEP_PALETTES, buildHueSweepPalette, resolveNextThemeMode, runLiquidThemeSweep, warmLiquidThemeSweep } from '@/utils/themeTransition'
import type { BackupRecord, CubeMode, GlassEdgeEffect, ThemeTransitionStyle } from '@/types/domain'

const { t, isEn } = useI18n()
const mascot = useAiMascotStore()
const modeStore = useCubeModeStore()
const library = useLibraryStore()
const settings = useSettingStore()
const ui = useUiStore()
const { isNarrowPhone } = useViewportLayout()

// Draft font sizes during slider drag: keeps the entire Settings page layout rock-steady
// while dragging (no jarring rem reflow under the finger), updating Live Preview in real time
// and committing globally only on release / preset tap.
const draftUiFontSize = ref<number>(settings.uiFontSize)
const draftFormulaFontSize = ref<number>(settings.formulaFontSize)

watch(
  () => settings.uiFontSize,
  (val) => {
    draftUiFontSize.value = val
  }
)
watch(
  () => settings.formulaFontSize,
  (val) => {
    draftFormulaFontSize.value = val
  }
)

// 3D Vertical Cylinder Perspective Scroll Controller for Settings Cards
const settingsScrollRef = ref<HTMLDivElement | null>(null)
const { updateNow: updateCylinderCards, scheduleUpdate: scheduleCylinderUpdate } = useCylinderScroll(
  settingsScrollRef,
  { itemSelector: '.cb-pref-group' }
)

type SettingsPaneId = 'all' | 'appearance' | 'ai' | 'data' | 'notation'

const activePane = ref<SettingsPaneId>('all')
const SETTINGS_PANES: ReadonlyArray<{
  id: SettingsPaneId
  label: string
  labelShort: string
  labelEn: string
  labelEnShort: string
}> = [
  { id: 'all', label: '全部设置', labelShort: '全部', labelEn: 'All', labelEnShort: 'All' },
  { id: 'appearance', label: '语言与外观', labelShort: '外观', labelEn: 'Appearance', labelEnShort: 'Look' },
  { id: 'ai', label: 'AI 模型', labelShort: 'AI', labelEn: 'AI Coach', labelEnShort: 'AI' },
  { id: 'data', label: '数据备份', labelShort: '数据', labelEn: 'Backups', labelEnShort: 'Data' },
  { id: 'notation', label: '动作图示', labelShort: '图示', labelEn: 'Notation', labelEnShort: 'Icons' }
]

const activeLetterMode = ref<CubeMode>(modeStore.currentMode)
const letterMapExpanded = ref(false)
const backups = ref<BackupRecord[]>([])
const busy = ref(false)
const isDark = computed(() => settings.themeMode === 'dark')

// Secondary Reset Formula Library Modal state (defaults to current mode only, never defaults to reset-all)
type ResetScope = 'specific' | 'all'
const resetModalOpen = ref(false)
const resetScope = ref<ResetScope>('specific')
const selectedResetModes = ref<CubeMode[]>([modeStore.currentMode])
const resetBusy = ref(false)

const effectiveResetModes = computed<CubeMode[]>(() =>
  resetScope.value === 'all'
    ? [...ALL_MODES]
    : ALL_MODES.filter((m) => selectedResetModes.value.includes(m))
)

const resetConfirmLabel = computed(() => {
  if (resetBusy.value) return isEn.value ? 'Resetting...' : '正在重置...'
  if (resetScope.value === 'all') {
    return isEn.value ? 'Reset All (2×2 / 3×3 / 4×4)' : '确认重置全部（2×2 / 3×3 / 4×4）'
  }
  const targets = effectiveResetModes.value
  if (targets.length === 0) {
    return isEn.value ? 'Select at least 1 puzzle' : '请至少选择一个阶数'
  }
  if (targets.length === 1) {
    return isEn.value
      ? `Reset ${MODE_SHORT_LABELS[targets[0]]}`
      : `确认重置（${MODE_LABELS[targets[0]]}）`
  }
  return isEn.value
    ? `Reset ${targets.length} Selected Puzzles`
    : `确认重置所选 ${targets.length} 个阶数`
})

function modalDividerStyle() {
  return {
    borderColor: isDark.value ? 'rgba(255, 255, 255, 0.12)' : 'rgba(15, 23, 42, 0.09)'
  }
}

function openResetModal() {
  resetScope.value = 'specific'
  selectedResetModes.value = [modeStore.currentMode]
  resetModalOpen.value = true
}

function closeResetModal() {
  if (resetBusy.value) return
  resetModalOpen.value = false
}

function selectResetScope(scope: ResetScope) {
  resetScope.value = scope
  if (scope === 'specific' && selectedResetModes.value.length === 0) {
    selectedResetModes.value = [modeStore.currentMode]
  }
}

function toggleResetMode(mode: CubeMode) {
  resetScope.value = 'specific'
  const exists = selectedResetModes.value.includes(mode)
  if (exists) {
    selectedResetModes.value = selectedResetModes.value.filter((m) => m !== mode)
  } else {
    selectedResetModes.value = ALL_MODES.filter((m) => m === mode || selectedResetModes.value.includes(m))
  }
}

function handleSettingsEsc(e: KeyboardEvent) {
  if (e.key === 'Escape' && resetModalOpen.value) {
    closeResetModal()
  }
}

const letters = computed(() => getModeLetters(activeLetterMode.value))

function toggleLetterMapExpanded() {
  letterMapExpanded.value = !letterMapExpanded.value
  void nextTick(() => updateCylinderCards())
}

const TRANSITION_STYLES: ReadonlyArray<{
  id: ThemeTransitionStyle
  label: string
  labelEn: string
}> = [
  { id: 'wave', label: '液态折射波', labelEn: 'Distortion Wave' },
  { id: 'band', label: '液态光幕', labelEn: 'Luminous Band' }
]

const GLASS_EDGE_EFFECTS: ReadonlyArray<{
  id: GlassEdgeEffect
  label: string
  labelEn: string
  previewGradient: string
}> = [
  {
    id: 'clean',
    label: '纯净玻璃',
    labelEn: 'Clean Crystal',
    previewGradient: 'linear-gradient(90deg, rgba(148,163,184,0.35), rgba(255,255,255,0.95), rgba(148,163,184,0.35))'
  },
  {
    id: 'accent',
    label: '主题流光',
    labelEn: 'Accent Glow',
    previewGradient: 'linear-gradient(135deg, color-mix(in srgb, var(--accent) 45%, #ffffff), var(--accent), color-mix(in srgb, var(--accent) 65%, #ffffff))'
  }
]

function handleLiveHueUpdate(hue: number) {
  settings.setAccentHue(hue)
}

function handleToggleMonoAccent(event?: MouseEvent) {
  const control = (event?.currentTarget as Element | null) ?? null
  if (settings.accentTheme === 'mono') {
    void runLiquidThemeSweep(
      async () => {
        settings.setAccentHue(settings.accentHue)
        await nextTick()
      },
      {
        control,
        targetMode: settings.themeMode,
        targetAccent: 'custom',
        colors: buildHueSweepPalette(settings.accentHue),
        style: settings.themeTransitionStyle
      }
    )
    return
  }
  void runLiquidThemeSweep(
    async () => {
      settings.setAccentTheme('mono')
      await nextTick()
    },
    {
      control,
      targetMode: settings.themeMode,
      targetAccent: 'mono',
      colors: ACCENT_SWEEP_PALETTES.mono,
      style: settings.themeTransitionStyle
    }
  )
}

function previewThemeSweep(event?: MouseEvent) {
  const nextMode = resolveNextThemeMode(settings.themeMode)
  const control = (event?.currentTarget as Element | null) ?? null
  void runLiquidThemeSweep(
    async () => {
      settings.setThemeMode(nextMode)
      await nextTick()
    },
    {
      control,
      targetMode: nextMode,
      style: settings.themeTransitionStyle
    }
  )
}

const UI_FONT_PRESETS = [
  { label: '偏小', labelEn: 'Small', size: 14 },
  { label: '标准', labelEn: 'Default', size: 16 },
  { label: '舒适', labelEn: 'Comfort', size: 18 },
  { label: '大号', labelEn: 'Large', size: 20 }
]

const FORMULA_FONT_PRESETS = [
  { label: '紧凑', labelEn: 'Compact', size: 16 },
  { label: '标准', labelEn: 'Default', size: 19 },
  { label: '清晰', labelEn: 'Clear', size: 23 },
  { label: '超大', labelEn: 'XL', size: 28 }
]

const uiFontTiers = computed(() =>
  isEn.value
    ? [
        { maxRatio: 0.12, label: 'Thin', weight: 200 },
        { maxRatio: 0.32, label: 'Light', weight: 300 },
        { maxRatio: 0.54, label: 'Regular', weight: 400 },
        { maxRatio: 0.78, label: 'Medium', weight: 600 },
        { maxRatio: 0.96, label: 'Bold', weight: 800 },
        { maxRatio: 1.01, label: 'Too big', weight: 900 }
      ]
    : [
        { maxRatio: 0.12, label: '极细', weight: 200 },
        { maxRatio: 0.32, label: '偏小', weight: 300 },
        { maxRatio: 0.54, label: '标准', weight: 400 },
        { maxRatio: 0.78, label: '舒适', weight: 600 },
        { maxRatio: 0.96, label: '大号', weight: 800 },
        { maxRatio: 1.01, label: '超大', weight: 900 }
      ]
)

const formulaFontTiers = computed(() =>
  isEn.value
    ? [
        { maxRatio: 0.14, label: 'Thin', weight: 200 },
        { maxRatio: 0.34, label: 'Light', weight: 300 },
        { maxRatio: 0.55, label: 'Regular', weight: 400 },
        { maxRatio: 0.78, label: 'Bold', weight: 700 },
        { maxRatio: 0.96, label: 'Black', weight: 900 },
        { maxRatio: 1.01, label: 'Too big', weight: 900 }
      ]
    : [
        { maxRatio: 0.14, label: '紧凑', weight: 200 },
        { maxRatio: 0.34, label: '轻盈', weight: 300 },
        { maxRatio: 0.55, label: '标准', weight: 400 },
        { maxRatio: 0.78, label: '清晰', weight: 700 },
        { maxRatio: 0.96, label: '醒目', weight: 900 },
        { maxRatio: 1.01, label: '超重', weight: 900 }
      ]
)

function modeDisplayLabel(mode: CubeMode): string {
  return isEn.value ? MODE_SHORT_LABELS[mode] : MODE_LABELS[mode]
}

async function refreshBackups() {
  backups.value = await db.backups.orderBy('createdAt').reverse().toArray()
}

onMounted(async () => {
  window.addEventListener('keydown', handleSettingsEsc)
  await settings.loadLetterImages()
  await refreshBackups()
  await nextTick()
  updateCylinderCards()
})

onUnmounted(() => {
  window.removeEventListener('keydown', handleSettingsEsc)
})

watch(activePane, () => {
  void nextTick(() => {
    if (settingsScrollRef.value) settingsScrollRef.value.scrollTop = 0
    updateCylinderCards()
  })
})

async function handleExportJson() {
  busy.value = true
  try {
    const json = await exportAllDataJson()
    const dateTag = new Date().toISOString().slice(0, 10)
    const res = await platformBridge.exportJsonFile(`sumo-cube-backup-${dateTag}.json`, json)
    if (!res.canceled) {
      ui.notify('备份文件导出成功', 'success')
    }
  } catch (err) {
    ui.notify(err instanceof Error ? err.message : '导出失败', 'error')
  } finally {
    busy.value = false
  }
}

async function handleImportJson() {
  const ok = await ui.confirm({
    title: '导入备份并覆盖当前数据',
    message: '导入会覆盖当前全部模块、状态、公式与自定义字母图片。\n系统会在导入前自动为你保存一份本地安全快照，确定继续？',
    confirmText: '选择文件导入',
    danger: true
  })
  if (!ok) return

  busy.value = true
  try {
    const picked = await platformBridge.importJsonFile()
    if (picked.canceled || !picked.content) return
    const result = await importDataJsonWithSnapshot(picked.content)
    await library.loadMode(modeStore.currentMode)
    await settings.loadLetterImages()
    await refreshBackups()
    ui.notify(
      `已导入 ${result.importedStates} 个状态${result.legacyAdapted ? '（已自动兼容旧版格式）' : ''}`,
      'success'
    )
  } catch (err) {
    ui.notify(err instanceof Error ? err.message : '导入失败', 'error')
  } finally {
    busy.value = false
  }
}

async function handleCreateSnapshot() {
  await createLocalSnapshot(`手动快照 ${new Date().toLocaleString('zh-CN')}`, '用户手动创建')
  await refreshBackups()
  ui.notify('已创建本地快照', 'success')
}

async function handleRestoreSnapshot(snap: BackupRecord) {
  const ok = await ui.confirm({
    title: '还原本地快照',
    message: `确定从“${snap.name}”还原全部数据？还原前系统会自动保存当前状态的新快照。`,
    confirmText: '确认还原',
    danger: true
  })
  if (!ok) return
  try {
    await importDataJsonWithSnapshot(snap.dataJson)
    await library.loadMode(modeStore.currentMode)
    await settings.loadLetterImages()
    await refreshBackups()
    ui.notify('已成功还原快照', 'success')
  } catch (err) {
    ui.notify(err instanceof Error ? err.message : '还原失败', 'error')
  }
}

async function handleDeleteSnapshot(snap: BackupRecord) {
  if (!snap.id) return
  await db.backups.delete(snap.id)
  await refreshBackups()
  ui.notify('已删除快照', 'info')
}

async function handleRestoreMissingPresets() {
  const res = await restoreMissingPresets()
  await library.loadMode(modeStore.currentMode)
  if (res.addedStates === 0 && res.addedSets === 0) {
    ui.notify(
      isEn.value
        ? 'All built-in presets (2×2 24 + 3×3 LBL/CFOP/Roux/ZB/COLL/WV 302 + 4×4 18, 344 cases) are already complete.'
        : '全阶内置预设（二阶 24 态 + 三阶 302 态含新版七步层先法与 ZB/COLL/WV + 四阶 18 态，共 344 态）均已完整存在，无需补充',
      'info'
    )
  } else {
    ui.notify(
      isEn.value
        ? `Restored ${res.addedStates} missing preset cases and ${res.addedSets} groups (custom edits kept).`
        : `已补充 ${res.addedStates} 个缺失预设状态与 ${res.addedSets} 个分组（保留了你的全部自定义修改）`,
      'success'
    )
  }
}

async function handleConfirmResetModes() {
  const targets = effectiveResetModes.value
  if (targets.length === 0 || resetBusy.value) return
  resetBusy.value = true
  try {
    const isResetAll = resetScope.value === 'all' || targets.length === ALL_MODES.length
    const snapshotLabel = isResetAll
      ? '重置全部阶数前自动快照'
      : `重置 ${targets.join(' / ')} 前自动快照`
    await createLocalSnapshot(snapshotLabel)
    await resetCubeModesData(targets)
    await library.loadMode(modeStore.currentMode)
    await settings.loadLetterImages()
    await refreshBackups()
    resetModalOpen.value = false
    if (isResetAll) {
      ui.notify(
        isEn.value
          ? 'All puzzles (2×2 / 3×3 / 4×4) have been reset to defaults.'
          : '全部阶数（2×2 / 3×3 / 4×4）已恢复初始数据',
        'success'
      )
    } else {
      const joined = targets.map((m) => modeDisplayLabel(m)).join(isEn.value ? ', ' : '、')
      ui.notify(
        isEn.value ? `${joined} reset to initial defaults.` : `${joined} 已恢复初始数据`,
        'success'
      )
    }
  } catch (err) {
    ui.notify(err instanceof Error ? err.message : '重置失败', 'error')
  } finally {
    resetBusy.value = false
  }
}

async function handleUploadLetterIcon(letter: string, event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try {
    const processed = await processUploadedImage(file)
    await settings.saveCustomLetterImage(activeLetterMode.value, letter, processed.image, processed.imageType)
    ui.notify(`已更新字母 ${letter} 动作图示`, 'success')
  } catch (err) {
    ui.notify(err instanceof Error ? err.message : '上传失败', 'error')
  } finally {
    input.value = ''
  }
}

async function handleResetLetterIcon(letter: string) {
  await settings.resetCustomLetterImage(activeLetterMode.value, letter)
  ui.notify(`已恢复字母 ${letter} 默认图示`, 'info')
}
</script>

<template>
  <div class="flex h-full flex-1 flex-col overflow-hidden bg-[var(--bg-canvas)]">
    <!-- MOBILE HEADER: Compact Balanced Title + Full-Width 5-Equal-Column Segmented Bar (Zero Horizontal Scroll) -->
    <header
      v-if="isNarrowPhone"
      data-testid="settings-mobile-header"
      class="shrink-0 bg-[var(--bg-canvas)] px-4 pb-2.5"
      :style="{ paddingTop: 'calc(var(--cb-safe-top, env(safe-area-inset-top, 0px)) + 12px)' }"
    >
      <div class="flex items-center justify-between gap-2.5 px-0.5">
        <div class="min-w-0">
          <h1 class="truncate text-[16.5px] font-semibold tracking-tight leading-snug" style="color: var(--text-primary)">
            {{ t('settings.title') }}
          </h1>
        </div>
        <button
          type="button"
          data-testid="settings-about-btn"
          :aria-label="isEn ? 'About' : '关于'"
          class="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-3 text-[12px] font-medium transition-transform active:scale-95"
          style="background: var(--bg-surface); border-color: var(--border-subtle); color: var(--text-secondary)"
          @click="ui.openAbout()"
        >
          <Info class="h-3.5 w-3.5" aria-hidden="true" />
          <span>{{ isEn ? 'About' : '关于' }}</span>
        </button>
      </div>

      <nav
        role="radiogroup"
        aria-orientation="horizontal"
        data-testid="settings-pane-nav"
        data-glass-host=""
        :aria-label="isEn ? 'Settings Sections' : '设置分类导航'"
        class="cb-segmented mt-2.5 grid w-full grid-cols-5 items-center gap-0.5 rounded-2xl p-1"
        style="--cb-segmented-inactive-color: var(--text-secondary)"
      >
        <GlassLens
          :value="activePane"
          orientation="horizontal"
          :disabled="false"
        />
        <button
          v-for="pane in SETTINGS_PANES"
          :key="pane.id"
          type="button"
          role="radio"
          :aria-checked="activePane === pane.id"
          :data-testid="`settings-pane-${pane.id}`"
          class="relative flex h-9 min-w-0 cursor-pointer select-none items-center justify-center whitespace-nowrap rounded-xl px-1 text-[12.5px] font-medium transition-all"
          :style="activePane === pane.id ? { color: 'var(--accent)', fontWeight: 600 } : { color: 'var(--text-secondary)' }"
          @click="activePane = pane.id"
        >
          <span
            v-if="activePane === pane.id"
            aria-hidden="true"
            data-glass-highlight=""
            class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-xl"
          />
          <span class="relative z-20 truncate">{{ isEn ? pane.labelEnShort : pane.labelShort }}</span>
        </button>
      </nav>
    </header>

    <!-- DESKTOP / TABLET HEADER: macOS System Settings Sticky Top Toolbar with Pane Switcher -->
    <header v-else class="cb-toolbar shrink-0 px-6 py-3">
      <div class="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3">
        <div class="flex min-w-0 items-center justify-between gap-2">
          <h1 class="truncate text-[17px] font-semibold tracking-tight" style="color: var(--text-primary)">
            {{ t('settings.title') }}
          </h1>
          <button
            type="button"
            data-testid="settings-about-btn"
            class="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-xl border px-2.5 text-xs font-medium transition-transform active:scale-95"
            style="background: var(--bg-surface-muted); border-color: var(--border-subtle); color: var(--text-secondary)"
            @click="ui.openAbout()"
          >
            <Info class="h-3.5 w-3.5" />
            <span>{{ isEn ? 'About' : '关于' }}</span>
          </button>
        </div>

        <div>
          <nav
            role="radiogroup"
            aria-orientation="horizontal"
            data-testid="settings-pane-nav"
            data-glass-host=""
            :aria-label="isEn ? 'Settings Sections' : '设置分类导航'"
            class="cb-segmented flex flex-wrap items-center gap-0.5"
            style="--cb-segmented-inactive-color: var(--text-secondary)"
          >
            <GlassLens
              :value="activePane"
              orientation="horizontal"
              :disabled="false"
            />
            <button
              v-for="pane in SETTINGS_PANES"
              :key="pane.id"
              type="button"
              role="radio"
              :aria-checked="activePane === pane.id"
              :data-testid="`settings-pane-${pane.id}`"
              class="relative shrink-0 cursor-pointer select-none whitespace-nowrap rounded-[7px] px-2.5 py-1 text-xs font-medium transition-all"
              :style="activePane === pane.id ? { color: 'var(--accent)', fontWeight: 600 } : { color: 'var(--text-secondary)' }"
              @click="activePane = pane.id"
            >
              <span
                v-if="activePane === pane.id"
                aria-hidden="true"
                data-glass-highlight=""
                class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-[7px]"
              />
              <span class="relative z-20">{{ isEn ? pane.labelEn : pane.label }}</span>
            </button>
          </nav>
        </div>
      </div>
    </header>

    <div
      ref="settingsScrollRef"
      data-testid="settings-cylinder-scroll"
      class="cb-scroll cb-settings-cylinder-scroll relative flex-1 overflow-y-auto"
      :class="isNarrowPhone ? 'px-4 pb-28 pt-3' : 'px-6 py-6'"
      @scroll.passive="scheduleCylinderUpdate"
    >
      <div class="mx-auto max-w-4xl" :class="isNarrowPhone ? 'space-y-6' : 'space-y-6'">
        <!-- ==================== CHAPTER 1: LANGUAGE & APPEARANCE ==================== -->
        <div v-if="activePane === 'all' || activePane === 'appearance'" :class="isNarrowPhone ? 'space-y-3.5' : 'space-y-6'">
          <div
            v-if="isNarrowPhone"
            class="px-1.5 text-[12px] font-semibold uppercase tracking-wider"
            style="color: var(--text-muted)"
          >
            {{ isEn ? 'General & Appearance' : '语言与外观' }}
          </div>

          <!-- Language Selector (zh-CN / en-US) -->
          <section
            data-testid="language-settings"
            class="cb-pref-group"
            :class="isNarrowPhone ? 'rounded-[22px] p-4' : 'p-5'"
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <Languages class="h-4 w-4" style="color: var(--accent)" aria-hidden="true" />
                <h2 class="text-sm font-semibold">{{ t('settings.languageTitle') }}</h2>
              </div>
              <span
                class="rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                style="background: var(--bg-surface-muted); color: var(--text-secondary)"
              >
                {{ settings.locale === 'zh-CN' ? '简体中文' : 'English' }}
              </span>
            </div>

            <div
              class="mt-3.5 flex flex-col items-center justify-center rounded-2xl border px-4"
              :class="isNarrowPhone ? 'pb-4 pt-6' : 'pb-5 pt-7'"
              style="background: var(--bg-surface-muted); border-color: var(--border-subtle)"
            >
              <KeycapLocaleToggle
                test-id="settings-locale-toggle"
                size="lg"
                :locale="settings.locale"
                :aria-label="t('settings.languageTitle')"
                :expose-slot-test-ids="true"
                @select="(loc) => settings.setLocale(loc)"
              />
              <div class="mt-3 text-xs font-medium tracking-wide" style="color: var(--text-muted)">
                {{ settings.locale === 'zh-CN' ? '切换语言 · 简体中文 / English' : 'Switch Language · Chinese / English' }}
              </div>
            </div>
          </section>

          <!-- Appearance Card 1/3: Theme Transition Style & Liquid Glass Edge Glow -->
          <section class="cb-pref-group" :class="isNarrowPhone ? 'rounded-[22px] p-4' : 'p-5'">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2 text-sm font-semibold" style="color: var(--text-primary)">
                <Waves class="h-4 w-4" style="color: var(--accent)" aria-hidden="true" />
                <span>{{ isEn ? 'Theme Transition' : '主题切换动效' }}</span>
              </div>
              <PixelThemeToggle
                test-id="settings-preview-theme-sweep"
                size="lg"
                :is-dark="settings.themeMode === 'dark'"
                :aria-label="settings.themeMode === 'dark' ? (isEn ? 'Switch to Light' : '切换浅色') : isEn ? 'Switch to Dark' : '切换深色'"
                @warm="(el) => warmLiquidThemeSweep(el)"
                @toggle="previewThemeSweep"
              />
            </div>
            <div
              role="radiogroup"
              aria-orientation="horizontal"
              :aria-label="isEn ? 'Theme Transition' : '主题切换动效'"
              data-glass-host=""
              class="mt-3.5 grid grid-cols-2 gap-2.5"
              style="--cb-segmented-inactive-color: var(--text-primary)"
            >
              <GlassLens
                :value="settings.themeTransitionStyle"
                orientation="grid"
                :drag-select="true"
                :touch-hold-ms="190"
              />
              <button
                v-for="opt in TRANSITION_STYLES"
                :key="opt.id"
                type="button"
                role="radio"
                :aria-checked="settings.themeTransitionStyle === opt.id"
                :data-testid="`theme-transition-style-${opt.id}`"
                class="relative cursor-pointer select-none rounded-xl border text-left transition-all"
                :class="isNarrowPhone ? 'min-h-[44px] px-3.5 py-2.5 flex items-center' : 'px-3 py-2.5'"
                :style="
                  settings.themeTransitionStyle === opt.id
                    ? { background: 'transparent', borderColor: 'var(--border-subtle)' }
                    : { background: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)' }
                "
                @click="settings.setThemeTransitionStyle(opt.id)"
              >
                <span
                  v-if="settings.themeTransitionStyle === opt.id"
                  aria-hidden="true"
                  data-glass-highlight=""
                  class="cb-glass-color-active pointer-events-none absolute inset-0 rounded-xl"
                  style="background: var(--accent-soft)"
                />
                <div
                  class="relative z-20 text-[12.5px] font-semibold"
                  :style="{ color: settings.themeTransitionStyle === opt.id ? 'var(--accent)' : 'var(--text-primary)' }"
                >
                  {{ isEn ? opt.labelEn : opt.label }}
                </div>
              </button>
            </div>

            <!-- Liquid Glass Edge Optical Effect Picker -->
            <div class="mt-4 border-t pt-4" style="border-color: var(--border-subtle)">
              <div class="flex items-center gap-1.5 text-xs font-semibold" style="color: var(--text-primary)">
                <Sparkles class="h-3.5 w-3.5" style="color: var(--accent)" aria-hidden="true" />
                <span>{{ isEn ? 'Glass Edge Glow' : '液态玻璃光效' }}</span>
              </div>
              <div
                role="radiogroup"
                aria-orientation="horizontal"
                :aria-label="isEn ? 'Glass Edge Glow' : '液态玻璃光效'"
                data-glass-host=""
                data-testid="glass-edge-effect-group"
                class="mt-3 grid grid-cols-2 gap-2.5"
                style="--cb-segmented-inactive-color: var(--text-primary)"
              >
                <GlassLens
                  :value="settings.glassEdgeEffect"
                  orientation="grid"
                  :drag-select="true"
                  :touch-hold-ms="190"
                  :disabled="false"
                />
                <button
                  v-for="fx in GLASS_EDGE_EFFECTS"
                  :key="fx.id"
                  type="button"
                  role="radio"
                  :aria-checked="settings.glassEdgeEffect === fx.id"
                  :data-testid="`glass-edge-effect-${fx.id}`"
                  class="relative cursor-pointer select-none rounded-xl border text-left transition-all"
                  :class="isNarrowPhone ? 'p-3' : 'p-2.5'"
                  :style="
                    settings.glassEdgeEffect === fx.id
                      ? { background: 'transparent', borderColor: 'var(--border-subtle)' }
                      : { background: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)' }
                  "
                  @click="settings.setGlassEdgeEffect(fx.id)"
                >
                  <span
                    v-if="settings.glassEdgeEffect === fx.id"
                    aria-hidden="true"
                    data-glass-highlight=""
                    class="cb-glass-color-active pointer-events-none absolute inset-0 rounded-xl"
                    style="background: var(--accent-soft)"
                  />
                  <div class="relative z-20 flex items-center justify-between gap-1.5">
                    <span
                      class="text-[12.5px] font-semibold"
                      :style="{ color: settings.glassEdgeEffect === fx.id ? 'var(--accent)' : 'var(--text-primary)' }"
                    >
                      {{ isEn ? fx.labelEn : fx.label }}
                    </span>
                  </div>
                  <div
                    class="relative z-20 mt-2.5 h-1.5 w-full rounded-full"
                    :style="{ background: fx.previewGradient }"
                  />
                </button>
              </div>
            </div>
          </section>

          <!-- Appearance Card 3/3: Formula Bottom & Front Color Orientation + Desktop Pet -->
          <section class="cb-pref-group" :class="isNarrowPhone ? 'rounded-[22px] p-4' : 'p-5'">
            <div class="flex items-center justify-between gap-2">
              <h2 class="text-sm font-semibold" style="color: var(--text-primary)">
                {{ isEn ? 'Formula Bottom & Front Color' : '公式库底色与朝向' }}
              </h2>
              <button
                type="button"
                data-testid="settings-focus-mask-toggle"
                class="rounded-full border font-semibold transition-colors shrink-0"
                :class="isNarrowPhone ? 'h-8 px-3 text-[11.5px]' : 'px-3 py-1 text-xs'"
                :style="
                  settings.formulaFocusMask
                    ? { background: 'var(--accent)', color: 'var(--accent-fg, #fff)', borderColor: 'var(--accent)' }
                    : { background: 'var(--bg-surface-muted)', color: 'var(--text-secondary)', borderColor: 'var(--border-subtle)' }
                "
                @click="settings.toggleFormulaFocusMask()"
              >
                {{
                  isEn
                    ? settings.formulaFocusMask
                      ? 'Stage Mask: ON'
                      : 'Stage Mask: OFF'
                    : settings.formulaFocusMask
                      ? '阶段灰块遮罩：开'
                      : '阶段灰块遮罩：关'
                }}
              </button>
            </div>
            <div class="mt-3.5">
              <BottomColorBar />
            </div>

            <!-- Desktop Pet Controls (Clean iOS Grouped Row on Mobile) -->
            <div
              class="mt-4 border-t pt-4"
              :class="isNarrowPhone ? 'flex flex-col gap-3' : 'flex flex-wrap items-center justify-between gap-2'"
              style="border-color: var(--border-subtle)"
            >
              <div class="flex items-center justify-between gap-2">
                <span class="text-[13px] font-semibold" style="color: var(--text-primary)">
                  {{ isEn ? 'Desktop Pet' : '桌面萌宠' }}
                </span>
                <button
                  v-if="isNarrowPhone"
                  type="button"
                  data-testid="mascot-visible-toggle"
                  class="h-8 rounded-full border px-3.5 text-[12px] font-semibold transition-colors"
                  :style="
                    mascot.visible
                      ? { background: 'var(--accent)', color: 'var(--accent-fg, #fff)', borderColor: 'var(--accent)' }
                      : { background: 'var(--bg-surface-muted)', color: 'var(--text-secondary)', borderColor: 'var(--border-subtle)' }
                  "
                  @click="mascot.setVisible(!mascot.visible)"
                >
                  {{ mascot.visible ? (isEn ? 'Visible' : '已显示') : (isEn ? 'Hidden' : '已隐藏') }}
                </button>
              </div>
              <div
                class="flex items-center gap-2"
                :class="isNarrowPhone ? 'grid grid-cols-2' : 'flex-wrap'"
              >
                <button
                  type="button"
                  data-testid="mascot-sound-settings-toggle"
                  class="cb-btn-ghost font-medium"
                  :class="isNarrowPhone ? 'h-9 rounded-xl px-3 text-[12px]' : 'rounded-lg px-2.5 py-1 text-xs'"
                  @click="mascot.toggleSound()"
                >
                  {{ mascot.soundEnabled ? (isEn ? 'Sound: ON' : '音效：开') : (isEn ? 'Sound: Muted' : '音效：静音') }}
                </button>
                <button
                  v-if="mascot.position || mascot.scale !== 1"
                  type="button"
                  class="cb-btn-ghost font-medium"
                  :class="isNarrowPhone ? 'h-9 rounded-xl px-3 text-[12px]' : 'rounded-lg px-2.5 py-1 text-xs'"
                  @click="mascot.resetPositionAndScale()"
                >
                  {{ isEn ? 'Reset Pos & Size' : '重置位置与大小' }}
                </button>
                <button
                  v-if="!isNarrowPhone"
                  type="button"
                  data-testid="mascot-visible-toggle"
                  class="rounded-full border px-3 py-1 text-xs font-semibold transition-colors"
                  :style="
                    mascot.visible
                      ? { background: 'var(--accent)', color: 'var(--accent-fg, #fff)', borderColor: 'var(--accent)' }
                      : { background: 'var(--bg-surface-muted)', color: 'var(--text-secondary)', borderColor: 'var(--border-subtle)' }
                  "
                  @click="mascot.setVisible(!mascot.visible)"
                >
                  {{ mascot.visible ? (isEn ? 'Visible' : '已显示') : (isEn ? 'Hidden' : '已隐藏') }}
                </button>
              </div>
            </div>
          </section>
        </div>

        <!-- ==================== CHAPTER 2: COLOR & TYPOGRAPHY ==================== -->
        <div v-if="activePane === 'all' || activePane === 'appearance'" :class="isNarrowPhone ? 'space-y-3.5' : 'space-y-6'">
          <div
            v-if="isNarrowPhone"
            class="px-1.5 text-[12px] font-semibold uppercase tracking-wider"
            style="color: var(--text-muted)"
          >
            {{ isEn ? 'Color & Typography' : '字体颜色与排版' }}
          </div>

          <!-- Font Color Adjustment -->
          <section class="cb-pref-group" :class="isNarrowPhone ? 'rounded-[22px] p-4' : 'p-5'">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <Palette class="h-4 w-4" style="color: var(--accent)" aria-hidden="true" />
                <h2 class="text-sm font-semibold">{{ t('settings.appearanceTitle') }}</h2>
              </div>
              <span class="text-xs font-medium" style="color: var(--text-muted)">{{ t('settings.accentColor') }}</span>
            </div>
            <div class="mt-3.5">
              <LiquidHueSlider
                :hue="settings.accentHue"
                :is-mono="settings.accentTheme === 'mono'"
                :is-en="isEn"
                @update:hue="handleLiveHueUpdate"
                @toggle-mono="handleToggleMonoAccent"
              />
            </div>
          </section>

          <!-- Typography & Font Controls -->
          <section
            data-testid="typography-settings"
            class="cb-pref-group"
            :class="isNarrowPhone ? 'rounded-[22px] p-4' : 'p-5'"
          >
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <Type class="h-4 w-4" style="color: var(--accent)" aria-hidden="true" />
                <h2 class="text-sm font-semibold">{{ t('settings.typographyTitle') }}</h2>
              </div>
              <button
                type="button"
                data-testid="font-reset-btn"
                class="cb-btn-ghost inline-flex items-center gap-1 font-medium"
                :class="isNarrowPhone ? 'h-8 rounded-xl px-3 text-[12px]' : 'rounded-lg px-2.5 py-1 text-xs'"
                @click="settings.resetTypographyDefaults(); ui.notify(isEn ? 'Typography reset to defaults' : '已恢复默认字体设置', 'info', 1500)"
              >
                <RotateCcw class="h-3.5 w-3.5" aria-hidden="true" />{{ t('settings.typographyReset') }}
              </button>
            </div>

            <div class="mt-4 grid items-start gap-4 md:grid-cols-2">
              <GravityFontSlider
                test-id="font-ui-slider"
                value-test-id="font-ui-value"
                :model-value="draftUiFontSize"
                :min="MIN_UI_FONT_SIZE"
                :max="MAX_UI_FONT_SIZE"
                :step="1"
                :label="isEn ? 'UI Size' : '全局字号'"
                unit="px"
                :decimals="0"
                :readout-suffix="` · ${Math.round((draftUiFontSize / 16) * 100)}%`"
                :tiers="uiFontTiers"
                :presets="UI_FONT_PRESETS.map((p) => ({ value: p.size, label: `${isEn ? p.labelEn : p.label} ${p.size}px` }))"
                preset-test-id-prefix="font-ui-preset-"
                :compact="isNarrowPhone"
                @update:model-value="draftUiFontSize = $event"
                @commit="settings.setUiFontSize($event)"
              />

              <GravityFontSlider
                test-id="font-formula-slider"
                value-test-id="font-formula-value"
                :model-value="draftFormulaFontSize"
                :min="MIN_FORMULA_FONT_SIZE"
                :max="MAX_FORMULA_FONT_SIZE"
                :step="1"
                :label="isEn ? 'Formula' : '公式字号'"
                unit="px"
                :decimals="0"
                :tiers="formulaFontTiers"
                :presets="FORMULA_FONT_PRESETS.map((p) => ({ value: p.size, label: `${isEn ? p.labelEn : p.label} ${p.size}px` }))"
                preset-test-id-prefix="font-formula-preset-"
                :compact="isNarrowPhone"
                @update:model-value="draftFormulaFontSize = $event"
                @commit="settings.setFormulaFontSize($event)"
              />
            </div>
          </section>

          <!-- Typography Card 2/2: Font Family Selector & Live Preview -->
          <section class="cb-pref-group" :class="isNarrowPhone ? 'rounded-[22px] p-4' : 'p-5'">
            <div>
              <div class="text-sm font-semibold" style="color: var(--text-primary)">{{ t('settings.fontFamily') }}</div>
              <div
                role="radiogroup"
                aria-orientation="horizontal"
                :aria-label="t('settings.fontFamily')"
                data-glass-host=""
                class="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5"
                style="--cb-segmented-inactive-color: var(--text-primary)"
              >
                <GlassLens
                  :value="settings.fontFamilyPreset"
                  orientation="grid"
                  :drag-select="true"
                  :touch-hold-ms="190"
                  :disabled="false"
                />
                <button
                  v-for="item in FONT_FAMILY_OPTIONS"
                  :key="item.id"
                  type="button"
                  role="radio"
                  :aria-checked="settings.fontFamilyPreset === item.id"
                  :data-testid="`font-family-${item.id}`"
                  class="relative cursor-pointer select-none rounded-xl border text-left transition-all"
                  :class="isNarrowPhone ? 'min-h-[58px] p-3.5' : 'p-3'"
                  :style="
                    settings.fontFamilyPreset === item.id
                      ? { background: 'transparent', borderColor: 'var(--border-subtle)' }
                      : { background: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)' }
                  "
                  @click="settings.setFontFamilyPreset(item.id)"
                >
                  <span
                    v-if="settings.fontFamilyPreset === item.id"
                    aria-hidden="true"
                    data-glass-highlight=""
                    class="cb-glass-color-active pointer-events-none absolute inset-0 rounded-xl"
                    style="background: var(--accent-soft)"
                  />
                  <div class="relative z-20 text-[12.5px] font-semibold" :style="{ fontFamily: item.sans, color: 'var(--text-primary)' }">
                    {{ isEn ? item.labelEn : item.label }}
                  </div>
                  <div class="relative z-20 mt-1 truncate text-[11px]" :style="{ fontFamily: item.sans, color: 'var(--text-muted)' }">
                    {{ isEn ? 'SuMo Aa 123' : '素魔公式 Aa' }}
                  </div>
                </button>
              </div>
            </div>

            <!-- Live Typography Preview -->
            <div class="mt-4 rounded-2xl border p-3.5 overflow-x-auto" style="background: var(--bg-canvas); border-color: var(--border-subtle)">
              <div class="text-[11px] font-medium" style="color: var(--text-muted)">{{ t('settings.fontPreview') }}</div>
              <p
                class="mt-1.5 font-medium transition-[font-size] duration-150"
                :style="{ color: 'var(--text-primary)', fontSize: `${Math.max(12, Math.round(draftUiFontSize * 0.9))}px` }"
              >
                {{ isEn ? 'PLL T-Perm · Adjacent Corners & Edges' : 'PLL T-Perm · 顶层四角与对棱交换' }}
              </p>
              <p
                class="mt-1.5 font-mono font-semibold tracking-wide transition-[font-size] duration-150 whitespace-nowrap"
                :style="{ color: 'var(--accent)', fontSize: `${draftFormulaFontSize}px` }"
              >
                R U R' U' R' F R2 U' R' U' R U R' F'
              </p>
            </div>
          </section>
        </div>

        <!-- ==================== CHAPTER 3: AI MODEL GATEWAY ==================== -->
        <div v-show="activePane === 'all' || activePane === 'ai'" :class="isNarrowPhone ? 'space-y-3' : ''">
          <div
            v-if="isNarrowPhone"
            class="px-1.5 text-[12px] font-semibold uppercase tracking-wider"
            style="color: var(--text-muted)"
          >
            {{ isEn ? 'AI Model & Gateway' : 'AI 大模型配置' }}
          </div>
          <section
            data-testid="settings-ai-section"
            class="cb-pref-group"
            :class="isNarrowPhone ? 'rounded-[22px] p-4' : 'p-5'"
          >
            <div class="flex items-center gap-2">
              <Sparkles class="h-4 w-4" style="color: var(--accent)" aria-hidden="true" />
              <h2 class="text-sm font-semibold">{{ t('settings.aiTitle') }}</h2>
            </div>
            <div class="mt-3.5">
              <AiModelConfigCard />
            </div>
          </section>
        </div>

        <!-- ==================== CHAPTER 4: DATA, BACKUP & NOTATION ==================== -->
        <div v-if="activePane === 'all' || activePane === 'data' || activePane === 'notation'" :class="isNarrowPhone ? 'space-y-3.5' : 'space-y-6'">
          <div
            v-if="isNarrowPhone"
            class="px-1.5 text-[12px] font-semibold uppercase tracking-wider"
            style="color: var(--text-muted)"
          >
            {{ isEn ? 'Data & Notation' : '数据与动作图示' }}
          </div>

          <!-- Backup, Import/Export & Presets -->
          <section
            v-if="activePane === 'all' || activePane === 'data'"
            data-testid="settings-data-section"
            class="cb-pref-group"
            :class="isNarrowPhone ? 'rounded-[22px] p-4' : 'p-5'"
          >
            <h2 class="text-sm font-semibold">{{ t('settings.backupTitle') }}</h2>

            <!-- MOBILE: Apple iOS Inset Grouped Action List (Replaces Ragged Stair-Step Wrapped Buttons) -->
            <div
              v-if="isNarrowPhone"
              data-testid="settings-mobile-data-list"
              class="mt-3.5 overflow-hidden rounded-2xl border divide-y"
              style="background: var(--bg-canvas); border-color: var(--border-subtle); --tw-divide-opacity: 1"
            >
              <button
                type="button"
                class="flex min-h-[52px] w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors active:bg-[var(--bg-hover)] disabled:opacity-50"
                style="border-color: var(--border-subtle)"
                :disabled="busy"
                @click="handleExportJson"
              >
                <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl" style="background: var(--accent-soft); color: var(--accent)">
                  <Download class="h-4 w-4" aria-hidden="true" />
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block text-[13.5px] font-semibold" style="color: var(--text-primary)">{{ t('settings.exportJson') }}</span>
                  <span class="block text-[11px]" style="color: var(--text-muted)">{{ isEn ? 'Export full library & progress' : '导出全部公式与练习记录' }}</span>
                </span>
                <ChevronRight class="h-4 w-4 shrink-0" style="color: var(--text-muted)" aria-hidden="true" />
              </button>

              <button
                type="button"
                class="flex min-h-[52px] w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors active:bg-[var(--bg-hover)] disabled:opacity-50"
                style="border-color: var(--border-subtle)"
                :disabled="busy"
                @click="handleImportJson"
              >
                <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sky-500/12 text-sky-500">
                  <Upload class="h-4 w-4" aria-hidden="true" />
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block text-[13.5px] font-semibold" style="color: var(--text-primary)">{{ t('settings.importJson') }}</span>
                  <span class="block text-[11px]" style="color: var(--text-muted)">{{ isEn ? 'Compatible with SuMo & CubeBase JSON' : '兼容素魔与 CubeBase 备份文件' }}</span>
                </span>
                <ChevronRight class="h-4 w-4 shrink-0" style="color: var(--text-muted)" aria-hidden="true" />
              </button>

              <button
                type="button"
                class="flex min-h-[52px] w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors active:bg-[var(--bg-hover)]"
                style="border-color: var(--border-subtle)"
                @click="handleCreateSnapshot"
              >
                <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-500">
                  <Save class="h-4 w-4" aria-hidden="true" />
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block text-[13.5px] font-semibold" style="color: var(--text-primary)">{{ t('settings.createSnapshot') }}</span>
                  <span class="block text-[11px]" style="color: var(--text-muted)">{{ isEn ? 'Save an instant restore point locally' : '在本地保留当前公式库恢复点' }}</span>
                </span>
                <ChevronRight class="h-4 w-4 shrink-0" style="color: var(--text-muted)" aria-hidden="true" />
              </button>

              <button
                type="button"
                class="flex min-h-[52px] w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors active:bg-[var(--bg-hover)]"
                style="border-color: var(--border-subtle)"
                @click="handleRestoreMissingPresets"
              >
                <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-500/12 text-amber-500">
                  <RefreshCw class="h-4 w-4" aria-hidden="true" />
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block text-[13.5px] font-semibold" style="color: var(--text-primary)">{{ t('settings.restorePresets') }}</span>
                  <span class="block text-[11px]" style="color: var(--text-muted)">{{ isEn ? 'Restore deleted built-in cases safely' : '安全补回已删官方预设，不覆盖自定义' }}</span>
                </span>
                <ChevronRight class="h-4 w-4 shrink-0" style="color: var(--text-muted)" aria-hidden="true" />
              </button>

              <button
                type="button"
                data-testid="settings-reset-library-btn"
                class="flex min-h-[52px] w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors active:bg-red-500/10"
                style="border-color: var(--border-subtle)"
                @click="openResetModal"
              >
                <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-red-500/12 text-red-500">
                  <RotateCcw class="h-4 w-4" aria-hidden="true" />
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block text-[13.5px] font-semibold text-red-500">{{ t('settings.resetMode') }}</span>
                  <span class="block text-[11px]" style="color: var(--text-muted)">{{ isEn ? 'Choose specific puzzle(s) or reset all' : '可选重置特定阶数或全部阶数' }}</span>
                </span>
                <ChevronRight class="h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
              </button>
            </div>

            <!-- DESKTOP: Compact Inline Action Button Bar -->
            <div v-else class="mt-4 flex flex-wrap gap-2.5">
              <button type="button" class="cb-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium" :disabled="busy" @click="handleExportJson">
                <Download class="h-3.5 w-3.5" />{{ t('settings.exportJson') }}
              </button>
              <button type="button" class="cb-btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium" :disabled="busy" @click="handleImportJson">
                <Upload class="h-3.5 w-3.5" />{{ t('settings.importJson') }}
              </button>
              <button type="button" class="cb-btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium" @click="handleCreateSnapshot">
                <Save class="h-3.5 w-3.5" />{{ t('settings.createSnapshot') }}
              </button>
              <button type="button" class="cb-btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium" @click="handleRestoreMissingPresets">
                <RefreshCw class="h-3.5 w-3.5" />{{ t('settings.restorePresets') }}
              </button>
              <button
                type="button"
                data-testid="settings-reset-library-btn"
                class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-red-500/40 px-3.5 py-2 text-xs font-medium text-red-500 transition-colors hover:bg-red-500/10"
                @click="openResetModal"
              >
                <RotateCcw class="h-3.5 w-3.5" />{{ t('settings.resetMode') }}
              </button>
            </div>

            <!-- Local Snapshots -->
            <div class="mt-5">
              <div class="mb-2.5 text-xs font-semibold" style="color: var(--text-secondary)">{{ t('settings.snapshots') }} ({{ backups.length }})</div>
              <div v-if="backups.length === 0" class="rounded-2xl border border-dashed p-4 text-center text-xs leading-relaxed" style="color: var(--text-muted); border-color: var(--border-subtle)">
                {{ t('settings.noSnapshots') }}
              </div>
              <div v-else class="space-y-2.5">
                <div
                  v-for="snap in backups"
                  :key="snap.id"
                  class="flex items-center justify-between gap-2 rounded-2xl border text-xs"
                  :class="isNarrowPhone ? 'px-3.5 py-3' : 'px-3 py-2'"
                  style="background: var(--bg-surface-muted); border-color: var(--border-subtle)"
                >
                  <div class="min-w-0 flex-1">
                    <div class="truncate font-semibold" style="color: var(--text-primary)">{{ snap.name }}</div>
                    <div class="mt-0.5 truncate text-[11px]" style="color: var(--text-muted)">{{ snap.note || snap.createdAt }}</div>
                  </div>
                  <div class="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      class="cb-btn-ghost font-medium"
                      :class="isNarrowPhone ? 'h-8 rounded-xl px-3 text-[12px]' : 'rounded px-2.5 py-1 text-xs'"
                      @click="handleRestoreSnapshot(snap)"
                    >
                      {{ isEn ? 'Restore' : '还原' }}
                    </button>
                    <button
                      type="button"
                      :aria-label="isEn ? 'Delete Snapshot' : '删除快照'"
                      class="inline-flex items-center justify-center rounded-xl text-red-500 hover:bg-red-500/10"
                      :class="isNarrowPhone ? 'h-8 w-8' : 'p-1'"
                      @click="handleDeleteSnapshot(snap)"
                    >
                      <Trash2 class="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <!-- Letter Move Icon Mapping (Collapsed by Default) -->
          <section
            v-if="activePane === 'all' || activePane === 'notation'"
            class="cb-pref-group"
            :class="isNarrowPhone ? 'rounded-[22px] p-4' : 'p-5'"
          >
            <button
              type="button"
              data-testid="letter-map-toggle"
              :aria-expanded="letterMapExpanded"
              class="flex w-full cursor-pointer items-center justify-between gap-2 text-left"
              :class="isNarrowPhone ? 'min-h-[36px]' : ''"
              @click="toggleLetterMapExpanded"
            >
              <div class="flex min-w-0 items-center gap-2">
                <h2 class="truncate text-sm font-semibold">{{ t('settings.letterMapTitle') }}</h2>
                <span
                  class="shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium tabular-nums"
                  style="background: var(--bg-surface-muted); color: var(--text-muted)"
                >
                  {{ modeDisplayLabel(activeLetterMode) }} · {{ letters.length }}
                </span>
              </div>
              <span
                class="inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors"
                style="background: var(--bg-surface-muted); border-color: var(--border-subtle); color: var(--text-secondary)"
              >
                <span>{{ letterMapExpanded ? (isEn ? 'Collapse' : '收起') : (isEn ? 'Expand' : '展开') }}</span>
                <ChevronDown
                  class="h-3.5 w-3.5 transition-transform duration-200"
                  :class="letterMapExpanded ? 'rotate-180' : ''"
                  aria-hidden="true"
                />
              </span>
            </button>

            <div v-if="letterMapExpanded" data-testid="letter-map-content" class="mt-4 border-t pt-4" style="border-color: var(--border-subtle)">
              <div class="flex flex-wrap items-center justify-between gap-2.5">
                <span class="text-xs" style="color: var(--text-muted)">
                  {{ isEn ? 'Select puzzle mode to customize move notation icons' : '切换阶数以查看或替换对应字母动作图示' }}
                </span>
                <div
                  role="radiogroup"
                  aria-orientation="horizontal"
                  :aria-label="t('settings.letterMapTitle')"
                  data-glass-host=""
                  class="cb-segmented flex gap-0.5"
                  style="--cb-segmented-inactive-color: var(--text-muted)"
                >
                  <GlassLens
                    :value="activeLetterMode"
                    orientation="horizontal"
                    :disabled="false"
                  />
                  <button
                    v-for="m in ALL_MODES"
                    :key="m"
                    type="button"
                    role="radio"
                    :aria-checked="activeLetterMode === m"
                    class="relative cursor-pointer select-none rounded-lg font-medium transition-colors"
                    :class="isNarrowPhone ? 'h-8 px-3 text-[12px]' : 'px-2.5 py-1 text-xs'"
                    :style="activeLetterMode === m ? { color: 'var(--text-primary)', fontWeight: 600 } : { color: 'var(--text-muted)' }"
                    @click="activeLetterMode = m"
                  >
                    <span
                      v-if="activeLetterMode === m"
                      aria-hidden="true"
                      data-glass-highlight=""
                      class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-lg"
                    />
                    <span class="relative z-20">{{ modeDisplayLabel(m) }}</span>
                  </button>
                </div>
              </div>

              <div data-testid="letter-map-grid" class="mt-3.5 grid grid-cols-4 gap-2.5 sm:grid-cols-6 md:grid-cols-8">
                <div
                  v-for="letter in letters"
                  :key="letter"
                  class="flex flex-col items-center rounded-xl border p-2.5 text-center"
                  style="background: var(--bg-surface-muted); border-color: var(--border-subtle)"
                >
                  <div class="flex h-10 w-10 items-center justify-center">
                    <img
                      v-if="settings.resolveMoveIconSrc(activeLetterMode, letter)"
                      :src="settings.resolveMoveIconSrc(activeLetterMode, letter)!"
                      :alt="letter"
                      class="h-9 w-9 object-contain"
                    />
                    <span v-else class="font-mono text-xs font-bold">{{ letter }}</span>
                  </div>
                  <span class="mt-1 font-mono text-xs font-semibold">{{ letter }}</span>
                  <div class="mt-1.5 flex items-center gap-1">
                    <label class="cursor-pointer rounded px-1.5 py-0.5 text-[10.5px] hover:underline" style="color: var(--accent)">
                      {{ isEn ? 'Replace' : '替换' }}
                      <input type="file" accept=".svg,.png,.jpg,.jpeg,.webp" class="hidden" @change="handleUploadLetterIcon(letter, $event)" />
                    </label>
                    <button
                      v-if="settings.customLetterImages[`${activeLetterMode}_${letter}`]"
                      type="button"
                      class="text-[10.5px] text-amber-600 hover:underline"
                      @click="handleResetLetterIcon(letter)"
                    >
                      {{ isEn ? 'Reset' : '还原' }}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>

    <!-- ==================== SECONDARY MODAL: RESET FORMULA LIBRARY ==================== -->
    <LiquidGlassDialog
      :open="resetModalOpen"
      test-id="settings-reset-modal"
      max-width-class="max-w-md"
      :persistent="resetBusy"
      @close="closeResetModal"
    >
      <!-- Modal Header -->
      <div class="flex shrink-0 items-center justify-between gap-2 border-b px-5 py-4" :style="modalDividerStyle()">
        <div class="flex min-w-0 items-center gap-2.5">
          <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-red-500/15 text-red-500">
            <AlertTriangle class="h-4 w-4" />
          </span>
          <div class="min-w-0">
            <h3 class="truncate text-sm font-semibold" style="color: var(--text-primary)">
              {{ isEn ? 'Reset Formula Library' : '重置公式库数据' }}
            </h3>
            <p class="truncate text-[11px]" style="color: var(--text-muted)">
              {{ isEn ? 'Choose specific puzzles or reset all puzzles' : '选择仅重置特定阶数，或一次性重置全部阶数' }}
            </p>
          </div>
        </div>
        <button
          type="button"
          :aria-label="isEn ? 'Close' : '关闭'"
          :disabled="resetBusy"
          class="cb-glass-action-btn flex h-8 w-8 cursor-pointer items-center justify-center rounded-full disabled:opacity-40"
          @click="closeResetModal"
        >
          <X class="h-4 w-4" />
        </button>
      </div>

      <!-- Modal Body -->
      <div class="cb-scroll flex flex-col gap-3 overflow-y-auto p-4">
        <!-- Option 1: Specific Puzzles (Default) -->
        <div
          data-testid="reset-scope-specific"
          role="button"
          tabindex="0"
          class="cursor-pointer rounded-2xl border p-3.5 transition-all"
          :style="
            resetScope === 'specific'
              ? {
                  background: 'var(--accent-soft)',
                  borderColor: 'var(--accent)'
                }
              : {
                  background: isDark ? 'rgba(255, 255, 255, 0.055)' : 'rgba(255, 255, 255, 0.45)',
                  borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(15, 23, 42, 0.09)'
                }
          "
          @click="selectResetScope('specific')"
          @keydown.enter.prevent="selectResetScope('specific')"
        >
          <div class="flex items-start justify-between gap-2.5">
            <div class="min-w-0">
              <div class="flex items-center gap-1.5 text-[13px] font-semibold" style="color: var(--text-primary)">
                <span>{{ isEn ? 'Reset Specific Puzzle(s)' : '重置特定阶数' }}</span>
                <span
                  class="rounded-full px-1.5 py-0.5 text-[10px] font-medium"
                  style="background: var(--accent-soft); color: var(--accent)"
                >
                  {{ isEn ? 'Default' : '默认' }}
                </span>
              </div>
              <p class="mt-1 text-[11px] leading-relaxed" style="color: var(--text-muted)">
                {{
                  isEn
                    ? 'Pick one or more puzzle modes to restore to factory presets. Unchecked puzzles remain untouched.'
                    : '自由勾选需要恢复初始数据的魔方阶数，未勾选的阶数与自定义内容将完整保留。'
                }}
              </p>
            </div>
            <span
              class="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors"
              :style="
                resetScope === 'specific'
                  ? { background: 'var(--accent)', borderColor: 'var(--accent)', color: 'var(--accent-fg)' }
                  : { borderColor: isDark ? 'rgba(255,255,255,0.25)' : 'rgba(15,23,42,0.22)' }
              "
            >
              <Check v-if="resetScope === 'specific'" class="h-3 w-3" />
            </span>
          </div>

          <!-- Specific Cube Mode Check Pills -->
          <div class="mt-3 grid grid-cols-3 gap-2" @click.stop>
            <button
              v-for="m in ALL_MODES"
              :key="m"
              type="button"
              :data-testid="`reset-mode-${m}`"
              :aria-pressed="resetScope === 'specific' && selectedResetModes.includes(m)"
              class="relative flex cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl border px-2 py-2.5 text-center transition-all active:scale-[0.97]"
              :style="
                resetScope === 'specific' && selectedResetModes.includes(m)
                  ? {
                      background: isDark ? 'rgba(239, 68, 68, 0.16)' : 'rgba(239, 68, 68, 0.10)',
                      borderColor: 'rgba(239, 68, 68, 0.65)',
                      color: isDark ? '#fca5a5' : '#dc2626'
                    }
                  : {
                      background: isDark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(255, 255, 255, 0.65)',
                      borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(15, 23, 42, 0.10)',
                      color: 'var(--text-secondary)'
                    }
              "
              @click="toggleResetMode(m)"
            >
              <span class="text-xs font-semibold">{{ modeDisplayLabel(m) }}</span>
              <span
                v-if="m === modeStore.currentMode"
                class="rounded-full px-1.5 py-0.2 text-[9.5px] font-medium"
                :style="{
                  background: isDark ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.07)',
                  color: 'var(--text-muted)'
                }"
              >
                {{ isEn ? 'Current' : '当前' }}
              </span>
            </button>
          </div>
        </div>

        <!-- Option 2: Reset All Puzzles -->
        <button
          type="button"
          data-testid="reset-scope-all"
          class="flex w-full cursor-pointer items-start justify-between gap-2.5 rounded-2xl border p-3.5 text-left transition-all"
          :style="
            resetScope === 'all'
              ? {
                  background: isDark ? 'rgba(239, 68, 68, 0.16)' : 'rgba(239, 68, 68, 0.09)',
                  borderColor: 'rgba(239, 68, 68, 0.68)'
                }
              : {
                  background: isDark ? 'rgba(255, 255, 255, 0.055)' : 'rgba(255, 255, 255, 0.45)',
                  borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(15, 23, 42, 0.09)'
                }
          "
          @click="selectResetScope('all')"
        >
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 text-[13px] font-semibold" :class="resetScope === 'all' ? 'text-red-500' : ''" :style="resetScope === 'all' ? undefined : { color: 'var(--text-primary)' }">
              <span>{{ isEn ? 'Reset All Puzzles (2×2 / 3×3 / 4×4)' : '重置全部阶数（2×2 / 3×3 / 4×4）' }}</span>
            </div>
            <p class="mt-1 text-[11px] leading-relaxed" style="color: var(--text-muted)">
              {{
                isEn
                  ? 'Clears custom modules, states, formulas, and custom notation icons across all 3 puzzle modes and restores all official presets.'
                  : '清空二阶、三阶、四阶全部自定义公式、状态与自定义图示，并统一恢复为官方初始预设。'
              }}
            </p>
          </div>
          <span
            class="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors"
            :style="
              resetScope === 'all'
                ? { background: '#ef4444', borderColor: '#ef4444', color: '#ffffff' }
                : { borderColor: isDark ? 'rgba(255,255,255,0.25)' : 'rgba(15,23,42,0.22)' }
            "
          >
            <Check v-if="resetScope === 'all'" class="h-3 w-3" />
          </span>
        </button>

        <!-- Safety Auto-Snapshot Notice -->
        <div
          class="flex items-start gap-2 rounded-2xl border px-3 py-2.5 text-[11px] leading-relaxed"
          :style="{
            background: isDark ? 'rgba(16, 185, 129, 0.12)' : 'rgba(16, 185, 129, 0.08)',
            borderColor: isDark ? 'rgba(16, 185, 129, 0.25)' : 'rgba(16, 185, 129, 0.22)',
            color: isDark ? '#a7f3d0' : '#047857'
          }"
        >
          <ShieldCheck class="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            {{
              isEn
                ? 'Auto-backup protection: a local snapshot will be saved automatically before resetting so you can restore anytime.'
                : '安全保护：执行重置前将自动保存一份本地快照，随时可从「本地快照历史」一键还原。'
            }}
          </span>
        </div>
      </div>

      <!-- Modal Footer (Concentric Capsule Buttons) -->
      <div class="flex shrink-0 items-center justify-end gap-2.5 border-t px-4 py-3.5" :style="modalDividerStyle()">
        <button
          type="button"
          data-testid="reset-modal-cancel-btn"
          :disabled="resetBusy"
          class="h-10 cursor-pointer rounded-full px-4 text-xs font-semibold transition-all active:scale-[0.97] disabled:opacity-40"
          :style="{
            background: isDark ? 'rgba(255, 255, 255, 0.10)' : 'rgba(15, 23, 42, 0.08)',
            color: 'var(--text-primary)'
          }"
          @click="closeResetModal"
        >
          {{ t('common.cancel') }}
        </button>
        <button
          type="button"
          data-testid="reset-modal-confirm-btn"
          :disabled="resetBusy || effectiveResetModes.length === 0"
          class="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full bg-red-600 px-5 text-xs font-semibold text-white shadow-sm transition-all hover:bg-red-700 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45"
          @click="handleConfirmResetModes"
        >
          <RotateCcw class="h-3.5 w-3.5" :class="resetBusy ? 'animate-spin' : ''" />
          <span>{{ resetConfirmLabel }}</span>
        </button>
      </div>
    </LiquidGlassDialog>
  </div>
</template>
