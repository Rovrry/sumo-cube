<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  Bluetooth,
  BluetoothConnected,
  Camera,
  CheckCircle2,
  Compass,
  Cpu,
  Download,
  Film,
  Layers,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Square,
  Video,
  WifiOff,
  X
} from 'lucide-vue-next'
import Cube2DNet from '@/components/smartcube/Cube2DNet.vue'
import {
  applyMoveToCubies,
  cloneCubies,
  projectCubiesToQuads,
  projectMoveArrows3D,
  projectReferencePlane3D,
  type Cubie3D
} from '@/core/cube3dEngine'
import { expandFormulaMoves, invertMoveToken } from '@/core/cubeSimulator'
import { identifySmartCubeBrand, SMART_CUBE_PROFILES } from '@/core/smartCubeProtocols'
import {
  exportSolveToVideoBlob,
  pickSupportedVideoMimeType,
  type VideoAspectMode,
  type VideoThemeMode
} from '@/core/solveVideoExporter'
import { formatTimerMs } from '@/core/cubeTimer'
import { WORLD_RECORD_PRESETS } from '@/data/presets/worldRecords'
import { useSettingStore } from '@/stores/settingStore'
import { useSmartCubeStore } from '@/stores/smartCubeStore'
import { platformBridge } from '@/utils/platformBridge'

const smartStore = useSmartCubeStore()
const settingStore = useSettingStore()

// Camera & 3D stage state
const DEFAULT_YAW = -0.56
const DEFAULT_PITCH = 0.44
const canvasRef = ref<HTMLCanvasElement | null>(null)
const baseYaw = ref(DEFAULT_YAW)
const basePitch = ref(DEFAULT_PITCH)
const zoom = ref(1.02)
const showRefPlane = ref(true)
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

// MAC hint input for encrypted BLE cubes
const showMacBox = ref(false)
const macHint = ref('')

// Custom draft editing toggle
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

const deg = (rad: number) => `${Math.round((rad * 180) / Math.PI)}°`

// Watch incoming moves to trigger smooth 135ms turn animation on 3D posture stage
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
      durationMs: smartStore.isSimulating ? Math.max(70, Math.min(180, Math.round(130 / Math.max(0.25, smartStore.simulationSpeed)))) : 135
    }
  }
)

function drawStageFrame(now: number): void {
  const canvas = canvasRef.value
  if (canvas) {
    const rect = canvas.getBoundingClientRect()
    const cssW = Math.max(260, Math.floor(rect.width || 560))
    const cssH = Math.max(260, Math.floor(rect.height || 360))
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
    if (ctx) {
      ctx.save()
      ctx.scale(dpr, dpr)
      ctx.clearRect(0, 0, cssW, cssH)

      // Lerp gyro angles smoothly for jitter-free posture tracking
      const target = smartStore.calibratedGyro
      smoothGyro.yaw += (target.yaw - smoothGyro.yaw) * 0.22
      smoothGyro.pitch += (target.pitch - smoothGyro.pitch) * 0.22
      smoothGyro.roll += (target.roll - smoothGyro.roll) * 0.22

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

      // Optional grounded reference platform + canonical Front frame
      if (showRefPlane.value) {
        const refPlane = projectReferencePlane3D(projOpts)
        ctx.save()
        ctx.beginPath()
        refPlane.floorPlateQuad.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)))
        ctx.closePath()
        ctx.fillStyle = isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(15, 23, 42, 0.05)'
        ctx.fill()
        ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.24)' : 'rgba(15, 23, 42, 0.16)'
        ctx.lineWidth = 1.2
        ctx.stroke()

        ctx.beginPath()
        refPlane.floorPointer.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)))
        ctx.closePath()
        ctx.fillStyle = '#16A34A'
        ctx.fill()

        ctx.fillStyle = isDark ? '#94A3B8' : '#475569'
        ctx.font = '600 11px "Inter", sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText('F 正面参考', refPlane.floorLabelPos[0], refPlane.floorLabelPos[1])
        ctx.restore()
      }

      // Draw 3D cubie quads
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

      // Draw directional 3D move arrow during active turn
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
  zoom.value = 1.02
}

function handleSelectPreset(presetId: string): void {
  showCustomEditor.value = false
  smartStore.loadWorldRecordPreset(presetId)
}

