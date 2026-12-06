import {
  applyMoveToCubies,
  createSolvedCubies,
  projectCubiesToQuads,
  projectMoveArrows3D,
  projectReferencePlane3D,
  type Cubie3D
} from '@/core/cube3dEngine'
import { expandFormulaMoves } from '@/core/cubeSimulator'
import { formatTimerMs } from '@/core/cubeTimer'

export type VideoAspectMode = 'landscape' | 'portrait'
export type VideoThemeMode = 'dark' | 'light'

export interface VideoDimensions {
  width: number
  height: number
}

export interface VideoLayoutRect {
  x: number
  y: number
  width: number
  height: number
}

export interface VideoCanvasLayout {
  width: number
  height: number
  headerBox: VideoLayoutRect
  stageBox: VideoLayoutRect
  captionBox: VideoLayoutRect
}

export interface TimelineSegment {
  index: number
  move: string
  startMs: number
  endMs: number
}

export interface SolveVideoTimeline {
  moves: string[]
  segments: TimelineSegment[]
  leadInMs: number
  holdEndMs: number
  solveDurationMs: number
  totalDurationMs: number
}

export interface VideoExportOptions {
  title: string
  subtitle?: string
  dateLabel?: string
  scramble: string
  inspection?: string
  solution: string
  solveDurationMs: number
  playbackSpeed: number // 0.25 | 0.5 | 1
  aspect: VideoAspectMode
  theme: VideoThemeMode
  preferredFormat?: 'webm' | 'mp4'
  fps?: number
  showArrows?: boolean
  onProgress?: (percent: number) => void
  signal?: AbortSignal
}

export interface VideoExportResult {
  blob: Blob
  mimeType: string
  extension: 'webm' | 'mp4'
  width: number
  height: number
  durationMs: number
}

export function getVideoDimensions(aspect: VideoAspectMode): VideoDimensions {
  return aspect === 'portrait' ? { width: 720, height: 1280 } : { width: 1280, height: 720 }
}

export function computeVideoCanvasLayout(aspect: VideoAspectMode): VideoCanvasLayout {
  const { width, height } = getVideoDimensions(aspect)
  if (aspect === 'portrait') {
    const pad = 28
    const headerH = 92
    const captionH = 380
    const stageY = pad + headerH + 14
    const stageH = height - stageY - captionH - pad - 16
    return {
      width,
      height,
      headerBox: { x: pad, y: pad, width: width - pad * 2, height: headerH },
      stageBox: { x: pad, y: stageY, width: width - pad * 2, height: stageH },
      captionBox: { x: pad, y: stageY + stageH + 16, width: width - pad * 2, height: captionH }
    }
  }

  const pad = 28
  const headerH = 72
  const captionH = 178
  const stageY = pad + headerH + 12
  const stageH = height - stageY - captionH - pad - 12
  return {
    width,
    height,
    headerBox: { x: pad, y: pad, width: width - pad * 2, height: headerH },
    stageBox: { x: pad, y: stageY, width: width - pad * 2, height: stageH },
    captionBox: { x: pad, y: stageY + stageH + 12, width: width - pad * 2, height: captionH }
  }
}

export function buildSolveTimeline(
  solutionText: string,
  solveDurationMs: number,
  playbackSpeed = 1
): SolveVideoTimeline {
  const moves = expandFormulaMoves(solutionText)
  const safeSpeed = Math.max(0.2, Math.min(2, playbackSpeed || 1))
  const leadInMs = 800
  const holdEndMs = 1400
  const baseSolveMs = Math.max(moves.length * 90, solveDurationMs || moves.length * 240)
  const scaledSolveMs = Math.round(baseSolveMs / safeSpeed)

  const segments: TimelineSegment[] = []
  if (moves.length > 0) {
    const perMove = scaledSolveMs / moves.length
    for (let i = 0; i < moves.length; i++) {
      const startMs = leadInMs + i * perMove
      segments.push({
        index: i,
        move: moves[i],
        startMs,
        endMs: startMs + perMove
      })
    }
  }

  return {
    moves,
    segments,
    leadInMs,
    holdEndMs,
    solveDurationMs: baseSolveMs,
    totalDurationMs: leadInMs + scaledSolveMs + holdEndMs
  }
}

