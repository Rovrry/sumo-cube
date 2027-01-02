<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bluetooth,
  BookOpen,
  Camera,
  CheckCircle2,
  ChevronDown,
  Compass,
  Copy,
  Cpu,
  Download,
  Edit3,
  Eye,
  Film,
  Layers,
  MessageCircle,
  QrCode,
  RotateCcw,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Wifi,
  WifiOff,
  X
} from 'lucide-vue-next'
import AiAnalysisReportModal from '@/components/ai/AiAnalysisReportModal.vue'
import AiModelConfigCard from '@/components/ai/AiModelConfigCard.vue'
import GlassLens from '@/components/common/GlassLens.vue'
import LiquidGlassDialog from '@/components/common/LiquidGlassDialog.vue'
import Cube2DNet from '@/components/smartcube/Cube2DNet.vue'
import {
  applyMoveToCubies,
  cloneCubies,
  projectMoveArrows3D,
  type Cubie3D
} from '@/core/cube3dEngine'
import { drawMaglevCube3D } from '@/core/maglevCubeRenderer'
import {
  QUAT_IDENTITY,
  quatApplyScreenTrackballDrag,
  quatFromYawPitchRoll,
  quatMultiply,
  quatNormalize,
  quatSlerp,
  type Quat
} from '@/core/quaternion3d'
import { AI_THINKING_DEPTH_OPTIONS, resolveThinkingDepthOptions } from '@/core/aiSolveAnalyzer'
import { expandFormulaMoves, invertMoveToken } from '@/core/cubeSimulator'
import { formatTimerMs } from '@/core/cubeTimer'
import { generateQrDataUri } from '@/core/qrCodeSvg'
import { identifySmartCubeBrand, SMART_CUBE_PROFILES } from '@/core/smartCubeProtocols'
import {
  exportSolveToVideoBlob,
  type VideoAspectMode,
  type VideoThemeMode
} from '@/core/solveVideoExporter'
import { useI18n } from '@/i18n'
import { useAiAssistantStore } from '@/stores/aiAssistantStore'
import { useCubeModeStore } from '@/stores/cubeModeStore'
import { useLibraryStore } from '@/stores/libraryStore'
import { useSettingStore } from '@/stores/settingStore'
import { useSmartCubeStore } from '@/stores/smartCubeStore'
import { useUiStore } from '@/stores/uiStore'
import type { AiThinkingDepth } from '@/types/domain'
import { useViewportLayout } from '@/utils/mobileEnv'
import { platformBridge } from '@/utils/platformBridge'

type RightStudioTab = 'ai' | 'export' | 'phone' | 'chat'

const router = useRouter()
const { t, isEn } = useI18n()
const { isAndroidTouchMode, isNarrowPhone } = useViewportLayout()
const aiAssistant = useAiAssistantStore()
const modeStore = useCubeModeStore()
const libraryStore = useLibraryStore()
const smartStore = useSmartCubeStore()
const settingStore = useSettingStore()
const uiStore = useUiStore()

// Right studio panel tabs
const activeRightTab = ref<RightStudioTab>('ai')
const selectedUrlIndex = ref(0)
const showAiConfigDrawer = ref(false)
const quickSpeedDepth = ref<AiThinkingDepth | null>(null)

// Manual solve paste/input drawer (lets Android & Desktop users analyze or export any solve directly)
const showManualSolveEditor = ref(false)
const showMobileDebugTools = ref(false)
const manualScrambleInput = ref('')
const manualSolutionInput = ref('')
const manualSecondsInput = ref('12.50')

function applyManualSolveDraft(): void {
  const moves = expandFormulaMoves(manualSolutionInput.value)
  if (moves.length === 0) {
    uiStore.notify(isEn.value ? 'Please enter valid solution moves (e.g. R U R\' U\')' : '请输入有效的还原步骤（如 R U R\' U\'）', 'warning', 2600)
    return
  }
  const sec = Number(manualSecondsInput.value)
  const durationMs = Number.isFinite(sec) && sec > 0.2 ? Math.round(sec * 1000) : Math.max(1500, moves.length * 180)
  smartStore.loadSolveDraft({
    presetId: 'custom',
    title: isEn.value ? `Manual Solve · ${moves.length} moves` : `手动录入复原 · ${moves.length} 步`,
    subtitle: isEn.value ? 'Custom Solve Input' : '手动录入素材',
    dateLabel: new Date().toISOString().slice(0, 10),
    scramble: manualScrambleInput.value.trim(),
    solution: moves.join(' '),
    durationMs
  })
  showManualSolveEditor.value = false
  uiStore.notify(isEn.value ? 'Solve loaded for AI Analysis & Video Export' : '已载入复原素材，可直接开始 AI 分析或导出视频', 'success', 2200)
}

// Camera & 3D stage state (gimbal-lock-free SO(3) unit quaternions for omnidirectional 360° tumbling)
const DEFAULT_YAW = -0.56
const DEFAULT_PITCH = 0.44
const DEFAULT_STAGE_QUAT: Quat = quatFromYawPitchRoll(DEFAULT_YAW, DEFAULT_PITCH, 0)
const canvasRef = ref<HTMLCanvasElement | null>(null)
const viewQuat = ref<Quat>(DEFAULT_STAGE_QUAT)
const zoom = ref(1.04)
const showArrows = ref(true)
const maglevXray = ref(false)
const isDragging = ref(false)
let lastDragX = 0
let lastDragY = 0
let resetViewAnim: { from: Quat; startMs: number; durationMs: number } | null = null

// Smoothed gyro quaternion & move animation state (shortest-arc SLERP prevents 360° gimbal lock / stalls)
let smoothGyroQuat: Quat = QUAT_IDENTITY
let lastStageFrameMs = 0
let activeAnim: {
  baseCubies: Cubie3D[]
  token: string
  startMs: number
  durationMs: number
} | null = null
let rafId: number | null = null

// Optional UI drawers
const showMacBox = ref(false)
const macHint = ref('')

// Video export studio controls (default 1x normal real-time playback, MP4 output)
const videoAspect = ref<VideoAspectMode>('landscape')
const videoSpeed = ref<number>(1)
const videoTheme = ref<VideoThemeMode>('dark')

const isExporting = ref(false)
const exportProgress = ref(0)
const exportStatusText = ref('')
const previewVideoUrl = ref('')
const previewVideoMeta = ref('')
let exportAbortController: AbortController | null = null

const quickManualMoves = ['R', "R'", 'U', "U'", 'F', "F'", 'L', "L'", 'D', "D'", 'B', "B'"]

const solutionTokens = computed(() => expandFormulaMoves(smartStore.draftSolution))

const draftTps = computed(() => {
  if (solutionTokens.value.length === 0 || smartStore.draftDurationMs <= 0) return '0.00'
  return (solutionTokens.value.length / (smartStore.draftDurationMs / 1000)).toFixed(2)
})

const activePhoneUrl = computed(() => {
  const list = smartStore.phoneBridgeInfo.urls
  if (list.length === 0) return ''
  const idx = Math.min(selectedUrlIndex.value, list.length - 1)
  return list[Math.max(0, idx)]
})

const activeQrDataUri = computed(() => {
  if (!activePhoneUrl.value) return ''
  try {
    return generateQrDataUri(activePhoneUrl.value)
  } catch {
    return ''
  }
})

const deg = (rad: number) => `${Math.round((rad * 180) / Math.PI)}°`

watch(
  () => smartStore.phoneBridgeInfo.urls,
  () => {
    selectedUrlIndex.value = 0
  }
)

// Watch incoming moves to trigger smooth turn animation on 3D posture stage
watch(
  () => smartStore.lastMoveSeq,
  () => {
    const token = smartStore.lastMoveToken
    if (!token) return
    const inv = invertMoveToken(token)
    const preCubies = applyMoveToCubies(smartStore.cubies, inv, 3)
    activeAnim = {
      baseCubies: cloneCubies(preCubies),
      token,
      startMs: performance.now(),
      durationMs: smartStore.isSimulating
        ? Math.max(32, Math.min(180, Math.round(90 / Math.max(0.25, smartStore.simulationSpeed))))
        : 135
    }
  }
)

function drawStageFrame(now: number): void {
  try {
    const canvas = canvasRef.value
    if (canvas) {
      const rect = canvas.getBoundingClientRect()
      const cssW = Math.max(260, Math.floor(rect.width || 620))
      const cssH = Math.max(260, Math.floor(rect.height || 430))
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      if (canvas.width !== Math.floor(cssW * dpr) || canvas.height !== Math.floor(cssH * dpr)) {
        canvas.width = Math.floor(cssW * dpr)
        canvas.height = Math.floor(cssH * dpr)
      }

      let ctx: CanvasRenderingContext2D | null = null
      try {
        ctx = canvas.getContext('2d')
      } catch {
        ctx = null
      }
      if (ctx) {
        const dt = lastStageFrameMs > 0 ? Math.min(0.1, Math.max(0.001, (now - lastStageFrameMs) / 1000)) : 1 / 60
        lastStageFrameMs = now

        ctx.save()
        ctx.scale(dpr, dpr)
        ctx.clearRect(0, 0, cssW, cssH)

        // Smooth camera recenter via shortest-arc quaternion SLERP
        if (resetViewAnim) {
          const rp = (now - resetViewAnim.startMs) / resetViewAnim.durationMs
          if (rp >= 1 || !Number.isFinite(rp)) {
            viewQuat.value = DEFAULT_STAGE_QUAT
            resetViewAnim = null
          } else {
            const eased = 1 - Math.pow(1 - Math.max(0, rp), 3)
            viewQuat.value = quatSlerp(resetViewAnim.from, DEFAULT_STAGE_QUAT, eased)
          }
        }

        // Framerate-independent shortest-arc SLERP on SO(3) unit quaternion:
        // handles continuous 360° real-cube rotations with zero gimbal lock or ±180° reverse spin!
        const slerpFactor = 1 - Math.exp(-16 * dt)
        smoothGyroQuat = quatSlerp(smoothGyroQuat, smartStore.calibratedGyroQuat, slerpFactor)
        const renderQuat = quatNormalize(quatMultiply(viewQuat.value, smoothGyroQuat))

        let renderCubies = smartStore.cubies
        let activeMoveOpt: { token: string; progress: number } | null = null

        if (activeAnim) {
          const dur = Math.max(16, activeAnim.durationMs)
          const p = (now - activeAnim.startMs) / dur
          if (p >= 1 || !Number.isFinite(p)) {
            activeAnim = null
          } else {
            renderCubies = activeAnim.baseCubies
            activeMoveOpt = { token: activeAnim.token, progress: Math.max(0, Math.min(1, p)) }
          }
        }

        const projOpts = {
          size: 3 as const,
          width: cssW,
          height: cssH,
          yaw: 0,
          pitch: 0,
          roll: 0,
          rotationQuat: renderQuat,
          zoom: zoom.value,
          activeMove: activeMoveOpt
        }

        const isDark = settingStore.themeMode === 'dark'

        drawMaglevCube3D(ctx, renderCubies, {
          ...projOpts,
          viewMode: maglevXray.value ? 'xray' : 'solid',
          isDark
        })

        if (showArrows.value && activeMoveOpt) {
          const arrows = projectMoveArrows3D(activeMoveOpt.token, projOpts)
          for (const arrow of arrows) {
            ctx.save()
            ctx.beginPath()
            arrow.points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)))
            ctx.strokeStyle = isDark ? '#F8FAFC' : '#0F172A'
            ctx.lineWidth = 5.5
            ctx.lineCap = 'round'
            ctx.stroke()
            ctx.strokeStyle = '#F59E0B'
            ctx.lineWidth = 3
            ctx.stroke()

            ctx.beginPath()
            arrow.head.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)))
            ctx.closePath()
            ctx.fillStyle = '#F59E0B'
            ctx.fill()
            ctx.restore()
          }
        }

        ctx.restore()
      }
    }
  } catch {
    // Isolate transient draw anomalies so the 60fps animation loop can NEVER freeze
    activeAnim = null
  } finally {
    rafId = requestAnimationFrame(drawStageFrame)
  }
}

const smartPointers = new Map<number, { x: number; y: number }>()
let smartPinchDist = 0
let smartPinchZoom = 1.04

function getSmartPinchDistance(): number {
  const pts = Array.from(smartPointers.values())
  if (pts.length < 2) return 0
  return Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y)
}

function handlePointerDown(e: PointerEvent): void {
  if (e.pointerType === 'touch') e.preventDefault()
  resetViewAnim = null
  ;(e.currentTarget as HTMLElement)?.setPointerCapture?.(e.pointerId)
  smartPointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (smartPointers.size === 1) {
    isDragging.value = true
    lastDragX = e.clientX
    lastDragY = e.clientY
  } else if (smartPointers.size === 2) {
    isDragging.value = false
    smartPinchDist = getSmartPinchDistance()
    smartPinchZoom = zoom.value
  }
}

