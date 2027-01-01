<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  BookOpen,
  ChevronRight,
  Cpu,
  Edit3,
  Folder,
  FolderOpen,
  FolderPlus,
  Info,
  PanelLeftClose,
  Plus,
  Search,
  Settings,
  Sparkles,
  Timer,
  Trash2
} from 'lucide-vue-next'
import { ALL_MODES, MODE_SHORT_LABELS } from '@/config/cubeModes'
import GlassLens from '@/components/common/GlassLens.vue'
import GlassSegmented, { type GlassSegmentedOption } from '@/components/common/GlassSegmented.vue'
import KeycapLocaleToggle from '@/components/common/KeycapLocaleToggle.vue'
import PixelThemeToggle from '@/components/common/PixelThemeToggle.vue'
import { useI18n } from '@/i18n'
import { useAiAssistantStore } from '@/stores/aiAssistantStore'
import { useCubeModeStore } from '@/stores/cubeModeStore'
import { useLibraryStore } from '@/stores/libraryStore'
import { useSettingStore } from '@/stores/settingStore'
import { useSmartCubeStore } from '@/stores/smartCubeStore'
import { useUiStore } from '@/stores/uiStore'
import { resolveNextThemeMode, runLiquidThemeSweep, warmLiquidThemeSweep } from '@/utils/themeTransition'
import appIconUrl from '@/assets/app-icon.png'
import type { CubeMode, ModuleRecord, SetRecord } from '@/types/domain'

const props = withDefaults(
  defineProps<{
    drawerStage?: 'open' | 'unfolding' | 'folding' | 'folded'
    mobileDrawer?: boolean
  }>(),
  {
    drawerStage: 'open',
    mobileDrawer: false
  }
)

const route = useRoute()
const router = useRouter()
const { t, isEn, entityName, toggleLocale } = useI18n()
const aiAssistant = useAiAssistantStore()
const modeStore = useCubeModeStore()
const library = useLibraryStore()
const settings = useSettingStore()
const smartCube = useSmartCubeStore()
const ui = useUiStore()

const showModuleModal = ref(false)
const editingModule = ref<ModuleRecord | null>(null)
const modFormName = ref('')
const modFormDesc = ref('')
const modFormColor = ref('#2563EB')

const showSetModal = ref(false)
const editingSet = ref<SetRecord | null>(null)
const setFormName = ref('')
const setFormDesc = ref('')

const expandedFolders = ref<Record<string, boolean>>({ CFOP: true })

interface SidebarFolderEntry {
  kind: 'folder'
  name: string
  modules: ModuleRecord[]
}

interface SidebarModuleEntry {
  kind: 'module'
  module: ModuleRecord
}

type SidebarTreeEntry = SidebarFolderEntry | SidebarModuleEntry

const sidebarEntries = computed<SidebarTreeEntry[]>(() => {
  const entries: SidebarTreeEntry[] = []
  const folderMap = new Map<string, SidebarFolderEntry>()

  for (const mod of library.modules) {
    const folderName = mod.folder?.trim()
    if (folderName) {
      let group = folderMap.get(folderName)
      if (!group) {
        group = { kind: 'folder', name: folderName, modules: [] }
        folderMap.set(folderName, group)
        entries.push(group)
      }
      group.modules.push(mod)
    } else {
      entries.push({ kind: 'module', module: mod })
    }
  }
  return entries
})

const activeModuleSets = computed(() =>
  library.selectedModuleId ? library.getSetsByModule(library.selectedModuleId) : []
)

// Layered drawer stagger indices: open cascades top -> bottom; close rolls up bottom -> top
const MAX_STAGGER_STEP = 12
const drawerLayerTiming = computed(() => {
  const sysRowMap = new Map<string, number>()
  let cursor = 0
  const sysHeaderIdx = cursor++

  for (const entry of sidebarEntries.value) {
    if (entry.kind === 'folder') {
      sysRowMap.set(`folder-${entry.name}`, cursor++)
      if (expandedFolders.value[entry.name]) {
        for (const mod of entry.modules) {
          sysRowMap.set(`mod-${mod.id}`, cursor++)
        }
      }
    } else {
      sysRowMap.set(`mod-${entry.module.id}`, cursor++)
    }
  }

  const setsHeaderIdx = cursor++
  const setRowMap = new Map<number, number>()
  for (const s of activeModuleSets.value) {
    if (s.id != null) {
      setRowMap.set(s.id, cursor++)
    }
  }
  const footerIdx = cursor++
  const total = Math.max(1, cursor - 1)

  return {
    sysHeaderIdx,
    sysRowMap,
    setsHeaderIdx,
    setRowMap,
    footerIdx,
    total
  }
})

