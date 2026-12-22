<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import {
  CheckCircle2,
  CheckSquare,
  FolderInput,
  Grid,
  List,
  Plus,
  Search,
  Trash2,
  X
} from 'lucide-vue-next'
import { useI18n } from '@/i18n'
import { remapColorTermsInText } from '@/core/cubeColorScheme'
import { useLibraryStore } from '@/stores/libraryStore'
import { useSettingStore } from '@/stores/settingStore'
import { useUiStore } from '@/stores/uiStore'
import { useViewportLayout } from '@/utils/mobileEnv'
import { useCylinderScroll } from '@/utils/useCylinderScroll'
import { captureFlipRects, playFlipTransitions } from '@/utils/touchPhysics'
import BottomColorBar from '@/components/common/BottomColorBar.vue'
import GlassLens from '@/components/common/GlassLens.vue'
import MobileLibraryHeader from '@/components/layout/MobileLibraryHeader.vue'
import SafeSvgViewer from '@/components/legend/SafeSvgViewer.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import { getBlankLegendTemplate } from '@/core/cfopSvgGenerator'
import type { CaseCardScale } from '@/types/domain'

const { t, isEn, entityName } = useI18n()
const library = useLibraryStore()
const settings = useSettingStore()
const ui = useUiStore()
const { isAndroidTouchMode, isNarrowPhone } = useViewportLayout()

const CARD_SCALE_OPTIONS: ReadonlyArray<{ id: CaseCardScale; label: string; labelEn: string }> = [
  { id: 'compact', label: '紧凑', labelEn: 'Compact' },
  { id: 'comfortable', label: '标准', labelEn: 'Standard' },
  { id: 'large', label: '特大', labelEn: 'Large' }
]

const gridLayoutClass = computed(() => {
  if (settings.caseCardScale === 'compact') {
    return isNarrowPhone.value ? 'grid-cols-2 gap-2' : 'grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3'
  }
  if (settings.caseCardScale === 'large') return isNarrowPhone.value ? 'grid-cols-1 gap-3' : 'grid-cols-1 gap-4 2xl:grid-cols-2'
  return isNarrowPhone.value ? 'grid-cols-1 gap-2.5' : 'grid-cols-1 gap-3.5 xl:grid-cols-2'
})

const isPhoneCompactGrid = computed(() => isNarrowPhone.value && settings.caseCardScale === 'compact')

const cardStylePreset = computed(() => {
  if (settings.caseCardScale === 'compact') {
    return {
      pad: 'p-3',
      gap: 'gap-3',
      iconBox: 'h-16 w-16 p-1',
      title: 'text-[13px] font-semibold',
      desc: 'text-[11.5px]',
      formula: 'px-2 py-1 text-[12.5px]',
      meta: 'text-[11px]',
      listIcon: 'h-12 w-12 p-0.5',
      listTitle: 'text-[13.5px] font-semibold',
      listFormula: 'px-2 py-0.5 text-[13px]'
    }
  }
  if (settings.caseCardScale === 'large') {
    return {
      pad: 'p-5',
      gap: 'gap-4',
      iconBox: 'h-[104px] w-[104px] p-1.5',
      title: 'text-[16px] font-bold',
      desc: 'text-[13.5px]',
      formula: 'px-3 py-2 text-[15.5px]',
      meta: 'text-[12px]',
      listIcon: 'h-20 w-20 p-1',
      listTitle: 'text-[16px] font-bold',
      listFormula: 'px-3 py-1.5 text-[16px]'
    }
  }
  // 'comfortable' (default generous readable desktop scale)
  return {
    pad: 'p-4',
    gap: 'gap-3.5',
    iconBox: 'h-[84px] w-[84px] p-1.5',
    title: 'text-[14.5px] font-bold',
    desc: 'text-[12.5px]',
    formula: 'px-2.5 py-1.5 text-[14px]',
    meta: 'text-[11.5px]',
    listIcon: 'h-16 w-16 p-1',
    listTitle: 'text-[15px] font-bold',
    listFormula: 'px-2.5 py-1 text-[14.5px]'
  }
})

