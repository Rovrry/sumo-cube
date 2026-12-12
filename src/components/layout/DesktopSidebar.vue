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
  Layers,
  Moon,
  PanelLeftClose,
  Plus,
  Search,
  Settings,
  Sun,
  Timer,
  Trash2
} from 'lucide-vue-next'
import { ALL_MODES, MODE_SHORT_LABELS } from '@/config/cubeModes'
import { useI18n } from '@/i18n'
import { useCubeModeStore } from '@/stores/cubeModeStore'
import { useLibraryStore } from '@/stores/libraryStore'
import { useSettingStore } from '@/stores/settingStore'
import { useSmartCubeStore } from '@/stores/smartCubeStore'
import { useUiStore } from '@/stores/uiStore'
import { runLiquidThemeSweep, warmLiquidThemeSweep } from '@/utils/themeTransition'
import type { CubeMode, ModuleRecord, SetRecord } from '@/types/domain'

const route = useRoute()
const router = useRouter()
const { t, isEn, entityName, toggleLocale } = useI18n()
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

async function switchMode(mode: CubeMode) {
  modeStore.setMode(mode)
  await library.loadMode(mode)
  if (route.path !== '/') await router.push('/')
}

function selectModule(moduleId: number) {
  library.selectedModuleId = moduleId
  const modSets = library.getSetsByModule(moduleId)
  const defaultSet = modSets.find((s) => s.type === 'builtIn') ?? modSets[0]
  library.selectedSetId = defaultSet?.id ?? null
  const firstState = defaultSet?.id ? library.getStatesBySet(defaultSet.id)[0] : undefined
  library.selectedStateId = firstState?.id ?? null
  if (route.path !== '/') void router.push('/')
}