function handleSwitchCustom(): void {
  showCustomEditor.value = true
  smartStore.selectedPresetId = 'custom'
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
  <section class="flex-1 h-full overflow-y-auto bg-[var(--bg-canvas)]">
    <div class="max-w-[1440px] mx-auto px-5 lg:px-7 py-5 flex flex-col gap-4">
      <!-- Top Header & Connection Control Bar -->
      <header class="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex flex-col gap-3">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
              <Cpu class="w-5 h-5" />
            </div>
            <div class="min-w-0">
              <div class="flex items-center gap-2 flex-wrap">
                <h1 class="text-[18px] font-bold tracking-tight text-[var(--text-primary)]">CubeBridge 智能魔方</h1>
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
                  <span
                    class="w-1.5 h-1.5 rounded-full"
                    :class="smartStore.isConnected ? 'bg-emerald-500' : 'bg-slate-400'"
                  />
                  {{
                    smartStore.isConnected
                      ? `${smartStore.brandLabel}`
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
              <p class="text-[12px] text-[var(--text-muted)] mt-0.5">
                多品牌 BLE 直连 + CubeBridge 网关兼容 · 54 色实时体态同步与高清复原视频离线导出
              </p>
            </div>
          </div>

          <!-- Primary Connection Buttons -->
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              class="h-9 px-3.5 rounded-xl bg-[var(--accent)] text-[var(--accent-fg, #ffffff)] text-[12px] font-semibold inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity"
              @click="smartStore.connectBluetooth(macHint)"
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
              class="h-9 px-3.5 rounded-xl border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)] text-[12px] font-semibold inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity"
              @click="smartStore.connectVirtualCube()"
            >
              <BluetoothConnected class="w-4 h-4" />
              启动虚拟智能魔方（无硬件测试）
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

        <!-- Optional MAC Address Input Row + Supported Protocols Strip -->
        <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="text-[11px] font-medium text-[var(--text-muted)] mr-1">支持协议：</span>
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

        <p
          v-if="smartStore.errorMessage"
          class="text-[12px] text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2"
        >
          {{ smartStore.errorMessage }}
        </p>
      </header>

      <!-- Main 2-Column Studio Body -->
      <div class="grid grid-cols-1 xl:grid-cols-[minmax(0,1.25fr)_430px] gap-4 items-start">
        <!-- LEFT COLUMN: Live 3D Posture + 54-Sticker 2D Net + Manual Test Controls -->
        <div class="flex flex-col gap-4 min-w-0">
          <!-- 3D Real-Time Posture Card -->
          <div class="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
            <div class="px-4 py-3 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <Camera class="w-4 h-4 text-[var(--accent)]" />
                <h2 class="text-[14px] font-semibold text-[var(--text-primary)]">实时魔方体态（3D + 陀螺仪）</h2>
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
                  class="h-7 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] text-[11px] font-medium hover:border-[var(--accent)]"
                  @click="showRefPlane = !showRefPlane"
                >
                  参考面：{{ showRefPlane ? '显' : '隐' }}
                </button>
                <button
                  type="button"
                  class="h-7 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] text-[11px] font-medium inline-flex items-center gap-1 hover:border-[var(--accent)]"
                  @click="smartStore.resetCubeToSolved()"
                >
                  <RotateCcw class="w-3.5 h-3.5" />
                  重置复原态
                </button>
              </div>
            </div>

            <!-- Interactive 3D Canvas Stage -->
            <div class="relative h-[370px] sm:h-[420px] bg-[var(--bg-canvas)] select-none">
              <canvas
                ref="canvasRef"
                class="w-full h-full block cursor-grab active:cursor-grabbing"
                @pointerdown="handlePointerDown"
                @pointermove="handlePointerMove"
                @pointerup="handlePointerUp"
                @pointercancel="handlePointerUp"
                @wheel="handleWheel"
              />

              <!-- Top-Left Live HUD -->
              <div class="pointer-events-none absolute top-3 left-3 flex flex-col gap-1.5">
                <div class="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] font-mono text-[var(--text-secondary)]">
                  <span>Yaw {{ deg(smartStore.calibratedGyro.yaw) }}</span>
                  <span class="opacity-40">|</span>
                  <span>Pitch {{ deg(smartStore.calibratedGyro.pitch) }}</span>
                  <span class="opacity-40">|</span>
                  <span>Roll {{ deg(smartStore.calibratedGyro.roll) }}</span>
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

              <!-- Bottom Hint -->
              <div class="pointer-events-none absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                <span>鼠标拖拽旋转视角 · 滚轮缩放（{{ Math.round(zoom * 100) }}%）</span>
                <span>{{ smartStore.recordedMoves.length }} 步已同步</span>
              </div>
            </div>
          </div>

          <!-- Bottom Row: 54-Sticker 2D Net + Manual Test Keypad & Live Event Log -->
          <div class="grid grid-cols-1 md:grid-cols-[270px_minmax(0,1fr)] gap-4">
            <div class="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex flex-col items-center justify-center gap-2">
              <div class="w-full flex items-center justify-between mb-1">
                <span class="text-[12px] font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5">
                  <Layers class="w-3.5 h-3.5 text-[var(--accent)]" />
                  54 色展开态
                </span>
                <span class="text-[10px] font-mono text-[var(--text-muted)]">3×3×3</span>
              </div>
              <Cube2DNet :grid="smartStore.facesGrid" />
            </div>

            <div class="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex flex-col gap-3 min-w-0">
              <div class="flex items-center justify-between gap-2">
                <span class="text-[12px] font-semibold text-[var(--text-primary)]">手动步进测试 & 实时事件流</span>
                <button
                  v-if="smartStore.recordedMoves.length > 0"
                  type="button"
                  class="text-[11px] font-medium text-[var(--accent)] hover:underline"
                  @click="smartStore.useRecordedMovesAsDraft()"
                >
                  将已同步步骤填入视频导出 →
                </button>
              </div>

              <!-- Manual Move Keypad -->
              <div class="grid grid-cols-6 gap-1.5">
                <button
                  v-for="mv in quickManualMoves"
                  :key="mv"
                  type="button"
                  class="h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] font-mono text-[12px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors"
                  @click="smartStore.triggerManualMove(mv)"
                >
                  {{ mv }}
                </button>
              </div>

              <!-- Live Event Stream -->
              <div class="flex-1 min-h-[82px] max-h-[115px] overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-[11px]">
                <div v-if="smartStore.moveLog.length === 0" class="text-[var(--text-muted)] py-2">
                  等待智能魔方转动事件（或点击上方按钮 / 右侧“实时模拟复原”测试）
                </div>
                <div
                  v-for="ev in smartStore.moveLog.slice(0, 18)"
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

        <!-- RIGHT COLUMN: World Record Testbench + HD Video Export Studio -->
        <div class="flex flex-col gap-4 min-w-0">
          <!-- Card 1: World Record Presets & Live Simulation -->
          <div class="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex flex-col gap-3">
            <div class="flex items-center justify-between gap-2">
              <h2 class="text-[14px] font-semibold text-[var(--text-primary)]">世界纪录测试案例与自定义复原</h2>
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

            <!-- 3 Verified World Record Preset Pills -->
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

            <!-- Custom Scramble & Solution Editor -->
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
                placeholder="输入自己的还原步骤（空格分隔，如 R U R' U' ...）"
                class="w-full p-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11.5px] font-mono text-[var(--text-primary)]"
              />
            </div>

            <!-- Live Simulation Controls -->
            <div class="flex flex-wrap items-center gap-2 pt-1">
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
                class="flex-1 h-9 px-3.5 rounded-xl bg-[var(--accent)] text-[var(--accent-fg, #ffffff)] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-90"
                @click="smartStore.startVirtualSimulation(videoSpeed)"
              >
                <Play class="w-3.5 h-3.5" />
                实时模拟智能魔方复原
              </button>
              <button
                v-else
                type="button"
                class="flex-1 h-9 px-3.5 rounded-xl bg-rose-600 text-white text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-90"
                @click="smartStore.stopVirtualSimulation()"
              >
                <Square class="w-3.5 h-3.5" />
                停止模拟
              </button>
            </div>

            <!-- Scramble & Solution Subtitle Preview (matching exported video bottom area) -->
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
                <div class="flex flex-wrap gap-1 max-h-[108px] overflow-y-auto">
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
          </div>

          <!-- Card 2: Offline HD Solve Video Export Studio -->
          <div class="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex flex-col gap-3">
            <div class="flex items-center gap-2">
              <Film class="w-4 h-4 text-[var(--accent)]" />
              <h2 class="text-[14px] font-semibold text-[var(--text-primary)]">复原视频导出（含底部打乱与还原步骤）</h2>
            </div>

            <!-- Aspect Ratio -->
            <div class="flex flex-col gap-1.5">
              <span class="text-[11px] font-medium text-[var(--text-muted)]">视频画幅</span>
              <div class="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  class="h-8 rounded-lg border text-[11.5px] font-medium transition-colors"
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
                  class="h-8 rounded-lg border text-[11.5px] font-medium transition-colors"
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
                <span class="text-[11px] font-medium text-[var(--text-muted)]">播放倍速</span>
                <div class="grid grid-cols-3 gap-1">
                  <button
                    v-for="spd in [0.25, 0.5, 1]"
                    :key="spd"
                    type="button"
                    class="h-7 rounded-lg border text-[11px] font-mono font-medium transition-colors"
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
                <span class="text-[11px] font-medium text-[var(--text-muted)]">视频配色与格式</span>
                <div class="grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    class="h-7 rounded-lg border text-[11px] font-medium"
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
                    class="h-7 rounded-lg border text-[11px] font-mono font-medium"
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

            <!-- Export Action + Progress -->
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

            <!-- Instant Video Preview Player after Rendering -->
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
        </div>
      </div>
    </div>

    <!-- Electron Linux In-App Bluetooth Device Picker Modal -->
    <div
      v-if="smartStore.blePickerVisible"
      class="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
    >
      <div class="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-xl flex flex-col gap-3">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-2">
            <Video class="w-4 h-4 text-[var(--accent)] hidden" />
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
          请转动智能魔方唤醒蓝牙广播，或打开 ESP32 CubeBridge 网关电源。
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