export function pickSupportedVideoMimeType(preferred: 'webm' | 'mp4' = 'webm'): {
  mimeType: string
  extension: 'webm' | 'mp4'
} {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return { mimeType: 'video/webm', extension: 'webm' }
  }

  const mp4Candidates = ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=h264', 'video/mp4']
  const webmCandidates = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
  const ordered = preferred === 'mp4' ? [...mp4Candidates, ...webmCandidates] : [...webmCandidates, ...mp4Candidates]

  for (const mime of ordered) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return {
        mimeType: mime,
        extension: mime.startsWith('video/mp4') ? 'mp4' : 'webm'
      }
    }
  }
  return { mimeType: 'video/webm', extension: 'webm' }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath()
  if (ctx.roundRect) {
    ctx.roundRect(x, y, w, h, r)
  } else {
    ctx.rect(x, y, w, h)
  }
}

function drawWrappedMoveTokens(
  ctx: CanvasRenderingContext2D,
  tokens: string[],
  x: number,
  y: number,
  maxWidth: number,
  maxLines: number,
  activeIdx: number,
  completedCount: number,
  isDark: boolean,
  fontSize: number
) {
  ctx.font = `700 ${fontSize}px "JetBrains Mono", ui-monospace, SFMono-Regular, monospace`
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'

  const lineH = fontSize + 14
  const gapX = 8
  let curX = x
  let curY = y + lineH / 2
  let lineNo = 1

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]
    const tw = ctx.measureText(tok).width
    const pillW = tw + 12
    if (curX + pillW > x + maxWidth && curX > x) {
      lineNo++
      if (lineNo > maxLines) {
        ctx.fillStyle = isDark ? '#94A3B8' : '#64748B'
        ctx.fillText('…', Math.min(curX, x + maxWidth - 18), curY)
        break
      }
      curX = x
      curY += lineH
    }

    const isActive = i === activeIdx
    const isDone = i < completedCount

    if (isActive) {
      ctx.fillStyle = '#2563EB'
      drawRoundedRect(ctx, curX - 2, curY - fontSize / 2 - 4, pillW + 4, fontSize + 8, 6)
      ctx.fill()
      ctx.fillStyle = '#FFFFFF'
    } else if (isDone) {
      ctx.fillStyle = isDark ? 'rgba(56, 189, 248, 0.16)' : 'rgba(37, 99, 235, 0.12)'
      drawRoundedRect(ctx, curX, curY - fontSize / 2 - 3, pillW, fontSize + 6, 5)
      ctx.fill()
      ctx.fillStyle = isDark ? '#7DD3FC' : '#1D4ED8'
    } else {
      ctx.fillStyle = isDark ? '#CBD5E1' : '#334155'
    }

    ctx.fillText(tok, curX + 6, curY)
    curX += pillW + gapX
  }
}

export interface VideoFrameRenderContext {
  cubies: Cubie3D[]
  activeMove: { token: string; progress: number } | null
  completedMovesCount: number
  activeMoveIndex: number
  displayElapsedMs: number
  scrambleTokens: string[]
  solutionTokens: string[]
  layout: VideoCanvasLayout
  opts: VideoExportOptions
}

