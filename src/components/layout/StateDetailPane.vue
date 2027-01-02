<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { ArrowLeft, Box, CheckCircle2, Edit3, FolderPlus, Maximize2, Minimize2, Paintbrush, Plus, Trash2, X } from 'lucide-vue-next'
import { isCrossOnTopCase, isDaisyCrossCase, remapColorTermsInText } from '@/core/cubeColorScheme'
import { resolveStageMaskForCase } from '@/core/cubeStageMask'
import { useI18n } from '@/i18n'
import { useLibraryStore } from '@/stores/libraryStore'
import { useSettingStore } from '@/stores/settingStore'
import { useUiStore } from '@/stores/uiStore'
import { useViewportLayout } from '@/utils/mobileEnv'
import type { FormulaRecord, GraphicScale, GripHand, StateRecord } from '@/types/domain'
import SafeSvgViewer from '@/components/legend/SafeSvgViewer.vue'
import LegendPainterModal from '@/components/legend/LegendPainterModal.vue'
import FormulaCard from '@/components/formula/FormulaCard.vue'
import FormulaEditorModal from '@/components/formula/FormulaEditorModal.vue'
import Cube3DPlayer from '@/components/cube3d/Cube3DPlayer.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import GlassLens from '@/components/common/GlassLens.vue'
import LiquidGlassDialog from '@/components/common/LiquidGlassDialog.vue'

const { t, isEn, entityName } = useI18n()
const library = useLibraryStore()
const settings = useSettingStore()
const ui = useUiStore()
const { isAndroidTouchMode, isLandscapeWide, isNarrowPhone } = useViewportLayout()

defineProps<{
  resizing?: boolean
  mobileFullWidth?: boolean
}>()

const SCALE_OPTIONS: Array<{ id: GraphicScale; label: string }> = [
  { id: 'sm', label: '小' },
  { id: 'md', label: '中' },
  { id: 'lg', label: '大' },
  { id: 'xl', label: '超大' }
]

const showPainter = ref(false)
const showFormulaEditor = ref(false)
const editingFormula = ref<FormulaRecord | null>(null)
const showEditMeta = ref(false)
const metaName = ref('')
const metaDesc = ref('')
const dragFormulaId = ref<number | null>(null)
const show3dPlayer = ref(false)
const selected3dFormulaId = ref<number | null>(null)
const active3dStepIndex = ref(-1)
const derivedPreview = ref<{ kind: 'inverse' | 'mirror'; formula: string; isScramble: boolean } | null>(null)
const player3dRef = ref<InstanceType<typeof Cube3DPlayer> | null>(null)

const currentModule = computed(() =>
  library.modules.find((m) => m.id === library.selectedModuleId) ?? null
)
const currentState = computed(() =>
  library.states.find((s) => s.id === library.selectedStateId) ?? null
)
const currentStageMask = computed(() =>
  resolveStageMaskForCase({
    code: currentState.value?.code,
    presetKey: currentState.value?.presetKey,
    moduleName: currentModule.value?.name,
    mode: library.activeMode
  })
)
const displayCurrentDesc = computed(() =>
  currentState.value?.desc
    ? remapColorTermsInText(currentState.value.desc, settings.formulaColorPalette, settings.locale)
    : ''
)
const currentSet = computed(() =>
  library.sets.find((s) => s.id === library.selectedSetId) ?? null
)
const stateFormulas = computed(() =>
  currentState.value?.id ? library.getFormulasByState(currentState.value.id) : []
)
const active3dFormula = computed(() => {
  if (stateFormulas.value.length === 0) return null
  return stateFormulas.value.find((f) => f.id === selected3dFormulaId.value) ?? stateFormulas.value[0]
})
const effective3dFormulaText = computed(() => derivedPreview.value?.formula ?? active3dFormula.value?.formatted ?? '')
const effective3dIsScramble = computed(() =>
  derivedPreview.value ? derivedPreview.value.isScramble : Boolean(active3dFormula.value?.isScramble)
)
const effective3dTitle = computed(() => {
  if (!currentState.value) return ''
  if (!derivedPreview.value) return currentState.value.code
  const suffix = derivedPreview.value.kind === 'inverse' ? '逆公式/Setup' : '左右镜像'
  return `${currentState.value.code} · ${suffix}`
})