function displayStateDesc(desc: string): string {
  return desc ? remapColorTermsInText(desc, settings.formulaColorPalette, settings.locale) : ''
}

function primaryFormulaText(stateId: number): string {
  const list = library.getFormulasByState(stateId)
  if (list.length === 0) return ''
  const main = list.find((f) => !f.isScramble) ?? list[0]
  return main?.formatted || ''
}

const filterMode = ref<'all' | 'mastered' | 'unmastered'>('all')
const viewMode = ref<'grid' | 'list'>('grid')
const keyword = ref('')
const multiSelect = ref(false)
const selectedIds = ref<number[]>([])
const showAddStateModal = ref(false)
const newStateName = ref('')
const newStateCode = ref('')
const newStateDesc = ref('')

const showBatchSetModal = ref(false)
const targetBatchSetId = ref<number | null>(null)

const currentModule = computed(() =>
  library.modules.find((m) => m.id === library.selectedModuleId) ?? null
)
const currentSet = computed(() =>
  library.sets.find((s) => s.id === library.selectedSetId) ?? null
)

const customSetsInModule = computed(() =>
  library.selectedModuleId
    ? library.getSetsByModule(library.selectedModuleId).filter((s) => s.type === 'custom' && s.id !== library.selectedSetId)
    : []
)

watch(
  () => library.selectedSetId,
  () => {
    multiSelect.value = false
    selectedIds.value = []
  }
)

const rawStates = computed(() =>
  library.selectedSetId ? library.getStatesBySet(library.selectedSetId) : []
)

const filteredStates = computed(() => {
  const q = keyword.value.trim().toLowerCase()
  const matched = rawStates.value.filter((st) => {
    const mastered = st.id !== undefined && library.isStateMastered(st.id)
    if (filterMode.value === 'mastered' && !mastered) return false
    if (filterMode.value === 'unmastered' && mastered) return false
    if (!q) return true
    if (st.code.toLowerCase().includes(q) || st.name.toLowerCase().includes(q) || st.desc.toLowerCase().includes(q)) {
      return true
    }
    const forms = library.getFormulasByState(st.id!)
    return forms.some((f) => f.formatted.toLowerCase().includes(q))
  })
  // Automatically place mastered cases after unmastered cases while preserving relative order inside each group
  const unmasteredList: typeof matched = []
  const masteredList: typeof matched = []
  for (const st of matched) {
    if (st.id !== undefined && library.isStateMastered(st.id)) {
      masteredList.push(st)
    } else {
      unmasteredList.push(st)
    }
  }
  return [...unmasteredList, ...masteredList]
})

const filteredOrderKey = computed(() => filteredStates.value.map((s) => s.id ?? '').join(','))
const cardsScrollRef = ref<HTMLDivElement | null>(null)

// P1 FLIP smooth layout reorder when marking formulas mastered/unmastered or switching filters
watch(
  filteredOrderKey,
  (nextKey, prevKey) => {
    if (!prevKey || nextKey === prevKey) return
    pauseCylinderFor(390)
    const prevRects = captureFlipRects(cardsScrollRef.value)
    if (prevRects.size === 0) {
      void nextTick(() => updateCylinderNow())
      return
    }
    void nextTick(() => {
      playFlipTransitions(cardsScrollRef.value, prevRects, { durationMs: 360 })
      window.setTimeout(() => updateCylinderNow(), 400)
    })
  },
  { flush: 'pre' }
)

const {
  updateNow: updateCylinderNow,
  scheduleUpdate: scheduleCylinderUpdate,
  pauseFor: pauseCylinderFor
} = useCylinderScroll(cardsScrollRef, {
  itemSelector: '[data-testid="state-card"], [data-testid="state-list-row"]'
})

onMounted(() => {
  void nextTick(() => updateCylinderNow())
})

watch([viewMode, () => settings.caseCardScale, () => library.selectedSetId], () => {
  void nextTick(() => updateCylinderNow())
})