export function renderSolveVideoFrame(
  ctx: CanvasRenderingContext2D,
  frame: VideoFrameRenderContext
): void {
  const { layout, opts } = frame
  const { width, height, headerBox, stageBox, captionBox } = layout
  const isDark = opts.theme === 'dark'

  // 1. Crisp background
  ctx.fillStyle = isDark ? '#0B1120' : '#F4F6F9'
  ctx.fillRect(0, 0, width, height)

  const cardFill = isDark ? '#131C31' : '#FFFFFF'
  const cardBorder = isDark ? '#24324A' : '#E2E8F0'
  const textPrimary = isDark ? '#F8FAFC' : '#0F172A'
  const textMuted = isDark ? '#94A3B8' : '#64748B'

  // 2. Top Header Bar
  ctx.fillStyle = cardFill
  ctx.strokeStyle = cardBorder
  ctx.lineWidth = 1.5
  drawRoundedRect(ctx, headerBox.x, headerBox.y, headerBox.width, headerBox.height, 14)
  ctx.fill()
  ctx.stroke()

  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = textPrimary
  ctx.font = `700 ${opts.aspect === 'portrait' ? 22 : 20}px "Noto Sans SC", "Inter", system-ui, sans-serif`
  ctx.fillText(opts.title, headerBox.x + 20, headerBox.y + headerBox.height * 0.36)

  ctx.fillStyle = textMuted
  ctx.font = '500 13px "Noto Sans SC", "Inter", system-ui, sans-serif'
  const subText = [opts.subtitle, opts.dateLabel, `回放 ${opts.playbackSpeed}x`]
    .filter(Boolean)
    .join(' · ')
  ctx.fillText(subText, headerBox.x + 20, headerBox.y + headerBox.height * 0.72)

  // Right watermark pill
  ctx.textAlign = 'right'
  ctx.fillStyle = '#2563EB'
  ctx.font = '700 13px "JetBrains Mono", ui-monospace, monospace'
  ctx.fillText('CubeBase Linux · CubeBridge', headerBox.x + headerBox.width - 20, headerBox.y + headerBox.height * 0.5)

  // 3. Main 3D Stage Card
  ctx.fillStyle = cardFill
  ctx.strokeStyle = cardBorder
  drawRoundedRect(ctx, stageBox.x, stageBox.y, stageBox.width, stageBox.height, 16)
  ctx.fill()
  ctx.stroke()

  // Live Timer + Step Counter + TPS HUD inside Stage
  const liveTimeStr = formatTimerMs(frame.displayElapsedMs)
  const totalMoves = frame.solutionTokens.length
  const tps =
    frame.displayElapsedMs > 100
      ? (frame.completedMovesCount / (frame.displayElapsedMs / 1000)).toFixed(2)
      : '0.00'

  if (opts.aspect === 'landscape') {
    // Landscape: Cube left-center, big live telemetry on right side of stage
    const cubeAreaW = stageBox.width * 0.62
    const projOpts = {
      size: 3 as const,
      width: cubeAreaW,
      height: stageBox.height,
      yaw: -0.58,
      pitch: 0.46,
      zoom: 1.02,
      activeMove: frame.activeMove
    }

    ctx.save()
    ctx.translate(stageBox.x, stageBox.y)
    drawStageCubeAndGuides(ctx, frame.cubies, projOpts, isDark, opts.showArrows !== false)
    ctx.restore()

    const hudX = stageBox.x + cubeAreaW + 24
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    ctx.fillStyle = textMuted
    ctx.font = '600 13px "Noto Sans SC", system-ui, sans-serif'
    ctx.fillText('实时复原计时', hudX, stageBox.y + 68)

    ctx.fillStyle = frame.activeMove ? '#2563EB' : textPrimary
    ctx.font = '700 72px "JetBrains Mono", ui-monospace, monospace'
    ctx.fillText(liveTimeStr, hudX, stageBox.y + 92)

    ctx.fillStyle = textPrimary
    ctx.font = '600 18px "JetBrains Mono", ui-monospace, monospace'
    ctx.fillText(`步数  ${frame.completedMovesCount} / ${totalMoves}`, hudX, stageBox.y + 195)
    ctx.fillText(`手速  ${tps} TPS`, hudX, stageBox.y + 230)

    if (frame.activeMove) {
      ctx.fillStyle = '#2563EB'
      drawRoundedRect(ctx, hudX, stageBox.y + 276, 148, 38, 10)
      ctx.fill()
      ctx.fillStyle = '#FFFFFF'
      ctx.font = '700 17px "JetBrains Mono", ui-monospace, monospace'
      ctx.textBaseline = 'middle'
      ctx.fillText(`当前步：${frame.activeMove.token}`, hudX + 16, stageBox.y + 295)
    }
  } else {
    // Portrait 9:16: Big timer at top of stage, centered 3D cube below
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    ctx.fillStyle = frame.activeMove ? '#2563EB' : textPrimary
    ctx.font = '700 66px "JetBrains Mono", ui-monospace, monospace'
    ctx.fillText(liveTimeStr, stageBox.x + stageBox.width / 2, stageBox.y + 22)

    ctx.fillStyle = textMuted
    ctx.font = '600 15px "JetBrains Mono", ui-monospace, monospace'
    ctx.fillText(
      `步数 ${frame.completedMovesCount}/${totalMoves}   ·   ${tps} TPS${frame.activeMove ? `   ·   当前步 ${frame.activeMove.token}` : ''}`,
      stageBox.x + stageBox.width / 2,
      stageBox.y + 98
    )

    const cubeY = stageBox.y + 124
    const cubeH = stageBox.height - 132
    const projOpts = {
      size: 3 as const,
      width: stageBox.width,
      height: cubeH,
      yaw: -0.58,
      pitch: 0.46,
      zoom: 1.04,
      activeMove: frame.activeMove
    }
    ctx.save()
    ctx.translate(stageBox.x, cubeY)
    drawStageCubeAndGuides(ctx, frame.cubies, projOpts, isDark, opts.showArrows !== false)
    ctx.restore()
  }

  // 4. Bottom Dedicated Caption Box: Scramble + Own Solution (Step-Highlighted!)
  ctx.fillStyle = cardFill
  ctx.strokeStyle = cardBorder
  drawRoundedRect(ctx, captionBox.x, captionBox.y, captionBox.width, captionBox.height, 16)
  ctx.fill()
  ctx.stroke()

  const innerX = captionBox.x + 22
  const innerW = captionBox.width - 44
  const isPort = opts.aspect === 'portrait'

  // Section A: Scramble
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  ctx.fillStyle = '#10B981'
  ctx.font = '700 13px "Noto Sans SC", system-ui, sans-serif'
  ctx.fillText('打乱步骤 (Scramble)', innerX, captionBox.y + 16)

  ctx.fillStyle = textPrimary
  ctx.font = `600 ${isPort ? 17 : 15}px "JetBrains Mono", ui-monospace, monospace`
  const scrambleText = opts.scramble.trim() || '（无打乱公式）'
  if (isPort) {
    // Wrap scramble nicely across 2 lines in portrait
    const words = scrambleText.split(/\s+/)
    const mid = Math.ceil(words.length / 2)
    ctx.fillText(words.slice(0, mid).join(' '), innerX, captionBox.y + 38)
    if (words.length > mid) {
      ctx.fillText(words.slice(mid).join(' '), innerX, captionBox.y + 62)
    }
  } else {
    ctx.fillText(scrambleText, innerX, captionBox.y + 38, innerW)
  }

  // Divider
  const solHeaderY = captionBox.y + (isPort ? 98 : 68)
  ctx.strokeStyle = cardBorder
  ctx.beginPath()
  ctx.moveTo(innerX, solHeaderY - 8)
  ctx.lineTo(innerX + innerW, solHeaderY - 8)
  ctx.stroke()

  // Section B: Solution with live highlight
  ctx.fillStyle = '#2563EB'
  ctx.font = '700 13px "Noto Sans SC", system-ui, sans-serif'
  const inspSuffix = opts.inspection?.trim() ? `（观察起手：${opts.inspection.trim()}）` : ''
  ctx.fillText(`还原步骤 (Solution)${inspSuffix}`, innerX, solHeaderY)

  drawWrappedMoveTokens(
    ctx,
    frame.solutionTokens,
    innerX,
    solHeaderY + 24,
    innerW,
    isPort ? 7 : 3,
    frame.activeMoveIndex,
    frame.completedMovesCount,
    isDark,
    isPort ? 16 : 15
  )
}

