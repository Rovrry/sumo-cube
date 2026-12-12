<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { Download, Languages, Moon, RefreshCw, RotateCcw, Save, Sparkles, Sun, Trash2, Type, Upload, Waves } from 'lucide-vue-next'
import AiModelConfigCard from '@/components/ai/AiModelConfigCard.vue'
import BottomColorBar from '@/components/common/BottomColorBar.vue'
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
import { ACCENT_SWEEP_PALETTES, runLiquidThemeSweep, warmLiquidThemeSweep } from '@/utils/themeTransition'
import type { AccentTheme, AppLocale, BackupRecord, CubeMode, ThemeTransitionStyle } from '@/types/domain'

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
  desc: string
  descEn: string
}> = [
  {
    id: 'wave',
    label: '液态折射波',
    labelEn: 'Distortion Wave',
    desc: 'WebGL2 光学透镜扩散环 + 边缘色散微粒',
    descEn: 'WebGL2 optical lens shockwave with chromatic sparkles'
  },
  {
    id: 'band',
    label: '液态光幕',
    labelEn: 'Luminous Band',
    desc: '页面向按钮内倾聚合，再由顶部扫落柔光带',
    descEn: 'Page leans toward switch, then luminous band sweeps top-down'
  },
  {
    id: 'classic',
    label: '经典圆形',
    labelEn: 'Classic Circle',
    desc: '原有 CSS View Transitions 圆形擦除',
    descEn: 'Original CSS View Transitions circular wipe'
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
      colors: ACCENT_SWEEP_PALETTES[accent],
      style: settings.themeTransitionStyle
    }
  )
}