function handlePointerMove(e: PointerEvent): void {
  if (!smartPointers.has(e.pointerId)) return
  if (e.pointerType === 'touch') e.preventDefault()
  smartPointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (smartPointers.size >= 2 && smartPinchDist > 8) {
    const dist = getSmartPinchDistance()
    if (dist > 0) {
      zoom.value = Math.max(0.65, Math.min(1.7, Number((smartPinchZoom * (dist / smartPinchDist)).toFixed(2))))
    }
    return
  }
  if (!isDragging.value) return
  const dx = e.clientX - lastDragX
  const dy = e.clientY - lastDragY
  lastDragX = e.clientX
  lastDragY = e.clientY
  const sensitivity = e.pointerType === 'touch' ? 0.013 : 0.0095
  viewQuat.value = quatApplyScreenTrackballDrag(viewQuat.value, dx, dy, sensitivity)
}

function handlePointerUp(e?: PointerEvent): void {
  if (e) {
    smartPointers.delete(e.pointerId)
    ;(e.currentTarget as HTMLElement)?.releasePointerCapture?.(e.pointerId)
  } else {
    smartPointers.clear()
  }
  if (smartPointers.size === 1) {
    const rem = Array.from(smartPointers.values())[0]
    isDragging.value = true
    lastDragX = rem.x
    lastDragY = rem.y
    smartPinchDist = 0
  } else {
    isDragging.value = false
    smartPinchDist = 0
  }
}

function handleWheel(e: WheelEvent): void {
  e.preventDefault()
  const delta = e.deltaY > 0 ? -0.07 : 0.07
  zoom.value = Math.max(0.65, Math.min(1.7, Number((zoom.value + delta).toFixed(2))))
}

function handleCalibrateCenter(): void {
  smartStore.calibrateGyro()
  resetViewAnim = { from: viewQuat.value, startMs: performance.now(), durationMs: 220 }
  zoom.value = 1.04
}

async function handleConnectBluetoothCube(): Promise<void> {
  await smartStore.connectBluetooth(macHint.value)
  if (smartStore.errorMessage) {
    uiStore.notify(smartStore.errorMessage, 'warning', 4800)
  }
}

async function handleTogglePhoneBridge(): Promise<void> {
  if (smartStore.phoneBridgeInfo.running) {
    await smartStore.stopPhoneGyroBridge()
    uiStore.notify('已停止手机网页陀螺仪通道', 'info', 1800)
    return
  }
  await smartStore.startPhoneGyroBridge()
  if (smartStore.errorMessage) {
    uiStore.notify(smartStore.errorMessage, 'warning', 4200)
  } else {
    uiStore.notify('已生成手机扫码二维码，扫一扫即可实时测陀螺仪与延迟', 'success', 3200)
  }
}

async function copyText(text: string, label: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    uiStore.notify(`已复制${label}`, 'success', 1600)
  } catch {
    uiStore.notify('请手动选中复制', 'warning', 1800)
  }
}

async function openAiTab(): Promise<void> {
  activeRightTab.value = 'ai'
  if (!smartStore.aiConfigLoaded) {
    await smartStore.loadAiConfig()
  }
  if (!smartStore.isAiConfigured) {
    showAiConfigDrawer.value = true
  }
}

async function handleRunAiAnalysis(forceRefresh = false): Promise<void> {
  const report = await smartStore.runAiSolveAnalysis({
    forceRefresh,
    thinkingDepthOverride: quickSpeedDepth.value ?? undefined
  })
  if (!report) {
    if (!smartStore.isAiConfigured) {
      showAiConfigDrawer.value = true
    }
    if (smartStore.aiError) {
      uiStore.notify(smartStore.aiError, 'warning', 4000)
    }
    return
  }
  uiStore.notify(
    report.llmMeta.cached
      ? isEn.value
        ? 'Loaded cached AI coaching report (0ms)'
        : '已打开缓存 AI 复盘报告'
      : isEn.value
        ? `AI coaching report ready (${report.llmMeta.model})`
        : `AI 深度复盘已生成（${report.llmMeta.model}）`,
    'success',
    2200
  )
}

async function jumpToLibraryDrill(targetModule: 'F2L' | 'OLL' | 'PLL' | '层先法' | '桥式 (Roux)'): Promise<void> {
  smartStore.aiModalOpen = false
  if (modeStore.currentMode !== '3x3') {
    modeStore.setMode('3x3')
  }
  await libraryStore.loadMode('3x3')
  const matched = libraryStore.modules.find((m) => m.name === targetModule)
  if (matched?.id) {
    libraryStore.selectedModuleId = matched.id
    const modSets = libraryStore.getSetsByModule(matched.id)
    const defaultSet = modSets.find((s) => s.type === 'builtIn') ?? modSets[0]
    libraryStore.selectedSetId = defaultSet?.id ?? null
    const firstState = defaultSet?.id ? libraryStore.getStatesBySet(defaultSet.id)[0] : undefined
    libraryStore.selectedStateId = firstState?.id ?? null
  }
  await router.push('/')
}

const quickThinkingOptions = computed(() =>
  resolveThinkingDepthOptions(smartStore.aiConfig.supportedThinkingLevels)
)

const quickThinkingGridClass = computed(() => {
  const n = quickThinkingOptions.value.length
  if (n <= 2) return 'grid-cols-2'
  if (n === 3) return 'grid-cols-3'
  if (n === 4) return 'grid-cols-2 sm:grid-cols-4'
  if (n === 5) return 'grid-cols-3 sm:grid-cols-5'
  if (n === 6) return 'grid-cols-3 sm:grid-cols-6'
  return 'grid-cols-4 sm:grid-cols-7'
})

const effectiveSpeedDepth = computed<AiThinkingDepth>(() => {
  const raw = quickSpeedDepth.value ?? smartStore.aiConfig.thinkingDepth ?? 'off'
  return quickThinkingOptions.value.some((o) => o.id === raw) ? raw : quickThinkingOptions.value[0]?.id ?? 'off'
})

const thinkingDepthLabel = computed(() => {
  const opt = AI_THINKING_DEPTH_OPTIONS.find((o) => o.id === effectiveSpeedDepth.value)
  return opt ? opt.label : 'Off'
})