function drawStageCubeAndGuides(
  ctx: CanvasRenderingContext2D,
  cubies: Cubie3D[],
  projOpts: {
    size: 2 | 3
    width: number
    height: number
    yaw: number
    pitch: number
    zoom: number
    activeMove: { token: string; progress: number } | null
  },
  isDark: boolean,
  showArrows: boolean
) {
  const refPlane = projectReferencePlane3D(projOpts)
  ctx.save()
  ctx.beginPath()
  ctx.moveTo(refPlane.floorPlateQuad[0][0], refPlane.floorPlateQuad[0][1])
  for (let i = 1; i < refPlane.floorPlateQuad.length; i++) {
    ctx.lineTo(refPlane.floorPlateQuad[i][0], refPlane.floorPlateQuad[i][1])
  }
  ctx.closePath()
  ctx.fillStyle = isDark ? 'rgba(16, 185, 129, 0.08)' : 'rgba(16, 185, 129, 0.07)'
  ctx.fill()
  ctx.strokeStyle = 'rgba(16, 185, 129, 0.35)'
  ctx.lineWidth = 1.2
  ctx.setLineDash([4, 4])
  ctx.stroke()
  ctx.setLineDash([])

  ctx.beginPath()
  ctx.moveTo(refPlane.floorPointer[0][0], refPlane.floorPointer[0][1])
  ctx.lineTo(refPlane.floorPointer[1][0], refPlane.floorPointer[1][1])
  ctx.lineTo(refPlane.floorPointer[2][0], refPlane.floorPointer[2][1])
  ctx.closePath()
  ctx.fillStyle = '#10B981'
  ctx.fill()
  ctx.restore()

  const quads = projectCubiesToQuads(cubies, projOpts)
  for (const q of quads) {
    ctx.beginPath()
    ctx.moveTo(q.points[0][0], q.points[0][1])
    for (let i = 1; i < q.points.length; i++) {
      ctx.lineTo(q.points[i][0], q.points[i][1])
    }
    ctx.closePath()
    ctx.fillStyle = q.fill
    ctx.fill()
    ctx.strokeStyle = q.stroke
    ctx.lineWidth = q.strokeWidth
    ctx.lineJoin = 'round'
    ctx.stroke()
  }

  if (showArrows && projOpts.activeMove) {
    const arrows = projectMoveArrows3D(projOpts.activeMove.token, projOpts)
    for (const arrow of arrows) {
      if (arrow.points.length < 2) continue
      ctx.save()
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.beginPath()
      ctx.moveTo(arrow.points[0][0], arrow.points[0][1])
      for (let i = 1; i < arrow.points.length; i++) {
        ctx.lineTo(arrow.points[i][0], arrow.points[i][1])
      }
      ctx.strokeStyle = isDark ? 'rgba(11,17,32,0.85)' : 'rgba(255,255,255,0.92)'
      ctx.lineWidth = 9
      ctx.stroke()
      ctx.strokeStyle = '#38BDF8'
      ctx.lineWidth = 4.5
      ctx.stroke()

      ctx.beginPath()
      ctx.moveTo(arrow.head[0][0], arrow.head[0][1])
      ctx.lineTo(arrow.head[1][0], arrow.head[1][1])
      ctx.lineTo(arrow.head[2][0], arrow.head[2][1])
      ctx.closePath()
      ctx.fillStyle = '#38BDF8'
      ctx.fill()
      ctx.restore()
    }
  }
}

