<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { Download, Languages, Moon, RefreshCw, RotateCcw, Save, Sparkles, Sun, Trash2, Type, Upload, Waves } from 'lucide-vue-next'
import AiModelConfigCard from '@/components/ai/AiModelConfigCard.vue'
import BottomColorBar from '@/components/common/BottomColorBar.vue'
import GlassLens from '@/components/common/GlassLens.vue'
import { ALL_MODES, MODE_LABELS, MODE_SHORT_LABELS, getModeLetters } from '@/config/cubeModes'
import { db } from '@/db'
import { resetCubeModeData, restoreMissingPresets } from '@/db/seed'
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
import { platformBridge } from '@/utils/platformBridge'
import { ACCENT_SWEEP_PALETTES, resolveNextThemeMode, runLiquidThemeSweep, warmLiquidThemeSweep } from '@/utils/themeTransition'
import type { AccentTheme, AppLocale, BackupRecord, CubeMode, GlassEdgeEffect, ThemeTransitionStyle } from '@/types/domain'

const { t, isEn } = useI18n()
const mascot = useAiMascotStore()
const modeStore = useCubeModeStore()
const library = useLibraryStore()
const settings = useSettingStore()
const ui = useUiStore()

type SettingsPaneId = 'all' | 'appearance' | 'ai' | 'data' | 'notation'

const activePane = ref<SettingsPaneId>('all')
const SETTINGS_PANES: ReadonlyArray<{ id: SettingsPaneId; label: string; labelEn: string }> = [
  { id: 'all', label: '全部设置', labelEn: 'All' },
  { id: 'appearance', label: '语言与外观', labelEn: 'Appearance' },
  { id: 'ai', label: 'AI 模型', labelEn: 'AI Coach' },
  { id: 'data', label: '数据备份', labelEn: 'Backups' },
  { id: 'notation', label: '动作图示', labelEn: 'Notation' }
]

const activeLetterMode = ref<CubeMode>(modeStore.currentMode)
const backups = ref<BackupRecord[]>([])
const busy = ref(false)

const letters = computed(() => getModeLetters(activeLetterMode.value))

const ACCENTS: Array<{ id: AccentTheme; label: string; labelEn: string; color: string }> = [
  { id: 'mono', label: '极简黑白 Mono', labelEn: 'Minimal Mono', color: '#111111' },
  { id: 'cobalt', label: '钴蓝 Cobalt', labelEn: 'Cobalt Blue', color: '#2563EB' },
  { id: 'teal', label: '海盐青 Teal', labelEn: 'Sea Teal', color: '#0D9488' },
  { id: 'indigo', label: '靛紫 Indigo', labelEn: 'Indigo', color: '#4F46E5' },
  { id: 'amber', label: '琥珀 Amber', labelEn: 'Amber', color: '#D97706' }
]

const TRANSITION_STYLES: ReadonlyArray<{
  id: ThemeTransitionStyle
  label: string
  labelEn: string
}> = [
  { id: 'wave', label: '液态折射波', labelEn: 'Distortion Wave' },
  { id: 'band', label: '液态光幕', labelEn: 'Luminous Band' },
  { id: 'classic', label: '经典圆形', labelEn: 'Classic Circle' }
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
  },
  {
    id: 'wca',
    label: '魔方六色',
    labelEn: 'WCA 6-Color',
    previewGradient: 'linear-gradient(90deg, #f8fafc 0%, #facc15 20%, #22c55e 40%, #2563eb 60%, #ef4444 80%, #f97316 100%)'
  }
]