function drawerItemStyle(openIdx: number): Record<string, string> {
  const total = drawerLayerTiming.value.total
  const clampedOpen = Math.min(openIdx, MAX_STAGGER_STEP)
  const rawClose = Math.max(0, total - openIdx)
  const clampedClose = Math.min(rawClose, MAX_STAGGER_STEP)
  return {
    '--cb-drawer-open-delay': `${clampedOpen * 24}ms`,
    '--cb-drawer-close-delay': `${clampedClose * 14}ms`
  }
}

const drawerSectionsOpen = computed(() => props.drawerStage === 'open' || props.drawerStage === 'unfolding')

function getFolderProgress(folderModules: ModuleRecord[]): { mastered: number; total: number; percent: number } {
  let mastered = 0
  let total = 0
  for (const m of folderModules) {
    if (!m.id) continue
    const p = library.getModuleProgress(m.id)
    mastered += p.mastered
    total += p.total
  }
  return {
    mastered,
    total,
    percent: total === 0 ? 0 : Math.round((mastered / total) * 100)
  }
}

function toggleFolder(folderName: string) {
  expandedFolders.value = {
    ...expandedFolders.value,
    [folderName]: !expandedFolders.value[folderName]
  }
}

const glassLensEnabled = computed(() => true)

const activeSidebarModuleKey = computed<string | null>(() => {
  if (route.path !== '/' || library.selectedModuleId == null) return null
  return `${modeStore.currentMode}:${library.selectedModuleId}`
})

const sidebarModulesLayoutKey = computed(() => {
  const openFolders = Object.entries(expandedFolders.value)
    .filter(([, open]) => open)
    .map(([name]) => name)
    .sort()
    .join(',')
  const modSig = library.modules.map((m) => m.id).join(',')
  return `${modeStore.currentMode}|${openFolders}|${modSig}`
})

const activeSidebarSetKey = computed<string | null>(() => {
  if (route.path !== '/' || library.selectedSetId == null) return null
  return `${library.selectedModuleId ?? 'none'}:${library.selectedSetId}`
})

const activePrimaryRoute = computed<string | null>(() => {
  if (route.path === '/' || route.path === '/timer' || route.path === '/smart-cube') {
    return route.path
  }
  return null
})

const primaryNavOptions = computed<GlassSegmentedOption[]>(() => [
  {
    value: '/',
    label: t('nav.library'),
    icon: BookOpen,
    testId: 'primary-nav-library'
  },
  {
    value: '/timer',
    label: t('nav.timer'),
    icon: Timer,
    testId: 'primary-nav-timer'
  },
  {
    value: '/smart-cube',
    label: t('nav.smartCube'),
    icon: Cpu,
    testId: 'primary-nav-smart-cube',
    badgeDot: smartCube.isConnected,
    badgeTitle: isEn.value ? 'Smart Cube Connected' : '智能魔方已连接'
  }
])

const cubeModeOptions = computed<GlassSegmentedOption[]>(() =>
  ALL_MODES.map((m) => ({
    value: m,
    label: MODE_SHORT_LABELS[m],
    testId: `cube-mode-${m}`
  }))
)

function openAboutSecondaryModal() {
  if (props.mobileDrawer) {
    ui.closeMobileDrawer()
  }
  ui.openAbout()
}

function navigatePrimary(path: string) {
  ui.closeMobileDetail()
  if (props.mobileDrawer) {
    ui.closeMobileDrawer()
  }
  if (route.path !== path) {
    void router.push(path)
  }
}

async function switchMode(mode: CubeMode) {
  modeStore.setMode(mode)
  await library.loadMode(mode)
  ui.closeMobileDetail()
  if (route.path !== '/') await router.push('/')
}

function selectModule(moduleId: number) {
  library.selectedModuleId = moduleId
  const modSets = library.getSetsByModule(moduleId)
  const defaultSet = modSets.find((s) => s.type === 'builtIn') ?? modSets[0]
  library.selectedSetId = defaultSet?.id ?? null
  const firstState = defaultSet?.id ? library.getStatesBySet(defaultSet.id)[0] : undefined
  library.selectedStateId = firstState?.id ?? null
  ui.closeMobileDetail()
  if (props.mobileDrawer) {
    ui.closeMobileDrawer()
  }
  if (route.path !== '/') void router.push('/')
}

