<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Download, RefreshCw, RotateCcw, Save, Trash2, Upload } from 'lucide-vue-next'
import { ALL_MODES, MODE_LABELS, getModeLetters } from '@/config/cubeModes'
import { LIQUID_GLASS_PRESET_LIST } from '@/core/liquidGlassShader'
import { db } from '@/db'
import { resetCubeModeData, restoreMissingPresets } from '@/db/seed'
import { useCubeModeStore } from '@/stores/cubeModeStore'
import { useLibraryStore } from '@/stores/libraryStore'
import { useSettingStore } from '@/stores/settingStore'
import { useUiStore } from '@/stores/uiStore'
import { createLocalSnapshot, exportAllDataJson, importDataJsonWithSnapshot } from '@/utils/backupCodec'
import { processUploadedImage } from '@/utils/imageHandler'
import { platformBridge } from '@/utils/platformBridge'
import type { AccentTheme, BackupRecord, CubeMode } from '@/types/domain'

const modeStore = useCubeModeStore()
const library = useLibraryStore()
const settings = useSettingStore()
const ui = useUiStore()

const activeLetterMode = ref<CubeMode>(modeStore.currentMode)
const backups = ref<BackupRecord[]>([])
const busy = ref(false)

const letters = computed(() => getModeLetters(activeLetterMode.value))