function handleCardClick(stateId: number, event?: MouseEvent) {
  if (multiSelect.value) {
    if (selectedIds.value.includes(stateId)) {
      selectedIds.value = selectedIds.value.filter((id) => id !== stateId)
    } else {
      selectedIds.value = [...selectedIds.value, stateId]
    }
    return
  }
  library.selectedStateId = stateId
  const el = event?.currentTarget instanceof HTMLElement ? event.currentTarget : null
  const rect = el ? el.getBoundingClientRect() : null
  ui.openMobileDetail(
    rect && rect.width > 0 && rect.height > 0
      ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
      : null
  )
}

async function createNewState() {
  if (!library.selectedModuleId || !library.selectedSetId) return
  try {
    await library.addState(library.selectedModuleId, library.selectedSetId, {
      name: newStateName.value,
      code: newStateCode.value || newStateName.value,
      desc: newStateDesc.value,
      image: getBlankLegendTemplate(library.activeMode, 'top'),
      imageType: 'svg'
    })
    newStateName.value = ''
    newStateCode.value = ''
    newStateDesc.value = ''
    showAddStateModal.value = false
    ui.notify('已添加新状态', 'success')
  } catch (err) {
    ui.notify(err instanceof Error ? err.message : '添加失败', 'error')
  }
}

async function handleBatchAddToSet() {
  if (!targetBatchSetId.value || selectedIds.value.length === 0) return
  const res = await library.addStatesToSet(selectedIds.value, targetBatchSetId.value)
  showBatchSetModal.value = false
  multiSelect.value = false
  selectedIds.value = []
  ui.notify(`已加入 ${res.added} 个状态${res.skipped > 0 ? `（跳过 ${res.skipped} 个已存在）` : ''}`, 'success')
}

async function handleBatchRemoveOrDelete(permanent: boolean) {
  if (selectedIds.value.length === 0 || !library.selectedSetId) return
  const ok = await ui.confirm({
    title: permanent ? '批量彻底删除状态' : '批量移出当前状态集',
    message: permanent
      ? `确定彻底删除选中的 ${selectedIds.value.length} 个状态及其全部公式？此操作不可恢复。`
      : `确定将选中的 ${selectedIds.value.length} 个状态移出当前状态集？（状态实体仍保留在“全部状态”中）`,
    confirmText: permanent ? '彻底删除' : '移出',
    danger: permanent
  })
  if (!ok) return

  for (const id of selectedIds.value) {
    if (permanent) {
      await library.deleteStatePermanently(id)
    } else {
      await library.removeStateFromSet(id, library.selectedSetId)
    }
  }
  multiSelect.value = false
  selectedIds.value = []
  ui.notify(permanent ? '已批量删除状态' : '已批量移出当前状态集', 'success')
}
</script>