function selectSet(setId: number) {
  library.selectedSetId = setId
  const firstState = library.getStatesBySet(setId)[0]
  library.selectedStateId = firstState?.id ?? null
  ui.closeMobileDetail()
  if (props.mobileDrawer) {
    ui.closeMobileDrawer()
  }
  if (route.path !== '/') void router.push('/')
}

function openCreateModule() {
  editingModule.value = null
  modFormName.value = ''
  modFormDesc.value = ''
  modFormColor.value = '#0EA5E9'
  showModuleModal.value = true
}

function openEditModule(mod: ModuleRecord) {
  editingModule.value = mod
  modFormName.value = mod.name
  modFormDesc.value = mod.desc
  modFormColor.value = mod.color
  showModuleModal.value = true
}

async function submitModule() {
  try {
    if (editingModule.value?.id) {
      await library.updateModule(editingModule.value.id, {
        name: modFormName.value,
        desc: modFormDesc.value,
        color: modFormColor.value
      })
      ui.notify('模块已更新', 'success')
    } else {
      await library.addModule(modFormName.value, modFormDesc.value, modFormColor.value)
      ui.notify('已创建自定义模块', 'success')
    }
    showModuleModal.value = false
  } catch (err) {
    ui.notify(err instanceof Error ? err.message : '操作失败', 'error')
  }
}

async function confirmDeleteModule(mod: ModuleRecord) {
  if (!mod.id) return
  const ok = await ui.confirm({
    title: mod.type === 'builtIn' ? '删除内置公式体系' : '删除自定义模块',
    message:
      mod.type === 'builtIn'
        ? `删除内置体系“${mod.name}”将清除其下全部状态与公式（后续仍可在「设置 → 恢复缺失的官方预设」中一键还原），确定继续？`
        : `删除模块“${mod.name}”将同时清除其下全部状态集、状态与公式且不可恢复，确定继续？`,
    confirmText: '确认删除',
    danger: true
  })
  if (!ok) return
  try {
    await library.deleteModuleCascade(mod.id)
    ui.notify(`已删除体系「${mod.name}」`, 'success')
  } catch (err) {
    ui.notify(err instanceof Error ? err.message : '删除失败', 'error')
  }
}

function openCreateSet() {
  if (!library.selectedModuleId) return
  editingSet.value = null
  setFormName.value = ''
  setFormDesc.value = ''
  showSetModal.value = true
}

function openEditSet(setItem: SetRecord) {
  editingSet.value = setItem
  setFormName.value = setItem.name
  setFormDesc.value = setItem.desc
  showSetModal.value = true
}

async function submitSet() {
  if (!library.selectedModuleId) return
  try {
    if (editingSet.value?.id) {
      await library.updateSet(editingSet.value.id, {
        name: setFormName.value,
        desc: setFormDesc.value
      })
      ui.notify('状态集已更新', 'success')
    } else {
      await library.addSet(library.selectedModuleId, setFormName.value, setFormDesc.value)
      ui.notify('已新建状态集', 'success')
    }
    showSetModal.value = false
  } catch (err) {
    ui.notify(err instanceof Error ? err.message : '操作失败', 'error')
  }
}

async function confirmDeleteSet(setItem: SetRecord) {
  if (!setItem.id) return
  const ok = await ui.confirm({
    title: '删除状态集',
    message: `确定删除状态集“${setItem.name}”？\n仅删除该分组集合与关联关系，不会删除状态实体与公式。`,
    confirmText: '确认删除',
    danger: true
  })
  if (!ok) return
  try {
    await library.deleteSetOnly(setItem.id)
    ui.notify('状态集已删除', 'success')
  } catch (err) {
    ui.notify(err instanceof Error ? err.message : '删除失败', 'error')
  }
}