const ACCENTS: Array<{ id: AccentTheme; label: string; color: string }> = [
  { id: 'mono', label: '极简黑白 Mono', color: '#111111' },
  { id: 'cobalt', label: '钴蓝 Cobalt', color: '#2563EB' },
  { id: 'teal', label: '海盐青 Teal', color: '#0D9488' },
  { id: 'indigo', label: '靛紫 Indigo', color: '#4F46E5' },
  { id: 'amber', label: '琥珀 Amber', color: '#D97706' }
]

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
    const res = await platformBridge.exportJsonFile(`cubebase-linux-backup-${dateTag}.json`, json)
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
    ui.notify('官方 3×3 预设（层先法 + CFOP 共 140 态）均已完整存在，无需补充', 'info')
  } else {
    ui.notify(`已补充 ${res.addedStates} 个缺失预设状态与 ${res.addedSets} 个分组（保留了你的全部自定义修改）`, 'success')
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
  <div class="cb-scroll h-full flex-1 overflow-y-auto p-6">
    <div class="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 class="text-xl font-bold" style="color: var(--text-primary)">设置、主题与数据管理</h1>
        <p class="mt-1 text-xs" style="color: var(--text-muted)">
          纯离线本地存储，所有修改实时保存在本地数据库，支持随时快照与 JSON 备份迁移。
        </p>
      </div>

      <!-- Theme, Material & Accent -->
      <section class="cb-surface rounded-xl p-5">
        <h2 class="text-sm font-semibold">外观、液态玻璃材质与配色主题</h2>
        <div class="mt-4 grid gap-5 md:grid-cols-2">
          <div>
            <div class="text-xs font-medium" style="color: var(--text-secondary)">界面明暗模式</div>
            <div class="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                class="rounded-lg px-3.5 py-1.5 text-xs font-medium"
                :class="settings.themeMode === 'light' && settings.accentTheme !== 'mono' ? 'cb-btn-primary' : 'cb-btn-ghost'"
                @click="settings.setThemeMode('light')"
              >
                浅色 Paper Light
              </button>
              <button
                type="button"
                class="rounded-lg px-3.5 py-1.5 text-xs font-medium"
                :class="settings.themeMode === 'dark' && settings.accentTheme !== 'mono' ? 'cb-btn-primary' : 'cb-btn-ghost'"
                @click="settings.setThemeMode('dark')"
              >
                深色 Graphite Dark
              </button>
              <button
                type="button"
                class="rounded-lg px-3.5 py-1.5 text-xs font-medium"
                :class="settings.accentTheme === 'mono' && settings.themeMode === 'light' ? 'cb-btn-primary' : 'cb-btn-ghost'"
                @click="settings.applyMonochromePreset('light')"
              >
                极简纯白
              </button>
              <button
                type="button"
                class="rounded-lg px-3.5 py-1.5 text-xs font-medium"
                :class="settings.accentTheme === 'mono' && settings.themeMode === 'dark' ? 'cb-btn-primary' : 'cb-btn-ghost'"
                @click="settings.applyMonochromePreset('dark')"
              >
                极简纯黑
              </button>
            </div>
          </div>

          <div>
            <div class="text-xs font-medium" style="color: var(--text-secondary)">界面表面材质</div>
            <div class="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="material-liquid-btn"
                class="rounded-lg px-3.5 py-1.5 text-xs font-medium"
                :class="settings.surfaceMaterial === 'liquid' ? 'cb-btn-primary' : 'cb-btn-ghost'"
                @click="settings.setSurfaceMaterial('liquid')"
              >
                液态玻璃 Liquid Glass
              </button>
              <button
                type="button"
                data-testid="material-classic-btn"
                class="rounded-lg px-3.5 py-1.5 text-xs font-medium"
                :class="settings.surfaceMaterial === 'classic' ? 'cb-btn-primary' : 'cb-btn-ghost'"
                @click="settings.setSurfaceMaterial('classic')"
              >
                经典雾面 Classic
              </button>
            </div>
          </div>

          <div v-if="settings.surfaceMaterial === 'liquid'" class="md:col-span-2">
            <div class="text-xs font-medium" style="color: var(--text-secondary)">
              苹果液态玻璃折射强度（光学透镜 + 镜面棱边高光）
            </div>
            <div class="mt-2 grid gap-2 sm:grid-cols-3">
              <button
                v-for="preset in LIQUID_GLASS_PRESET_LIST"
                :key="preset.id"
                type="button"
                :data-testid="`glass-intensity-${preset.id}`"
                class="rounded-xl border px-3.5 py-2.5 text-left transition-all"
                :class="settings.glassIntensity === preset.id ? 'cb-glass-active-tab' : 'cb-btn-ghost'"
                :style="{
                  borderColor: settings.glassIntensity === preset.id ? 'var(--accent)' : undefined
                }"
                @click="settings.setGlassIntensity(preset.id)"
              >
                <div class="flex items-center justify-between">
                  <span class="text-xs font-semibold" style="color: var(--text-primary)">{{ preset.label }}</span>
                  <span
                    v-if="preset.id === 'apple'"
                    class="rounded px-1.5 py-0.5 text-[10px] font-medium"
                    style="background: var(--accent-soft); color: var(--accent)"
                  >
                    推荐
                  </span>
                </div>
                <p class="mt-1 text-[11px] leading-snug" style="color: var(--text-muted)">
                  {{ preset.desc }}
                </p>
              </button>
            </div>
          </div>

          <div class="md:col-span-2">
            <div class="text-xs font-medium" style="color: var(--text-secondary)">强调色</div>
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
                @click="settings.setAccentTheme(item.id)"
              >
                <span class="h-3 w-3 rounded-full border border-slate-400/50" :style="{ backgroundColor: item.color }" />
                <span>{{ item.label }}</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      <!-- Backup, Import/Export & Presets -->
      <section class="cb-surface rounded-xl p-5">
        <h2 class="text-sm font-semibold">公式库数据与备份</h2>
        <div class="mt-4 flex flex-wrap gap-2.5">
          <button type="button" class="cb-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium" :disabled="busy" @click="handleExportJson">
            <Download class="h-3.5 w-3.5" />导出 JSON 全部备份
          </button>
          <button type="button" class="cb-btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium" :disabled="busy" @click="handleImportJson">
            <Upload class="h-3.5 w-3.5" />导入 JSON 备份（兼容 CubeBase）
          </button>
          <button type="button" class="cb-btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium" @click="handleCreateSnapshot">
            <Save class="h-3.5 w-3.5" />立即创建本地快照
          </button>
          <button type="button" class="cb-btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium" @click="handleRestoreMissingPresets">
            <RefreshCw class="h-3.5 w-3.5" />补充缺失的官方预设（层先法 + CFOP）
          </button>
          <button type="button" class="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 px-3.5 py-2 text-xs font-medium text-red-500 hover:bg-red-500/10" @click="handleResetCurrentMode">
            <RotateCcw class="h-3.5 w-3.5" />重置当前阶数 ({{ MODE_LABELS[modeStore.currentMode] }})
          </button>
        </div>

        <!-- Local Snapshots -->
        <div class="mt-5">
          <div class="mb-2 text-xs font-medium" style="color: var(--text-secondary)">本地快照历史（{{ backups.length }}）</div>
          <div v-if="backups.length === 0" class="rounded-lg border border-dashed p-4 text-center text-xs" style="color: var(--text-muted)">
            暂无本地快照。每次覆盖导入或重置前系统会自动保存一份快照。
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
                <button type="button" class="cb-btn-ghost rounded px-2.5 py-1 text-xs" @click="handleRestoreSnapshot(snap)">还原</button>
                <button type="button" class="rounded p-1 text-red-500 hover:bg-red-500/10" @click="handleDeleteSnapshot(snap)">
                  <Trash2 class="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- Letter Move Icon Mapping -->
      <section class="cb-surface rounded-xl p-5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="text-sm font-semibold">字母动作图示映射</h2>
            <p class="mt-0.5 text-xs" style="color: var(--text-muted)">
              默认内置经审计的 2×2 / 3×3 / 4×4 矢量动作图示，支持按字母自定义上传替换或恢复默认。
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
              {{ MODE_LABELS[m] }}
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
                替换
                <input type="file" accept=".svg,.png,.jpg,.jpeg,.webp" class="hidden" @change="handleUploadLetterIcon(letter, $event)" />
              </label>
              <button
                v-if="settings.customLetterImages[`${activeLetterMode}_${letter}`]"
                type="button"
                class="text-[10px] text-amber-600 hover:underline"
                @click="handleResetLetterIcon(letter)"
              >
                还原
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>