<template>
  <section class="flex h-full min-w-0 flex-1 flex-col">
    <!-- Dedicated Android / Touch Top Bar (1-Tap Cube Mode, Methods & Sets Strips) -->
    <MobileLibraryHeader v-if="isAndroidTouchMode" />

    <!-- Unified Pane Toolbar (Desktop full header; Android compact filter & bottom color row) -->
    <div
      class="cb-toolbar shrink-0"
      :class="isNarrowPhone ? 'px-3 py-1.5' : isAndroidTouchMode ? 'px-3.5 py-2' : 'px-5 py-3'"
    >
      <div v-if="!isAndroidTouchMode" class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex min-w-0 items-center gap-2">
          <div class="min-w-0">
            <div class="flex items-baseline gap-2">
              <h2 class="truncate text-[15px] font-semibold tracking-tight" style="color: var(--text-primary)">
                {{ currentModule ? entityName(currentModule.name) : isEn ? 'Select a Method' : '请选择模块' }}
              </h2>
              <span v-if="currentSet" class="truncate text-xs" style="color: var(--text-muted)">/ {{ entityName(currentSet.name) }}</span>
            </div>
            <p class="mt-0.5 text-[11.5px] tabular-nums" style="color: var(--text-muted)">
              {{
                isEn
                  ? `${filteredStates.length} cases shown (${rawStates.length} total in group)`
                  : `共 ${filteredStates.length} 个状态（当前集合总计 ${rawStates.length}）`
              }}
            </p>
          </div>
        </div>

        <div class="flex items-center gap-2">
          <button
            type="button"
            class="cb-btn-ghost inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium"
            :style="multiSelect ? { borderColor: 'var(--accent)', color: 'var(--accent)' } : undefined"
            @click="multiSelect = !multiSelect; selectedIds = []"
          >
            <CheckSquare class="h-3.5 w-3.5" />
            <span>{{ multiSelect ? (isEn ? 'Exit Multi-select' : '退出多选') : (isEn ? 'Batch' : '批量操作') }}</span>
          </button>

          <button
            v-if="currentSet"
            type="button"
            class="cb-btn-primary inline-flex h-7 items-center gap-1.5 rounded-lg px-3 text-xs font-medium"
            @click="showAddStateModal = true"
          >
            <Plus class="h-3.5 w-3.5" />
            <span>{{ isEn ? 'Add Case' : '添加状态' }}</span>
          </button>
        </div>
      </div>

      <!-- Filter & View Row -->
      <div
        class="flex items-center justify-between gap-2"
        :class="[
          isAndroidTouchMode ? '' : 'mt-2.5',
          isNarrowPhone ? 'cb-hstrip-scroll flex-nowrap touch-pan-x overflow-x-auto overflow-y-hidden py-0.5' : 'flex-wrap'
        ]"
        :style="isNarrowPhone ? { scrollbarWidth: 'none' } : undefined"
      >
        <div
          role="radiogroup"
          aria-orientation="horizontal"
          :aria-label="isEn ? 'Filter Status' : '公式掌握状态筛选'"
          data-glass-host=""
          class="cb-segmented flex shrink-0 items-center gap-0.5"
          style="--cb-segmented-inactive-color: var(--text-muted)"
        >
          <GlassLens :value="filterMode" orientation="horizontal" :disabled="false" />
          <button
            v-for="tab in [
              { id: 'all', label: t('common.all') },
              { id: 'mastered', label: t('common.mastered') },
              { id: 'unmastered', label: t('common.unmastered') }
            ]"
            :key="tab.id"
            type="button"
            role="radio"
            :aria-checked="filterMode === tab.id"
            class="relative cursor-pointer select-none whitespace-nowrap rounded-[7px] py-1 text-xs font-medium transition-colors"
            :class="isNarrowPhone ? 'px-2 text-[11px]' : 'px-2.5'"
            :style="filterMode === tab.id ? { color: 'var(--text-primary)', fontWeight: 600 } : { color: 'var(--text-muted)' }"
            @click="filterMode = tab.id as 'all' | 'mastered' | 'unmastered'"
          >
            <span
              v-if="filterMode === tab.id"
              aria-hidden="true"
              data-glass-highlight=""
              class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-[7px]"
            />
            <span class="relative z-20">{{ tab.label }}</span>
          </button>
        </div>

        <div class="flex items-center justify-end" :class="isNarrowPhone ? 'shrink-0 gap-1.5' : 'flex-1 gap-2'">
          <div v-if="!isNarrowPhone" class="relative max-w-xs flex-1">
            <Search class="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5" style="color: var(--text-muted)" />
            <input
              v-model="keyword"
              type="text"
              :placeholder="isEn ? 'Filter in current group...' : '当前集合内筛选...'"
              class="h-8 w-full rounded-lg border pl-8 pr-3 text-xs"
              style="background: var(--bg-surface-muted); border-color: var(--border-subtle); color: var(--text-primary)"
            />
          </div>

          <div
            role="radiogroup"
            aria-orientation="horizontal"
            :aria-label="isEn ? 'Case Card Display Size' : '调整公式卡片与图例大小'"
            data-glass-host=""
            class="cb-segmented flex shrink-0 items-center gap-0.5"
            style="--cb-segmented-inactive-color: var(--text-muted)"
            :title="isEn ? 'Case Card Display Size' : '调整公式卡片与图例大小'"
          >
            <GlassLens
              :value="settings.caseCardScale"
              orientation="horizontal"
              :disabled="false"
            />
            <button
              v-for="opt in CARD_SCALE_OPTIONS"
              :key="opt.id"
              type="button"
              role="radio"
              :aria-checked="settings.caseCardScale === opt.id"
              :data-testid="`card-scale-${opt.id}`"
              class="relative cursor-pointer select-none whitespace-nowrap rounded-[6px] py-1 text-[11px] font-medium transition-colors"
              :class="isNarrowPhone ? 'px-1.5' : 'px-2'"
              :style="settings.caseCardScale === opt.id ? { color: 'var(--accent)', fontWeight: 600 } : { color: 'var(--text-muted)' }"
              @click="settings.setCaseCardScale(opt.id)"
            >
              <span
                v-if="settings.caseCardScale === opt.id"
                aria-hidden="true"
                data-glass-highlight=""
                class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-[6px]"
              />
              <span class="relative z-20">{{ isEn ? opt.labelEn : opt.label }}</span>
            </button>
          </div>

          <div
            role="radiogroup"
            aria-orientation="horizontal"
            :aria-label="isEn ? 'Layout View Mode' : '公式列表视图模式'"
            data-glass-host=""
            class="cb-segmented flex"
            style="--cb-segmented-inactive-color: var(--text-muted)"
          >
            <GlassLens :value="viewMode" orientation="horizontal" :disabled="false" />
            <button
              type="button"
              role="radio"
              :aria-checked="viewMode === 'grid'"
              :aria-label="isEn ? 'Grid View' : '网格卡片视图'"
              class="relative flex h-6 w-6 cursor-pointer select-none items-center justify-center rounded-[6px]"
              :style="viewMode === 'grid' ? { color: 'var(--accent)' } : { color: 'var(--text-muted)' }"
              :title="isEn ? 'Grid View' : '网格卡片视图'"
              @click="viewMode = 'grid'"
            >
              <span
                v-if="viewMode === 'grid'"
                aria-hidden="true"
                data-glass-highlight=""
                class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-[6px]"
              />
              <Grid class="relative z-20 h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              role="radio"
              :aria-checked="viewMode === 'list'"
              :aria-label="isEn ? 'List View' : '列表视图'"
              class="relative flex h-6 w-6 cursor-pointer select-none items-center justify-center rounded-[6px]"
              :style="viewMode === 'list' ? { color: 'var(--accent)' } : { color: 'var(--text-muted)' }"
              :title="isEn ? 'List View' : '列表视图'"
              @click="viewMode = 'list'"
            >
              <span
                v-if="viewMode === 'list'"
                aria-hidden="true"
                data-glass-highlight=""
                class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-[6px]"
              />
              <List class="relative z-20 h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      <!-- Quick Formula Bottom & Front Color Switcher (WCA 24 Physical Orientations) -->
      <div :class="isNarrowPhone ? 'mt-1.5' : 'mt-2.5'">
        <BottomColorBar compact />
      </div>

      <!-- Multi-select Batch Bar -->
      <div
        v-if="multiSelect"
        class="mt-2.5 flex items-center justify-between rounded-lg px-3 py-2 text-xs"
        style="background: var(--accent-soft)"
      >
        <span class="font-medium" style="color: var(--accent)">已选择 {{ selectedIds.length }} 项</span>
        <div class="flex items-center gap-2">
          <button
            v-if="customSetsInModule.length > 0"
            type="button"
            class="cb-btn-ghost inline-flex items-center gap-1 rounded px-2 py-1 text-xs"
            :disabled="selectedIds.length === 0"
            @click="targetBatchSetId = customSetsInModule[0]?.id ?? null; showBatchSetModal = true"
          >
            <FolderInput class="h-3.5 w-3.5" />加入其他集
          </button>
          <button
            v-if="currentSet?.type === 'custom'"
            type="button"
            class="cb-btn-ghost rounded px-2 py-1 text-xs"
            :disabled="selectedIds.length === 0"
            @click="handleBatchRemoveOrDelete(false)"
          >
            移出本集
          </button>
          <button
            type="button"
            class="inline-flex items-center gap-1 rounded bg-red-600 px-2 py-1 text-xs text-white hover:bg-red-700 disabled:opacity-40"
            :disabled="selectedIds.length === 0"
            @click="handleBatchRemoveOrDelete(true)"
          >
            <Trash2 class="h-3.5 w-3.5" />彻底删除
          </button>
        </div>
      </div>
    </div>

    <!-- States Grid / List -->
    <div
      ref="cardsScrollRef"
      class="cb-scroll relative flex-1 overflow-y-auto"
      :class="isNarrowPhone ? 'p-2.5 pb-24' : isAndroidTouchMode ? 'p-3.5 pb-24' : 'p-4 pb-8'"
      @scroll.passive="scheduleCylinderUpdate"
    >
      <EmptyState
        v-if="filteredStates.length === 0"
        title="当前视图下暂无魔方状态"
        description="你可以调整筛选条件，或点击右上角“添加状态”新建自定义魔方状态。"
      />

      <div
        v-else-if="viewMode === 'grid'"
        role="radiogroup"
        :aria-label="isEn ? 'Formula Cases' : '公式状态卡片'"
        data-glass-host=""
        data-testid="state-cards-grid"
        class="grid"
        :class="gridLayoutClass"
        style="--cb-segmented-inactive-color: var(--text-primary)"
      >
        <GlassLens
          :value="multiSelect ? null : library.selectedStateId"
          orientation="grid"
          :drag-select="true"
          :layout-key="filteredOrderKey"
          :disabled="multiSelect"
        />
        <div
          v-for="st in filteredStates"
          :key="st.id"
          :data-flip-id="String(st.id)"
          role="radio"
          :aria-checked="!multiSelect && library.selectedStateId === st.id"
          data-testid="state-card"
          class="cb-surface cb-card-interactive group relative cursor-pointer select-none rounded-2xl border"
          :class="isPhoneCompactGrid ? 'p-2.5' : isNarrowPhone ? 'p-3' : cardStylePreset.pad"
          :data-selected="
            (multiSelect && selectedIds.includes(st.id!)) || (!multiSelect && library.selectedStateId === st.id)
              ? 'true'
              : 'false'
          "
          :data-mastered="library.isStateMastered(st.id!) ? 'true' : 'false'"
          @click="handleCardClick(st.id!, $event)"
        >
          <span
            v-if="!multiSelect && library.selectedStateId === st.id"
            aria-hidden="true"
            data-glass-highlight=""
            class="pointer-events-none absolute inset-0 rounded-2xl"
            style="background: var(--bg-surface)"
          />
          <!-- Portrait Phone 2-Column Compact Card -->
          <div v-if="isPhoneCompactGrid" class="relative z-10 flex flex-col gap-1.5">
            <div class="flex items-center justify-between gap-1">
              <span
                class="truncate whitespace-nowrap rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold"
                style="background: var(--accent-soft); color: var(--accent)"
              >
                {{ st.code }}
              </span>
              <CheckCircle2 v-if="library.isStateMastered(st.id!)" class="h-3.5 w-3.5 shrink-0 text-emerald-500" />
            </div>
            <div class="flex items-center gap-2">
              <div
                data-testid="state-card-legend"
                class="h-12 w-12 shrink-0 overflow-hidden rounded-lg border p-0.5"
                style="background: var(--bg-surface-muted); border-color: var(--border-subtle)"
              >
                <SafeSvgViewer :image="st.image" :image-type="st.imageType" :alt="st.name" />
              </div>
              <div class="min-w-0 flex-1">
                <div class="line-clamp-2 text-[12px] font-semibold leading-tight" style="color: var(--text-primary)">
                  {{ st.name }}
                </div>
                <div class="mt-0.5 text-[10px]" style="color: var(--text-muted)">
                  {{ library.getFormulasByState(st.id!).length }} {{ isEn ? 'algs' : '条公式' }}
                </div>
              </div>
            </div>
            <div
              v-if="primaryFormulaText(st.id!)"
              data-testid="state-card-formula"
              class="truncate rounded-md border px-1.5 py-1 font-mono text-[11px] font-bold"
              style="background: var(--bg-surface-muted); border-color: var(--border-subtle); color: var(--text-primary)"
            >
              {{ primaryFormulaText(st.id!) }}
            </div>
          </div>

          <!-- Standard / Tablet / Desktop Horizontal Card -->
          <div v-else class="relative z-10 flex items-start" :class="cardStylePreset.gap">
            <div
              data-testid="state-card-legend"
              class="shrink-0 overflow-hidden rounded-xl border"
              :class="cardStylePreset.iconBox"
              style="background: var(--bg-surface-muted); border-color: var(--border-subtle)"
            >
              <SafeSvgViewer :image="st.image" :image-type="st.imageType" :alt="st.name" />
            </div>
            <div class="min-w-0 flex-1">
              <div class="flex items-center justify-between gap-2">
                <span class="truncate leading-snug" :class="cardStylePreset.title" style="color: var(--text-primary)">
                  {{ st.name }}
                </span>
                <CheckCircle2 v-if="library.isStateMastered(st.id!)" class="h-4 w-4 shrink-0 text-emerald-500" />
              </div>

              <!-- Highlighted Primary Formula Strip for Instant Recognition -->
              <div
                v-if="primaryFormulaText(st.id!)"
                data-testid="state-card-formula"
                class="mt-2 break-words rounded-lg border font-mono font-bold leading-snug tracking-wide"
                :class="cardStylePreset.formula"
                style="background: var(--bg-surface-muted); border-color: var(--border-subtle); color: var(--text-primary)"
              >
                {{ primaryFormulaText(st.id!) }}
              </div>

              <p
                class="mt-1.5 line-clamp-2 leading-relaxed"
                :class="cardStylePreset.desc"
                style="color: var(--text-secondary)"
              >
                {{ displayStateDesc(st.desc) || '暂无描述' }}
              </p>

              <div class="mt-2 flex items-center justify-between gap-2" :class="cardStylePreset.meta" style="color: var(--text-muted)">
                <span
                  class="truncate whitespace-nowrap rounded-md px-1.5 py-0.5 font-mono font-semibold"
                  style="background: var(--accent-soft); color: var(--accent)"
                >
                  {{ st.code }}
                </span>
                <span class="shrink-0 whitespace-nowrap font-medium">
                  {{ library.getFormulasByState(st.id!).length }} {{ isEn ? 'algs' : '条公式' }}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div
        v-else
        role="radiogroup"
        aria-orientation="vertical"
        :aria-label="isEn ? 'Formula Cases' : '公式状态列表'"
        data-glass-host=""
        data-testid="state-cards-list"
        class="space-y-2.5"
        style="--cb-segmented-inactive-color: var(--text-primary)"
      >
        <GlassLens
          :value="multiSelect ? null : library.selectedStateId"
          orientation="grid"
          :drag-select="true"
          :layout-key="filteredOrderKey"
          :disabled="multiSelect"
        />
        <div
          v-for="st in filteredStates"
          :key="st.id"
          :data-flip-id="String(st.id)"
          role="radio"
          :aria-checked="!multiSelect && library.selectedStateId === st.id"
          data-testid="state-list-row"
          class="cb-surface cb-card-interactive relative flex cursor-pointer select-none items-center gap-3.5 rounded-2xl border px-3.5 py-3 transition-all"
          :data-selected="
            (multiSelect && selectedIds.includes(st.id!)) || (!multiSelect && library.selectedStateId === st.id)
              ? 'true'
              : 'false'
          "
          :data-mastered="library.isStateMastered(st.id!) ? 'true' : 'false'"
          @click="handleCardClick(st.id!, $event)"
        >
          <span
            v-if="!multiSelect && library.selectedStateId === st.id"
            aria-hidden="true"
            data-glass-highlight=""
            class="pointer-events-none absolute inset-0 rounded-2xl"
            style="background: var(--bg-surface)"
          />
          <div
            class="relative z-10 shrink-0 overflow-hidden rounded-xl border"
            :class="cardStylePreset.listIcon"
            style="background: var(--bg-surface-muted); border-color: var(--border-subtle)"
          >
            <SafeSvgViewer :image="st.image" :image-type="st.imageType" :alt="st.name" />
          </div>
          <div class="relative z-10 min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <span
                class="rounded-md px-1.5 py-0.5 font-mono text-[11px] font-semibold"
                style="background: var(--accent-soft); color: var(--accent)"
              >
                {{ st.code }}
              </span>
              <span class="truncate" :class="cardStylePreset.listTitle" style="color: var(--text-primary)">{{ st.name }}</span>
              <CheckCircle2 v-if="library.isStateMastered(st.id!)" class="h-4 w-4 shrink-0 text-emerald-500" />
            </div>
            <div
              v-if="primaryFormulaText(st.id!)"
              data-testid="state-card-formula"
              class="mt-1.5 inline-block max-w-full truncate rounded-lg border font-mono font-bold tracking-wide"
              :class="cardStylePreset.listFormula"
              style="background: var(--bg-surface-muted); border-color: var(--border-subtle); color: var(--text-primary)"
            >
              {{ primaryFormulaText(st.id!) }}
            </div>
            <p class="mt-1 truncate" :class="cardStylePreset.desc" style="color: var(--text-muted)">
              {{ displayStateDesc(st.desc) || '暂无公式' }}
            </p>
          </div>
          <span class="shrink-0 text-xs font-medium" style="color: var(--text-muted)">
            {{ library.getFormulasByState(st.id!).length }} {{ isEn ? 'algs' : '条' }}
          </span>
        </div>
      </div>
    </div>

    <!-- Add State Modal -->
    <Teleport to="body">
      <Transition name="cb-modal">
        <div v-if="showAddStateModal" class="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4" @click.self="showAddStateModal = false">
          <div class="cb-glass-modal w-full max-w-md rounded-2xl p-5">
            <div class="flex items-center justify-between border-b pb-3">
              <h3 class="text-base font-semibold">添加新魔方状态</h3>
              <button type="button" class="rounded p-1 hover:bg-black/5" @click="showAddStateModal = false">
                <X class="h-4 w-4" style="color: var(--text-muted)" />
              </button>
            </div>
            <div class="mt-4 space-y-3">
              <div>
                <label class="mb-1 block text-xs" style="color: var(--text-secondary)">状态名称 *</label>
                <input v-model="newStateName" type="text" placeholder="例如：COLL-U1 蝴蝶变体" class="w-full rounded-lg border px-3 py-2 text-sm outline-none" style="background: var(--bg-surface-muted); color: var(--text-primary)" />
              </div>
              <div>
                <label class="mb-1 block text-xs" style="color: var(--text-secondary)">短编号（可选）</label>
                <input v-model="newStateCode" type="text" placeholder="例如：COLL-U1" class="w-full rounded-lg border px-3 py-2 font-mono text-sm outline-none" style="background: var(--bg-surface-muted); color: var(--text-primary)" />
              </div>
              <div>
                <label class="mb-1 block text-xs" style="color: var(--text-secondary)">识别描述</label>
                <input v-model="newStateDesc" type="text" placeholder="简短的贴纸特征观察提示" class="w-full rounded-lg border px-3 py-2 text-sm outline-none" style="background: var(--bg-surface-muted); color: var(--text-primary)" />
              </div>
            </div>
            <div class="mt-5 flex justify-end gap-2">
              <button type="button" class="cb-btn-ghost rounded-lg px-4 py-2 text-sm" @click="showAddStateModal = false">取消</button>
              <button type="button" class="cb-btn-primary rounded-lg px-4 py-2 text-sm font-medium" @click="createNewState">创建状态</button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- Batch Add to Set Modal -->
    <Teleport to="body">
      <Transition name="cb-modal">
        <div v-if="showBatchSetModal" class="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4" @click.self="showBatchSetModal = false">
          <div class="cb-glass-modal w-full max-w-sm rounded-2xl p-5">
            <h3 class="text-base font-semibold">将选中状态添加到状态集</h3>
            <div class="mt-4 space-y-1.5">
              <label
                v-for="s in customSetsInModule"
                :key="s.id"
                class="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm"
                style="border-color: var(--border-subtle)"
              >
                <input v-model="targetBatchSetId" type="radio" :value="s.id" />
                <span>{{ s.name }}</span>
              </label>
            </div>
            <div class="mt-5 flex justify-end gap-2">
              <button type="button" class="cb-btn-ghost rounded-lg px-3.5 py-1.5 text-sm" @click="showBatchSetModal = false">取消</button>
              <button type="button" class="cb-btn-primary rounded-lg px-3.5 py-1.5 text-sm" @click="handleBatchAddToSet">确定添加</button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>
  </section>
</template>
