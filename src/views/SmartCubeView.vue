<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bluetooth,
  BluetoothConnected,
  BookOpen,
  Camera,
  CheckCircle2,
  Compass,
  Copy,
  Cpu,
  Download,
  Film,
  Layers,
  Play,
  QrCode,
  RotateCcw,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Square,
  Target,
  Trophy,
  Wifi,
  WifiOff,
  X
} from 'lucide-vue-next'
import AiModelConfigCard from '@/components/ai/AiModelConfigCard.vue'
import Cube2DNet from '@/components/smartcube/Cube2DNet.vue'
import {
  applyMoveToCubies,
  cloneCubies,
  projectCubiesToQuads,
  projectMoveArrows3D,
  type Cubie3D
} from '@/core/cube3dEngine'
import type { PhaseRating } from '@/core/aiSolveAnalyzer'
import { expandFormulaMoves, invertMoveToken } from '@/core/cubeSimulator'
import { formatTimerMs } from '@/core/cubeTimer'
import { generateQrDataUri } from '@/core/qrCodeSvg'
import { identifySmartCubeBrand, SMART_CUBE_PROFILES } from '@/core/smartCubeProtocols'
import {
  exportSolveToVideoBlob,
  pickSupportedVideoMimeType,
  type VideoAspectMode,
  type VideoThemeMode
} from '@/core/solveVideoExporter'
import { WORLD_RECORD_PRESETS } from '@/data/presets/worldRecords'
import { useCubeModeStore } from '@/stores/cubeModeStore'
import { useLibraryStore } from '@/stores/libraryStore'
import { useSettingStore } from '@/stores/settingStore'
import { useSmartCubeStore } from '@/stores/smartCubeStore'
import { useUiStore } from '@/stores/uiStore'
import { platformBridge } from '@/utils/platformBridge'

type RightStudioTab = 'records' | 'ai' | 'export' | 'phone'

const router = useRouter()
const modeStore = useCubeModeStore()
const libraryStore = useLibraryStore()
const smartStore = useSmartCubeStore()
const settingStore = useSettingStore()
const uiStore = useUiStore()

// Right studio panel tabs
const activeRightTab = ref<RightStudioTab>('records')
const selectedUrlIndex = ref(0)
const showPromptScaffold = ref(false)
const showAiConfigDrawer = ref(false)

// Camera & 3D stage state
const DEFAULT_YAW = -0.56
const DEFAULT_PITCH = 0.44
const canvasRef = ref<HTMLCanvasElement | null>(null)
const baseYaw = ref(DEFAULT_YAW)
const basePitch = ref(DEFAULT_PITCH)
const zoom = ref(1.04)
const showArrows = ref(true)
const isDragging = ref(false)
let dragStartX = 0
let dragStartY = 0
let dragStartYaw = DEFAULT_YAW
let dragStartPitch = DEFAULT_PITCH

// Smoothed gyro & move animation state
const smoothGyro = { yaw: 0, pitch: 0, roll: 0 }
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
const showGuide = ref(false)
const showCustomEditor = ref(false)

// Video export studio controls
const videoAspect = ref<VideoAspectMode>('landscape')
const videoSpeed = ref<number>(0.5)
const videoTheme = ref<VideoThemeMode>('dark')
const videoFormat = ref<'webm' | 'mp4'>('webm')
const mp4Supported = computed(() => pickSupportedVideoMimeType('mp4').extension === 'mp4')

const isExporting = ref(false)
const exportProgress = ref(0)
const exportStatusText = ref('')
const previewVideoUrl = ref('')
const previewVideoMeta = ref('')
let exportAbortController: AbortController | null = null

const quickManualMoves = ['R', "R'", 'U', "U'", 'F', "F'", 'L', "L'", 'D', "D'", 'B', "B'"]

const solutionTokens = computed(() => expandFormulaMoves(smartStore.draftSolution))

const draftTimeSeconds = computed({
  get: () => Number((smartStore.draftDurationMs / 1000).toFixed(2)),
  set: (val: number) => {
    const clamped = Math.max(0.5, Math.min(600, Number(val) || 3))
    smartStore.draftDurationMs = Math.round(clamped * 1000)
  }
})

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
        ? Math.max(70, Math.min(180, Math.round(130 / Math.max(0.25, smartStore.simulationSpeed))))
        : 135
    }
  }
)

function drawStageFrame(now: number): void {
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
      return
    }
    if (!ctx) return

    ctx.save()
    ctx.scale(dpr, dpr)
    ctx.clearRect(0, 0, cssW, cssH)

    // Smoothly interpolate 3-DOF gyroscope Euler angles
    const target = smartStore.calibratedGyro
    smoothGyro.yaw += (target.yaw - smoothGyro.yaw) * 0.24
    smoothGyro.pitch += (target.pitch - smoothGyro.pitch) * 0.24
    smoothGyro.roll += (target.roll - smoothGyro.roll) * 0.24

    const yaw = baseYaw.value + smoothGyro.yaw
    const pitch = basePitch.value + smoothGyro.pitch
    const roll = smoothGyro.roll

    let renderCubies = smartStore.cubies
    let activeMoveOpt: { token: string; progress: number } | null = null

    if (activeAnim) {
      const p = (now - activeAnim.startMs) / activeAnim.durationMs
      if (p >= 1) {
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
      yaw,
      pitch,
      roll,
      zoom: zoom.value,
      activeMove: activeMoveOpt
    }

    const isDark = settingStore.themeMode === 'dark'

    const quads = projectCubiesToQuads(renderCubies, projOpts)
    for (const q of quads) {
      ctx.beginPath()
      q.points.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)))
      ctx.closePath()
      ctx.fillStyle = q.fill
      ctx.fill()
      ctx.strokeStyle = q.stroke
      ctx.lineWidth = q.strokeWidth
      ctx.stroke()
    }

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

  rafId = requestAnimationFrame(drawStageFrame)
}

function handlePointerDown(e: PointerEvent): void {
  isDragging.value = true
  dragStartX = e.clientX
  dragStartY = e.clientY
  dragStartYaw = baseYaw.value
  dragStartPitch = basePitch.value
  ;(e.currentTarget as HTMLElement)?.setPointerCapture?.(e.pointerId)
}