/**
 * Renders and encodes a real-time 60fps offline HD solve video with Scramble + Solution captions.
 */
export async function exportSolveToVideoBlob(opts: VideoExportOptions): Promise<VideoExportResult> {
  if (typeof document === 'undefined' || typeof MediaRecorder === 'undefined') {
    throw new Error('当前环境不支持离线视频录制导出')
  }

  const layout = computeVideoCanvasLayout(opts.aspect)
  const canvas = document.createElement('canvas')
  canvas.width = layout.width
  canvas.height = layout.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法初始化视频渲染画布')

  const { mimeType, extension } = pickSupportedVideoMimeType(opts.preferredFormat ?? 'webm')
  const fps = opts.fps ?? 60
  const stream = canvas.captureStream(fps)
  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: 6_000_000
  })

  const chunks: BlobPart[] = []
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data)
  }

  // Build initial cubie state (Solved -> Scramble -> Inspection)
  let baseCubies = createSolvedCubies(3)
  const scrambleTokens = expandFormulaMoves(opts.scramble)
  for (const mv of scrambleTokens) {
    baseCubies = applyMoveToCubies(baseCubies, mv, 3)
  }
  const inspectionTokens = opts.inspection ? expandFormulaMoves(opts.inspection) : []
  for (const mv of inspectionTokens) {
    baseCubies = applyMoveToCubies(baseCubies, mv, 3)
  }

  const timeline = buildSolveTimeline(opts.solution, opts.solveDurationMs, opts.playbackSpeed)
  // Precompute cubie snapshots after each discrete move for O(1) frame lookup
  const statesByStep: Cubie3D[][] = [baseCubies]
  let cur = baseCubies
  for (const mv of timeline.moves) {
    cur = applyMoveToCubies(cur, mv, 3)
    statesByStep.push(cur)
  }

  const finishedPromise = new Promise<VideoExportResult>((resolve, reject) => {
    recorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop())
      const blob = new Blob(chunks, { type: mimeType })
      resolve({
        blob,
        mimeType,
        extension,
        width: layout.width,
        height: layout.height,
        durationMs: timeline.totalDurationMs
      })
    }
    recorder.onerror = () => {
      stream.getTracks().forEach((t) => t.stop())
      reject(new Error('视频编码过程中发生错误'))
    }
  })

  recorder.start(100)
  const startWall = performance.now()

  await new Promise<void>((resolve, reject) => {
    const tick = (now: number) => {
      if (opts.signal?.aborted) {
        try {
          recorder.stop()
        } catch {
          // ignore
        }
        reject(new Error('已取消视频导出'))
        return
      }

      const elapsedWall = now - startWall
      const progressPct = Math.min(100, Math.round((elapsedWall / timeline.totalDurationMs) * 100))
      opts.onProgress?.(progressPct)

      let completedMovesCount = 0
      let activeMoveIndex = -1
      let activeMove: { token: string; progress: number } | null = null
      let displayElapsedMs = 0

      if (elapsedWall < timeline.leadInMs) {
        displayElapsedMs = 0
      } else {
        const solveWallElapsed = elapsedWall - timeline.leadInMs
        const scaledTotalSolve = timeline.totalDurationMs - timeline.leadInMs - timeline.holdEndMs
        const ratio = scaledTotalSolve > 0 ? Math.min(1, solveWallElapsed / scaledTotalSolve) : 1
        displayElapsedMs = Math.round(ratio * timeline.solveDurationMs)

        let foundActive = false
        for (const seg of timeline.segments) {
          if (elapsedWall >= seg.endMs) {
            completedMovesCount = seg.index + 1
          } else if (elapsedWall >= seg.startMs) {
            completedMovesCount = seg.index
            activeMoveIndex = seg.index
            activeMove = {
              token: seg.move,
              progress: Math.max(0, Math.min(1, (elapsedWall - seg.startMs) / Math.max(1, seg.endMs - seg.startMs)))
            }
            foundActive = true
            break
          }
        }
        if (!foundActive && elapsedWall >= timeline.leadInMs + scaledTotalSolve) {
          completedMovesCount = timeline.moves.length
          displayElapsedMs = timeline.solveDurationMs
        }
      }

      renderSolveVideoFrame(ctx, {
        cubies: statesByStep[completedMovesCount] ?? baseCubies,
        activeMove,
        completedMovesCount,
        activeMoveIndex,
        displayElapsedMs,
        scrambleTokens,
        solutionTokens: timeline.moves,
        layout,
        opts
      })

      if (elapsedWall < timeline.totalDurationMs) {
        requestAnimationFrame(tick)
      } else {
        opts.onProgress?.(100)
        resolve()
      }
    }

    requestAnimationFrame(tick)
  })

  if (recorder.state !== 'inactive') {
    recorder.stop()
  }
  return finishedPromise
}