function selectAccentTheme(accent: AccentTheme, event?: MouseEvent) {
  if (settings.accentTheme === accent) return
  const control = (event?.currentTarget as Element | null) ?? null
  void runLiquidThemeSweep(
    async () => {
      settings.setAccentTheme(accent)
      await nextTick()
    },
    {
      control,
      targetMode: settings.themeMode,
      targetAccent: accent,
      colors: ACCENT_SWEEP_PALETTES[accent],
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

function modeDisplayLabel(mode: CubeMode): string {
  return isEn.value ? MODE_SHORT_LABELS[mode] : MODE_LABELS[mode]
}

async function refreshBackups() {
  backups.value = await db.backups.orderBy('createdAt').reverse().toArray()
}

onMounted(async () => {
  await settings.loadLetterImages()
  await refreshBackups()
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

const LANGUAGE_OPTIONS: Array<{ id: AppLocale; label: string }> = [
  { id: 'zh-CN', label: '简体中文' },
  { id: 'en-US', label: 'English' }
]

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

async function handleResetCurrentMode() {
  const mode = modeStore.currentMode
  const ok = await ui.confirm({
    title: `重置 ${MODE_LABELS[mode]} 数据`,
    message: `将先自动保存一份本地快照，再清空 ${MODE_LABELS[mode]} 的全部数据并恢复初始状态，确定继续？`,
    confirmText: '确认重置',
    danger: true
  })
  if (!ok) return
  await createLocalSnapshot(`重置 ${mode} 前自动快照`)
  await resetCubeModeData(mode)
  await library.loadMode(mode)
  await settings.loadLetterImages()
  await refreshBackups()
  ui.notify(`${MODE_LABELS[mode]} 已恢复初始数据`, 'success')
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
  <div class="flex h-full flex-1 flex-col overflow-hidden">
    <!-- macOS System Settings Sticky Top Toolbar with Pane Switcher -->
    <header class="cb-toolbar shrink-0 px-6 py-3">
      <div class="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3">
        <div class="min-w-0">
          <h1 class="text-[17px] font-semibold tracking-tight" style="color: var(--text-primary)">{{ t('settings.title') }}</h1>
        </div>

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
            :disabled="settings.themeTransitionStyle === 'classic'"
          />
          <button
            v-for="pane in SETTINGS_PANES"
            :key="pane.id"
            type="button"
            role="radio"
            :aria-checked="activePane === pane.id"
            :data-testid="`settings-pane-${pane.id}`"
            class="relative cursor-pointer select-none rounded-[7px] px-2.5 py-1 text-xs font-medium transition-all"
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
    </header>

    <div class="cb-scroll flex-1 overflow-y-auto px-6 py-6">
      <div class="mx-auto max-w-4xl space-y-6">
        <!-- Language Selector (zh-CN / en-US) -->
        <section
          v-if="activePane === 'all' || activePane === 'appearance'"
          data-testid="language-settings"
          class="cb-pref-group p-5"
        >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <Languages class="h-4 w-4" style="color: var(--accent)" />
            <h2 class="text-sm font-semibold">{{ t('settings.languageTitle') }}</h2>
          </div>
        </div>
        <div
          role="radiogroup"
          aria-orientation="horizontal"
          :aria-label="t('settings.languageTitle')"
          data-glass-host=""
          class="mt-3.5 grid gap-2.5 sm:grid-cols-2"
          style="--cb-segmented-inactive-color: var(--text-primary)"
        >
          <GlassLens
            :value="settings.locale"
            orientation="grid"
            :disabled="settings.themeTransitionStyle === 'classic'"
          />
          <button
            v-for="lang in LANGUAGE_OPTIONS"
            :key="lang.id"
            type="button"
            role="radio"
            :aria-checked="settings.locale === lang.id"
            :data-testid="`locale-${lang.id}`"
            class="relative cursor-pointer select-none rounded-xl border px-3.5 py-2.5 text-left transition-all"
            :style="
              settings.locale === lang.id
                ? { background: 'transparent', borderColor: 'var(--border-subtle)' }
                : { background: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)' }
            "
            @click="settings.setLocale(lang.id)"
          >
            <span
              v-if="settings.locale === lang.id"
              aria-hidden="true"
              data-glass-highlight=""
              class="cb-glass-color-active pointer-events-none absolute inset-0 rounded-xl"
              style="background: var(--accent-soft)"
            />
            <div
              class="relative z-20 text-xs font-semibold"
              :style="{ color: settings.locale === lang.id ? 'var(--accent)' : 'var(--text-primary)' }"
            >
              {{ lang.label }}
            </div>
          </button>
        </div>
      </section>

      <!-- Accent Theme -->
      <section v-if="activePane === 'all' || activePane === 'appearance'" class="cb-pref-group p-5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-sm font-semibold">{{ t('settings.appearanceTitle') }}</h2>
        </div>
        <div class="mt-4">
          <div class="text-xs font-medium" style="color: var(--text-secondary)">{{ t('settings.accentColor') }}</div>
          <div
            role="radiogroup"
            aria-orientation="horizontal"
            :aria-label="t('settings.accentColor')"
            data-glass-host=""
            class="mt-2 inline-flex flex-wrap gap-2"
            style="--cb-segmented-inactive-color: var(--text-secondary)"
          >
            <GlassLens
              :value="settings.accentTheme"
              orientation="horizontal"
              :disabled="settings.themeTransitionStyle === 'classic'"
            />
            <button
              v-for="item in ACCENTS"
              :key="item.id"
              type="button"
              role="radio"
              :aria-checked="settings.accentTheme === item.id"
              data-sweep-interrupt
              class="relative inline-flex cursor-pointer select-none items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-all"
              :style="
                settings.accentTheme === item.id
                  ? { borderColor: 'var(--border-subtle)', background: 'transparent', color: 'var(--text-primary)', fontWeight: 600 }
                  : { borderColor: 'var(--border-subtle)', background: 'var(--bg-surface-muted)', color: 'var(--text-secondary)' }
              "
              @pointerenter="(e) => warmLiquidThemeSweep(e.currentTarget as Element | null)"
              @click="selectAccentTheme(item.id, $event)"
            >
              <span
                v-if="settings.accentTheme === item.id"
                aria-hidden="true"
                data-glass-highlight=""
                class="cb-glass-color-active pointer-events-none absolute inset-0 rounded-lg"
                style="background: var(--accent-soft)"
              />
              <span class="relative z-20 h-3 w-3 rounded-full border border-slate-400/50" :style="{ backgroundColor: item.color }" />
              <span class="relative z-20">{{ isEn ? item.labelEn : item.label }}</span>
            </button>
          </div>
        </div>

        <!-- Theme Transition Style -->
        <div class="mt-4 border-t pt-4" style="border-color: var(--border-subtle)">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-1.5 text-xs font-medium" style="color: var(--text-primary)">
              <Waves class="h-3.5 w-3.5" style="color: var(--accent)" />
              <span>{{ isEn ? 'Theme Transition' : '主题切换动效' }}</span>
            </div>
            <button
              type="button"
              data-testid="settings-preview-theme-sweep"
              data-sweep-interrupt
              class="cb-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium"
              @pointerenter="(e) => warmLiquidThemeSweep(e.currentTarget as Element | null)"
              @click="previewThemeSweep"
            >
              <Sun v-if="settings.themeMode === 'dark'" class="pointer-events-none h-3.5 w-3.5" />
              <Moon v-else class="pointer-events-none h-3.5 w-3.5" />
              <span class="pointer-events-none">{{ settings.themeMode === 'dark' ? (isEn ? 'Light' : '切浅色') : (isEn ? 'Dark' : '切深色') }}</span>
            </button>
          </div>
          <div
            role="radiogroup"
            aria-orientation="horizontal"
            :aria-label="isEn ? 'Theme Transition' : '主题切换动效'"
            data-glass-host=""
            class="mt-2.5 grid gap-2 sm:grid-cols-3"
            style="--cb-segmented-inactive-color: var(--text-primary)"
          >
            <GlassLens
              :value="settings.themeTransitionStyle"
              orientation="grid"
              :disabled="settings.themeTransitionStyle === 'classic'"
            />
            <button
              v-for="opt in TRANSITION_STYLES"
              :key="opt.id"
              type="button"
              role="radio"
              :aria-checked="settings.themeTransitionStyle === opt.id"
              :data-testid="`theme-transition-style-${opt.id}`"
              class="relative cursor-pointer select-none rounded-xl border px-3 py-2.5 text-left transition-all"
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
                class="relative z-20 text-xs font-semibold"
                :style="{ color: settings.themeTransitionStyle === opt.id ? 'var(--accent)' : 'var(--text-primary)' }"
              >
                {{ isEn ? opt.labelEn : opt.label }}
              </div>
            </button>
          </div>

          <!-- Liquid Glass Edge Optical Effect Picker -->
          <div class="mt-4 border-t pt-4" style="border-color: var(--border-subtle)">
            <div class="flex items-center gap-1.5 text-xs font-medium" style="color: var(--text-primary)">
              <Sparkles class="h-3.5 w-3.5" style="color: var(--accent)" />
              <span>{{ isEn ? 'Glass Edge Glow' : '液态玻璃光效' }}</span>
            </div>
            <div
              role="radiogroup"
              aria-orientation="horizontal"
              :aria-label="isEn ? 'Glass Edge Glow' : '液态玻璃光效'"
              data-glass-host=""
              data-testid="glass-edge-effect-group"
              class="mt-2.5 grid gap-2 sm:grid-cols-3"
              style="--cb-segmented-inactive-color: var(--text-primary)"
            >
              <GlassLens
                :value="settings.glassEdgeEffect"
                orientation="grid"
                :disabled="settings.themeTransitionStyle === 'classic'"
              />
              <button
                v-for="fx in GLASS_EDGE_EFFECTS"
                :key="fx.id"
                type="button"
                role="radio"
                :aria-checked="settings.glassEdgeEffect === fx.id"
                :data-testid="`glass-edge-effect-${fx.id}`"
                class="relative cursor-pointer select-none rounded-xl border p-2.5 text-left transition-all"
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
                    class="text-xs font-semibold"
                    :style="{ color: settings.glassEdgeEffect === fx.id ? 'var(--accent)' : 'var(--text-primary)' }"
                  >
                    {{ isEn ? fx.labelEn : fx.label }}
                  </span>
                </div>
                <div
                  class="relative z-20 mt-2 h-1.5 w-full rounded-full"
                  :style="{ background: fx.previewGradient }"
                />
              </button>
            </div>
          </div>
        </div>

        <!-- Formula Bottom & Front Color Orientation -->
        <div class="mt-4 border-t pt-4" style="border-color: var(--border-subtle)">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="text-xs font-medium" style="color: var(--text-primary)">
              {{ isEn ? 'Formula Bottom & Front Color' : '公式库底色与朝向' }}
            </div>
            <button
              type="button"
              data-testid="settings-focus-mask-toggle"
              class="rounded-full border px-3 py-1 text-xs font-semibold transition-colors"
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
          <div class="mt-2.5">
            <BottomColorBar />
          </div>
        </div>

        <!-- Desktop Pet Controls -->
        <div class="mt-4 flex flex-wrap items-center justify-between gap-2 border-t pt-4" style="border-color: var(--border-subtle)">
          <div class="text-xs font-medium" style="color: var(--text-primary)">
            {{ isEn ? 'Desktop Pet' : '桌面萌宠' }}
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="mascot-sound-settings-toggle"
              class="cb-btn-ghost rounded-lg px-2.5 py-1 text-xs"
              @click="mascot.toggleSound()"
            >
              {{ mascot.soundEnabled ? (isEn ? 'Sound: ON' : '音效：开') : (isEn ? 'Sound: Muted' : '音效：静音') }}
            </button>
            <button
              v-if="mascot.position || mascot.scale !== 1"
              type="button"
              class="cb-btn-ghost rounded-lg px-2.5 py-1 text-xs"
              @click="mascot.resetPositionAndScale()"
            >
              {{ isEn ? 'Reset Pos & Size' : '重置位置与大小' }}
            </button>
            <button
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

      <!-- Typography & Font Controls -->
      <section
        v-if="activePane === 'all' || activePane === 'appearance'"
        data-testid="typography-settings"
        class="cb-pref-group p-5"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <Type class="h-4 w-4" style="color: var(--accent)" />
            <h2 class="text-sm font-semibold">{{ t('settings.typographyTitle') }}</h2>
          </div>
          <button
            type="button"
            data-testid="font-reset-btn"
            class="cb-btn-ghost inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs"
            @click="settings.resetTypographyDefaults(); ui.notify(isEn ? 'Typography reset to defaults' : '已恢复默认字体设置', 'info', 1500)"
          >
            <RotateCcw class="h-3.5 w-3.5" />{{ t('settings.typographyReset') }}
          </button>
        </div>

        <div class="mt-4 grid gap-4 md:grid-cols-2">
          <!-- Global UI Font Size -->
          <div class="rounded-xl border p-3.5" style="background: var(--bg-surface-muted); border-color: var(--border-subtle)">
            <div class="flex items-center justify-between text-xs font-medium">
              <span style="color: var(--text-secondary)">{{ t('settings.uiFontSize') }}</span>
              <span data-testid="font-ui-value" class="font-mono font-semibold" style="color: var(--accent)">
                {{ settings.uiFontSize }}px ({{ Math.round((settings.uiFontSize / 16) * 100) }}%)
              </span>
            </div>
            <input
              data-testid="font-ui-slider"
              type="range"
              :min="MIN_UI_FONT_SIZE"
              :max="MAX_UI_FONT_SIZE"
              step="1"
              :value="settings.uiFontSize"
              class="mt-2.5 w-full cursor-pointer accent-[var(--accent)]"
              @input="settings.setUiFontSize(Number(($event.target as HTMLInputElement).value))"
            />
            <div
              role="radiogroup"
              aria-orientation="horizontal"
              :aria-label="t('settings.uiFontSize')"
              data-glass-host=""
              class="mt-2.5 inline-flex flex-wrap gap-1.5"
              style="--cb-segmented-inactive-color: var(--text-secondary)"
            >
              <GlassLens
                :value="UI_FONT_PRESETS.some((p) => p.size === settings.uiFontSize) ? settings.uiFontSize : null"
                orientation="horizontal"
                :disabled="settings.themeTransitionStyle === 'classic'"
              />
              <button
                v-for="preset in UI_FONT_PRESETS"
                :key="preset.size"
                type="button"
                role="radio"
                :aria-checked="settings.uiFontSize === preset.size"
                class="relative cursor-pointer select-none rounded-md border px-2.5 py-1 text-xs font-medium transition-colors"
                :style="
                  settings.uiFontSize === preset.size
                    ? { background: 'transparent', color: 'var(--accent)', borderColor: 'var(--border-subtle)', fontWeight: 600 }
                    : { color: 'var(--text-secondary)', borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }
                "
                @click="settings.setUiFontSize(preset.size)"
              >
                <span
                  v-if="settings.uiFontSize === preset.size"
                  aria-hidden="true"
                  data-glass-highlight=""
                  class="cb-glass-color-active pointer-events-none absolute inset-0 rounded-md"
                  style="background: var(--accent-soft)"
                />
                <span class="relative z-20">{{ isEn ? preset.labelEn : preset.label }} {{ preset.size }}px</span>
              </button>
            </div>
          </div>

          <!-- Formula Font Size -->
          <div class="rounded-xl border p-3.5" style="background: var(--bg-surface-muted); border-color: var(--border-subtle)">
            <div class="flex items-center justify-between text-xs font-medium">
              <span style="color: var(--text-secondary)">{{ t('settings.formulaFontSize') }}</span>
              <span data-testid="font-formula-value" class="font-mono font-semibold" style="color: var(--accent)">
                {{ settings.formulaFontSize }}px
              </span>
            </div>
            <input
              data-testid="font-formula-slider"
              type="range"
              :min="MIN_FORMULA_FONT_SIZE"
              :max="MAX_FORMULA_FONT_SIZE"
              step="1"
              :value="settings.formulaFontSize"
              class="mt-2.5 w-full cursor-pointer accent-[var(--accent)]"
              @input="settings.setFormulaFontSize(Number(($event.target as HTMLInputElement).value))"
            />
            <div
              role="radiogroup"
              aria-orientation="horizontal"
              :aria-label="t('settings.formulaFontSize')"
              data-glass-host=""
              class="mt-2.5 inline-flex flex-wrap gap-1.5"
              style="--cb-segmented-inactive-color: var(--text-secondary)"
            >
              <GlassLens
                :value="FORMULA_FONT_PRESETS.some((p) => p.size === settings.formulaFontSize) ? settings.formulaFontSize : null"
                orientation="horizontal"
                :disabled="settings.themeTransitionStyle === 'classic'"
              />
              <button
                v-for="preset in FORMULA_FONT_PRESETS"
                :key="preset.size"
                type="button"
                role="radio"
                :aria-checked="settings.formulaFontSize === preset.size"
                class="relative cursor-pointer select-none rounded-md border px-2.5 py-1 text-xs font-medium transition-colors"
                :style="
                  settings.formulaFontSize === preset.size
                    ? { background: 'transparent', color: 'var(--accent)', borderColor: 'var(--border-subtle)', fontWeight: 600 }
                    : { color: 'var(--text-secondary)', borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }
                "
                @click="settings.setFormulaFontSize(preset.size)"
              >
                <span
                  v-if="settings.formulaFontSize === preset.size"
                  aria-hidden="true"
                  data-glass-highlight=""
                  class="cb-glass-color-active pointer-events-none absolute inset-0 rounded-md"
                  style="background: var(--accent-soft)"
                />
                <span class="relative z-20">{{ isEn ? preset.labelEn : preset.label }} {{ preset.size }}px</span>
              </button>
            </div>
          </div>
        </div>

        <!-- Font Family Selector -->
        <div class="mt-4">
          <div class="text-xs font-medium" style="color: var(--text-secondary)">{{ t('settings.fontFamily') }}</div>
          <div
            role="radiogroup"
            aria-orientation="horizontal"
            :aria-label="t('settings.fontFamily')"
            data-glass-host=""
            class="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4"
            style="--cb-segmented-inactive-color: var(--text-primary)"
          >
            <GlassLens
              :value="settings.fontFamilyPreset"
              orientation="grid"
              :disabled="settings.themeTransitionStyle === 'classic'"
            />
            <button
              v-for="item in FONT_FAMILY_OPTIONS"
              :key="item.id"
              type="button"
              role="radio"
              :aria-checked="settings.fontFamilyPreset === item.id"
              :data-testid="`font-family-${item.id}`"
              class="relative cursor-pointer select-none rounded-xl border p-3 text-left transition-all"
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
              <div class="relative z-20 text-xs font-semibold" :style="{ fontFamily: item.sans, color: 'var(--text-primary)' }">
                {{ isEn ? item.labelEn : item.label }}
              </div>
            </button>
          </div>
        </div>

        <!-- Live Typography Preview -->
        <div class="mt-4 rounded-xl border p-3.5" style="background: var(--bg-canvas); border-color: var(--border-subtle)">
          <div class="text-[11px] font-medium" style="color: var(--text-muted)">{{ t('settings.fontPreview') }}</div>
          <p class="mt-1 text-sm font-medium" style="color: var(--text-primary)">
            {{ isEn ? 'PLL T-Perm · Adjacent Corners & Edges' : 'PLL T-Perm · 顶层四角与对棱交换' }}
          </p>
          <p
            class="mt-1.5 font-mono font-semibold tracking-wide"
            style="color: var(--accent); font-size: var(--cb-formula-font-size, 19px)"
          >
            R U R' U' R' F R2 U' R' U' R U R' F'
          </p>
        </div>
      </section>

      <!-- AI Model Gateway Settings -->
      <section
        v-show="activePane === 'all' || activePane === 'ai'"
        data-testid="settings-ai-section"
        class="cb-pref-group p-5"
      >
        <div class="flex items-center gap-2">
          <Sparkles class="h-4 w-4" style="color: var(--accent)" />
          <h2 class="text-sm font-semibold">{{ t('settings.aiTitle') }}</h2>
        </div>
        <div class="mt-3.5">
          <AiModelConfigCard />
        </div>
      </section>

      <!-- Backup, Import/Export & Presets -->
      <section v-if="activePane === 'all' || activePane === 'data'" class="cb-pref-group p-5">
        <h2 class="text-sm font-semibold">{{ t('settings.backupTitle') }}</h2>
        <div class="mt-4 flex flex-wrap gap-2.5">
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
          <button type="button" class="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 px-3.5 py-2 text-xs font-medium text-red-500 hover:bg-red-500/10" @click="handleResetCurrentMode">
            <RotateCcw class="h-3.5 w-3.5" />{{ t('settings.resetMode') }} ({{ modeDisplayLabel(modeStore.currentMode) }})
          </button>
        </div>

        <!-- Local Snapshots -->
        <div class="mt-5">
          <div class="mb-2 text-xs font-medium" style="color: var(--text-secondary)">{{ t('settings.snapshots') }} ({{ backups.length }})</div>
          <div v-if="backups.length === 0" class="rounded-lg border border-dashed p-4 text-center text-xs" style="color: var(--text-muted)">
            {{ t('settings.noSnapshots') }}
          </div>
          <div v-else class="space-y-2">
            <div
              v-for="snap in backups"
              :key="snap.id"
              class="flex items-center justify-between rounded-lg border px-3 py-2 text-xs"
              style="background: var(--bg-surface-muted); border-color: var(--border-subtle)"
            >
              <div>
                <div class="font-medium">{{ snap.name }}</div>
                <div style="color: var(--text-muted)">{{ snap.note || snap.createdAt }}</div>
              </div>
              <div class="flex items-center gap-1.5">
                <button type="button" class="cb-btn-ghost rounded px-2.5 py-1 text-xs" @click="handleRestoreSnapshot(snap)">{{ isEn ? 'Restore' : '还原' }}</button>
                <button type="button" class="rounded p-1 text-red-500 hover:bg-red-500/10" @click="handleDeleteSnapshot(snap)">
                  <Trash2 class="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- Letter Move Icon Mapping -->
      <section v-if="activePane === 'all' || activePane === 'notation'" class="cb-pref-group p-5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-sm font-semibold">{{ t('settings.letterMapTitle') }}</h2>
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
              :disabled="settings.themeTransitionStyle === 'classic'"
            />
            <button
              v-for="m in ALL_MODES"
              :key="m"
              type="button"
              role="radio"
              :aria-checked="activeLetterMode === m"
              class="relative cursor-pointer select-none rounded-md px-2.5 py-1 text-xs font-medium transition-colors"
              :style="activeLetterMode === m ? { color: 'var(--text-primary)', fontWeight: 600 } : { color: 'var(--text-muted)' }"
              @click="activeLetterMode = m"
            >
              <span
                v-if="activeLetterMode === m"
                aria-hidden="true"
                data-glass-highlight=""
                class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-md"
              />
              <span class="relative z-20">{{ modeDisplayLabel(m) }}</span>
            </button>
          </div>
        </div>

        <div class="mt-4 grid grid-cols-4 gap-2.5 sm:grid-cols-6 md:grid-cols-8">
          <div
            v-for="letter in letters"
            :key="letter"
            class="flex flex-col items-center rounded-lg border p-2 text-center"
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
              <label class="cursor-pointer rounded px-1.5 py-0.5 text-[10px] hover:underline" style="color: var(--accent)">
                {{ isEn ? 'Replace' : '替换' }}
                <input type="file" accept=".svg,.png,.jpg,.jpeg,.webp" class="hidden" @change="handleUploadLetterIcon(letter, $event)" />
              </label>
              <button
                v-if="settings.customLetterImages[`${activeLetterMode}_${letter}`]"
                type="button"
                class="text-[10px] text-amber-600 hover:underline"
                @click="handleResetLetterIcon(letter)"
              >
                {{ isEn ? 'Reset' : '还原' }}
              </button>
            </div>
          </div>
        </div>
      </section>
      </div>
    </div>
  </div>
</template>