watch(
  () => [currentState.value?.id, stateFormulas.value.length] as const,
  ([nextStateId], prev) => {
    const prevStateId = prev?.[0]
    if (prevStateId !== undefined && nextStateId !== prevStateId) {
      show3dPlayer.value = false
    }
    derivedPreview.value = null
    active3dStepIndex.value = -1
    if (!stateFormulas.value.some((f) => f.id === selected3dFormulaId.value)) {
      selected3dFormulaId.value = stateFormulas.value[0]?.id ?? null
    }
  },
  { immediate: true }
)

function toggle3dPlayer() {
  show3dPlayer.value = !show3dPlayer.value
  if (!show3dPlayer.value) {
    active3dStepIndex.value = -1
  }
}

async function previewFormulaIn3D(formula: FormulaRecord) {
  derivedPreview.value = null
  selected3dFormulaId.value = formula.id ?? null
  show3dPlayer.value = true
  await nextTick()
  player3dRef.value?.playFromStart()
}

async function handleSelectFormulaStep(formula: FormulaRecord, stepIdx: number) {
  derivedPreview.value = null
  selected3dFormulaId.value = formula.id ?? null
  show3dPlayer.value = true
  await nextTick()
  player3dRef.value?.jumpToStep(stepIdx + 1)
}

async function handlePreviewDerived3d(payload: { kind: 'inverse' | 'mirror'; formula: string; isScramble: boolean }) {
  derivedPreview.value = payload
  show3dPlayer.value = true
  await nextTick()
  player3dRef.value?.playFromStart()
}

async function handleSaveDerivedFormula(payload: { kind: 'inverse' | 'mirror'; formula: string; isScramble: boolean }) {
  if (!currentState.value?.id) return
  try {
    await library.addFormula(currentState.value.id, {
      content: payload.formula,
      hand: 'middle',
      remark: payload.kind === 'inverse' ? '由主公式自动派生的逆公式（Setup 打乱）' : '由主公式自动派生的左右手镜像公式',
      isScramble: payload.isScramble
    })
    ui.notify(payload.kind === 'inverse' ? '已将逆公式存为打乱 Setup' : '已将左右镜像存为备选公式', 'success')
  } catch (err) {
    ui.notify(err instanceof Error ? err.message : '保存派生公式失败', 'error')
  }
}
const belongsSets = computed(() =>
  currentState.value?.id ? library.getSetsForState(currentState.value.id) : []
)
const availableCustomSets = computed(() => {
  if (!library.selectedModuleId || !currentState.value?.id) return []
  const existingIds = new Set(belongsSets.value.map((s) => s.id))
  return library
    .getSetsByModule(library.selectedModuleId)
    .filter((s) => s.type === 'custom' && s.id !== undefined && !existingIds.has(s.id))
})

function openMetaEditor() {
  if (!currentState.value) return
  metaName.value = currentState.value.name
  metaDesc.value = currentState.value.desc
  showEditMeta.value = true
}

async function saveMeta() {
  if (!currentState.value?.id) return
  try {
    await library.updateState(currentState.value.id, {
      name: metaName.value,
      desc: metaDesc.value
    })
    showEditMeta.value = false
    ui.notify('状态信息已更新', 'success')
  } catch (err) {
    ui.notify(err instanceof Error ? err.message : '更新失败', 'error')
  }
}

async function saveLegend(payload: { image: string; imageType: StateRecord['imageType'] }) {
  if (!currentState.value?.id) return
  await library.updateState(currentState.value.id, payload)
  showPainter.value = false
  ui.notify('图例已保存', 'success')
}

function openAddFormula() {
  editingFormula.value = null
  showFormulaEditor.value = true
}