function toggleThemeMode(event?: MouseEvent) {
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
</script>

<template>
  <aside
    class="cb-glass-sidebar flex h-full shrink-0 flex-col border-r"
    :class="mobileDrawer ? 'w-full' : 'w-[252px]'"
    :data-drawer-stage="drawerStage"
    style="border-color: var(--border-subtle)"
  >
    <!-- macOS 52px Sidebar Top Header Bar -->
    <div class="flex h-[52px] shrink-0 items-center justify-between border-b px-3.5" style="border-color: var(--border-subtle)">
      <button
        type="button"
        data-testid="sidebar-brand-about-btn"
        :aria-label="isEn ? 'About SuMo' : '关于素魔'"
        :title="isEn ? 'About SuMo' : '关于素魔'"
        class="flex min-w-0 cursor-pointer items-center gap-2.5 rounded-lg py-0.5 pr-1.5 text-left transition-transform hover:opacity-90 active:scale-[0.97]"
        @click="openAboutSecondaryModal"
      >
        <div
          class="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border shadow-sm"
          style="background: #ffffff; border-color: var(--border-subtle)"
        >
          <img
            :src="appIconUrl"
            :alt="isEn ? 'SuMo' : '素魔'"
            class="h-full w-full object-cover"
          />
        </div>
        <div class="min-w-0">
          <div class="truncate text-[13.5px] font-semibold tracking-tight leading-tight" style="color: var(--text-primary)">{{ isEn ? 'SuMo' : '素魔' }}</div>
          <div class="truncate text-[10.5px] leading-tight" style="color: var(--text-muted)">{{ t('brand.subtitle') }}</div>
        </div>
      </button>

      <div class="flex shrink-0 items-center gap-1.5">
        <KeycapLocaleToggle
          test-id="sidebar-locale-toggle"
          size="sm"
          :locale="settings.locale"
          :aria-label="t('nav.switchLang')"
          :title="t('nav.switchLang')"
          @toggle="toggleLocale"
        />

        <PixelThemeToggle
          test-id="sidebar-theme-toggle"
          size="sm"
          :is-dark="settings.themeMode === 'dark'"
          :aria-label="settings.themeMode === 'dark' ? t('nav.toggleLight') : t('nav.toggleDark')"
          :title="settings.themeMode === 'dark' ? t('nav.toggleLight') : t('nav.toggleDark')"
          @warm="(el) => warmLiquidThemeSweep(el)"
          @toggle="toggleThemeMode"
        />

        <button
          v-if="mobileDrawer"
          type="button"
          data-testid="sidebar-collapse-btn"
          :aria-label="isEn ? 'Close Menu' : '关闭菜单'"
          :title="isEn ? 'Close Menu' : '关闭菜单'"
          class="flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
          style="color: var(--text-secondary)"
          @click="ui.closeMobileDrawer()"
        >
          <PanelLeftClose class="h-3.5 w-3.5" />
        </button>
      </div>
    </div>

    <!-- Primary Workspace Segmented Switcher (Apple HIG + WebGL2 Liquid Glass Lens) -->
    <div class="px-3 pt-3">
      <GlassSegmented
        :model-value="activePrimaryRoute"
        :options="primaryNavOptions"
        :group-label="isEn ? 'Primary Workspace Navigation' : '主工作区切换'"
        :glass-enabled="glassLensEnabled"
        variant="stacked"
        active-tone="accent"
        inactive-tone="secondary"
        @select="navigatePrimary"
      />
    </div>

    <!-- Cube Mode Segmented Control -->
    <div class="px-3 pt-2">
      <GlassSegmented
        :model-value="modeStore.currentMode"
        :options="cubeModeOptions"
        :group-label="isEn ? 'Cube Puzzle Mode' : '魔方阶数切换'"
        :glass-enabled="glassLensEnabled"
        variant="compact"
        active-tone="primary"
        inactive-tone="muted"
        @select="(val) => switchMode(val as CubeMode)"
      />
    </div>

    <!-- Spotlight-style Search & AI Assistant Triggers -->
    <div class="flex flex-col gap-1.5 px-3 pt-2.5">
      <button
        type="button"
        class="flex h-8 w-full items-center justify-between rounded-lg border px-2.5 text-xs transition-colors hover:border-[var(--border-strong)]"
        style="background: var(--bg-surface); border-color: var(--border-subtle); color: var(--text-muted)"
        @click="ui.searchOpen = true"
      >
        <span class="inline-flex items-center gap-2 truncate"><Search class="h-3.5 w-3.5 shrink-0" />{{ t('nav.searchPlaceholder') }}</span>
        <kbd class="shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px]" style="border-color: var(--border-subtle); background: var(--bg-surface-muted)">Ctrl K</kbd>
      </button>
      <button
        type="button"
        data-testid="sidebar-ai-assistant-btn"
        class="flex h-8 w-full cursor-pointer items-center justify-between rounded-lg border px-2.5 text-xs font-medium transition-colors hover:border-[var(--accent)]"
        style="background: var(--accent-soft); border-color: color-mix(in srgb, var(--accent) 32%, var(--border-subtle)); color: var(--accent)"
        @click="ui.closeMobileDrawer(); aiAssistant.openModal()"
      >
        <span class="inline-flex items-center gap-2 truncate">
          <Sparkles class="h-3.5 w-3.5 shrink-0" />
          {{ isEn ? 'AI Assistant · Manage Formulas' : 'AI 助手 · 增删公式' }}
        </span>
        <kbd class="shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px]" style="border-color: color-mix(in srgb, var(--accent) 32%, transparent); background: var(--bg-surface)">Ctrl J</kbd>
      </button>
    </div>

    <!-- Scrollable macOS Finder-style Sidebar Tree (Coordinated Layered Vertical Drawers) -->
    <div class="cb-scroll mt-3.5 flex-1 space-y-5 overflow-y-auto px-2.5 pb-4">
      <!-- Layer Drawer 1: Algorithm Systems -->
      <div
        data-testid="sidebar-systems-drawer"
        class="cb-drawer-section cb-drawer-section--systems"
        :data-open="drawerSectionsOpen ? 'true' : 'false'"
      >
        <div class="cb-drawer-section-inner">
          <div
            class="cb-drawer-item mb-1 flex items-center justify-between px-2"
            :style="drawerItemStyle(drawerLayerTiming.sysHeaderIdx)"
          >
            <span class="text-[11px] font-semibold tracking-wide" style="color: var(--text-muted)">{{ t('nav.systems') }}</span>
            <button
              type="button"
              :aria-label="t('nav.newModule')"
              class="flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
              :title="t('nav.newModule')"
              style="color: var(--text-muted)"
              @click="openCreateModule"
            >
              <Plus class="h-3.5 w-3.5" />
            </button>
          </div>

          <div
            v-if="sidebarEntries.length === 0"
            class="cb-drawer-item mx-1 rounded-lg border border-dashed p-3 text-center text-xs"
            :style="[{ color: 'var(--text-muted)' }, drawerItemStyle(drawerLayerTiming.sysHeaderIdx + 1)]"
          >
            {{ t('nav.emptyModules') }}
          </div>

          <div
            role="radiogroup"
            aria-orientation="vertical"
            :aria-label="t('nav.systems')"
            data-glass-host=""
            data-testid="sidebar-modules-group"
            class="space-y-0.5"
            style="--cb-segmented-inactive-color: var(--text-primary)"
          >
            <GlassLens
              :value="activeSidebarModuleKey"
              :layout-key="sidebarModulesLayoutKey"
              orientation="vertical"
              :disabled="!glassLensEnabled"
            />
            <template v-for="entry in sidebarEntries" :key="entry.kind === 'folder' ? `folder-${entry.name}` : `mod-${entry.module.id}`">
              <!-- Collapsible Folder (macOS Clean Disclosure Group) -->
              <div v-if="entry.kind === 'folder'" data-testid="sidebar-folder" class="py-0.5">
                <button
                  type="button"
                  data-glass-no-drag=""
                  class="cb-sidebar-row cb-drawer-item flex w-full items-center justify-between px-2 py-1.5 text-left"
                  :style="drawerItemStyle(drawerLayerTiming.sysRowMap.get(`folder-${entry.name}`) ?? 1)"
                  @click="toggleFolder(entry.name)"
                >
                  <div class="flex min-w-0 items-center gap-2">
                    <ChevronRight
                      class="h-3.5 w-3.5 shrink-0 transition-transform duration-200"
                      :class="expandedFolders[entry.name] ? 'rotate-90' : ''"
                      style="color: var(--text-muted)"
                    />
                    <FolderOpen v-if="expandedFolders[entry.name]" class="h-3.5 w-3.5 shrink-0" style="color: var(--accent)" />
                    <Folder v-else class="h-3.5 w-3.5 shrink-0" style="color: var(--accent)" />
                    <span class="truncate text-[13px] font-semibold" style="color: var(--text-primary)">{{ entry.name }}</span>
                  </div>
                  <span class="text-[11px] font-medium tabular-nums" style="color: var(--text-muted)">
                    {{ getFolderProgress(entry.modules).mastered }}/{{ getFolderProgress(entry.modules).total }}
                  </span>
                </button>

                <!-- Nested Sub-Modules (F2L, OLL, PLL) -->
                <div class="cb-accordion-grid" :data-open="expandedFolders[entry.name] ? 'true' : 'false'">
                  <div class="cb-accordion-inner">
                    <div class="mt-0.5 space-y-0.5 pl-4">
                      <div
                        v-for="mod in entry.modules"
                        :key="mod.id"
                        role="radio"
                        :aria-checked="route.path === '/' && library.selectedModuleId === mod.id"
                        :data-testid="`sidebar-module-${mod.id}`"
                        class="cb-sidebar-row cb-drawer-item group relative cursor-pointer select-none px-2.5 py-1.5"
                        :style="[
                          {
                            color: route.path === '/' && library.selectedModuleId === mod.id ? 'var(--accent)' : 'var(--text-primary)'
                          },
                          drawerItemStyle(drawerLayerTiming.sysRowMap.get(`mod-${mod.id}`) ?? 2)
                        ]"
                        @click="selectModule(mod.id!)"
                      >
                        <span
                          v-if="route.path === '/' && library.selectedModuleId === mod.id"
                          aria-hidden="true"
                          data-glass-highlight=""
                          class="pointer-events-none absolute inset-0 rounded-[8px]"
                          style="background: var(--accent-soft)"
                        />
                        <div class="relative z-20 flex items-center justify-between gap-2">
                          <div class="flex min-w-0 items-center gap-2">
                            <span class="h-2 w-2 shrink-0 rounded-full" :style="{ backgroundColor: mod.color }" />
                            <span
                              class="truncate text-[12.5px] font-medium"
                              :style="{
                                fontWeight: route.path === '/' && library.selectedModuleId === mod.id ? 600 : 500
                              }"
                            >
                              {{ entityName(mod.name) }}
                            </span>
                          </div>
                          <div class="flex items-center gap-1">
                            <span class="text-[11px] tabular-nums" style="color: var(--text-muted)">
                              {{ library.getModuleProgress(mod.id!).mastered }}/{{ library.getModuleProgress(mod.id!).total }}
                            </span>
                            <button
                              type="button"
                              data-glass-no-drag=""
                              class="hidden rounded p-0.5 hover:bg-black/10 group-hover:inline-flex"
                              title="编辑子模块"
                              @click.stop="openEditModule(mod)"
                            >
                              <Edit3 class="h-3 w-3" style="color: var(--text-muted)" />
                            </button>
                            <button
                              type="button"
                              data-glass-no-drag=""
                              class="hidden rounded p-0.5 text-red-500 hover:bg-red-500/10 group-hover:inline-flex"
                              title="删除体系"
                              @click.stop="confirmDeleteModule(mod)"
                            >
                              <Trash2 class="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                        <div class="relative z-20 mt-1 h-[3px] w-full overflow-hidden rounded-full" style="background: var(--border-subtle)">
                          <div
                            class="h-full rounded-full transition-all duration-300"
                            :style="{
                              width: `${library.getModuleProgress(mod.id!).percent}%`,
                              backgroundColor: mod.color
                            }"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Standalone Top-Level Module (macOS Clean Row) -->
              <div
                v-else
                role="radio"
                :aria-checked="route.path === '/' && library.selectedModuleId === entry.module.id"
                :data-testid="`sidebar-module-${entry.module.id}`"
                class="cb-sidebar-row cb-drawer-item group relative cursor-pointer select-none px-2.5 py-1.5"
                :style="[
                  {
                    color: route.path === '/' && library.selectedModuleId === entry.module.id ? 'var(--accent)' : 'var(--text-primary)'
                  },
                  drawerItemStyle(drawerLayerTiming.sysRowMap.get(`mod-${entry.module.id}`) ?? 1)
                ]"
                @click="selectModule(entry.module.id!)"
              >
                <span
                  v-if="route.path === '/' && library.selectedModuleId === entry.module.id"
                  aria-hidden="true"
                  data-glass-highlight=""
                  class="pointer-events-none absolute inset-0 rounded-[8px]"
                  style="background: var(--accent-soft)"
                />
                <div class="relative z-20 flex items-center justify-between gap-2">
                  <div class="flex min-w-0 items-center gap-2">
                    <span class="h-2 w-2 shrink-0 rounded-full" :style="{ backgroundColor: entry.module.color }" />
                    <span
                      class="truncate text-[13px]"
                      :style="{
                        fontWeight: route.path === '/' && library.selectedModuleId === entry.module.id ? 600 : 500
                      }"
                    >
                      {{ entityName(entry.module.name) }}
                    </span>
                  </div>
                  <div class="flex items-center gap-1">
                    <span class="text-[11px] tabular-nums" style="color: var(--text-muted)">
                      {{ library.getModuleProgress(entry.module.id!).mastered }}/{{ library.getModuleProgress(entry.module.id!).total }}
                    </span>
                    <button
                      type="button"
                      data-glass-no-drag=""
                      class="hidden rounded p-0.5 hover:bg-black/10 group-hover:inline-flex"
                      title="编辑模块"
                      @click.stop="openEditModule(entry.module)"
                    >
                      <Edit3 class="h-3 w-3" style="color: var(--text-muted)" />
                    </button>
                    <button
                      type="button"
                      data-glass-no-drag=""
                      class="hidden rounded p-0.5 text-red-500 hover:bg-red-500/10 group-hover:inline-flex"
                      title="删除体系"
                      @click.stop="confirmDeleteModule(entry.module)"
                    >
                      <Trash2 class="h-3 w-3" />
                    </button>
                  </div>
                </div>

                <div class="relative z-20 mt-1 h-[3px] w-full overflow-hidden rounded-full" style="background: var(--border-subtle)">
                  <div
                    class="h-full rounded-full transition-all duration-300"
                    :style="{
                      width: `${library.getModuleProgress(entry.module.id!).percent}%`,
                      backgroundColor: entry.module.color
                    }"
                  />
                </div>
              </div>
            </template>
          </div>
        </div>
      </div>

      <!-- Layer Drawer 2: State Sets for Active Module -->
      <div
        v-if="library.selectedModuleId"
        data-testid="sidebar-sets-drawer"
        class="cb-drawer-section cb-drawer-section--sets"
        :data-open="drawerSectionsOpen ? 'true' : 'false'"
      >
        <div class="cb-drawer-section-inner">
          <div
            class="cb-drawer-item mb-1 flex items-center justify-between px-2"
            :style="drawerItemStyle(drawerLayerTiming.setsHeaderIdx)"
          >
            <span class="text-[11px] font-semibold tracking-wide" style="color: var(--text-muted)">{{ t('nav.sets') }}</span>
            <button
              type="button"
              :aria-label="t('nav.newSet')"
              class="flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
              :title="t('nav.newSet')"
              style="color: var(--text-muted)"
              @click="openCreateSet"
            >
              <FolderPlus class="h-3.5 w-3.5" />
            </button>
          </div>

          <div
            role="radiogroup"
            aria-orientation="vertical"
            :aria-label="t('nav.sets')"
            data-glass-host=""
            data-testid="sidebar-sets-group"
            class="space-y-0.5"
            style="--cb-segmented-inactive-color: var(--text-secondary)"
          >
            <GlassLens :value="activeSidebarSetKey" orientation="vertical" :disabled="!glassLensEnabled" />
            <div
              v-for="setItem in activeModuleSets"
              :key="setItem.id"
              role="radio"
              :aria-checked="route.path === '/' && library.selectedSetId === setItem.id"
              :data-testid="`sidebar-set-${setItem.id}`"
              class="cb-sidebar-row cb-drawer-item group relative flex cursor-pointer select-none items-center justify-between px-2.5 py-1.5 text-[12.5px]"
              :style="[
                route.path === '/' && library.selectedSetId === setItem.id
                  ? { color: 'var(--text-primary)', fontWeight: 600 }
                  : { color: 'var(--text-secondary)' },
                drawerItemStyle(drawerLayerTiming.setRowMap.get(setItem.id!) ?? drawerLayerTiming.setsHeaderIdx + 1)
              ]"
              @click="selectSet(setItem.id!)"
            >
              <span
                v-if="route.path === '/' && library.selectedSetId === setItem.id"
                aria-hidden="true"
                data-glass-highlight=""
                class="pointer-events-none absolute inset-0 rounded-[8px]"
                style="background: var(--bg-hover)"
              />
              <span class="relative z-20 truncate">{{ entityName(setItem.name) }}</span>
              <div class="relative z-20 flex items-center gap-1">
                <span class="tabular-nums text-[11px]" style="color: var(--text-muted)">
                  {{ library.getStatesBySet(setItem.id!).length }}
                </span>
                <button
                  v-if="setItem.type === 'custom'"
                  type="button"
                  data-glass-no-drag=""
                  class="hidden rounded p-0.5 hover:bg-black/10 group-hover:inline-flex"
                  title="编辑状态集"
                  @click.stop="openEditSet(setItem)"
                >
                  <Edit3 class="h-3 w-3" />
                </button>
                <button
                  v-if="setItem.type === 'custom'"
                  type="button"
                  data-glass-no-drag=""
                  class="hidden rounded p-0.5 text-red-500 hover:bg-red-500/10 group-hover:inline-flex"
                  title="删除状态集"
                  @click.stop="confirmDeleteSet(setItem)"
                >
                  <Trash2 class="h-3 w-3" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Bottom Utility Footer (folds up first on collapse, settles in last on expand) -->
    <div
      class="cb-drawer-item space-y-0.5 border-t px-2.5 py-2"
      :style="[{ borderColor: 'var(--border-subtle)' }, drawerItemStyle(drawerLayerTiming.footerIdx)]"
    >
      <button
        type="button"
        class="cb-sidebar-row flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-xs font-medium"
        :style="route.path === '/settings' ? { background: 'var(--accent-soft)', color: 'var(--accent)' } : { color: 'var(--text-secondary)' }"
        @click="navigatePrimary('/settings')"
      >
        <span class="inline-flex min-w-0 items-center gap-2 truncate">
          <Settings class="h-3.5 w-3.5 shrink-0" />
          <span class="truncate">{{ t('nav.settings') }}</span>
        </span>
        <kbd v-if="!mobileDrawer" class="shrink-0 font-mono text-[10px] opacity-65">Ctrl ,</kbd>
      </button>
      <button
        type="button"
        data-testid="sidebar-about-btn"
        class="cb-sidebar-row flex w-full items-center gap-2 px-2.5 py-1.5 text-xs font-medium"
        :style="ui.aboutOpen || route.path === '/about' ? { background: 'var(--accent-soft)', color: 'var(--accent)' } : { color: 'var(--text-secondary)' }"
        @click="openAboutSecondaryModal"
      >
        <Info class="h-3.5 w-3.5 shrink-0" />
        <span class="truncate">{{ t('nav.about') }}</span>
      </button>
    </div>

    <!-- Module Modal -->
    <Teleport to="body">
      <Transition name="cb-modal">
        <div v-if="showModuleModal" class="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4" @click.self="showModuleModal = false">
          <div class="cb-glass-modal w-full max-w-sm rounded-2xl p-5">
            <h3 class="text-base font-semibold">{{ editingModule ? '编辑模块' : '新建模块' }}</h3>
            <div class="mt-4 space-y-3">
              <div>
                <label class="mb-1 block text-xs" style="color: var(--text-secondary)">模块名称</label>
                <input v-model="modFormName" type="text" placeholder="例如：COLL / Winter Variation" class="w-full rounded-lg border px-3 py-2 text-sm outline-none" style="background: var(--bg-surface-muted); color: var(--text-primary)" />
              </div>
              <div>
                <label class="mb-1 block text-xs" style="color: var(--text-secondary)">描述</label>
                <input v-model="modFormDesc" type="text" placeholder="简短说明" class="w-full rounded-lg border px-3 py-2 text-sm outline-none" style="background: var(--bg-surface-muted); color: var(--text-primary)" />
              </div>
              <div>
                <label class="mb-1 block text-xs" style="color: var(--text-secondary)">模块标识色</label>
                <div class="flex gap-2">
                  <button
                    v-for="c in ['#2563EB', '#4F46E5', '#9333EA', '#0D9488', '#D97706', '#DC2626']"
                    :key="c"
                    type="button"
                    class="h-6 w-6 rounded-full border-2"
                    :style="{ backgroundColor: c, borderColor: modFormColor === c ? 'var(--text-primary)' : 'transparent' }"
                    @click="modFormColor = c"
                  />
                </div>
              </div>
            </div>
            <div class="mt-5 flex justify-end gap-2">
              <button type="button" class="cb-btn-ghost rounded-lg px-3.5 py-1.5 text-sm" @click="showModuleModal = false">取消</button>
              <button type="button" class="cb-btn-primary rounded-lg px-3.5 py-1.5 text-sm" @click="submitModule">保存</button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- Set Modal -->
    <Teleport to="body">
      <Transition name="cb-modal">
        <div v-if="showSetModal" class="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4" @click.self="showSetModal = false">
          <div class="cb-glass-modal w-full max-w-sm rounded-2xl p-5">
            <h3 class="text-base font-semibold">{{ editingSet ? '编辑状态集' : '新建状态集' }}</h3>
            <div class="mt-4 space-y-3">
              <div>
                <label class="mb-1 block text-xs" style="color: var(--text-secondary)">状态集名称</label>
                <input v-model="setFormName" type="text" placeholder="例如：高频必背 / 弱项巩固" class="w-full rounded-lg border px-3 py-2 text-sm outline-none" style="background: var(--bg-surface-muted); color: var(--text-primary)" />
              </div>
              <div>
                <label class="mb-1 block text-xs" style="color: var(--text-secondary)">描述</label>
                <input v-model="setFormDesc" type="text" placeholder="可选" class="w-full rounded-lg border px-3 py-2 text-sm outline-none" style="background: var(--bg-surface-muted); color: var(--text-primary)" />
              </div>
            </div>
            <div class="mt-5 flex justify-end gap-2">
              <button type="button" class="cb-btn-ghost rounded-lg px-3.5 py-1.5 text-sm" @click="showSetModal = false">取消</button>
              <button type="button" class="cb-btn-primary rounded-lg px-3.5 py-1.5 text-sm" @click="submitSet">保存</button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>
  </aside>
</template>