function selectSet(setId: number) {
  library.selectedSetId = setId
  const firstState = library.getStatesBySet(setId)[0]
  library.selectedStateId = firstState?.id ?? null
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
    title: '删除自定义模块',
    message: `删除模块“${mod.name}”将同时清除其下全部状态集、状态与公式且不可恢复，确定继续？`,
    confirmText: '确认删除',
    danger: true
  })
  if (!ok) return
  try {
    await library.deleteModuleCascade(mod.id)
    ui.notify('已删除模块', 'success')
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
</script>

<template>
  <aside
    class="cb-glass-sidebar flex h-full w-[252px] shrink-0 flex-col border-r"
    style="border-color: var(--border-subtle)"
  >
    <!-- macOS 52px Sidebar Top Header Bar -->
    <div class="flex h-[52px] shrink-0 items-center justify-between border-b px-3.5" style="border-color: var(--border-subtle)">
      <div class="flex min-w-0 items-center gap-2.5">
        <div
          class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg shadow-sm transition-colors"
          style="background: var(--accent); color: var(--accent-fg, #ffffff)"
        >
          <Layers class="h-3.5 w-3.5" />
        </div>
        <div class="min-w-0">
          <div class="truncate text-[13.5px] font-semibold tracking-tight leading-tight" style="color: var(--text-primary)">{{ isEn ? 'SuMo' : '素魔' }}</div>
          <div class="truncate text-[10.5px] leading-tight" style="color: var(--text-muted)">{{ t('brand.subtitle') }}</div>
        </div>
      </div>

      <div class="flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          data-testid="sidebar-locale-toggle"
          :aria-label="t('nav.switchLang')"
          class="flex h-7 min-w-[28px] items-center justify-center rounded-md px-1.5 font-mono text-[10.5px] font-semibold transition-colors hover:bg-[var(--bg-hover)]"
          style="color: var(--text-secondary)"
          :title="t('nav.switchLang')"
          @click="toggleLocale"
        >
          {{ isEn ? '中' : 'EN' }}
        </button>

        <button
          type="button"
          data-testid="sidebar-theme-toggle"
          :aria-label="settings.themeMode === 'dark' ? t('nav.toggleLight') : t('nav.toggleDark')"
          class="flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
          :title="settings.themeMode === 'dark' ? t('nav.toggleLight') : t('nav.toggleDark')"
          style="color: var(--text-secondary)"
          @pointerenter="(e) => warmLiquidThemeSweep(e.currentTarget as Element | null)"
          @click="toggleThemeMode"
        >
          <Transition name="cb-icon-spin" mode="out-in">
            <Sun v-if="settings.themeMode === 'dark'" key="sun" class="h-3.5 w-3.5" />
            <Moon v-else key="moon" class="h-3.5 w-3.5" />
          </Transition>
        </button>

        <button
          type="button"
          data-testid="sidebar-collapse-btn"
          :aria-label="isEn ? 'Hide Sidebar (Ctrl+\\)' : '收起侧边栏 (Ctrl+\\)'"
          :title="isEn ? 'Hide Sidebar (Ctrl+\\)' : '收起侧边栏 (Ctrl+\\)'"
          class="flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
          style="color: var(--text-secondary)"
          @click="settings.toggleSidebarCollapsed(true)"
        >
          <PanelLeftClose class="h-3.5 w-3.5" />
        </button>
      </div>
    </div>

    <!-- Primary Workspace Segmented Switcher (Apple HIG: Calm Segmented Navigation) -->
    <div class="px-3 pt-3">
      <div class="cb-segmented grid grid-cols-3 gap-0.5">
        <button
          type="button"
          data-testid="primary-nav-library"
          class="inline-flex flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-[7px] py-1.5 text-[11px] font-medium transition-all"
          :class="route.path === '/' ? 'cb-glass-active-tab' : 'hover:text-[var(--text-primary)]'"
          :style="route.path === '/' ? { color: 'var(--accent)' } : { color: 'var(--text-secondary)' }"
          @click="router.push('/')"
        >
          <BookOpen class="h-3.5 w-3.5 shrink-0" />
          <span>{{ t('nav.library') }}</span>
        </button>
        <button
          type="button"
          data-testid="primary-nav-timer"
          class="inline-flex flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-[7px] py-1.5 text-[11px] font-medium transition-all"
          :class="route.path === '/timer' ? 'cb-glass-active-tab' : 'hover:text-[var(--text-primary)]'"
          :style="route.path === '/timer' ? { color: 'var(--accent)' } : { color: 'var(--text-secondary)' }"
          @click="router.push('/timer')"
        >
          <Timer class="h-3.5 w-3.5 shrink-0" />
          <span>{{ t('nav.timer') }}</span>
        </button>
        <button
          type="button"
          data-testid="primary-nav-smart-cube"
          class="relative inline-flex flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-[7px] py-1.5 text-[11px] font-medium transition-all"
          :class="route.path === '/smart-cube' ? 'cb-glass-active-tab' : 'hover:text-[var(--text-primary)]'"
          :style="route.path === '/smart-cube' ? { color: 'var(--accent)' } : { color: 'var(--text-secondary)' }"
          @click="router.push('/smart-cube')"
        >
          <Cpu class="h-3.5 w-3.5 shrink-0" />
          <span>{{ t('nav.smartCube') }}</span>
          <span
            v-if="smartCube.isConnected"
            class="absolute right-1.5 top-1 h-1.5 w-1.5 rounded-full bg-emerald-500"
            :title="isEn ? 'Smart Cube Connected' : '智能魔方已连接'"
          />
        </button>
      </div>
    </div>

    <!-- Cube Mode Segmented Control -->
    <div class="px-3 pt-2">
      <div class="cb-segmented grid grid-cols-3 gap-0.5">
        <button
          v-for="m in ALL_MODES"
          :key="m"
          type="button"
          class="rounded-[7px] py-1 text-[11.5px] font-medium transition-all"
          :class="modeStore.currentMode === m ? 'cb-glass-active-tab' : 'hover:text-[var(--text-primary)]'"
          :style="modeStore.currentMode === m ? undefined : { color: 'var(--text-muted)' }"
          @click="switchMode(m)"
        >
          {{ MODE_SHORT_LABELS[m] }}
        </button>
      </div>
    </div>

    <!-- Spotlight-style Search Field Trigger -->
    <div class="px-3 pt-2.5">
      <button
        type="button"
        class="flex h-8 w-full items-center justify-between rounded-lg border px-2.5 text-xs transition-colors hover:border-[var(--border-strong)]"
        style="background: var(--bg-surface); border-color: var(--border-subtle); color: var(--text-muted)"
        @click="ui.searchOpen = true"
      >
        <span class="inline-flex items-center gap-2 truncate"><Search class="h-3.5 w-3.5 shrink-0" />{{ t('nav.searchPlaceholder') }}</span>
        <kbd class="shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px]" style="border-color: var(--border-subtle); background: var(--bg-surface-muted)">Ctrl K</kbd>
      </button>
    </div>

    <!-- Scrollable macOS Finder-style Sidebar Tree -->
    <div class="cb-scroll mt-3.5 flex-1 space-y-5 overflow-y-auto px-2.5 pb-4">
      <!-- Modules & Folders -->
      <div>
        <div class="mb-1 flex items-center justify-between px-2">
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

        <div v-if="sidebarEntries.length === 0" class="mx-1 rounded-lg border border-dashed p-3 text-center text-xs" style="color: var(--text-muted)">
          {{ t('nav.emptyModules') }}
        </div>

        <div class="space-y-0.5">
          <template v-for="entry in sidebarEntries" :key="entry.kind === 'folder' ? `folder-${entry.name}` : `mod-${entry.module.id}`">
            <!-- Collapsible Folder (macOS Clean Disclosure Group) -->
            <div v-if="entry.kind === 'folder'" data-testid="sidebar-folder" class="py-0.5">
              <button
                type="button"
                class="cb-sidebar-row flex w-full items-center justify-between px-2 py-1.5 text-left"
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
                      class="cb-sidebar-row group px-2.5 py-1.5"
                      :style="
                        route.path === '/' && library.selectedModuleId === mod.id
                          ? { background: 'var(--accent-soft)' }
                          : undefined
                      "
                    >
                      <div class="flex cursor-pointer items-center justify-between gap-2" @click="selectModule(mod.id!)">
                        <div class="flex min-w-0 items-center gap-2">
                          <span class="h-2 w-2 shrink-0 rounded-full" :style="{ backgroundColor: mod.color }" />
                          <span
                            class="truncate text-[12.5px] font-medium"
                            :style="{
                              color: route.path === '/' && library.selectedModuleId === mod.id ? 'var(--accent)' : 'var(--text-primary)',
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
                            class="hidden rounded p-0.5 hover:bg-black/10 group-hover:inline-flex"
                            title="编辑子模块"
                            @click.stop="openEditModule(mod)"
                          >
                            <Edit3 class="h-3 w-3" style="color: var(--text-muted)" />
                          </button>
                        </div>
                      </div>
                      <div class="mt-1 h-[3px] w-full overflow-hidden rounded-full" style="background: var(--border-subtle)">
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
              class="cb-sidebar-row group px-2.5 py-1.5"
              :style="
                route.path === '/' && library.selectedModuleId === entry.module.id
                  ? { background: 'var(--accent-soft)' }
                  : undefined
              "
            >
              <div class="flex cursor-pointer items-center justify-between gap-2" @click="selectModule(entry.module.id!)">
                <div class="flex min-w-0 items-center gap-2">
                  <span class="h-2 w-2 shrink-0 rounded-full" :style="{ backgroundColor: entry.module.color }" />
                  <span
                    class="truncate text-[13px]"
                    :style="{
                      color: route.path === '/' && library.selectedModuleId === entry.module.id ? 'var(--accent)' : 'var(--text-primary)',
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
                    class="hidden rounded p-0.5 hover:bg-black/10 group-hover:inline-flex"
                    title="编辑模块"
                    @click.stop="openEditModule(entry.module)"
                  >
                    <Edit3 class="h-3 w-3" style="color: var(--text-muted)" />
                  </button>
                  <button
                    v-if="entry.module.type === 'custom'"
                    type="button"
                    class="hidden rounded p-0.5 text-red-500 hover:bg-red-500/10 group-hover:inline-flex"
                    title="删除模块"
                    @click.stop="confirmDeleteModule(entry.module)"
                  >
                    <Trash2 class="h-3 w-3" />
                  </button>
                </div>
              </div>

              <div class="mt-1 h-[3px] w-full overflow-hidden rounded-full" style="background: var(--border-subtle)">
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

      <!-- State Sets for Active Module -->
      <div v-if="library.selectedModuleId">
        <div class="mb-1 flex items-center justify-between px-2">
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

        <div class="space-y-0.5">
          <div
            v-for="setItem in activeModuleSets"
            :key="setItem.id"
            class="cb-sidebar-row group flex cursor-pointer items-center justify-between px-2.5 py-1.5 text-[12.5px]"
            :style="
              route.path === '/' && library.selectedSetId === setItem.id
                ? { background: 'var(--bg-hover)', color: 'var(--text-primary)', fontWeight: 600 }
                : { color: 'var(--text-secondary)' }
            "
            @click="selectSet(setItem.id!)"
          >
            <span class="truncate">{{ entityName(setItem.name) }}</span>
            <div class="flex items-center gap-1">
              <span class="tabular-nums text-[11px]" style="color: var(--text-muted)">
                {{ library.getStatesBySet(setItem.id!).length }}
              </span>
              <button
                v-if="setItem.type === 'custom'"
                type="button"
                class="hidden rounded p-0.5 hover:bg-black/10 group-hover:inline-flex"
                title="编辑状态集"
                @click.stop="openEditSet(setItem)"
              >
                <Edit3 class="h-3 w-3" />
              </button>
              <button
                v-if="setItem.type === 'custom'"
                type="button"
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

    <!-- Bottom Utility Footer -->
    <div class="space-y-0.5 border-t px-2.5 py-2" style="border-color: var(--border-subtle)">
      <button
        type="button"
        class="cb-sidebar-row flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-xs font-medium"
        :style="route.path === '/settings' ? { background: 'var(--accent-soft)', color: 'var(--accent)' } : { color: 'var(--text-secondary)' }"
        @click="router.push('/settings')"
      >
        <span class="inline-flex min-w-0 items-center gap-2 truncate">
          <Settings class="h-3.5 w-3.5 shrink-0" />
          <span class="truncate">{{ t('nav.settings') }}</span>
        </span>
        <kbd class="shrink-0 font-mono text-[10px] opacity-65">Ctrl ,</kbd>
      </button>
      <button
        type="button"
        class="cb-sidebar-row flex w-full items-center gap-2 px-2.5 py-1.5 text-xs font-medium"
        :style="route.path === '/about' ? { background: 'var(--accent-soft)', color: 'var(--accent)' } : { color: 'var(--text-secondary)' }"
        @click="router.push('/about')"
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