function openEditFormula(formula: FormulaRecord) {
  editingFormula.value = formula
  showFormulaEditor.value = true
}

async function saveFormula(payload: { content: string; hand: GripHand; remark: string; isScramble: boolean }) {
  if (!currentState.value?.id) return
  try {
    if (editingFormula.value?.id) {
      await library.updateFormula(editingFormula.value.id, payload)
      ui.notify('公式已更新', 'success')
    } else {
      await library.addFormula(currentState.value.id, payload)
      ui.notify('已添加公式', 'success')
    }
    showFormulaEditor.value = false
  } catch (err) {
    ui.notify(err instanceof Error ? err.message : '保存失败', 'error')
  }
}

async function removeFormula(formula: FormulaRecord) {
  if (!formula.id) return
  const ok = await ui.confirm({
    title: '删除公式',
    message: `确定删除公式 "${formula.formatted}"？`,
    confirmText: '删除',
    danger: true
  })
  if (!ok) return
  await library.deleteFormula(formula.id)
  ui.notify('公式已删除', 'success')
}

async function copyFormulaText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    ui.notify('公式已复制到剪贴板', 'success', 1600)
  } catch {
    ui.notify('请手动选中公式文本复制', 'warning')
  }
}

async function addToAnotherSet(setId: number) {
  if (!currentState.value?.id) return
  const res = await library.addStatesToSet([currentState.value.id], setId)
  ui.notify(res.added > 0 ? '已加入目标状态集' : '该状态已在目标集合中', res.added > 0 ? 'success' : 'info')
}

async function removeFromCurrentSet() {
  if (!currentState.value?.id || !currentSet.value?.id || currentSet.value.type === 'builtIn') return
  await library.removeStateFromSet(currentState.value.id, currentSet.value.id)
  ui.notify('已从当前状态集移出', 'success')
}

async function deleteStateForever() {
  if (!currentState.value?.id) return
  const ok = await ui.confirm({
    title: '彻底删除状态',
    message: `彻底删除状态“${currentState.value.name}”及其全部 ${stateFormulas.value.length} 条公式？该状态会从所有状态集中清除且不可恢复。`,
    confirmText: '彻底删除',
    danger: true
  })
  if (!ok) return
  await library.deleteStatePermanently(currentState.value.id)
  ui.notify('状态已彻底删除', 'success')
}

async function dropFormula(targetId: number) {
  if (!currentState.value?.id || dragFormulaId.value === null || dragFormulaId.value === targetId) return
  const ids = stateFormulas.value.map((f) => f.id!).filter(Boolean)
  const fromIdx = ids.indexOf(dragFormulaId.value)
  const toIdx = ids.indexOf(targetId)
  if (fromIdx < 0 || toIdx < 0) return
  ids.splice(fromIdx, 1)
  ids.splice(toIdx, 0, dragFormulaId.value)
  dragFormulaId.value = null
  await library.reorderFormulas(currentState.value.id, ids)
}
</script>