async function handleExportVideo(): Promise<void> {
  if (isExporting.value) return
  if (expandFormulaMoves(smartStore.draftSolution).length === 0) {
    exportStatusText.value = '还原步骤为空，请先用智能魔方完成一次复原或从计时记录导入。'
    return
  }

  isExporting.value = true
  exportProgress.value = 0
  exportStatusText.value = '正在离线渲染 60fps 3D 复原视频与底部步骤字幕...'
  exportAbortController = new AbortController()

  try {
    const result = await exportSolveToVideoBlob({
      title: smartStore.draftTitle || '素魔 魔方复原录像',
      subtitle: smartStore.draftSubtitle || undefined,
      dateLabel: smartStore.draftDateLabel || new Date().toISOString().slice(0, 10),
      scramble: smartStore.draftScramble,
      inspection: smartStore.draftInspection,
      solution: smartStore.draftSolution,
      solveDurationMs: smartStore.draftDurationMs,
      playbackSpeed: videoSpeed.value,
      aspect: videoAspect.value,
      theme: videoTheme.value,
      preferredFormat: 'mp4',
      fps: 60,
      showArrows: true,
      signal: exportAbortController.signal,
      onProgress: (pct) => {
        exportProgress.value = pct
      }
    })

    if (previewVideoUrl.value) {
      URL.revokeObjectURL(previewVideoUrl.value)
    }
    previewVideoUrl.value = URL.createObjectURL(result.blob)
    const sizeKb = Math.max(1, Math.round(result.blob.size / 1024))
    previewVideoMeta.value = `${result.width}×${result.height} · ${result.extension.toUpperCase()} · ${(result.durationMs / 1000).toFixed(1)}s · ${sizeKb} KB`

    const bytes = new Uint8Array(await result.blob.arrayBuffer())
    const slug = (smartStore.selectedPresetId || 'solve').replace(/[^a-zA-Z0-9_-]/g, '-')
    const suggestedName = `cubebase-${slug}-${videoAspect.value}-${videoSpeed.value}x.${result.extension}`
    const saveRes = await platformBridge.exportBinaryFile(suggestedName, bytes, result.extension)

    if (saveRes.canceled) {
      exportStatusText.value = '视频已渲染完成（可在下方直接预览；本次未保存到磁盘）。'
    } else {
      exportStatusText.value = `复原视频已导出至：${saveRes.filePath}`
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    exportStatusText.value = msg.includes('取消') ? '已取消视频导出。' : `视频导出失败：${msg}`
  } finally {
    isExporting.value = false
    exportAbortController = null
  }
}

function handleCancelExport(): void {
  exportAbortController?.abort()
}

onMounted(() => {
  rafId = requestAnimationFrame(drawStageFrame)
  void openAiTab()
})

onUnmounted(() => {
  uiStore.closeSmartCubeGuide()
  if (rafId !== null) cancelAnimationFrame(rafId)
  exportAbortController?.abort()
  if (previewVideoUrl.value) {
    URL.revokeObjectURL(previewVideoUrl.value)
  }
})
</script>

<template>
  <section class="cb-scroll flex-1 h-full overflow-y-auto bg-[var(--bg-canvas)]">
    <div
      class="max-w-[1440px] mx-auto flex flex-col"
      :class="isNarrowPhone ? 'px-4 pb-28 gap-5' : 'px-5 lg:px-6 py-4 gap-3.5'"
      :style="
        isNarrowPhone
          ? { paddingTop: 'calc(var(--cb-safe-top, env(safe-area-inset-top, 0px)) + 14px)' }
          : undefined
      "
    >
      <!-- MOBILE HEADER: Frameless Apple-style Navigation Header with Quiet Circular Utilities -->
      <header v-if="isNarrowPhone" data-testid="smartcube-mobile-header" class="flex flex-col gap-3">
        <div class="flex items-center justify-between gap-3 px-0.5">
          <div class="min-w-0">
            <h1 class="text-[22px] font-bold tracking-tight leading-tight text-[var(--text-primary)]">
              {{ t('smart.title') }}
            </h1>
            <div class="mt-1.5 flex items-center gap-2 flex-wrap">
              <span
                class="inline-flex items-center gap-1.5 text-[12px] font-medium"
                :class="
                  smartStore.isConnected
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : smartStore.connectionStatus === 'scanning' || smartStore.connectionStatus === 'connecting'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-[var(--text-muted)]'
                "
              >
                <span
                  class="w-2 h-2 rounded-full"
                  :class="
                    smartStore.isConnected
                      ? 'bg-emerald-500'
                      : smartStore.connectionStatus === 'scanning' || smartStore.connectionStatus === 'connecting'
                        ? 'bg-amber-500 animate-pulse'
                        : 'bg-slate-400/80'
                  "
                />
                {{
                  smartStore.isConnected
                    ? smartStore.brandLabel
                    : smartStore.connectionStatus === 'scanning'
                      ? t('smart.scanning')
                      : smartStore.connectionStatus === 'connecting'
                        ? t('smart.connecting')
                        : t('smart.disconnected')
                }}
              </span>
              <span
                v-if="smartStore.batteryLevel !== null"
                class="text-[11px] font-mono px-2 py-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
              >
                {{ smartStore.batteryLevel }}%
              </span>
            </div>
          </div>

          <div class="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              data-testid="toggle-guide-btn"
              :aria-label="t('smart.guide')"
              :title="t('smart.guide')"
              class="w-10 h-10 rounded-full border inline-flex items-center justify-center transition-colors active:scale-95"
              :class="
                uiStore.smartCubeGuideOpen
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
              "
              @click="uiStore.smartCubeGuideOpen ? uiStore.closeSmartCubeGuide() : uiStore.openSmartCubeGuide()"
            >
              <BookOpen class="w-[18px] h-[18px]" aria-hidden="true" />
            </button>

            <button
              type="button"
              data-testid="smartcube-ai-chat-btn"
              :aria-label="isEn ? 'AI Chat' : 'AI 对话'"
              :title="isEn ? 'AI Chat' : 'AI 对话'"
              class="w-10 h-10 rounded-full border inline-flex items-center justify-center transition-colors active:scale-95"
              style="border-color: color-mix(in srgb, var(--accent) 38%, var(--border-subtle)); background: var(--accent-soft); color: var(--accent)"
              @click="aiAssistant.openModal()"
            >
              <MessageCircle class="w-[18px] h-[18px]" aria-hidden="true" />
            </button>
          </div>
        </div>

        <!-- Prominent Bluetooth OFF / Error Banner -->
        <div
          v-if="smartStore.errorMessage"
          data-testid="smartcube-error-banner"
          role="alert"
          class="flex items-start gap-2.5 text-[12.5px] text-amber-800 dark:text-amber-200 bg-amber-500/12 border border-amber-500/35 rounded-2xl px-4 py-3"
        >
          <AlertTriangle class="w-4 h-4 shrink-0 mt-0.5 text-amber-500" aria-hidden="true" />
          <span class="leading-relaxed">{{ smartStore.errorMessage }}</span>
        </div>

        <div
          v-if="smartStore.statusNotice"
          class="flex items-start gap-2.5 text-[12.5px] text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-2xl px-4 py-3"
        >
          <CheckCircle2 class="w-4 h-4 shrink-0 mt-0.5 text-emerald-500" aria-hidden="true" />
          <span class="leading-relaxed">{{ smartStore.statusNotice }}</span>
        </div>
      </header>

      <!-- DESKTOP / TABLET HEADER: Slim, Balanced Top Control Header -->
      <header
        v-else
        class="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-col px-4 py-3.5 gap-2.5"
      >
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
              <Cpu class="w-5 h-5" />
            </div>
            <div class="min-w-0">
              <div class="flex items-center gap-2 flex-wrap">
                <h1 class="text-[17px] font-bold tracking-tight text-[var(--text-primary)]">{{ t('smart.title') }}</h1>
                <span
                  class="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full border"
                  :class="
                    smartStore.isConnected
                      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                      : smartStore.connectionStatus === 'scanning' || smartStore.connectionStatus === 'connecting'
                        ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30'
                        : 'bg-[var(--bg-surface-muted)] text-[var(--text-muted)] border-[var(--border-subtle)]'
                  "
                >
                  <span class="w-1.5 h-1.5 rounded-full" :class="smartStore.isConnected ? 'bg-emerald-500' : 'bg-slate-400'" />
                  {{
                    smartStore.isConnected
                      ? smartStore.brandLabel
                      : smartStore.connectionStatus === 'scanning'
                        ? t('smart.scanning')
                        : smartStore.connectionStatus === 'connecting'
                          ? t('smart.connecting')
                          : t('smart.disconnected')
                  }}
                </span>
                <span
                  v-if="smartStore.batteryLevel !== null"
                  class="text-[11px] font-mono px-2 py-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]"
                >
                  {{ isEn ? 'Battery' : '电量' }} {{ smartStore.batteryLevel }}%
                </span>
              </div>
            </div>
          </div>

          <!-- Streamlined Primary Action Row (Apple HIG: 1 Prominent Primary Button, Quiet Secondary Actions) -->
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="connect-ble-cube-btn"
              class="cb-btn-primary h-8 px-3.5 rounded-lg text-[12px] font-semibold inline-flex items-center gap-1.5"
              @click="handleConnectBluetoothCube"
            >
              <Bluetooth class="w-3.5 h-3.5" />
              {{ t('smart.connectBle') }}
            </button>

            <button
              type="button"
              class="cb-btn-ghost h-8 px-2.5 rounded-lg text-[12px] font-medium inline-flex items-center gap-1.5"
              @click="showMacBox = !showMacBox"
              title="为 GAN Gen2 / MoYu MY3 填入蓝牙 MAC 地址以派生 AES 密钥"
            >
              <SlidersHorizontal class="w-3.5 h-3.5" />
              {{ t('smart.macKey') }}
            </button>

            <button
              type="button"
              data-testid="smartcube-ai-chat-btn"
              class="h-8 px-2.5 rounded-lg border text-[12px] font-semibold inline-flex items-center gap-1.5 transition-colors hover:opacity-90"
              style="border-color: color-mix(in srgb, var(--accent) 40%, var(--border-subtle)); background: var(--accent-soft); color: var(--accent)"
              @click="aiAssistant.openModal()"
            >
              <MessageCircle class="w-3.5 h-3.5" />
              {{ isEn ? 'AI Chat' : 'AI 对话' }}
            </button>

            <button
              type="button"
              data-testid="toggle-guide-btn"
              class="h-8 px-2.5 rounded-lg border text-[12px] font-medium inline-flex items-center gap-1.5 transition-colors"
              :class="
                uiStore.smartCubeGuideOpen
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border-subtle)] bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              "
              @click="uiStore.smartCubeGuideOpen ? uiStore.closeSmartCubeGuide() : uiStore.openSmartCubeGuide()"
            >
              <BookOpen class="w-3.5 h-3.5" />
              {{ t('smart.guide') }}
            </button>

            <button
              v-if="smartStore.isConnected"
              type="button"
              class="h-8 px-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[12px] font-medium inline-flex items-center gap-1.5 hover:bg-rose-500/15"
              @click="smartStore.disconnect()"
            >
              <WifiOff class="w-3.5 h-3.5" />
              {{ t('smart.disconnect') }}
            </button>
          </div>
        </div>

        <!-- Protocol Strip + Optional MAC Input -->
        <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="shrink-0 whitespace-nowrap text-[11px] font-medium text-[var(--text-muted)] mr-0.5">支持协议：</span>
            <span
              v-for="prof in SMART_CUBE_PROFILES"
              :key="prof.id"
              class="shrink-0 whitespace-nowrap text-[11px] px-2 py-0.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]"
              :title="prof.notes"
            >
              {{ prof.shortLabel }}
              <span v-if="prof.supportsGyro" class="text-[10px] text-[var(--accent)] ml-0.5">· 陀螺仪</span>
            </span>
          </div>

          <div v-if="showMacBox" class="flex items-center gap-2">
            <label class="text-[11px] text-[var(--text-muted)]" for="smartcube-mac-input">设备 MAC：</label>
            <input
              id="smartcube-mac-input"
              v-model="macHint"
              type="text"
              placeholder="如 AA:BB:CC:DD:EE:FF"
              class="h-7 w-44 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11px] font-mono text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>
        </div>

        <!-- Prominent Bluetooth OFF / Error Banner -->
        <div
          v-if="smartStore.errorMessage"
          data-testid="smartcube-error-banner"
          role="alert"
          class="flex flex-wrap items-center justify-between gap-2 text-[12px] text-amber-800 dark:text-amber-200 bg-amber-500/15 border border-amber-500/40 rounded-xl px-3.5 py-2.5"
        >
          <div class="flex items-start gap-2 min-w-0">
            <AlertTriangle class="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
            <span class="leading-relaxed">{{ smartStore.errorMessage }}</span>
          </div>
          <button
            v-if="!isAndroidTouchMode"
            type="button"
            class="shrink-0 text-[11px] font-mono px-2.5 py-1 rounded-lg border border-amber-500/40 bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent)] inline-flex items-center gap-1"
            @click="copyText('rfkill unblock bluetooth && bluetoothctl power on', '蓝牙开启命令')"
          >
            <Copy class="w-3 h-3" />
            {{ isEn ? 'Copy Bluetooth Command' : '复制开启蓝牙命令' }}
          </button>
        </div>

        <div
          v-if="smartStore.statusNotice"
          class="flex items-start gap-2 text-[12px] text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-3.5 py-2"
        >
          <CheckCircle2 class="w-4 h-4 shrink-0 mt-0.5 text-emerald-500" />
          <span class="leading-relaxed">{{ smartStore.statusNotice }}</span>
        </div>
      </header>

      <!-- MAIN WORKSPACE: Big 3D Posture Stage (Left / Top Hero) + Unified 3-Tab Studio Panel (Right / Middle) -->
      <div
        class="grid grid-cols-1 xl:grid-cols-[minmax(0,1.35fr)_420px] items-start"
        :class="isNarrowPhone ? 'gap-5' : 'gap-4'"
      >
        <!-- LEFT COLUMN: Hero 3D Posture Stage + (Desktop-only) Compact 2D Net & Keypad -->
        <div class="flex flex-col min-w-0" :class="isNarrowPhone ? 'gap-5' : 'gap-3.5'">
          <!-- Hero 3D Real-Time Posture Stage -->
          <div
            class="overflow-hidden transition-shadow"
            :class="[
              isNarrowPhone
                ? 'rounded-[24px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-sm'
                : 'cb-pref-group',
              smartStore.stagePbFlash ? 'cb-pb-glow border-amber-400' : ''
            ]"
          >
            <!-- Desktop Stage Header Bar (Hidden on Narrow Phone so 3D Cube Breathes as a Clean Hardware Hero) -->
            <div
              v-if="!isNarrowPhone"
              class="px-4 py-2.5 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2"
            >
              <div class="flex items-center gap-2">
                <Camera class="w-4 h-4 text-[var(--accent)]" />
                <h2 class="text-[13.5px] font-semibold text-[var(--text-primary)]">{{ t('smart.stageTitle') }}</h2>
                <span
                  class="text-[11px] font-semibold px-2 py-0.5 rounded-full"
                  :class="
                    smartStore.isSolved
                      ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                      : 'bg-amber-500/12 text-amber-600 dark:text-amber-400'
                  "
                >
                  {{ smartStore.isSolved ? t('smart.solved') : t('smart.solving') }}
                </span>
                <span
                  v-if="smartStore.stagePbFlash"
                  data-testid="smartcube-pb-badge"
                  class="inline-flex items-center gap-1 rounded-full bg-amber-400/20 px-2.5 py-0.5 text-[11px] font-bold text-amber-500"
                >
                  <Sparkles class="h-3 w-3" />
                  <span>{{ smartStore.stagePbLabel }}</span>
                </span>
                <span
                  v-else-if="smartStore.smartCubeBestMs"
                  data-testid="smartcube-best-pill"
                  class="rounded-full bg-[var(--bg-surface-muted)] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-amber-500"
                >
                  PB {{ (smartStore.smartCubeBestMs / 1000).toFixed(2) }}s
                </span>
              </div>

              <div class="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="smartcube-maglev-xray-btn"
                  class="h-7 px-2.5 rounded-lg border text-[11px] font-medium transition-colors"
                  :class="
                    maglevXray
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-muted)]'
                  "
                  @click="maglevXray = !maglevXray"
                >
                  {{ isEn ? (maglevXray ? 'MagLev X-Ray: ON' : 'MagLev X-Ray') : maglevXray ? '透视内核：开' : '透视内核' }}
                </button>
                <button
                  type="button"
                  class="h-7 px-2.5 rounded-lg border text-[11px] font-medium transition-colors"
                  :class="
                    smartStore.gyroEnabled
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-muted)]'
                  "
                  @click="smartStore.gyroEnabled = !smartStore.gyroEnabled"
                >
                  {{ t('smart.gyro') }}: {{ smartStore.gyroEnabled ? (isEn ? 'ON' : '开') : (isEn ? 'OFF' : '关') }}
                </button>
                <button
                  type="button"
                  class="h-7 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] text-[11px] font-medium inline-flex items-center gap-1 hover:border-[var(--accent)]"
                  @click="handleCalibrateCenter"
                >
                  <Compass class="w-3.5 h-3.5" />
                  {{ t('smart.calibrate') }}
                </button>
                <button
                  type="button"
                  class="h-7 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] text-[11px] font-medium inline-flex items-center gap-1 hover:border-[var(--accent)]"
                  @click="smartStore.resetCubeToSolved()"
                >
                  <RotateCcw class="w-3.5 h-3.5" />
                  {{ t('common.reset') }}
                </button>
              </div>
            </div>

            <!-- Interactive 3D Canvas Stage (Spacious Hero Focal Point) -->
            <div
              class="relative touch-none bg-[var(--bg-canvas)] select-none"
              :class="isNarrowPhone ? 'h-[296px]' : 'h-[340px] sm:h-[425px] lg:h-[465px]'"
              :style="
                isNarrowPhone
                  ? {
                      touchAction: 'none',
                      overscrollBehavior: 'contain',
                      backgroundImage:
                        'radial-gradient(circle at 50% 44%, color-mix(in srgb, var(--accent) 11%, transparent), transparent 66%)'
                    }
                  : { touchAction: 'none', overscrollBehavior: 'contain' }
              "
            >
              <canvas
                ref="canvasRef"
                data-testid="smartcube-3d-canvas"
                class="w-full h-full block touch-none cursor-grab active:cursor-grabbing"
                style="touch-action: none"
                @pointerdown="handlePointerDown"
                @pointermove="handlePointerMove"
                @pointerup="handlePointerUp"
                @pointercancel="handlePointerUp"
                @wheel="handleWheel"
                @dblclick="handleCalibrateCenter"
              />

              <!-- Mobile Top-Left Quiet State Pill (Replaces Cramped Header Bar) -->
              <div
                v-if="isNarrowPhone"
                class="pointer-events-none absolute top-3.5 left-3.5 flex items-center gap-1.5"
              >
                <span
                  class="text-[11px] font-semibold px-2.5 py-1 rounded-full border backdrop-blur-md"
                  :class="
                    smartStore.isSolved
                      ? 'border-emerald-500/30 bg-[var(--bg-surface)]/85 text-emerald-600 dark:text-emerald-400'
                      : 'border-amber-500/30 bg-[var(--bg-surface)]/85 text-amber-600 dark:text-amber-400'
                  "
                >
                  {{ smartStore.isSolved ? t('smart.solved') : t('smart.solving') }}
                </span>
                <span
                  v-if="smartStore.stagePbFlash"
                  data-testid="smartcube-pb-badge"
                  class="inline-flex items-center gap-1 rounded-full bg-amber-400/20 px-2.5 py-1 text-[11px] font-bold text-amber-500 backdrop-blur-md"
                >
                  <Sparkles class="h-3 w-3" />
                  <span>{{ smartStore.stagePbLabel }}</span>
                </span>
                <span
                  v-else-if="smartStore.smartCubeBestMs"
                  data-testid="smartcube-best-pill"
                  class="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)]/85 px-2.5 py-1 font-mono text-[11px] font-semibold text-amber-500 backdrop-blur-md"
                >
                  PB {{ (smartStore.smartCubeBestMs / 1000).toFixed(2) }}s
                </span>
              </div>

              <!-- Desktop Top-Left Live Gyro & Latency HUD -->
              <div v-else class="pointer-events-none absolute top-3 left-3 flex flex-col gap-1.5">
                <div class="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] font-mono text-[var(--text-secondary)]">
                  <span>Yaw {{ deg(smartStore.calibratedGyro.yaw) }}</span>
                  <span class="opacity-40">|</span>
                  <span>Pitch {{ deg(smartStore.calibratedGyro.pitch) }}</span>
                  <span class="opacity-40">|</span>
                  <span>Roll {{ deg(smartStore.calibratedGyro.roll) }}</span>
                </div>
                <div
                  v-if="smartStore.latencyMetrics.sampleCount > 0"
                  class="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg border border-emerald-500/30 bg-[var(--bg-surface)] text-[11px] font-mono text-emerald-600 dark:text-emerald-400 w-fit"
                >
                  <Activity class="w-3 h-3" />
                  <span v-if="smartStore.latencyMetrics.currentMs !== null">
                    延迟 {{ smartStore.latencyMetrics.currentMs }} ms（均 {{ smartStore.latencyMetrics.avgMs }} ms）
                  </span>
                  <span>{{ smartStore.latencyMetrics.sampleRateHz }} Hz</span>
                </div>
                <div
                  v-if="smartStore.isSimulating || smartStore.simElapsedMs > 0"
                  class="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[12px] font-mono font-bold text-[var(--text-primary)] w-fit"
                >
                  <span>{{ formatTimerMs(smartStore.simElapsedMs) }}s</span>
                  <span class="text-[11px] font-normal text-[var(--text-muted)]">
                    第 {{ Math.max(0, smartStore.activeSimMoveIndex + 1) }}/{{ solutionTokens.length }} 步
                  </span>
                </div>
              </div>

              <!-- Mobile Whisper-Quiet Bottom Telemetry Caption (Never Blocks the 3D Cube) -->
              <div
                v-if="isNarrowPhone"
                class="pointer-events-none absolute inset-x-3 bottom-3 flex items-center justify-center gap-2"
              >
                <div class="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 backdrop-blur-md text-[10.5px] font-mono text-[var(--text-muted)]">
                  <span>Y {{ deg(smartStore.calibratedGyro.yaw) }}</span>
                  <span class="opacity-35">·</span>
                  <span>P {{ deg(smartStore.calibratedGyro.pitch) }}</span>
                  <span class="opacity-35">·</span>
                  <span>R {{ deg(smartStore.calibratedGyro.roll) }}</span>
                  <template v-if="smartStore.latencyMetrics.sampleCount > 0">
                    <span class="opacity-35">·</span>
                    <span class="text-emerald-500">{{ smartStore.latencyMetrics.sampleRateHz }}Hz</span>
                  </template>
                </div>
              </div>

              <!-- Top-Right Last Move Badge -->
              <div
                v-if="smartStore.lastMoveToken"
                class="pointer-events-none absolute top-3.5 right-3.5 px-3 py-1 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] font-mono text-[15px] font-bold shadow-sm"
              >
                {{ smartStore.lastMoveToken }}
              </div>
            </div>

            <!-- MOBILE HARDWARE ACTION DOCK (1 Prominent 48px Primary CTA + 4 Balanced Tactile Controls) -->
            <div
              v-if="isNarrowPhone"
              data-testid="smartcube-mobile-dock"
              class="p-4 border-t border-[var(--border-subtle)] flex flex-col gap-3.5"
            >
              <!-- Row 1: Primary Bluetooth Connect CTA + Quiet MAC Key & Disconnect -->
              <div class="flex items-center gap-2.5">
                <button
                  type="button"
                  data-testid="connect-ble-cube-btn"
                  class="cb-btn-primary flex-1 h-12 px-4 rounded-2xl text-[14px] font-semibold inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
                  @click="handleConnectBluetoothCube"
                >
                  <Bluetooth class="w-4 h-4" aria-hidden="true" />
                  <span>{{ smartStore.isConnected ? (isEn ? 'Reconnect Cube' : '重新连接魔方') : t('smart.connectBle') }}</span>
                </button>

                <button
                  type="button"
                  :aria-label="t('smart.macKey')"
                  :title="t('smart.macKey')"
                  class="w-12 h-12 shrink-0 rounded-2xl border inline-flex items-center justify-center transition-colors active:scale-95"
                  :class="
                    showMacBox
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]'
                  "
                  @click="showMacBox = !showMacBox"
                >
                  <SlidersHorizontal class="w-[18px] h-[18px]" aria-hidden="true" />
                </button>

                <button
                  v-if="smartStore.isConnected"
                  type="button"
                  :aria-label="t('smart.disconnect')"
                  :title="t('smart.disconnect')"
                  class="w-12 h-12 shrink-0 rounded-2xl border border-rose-500/35 bg-rose-500/10 text-rose-500 inline-flex items-center justify-center transition-colors active:scale-95"
                  @click="smartStore.disconnect()"
                >
                  <WifiOff class="w-[18px] h-[18px]" aria-hidden="true" />
                </button>
              </div>

              <!-- Optional Collapsible MAC Address Key Input -->
              <div
                v-if="showMacBox"
                class="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 flex flex-col gap-1.5"
              >
                <label class="text-[11.5px] font-medium text-[var(--text-secondary)]" for="smartcube-mac-input">
                  {{ isEn ? 'Device MAC Address (for GAN Gen2 / MoYu AES)' : '设备 MAC 地址（GAN Gen2 / 魔域加密魔方选填）' }}
                </label>
                <input
                  id="smartcube-mac-input"
                  v-model="macHint"
                  type="text"
                  placeholder="AA:BB:CC:DD:EE:FF"
                  class="cb-selectable h-11 w-full px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[13px] font-mono text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>

              <!-- Row 2: 4 Balanced Hardware Controls (Equal Width, 40px Touch Height) -->
              <div class="grid grid-cols-4 gap-2">
                <button
                  type="button"
                  data-testid="smartcube-maglev-xray-btn"
                  class="h-10 rounded-xl border text-[11.5px] font-medium inline-flex items-center justify-center gap-1 transition-colors active:scale-95"
                  :class="
                    maglevXray
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]'
                  "
                  @click="maglevXray = !maglevXray"
                >
                  <Eye class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{{ isEn ? 'X-Ray' : '透视' }}</span>
                </button>

                <button
                  type="button"
                  class="h-10 rounded-xl border text-[11.5px] font-medium inline-flex items-center justify-center gap-1 transition-colors active:scale-95"
                  :class="
                    smartStore.gyroEnabled
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]'
                  "
                  @click="smartStore.gyroEnabled = !smartStore.gyroEnabled"
                >
                  <Activity class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{{ t('smart.gyro') }}</span>
                </button>

                <button
                  type="button"
                  class="h-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] text-[11.5px] font-medium inline-flex items-center justify-center gap-1 transition-colors active:scale-95"
                  @click="handleCalibrateCenter"
                >
                  <Compass class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{{ isEn ? 'Center' : '校准' }}</span>
                </button>

                <button
                  type="button"
                  class="h-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] text-[11.5px] font-medium inline-flex items-center justify-center gap-1 transition-colors active:scale-95"
                  @click="smartStore.resetCubeToSolved()"
                >
                  <RotateCcw class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{{ t('common.reset') }}</span>
                </button>
              </div>
            </div>
          </div>

          <!-- DESKTOP Bottom Strip: 54-Sticker 2D Net + Manual Step Keypad & Event Log (Mobile Moves This Into Collapsible Disclosure Below) -->
          <div v-if="!isNarrowPhone" class="grid grid-cols-1 md:grid-cols-[235px_minmax(0,1fr)] gap-3.5">
            <div class="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 flex flex-col items-center justify-center gap-1.5">
              <div class="w-full flex items-center justify-between">
                <span class="text-[12px] font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5">
                  <Layers class="w-3.5 h-3.5 text-[var(--accent)]" />
                  {{ t('smart.netTitle') }}
                </span>
                <span class="text-[10px] font-mono text-[var(--text-muted)]">{{ isEn ? 'Y-U · G-F · O-R' : '黄顶·绿前·橙右' }}</span>
              </div>
              <Cube2DNet :grid="smartStore.facesGrid" compact />
            </div>

            <div class="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 flex flex-col gap-2.5 min-w-0">
              <div class="flex items-center justify-between gap-2">
                <span class="text-[12px] font-semibold text-[var(--text-primary)]">{{ t('smart.keypadTitle') }}</span>
                <button
                  v-if="smartStore.recordedMoves.length > 0"
                  type="button"
                  class="text-[11px] font-medium text-[var(--accent)] hover:underline"
                  @click="smartStore.useRecordedMovesAsDraft(); activeRightTab = 'export'"
                >
                  {{ isEn ? 'Export synced moves →' : '去导出已同步步骤 →' }}
                </button>
              </div>

              <div class="grid grid-cols-6 gap-1.5">
                <button
                  v-for="mv in quickManualMoves"
                  :key="mv"
                  type="button"
                  class="h-7 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] font-mono text-[11.5px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors"
                  @click="smartStore.triggerManualMove(mv)"
                >
                  {{ mv }}
                </button>
              </div>

              <div class="flex-1 min-h-[66px] max-h-[86px] overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 font-mono text-[11px]">
                <div v-if="smartStore.moveLog.length === 0" class="text-[var(--text-muted)] py-1.5">
                  等待智能魔方转动事件（或点击上方手动步进按键测试）
                </div>
                <div
                  v-for="ev in smartStore.moveLog.slice(0, 16)"
                  :key="ev.seq"
                  class="flex items-center justify-between py-0.5 border-b border-[var(--border-subtle)]/40 last:border-0"
                >
                  <span class="text-[var(--text-primary)] font-bold">#{{ ev.seq }} {{ ev.move }}</span>
                  <span class="text-[var(--text-muted)]">{{ ev.source }} · {{ ev.timestamp }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- RIGHT COLUMN (Mobile: Second Clean Visual Island): Unified 3-Tab Studio Workbench -->
        <div
          class="overflow-hidden flex flex-col min-w-0"
          :class="
            isNarrowPhone
              ? 'rounded-[24px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-sm'
              : 'cb-pref-group'
          "
        >
          <!-- 3-Tab Segmented Header -->
          <div class="border-b border-[var(--border-subtle)]" :class="isNarrowPhone ? 'p-3' : 'p-2.5'">
            <div
              role="radiogroup"
              aria-orientation="horizontal"
              :aria-label="isEn ? 'Smart Cube Studio Panels' : '智能魔方工作台面板'"
              data-glass-host=""
              class="cb-segmented grid grid-cols-3 gap-0.5"
              style="--cb-segmented-inactive-color: var(--text-secondary)"
            >
              <GlassLens
                :value="activeRightTab"
                orientation="horizontal"
                :disabled="false"
              />
              <button
                type="button"
                role="radio"
                :aria-checked="activeRightTab === 'ai'"
                data-testid="studio-tab-ai"
                class="relative cursor-pointer select-none rounded-[9px] font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-all"
                :class="isNarrowPhone ? 'h-10 text-[12.5px]' : 'h-8 text-[11.5px]'"
                :style="activeRightTab === 'ai' ? { color: 'var(--accent)', fontWeight: 600 } : { color: 'var(--text-secondary)' }"
                @click="openAiTab"
              >
                <span
                  v-if="activeRightTab === 'ai'"
                  aria-hidden="true"
                  data-glass-highlight=""
                  class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-[9px]"
                />
                <Sparkles class="relative z-20 w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span class="relative z-20">{{ t('smart.tabAi') }}</span>
              </button>
              <button
                type="button"
                role="radio"
                :aria-checked="activeRightTab === 'export'"
                data-testid="studio-tab-export"
                class="relative cursor-pointer select-none rounded-[9px] font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-all"
                :class="isNarrowPhone ? 'h-10 text-[12.5px]' : 'h-8 text-[11.5px]'"
                :style="activeRightTab === 'export' ? { color: 'var(--accent)', fontWeight: 600 } : { color: 'var(--text-secondary)' }"
                @click="activeRightTab = 'export'"
              >
                <span
                  v-if="activeRightTab === 'export'"
                  aria-hidden="true"
                  data-glass-highlight=""
                  class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-[9px]"
                />
                <Film class="relative z-20 w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span class="relative z-20">{{ t('smart.tabExport') }}</span>
              </button>
              <button
                v-if="!isAndroidTouchMode"
                type="button"
                role="radio"
                :aria-checked="activeRightTab === 'phone'"
                data-testid="studio-tab-phone"
                class="relative cursor-pointer select-none rounded-[9px] font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-all"
                :class="isNarrowPhone ? 'h-10 text-[12.5px]' : 'h-8 text-[11.5px]'"
                :style="activeRightTab === 'phone' ? { color: 'var(--accent)', fontWeight: 600 } : { color: 'var(--text-secondary)' }"
                @click="activeRightTab = 'phone'"
              >
                <span
                  v-if="activeRightTab === 'phone'"
                  aria-hidden="true"
                  data-glass-highlight=""
                  class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-[9px]"
                />
                <Smartphone class="relative z-20 w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span class="relative z-20">{{ t('smart.tabPhone') }}</span>
                <span
                  v-if="smartStore.phoneBridgeInfo.running"
                  class="relative z-20 w-1.5 h-1.5 rounded-full bg-emerald-500"
                />
              </button>
              <button
                v-else
                type="button"
                role="radio"
                :aria-checked="activeRightTab === 'chat'"
                data-testid="studio-tab-chat"
                class="relative cursor-pointer select-none rounded-[9px] font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-all"
                :class="isNarrowPhone ? 'h-10 text-[12.5px]' : 'h-8 text-[11.5px]'"
                :style="activeRightTab === 'chat' ? { color: 'var(--accent)', fontWeight: 600 } : { color: 'var(--text-secondary)' }"
                @click="activeRightTab = 'chat'"
              >
                <span
                  v-if="activeRightTab === 'chat'"
                  aria-hidden="true"
                  data-glass-highlight=""
                  class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-[9px]"
                />
                <MessageCircle class="relative z-20 w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span class="relative z-20">{{ isEn ? 'AI Chat' : 'AI 助手' }}</span>
              </button>
            </div>
          </div>

          <!-- TAB 1: Clean AI Analysis Launcher & Gateway Config (Report Opens in Wide Modal) -->
          <div
            v-if="activeRightTab === 'ai'"
            data-testid="ai-analysis-panel"
            class="flex flex-col"
            :class="isNarrowPhone ? 'p-4 gap-4' : 'p-4 gap-3 max-h-[680px] overflow-y-auto cb-scroll'"
          >
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2 min-w-0">
                <Sparkles class="w-4 h-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
                <h2 class="text-[14px] font-semibold text-[var(--text-primary)] truncate">{{ t('ai.panelTitle') }}</h2>
              </div>
              <button
                type="button"
                data-testid="toggle-ai-config-btn"
                class="rounded-xl border font-medium inline-flex items-center gap-1.5 transition-colors shrink-0"
                :class="[
                  isNarrowPhone ? 'h-9 px-3 text-[12px]' : 'h-7 px-2.5 text-[11px]',
                  showAiConfigDrawer
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)] hover:border-[var(--accent)]'
                ]"
                @click="showAiConfigDrawer = !showAiConfigDrawer"
              >
                <SlidersHorizontal class="w-3.5 h-3.5" aria-hidden="true" />
                {{ showAiConfigDrawer ? t('ai.hideConfig') : t('ai.modelConfig') }}
              </button>
            </div>

            <!-- Current API Readiness Status Card -->
            <div
              v-if="smartStore.isAiConfigured"
              class="rounded-2xl border border-emerald-500/30 bg-emerald-500/8 px-3.5 py-3 flex flex-col gap-1 text-[12px]"
            >
              <div class="flex items-center justify-between gap-2">
                <span class="font-semibold text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1.5">
                  <CheckCircle2 class="w-4 h-4" aria-hidden="true" />{{ t('ai.ready') }}
                </span>
                <span class="text-[11px] font-mono text-[var(--text-secondary)]">
                  {{ thinkingDepthLabel }}
                </span>
              </div>
              <div class="text-[12px] font-mono text-[var(--text-primary)] truncate">
                {{ smartStore.aiConfig.model }}
              </div>
            </div>

            <!-- Unconfigured API Notice (No Local Offline Fallback) -->
            <div
              v-else
              data-testid="ai-unconfigured-notice"
              class="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-3.5 flex items-start gap-2.5 text-[12px] text-amber-800 dark:text-amber-200 leading-relaxed"
            >
              <AlertTriangle class="w-4 h-4 shrink-0 mt-0.5 text-amber-500" aria-hidden="true" />
              <div>
                <div class="font-semibold">{{ t('ai.unconfiguredTitle') }}</div>
                <p class="text-[11.5px] mt-1 opacity-90">
                  {{ t('ai.unconfiguredDesc') }}
                </p>
              </div>
            </div>

            <!-- Error Banner if Request / Validation Failed -->
            <div
              v-if="smartStore.aiError"
              data-testid="ai-error-banner"
              class="rounded-2xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-[12px] text-rose-600 dark:text-rose-400 leading-relaxed"
            >
              {{ smartStore.aiError }}
            </div>

            <!-- Current Solve Draft Info + Manual Input Toggle + Thinking Depth Selector + Launch Buttons -->
            <div
              class="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex flex-col"
              :class="isNarrowPhone ? 'p-4 gap-3.5' : 'p-3 gap-2'"
            >
              <div class="flex items-center justify-between gap-2">
                <span class="text-[11.5px] font-medium text-[var(--text-muted)]">{{ isEn ? 'Current Solve Draft' : '待分析复原素材' }}</span>
                <button
                  type="button"
                  data-testid="toggle-manual-solve-btn"
                  class="inline-flex cursor-pointer items-center gap-1 rounded-lg border font-medium transition-colors hover:border-[var(--accent)]"
                  :class="isNarrowPhone ? 'h-8 px-2.5 text-[11.5px]' : 'px-2 py-0.5 text-[10.5px]'"
                  style="border-color: var(--border-subtle); background: var(--bg-surface); color: var(--text-secondary)"
                  @click="showManualSolveEditor = !showManualSolveEditor"
                >
                  <Edit3 class="h-3 w-3" aria-hidden="true" />
                  <span>{{ showManualSolveEditor ? (isEn ? 'Close' : '收起') : (isEn ? 'Paste Solve' : '手动录入步骤') }}</span>
                </button>
              </div>
              <div class="space-y-1">
                <div class="text-[13.5px] font-semibold text-[var(--text-primary)] truncate">
                  {{ smartStore.draftTitle || (isEn ? 'No solve loaded yet' : '暂无复原素材') }}
                </div>
                <div v-if="solutionTokens.length > 0" class="text-[11.5px] font-mono text-[var(--text-secondary)]">
                  {{ solutionTokens.length }} {{ isEn ? 'moves' : '步' }} · {{ (smartStore.draftDurationMs / 1000).toFixed(2) }}s · {{ draftTps }} TPS
                </div>
                <div v-else class="text-[12px] leading-relaxed text-[var(--text-muted)]">
                  {{ isEn ? 'Connect your smart cube, or tap "Paste Solve" above to enter moves manually.' : '连接蓝牙魔方完成复原，或点击上方「手动录入步骤」直接粘贴公式。' }}
                </div>
              </div>

              <!-- Collapsible Manual Solve Input Box -->
              <div
                v-if="showManualSolveEditor"
                data-testid="manual-solve-editor"
                class="space-y-3 rounded-xl border p-3"
                style="border-color: var(--border-subtle); background: var(--bg-surface)"
              >
                <div>
                  <label class="text-[11px] font-medium text-[var(--text-muted)]">
                    {{ isEn ? 'Scramble (optional)' : '打乱公式（选填）' }}
                  </label>
                  <input
                    v-model="manualScrambleInput"
                    type="text"
                    placeholder="如 R U2 F' D L2 B..."
                    class="cb-selectable mt-1.5 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 font-mono text-[12px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    :class="isNarrowPhone ? 'h-10' : 'h-8'"
                  />
                </div>
                <div>
                  <label class="text-[11px] font-medium text-[var(--text-muted)]">
                    {{ isEn ? 'Solution Moves (required)' : '还原步骤（必填，空格分隔）' }}
                  </label>
                  <textarea
                    v-model="manualSolutionInput"
                    rows="2"
                    placeholder="如 R U R' U' F' U F R U2 R'..."
                    class="cb-selectable mt-1.5 w-full resize-none rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-[12px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
                <div class="flex items-center gap-2">
                  <div class="flex items-center gap-1.5">
                    <label class="text-[11px] text-[var(--text-muted)]">{{ isEn ? 'Time (s)' : '用时(秒)' }}</label>
                    <input
                      v-model="manualSecondsInput"
                      type="number"
                      inputmode="decimal"
                      step="0.01"
                      min="0.5"
                      class="cb-selectable w-20 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 font-mono text-[12px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                      :class="isNarrowPhone ? 'h-9' : 'h-7'"
                    />
                  </div>
                  <button
                    type="button"
                    data-testid="apply-manual-solve-btn"
                    class="ml-auto cursor-pointer rounded-xl px-4 text-[12px] font-semibold hover:opacity-90"
                    :class="isNarrowPhone ? 'h-9' : 'h-7'"
                    style="background: var(--accent); color: var(--accent-fg)"
                    @click="applyManualSolveDraft"
                  >
                    {{ isEn ? 'Load Solve' : '载入素材' }}
                  </button>
                </div>
              </div>

              <!-- Quick Thinking Effort Selector -->
              <div
                role="radiogroup"
                aria-orientation="horizontal"
                :aria-label="isEn ? 'Thinking Depth' : '模型思考深度'"
                data-glass-host=""
                class="relative grid gap-1 rounded-xl border p-1"
                :class="quickThinkingGridClass"
                style="background: var(--bg-surface); border-color: var(--border-subtle); --cb-segmented-inactive-color: var(--text-secondary)"
              >
                <GlassLens
                  :value="effectiveSpeedDepth"
                  orientation="grid"
                  :drag-select="true"
                  :touch-hold-ms="160"
                  :layout-key="quickThinkingOptions.map((o) => o.id).join(',')"
                />
                <button
                  v-for="spd in quickThinkingOptions"
                  :key="spd.id"
                  type="button"
                  role="radio"
                  :aria-checked="effectiveSpeedDepth === spd.id"
                  :data-testid="`ai-quick-speed-${spd.id}`"
                  class="relative cursor-pointer select-none rounded-lg font-mono font-medium transition-colors"
                  :class="isNarrowPhone ? 'h-9 text-[11.5px]' : 'h-7 text-[11px]'"
                  :style="{
                    color: effectiveSpeedDepth === spd.id ? 'var(--accent)' : 'var(--text-secondary)',
                    fontWeight: effectiveSpeedDepth === spd.id ? 600 : 500
                  }"
                  @click="quickSpeedDepth = spd.id"
                >
                  <span
                    v-if="effectiveSpeedDepth === spd.id"
                    aria-hidden="true"
                    data-glass-highlight=""
                    class="cb-glass-color-active pointer-events-none absolute inset-0 rounded-lg"
                    style="background: var(--accent-soft)"
                  />
                  <span class="relative z-20 truncate">{{ spd.label }}</span>
                </button>
              </div>

              <button
                type="button"
                data-testid="run-ai-analysis-btn"
                class="w-full px-4 bg-[var(--accent)] text-[var(--accent-fg)] font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90 active:scale-[0.98] transition-transform"
                :class="isNarrowPhone ? 'h-12 rounded-2xl text-[14px]' : 'mt-0.5 h-10 rounded-xl text-[13px]'"
                @click="smartStore.aiAnalyzing ? (smartStore.aiModalOpen = true) : handleRunAiAnalysis(false)"
              >
                <Sparkles class="w-4 h-4" aria-hidden="true" />
                {{ smartStore.aiAnalyzing ? t('ai.analyzingBtn') : t('ai.startBtn') }}
              </button>

              <button
                v-if="smartStore.aiReport && !smartStore.aiAnalyzing"
                type="button"
                data-testid="open-ai-report-modal-btn"
                class="w-full px-3 border border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent)] font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-90"
                :class="isNarrowPhone ? 'h-11 rounded-2xl text-[13px]' : 'h-9 rounded-xl text-[12px]'"
                @click="smartStore.aiModalOpen = true"
              >
                <span>{{ t('ai.openLastModal') }}</span>
                <ArrowRight class="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            <!-- L1-L3 Overview: Scannable 3-Chip Strip on Mobile, Full Legend on Desktop -->
            <div v-if="isNarrowPhone" class="grid grid-cols-3 gap-2 text-center">
              <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-2 py-2.5">
                <div class="text-[11px] font-bold text-[var(--accent)]">L1</div>
                <div class="mt-0.5 text-[11px] text-[var(--text-secondary)]">{{ isEn ? 'Phases & Pauses' : '阶段与停顿' }}</div>
              </div>
              <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-2 py-2.5">
                <div class="text-[11px] font-bold text-[var(--accent)]">L2</div>
                <div class="mt-0.5 text-[11px] text-[var(--text-secondary)]">{{ isEn ? 'Fluency & TPS' : '手法与失误' }}</div>
              </div>
              <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-2 py-2.5">
                <div class="text-[11px] font-bold text-[var(--accent)]">L3</div>
                <div class="mt-0.5 text-[11px] text-[var(--text-secondary)]">{{ isEn ? 'Drills & Plan' : '优化与练习' }}</div>
              </div>
            </div>
            <div v-else class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-3 text-[11px] text-[var(--text-secondary)] space-y-1">
              <template v-if="isEn">
                <div><strong>L1 Phases & Pauses:</strong> Color-neutral Cross/F2L/OLL/PLL split & pause detection</div>
                <div><strong>L2 Fluency & Mistakes:</strong> Fluency score, net TPS, backtracks, unmerged turns & rotations</div>
                <div><strong>L3 Coaching & Drills:</strong> Alternative solutions & direct drill links into Library</div>
              </template>
              <template v-else>
                <div><strong>L1 过程与停顿：</strong>全色系拆解 Cross/F2L/OLL/PLL 时长及观察停顿</div>
                <div><strong>L2 手法与失误：</strong>评估手法连贯度、净手速、回退/未合并错误与换手</div>
                <div><strong>L3 总结与优化：</strong>大模型输出替代优化解法与直达公式库训练计划</div>
              </template>
            </div>

            <!-- Inline External LLM Config Card -->
            <AiModelConfigCard v-if="showAiConfigDrawer" compact @saved="showAiConfigDrawer = false" />
          </div>

          <!-- TAB 2: Offline HD Solve Video Export Studio -->
          <div
            v-else-if="activeRightTab === 'export'"
            data-testid="video-export-panel"
            class="p-4 flex flex-col"
            :class="isNarrowPhone ? 'gap-4' : 'gap-3.5'"
          >
            <div class="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
              <div class="text-[11px] text-[var(--text-muted)]">{{ isEn ? 'Export Draft' : '当前导出素材' }}</div>
              <div class="text-[13.5px] font-semibold text-[var(--text-primary)] mt-1 truncate">
                {{ smartStore.draftTitle || (isEn ? 'No solve loaded yet' : '暂无复原素材') }}
              </div>
              <div class="text-[11.5px] font-mono text-[var(--text-secondary)] mt-1">
                {{ solutionTokens.length }} {{ isEn ? 'moves' : '步' }} · {{ (smartStore.draftDurationMs / 1000).toFixed(2) }}s · {{ draftTps }} TPS
              </div>
            </div>

            <!-- Aspect Ratio -->
            <div class="flex flex-col gap-2">
              <span class="text-[12px] font-medium text-[var(--text-secondary)]">
                {{ isEn ? 'Aspect Ratio (with scramble & moves)' : '视频画幅（底部附带打乱与步骤）' }}
              </span>
              <div
                role="radiogroup"
                aria-orientation="horizontal"
                aria-label="视频画幅"
                data-glass-host=""
                class="grid grid-cols-2 gap-2"
                style="--cb-segmented-inactive-color: var(--text-secondary)"
              >
                <GlassLens
                  :value="videoAspect"
                  orientation="horizontal"
                  :disabled="false"
                />
                <button
                  type="button"
                  role="radio"
                  :aria-checked="videoAspect === 'landscape'"
                  class="relative cursor-pointer select-none rounded-xl border transition-colors flex flex-col items-center justify-center"
                  :class="isNarrowPhone ? 'h-14 px-2' : 'h-9 px-2'"
                  :style="
                    videoAspect === 'landscape'
                      ? { background: 'transparent', borderColor: 'var(--border-subtle)', color: 'var(--accent)', fontWeight: 600 }
                      : { background: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }
                  "
                  @click="videoAspect = 'landscape'"
                >
                  <span
                    v-if="videoAspect === 'landscape'"
                    aria-hidden="true"
                    data-glass-highlight=""
                    class="cb-glass-color-active pointer-events-none absolute inset-0 rounded-xl"
                    style="background: var(--accent-soft)"
                  />
                  <template v-if="isNarrowPhone">
                    <span class="relative z-20 text-[13px] font-semibold">横屏 16:9</span>
                    <span class="relative z-20 text-[10.5px] font-mono opacity-75">1280 × 720</span>
                  </template>
                  <span v-else class="relative z-20 text-[12px]">横屏 16:9（1280×720）</span>
                </button>
                <button
                  type="button"
                  role="radio"
                  :aria-checked="videoAspect === 'portrait'"
                  class="relative cursor-pointer select-none rounded-xl border transition-colors flex flex-col items-center justify-center"
                  :class="isNarrowPhone ? 'h-14 px-2' : 'h-9 px-2'"
                  :style="
                    videoAspect === 'portrait'
                      ? { background: 'transparent', borderColor: 'var(--border-subtle)', color: 'var(--accent)', fontWeight: 600 }
                      : { background: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }
                  "
                  @click="videoAspect = 'portrait'"
                >
                  <span
                    v-if="videoAspect === 'portrait'"
                    aria-hidden="true"
                    data-glass-highlight=""
                    class="cb-glass-color-active pointer-events-none absolute inset-0 rounded-xl"
                    style="background: var(--accent-soft)"
                  />
                  <template v-if="isNarrowPhone">
                    <span class="relative z-20 text-[13px] font-semibold">竖屏 9:16</span>
                    <span class="relative z-20 text-[10.5px] font-mono opacity-75">720 × 1280</span>
                  </template>
                  <span v-else class="relative z-20 text-[12px]">竖屏 9:16（720×1280）</span>
                </button>
              </div>
            </div>

            <!-- Speed + Theme (Stacked Cleanly on Mobile, Side-by-Side on Tablet/Desktop) -->
            <div class="grid gap-3.5" :class="isNarrowPhone ? 'grid-cols-1' : 'grid-cols-2 gap-2.5'">
              <div class="flex flex-col gap-2">
                <span class="text-[12px] font-medium text-[var(--text-secondary)]">{{ isEn ? 'Video Speed' : '播放倍速' }}</span>
                <div
                  role="radiogroup"
                  aria-orientation="horizontal"
                  :aria-label="isEn ? 'Video Speed' : '视频播放倍速'"
                  data-glass-host=""
                  class="grid grid-cols-4 gap-1.5"
                  style="--cb-segmented-inactive-color: var(--text-secondary)"
                >
                  <GlassLens
                    :value="videoSpeed"
                    orientation="horizontal"
                    :disabled="false"
                  />
                  <button
                    v-for="spd in [0.5, 1, 1.5, 2]"
                    :key="spd"
                    type="button"
                    role="radio"
                    :aria-checked="videoSpeed === spd"
                    class="relative cursor-pointer select-none rounded-xl border font-mono font-medium transition-colors"
                    :class="isNarrowPhone ? 'h-10 text-[12.5px]' : 'h-8 text-[11.5px]'"
                    :style="
                      videoSpeed === spd
                        ? { background: 'transparent', borderColor: 'var(--border-subtle)', color: 'var(--accent)', fontWeight: 700 }
                        : { background: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }
                    "
                    @click="videoSpeed = spd"
                  >
                    <span
                      v-if="videoSpeed === spd"
                      aria-hidden="true"
                      data-glass-highlight=""
                      class="cb-glass-color-active pointer-events-none absolute inset-0 rounded-xl"
                      style="background: var(--accent-soft)"
                    />
                    <span class="relative z-20">{{ spd }}×</span>
                  </button>
                </div>
              </div>

              <div class="flex flex-col gap-2">
                <span class="text-[12px] font-medium text-[var(--text-secondary)]">{{ isEn ? 'Video Theme' : '视频配色' }}</span>
                <div class="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    class="rounded-xl border font-medium transition-colors"
                    :class="[
                      isNarrowPhone ? 'h-10 text-[12.5px]' : 'h-8 text-[11.5px]',
                      videoTheme === 'dark'
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
                    ]"
                    @click="videoTheme = 'dark'"
                  >
                    {{ isEn ? 'Dark' : '深色' }}
                  </button>
                  <button
                    type="button"
                    class="rounded-xl border font-medium transition-colors"
                    :class="[
                      isNarrowPhone ? 'h-10 text-[12.5px]' : 'h-8 text-[11.5px]',
                      videoTheme === 'light'
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
                    ]"
                    @click="videoTheme = 'light'"
                  >
                    {{ isEn ? 'Light' : '浅色' }}
                  </button>
                </div>
              </div>
            </div>

            <div class="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                class="flex-1 px-4 bg-[var(--accent)] text-[var(--accent-fg)] font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-60 active:scale-[0.98] transition-transform"
                :class="isNarrowPhone ? 'h-12 rounded-2xl text-[14px]' : 'h-10 rounded-xl text-[13px]'"
                :disabled="isExporting"
                @click="handleExportVideo"
              >
                <Download class="w-4 h-4" aria-hidden="true" />
                {{ isExporting ? `正在离线渲染 ${exportProgress}%...` : isNarrowPhone ? '导出 MP4 复原视频' : '导出 MP4 复原视频（含打乱与步骤）' }}
              </button>
              <button
                v-if="isExporting"
                type="button"
                class="px-3.5 border border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[12.5px] font-medium"
                :class="isNarrowPhone ? 'h-12 rounded-2xl' : 'h-10 rounded-xl'"
                @click="handleCancelExport"
              >
                取消
              </button>
            </div>

            <div v-if="isExporting" class="w-full h-2 rounded-full bg-[var(--bg-surface-muted)] overflow-hidden">
              <div
                class="h-full bg-[var(--accent)] transition-[width] duration-150"
                :style="{ width: `${exportProgress}%` }"
              />
            </div>

            <p v-if="exportStatusText" class="text-[12px] text-[var(--text-secondary)] leading-relaxed break-all">
              {{ exportStatusText }}
            </p>

            <div v-if="previewVideoUrl" class="flex flex-col gap-2 pt-3 border-t border-[var(--border-subtle)]">
              <div class="flex items-center justify-between text-[11.5px] text-[var(--text-muted)]">
                <span class="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-semibold">
                  <CheckCircle2 class="w-3.5 h-3.5" aria-hidden="true" />
                  成片本地预览
                </span>
                <span class="font-mono">{{ previewVideoMeta }}</span>
              </div>
              <video
                :src="previewVideoUrl"
                controls
                playsinline
                class="w-full max-h-[240px] rounded-2xl border border-[var(--border-subtle)] bg-black"
              />
            </div>
          </div>

          <!-- TAB 3 (Android): AI Chat & Autonomous Formula Assistant Launcher -->
          <div v-else-if="activeRightTab === 'chat'" data-testid="android-ai-chat-panel" class="p-4 flex flex-col gap-4">
            <div class="flex items-center gap-3">
              <div class="w-10 h-10 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
                <MessageCircle class="w-5 h-5" aria-hidden="true" />
              </div>
              <div class="min-w-0">
                <h2 class="text-[14.5px] font-semibold text-[var(--text-primary)]">
                  {{ isEn ? 'AI Cubing Assistant' : 'AI 魔方对话与公式库助手' }}
                </h2>
                <p class="text-[11.5px] text-[var(--text-muted)] mt-0.5">
                  {{ isEn ? 'Switch models, adjust thinking depth & manage formulas' : '随时切换模型与思考深度，自由增删改公式库' }}
                </p>
              </div>
            </div>
            <button
              type="button"
              class="w-full h-12 px-4 rounded-2xl bg-[var(--accent)] text-[var(--accent-fg)] text-[14px] font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90 active:scale-[0.98] transition-transform"
              @click="aiAssistant.openModal()"
            >
              <Sparkles class="w-4 h-4" aria-hidden="true" />
              <span>{{ isEn ? 'Open AI Assistant' : '打开 AI 对话助手' }}</span>
            </button>
          </div>

          <!-- TAB 3 (Linux Desktop): Phone Web Gyroscope & Latency Testbench (with Offline QR Code) -->
          <div v-else data-testid="phone-test-panel" class="p-4 flex flex-col gap-3.5">
            <div class="flex flex-col gap-2">
              <div class="flex items-center justify-between gap-2">
                <h2 class="text-[13.5px] font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5">
                  <QrCode class="w-4 h-4 text-[var(--accent)]" />
                  手机扫码测陀螺仪与延迟
                </h2>
                <button
                  v-if="smartStore.latencyMetrics.sampleCount > 0"
                  type="button"
                  class="text-[11px] text-[var(--text-muted)] hover:text-[var(--accent)]"
                  @click="smartStore.resetLatencyStats()"
                >
                  清零统计
                </button>
              </div>
              <p class="text-[11.5px] text-[var(--text-muted)] leading-relaxed">
                免装 App，手机浏览器扫码即可用真机硬件陀螺仪实时旋转左侧 3D 魔方，并实测毫秒级往返延迟与刷新率。
              </p>

              <button
                type="button"
                data-testid="toggle-phone-bridge-btn"
                class="w-full h-10 px-4 rounded-xl text-[13px] font-semibold inline-flex items-center justify-center gap-2 transition-opacity hover:opacity-90"
                :class="
                  smartStore.phoneBridgeInfo.running
                    ? 'bg-rose-600 text-white'
                    : 'bg-[var(--accent)] text-[var(--accent-fg)]'
                "
                @click="handleTogglePhoneBridge"
              >
                <Wifi class="w-4 h-4" />
                {{ smartStore.phoneBridgeInfo.running ? '停止手机陀螺仪通道' : '开启手机陀螺仪通道（生成二维码）' }}
              </button>
            </div>

            <!-- Offline QR Code + URL Card -->
            <div
              v-if="smartStore.phoneBridgeInfo.running && activePhoneUrl"
              data-testid="phone-qr-card"
              class="rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] p-3.5 flex flex-col items-center gap-2.5"
            >
              <div class="bg-white p-2 rounded-xl shadow-sm border border-slate-200">
                <img
                  :src="activeQrDataUri"
                  alt="手机扫码直连陀螺仪测试二维码"
                  class="w-40 h-40 block"
                />
              </div>

              <div class="w-full flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5">
                <span class="font-mono text-[11.5px] text-[var(--text-primary)] truncate">{{ activePhoneUrl }}</span>
                <button
                  type="button"
                  class="shrink-0 text-[11px] font-semibold text-[var(--accent)] hover:underline inline-flex items-center gap-1"
                  @click="copyText(activePhoneUrl, '手机访问地址')"
                >
                  <Copy class="w-3 h-3" />复制
                </button>
              </div>

              <!-- Switch IP if multiple network interfaces exist -->
              <div v-if="smartStore.phoneBridgeInfo.urls.length > 1" class="w-full flex flex-wrap gap-1 justify-center">
                <button
                  v-for="(u, i) in smartStore.phoneBridgeInfo.urls"
                  :key="u"
                  type="button"
                  class="px-2 py-0.5 rounded text-[10.5px] font-mono border"
                  :class="
                    selectedUrlIndex === i
                      ? 'border-[var(--accent)] bg-[var(--bg-surface)] text-[var(--accent)] font-semibold'
                      : 'border-[var(--border-subtle)] text-[var(--text-muted)]'
                  "
                  @click="selectedUrlIndex = i"
                >
                  网卡 {{ i + 1 }}
                </button>
              </div>

              <p class="text-[11px] text-[var(--text-secondary)] text-center leading-relaxed">
                手机需与电脑在同一 Wi-Fi（或蓝牙网络共享）。首次访问点「高级 → 继续前往」放行本机证书，再点手机页面「开启手机陀螺仪同步」即可。
              </p>

              <div class="w-full text-[10.5px] text-[var(--text-muted)] flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--border-subtle)]">
                <span class="truncate font-mono">USB 最低延迟：{{ smartStore.phoneBridgeInfo.adbCommand }}</span>
                <button
                  type="button"
                  class="shrink-0 text-[var(--accent)] hover:underline"
                  @click="copyText(smartStore.phoneBridgeInfo.adbCommand, 'USB 转发命令')"
                >
                  复制
                </button>
              </div>
            </div>

            <!-- Real-Time Latency & Sampling Telemetry Grid -->
            <div data-testid="latency-monitor" class="grid grid-cols-2 gap-2">
              <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5">
                <div class="text-[11px] text-[var(--text-muted)]">当前延迟 (RTT)</div>
                <div class="font-mono text-[17px] font-bold text-[var(--accent)] mt-0.5">
                  {{ smartStore.latencyMetrics.currentMs !== null ? `${smartStore.latencyMetrics.currentMs} ms` : '-- ms' }}
                </div>
              </div>
              <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5">
                <div class="text-[11px] text-[var(--text-muted)]">采样频率</div>
                <div class="font-mono text-[17px] font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                  {{ smartStore.latencyMetrics.sampleRateHz }} Hz
                </div>
              </div>
              <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2">
                <div class="text-[10.5px] text-[var(--text-muted)]">平均 / 最小–最大</div>
                <div class="font-mono text-[12px] font-semibold text-[var(--text-primary)] mt-0.5">
                  {{
                    smartStore.latencyMetrics.avgMs !== null
                      ? `${smartStore.latencyMetrics.avgMs} ms (${smartStore.latencyMetrics.minMs}–${smartStore.latencyMetrics.maxMs})`
                      : '-- ms'
                  }}
                </div>
              </div>
              <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2">
                <div class="text-[10.5px] text-[var(--text-muted)]">延迟抖动 (Jitter)</div>
                <div class="font-mono text-[13px] font-bold text-[var(--text-primary)] mt-0.5">
                  {{ smartStore.latencyMetrics.jitterMs !== null ? `${smartStore.latencyMetrics.jitterMs} ms` : '-- ms' }}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- MOBILE PROGRESSIVE DISCLOSURE: 54-Sticker Net, Manual Step Keypad, Event Log & Protocols -->
      <section
        v-if="isNarrowPhone"
        data-testid="mobile-smartcube-debug-accordion"
        class="rounded-[22px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden"
      >
        <button
          type="button"
          data-testid="mobile-smartcube-debug-toggle"
          :aria-expanded="showMobileDebugTools"
          class="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors active:bg-[var(--bg-hover)]"
          @click="showMobileDebugTools = !showMobileDebugTools"
        >
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-9 h-9 rounded-xl bg-[var(--bg-surface-muted)] text-[var(--accent)] flex items-center justify-center shrink-0">
              <Layers class="w-4 h-4" aria-hidden="true" />
            </div>
            <div class="min-w-0">
              <div class="text-[13.5px] font-semibold text-[var(--text-primary)]">
                {{ isEn ? '2D Net & Manual Controls' : '展开态与手动调试' }}
              </div>
              <div class="text-[11.5px] text-[var(--text-muted)] truncate mt-0.5">
                {{
                  smartStore.moveLog.length > 0
                    ? isEn
                      ? `${smartStore.moveLog.length} move events · 54-sticker net & protocols`
                      : `已记录 ${smartStore.moveLog.length} 步 · 54 色网与支持协议`
                    : isEn
                      ? '54-sticker net, manual keypad & BLE protocols'
                      : '54 色展开态、手动步进按键与支持协议'
                }}
              </div>
            </div>
          </div>
          <ChevronDown
            class="w-4 h-4 shrink-0 text-[var(--text-muted)] transition-transform duration-200"
            :class="showMobileDebugTools ? 'rotate-180' : ''"
            aria-hidden="true"
          />
        </button>

        <div
          v-if="showMobileDebugTools"
          class="px-4 pb-4 pt-3.5 border-t border-[var(--border-subtle)] flex flex-col gap-4"
        >
          <!-- 54-Sticker 2D Net -->
          <div class="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 flex flex-col items-center gap-2">
            <div class="w-full flex items-center justify-between">
              <span class="text-[12px] font-semibold text-[var(--text-primary)]">{{ t('smart.netTitle') }}</span>
              <span class="text-[10.5px] font-mono text-[var(--text-muted)]">{{ isEn ? 'Y-U · G-F · O-R' : '黄顶·绿前·橙右' }}</span>
            </div>
            <Cube2DNet :grid="smartStore.facesGrid" compact />
          </div>

          <!-- Manual Step Keypad (4-Column 40px Comfortable Touch Grid) -->
          <div class="flex flex-col gap-2.5">
            <div class="flex items-center justify-between gap-2">
              <span class="text-[12px] font-semibold text-[var(--text-primary)]">{{ t('smart.keypadTitle') }}</span>
              <button
                v-if="smartStore.recordedMoves.length > 0"
                type="button"
                class="text-[11.5px] font-medium text-[var(--accent)]"
                @click="smartStore.useRecordedMovesAsDraft(); activeRightTab = 'export'"
              >
                {{ isEn ? 'Export moves →' : '导出已同步步骤 →' }}
              </button>
            </div>

            <div class="grid grid-cols-4 gap-2">
              <button
                v-for="mv in quickManualMoves"
                :key="mv"
                type="button"
                class="h-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] font-mono text-[13px] font-semibold text-[var(--text-primary)] active:border-[var(--accent)] active:text-[var(--accent)] transition-colors"
                @click="smartStore.triggerManualMove(mv)"
              >
                {{ mv }}
              </button>
            </div>

            <div class="min-h-[68px] max-h-[110px] overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-[11.5px]">
              <div v-if="smartStore.moveLog.length === 0" class="text-[var(--text-muted)] py-1.5">
                {{ isEn ? 'Waiting for smart cube turns or manual moves above' : '等待智能魔方转动事件（或点击上方按键测试）' }}
              </div>
              <div
                v-for="ev in smartStore.moveLog.slice(0, 16)"
                :key="ev.seq"
                class="flex items-center justify-between py-1 border-b border-[var(--border-subtle)]/40 last:border-0"
              >
                <span class="text-[var(--text-primary)] font-bold">#{{ ev.seq }} {{ ev.move }}</span>
                <span class="text-[var(--text-muted)]">{{ ev.source }} · {{ ev.timestamp }}</span>
              </div>
            </div>
          </div>

          <!-- Supported BLE Protocols -->
          <div class="flex flex-col gap-2 pt-1 border-t border-[var(--border-subtle)]">
            <span class="text-[11.5px] font-medium text-[var(--text-muted)]">{{ isEn ? 'Supported Protocols' : '支持蓝牙协议' }}</span>
            <div class="flex flex-wrap gap-1.5">
              <span
                v-for="prof in SMART_CUBE_PROFILES"
                :key="prof.id"
                class="text-[11px] px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]"
              >
                {{ prof.shortLabel }}
                <span v-if="prof.supportsGyro" class="text-[10px] text-[var(--accent)] ml-0.5">· 陀螺仪</span>
              </span>
            </div>
          </div>
        </div>
      </section>
    </div>

    <!-- Electron Linux In-App Smart Cube Bluetooth Device Picker Modal -->
    <div
      v-if="smartStore.blePickerVisible"
      class="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
    >
      <div class="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-xl flex flex-col gap-3">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-2">
            <Bluetooth class="w-4 h-4 text-[var(--accent)]" />
            <h3 class="text-[14px] font-semibold text-[var(--text-primary)]">选择附近的蓝牙智能魔方</h3>
          </div>
          <button
            type="button"
            class="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-surface-muted)]"
            @click="smartStore.cancelBleScan()"
          >
            <X class="w-4 h-4" />
          </button>
        </div>

        <p class="text-[12px] text-[var(--text-muted)]">
          {{ isAndroidTouchMode ? '请转动智能魔方唤醒蓝牙广播，保持魔方靠近手机。' : '请转动智能魔方唤醒蓝牙广播，保持魔方靠近电脑。' }}
        </p>

        <div class="max-h-60 overflow-y-auto flex flex-col gap-1.5">
          <div
            v-if="smartStore.discoveredBleDevices.length === 0"
            class="py-6 text-center text-[12px] text-[var(--text-muted)]"
          >
            {{ isAndroidTouchMode ? '正在通过 Android 原生 BLE 扫描智能魔方...' : '正在通过 BlueZ 扫描 BLE 设备...' }}
          </div>
          <button
            v-for="dev in smartStore.discoveredBleDevices"
            :key="dev.deviceId"
            type="button"
            class="w-full text-left px-3 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--accent)] flex items-center justify-between gap-2"
            @click="smartStore.selectDiscoveredBleDevice(dev.deviceId)"
          >
            <div class="min-w-0">
              <div class="text-[12.5px] font-semibold text-[var(--text-primary)] truncate">{{ dev.deviceName }}</div>
              <div class="text-[10.5px] font-mono text-[var(--text-muted)] truncate">
                {{ dev.deviceId }}<span v-if="typeof dev.rssi === 'number'"> · {{ dev.rssi }} dBm</span>
              </div>
            </div>
            <span class="text-[11px] font-medium px-2 py-0.5 rounded-md bg-[var(--accent-soft)] text-[var(--accent)] shrink-0">
              {{ identifySmartCubeBrand(dev.deviceName) ?? 'BLE' }}
            </span>
          </button>
        </div>

        <div class="flex justify-end pt-1">
          <button
            type="button"
            class="h-8 px-3 rounded-lg border border-[var(--border-subtle)] text-[12px] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]"
            @click="smartStore.cancelBleScan()"
          >
            取消扫描
          </button>
        </div>
      </div>
    </div>

    <!-- Smart Cube Connection Tutorial Secondary Modal (Platform-Isolated, Unified LiquidGlassDialog) -->
    <LiquidGlassDialog
      :open="uiStore.smartCubeGuideOpen"
      test-id="smartcube-guide-panel"
      max-width-class="max-w-2xl"
      max-height-class="max-h-[82dvh]"
      z-index-class="z-[120]"
      @close="uiStore.closeSmartCubeGuide()"
    >
      <!-- Modal Header -->
      <div
        class="flex shrink-0 items-center justify-between gap-2 border-b px-5 py-4"
        style="border-color: var(--border-subtle)"
      >
              <div class="flex min-w-0 items-center gap-2">
                <BookOpen class="h-4 w-4 shrink-0" style="color: var(--accent)" />
                <h2 class="truncate text-sm font-bold" style="color: var(--text-primary)">
                  {{
                    isAndroidTouchMode
                      ? isEn
                        ? 'Smart Cube Connection Guide (Android)'
                        : '智能魔方连接教程（安卓端）'
                      : isEn
                        ? 'Smart Cube Connection Guide (Linux)'
                        : '智能魔方连接教程（Linux 端）'
                  }}
                </h2>
              </div>
              <button
                type="button"
                data-testid="smartcube-guide-close-btn"
                :aria-label="t('common.close')"
                class="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors hover:bg-black/5 dark:hover:bg-white/10"
                style="border-color: var(--border-subtle); color: var(--text-secondary)"
                @click="uiStore.closeSmartCubeGuide()"
              >
                <X class="h-4 w-4" />
              </button>
            </div>

            <!-- Modal Body: Strictly Platform-Specific Guide -->
            <div class="cb-scroll min-h-0 flex-1 overflow-y-auto p-4">
              <!-- Android Only Guide -->
              <div
                v-if="isAndroidTouchMode"
                data-testid="guide-content-android"
                class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px]"
              >
                <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 flex flex-col gap-1.5">
                  <div class="font-bold text-[var(--text-primary)]">
                    {{ isEn ? 'Step 1 · Bluetooth, Location & Wake Cube' : '第 1 步 · 开蓝牙、定位并唤醒魔方' }}
                  </div>
                  <p class="text-[var(--text-secondary)] leading-relaxed">
                    <template v-if="isEn">
                      Enable <strong>Bluetooth</strong> and <strong>Location</strong> in Android Quick Settings (required for BLE scanning). Disconnect the cube from other apps (e.g. CubeStation) so the BLE channel is free, then turn any face to wake advertising.
                    </template>
                    <template v-else>
                      在手机下拉快捷栏同时打开<strong>蓝牙</strong>与<strong>定位服务</strong>（Android 扫描低功耗 BLE 必需）。若魔方曾连过 CubeStation 等官方 App，请先在对应 App 中断开防占用，再<strong>随手转动魔方任意一面</strong>唤醒广播。
                    </template>
                  </p>
                </div>

                <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 flex flex-col gap-1.5">
                  <div class="font-bold text-[var(--text-primary)]">
                    {{ isEn ? 'Step 2 · Check MAC Key Requirement' : '第 2 步 · 核对是否需填 MAC 密钥' }}
                  </div>
                  <ul class="text-[var(--text-secondary)] space-y-1 leading-relaxed list-disc pl-4">
                    <li v-if="isEn"><strong>MoYu MHC / QiYi QY-QYSC</strong>: Connect directly without MAC.</li>
                    <li v-else><strong>魔域 MHC / 奇艺 QY-QYSC</strong>：免填 MAC，直接点击连接。</li>
                    <li v-if="isEn"><strong>GAN Gen2 / MoYu MY3</strong>: Tap "MAC Key" and enter the cube BLE MAC (found on box label, vendor app, or nRF Connect).</li>
                    <li v-else><strong>GAN Gen2 / 魔域 MY3（威龙 AI）</strong>：点击顶栏「MAC 密钥」填入魔方蓝牙地址（可在包装盒、官方 App 设备详情或 nRF Connect 查看）。</li>
                  </ul>
                </div>

                <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 flex flex-col gap-1.5">
                  <div class="font-bold text-[var(--text-primary)]">
                    {{ isEn ? 'Step 3 · Troubleshooting & Permissions' : '第 3 步 · 权限与连不上排障' }}
                  </div>
                  <p class="text-[var(--text-secondary)] leading-relaxed">
                    <template v-if="isEn">
                      Do <strong>not</strong> pair the cube in Android system Bluetooth settings first — connect directly inside SuMo. If scanning finds no cube, grant Nearby Devices / Location permission, close other cube apps, and turn a face again to re-advertise.
                    </template>
                    <template v-else>
                      <strong>不要</strong>先在手机系统蓝牙设置中手动配对，直接在本应用内点击「连接蓝牙魔方」。若搜索不到设备，请确认已授予「附近设备 / 定位」权限、关闭其他占用蓝牙的魔方 App，并重新转动魔方唤醒。
                    </template>
                  </p>
                </div>

                <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 flex flex-col gap-1.5">
                  <div class="font-bold text-[var(--text-primary)]">
                    {{ isEn ? 'Step 4 · Orientation & Auto-Timer' : '第 4 步 · 标准朝向与计时联动' }}
                  </div>
                  <p class="text-[var(--text-secondary)] leading-relaxed">
                    <template v-if="isEn">
                      Hold the cube with <strong>Yellow Up, Green Front (Orange Right, Red Left)</strong> and tap "Calibrate" to zero gyro drift. In the Timer tab, your first move starts the clock and solving stops & saves automatically.
                    </template>
                    <template v-else>
                      握持魔方保持<strong>黄面朝上、绿面朝前（右橙左红）</strong>，点「校准朝向」归零陀螺仪偏移；切换至「训练计时」即可首步自动起表、六面复原自动停表并生成 AI 复盘与 MP4 录像素材。
                    </template>
                  </p>
                </div>
              </div>

              <!-- Linux Desktop Only Guide -->
              <div
                v-else
                data-testid="guide-content-linux"
                class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px]"
              >
                <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 flex flex-col gap-1.5">
                  <div class="font-bold text-[var(--text-primary)]">
                    {{ isEn ? 'Step 1 · Start BlueZ & Wake Cube' : '第 1 步 · 开启 BlueZ 蓝牙并唤醒魔方' }}
                  </div>
                  <p class="text-[var(--text-secondary)] leading-relaxed">
                    <template v-if="isEn">
                      <strong>No extra gateway needed</strong> — built-in PC Bluetooth connects directly. Ensure BlueZ is powered on, then turn any face on the cube to wake BLE advertising.
                    </template>
                    <template v-else>
                      <strong>无需额外网关</strong>，电脑自带蓝牙即可直连。确认 Linux 系统蓝牙已开启后，<strong>随手转动魔方任意一面</strong>唤醒低功耗蓝牙广播。
                    </template>
                  </p>
                  <button
                    type="button"
                    class="mt-auto w-fit text-[11px] font-mono px-2 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--accent)] inline-flex items-center gap-1"
                    @click="copyText('sudo systemctl start bluetooth && rfkill unblock bluetooth && bluetoothctl power on', '蓝牙启动命令')"
                  >
                    <Copy class="w-3 h-3" />{{ isEn ? 'Copy Start Command' : '复制启动蓝牙命令' }}
                  </button>
                </div>

                <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 flex flex-col gap-1.5">
                  <div class="font-bold text-[var(--text-primary)]">
                    {{ isEn ? 'Step 2 · MAC Key & Encryption' : '第 2 步 · 核对加密协议与 MAC 密钥' }}
                  </div>
                  <ul class="text-[var(--text-secondary)] space-y-1 leading-relaxed list-disc pl-4">
                    <li v-if="isEn"><strong>MoYu MHC / QiYi QY-QYSC</strong>: No MAC needed; click "Connect BLE Cube" directly.</li>
                    <li v-else><strong>魔域 MHC / 奇艺 QY-QYSC</strong>：无需 MAC，直接点「连接蓝牙魔方」并在列表中选择设备。</li>
                    <li v-if="isEn"><strong>GAN Gen2 / MoYu MY3</strong>: Run <code class="font-mono">bluetoothctl devices</code> to get MAC and fill "MAC Key" before connecting.</li>
                    <li v-else><strong>GAN Gen2 / 魔域 MY3（威龙 AI）</strong>：先查出蓝牙 MAC 填入顶栏「MAC 密钥」，再点击连接完成 AES 密钥派生。</li>
                  </ul>
                  <button
                    type="button"
                    class="mt-auto w-fit text-[11px] font-mono px-2 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--accent)] inline-flex items-center gap-1"
                    @click="copyText('bluetoothctl devices', '查看蓝牙 MAC 命令')"
                  >
                    <Copy class="w-3 h-3" />{{ isEn ? 'Copy MAC Lookup' : '复制查 MAC 命令' }}
                  </button>
                </div>

                <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 flex flex-col gap-1.5">
                  <div class="font-bold text-[var(--text-primary)]">
                    {{ isEn ? 'Step 3 · Scan Troubleshooting' : '第 3 步 · 搜不到设备排障' }}
                  </div>
                  <p class="text-[var(--text-secondary)] leading-relaxed">
                    <template v-if="isEn">
                      If the device picker stays empty: close any other app holding the cube, turn a face again to re-advertise, and verify your Linux user belongs to the <code class="font-mono">bluetooth</code> group without pairing the cube in system Bluetooth settings first.
                    </template>
                    <template v-else>
                      若扫描列表为空：① 退出其他占用该魔方的设备/程序；② <strong>不要</strong>先在系统蓝牙设置里手动配对（直接由本软件 GATT 连接）；③ 重新转动魔方唤醒并确认当前用户在 <code class="font-mono">bluetooth</code> 组内。
                    </template>
                  </p>
                </div>

                <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 flex flex-col gap-1.5">
                  <div class="font-bold text-[var(--text-primary)]">
                    {{ isEn ? 'Step 4 · Calibrate & Studio Sync' : '第 4 步 · 朝向校准与训练联动' }}
                  </div>
                  <p class="text-[var(--text-secondary)] leading-relaxed">
                    <template v-if="isEn">
                      Hold with <strong>Yellow Up, Green Front (Orange Right, Red Left)</strong> and click "Calibrate". Live 54-sticker posture syncs at 60fps and links directly to Timer auto-start/stop, AI Coach, and MP4 export.
                    </template>
                    <template v-else>
                      握持魔方保持<strong>黄面朝上、绿面朝前（右橙左红）</strong>，点「校准朝向」归零陀螺仪；即可实时同步 54 色 3D 体态，并与计时器自动起停、AI 复盘分析及 MP4 视频导出无缝联动。
                    </template>
                  </p>
                </div>
              </div>
            </div>
    </LiquidGlassDialog>

    <!-- Wide-Screen L1–L3 AI Solve Analysis Report Modal -->
    <AiAnalysisReportModal
      :open="smartStore.aiModalOpen"
      :report="smartStore.aiReport"
      :analyzing="smartStore.aiAnalyzing"
      :streaming-text="smartStore.aiStreamingText"
      :streaming-reasoning="smartStore.aiStreamingReasoning"
      :elapsed-ms="smartStore.aiElapsedMs"
      @close="smartStore.aiModalOpen = false"
      @reanalyze="handleRunAiAnalysis(true)"
      @cancel="smartStore.cancelAiSolveAnalysis()"
      @jump-drill="jumpToLibraryDrill"
    />
  </section>
</template>