function previewThemeSweep(event?: MouseEvent) {
  const nextMode = settings.themeMode === 'dark' ? 'light' : 'dark'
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

const LANGUAGE_OPTIONS: Array<{ id: AppLocale; label: string; desc: string }> = [
  { id: 'zh-CN', label: '简体中文', desc: '默认中文界面与中文 AI 复盘教练' },
  { id: 'en-US', label: 'English', desc: 'English UI navigation & English AI Solve Coach' }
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
          <p class="mt-0.5 text-[11.5px]" style="color: var(--text-muted)">
            {{ t('settings.subtitle') }}
          </p>
        </div>

        <nav
          data-testid="settings-pane-nav"
          :aria-label="isEn ? 'Settings Sections' : '设置分类导航'"
          class="cb-segmented flex flex-wrap items-center gap-0.5"
        >
          <button
            v-for="pane in SETTINGS_PANES"
            :key="pane.id"
            type="button"
            :data-testid="`settings-pane-${pane.id}`"
            class="rounded-[7px] px-2.5 py-1 text-xs font-medium transition-all"
            :class="activePane === pane.id ? 'cb-glass-active-tab' : 'hover:text-[var(--text-primary)]'"
            :style="activePane === pane.id ? { color: 'var(--accent)' } : { color: 'var(--text-secondary)' }"
            @click="activePane = pane.id"
          >
            {{ isEn ? pane.labelEn : pane.label }}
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
          <span class="text-[11px]" style="color: var(--text-muted)">
            {{ t('settings.languageHint') }}
          </span>
        </div>
        <div class="mt-3.5 grid gap-2.5 sm:grid-cols-2">
          <button
            v-for="lang in LANGUAGE_OPTIONS"
            :key="lang.id"
            type="button"
            :data-testid="`locale-${lang.id}`"
            class="rounded-xl border p-3 text-left transition-all"
            :style="
              settings.locale === lang.id
                ? { background: 'var(--accent-soft)', borderColor: 'var(--accent)' }
                : { background: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)' }
            "
            @click="settings.setLocale(lang.id)"
          >
            <div
              class="text-xs font-semibold"
              :style="{ color: settings.locale === lang.id ? 'var(--accent)' : 'var(--text-primary)' }"
            >
              {{ lang.label }}
            </div>
            <div class="mt-0.5 text-[11px]" style="color: var(--text-muted)">{{ lang.desc }}</div>
          </button>
        </div>
      </section>

      <!-- Accent Theme -->
      <section v-if="activePane === 'all' || activePane === 'appearance'" class="cb-pref-group p-5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-sm font-semibold">{{ t('settings.appearanceTitle') }}</h2>
          <span class="text-[11px]" style="color: var(--text-muted)">
            {{ t('settings.themeHint') }}
          </span>
        </div>
        <div class="mt-4">
          <div class="text-xs font-medium" style="color: var(--text-secondary)">{{ t('settings.accentColor') }}</div>
          <div class="mt-2 flex flex-wrap gap-2">
            <button
              v-for="item in ACCENTS"
              :key="item.id"
              type="button"
              class="inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-all"
              :class="settings.accentTheme === item.id ? '' : 'cb-btn-ghost'"
              :style="{
                borderColor: settings.accentTheme === item.id ? 'var(--accent)' : undefined,
                background: settings.accentTheme === item.id ? 'var(--accent-soft)' : undefined
              }"
              @pointerenter="(e) => warmLiquidThemeSweep(e.currentTarget as Element | null)"
              @click="selectAccentTheme(item.id, $event)"
            >
              <span class="h-3 w-3 rounded-full border border-slate-400/50" :style="{ backgroundColor: item.color }" />
              <span>{{ isEn ? item.labelEn : item.label }}</span>
            </button>
          </div>
        </div>

        <!-- Liquid Glass Theme Transition Style (Option A Prototype) -->
        <div class="mt-4 border-t pt-4" style="border-color: var(--border-subtle)">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div class="flex items-center gap-1.5 text-xs font-medium" style="color: var(--text-primary)">
                <Waves class="h-3.5 w-3.5" style="color: var(--accent)" />
                <span>{{ isEn ? 'Theme Switch Transition (Liquid Glass Sweep)' : '主题切换转场效果（Liquid Glass 液态波浪）' }}</span>
              </div>
              <div class="mt-0.5 text-[11px]" style="color: var(--text-muted)">
                {{
                  isEn
                    ? 'Applies to Light/Dark toggles and Accent Color switches. Zero GPU overhead at rest.'
                    : '用于浅/深主题切换与主题强调色切换；静止状态下零 GPU 负担，其余界面保持原生清爽质感。'
                }}
              </div>
            </div>
            <button
              type="button"
              data-testid="settings-preview-theme-sweep"
              class="cb-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium"
              @pointerenter="(e) => warmLiquidThemeSweep(e.currentTarget as Element | null)"
              @click="previewThemeSweep"
            >
              <Sun v-if="settings.themeMode === 'dark'" class="h-3.5 w-3.5" />
              <Moon v-else class="h-3.5 w-3.5" />
              <span>{{ settings.themeMode === 'dark' ? (isEn ? 'Preview → Light' : '切换浅色试看') : (isEn ? 'Preview → Dark' : '切换深色试看') }}</span>
            </button>
          </div>
          <div class="mt-2.5 grid gap-2 sm:grid-cols-3">
            <button
              v-for="opt in TRANSITION_STYLES"
              :key="opt.id"
              type="button"
              :data-testid="`theme-transition-style-${opt.id}`"
              class="rounded-xl border p-2.5 text-left transition-all"
              :style="
                settings.themeTransitionStyle === opt.id
                  ? { background: 'var(--accent-soft)', borderColor: 'var(--accent)' }
                  : { background: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)' }
              "
              @click="settings.setThemeTransitionStyle(opt.id)"
            >
              <div
                class="text-xs font-semibold"
                :style="{ color: settings.themeTransitionStyle === opt.id ? 'var(--accent)' : 'var(--text-primary)' }"
              >
                {{ isEn ? opt.labelEn : opt.label }}
              </div>
              <div class="mt-0.5 text-[11px] leading-snug" style="color: var(--text-muted)">
                {{ isEn ? opt.descEn : opt.desc }}
              </div>
            </button>
          </div>
        </div>

        <!-- Formula Bottom & Front Color Orientation -->
        <div class="mt-4 border-t pt-4" style="border-color: var(--border-subtle)">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div class="text-xs font-medium" style="color: var(--text-primary)">
                {{ isEn ? 'Formula Library Bottom & Front Color (WCA 24 Orientations)' : '公式库自定义底色与前面朝向（WCA 24 种真实物理朝向）' }}
              </div>
              <div class="mt-0.5 text-[11px]" style="color: var(--text-muted)">
                {{
                  isEn
                    ? 'Instant non-destructive sync across all 344 2D SVG legends, 3D animator stickers, and color wording (Smart Cube keeps physical hardware colors).'
                    : '自由切换任意底色与前面，实时同步 344 条 2D 图例、3D 魔方演练与描述色词，缓解换底色识态疲劳（智能魔方保持实体物理配色）。'
                }}
              </div>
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
                    ? 'Stage Gray Mask: ON'
                    : 'Stage Gray Mask: OFF (Full)'
                  : settings.formulaFocusMask
                    ? '阶段灰块遮罩：开'
                    : '阶段灰块遮罩：关（全彩）'
              }}
            </button>
          </div>
          <div class="mt-2.5">
            <BottomColorBar />
          </div>
        </div>

        <!-- Global AI Mascot (CubeBot) Display Controls -->
        <div class="mt-4 flex flex-wrap items-center justify-between gap-2 border-t pt-4" style="border-color: var(--border-subtle)">
          <div>
            <div class="text-xs font-medium" style="color: var(--text-primary)">
              {{ isEn ? 'Global AI Virtual Pet (CubeNeko)' : '全局悬浮 AI 魔方小猫（CubeNeko 拟人萌宠）' }}
            </div>
            <div class="mt-0.5 text-[11px]" style="color: var(--text-muted)">
              {{
                isEn
                  ? 'Anthropomorphic cat mascot with animated tail, 14 moods, strong eye-tracking, free drag, wheel/panel resize, and right-click random mood'
                  : '拟人化魔方小猫与动态萌尾，支持 14 种情绪、全身联动盯鼠、自由拖拽停驻、滚轮/面板缩放与右键随机表情'
              }}
            </div>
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
            <div class="mt-2.5 flex flex-wrap gap-1.5">
              <button
                v-for="preset in UI_FONT_PRESETS"
                :key="preset.size"
                type="button"
                class="rounded-md border px-2.5 py-1 text-xs font-medium transition-colors"
                :style="
                  settings.uiFontSize === preset.size
                    ? { background: 'var(--accent-soft)', color: 'var(--accent)', borderColor: 'var(--accent)' }
                    : { color: 'var(--text-secondary)', borderColor: 'var(--border-subtle)' }
                "
                @click="settings.setUiFontSize(preset.size)"
              >
                {{ isEn ? preset.labelEn : preset.label }} {{ preset.size }}px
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
            <div class="mt-2.5 flex flex-wrap gap-1.5">
              <button
                v-for="preset in FORMULA_FONT_PRESETS"
                :key="preset.size"
                type="button"
                class="rounded-md border px-2.5 py-1 text-xs font-medium transition-colors"
                :style="
                  settings.formulaFontSize === preset.size
                    ? { background: 'var(--accent-soft)', color: 'var(--accent)', borderColor: 'var(--accent)' }
                    : { color: 'var(--text-secondary)', borderColor: 'var(--border-subtle)' }
                "
                @click="settings.setFormulaFontSize(preset.size)"
              >
                {{ isEn ? preset.labelEn : preset.label }} {{ preset.size }}px
              </button>
            </div>
          </div>
        </div>

        <!-- Font Family Selector -->
        <div class="mt-4">
          <div class="text-xs font-medium" style="color: var(--text-secondary)">{{ t('settings.fontFamily') }}</div>
          <div class="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <button
              v-for="item in FONT_FAMILY_OPTIONS"
              :key="item.id"
              type="button"
              :data-testid="`font-family-${item.id}`"
              class="rounded-xl border p-3 text-left transition-all"
              :style="
                settings.fontFamilyPreset === item.id
                  ? { background: 'var(--accent-soft)', borderColor: 'var(--accent)' }
                  : { background: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)' }
              "
              @click="settings.setFontFamilyPreset(item.id)"
            >
              <div class="text-xs font-semibold" :style="{ fontFamily: item.sans, color: 'var(--text-primary)' }">
                {{ isEn ? item.labelEn : item.label }}
              </div>
              <div class="mt-1 text-[11px] leading-snug" style="color: var(--text-muted)">
                {{ isEn ? item.descEn : item.desc }}
              </div>
            </button>
          </div>
        </div>

        <!-- Live Typography Preview -->
        <div class="mt-4 rounded-xl border p-3.5" style="background: var(--bg-canvas); border-color: var(--border-subtle)">
          <div class="text-[11px] font-medium" style="color: var(--text-muted)">{{ t('settings.fontPreview') }}</div>
          <p class="mt-1 text-sm font-medium" style="color: var(--text-primary)">
            {{
              isEn
                ? 'PLL T-Perm · Swap adjacent corners & edges (live preview of UI font size & family)'
                : 'PLL T-Perm · 顶层四角与对棱交换（实时跟随全局界面字号与字体风格）'
            }}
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
        <p class="mt-1 text-xs" style="color: var(--text-muted)">
          {{ t('settings.aiDesc') }}
        </p>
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
          <div>
            <h2 class="text-sm font-semibold">{{ t('settings.letterMapTitle') }}</h2>
            <p class="mt-0.5 text-xs" style="color: var(--text-muted)">
              {{ t('settings.letterMapDesc') }}
            </p>
          </div>
          <div class="flex gap-1 rounded-lg p-1" style="background: var(--bg-surface-muted)">
            <button
              v-for="m in ALL_MODES"
              :key="m"
              type="button"
              class="rounded-md px-2.5 py-1 text-xs font-medium transition-colors"
              :class="activeLetterMode === m ? 'cb-glass-active-tab' : ''"
              :style="activeLetterMode === m ? undefined : { color: 'var(--text-muted)' }"
              @click="activeLetterMode = m"
            >
              {{ modeDisplayLabel(m) }}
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