<template>
  <aside
    class="flex h-full flex-col overflow-hidden"
    :class="[
      mobileFullWidth || settings.detailExpanded ? 'min-w-0 flex-1 w-full' : 'shrink-0',
      resizing ? '' : 'transition-[width] duration-200 ease-out'
    ]"
    :style="
      mobileFullWidth || settings.detailExpanded
        ? undefined
        : { width: `${settings.detailPaneWidth}px`, maxWidth: '52%' }
    "
  >
    <div v-if="!currentState" class="flex flex-1 items-center justify-center p-6">
      <EmptyState
        title="选择左侧任意魔方状态"
        description="点击状态卡片即可查看高清图例、文字与图形公式对照，并标记你的掌握进度。"
      />
    </div>

    <div v-else class="flex min-h-0 flex-1 flex-col">
      <!-- Unified 52px macOS Inspector Header Bar -->
      <div
        class="cb-toolbar flex shrink-0 items-center justify-between gap-2"
        :class="mobileFullWidth && isNarrowPhone ? 'min-h-[48px] px-3 pb-2' : 'h-[52px] px-3.5 sm:px-5'"
        :style="
          mobileFullWidth && isNarrowPhone
            ? { paddingTop: 'calc(var(--cb-safe-top, env(safe-area-inset-top, 0px)) + 6px)' }
            : undefined
        "
      >
        <div class="flex min-w-0 items-center gap-1.5 sm:gap-2">
          <button
            v-if="mobileFullWidth"
            type="button"
            data-testid="mobile-detail-back-btn"
            class="cb-btn-ghost inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-semibold sm:px-2.5"
            @click="ui.requestCloseMobileDetail()"
          >
            <ArrowLeft class="h-3.5 w-3.5" />
            <span>{{ isEn ? 'Back' : '返回' }}</span>
            <kbd v-if="!isAndroidTouchMode" class="ml-0.5 rounded border px-1 font-mono text-[10px] opacity-65">Esc</kbd>
          </button>
          <span class="shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[11px] font-semibold sm:px-2" style="background: var(--accent-soft); color: var(--accent)">
            {{ currentState.code }}
          </span>
          <span class="truncate text-xs font-medium" style="color: var(--text-secondary)">
            {{ currentState.name }}
          </span>
        </div>
        <div class="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            data-testid="toggle-3d-player-btn"
            class="cb-btn-ghost inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-medium sm:gap-1.5 sm:px-2.5"
            :style="show3dPlayer ? { borderColor: 'var(--accent)', color: 'var(--accent)' } : undefined"
            @click="toggle3dPlayer"
          >
            <Box class="h-3.5 w-3.5" />
            <span>
              {{
                mobileFullWidth && isNarrowPhone
                  ? show3dPlayer
                    ? '隐藏 3D'
                    : '显示 3D'
                  : show3dPlayer
                    ? isEn
                      ? 'Hide 3D'
                      : '隐藏 3D'
                    : isEn
                      ? 'Show 3D'
                      : '显示 3D'
              }}
            </span>
          </button>
          <button
            v-if="!mobileFullWidth"
            type="button"
            class="cb-btn-ghost inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium"
            :title="settings.detailExpanded ? (isEn ? 'Restore Split View' : '恢复三栏分栏视图') : (isEn ? 'Expand Detail Pane' : '放大右侧详情区，方便新手对照图表复原')"
            @click="settings.toggleDetailExpanded()"
          >
            <Minimize2 v-if="settings.detailExpanded" class="h-3.5 w-3.5" />
            <Maximize2 v-else class="h-3.5 w-3.5" />
            <span>{{ settings.detailExpanded ? (isEn ? 'Split View' : '恢复分栏') : (isEn ? 'Expand' : '放大对照') }}</span>
          </button>
        </div>
      </div>

      <!-- Android / Touch Dedicated Layout: Portrait Phone unified scroll vs Tablet split/locked 3D stage -->
      <div
        v-if="mobileFullWidth"
        data-testid="android-detail-layout"
        class="min-h-0 flex-1"
        :class="
          isNarrowPhone
            ? 'cb-scroll flex flex-col gap-3 overflow-y-auto px-3 pt-2.5'
            : isLandscapeWide && show3dPlayer && effective3dFormulaText
              ? 'grid grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] gap-3.5 overflow-hidden p-3'
              : 'flex flex-col gap-3 overflow-hidden p-3'
        "
        :style="
          isNarrowPhone
            ? { paddingBottom: 'calc(1.75rem + var(--cb-safe-bottom, env(safe-area-inset-bottom, 0px)))' }
            : undefined
        "
      >
        <!-- Dedicated 3D Practice Stage (Unclipped natural height on narrow phones; locked box on tablets) -->
        <div
          v-if="show3dPlayer && effective3dFormulaText"
          class="flex min-h-0 flex-col gap-2"
          :class="
            isNarrowPhone
              ? 'shrink-0'
              : isLandscapeWide
                ? 'h-full'
                : 'h-[45dvh] min-h-[295px] max-h-[440px] shrink-0'
          "
        >
          <div
            v-if="derivedPreview"
            class="flex shrink-0 items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-xs"
            style="background: var(--accent-soft); border-color: var(--accent); color: var(--accent)"
          >
            <span class="truncate font-medium">
              {{ derivedPreview.kind === 'inverse' ? '派生逆公式 / Setup' : '左右镜像公式' }}
            </span>
            <button
              type="button"
              class="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold"
              @click="derivedPreview = null"
            >
              <X class="h-3 w-3" />回到主公式
            </button>
          </div>

          <Cube3DPlayer
            ref="player3dRef"
            :formula="effective3dFormulaText"
            :mode="library.activeMode"
            :is-scramble="effective3dIsScramble"
            :title="effective3dTitle"
            :module-name="currentModule?.name"
            :stage-mask="currentStageMask"
            :cross-on-top="isCrossOnTopCase(currentState)"
            :daisy-mode="isDaisyCrossCase(currentState)"
            :mobile-native="true"
            @step-change="active3dStepIndex = $event"
          />
        </div>

        <!-- Formula List + Case Overview (Unified scroll on narrow phones, independent scroll on tablets) -->
        <div
          class="space-y-3.5"
          :class="isNarrowPhone ? 'shrink-0' : 'cb-scroll min-h-0 flex-1 overflow-y-auto pr-0.5'"
        >
          <!-- Formulas Header + Graphic Scale Switcher -->
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <h4 class="text-sm font-semibold" style="color: var(--text-primary)">
                公式列表（{{ stateFormulas.length }}）
              </h4>
              <div
                role="radiogroup"
                aria-orientation="horizontal"
                aria-label="图谱大小"
                data-glass-host=""
                class="cb-glass-pill flex items-center gap-0.5 rounded-xl p-0.5"
                style="--cb-segmented-inactive-color: var(--text-secondary)"
              >
                <GlassLens
                  :value="settings.graphicScale"
                  orientation="horizontal"
                  :disabled="false"
                />
                <button
                  v-for="opt in SCALE_OPTIONS"
                  :key="opt.id"
                  type="button"
                  role="radio"
                  :aria-checked="settings.graphicScale === opt.id"
                  class="relative cursor-pointer select-none rounded-md py-1 text-[11px] font-medium transition-colors"
                  :class="isNarrowPhone ? 'px-2' : 'px-2.5'"
                  :style="
                    settings.graphicScale === opt.id
                      ? { color: 'var(--accent)', fontWeight: 600 }
                      : { color: 'var(--text-secondary)' }
                  "
                  @click="settings.setGraphicScale(opt.id)"
                >
                  <span
                    v-if="settings.graphicScale === opt.id"
                    aria-hidden="true"
                    data-glass-highlight=""
                    class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-md"
                  />
                  <span class="relative z-20">{{ opt.label }}</span>
                </button>
              </div>
            </div>
            <button
              type="button"
              class="cb-btn-primary inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-medium sm:px-3"
              @click="openAddFormula"
            >
              <Plus class="h-3.5 w-3.5" />{{ isNarrowPhone ? '添加' : '添加公式' }}
            </button>
          </div>

          <div v-if="stateFormulas.length === 0">
            <EmptyState title="暂无公式" description="点击“添加公式”录入字母公式，系统会自动生成对应的图形动作序列。" />
          </div>
          <div v-else class="space-y-3">
            <div v-for="formula in stateFormulas" :key="formula.id">
              <FormulaCard
                :formula="formula"
                :mode="library.activeMode"
                :active3d="show3dPlayer && !derivedPreview && active3dFormula?.id === formula.id"
                :synced-step="show3dPlayer && !derivedPreview && active3dFormula?.id === formula.id ? active3dStepIndex : null"
                @toggle-mastered="library.toggleFormulaMastered(formula.id!)"
                @edit="openEditFormula(formula)"
                @delete="removeFormula(formula)"
                @copy="copyFormulaText"
                @preview-3d="previewFormulaIn3D(formula)"
                @select-step="handleSelectFormulaStep(formula, $event)"
                @preview-derived-3d="handlePreviewDerived3d"
                @save-derived="handleSaveDerivedFormula"
              />
            </div>
          </div>

          <!-- Compact State Info & Actions Card -->
          <div class="cb-surface rounded-xl p-3.5">
            <div class="flex items-start gap-3">
              <div
                class="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border p-1"
                style="background: var(--bg-surface-muted); border-color: var(--border-subtle)"
                @click="showPainter = true"
              >
                <SafeSvgViewer :image="currentState.image" :image-type="currentState.imageType" :alt="currentState.name" />
              </div>
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-2">
                  <span class="rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold" style="background: var(--accent-soft); color: var(--accent)">
                    {{ currentState.code }}
                  </span>
                  <span
                    v-if="library.isStateMastered(currentState.id!)"
                    class="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400"
                  >
                    <CheckCircle2 class="h-3 w-3" />{{ t('common.mastered') }}
                  </span>
                </div>
                <h3 class="mt-1 text-sm font-bold leading-snug" style="color: var(--text-primary)">
                  {{ currentState.name }}
                </h3>
                <p class="mt-0.5 text-xs leading-relaxed" style="color: var(--text-secondary)">
                  {{ displayCurrentDesc || '暂无识别描述' }}
                </p>
              </div>
            </div>
            <div class="mt-3 flex flex-wrap items-center gap-2 border-t pt-2.5" style="border-color: var(--border-subtle)">
              <button type="button" class="cb-btn-ghost inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs" @click="showPainter = true">
                <Paintbrush class="h-3.5 w-3.5" />编辑图例
              </button>
              <button type="button" class="cb-btn-ghost inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs" @click="openMetaEditor">
                <Edit3 class="h-3.5 w-3.5" />编辑信息
              </button>
              <button
                type="button"
                class="ml-auto inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs text-red-500 hover:bg-red-500/10"
                @click="deleteStateForever"
              >
                <Trash2 class="h-3.5 w-3.5" />删除
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Desktop Scrollable Inspector Body -->
      <div v-else class="cb-scroll flex-1 overflow-y-auto">
        <div class="space-y-4 p-5" :class="settings.detailExpanded ? 'mx-auto w-full max-w-5xl' : ''">

      <!-- State Overview Card -->
      <div class="cb-surface rounded-xl p-4">
        <div class="flex items-start gap-4">
          <div
            class="group relative shrink-0 overflow-hidden rounded-xl border p-1.5 transition-all"
            :class="settings.detailExpanded ? 'h-32 w-32' : 'h-24 w-24'"
            style="background: var(--bg-surface-muted); border-color: var(--border-subtle)"
          >
            <SafeSvgViewer :image="currentState.image" :image-type="currentState.imageType" :alt="currentState.name" />
            <button
              type="button"
              class="absolute inset-0 flex items-center justify-center bg-black/45 text-white opacity-0 transition-opacity group-hover:opacity-100"
              title="编辑/填色图例"
              @click="showPainter = true"
            >
              <Paintbrush class="h-5 w-5" />
            </button>
          </div>

          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2">
              <span class="rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold" style="background: var(--accent-soft); color: var(--accent)">
                {{ currentState.code }}
              </span>
              <span
                v-if="library.isStateMastered(currentState.id!)"
                class="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400"
              >
                <CheckCircle2 class="h-3 w-3" />{{ t('common.mastered') }}
              </span>
            </div>

            <h3 class="mt-1.5 text-base font-bold leading-snug" style="color: var(--text-primary)">
              {{ currentState.name }}
            </h3>
            <p class="mt-1 text-xs leading-relaxed" style="color: var(--text-secondary)">
              {{ displayCurrentDesc || '暂无识别描述' }}
            </p>
          </div>
        </div>

        <!-- Belongs-to Set Chips -->
        <div class="mt-3 flex flex-wrap items-center gap-1.5 border-t pt-3">
          <span
            v-for="s in belongsSets"
            :key="s.id"
            class="rounded-md px-2 py-0.5 text-[11px]"
            style="background: var(--bg-surface-muted); color: var(--text-secondary)"
          >
            {{ entityName(s.name) }}
          </span>
        </div>

        <!-- State Actions -->
        <div class="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" class="cb-btn-ghost inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs" @click="showPainter = true">
            <Paintbrush class="h-3.5 w-3.5" />编辑图例
          </button>
          <button type="button" class="cb-btn-ghost inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs" @click="openMetaEditor">
            <Edit3 class="h-3.5 w-3.5" />编辑信息
          </button>

          <select
            v-if="availableCustomSets.length > 0"
            class="cb-btn-ghost rounded-lg px-2 py-1 text-xs outline-none"
            @change="addToAnotherSet(Number(($event.target as HTMLSelectElement).value)); ($event.target as HTMLSelectElement).value = ''"
          >
            <option value="">+ 加入分组...</option>
            <option v-for="s in availableCustomSets" :key="s.id" :value="s.id">{{ s.name }}</option>
          </select>

          <button
            v-if="currentSet?.type === 'custom'"
            type="button"
            class="cb-btn-ghost inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs"
            @click="removeFromCurrentSet"
          >
            <FolderPlus class="h-3.5 w-3.5" />移出本集
          </button>

          <button
            type="button"
            class="ml-auto inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs text-red-500 hover:bg-red-500/10"
            @click="deleteStateForever"
          >
            <Trash2 class="h-3.5 w-3.5" />删除
          </button>
        </div>
      </div>

      <!-- Derived Preview Banner -->
      <div
        v-if="derivedPreview"
        class="flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
        style="background: var(--accent-soft); border-color: var(--accent); color: var(--accent)"
      >
        <span class="font-medium">
          当前 3D 正在演练派生公式（{{ derivedPreview.kind === 'inverse' ? '逆公式 / Setup' : '左右镜像' }}）
        </span>
        <button
          type="button"
          class="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold hover:bg-black/10"
          @click="derivedPreview = null"
        >
          <X class="h-3 w-3" />回到主公式
        </button>
      </div>

      <!-- 3D Cube Interactive Animator -->
      <Cube3DPlayer
        v-if="show3dPlayer && effective3dFormulaText"
        ref="player3dRef"
        :formula="effective3dFormulaText"
        :mode="library.activeMode"
        :is-scramble="effective3dIsScramble"
        :title="effective3dTitle"
        :module-name="currentModule?.name"
        :stage-mask="currentStageMask"
        :cross-on-top="isCrossOnTopCase(currentState)"
        :daisy-mode="isDaisyCrossCase(currentState)"
        @step-change="active3dStepIndex = $event"
      />

      <!-- Formulas Header + Graphic Scale Switcher -->
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-3">
          <h4 class="text-sm font-semibold" style="color: var(--text-primary)">
            公式列表（{{ stateFormulas.length }}）
          </h4>
          <div class="cb-glass-pill flex items-center gap-1 rounded-xl p-0.5">
            <span class="px-1.5 text-[11px]" style="color: var(--text-muted)">图谱大小</span>
            <div
              role="radiogroup"
              aria-orientation="horizontal"
              aria-label="图谱大小"
              data-glass-host=""
              class="flex items-center gap-0.5"
              style="--cb-segmented-inactive-color: var(--text-secondary)"
            >
              <GlassLens
                :value="settings.graphicScale"
                orientation="horizontal"
                :disabled="false"
              />
              <button
                v-for="opt in SCALE_OPTIONS"
                :key="opt.id"
                type="button"
                role="radio"
                :aria-checked="settings.graphicScale === opt.id"
                class="relative cursor-pointer select-none rounded-md px-2 py-0.5 text-[11px] font-medium transition-all"
                :style="
                  settings.graphicScale === opt.id
                    ? { color: 'var(--accent)', fontWeight: 600 }
                    : { color: 'var(--text-secondary)' }
                "
                @click="settings.setGraphicScale(opt.id)"
              >
                <span
                  v-if="settings.graphicScale === opt.id"
                  aria-hidden="true"
                  data-glass-highlight=""
                  class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-md"
                />
                <span class="relative z-20">{{ opt.label }}</span>
              </button>
            </div>
          </div>
        </div>
        <button
          type="button"
          class="cb-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium"
          @click="openAddFormula"
        >
          <Plus class="h-3.5 w-3.5" />添加公式
        </button>
      </div>

      <!-- Formula Cards -->
      <div v-if="stateFormulas.length === 0">
        <EmptyState title="暂无公式" description="点击“添加公式”录入字母公式，系统会自动生成对应的图形动作序列。" />
      </div>
      <div v-else class="space-y-3">
        <div
          v-for="formula in stateFormulas"
          :key="formula.id"
          draggable="true"
          @dragstart="dragFormulaId = formula.id!"
          @dragover.prevent
          @drop.prevent="dropFormula(formula.id!)"
        >
          <FormulaCard
            :formula="formula"
            :mode="library.activeMode"
            :active3d="show3dPlayer && !derivedPreview && active3dFormula?.id === formula.id"
            :synced-step="show3dPlayer && !derivedPreview && active3dFormula?.id === formula.id ? active3dStepIndex : null"
            @toggle-mastered="library.toggleFormulaMastered(formula.id!)"
            @edit="openEditFormula(formula)"
            @delete="removeFormula(formula)"
            @copy="copyFormulaText"
            @preview-3d="previewFormulaIn3D(formula)"
            @select-step="handleSelectFormulaStep(formula, $event)"
            @preview-derived-3d="handlePreviewDerived3d"
            @save-derived="handleSaveDerivedFormula"
          />
        </div>
      </div>
        </div>
      </div>
    </div>

    <!-- Legend Painter Modal -->
    <LegendPainterModal
      :open="showPainter"
      :mode="library.activeMode"
      :initial-image="currentState?.image"
      :initial-image-type="currentState?.imageType"
      @close="showPainter = false"
      @save="saveLegend"
    />

    <!-- Formula Editor Modal -->
    <FormulaEditorModal
      :open="showFormulaEditor"
      :mode="library.activeMode"
      :editing-formula="editingFormula"
      @close="showFormulaEditor = false"
      @save="saveFormula"
    />

    <!-- Edit State Meta Modal -->
    <LiquidGlassDialog
      :open="showEditMeta"
      max-width-class="max-w-sm"
      z-index-class="z-[125]"
      @close="showEditMeta = false"
    >
      <div class="p-5">
        <h3 class="text-base font-semibold" style="color: var(--text-primary)">编辑状态信息</h3>
        <div class="mt-4 space-y-3">
          <div>
            <label class="mb-1 block text-xs" style="color: var(--text-secondary)">状态名称</label>
            <input v-model="metaName" type="text" class="w-full rounded-xl border px-3 py-2 text-sm outline-none" style="background: var(--bg-surface-muted); color: var(--text-primary)" />
          </div>
          <div>
            <label class="mb-1 block text-xs" style="color: var(--text-secondary)">识别描述</label>
            <textarea v-model="metaDesc" rows="3" class="w-full rounded-xl border px-3 py-2 text-sm outline-none" style="background: var(--bg-surface-muted); color: var(--text-primary)" />
          </div>
        </div>
        <div class="mt-5 flex justify-end gap-2">
          <button type="button" class="cb-btn-ghost h-9 rounded-full px-4 text-sm" @click="showEditMeta = false">取消</button>
          <button type="button" class="cb-btn-primary h-9 rounded-full px-5 text-sm font-semibold" @click="saveMeta">保存</button>
        </div>
      </div>
    </LiquidGlassDialog>
  </aside>
</template>