function handlePointerMove(e: PointerEvent): void {
  if (!isDragging.value) return
  baseYaw.value = dragStartYaw + (e.clientX - dragStartX) * 0.009
  basePitch.value = Math.max(-1.35, Math.min(1.35, dragStartPitch + (e.clientY - dragStartY) * 0.009))
}

function handlePointerUp(): void {
  isDragging.value = false
}

function handleWheel(e: WheelEvent): void {
  e.preventDefault()
  const delta = e.deltaY > 0 ? -0.07 : 0.07
  zoom.value = Math.max(0.65, Math.min(1.7, Number((zoom.value + delta).toFixed(2))))
}

function handleCalibrateCenter(): void {
  smartStore.calibrateGyro()
  baseYaw.value = DEFAULT_YAW
  basePitch.value = DEFAULT_PITCH
  zoom.value = 1.04
}

function handleSelectPreset(presetId: string): void {
  showCustomEditor.value = false
  smartStore.loadWorldRecordPreset(presetId)
}

function handleSwitchCustom(): void {
  showCustomEditor.value = true
  smartStore.selectedPresetId = 'custom'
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

async function openAiTabAndAnalyze(): Promise<void> {
  activeRightTab.value = 'ai'
  if (!smartStore.aiConfigLoaded) {
    await smartStore.loadAiConfig()
  }
  if (!smartStore.aiReport) {
    await smartStore.runAiSolveAnalysis()
  }
}

async function handleRunAiAnalysis(): Promise<void> {
  const report = await smartStore.runAiSolveAnalysis()
  if (report.llmMeta.usedExternalLlm) {
    uiStore.notify(`外部大模型 (${report.llmMeta.model}) L1–L3 复盘已生成`, 'success', 2200)
  } else if (report.llmMeta.fallbackReason) {
    uiStore.notify('外部模型暂不可用，已自动展示本地 L1–L3 精准分析', 'warning', 2800)
  } else {
    uiStore.notify('本地 L1–L3 精准分析已生成', 'success', 1800)
  }
}

async function jumpToLibraryDrill(targetModule: 'F2L' | 'OLL' | 'PLL' | '层先法'): Promise<void> {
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

const PHASE_COLORS: Record<'cross' | 'f2l' | 'oll' | 'pll', string> = {
  cross: '#0EA5E9',
  f2l: '#F97316',
  oll: '#8B5CF6',
  pll: '#10B981'
}

function ratingLabel(rating: PhaseRating): string {
  switch (rating) {
    case 'excellent': return '优秀'
    case 'good': return '正常'
    case 'slow': return '偏慢'
    case 'bottleneck': return '瓶颈'
    case 'skipped': return '跳步'
  }
}

function ratingBadgeClass(rating: PhaseRating): string {
  switch (rating) {
    case 'excellent':
    case 'skipped':
      return 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
    case 'good':
      return 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
    case 'slow':
      return 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
    case 'bottleneck':
      return 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
  }
}

async function handleExportVideo(): Promise<void> {
  if (isExporting.value) return
  if (expandFormulaMoves(smartStore.draftSolution).length === 0) {
    exportStatusText.value = '还原步骤为空，请先选择世界纪录或输入还原步骤。'
    return
  }

  isExporting.value = true
  exportProgress.value = 0
  exportStatusText.value = '正在离线渲染 60fps 3D 复原视频与底部步骤字幕...'
  exportAbortController = new AbortController()

  try {
    const result = await exportSolveToVideoBlob({
      title: smartStore.draftTitle || 'CubeBase 魔方复原录像',
      subtitle: smartStore.draftSubtitle || undefined,
      dateLabel: smartStore.draftDateLabel || new Date().toISOString().slice(0, 10),
      scramble: smartStore.draftScramble,
      inspection: smartStore.draftInspection,
      solution: smartStore.draftSolution,
      solveDurationMs: smartStore.draftDurationMs,
      playbackSpeed: videoSpeed.value,
      aspect: videoAspect.value,
      theme: videoTheme.value,
      preferredFormat: videoFormat.value,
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
})

onUnmounted(() => {
  if (rafId !== null) cancelAnimationFrame(rafId)
  exportAbortController?.abort()
  if (previewVideoUrl.value) {
    URL.revokeObjectURL(previewVideoUrl.value)
  }
})
</script>

<template>
  <section class="cb-scroll flex-1 h-full overflow-y-auto bg-[var(--bg-canvas)]">
    <div class="max-w-[1440px] mx-auto px-5 lg:px-6 py-4 flex flex-col gap-3.5">
      <!-- Slim, Balanced Top Control Header -->
      <header class="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3.5 flex flex-col gap-2.5">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
              <Cpu class="w-5 h-5" />
            </div>
            <div class="min-w-0">
              <div class="flex items-center gap-2 flex-wrap">
                <h1 class="text-[17px] font-bold tracking-tight text-[var(--text-primary)]">CubeBridge 智能魔方</h1>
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
                        ? '正在扫描蓝牙智能魔方...'
                        : smartStore.connectionStatus === 'connecting'
                          ? '正在建立 GATT 连接...'
                          : '未连接硬件'
                  }}
                </span>
                <span
                  v-if="smartStore.batteryLevel !== null"
                  class="text-[11px] font-mono px-2 py-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]"
                >
                  电量 {{ smartStore.batteryLevel }}%
                </span>
              </div>
              <p class="text-[11.5px] text-[var(--text-muted)] mt-0.5">
                电脑蓝牙直连 GAN / 魔域 / 奇艺智能魔方 · 54 色实时体态同步、手机网页陀螺仪测延迟与离线视频导出
              </p>
            </div>
          </div>

          <!-- Streamlined Primary Action Row -->
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="connect-ble-cube-btn"
              class="h-9 px-3.5 rounded-xl bg-[var(--accent)] text-[var(--accent-fg, #ffffff)] text-[12px] font-semibold inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity"
              @click="handleConnectBluetoothCube"
            >
              <Bluetooth class="w-4 h-4" />
              连接蓝牙魔方
            </button>

            <button
              type="button"
              class="h-9 px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)] text-[12px] font-medium inline-flex items-center gap-1.5 hover:border-[var(--accent)] transition-colors"
              @click="showMacBox = !showMacBox"
              title="为 GAN Gen2 / MoYu MY3 填入蓝牙 MAC 地址以派生 AES 密钥"
            >
              <SlidersHorizontal class="w-3.5 h-3.5" />
              MAC 密钥
            </button>

            <button
              v-if="!smartStore.isConnected || smartStore.connectionMode !== 'virtual'"
              type="button"
              class="h-9 px-3 rounded-xl border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)] text-[12px] font-semibold inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity"
              @click="smartStore.connectVirtualCube()"
            >
              <BluetoothConnected class="w-4 h-4" />
              虚拟魔方
            </button>

            <button
              type="button"
              data-testid="toggle-guide-btn"
              class="h-9 px-3 rounded-xl border text-[12px] font-medium inline-flex items-center gap-1.5 transition-colors"
              :class="
                showGuide
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)] hover:border-[var(--accent)]'
              "
              @click="showGuide = !showGuide"
            >
              <BookOpen class="w-3.5 h-3.5" />
              连接教程
            </button>

            <button
              v-if="smartStore.isConnected"
              type="button"
              class="h-9 px-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[12px] font-medium inline-flex items-center gap-1.5 hover:bg-rose-500/15"
              @click="smartStore.disconnect()"
            >
              <WifiOff class="w-3.5 h-3.5" />
              断开
            </button>
          </div>
        </div>

        <!-- Protocol Strip + Optional MAC Input -->
        <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="text-[11px] font-medium text-[var(--text-muted)] mr-0.5">支持协议：</span>
            <span
              v-for="prof in SMART_CUBE_PROFILES"
              :key="prof.id"
              class="text-[11px] px-2 py-0.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]"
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
            type="button"
            class="shrink-0 text-[11px] font-mono px-2.5 py-1 rounded-lg border border-amber-500/40 bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent)] inline-flex items-center gap-1"
            @click="copyText('rfkill unblock bluetooth && bluetoothctl power on', '蓝牙开启命令')"
          >
            <Copy class="w-3 h-3" />
            复制开启蓝牙命令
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

      <!-- Collapsible Smart Cube Connection Tutorial Panel -->
      <section
        v-if="showGuide"
        data-testid="smartcube-guide-panel"
        class="rounded-2xl border border-[var(--accent)]/40 bg-[var(--bg-surface)] p-4 flex flex-col gap-3"
      >
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <BookOpen class="w-4 h-4 text-[var(--accent)]" />
            <h2 class="text-[14px] font-bold text-[var(--text-primary)]">智能魔方连接使用教程（Linux 蓝牙直连）</h2>
          </div>
          <button
            type="button"
            class="text-[12px] text-[var(--text-muted)] hover:text-[var(--text-primary)] inline-flex items-center gap-1"
            @click="showGuide = false"
          >
            <X class="w-4 h-4" />收起
          </button>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 text-[12px]">
          <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 flex flex-col gap-1.5">
            <div class="font-bold text-[var(--text-primary)]">第 1 步 · 开蓝牙并唤醒魔方</div>
            <p class="text-[var(--text-secondary)] leading-relaxed">
              <strong>无需 ESP32</strong>，电脑自带蓝牙即可直连。打开 Linux 系统蓝牙开关后，<strong>随手转动魔方任意一面</strong>唤醒蓝牙广播。
            </p>
            <button
              type="button"
              class="mt-auto w-fit text-[11px] font-mono px-2 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--accent)] inline-flex items-center gap-1"
              @click="copyText('sudo systemctl start bluetooth && bluetoothctl power on', '蓝牙启动命令')"
            >
              <Copy class="w-3 h-3" />复制启动蓝牙命令
            </button>
          </div>

          <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 flex flex-col gap-1.5">
            <div class="font-bold text-[var(--text-primary)]">第 2 步 · 核对是否需要 MAC 密钥</div>
            <ul class="text-[var(--text-secondary)] space-y-1 leading-relaxed list-disc pl-4">
              <li><strong>魔域 MHC / 奇艺 QY-QYSC</strong>：直接点「连接蓝牙魔方」，无需 MAC。</li>
              <li><strong>GAN Gen2 / 魔域 MY3</strong>：点「MAC 密钥」填入魔方蓝牙 MAC（终端执行 <code class="font-mono">bluetoothctl devices</code> 查看）。</li>
            </ul>
          </div>

          <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 flex flex-col gap-1.5">
            <div class="font-bold text-[var(--text-primary)]">第 3 步 · 标准朝向与校准</div>
            <p class="text-[var(--text-secondary)] leading-relaxed">
              握持魔方保持<strong>黄面朝上、绿面朝前（右侧为橙色、左侧为红色）</strong>，点「校准朝向」归零陀螺仪偏移，即可与计时器联动自动起停。
            </p>
          </div>

          <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 flex flex-col gap-1.5">
            <div class="font-bold text-[var(--text-primary)]">第 4 步 · 无魔方怎么测试？</div>
            <p class="text-[var(--text-secondary)] leading-relaxed">
              右侧切换到<strong>「手机陀螺仪」</strong>标签扫码即刻真机测试陀螺仪跟踪与毫秒延迟；或点<strong>「虚拟魔方」</strong>体验 3 组世界纪录复原与视频导出。
            </p>
          </div>
        </div>
      </section>

      <!-- MAIN WORKSPACE: Big 3D Posture Stage (Left) + Unified 3-Tab Studio Panel (Right) -->
      <div class="grid grid-cols-1 xl:grid-cols-[minmax(0,1.3fr)_430px] gap-4 items-start">
        <!-- LEFT COLUMN: Hero 3D Posture Stage + Compact 2D Net & Keypad -->
        <div class="flex flex-col gap-3.5 min-w-0">
          <!-- Hero 3D Real-Time Posture Stage -->
          <div class="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
            <div class="px-4 py-2.5 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <Camera class="w-4 h-4 text-[var(--accent)]" />
                <h2 class="text-[13.5px] font-semibold text-[var(--text-primary)]">实时魔方体态（3D + 陀螺仪）</h2>
                <span
                  class="text-[11px] font-semibold px-2 py-0.5 rounded-full"
                  :class="
                    smartStore.isSolved
                      ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                      : 'bg-amber-500/12 text-amber-600 dark:text-amber-400'
                  "
                >
                  {{ smartStore.isSolved ? '已复原' : '打乱 / 复原中' }}
                </span>
              </div>

              <div class="flex flex-wrap items-center gap-1.5">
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
                  陀螺仪：{{ smartStore.gyroEnabled ? '开' : '关' }}
                </button>
                <button
                  type="button"
                  class="h-7 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] text-[11px] font-medium inline-flex items-center gap-1 hover:border-[var(--accent)]"
                  @click="handleCalibrateCenter"
                >
                  <Compass class="w-3.5 h-3.5" />
                  校准朝向
                </button>
                <button
                  type="button"
                  class="h-7 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] text-[11px] font-medium inline-flex items-center gap-1 hover:border-[var(--accent)]"
                  @click="smartStore.resetCubeToSolved()"
                >
                  <RotateCcw class="w-3.5 h-3.5" />
                  重置
                </button>
              </div>
            </div>

            <!-- Interactive 3D Canvas Stage (Larger & Cleaner) -->
            <div class="relative h-[400px] sm:h-[445px] bg-[var(--bg-canvas)] select-none">
              <canvas
                ref="canvasRef"
                class="w-full h-full block cursor-grab active:cursor-grabbing"
                @pointerdown="handlePointerDown"
                @pointermove="handlePointerMove"
                @pointerup="handlePointerUp"
                @pointercancel="handlePointerUp"
                @wheel="handleWheel"
              />

              <!-- Top-Left Live Gyro & Latency HUD -->
              <div class="pointer-events-none absolute top-3 left-3 flex flex-col gap-1.5">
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

              <!-- Top-Right Last Move Badge -->
              <div
                v-if="smartStore.lastMoveToken"
                class="pointer-events-none absolute top-3 right-3 px-3 py-1 rounded-xl bg-[var(--accent)] text-[var(--accent-fg, #ffffff)] font-mono text-[15px] font-bold shadow-sm"
              >
                {{ smartStore.lastMoveToken }}
              </div>

              <!-- Bottom Stage Hint -->
              <div class="pointer-events-none absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                <span>拖拽旋转视角 · 滚轮缩放（{{ Math.round(zoom * 100) }}%）· 标准配色（黄顶 / 绿前 / 橙右）</span>
                <span>{{ smartStore.recordedMoves.length }} 步已同步</span>
              </div>
            </div>
          </div>

          <!-- Compact Bottom Strip: 54-Sticker 2D Net + Manual Step Keypad & Event Log -->
          <div class="grid grid-cols-1 md:grid-cols-[235px_minmax(0,1fr)] gap-3.5">
            <div class="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 flex flex-col items-center justify-center gap-1.5">
              <div class="w-full flex items-center justify-between">
                <span class="text-[12px] font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5">
                  <Layers class="w-3.5 h-3.5 text-[var(--accent)]" />
                  54 色展开态
                </span>
                <span class="text-[10px] font-mono text-[var(--text-muted)]">黄顶·绿前·橙右</span>
              </div>
              <Cube2DNet :grid="smartStore.facesGrid" compact />
            </div>

            <div class="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 flex flex-col gap-2.5 min-w-0">
              <div class="flex items-center justify-between gap-2">
                <span class="text-[12px] font-semibold text-[var(--text-primary)]">手动步进测试 & 实时事件流</span>
                <button
                  v-if="smartStore.recordedMoves.length > 0"
                  type="button"
                  class="text-[11px] font-medium text-[var(--accent)] hover:underline"
                  @click="smartStore.useRecordedMovesAsDraft(); activeRightTab = 'export'"
                >
                  去导出已同步步骤 →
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
                  等待智能魔方转动事件（或点击上方按键 / 右侧「世界纪录复原」测试）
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

        <!-- RIGHT COLUMN: Unified 3-Tab Studio Workbench -->
        <div class="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden flex flex-col min-w-0">
          <!-- 4-Tab Switcher Header -->
          <div class="p-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-muted)]">
            <div class="grid grid-cols-4 gap-1">
              <button
                type="button"
                data-testid="studio-tab-records"
                class="h-9 rounded-xl text-[11.5px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap transition-all"
                :class="
                  activeRightTab === 'records'
                    ? 'bg-[var(--bg-surface)] text-[var(--accent)] shadow-sm border border-[var(--border-subtle)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                "
                @click="activeRightTab = 'records'"
              >
                <Trophy class="w-3.5 h-3.5 shrink-0" />
                <span>纪录</span>
              </button>
              <button
                type="button"
                data-testid="studio-tab-ai"
                class="h-9 rounded-xl text-[11.5px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap transition-all"
                :class="
                  activeRightTab === 'ai'
                    ? 'bg-[var(--bg-surface)] text-[var(--accent)] shadow-sm border border-[var(--border-subtle)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                "
                @click="openAiTabAndAnalyze"
              >
                <Sparkles class="w-3.5 h-3.5 shrink-0" />
                <span>AI 分析</span>
              </button>
              <button
                type="button"
                data-testid="studio-tab-export"
                class="h-9 rounded-xl text-[11.5px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap transition-all"
                :class="
                  activeRightTab === 'export'
                    ? 'bg-[var(--bg-surface)] text-[var(--accent)] shadow-sm border border-[var(--border-subtle)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                "
                @click="activeRightTab = 'export'"
              >
                <Film class="w-3.5 h-3.5 shrink-0" />
                <span>导出</span>
              </button>
              <button
                type="button"
                data-testid="studio-tab-phone"
                class="relative h-9 rounded-xl text-[11.5px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap transition-all"
                :class="
                  activeRightTab === 'phone'
                    ? 'bg-[var(--bg-surface)] text-[var(--accent)] shadow-sm border border-[var(--border-subtle)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                "
                @click="activeRightTab = 'phone'"
              >
                <Smartphone class="w-3.5 h-3.5 shrink-0" />
                <span>手机</span>
                <span
                  v-if="smartStore.phoneBridgeInfo.running"
                  class="w-1.5 h-1.5 rounded-full bg-emerald-500"
                />
              </button>
            </div>
          </div>

          <!-- TAB 1: World Records & Custom Replay -->
          <div v-if="activeRightTab === 'records'" class="p-4 flex flex-col gap-3">
            <div class="flex items-center justify-between gap-2">
              <h2 class="text-[13.5px] font-semibold text-[var(--text-primary)]">世界纪录测试案例与自定义复原</h2>
              <button
                type="button"
                class="text-[11px] font-medium px-2 py-1 rounded-lg border transition-colors"
                :class="
                  showCustomEditor
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--accent)]'
                "
                @click="handleSwitchCustom"
              >
                自定义粘贴
              </button>
            </div>

            <div class="flex flex-col gap-1.5">
              <button
                v-for="preset in WORLD_RECORD_PRESETS"
                :key="preset.id"
                type="button"
                class="w-full text-left px-3 py-2.5 rounded-xl border transition-colors"
                :class="
                  smartStore.selectedPresetId === preset.id && !showCustomEditor
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--accent)]/60'
                "
                @click="handleSelectPreset(preset.id)"
              >
                <div class="flex items-center justify-between gap-2">
                  <span class="text-[12.5px] font-semibold text-[var(--text-primary)] truncate">{{ preset.title }}</span>
                  <span class="text-[11px] font-mono font-bold text-[var(--accent)] shrink-0">
                    {{ (preset.timeMs / 1000).toFixed(2) }}s
                  </span>
                </div>
                <p class="text-[11px] text-[var(--text-muted)] mt-0.5 truncate">
                  {{ preset.competition }} · {{ preset.summary }}
                </p>
              </button>
            </div>

            <div v-if="showCustomEditor" class="flex flex-col gap-2 pt-2 border-t border-[var(--border-subtle)]">
              <div class="grid grid-cols-2 gap-2">
                <input
                  v-model="smartStore.draftTitle"
                  type="text"
                  placeholder="标题（如：我的 12.40s PB）"
                  class="h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[12px] text-[var(--text-primary)]"
                />
                <div class="flex items-center gap-1.5">
                  <span class="text-[11px] text-[var(--text-muted)] shrink-0">耗时(秒)</span>
                  <input
                    v-model.number="draftTimeSeconds"
                    type="number"
                    step="0.01"
                    min="0.5"
                    class="h-8 w-full px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[12px] font-mono text-[var(--text-primary)]"
                  />
                </div>
              </div>
              <textarea
                v-model="smartStore.draftScramble"
                rows="2"
                placeholder="输入打乱步骤（WCA 标准公式）"
                class="w-full p-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11.5px] font-mono text-[var(--text-primary)]"
              />
              <input
                v-model="smartStore.draftInspection"
                type="text"
                placeholder="观察整体旋转（可选，如 x2 或 x' z'）"
                class="h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11.5px] font-mono text-[var(--text-primary)]"
              />
              <textarea
                v-model="smartStore.draftSolution"
                rows="3"
                placeholder="输入自己的还原步骤（空格分隔）"
                class="w-full p-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11.5px] font-mono text-[var(--text-primary)]"
              />
            </div>

            <!-- Playback Speed + Controls -->
            <div class="flex items-center gap-1.5 pt-1">
              <button
                type="button"
                class="h-9 px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)] text-[12px] font-medium hover:border-[var(--accent)]"
                @click="smartStore.applyScrambleToCube(smartStore.draftScramble, smartStore.draftInspection)"
              >
                应用打乱
              </button>

              <button
                v-if="!smartStore.isSimulating"
                type="button"
                class="flex-1 h-9 px-3 rounded-xl bg-[var(--accent)] text-[var(--accent-fg, #ffffff)] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-90"
                @click="smartStore.startVirtualSimulation(videoSpeed)"
              >
                <Play class="w-3.5 h-3.5" />
                实时模拟复原（{{ videoSpeed }}×）
              </button>
              <button
                v-else
                type="button"
                class="flex-1 h-9 px-3 rounded-xl bg-rose-600 text-white text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-90"
                @click="smartStore.stopVirtualSimulation()"
              >
                <Square class="w-3.5 h-3.5" />
                停止模拟
              </button>
            </div>

            <!-- Scramble & Solution Preview -->
            <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 flex flex-col gap-2">
              <div>
                <div class="flex items-center justify-between text-[11px] font-semibold text-[var(--text-muted)] mb-1">
                  <span>打乱步骤（Scramble）</span>
                  <span v-if="smartStore.draftInspection" class="font-mono">观察：{{ smartStore.draftInspection }}</span>
                </div>
                <p class="font-mono text-[11.5px] text-[var(--text-primary)] leading-relaxed break-words">
                  {{ smartStore.draftScramble || '（未提供打乱步骤）' }}
                </p>
              </div>

              <div class="pt-2 border-t border-[var(--border-subtle)]">
                <div class="flex items-center justify-between text-[11px] font-semibold text-[var(--text-muted)] mb-1.5">
                  <span>还原步骤（Solution · {{ solutionTokens.length }} 步）</span>
                  <span class="font-mono">{{ draftTps }} TPS</span>
                </div>
                <div class="flex flex-wrap gap-1 max-h-[135px] overflow-y-auto">
                  <span
                    v-for="(tok, idx) in solutionTokens"
                    :key="`${idx}-${tok}`"
                    class="px-1.5 py-0.5 rounded font-mono text-[11px] transition-colors"
                    :class="
                      idx === smartStore.activeSimMoveIndex
                        ? 'bg-[var(--accent)] text-[var(--accent-fg, #ffffff)] font-bold'
                        : idx < smartStore.activeSimMoveIndex
                          ? 'bg-[var(--bg-surface-muted)] text-[var(--text-primary)] font-medium'
                          : 'text-[var(--text-muted)]'
                    "
                  >
                    {{ tok }}
                  </span>
                </div>
              </div>
            </div>

            <div class="grid grid-cols-2 gap-2">
              <button
                type="button"
                class="h-9 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[12px] font-medium text-[var(--accent)] inline-flex items-center justify-center gap-1.5 hover:border-[var(--accent)] transition-colors"
                @click="openAiTabAndAnalyze"
              >
                <Sparkles class="w-3.5 h-3.5" />
                <span>AI 分析成绩</span>
              </button>
              <button
                type="button"
                class="h-9 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[12px] font-medium text-[var(--text-primary)] inline-flex items-center justify-center gap-1.5 hover:border-[var(--accent)] transition-colors"
                @click="activeRightTab = 'export'"
              >
                <span>导出高清视频</span>
                <ArrowRight class="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <!-- TAB 2: L1–L3 AI Solve Analysis & External LLM Gateway -->
          <div v-else-if="activeRightTab === 'ai'" data-testid="ai-analysis-panel" class="p-4 flex flex-col gap-3 max-h-[680px] overflow-y-auto cb-scroll">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-1.5 min-w-0">
                <Sparkles class="w-4 h-4 text-[var(--accent)] shrink-0" />
                <h2 class="text-[13.5px] font-semibold text-[var(--text-primary)] truncate">L1–L3 AI 复原分析</h2>
              </div>
              <div class="flex items-center gap-1.5">
                <span
                  class="text-[10.5px] px-2 py-0.5 rounded-full border font-medium"
                  :class="
                    smartStore.aiConfig.enabled
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-muted)]'
                  "
                >
                  {{ smartStore.aiConfig.enabled ? `${smartStore.aiConfig.model || '外部模型'}` : '本地离线引擎' }}
                </span>
                <button
                  type="button"
                  data-testid="toggle-ai-config-btn"
                  class="h-7 px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 transition-colors"
                  :class="
                    showAiConfigDrawer
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)] hover:border-[var(--accent)]'
                  "
                  @click="showAiConfigDrawer = !showAiConfigDrawer"
                >
                  <SlidersHorizontal class="w-3 h-3" />
                  模型配置
                </button>
              </div>
            </div>

            <!-- Collapsible External LLM Config Drawer (synced with SettingsView) -->
            <AiModelConfigCard v-if="showAiConfigDrawer" compact @saved="showAiConfigDrawer = false" />

            <button
              type="button"
              data-testid="run-ai-analysis-btn"
              class="w-full h-9 px-4 rounded-xl bg-[var(--accent)] text-[var(--accent-fg, #ffffff)] text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-90 disabled:opacity-60 shrink-0"
              :disabled="smartStore.aiAnalyzing"
              @click="handleRunAiAnalysis"
            >
              <Sparkles class="w-3.5 h-3.5" />
              {{
                smartStore.aiAnalyzing
                  ? smartStore.aiConfig.enabled
                    ? '正在测算 L1/L2 并请求外部大模型生成 L3...'
                    : '正在执行本地 L1–L3 精准诊断...'
                  : '执行 L1–L3 深度分析'
              }}
            </button>

            <template v-if="smartStore.aiReport">
              <!-- External LLM Fallback Notice if any -->
              <div
                v-if="smartStore.aiReport.llmMeta.fallbackReason"
                class="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200 leading-relaxed"
              >
                {{ smartStore.aiReport.llmMeta.fallbackReason }}
              </div>

              <!-- L1: Process Breakdown & Observation Pause Analysis -->
              <div data-testid="ai-l1-section" class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 flex flex-col gap-2.5">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-[12px] font-bold text-[var(--text-primary)]">L1 · 还原过程与停顿观察</span>
                  <span class="text-[10.5px] font-mono text-[var(--text-muted)]">
                    {{ smartStore.aiReport.l1.timingSource === 'smart-cube-timestamps' ? '真实逐动时间戳' : '按步数估算' }}
                  </span>
                </div>

                <!-- CFOP 4-Phase Stacked Bar -->
                <div class="h-2.5 w-full rounded-full overflow-hidden flex bg-[var(--bg-surface-muted)]">
                  <div
                    v-for="ph in smartStore.aiReport.l1.phases"
                    :key="ph.id"
                    :style="{ width: `${Math.max(ph.sharePercent, ph.moveCount > 0 ? 4 : 0)}%`, backgroundColor: PHASE_COLORS[ph.id] }"
                    :title="`${ph.label}: ${(ph.durationMs / 1000).toFixed(2)}s (${ph.sharePercent}%)`"
                  />
                </div>

                <!-- 4-Phase Cards (F2L Highlighted) -->
                <div class="grid grid-cols-2 gap-1.5">
                  <div
                    v-for="ph in smartStore.aiReport.l1.phases"
                    :key="ph.id"
                    :data-testid="`ai-phase-${ph.id}`"
                    class="rounded-lg border p-2 flex flex-col gap-0.5"
                    :class="
                      ph.id === 'f2l'
                        ? 'border-orange-500/40 bg-orange-500/5'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'
                    "
                  >
                    <div class="flex items-center justify-between gap-1">
                      <span class="text-[10.5px] font-semibold text-[var(--text-primary)] inline-flex items-center gap-1">
                        <span class="w-2 h-2 rounded-full" :style="{ backgroundColor: PHASE_COLORS[ph.id] }" />
                        {{ ph.label }}
                      </span>
                      <span class="text-[9.5px] px-1.5 py-0.5 rounded font-semibold" :class="ratingBadgeClass(ph.rating)">
                        {{ ratingLabel(ph.rating) }}
                      </span>
                    </div>
                    <div class="flex items-baseline justify-between font-mono">
                      <span class="text-[13px] font-bold text-[var(--text-primary)]">{{ (ph.durationMs / 1000).toFixed(2) }}s</span>
                      <span class="text-[10.5px] text-[var(--text-muted)]">{{ ph.sharePercent }}% · {{ ph.moveCount }}步</span>
                    </div>
                  </div>
                </div>

                <!-- L1 Pause Telemetry Strip -->
                <div class="grid grid-cols-3 gap-1.5 pt-1 border-t border-[var(--border-subtle)] text-center">
                  <div class="rounded-lg bg-[var(--bg-surface)] px-2 py-1.5 border border-[var(--border-subtle)]">
                    <div class="text-[10px] text-[var(--text-muted)]">观察停顿总时长</div>
                    <div class="font-mono text-[12px] font-bold text-[var(--text-primary)] mt-0.5">
                      {{ (smartStore.aiReport.l1.totalPauseMs / 1000).toFixed(2) }}s
                    </div>
                  </div>
                  <div class="rounded-lg bg-[var(--bg-surface)] px-2 py-1.5 border border-[var(--border-subtle)]">
                    <div class="text-[10px] text-[var(--text-muted)]">停顿次数 / 占比</div>
                    <div class="font-mono text-[12px] font-bold text-[var(--text-primary)] mt-0.5">
                      {{ smartStore.aiReport.l1.pauseCount }}次 · {{ smartStore.aiReport.l1.pauseSharePercent }}%
                    </div>
                  </div>
                  <div class="rounded-lg bg-[var(--bg-surface)] px-2 py-1.5 border border-[var(--border-subtle)]">
                    <div class="text-[10px] text-[var(--text-muted)]">最长停顿 (阈值{{ smartStore.aiReport.l1.effectivePauseThresholdMs }}ms)</div>
                    <div class="font-mono text-[12px] font-bold text-[var(--accent)] mt-0.5">
                      {{ (smartStore.aiReport.l1.longestPauseMs / 1000).toFixed(2) }}s
                    </div>
                  </div>
                </div>

                <p
                  v-if="smartStore.aiReport.l1.llmInsight"
                  class="rounded-lg bg-[var(--accent-soft)] px-2.5 py-2 text-[11.5px] text-[var(--text-primary)] leading-relaxed"
                >
                  <strong>AI L1 点评：</strong>{{ smartStore.aiReport.l1.llmInsight }}
                </p>
              </div>

              <!-- L2: Execution Fluency & Error Count Analysis -->
              <div data-testid="ai-l2-section" class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 flex flex-col gap-2">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-[12px] font-bold text-[var(--text-primary)]">L2 · 手法连贯性与错误次数</span>
                  <span class="text-[10.5px] text-[var(--text-muted)]">{{ smartStore.aiReport.l2.tpsStabilityLabel }}</span>
                </div>

                <div class="grid grid-cols-2 gap-1.5">
                  <div class="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2">
                    <div class="text-[10px] text-[var(--text-muted)]">手法连贯评分</div>
                    <div class="font-mono text-[15px] font-bold text-[var(--accent)] mt-0.5">
                      {{ smartStore.aiReport.l2.fluencyScore }} <span class="text-[10.5px] font-normal text-[var(--text-muted)]">/ 100</span>
                    </div>
                  </div>
                  <div class="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2">
                    <div class="text-[10px] text-[var(--text-muted)]">净手速 / 综合手速</div>
                    <div class="font-mono text-[13px] font-bold text-[var(--text-primary)] mt-0.5">
                      {{ smartStore.aiReport.l2.executionTps }} / {{ smartStore.aiReport.l2.overallTps }} TPS
                    </div>
                  </div>
                  <div class="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2">
                    <div class="text-[10px] text-[var(--text-muted)]">错误总次数（回退/未合并/AUF）</div>
                    <div
                      class="font-mono text-[14px] font-bold mt-0.5"
                      :class="smartStore.aiReport.l2.totalErrorCount > 0 ? 'text-rose-500' : 'text-emerald-600 dark:text-emerald-400'"
                    >
                      {{ smartStore.aiReport.l2.totalErrorCount }} 次
                      <span class="text-[10px] font-normal text-[var(--text-muted)]">
                        ({{ smartStore.aiReport.l2.backtrackCount }}/{{ smartStore.aiReport.l2.unmergedSameFaceCount }}/{{ smartStore.aiReport.l2.excessiveAufCount }})
                      </span>
                    </div>
                  </div>
                  <div class="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2">
                    <div class="text-[10px] text-[var(--text-muted)]">整体换手 (x/y/z)</div>
                    <div class="font-mono text-[14px] font-bold text-[var(--text-primary)] mt-0.5">
                      {{ smartStore.aiReport.l2.rotationCount }} 次
                    </div>
                  </div>
                </div>

                <div
                  v-if="smartStore.aiReport.l2.errorDetails.length > 0"
                  class="rounded-lg border border-rose-500/25 bg-rose-500/5 px-2.5 py-1.5 text-[11px] text-rose-600 dark:text-rose-400 space-y-0.5"
                >
                  <div v-for="(err, idx) in smartStore.aiReport.l2.errorDetails.slice(0, 4)" :key="idx">• {{ err }}</div>
                </div>

                <p
                  v-if="smartStore.aiReport.l2.llmInsight"
                  class="rounded-lg bg-[var(--accent-soft)] px-2.5 py-2 text-[11.5px] text-[var(--text-primary)] leading-relaxed"
                >
                  <strong>AI L2 点评：</strong>{{ smartStore.aiReport.l2.llmInsight }}
                </p>
              </div>

              <!-- L3: Coach Summary, Optimization Tips & Targeted Drills -->
              <div data-testid="ai-l3-section" class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 flex flex-col gap-2.5">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-[12px] font-bold text-[var(--text-primary)]">L3 · 总结优化与专项练习</span>
                  <span class="text-[10px] font-mono text-[var(--text-muted)]">
                    {{ smartStore.aiReport.llmMeta.providerLabel }}{{ smartStore.aiReport.llmMeta.latencyMs ? ` · ${smartStore.aiReport.llmMeta.latencyMs}ms` : '' }}
                  </span>
                </div>

                <p class="text-[12px] text-[var(--text-secondary)] leading-relaxed">
                  {{ smartStore.aiReport.l3.summary }}
                </p>

                <!-- Optimization Suggestions -->
                <div class="flex flex-col gap-1.5">
                  <span class="text-[11px] font-semibold text-[var(--text-primary)]">优化解法建议</span>
                  <div
                    v-for="tip in smartStore.aiReport.l3.optimizationTips"
                    :key="tip.id"
                    class="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 text-[11.5px]"
                  >
                    <div class="font-semibold text-[var(--text-primary)]">{{ tip.title }}</div>
                    <p class="text-[var(--text-secondary)] mt-0.5 leading-relaxed">{{ tip.detail }}</p>
                  </div>
                </div>

                <!-- Targeted Practice Drills Linked to Formula Library -->
                <div class="flex flex-col gap-1.5">
                  <span class="text-[11px] font-semibold text-[var(--text-primary)] inline-flex items-center gap-1">
                    <Target class="w-3.5 h-3.5 text-[var(--accent)]" />
                    针对性练习方案（直达公式库）
                  </span>
                  <div
                    v-for="drill in smartStore.aiReport.l3.targetedDrills"
                    :key="drill.id"
                    class="rounded-lg border border-[var(--accent)]/30 bg-[var(--accent-soft)] p-2.5 flex flex-col gap-1"
                  >
                    <div class="flex items-center justify-between gap-2">
                      <span class="text-[11.5px] font-semibold text-[var(--text-primary)]">{{ drill.title }}</span>
                      <button
                        type="button"
                        class="shrink-0 text-[11px] font-semibold text-[var(--accent)] hover:underline"
                        @click="jumpToLibraryDrill(drill.targetModule)"
                      >
                        去练 {{ drill.targetModule }} →
                      </button>
                    </div>
                    <div class="text-[10.5px] text-[var(--text-secondary)]">{{ drill.reason }}</div>
                    <div class="text-[10.5px] text-[var(--text-muted)] leading-relaxed">{{ drill.goal }}</div>
                  </div>
                </div>

                <!-- Inspect Exact Structured Prompt Sent to LLM -->
                <div class="pt-1 border-t border-[var(--border-subtle)]">
                  <button
                    type="button"
                    class="text-[10.5px] text-[var(--text-muted)] hover:text-[var(--accent)]"
                    @click="showPromptScaffold = !showPromptScaffold"
                  >
                    {{ showPromptScaffold ? '收起' : '查看' }}发送给大模型的 L1–L2 结构化输入数据包
                  </button>
                  <pre
                    v-if="showPromptScaffold"
                    class="mt-1.5 p-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[10px] font-mono text-[var(--text-secondary)] whitespace-pre-wrap break-all max-h-32 overflow-y-auto"
                  >{{ smartStore.aiReport.llmPromptPayload }}</pre>
                </div>
              </div>
            </template>
          </div>

          <!-- TAB 3: Offline HD Solve Video Export Studio -->
          <div v-else-if="activeRightTab === 'export'" data-testid="video-export-panel" class="p-4 flex flex-col gap-3.5">
            <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
              <div class="text-[11px] text-[var(--text-muted)]">当前导出素材</div>
              <div class="text-[13px] font-semibold text-[var(--text-primary)] mt-0.5 truncate">{{ smartStore.draftTitle }}</div>
              <div class="text-[11px] font-mono text-[var(--text-secondary)] mt-1">
                {{ solutionTokens.length }} 步 · {{ (smartStore.draftDurationMs / 1000).toFixed(2) }}s · {{ draftTps }} TPS
              </div>
            </div>

            <!-- Aspect Ratio -->
            <div class="flex flex-col gap-1.5">
              <span class="text-[11.5px] font-medium text-[var(--text-muted)]">视频画幅（底部附带打乱 + 还原步骤）</span>
              <div class="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  class="h-9 rounded-lg border text-[12px] font-medium transition-colors"
                  :class="
                    videoAspect === 'landscape'
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
                  "
                  @click="videoAspect = 'landscape'"
                >
                  横屏 16:9（1280×720）
                </button>
                <button
                  type="button"
                  class="h-9 rounded-lg border text-[12px] font-medium transition-colors"
                  :class="
                    videoAspect === 'portrait'
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
                  "
                  @click="videoAspect = 'portrait'"
                >
                  竖屏 9:16（720×1280）
                </button>
              </div>
            </div>

            <!-- Speed + Theme + Format -->
            <div class="grid grid-cols-2 gap-2.5">
              <div class="flex flex-col gap-1.5">
                <span class="text-[11.5px] font-medium text-[var(--text-muted)]">播放倍速</span>
                <div class="grid grid-cols-3 gap-1">
                  <button
                    v-for="spd in [0.25, 0.5, 1]"
                    :key="spd"
                    type="button"
                    class="h-8 rounded-lg border text-[11.5px] font-mono font-medium transition-colors"
                    :class="
                      videoSpeed === spd
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-bold'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
                    "
                    @click="videoSpeed = spd"
                  >
                    {{ spd }}×
                  </button>
                </div>
              </div>

              <div class="flex flex-col gap-1.5">
                <span class="text-[11.5px] font-medium text-[var(--text-muted)]">视频配色与格式</span>
                <div class="grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    class="h-8 rounded-lg border text-[11.5px] font-medium"
                    :class="
                      videoTheme === 'dark'
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
                    "
                    @click="videoTheme = videoTheme === 'dark' ? 'light' : 'dark'"
                  >
                    {{ videoTheme === 'dark' ? '深色' : '浅色' }}
                  </button>
                  <button
                    type="button"
                    class="h-8 rounded-lg border text-[11.5px] font-mono font-medium"
                    :class="
                      videoFormat === 'mp4'
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
                    "
                    :disabled="!mp4Supported"
                    :title="mp4Supported ? '切换 WebM / MP4 封装' : '当前 Chromium 仅支持原生 WebM 编码'"
                    @click="videoFormat = videoFormat === 'webm' && mp4Supported ? 'mp4' : 'webm'"
                  >
                    {{ videoFormat.toUpperCase() }}
                  </button>
                </div>
              </div>
            </div>

            <div class="flex items-center gap-2 pt-1">
              <button
                type="button"
                class="flex-1 h-10 px-4 rounded-xl bg-[var(--accent)] text-[var(--accent-fg, #ffffff)] text-[13px] font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-60"
                :disabled="isExporting"
                @click="handleExportVideo"
              >
                <Download class="w-4 h-4" />
                {{ isExporting ? `正在离线渲染 ${exportProgress}%...` : '导出复原视频（含打乱与步骤）' }}
              </button>
              <button
                v-if="isExporting"
                type="button"
                class="h-10 px-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[12px] font-medium"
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

            <p v-if="exportStatusText" class="text-[11.5px] text-[var(--text-secondary)] leading-relaxed break-all">
              {{ exportStatusText }}
            </p>

            <div v-if="previewVideoUrl" class="flex flex-col gap-1.5 pt-2 border-t border-[var(--border-subtle)]">
              <div class="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                <span class="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                  <CheckCircle2 class="w-3.5 h-3.5" />
                  成片本地预览
                </span>
                <span class="font-mono">{{ previewVideoMeta }}</span>
              </div>
              <video
                :src="previewVideoUrl"
                controls
                playsinline
                class="w-full max-h-[240px] rounded-xl border border-[var(--border-subtle)] bg-black"
              />
            </div>
          </div>

          <!-- TAB 3: Phone Web Gyroscope & Latency Testbench (with Offline QR Code) -->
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
                    : 'bg-[var(--accent)] text-[var(--accent-fg, #ffffff)]'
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
                <span class="font-mono text-[11.5px] text-[var(--text-primary)] truncate select-all">{{ activePhoneUrl }}</span>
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
          请转动智能魔方唤醒蓝牙广播，保持魔方靠近电脑。
        </p>

        <div class="max-h-60 overflow-y-auto flex flex-col gap-1.5">
          <div
            v-if="smartStore.discoveredBleDevices.length === 0"
            class="py-6 text-center text-[12px] text-[var(--text-muted)]"
          >
            正在通过 BlueZ 扫描 BLE 设备...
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
              <div class="text-[10.5px] font-mono text-[var(--text-muted)] truncate">{{ dev.deviceId }}</div>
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
  </section>
</template>
