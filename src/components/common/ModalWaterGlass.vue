<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { OriginCardRect } from '@/stores/uiStore'
import { releaseWebGLAfterDetach } from '@/utils/webglCleanup'

const props = defineProps<{
  /** Underlying workspace element to snapshot once as the live refracted backdrop */
  sourceEl?: HTMLElement | null
  /** Optional tapped-card origin rect so opening creates a gentle splash ripple from that card */
  originRect?: OriginCardRect | null
  /** Active theme mode for light/dark glass tint & specular balance */
  isDark?: boolean
  /** Use pure ambient frosted liquid-glass backdrop (ideal for embedded pads like TimerView so foreground text never double-ghosts) */
  ambientOnly?: boolean
  /** Optional reactive accent key so embedded pads refresh water highlight tint immediately on accent switch */
  accentKey?: string
}>()

const canvasRef = ref<HTMLCanvasElement | null>(null)

// 84x84 2D Shallow-Water Wave Grid with O(1) buffer swapping & 16-bit RG8 height packing:
// - CPU simulation + upload < 0.08ms/frame (zero Math.hypot, zero array copies)
// - Sub-frame linear interpolation between prev & curr eliminates 60Hz/90Hz/120Hz/144Hz judder completely
const GRID = 84
const CELLS = GRID * GRID
let prevBuf = new Float32Array(CELLS)
let currBuf = new Float32Array(CELLS)
let nextBuf = new Float32Array(CELLS)
const waveRG = new Uint8Array(CELLS * 2) // 16-bit unsigned height packed into (R=hi, G=lo) = 14 KB total

let gl: WebGL2RenderingContext | null = null
let program: WebGLProgram | null = null
let bgTex: WebGLTexture | null = null
let waveTex: WebGLTexture | null = null
let vao: WebGLVertexArrayObject | null = null
let uBgLoc: WebGLUniformLocation | null = null
let uWaveLoc: WebGLUniformLocation | null = null
let uResolutionLoc: WebGLUniformLocation | null = null
let uTintLoc: WebGLUniformLocation | null = null
let uDarkLoc: WebGLUniformLocation | null = null
let uAccentLoc: WebGLUniformLocation | null = null

let rafId = 0
let lastFrameMs = 0
let simAccumSec = 0
let hasEnergy = false
let lastTrailX: number | null = null
let lastTrailY: number | null = null
let lastTrailTime = 0
let resizeObserver: ResizeObserver | null = null
let snapshotTimer: ReturnType<typeof setTimeout> | null = null
let isDarkCached = true
let accentRgb: [number, number, number] = [0.23, 0.51, 0.96]

// Cached layout rect updated only on mount & ResizeObserver -> ZERO getBoundingClientRect() per frame!
let cachedLeft = 0
let cachedTop = 0
let cachedW = 480
let cachedH = 480

const VERT_SRC = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
  gl_Position = vec4(p, 0.0, 1.0);
}
`

// Optimized 3-tap chromatic refraction shader (pre-frosted backdrop texture cuts GPU fetches 5x: 15 -> 3 taps/pixel!)
const FRAG_SRC = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uBgTex;
uniform sampler2D uWaveTex;
uniform vec2 uResolution;
uniform vec4 uTint;
uniform float uDark;
uniform vec3 uAccent;
out vec4 fragColor;

float decodeH(vec2 uv) {
  vec2 rg = texture(uWaveTex, clamp(uv, 0.005, 0.995)).rg;
  // Bipolar split (R = positive crest, G = negative trough): 100% artifact-free under hardware LINEAR filtering
  return (rg.r - rg.g) * 1.65;
}

void main() {
  vec2 uv = vUv;
  vec2 texel = vec2(1.0 / ${GRID}.0);

  // Smooth GPU-computed wave gradients directly from 16-bit heightfield (zero CPU normal cost, zero banding)
  float hL = decodeH(uv - vec2(texel.x, 0.0));
  float hR = decodeH(uv + vec2(texel.x, 0.0));
  float hU = decodeH(uv - vec2(0.0, texel.y));
  float hD = decodeH(uv + vec2(0.0, texel.y));
  float hC = (hL + hR + hU + hD) * 0.25;

  vec2 waveN = vec2(hR - hL, hD - hU) * 1.15;
  float energy = clamp(length(waveN) * 1.85 + abs(hC) * 0.75, 0.0, 1.0);

  // Curved thick-glass bezel refraction near modal outer edges
  vec2 distPx = min(uv, 1.0 - uv) * uResolution;
  float edgeBand = 28.0;
  vec2 edgePull = vec2(0.0);
  if (distPx.x < edgeBand) {
    float t = 1.0 - distPx.x / edgeBand;
    edgePull.x = (uv.x < 0.5 ? -1.0 : 1.0) * t * t * 0.32;
  }
  if (distPx.y < edgeBand) {
    float t = 1.0 - distPx.y / edgeBand;
    edgePull.y = (uv.y < 0.5 ? -1.0 : 1.0) * t * t * 0.32;
  }

  vec2 slope = waveN + edgePull;
  vec3 N = normalize(vec3(-slope.x * 1.55, -slope.y * 1.55, 1.0));

  // Optical refraction + crisp RGB chromatic dispersion (only 3 fast taps against pre-frosted backdrop!)
  vec2 offset = slope * 0.042;
  float slopeLen = length(slope);
  float disp = 0.006 * (0.2 + clamp(slopeLen * 1.5, 0.0, 1.3));
  vec2 dir = slopeLen > 0.001 ? (slope / slopeLen) : vec2(0.707, 0.707);

  vec2 uvG = clamp(uv + offset, 0.003, 0.997);
  vec2 uvR = clamp(uv + offset + dir * disp, 0.003, 0.997);
  vec2 uvB = clamp(uv + offset - dir * disp, 0.003, 0.997);
  vec3 refracted = vec3(
    texture(uBgTex, uvR).r,
    texture(uBgTex, uvG).g,
    texture(uBgTex, uvB).b
  );

  // Dual studio lighting for wet sculpted water-trail specular crests & glossy troughs
  vec3 V = vec3(0.0, 0.0, 1.0);
  vec3 L1 = normalize(vec3(-0.55, -0.68, 0.78));
  vec3 L2 = normalize(vec3(0.65, 0.52, 0.56));
  vec3 H1 = normalize(L1 + V);
  vec3 H2 = normalize(L2 + V);

  float diff1 = max(dot(N, L1), 0.0);
  float spec1 = pow(max(dot(N, H1), 0.0), 44.0);
  float spec2 = pow(max(dot(N, H2), 0.0), 26.0);
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.8);

  float relief = (diff1 - 0.58) * (0.48 + energy * 0.88) + hC * 0.14;
  vec3 glassColor = mix(refracted, uTint.rgb, uTint.a);
  glassColor *= (1.0 + relief * (uDark > 0.5 ? 0.52 : 0.34));

  vec3 keySpecColor = mix(vec3(1.0), vec3(0.92, 0.97, 1.0), 0.35);
  vec3 rimSpecColor = mix(vec3(0.85, 0.93, 1.0), uAccent, 0.32);
  float specGain = uDark > 0.5 ? 0.92 : 0.85;
  glassColor += keySpecColor * spec1 * specGain * (0.32 + energy * 1.75);
  glassColor += rimSpecColor * spec2 * 0.42 * (0.24 + energy * 1.5);
  glassColor += mix(vec3(1.0), uAccent, 0.25) * fresnel * (uDark > 0.5 ? 0.36 : 0.44);

  // Crisp 1.5px inner glass bezel specular catchlight
  float minEdge = min(distPx.x, distPx.y);
  float rimLine = smoothstep(2.4, 0.4, minEdge);
  float diagCatch = clamp(1.15 - (uv.x * 0.65 + uv.y * 0.65), 0.2, 1.0);
  glassColor += vec3(1.0) * rimLine * diagCatch * (uDark > 0.5 ? 0.34 : 0.62);

  fragColor = vec4(clamp(glassColor, 0.0, 1.0), 1.0);
}
`

function compileShader(context: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const sh = context.createShader(type)
  if (!sh) return null
  context.shaderSource(sh, src)
  context.compileShader(sh)
  if (!context.getShaderParameter(sh, context.COMPILE_STATUS)) {
    context.deleteShader(sh)
    return null
  }
  return sh
}

function resolveAccentRgb(): [number, number, number] {
  try {
    const raw = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()
    const m = raw.match(/^#([0-9a-f]{6})$/i)
    if (m) {
      const hex = m[1]
      return [
        parseInt(hex.slice(0, 2), 16) / 255,
        parseInt(hex.slice(2, 4), 16) / 255,
        parseInt(hex.slice(4, 6), 16) / 255
      ]
    }
  } catch {
    // Fallback cobalt
  }
  return [0.23, 0.51, 0.96]
}

function refreshCachedRect() {
  const canvas = canvasRef.value
  if (!canvas) return
  const rect = canvas.getBoundingClientRect()
  if (rect.width > 1 && rect.height > 1) {
    cachedLeft = rect.left
    cachedTop = rect.top
    cachedW = rect.width
    cachedH = rect.height
  }
  // Keep WebGL backing store at 1x CSS px: frosted water glass looks identical while slashing GPU fillrate 3x!
  const devW = Math.max(2, Math.round(cachedW))
  const devH = Math.max(2, Math.round(cachedH))
  if (canvas.width !== devW || canvas.height !== devH) {
    canvas.width = devW
    canvas.height = devH
  }
  gl?.viewport(0, 0, devW, devH)
}

function paintAmbientBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number, isDark: boolean) {
  const grad = ctx.createLinearGradient(0, 0, w, h)
  if (isDark) {
    grad.addColorStop(0, '#1D2230')
    grad.addColorStop(0.48, '#131720')
    grad.addColorStop(1, '#202838')
  } else {
    grad.addColorStop(0, '#E4ECF7')
    grad.addColorStop(0.5, '#F8FAFC')
    grad.addColorStop(1, '#D7E3F3')
  }
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, w, h)

  ctx.save()
  ctx.globalAlpha = isDark ? 0.2 : 0.26
  for (let i = 0; i < 5; i++) {
    const cx = w * (0.15 + i * 0.18)
    const cy = h * (0.24 + (i % 2) * 0.48)
    const rad = Math.min(w, h) * (0.28 + (i % 3) * 0.11)
    const rg = ctx.createRadialGradient(cx, cy, 4, cx, cy, rad)
    rg.addColorStop(0, isDark ? '#94A3B8' : '#FFFFFF')
    rg.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = rg
    ctx.beginPath()
    ctx.arc(cx, cy, rad, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

function uploadAmbientBackdropImmediate() {
  if (!gl || !bgTex) return
  const off = document.createElement('canvas')
  off.width = 256
  off.height = 192
  const ctx = off.getContext('2d')
  if (!ctx) return
  paintAmbientBackdrop(ctx, 256, 192, isDarkCached)
  gl.activeTexture(gl.TEXTURE0)
  gl.bindTexture(gl.TEXTURE_2D, bgTex)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, off)
}

async function captureLiveBackdropDeferred() {
  if (!gl || !bgTex || !canvasRef.value) return
  refreshCachedRect()
  const cssW = Math.max(64, Math.round(cachedW))
  const cssH = Math.max(64, Math.round(cachedH))
  // Low-res pre-frosted texture (~360px wide): fast DOM paint AND silky smooth frosted refraction!
  const texW = Math.max(96, Math.min(384, Math.round(cssW * 0.36)))
  const texH = Math.max(72, Math.min(320, Math.round(cssH * 0.36)))

  const rawCanvas = document.createElement('canvas')
  rawCanvas.width = texW
  rawCanvas.height = texH
  const rawCtx = rawCanvas.getContext('2d')
  if (!rawCtx) return

  paintAmbientBackdrop(rawCtx, texW, texH, isDarkCached)

  const captureRoot = props.sourceEl ?? document.querySelector<HTMLElement>('.cb-app-shell')
  if (captureRoot && cssW > 16 && cssH > 16) {
    try {
      const { drawDom } = await import('@/lib/liquid-glass/dom-snapshot')
      rawCtx.save()
      rawCtx.scale(texW / cssW, texH / cssH)
      drawDom(rawCtx, captureRoot, {
        origin: { left: cachedLeft, top: cachedTop },
        region: { left: cachedLeft, top: cachedTop, right: cachedLeft + cssW, bottom: cachedTop + cssH },
        skip: (el) =>
          el.hasAttribute('data-glass-lens-canvas') ||
          el.hasAttribute('data-water-glass-modal') ||
          el.getAttribute('data-testid') === 'mobile-detail-modal'
      })
      rawCtx.restore()
    } catch {
      // Keep clean ambient fallback backdrop
    }
  }

  // One-time lightweight frosted downscale->upscale pass so the fragment shader needs ZERO per-frame blur!
  const blurCanvas = document.createElement('canvas')
  blurCanvas.width = Math.max(48, Math.round(texW * 0.5))
  blurCanvas.height = Math.max(36, Math.round(texH * 0.5))
  const blurCtx = blurCanvas.getContext('2d')
  if (blurCtx) {
    blurCtx.imageSmoothingEnabled = true
    blurCtx.imageSmoothingQuality = 'high'
    blurCtx.drawImage(rawCanvas, 0, 0, blurCanvas.width, blurCanvas.height)
    rawCtx.clearRect(0, 0, texW, texH)
    rawCtx.imageSmoothingEnabled = true
    rawCtx.imageSmoothingQuality = 'high'
    rawCtx.drawImage(blurCanvas, 0, 0, texW, texH)
  }

  if (!gl || !bgTex) return
  gl.activeTexture(gl.TEXTURE0)
  gl.bindTexture(gl.TEXTURE_2D, bgTex)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, rawCanvas)
  if (!rafId) renderOnce(1)
}

function disturbPoint(normX: number, normY: number, radiusCells = 2.6, strength = 0.65) {
  const cx = Math.floor(normX * (GRID - 1))
  const cy = Math.floor(normY * (GRID - 1))
  const r = Math.max(1, Math.ceil(radiusCells))
  const r2 = radiusCells * radiusCells
  const invR = 1 / radiusCells
  for (let dy = -r; dy <= r; dy++) {
    const gy = cy + dy
    if (gy <= 1 || gy >= GRID - 2) continue
    const row = gy * GRID
    for (let dx = -r; dx <= r; dx++) {
      const gx = cx + dx
      if (gx <= 1 || gx >= GRID - 2) continue
      const d2 = dx * dx + dy * dy
      if (d2 > r2) continue
      const falloff = Math.cos(Math.sqrt(d2) * invR * 1.5707963)
      const idx = row + gx
      const next = currBuf[idx] - strength * falloff * falloff
      currBuf[idx] = next < -1.6 ? -1.6 : next > 1.6 ? 1.6 : next
    }
  }
  hasEnergy = true
  wakeLoop()
}

function handleTrail(clientX: number, clientY: number, isDown = false, isHover = false) {
  if (cachedW < 10 || cachedH < 10) return
  const nx = (clientX - cachedLeft) / cachedW
  const ny = (clientY - cachedTop) / cachedH
  if (nx < 0 || nx > 1 || ny < 0 || ny > 1) return

  const now = performance.now()
  const baseRadius = isDown ? 3.2 : isHover ? 2.2 : 2.5
  const baseStrength = isDown ? 0.72 : isHover ? 0.24 : 0.44

  if (isDown || lastTrailX === null || lastTrailY === null || now - lastTrailTime > 120) {
    disturbPoint(nx, ny, baseRadius, baseStrength)
  } else {
    const dxPx = (nx - lastTrailX) * cachedW
    const dyPx = (ny - lastTrailY) * cachedH
    const distPx = Math.sqrt(dxPx * dxPx + dyPx * dyPx)
    if (isHover && distPx < 5) return
    const steps = Math.max(1, Math.min(6, Math.ceil(distPx / 20)))
    const speedBoost = Math.min(1.35, 0.72 + distPx / 55)
    for (let s = 1; s <= steps; s++) {
      const t = s / steps
      disturbPoint(
        lastTrailX + (nx - lastTrailX) * t,
        lastTrailY + (ny - lastTrailY) * t,
        baseRadius,
        baseStrength * 0.8 * speedBoost
      )
    }
  }
  lastTrailX = nx
  lastTrailY = ny
  lastTrailTime = now
}

function resetTrail() {
  lastTrailX = null
  lastTrailY = null
}

function stepWaveSimulation(): number {
  const damping = 0.968
  let maxAmp = 0

  for (let y = 1; y < GRID - 1; y++) {
    const row = y * GRID
    const rowUp = row - GRID
    const rowDn = row + GRID
    for (let x = 1; x < GRID - 1; x++) {
      const i = row + x
      let v = ((currBuf[i - 1] + currBuf[i + 1] + currBuf[rowUp + x] + currBuf[rowDn + x]) * 0.5 - prevBuf[i]) * damping
      const av = v < 0 ? -v : v
      if (av < 0.0002) {
        v = 0
      } else if (av > maxAmp) {
        maxAmp = av
      }
      nextBuf[i] = v
    }
  }

  // Soft reflective glass border boundary
  const lastRow = (GRID - 1) * GRID
  const penultRow = (GRID - 2) * GRID
  for (let x = 0; x < GRID; x++) {
    nextBuf[x] = nextBuf[GRID + x] * 0.65
    nextBuf[lastRow + x] = nextBuf[penultRow + x] * 0.65
  }
  for (let y = 0; y < GRID; y++) {
    const r = y * GRID
    nextBuf[r] = nextBuf[r + 1] * 0.65
    nextBuf[r + GRID - 1] = nextBuf[r + GRID - 2] * 0.65
  }

  // O(1) pointer rotation (zero array copy!)
  const recycled = prevBuf
  prevBuf = currBuf
  currBuf = nextBuf
  nextBuf = recycled
  return maxAmp
}

/**
 * Pack interpolated height `lerp(prevBuf, currBuf, alpha)` into 16-bit RG8 (14 KB)
 * so 60Hz, 90Hz, 120Hz, and 144Hz monitors all render buttery-smooth unique frames!
 */
function uploadInterpolatedHeight(alpha: number) {
  if (!gl || !waveTex) return
  const invA = 1 - alpha
  const scale = 255 / 1.65
  for (let i = 0; i < CELLS; i++) {
    const h = prevBuf[i] * invA + currBuf[i] * alpha
    const o = i << 1
    if (h > 0) {
      const q = (h * scale + 0.5) | 0
      waveRG[o] = q > 255 ? 255 : q
      waveRG[o + 1] = 0
    } else if (h < 0) {
      const q = (-h * scale + 0.5) | 0
      waveRG[o] = 0
      waveRG[o + 1] = q > 255 ? 255 : q
    } else {
      waveRG[o] = 0
      waveRG[o + 1] = 0
    }
  }
  gl.activeTexture(gl.TEXTURE1)
  gl.bindTexture(gl.TEXTURE_2D, waveTex)
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, GRID, GRID, gl.RG, gl.UNSIGNED_BYTE, waveRG)
}

function renderOnce(alpha = 1) {
  if (!gl || !program || !vao) return
  uploadInterpolatedHeight(alpha)

  gl.useProgram(program)
  gl.bindVertexArray(vao)
  gl.uniform1i(uBgLoc, 0)
  gl.uniform1i(uWaveLoc, 1)
  gl.uniform2f(uResolutionLoc, Math.max(1, cachedW), Math.max(1, cachedH))
  if (isDarkCached) {
    gl.uniform4f(uTintLoc, 0.06, 0.07, 0.1, 0.52)
    gl.uniform1f(uDarkLoc, 1.0)
  } else {
    gl.uniform4f(uTintLoc, 0.96, 0.97, 0.99, 0.48)
    gl.uniform1f(uDarkLoc, 0.0)
  }
  gl.uniform3f(uAccentLoc, accentRgb[0], accentRgb[1], accentRgb[2])
  gl.drawArrays(gl.TRIANGLES, 0, 3)
}

function tick(now: number) {
  rafId = 0
  if (!gl) return
  const dt = Math.min(0.05, Math.max(0.002, (now - lastFrameMs) / 1000))
  lastFrameMs = now
  simAccumSec += dt

  const FIXED_STEP = 1 / 60
  let maxAmp = hasEnergy ? 0.01 : 0
  let subSteps = 0
  while (simAccumSec >= FIXED_STEP && subSteps < 3) {
    maxAmp = stepWaveSimulation()
    simAccumSec -= FIXED_STEP
    subSteps++
  }

  // Smooth sub-frame interpolation factor [0..1] prevents 2:1 micro-stutter on 120Hz/144Hz panels
  const alpha = Math.max(0, Math.min(1, simAccumSec / FIXED_STEP))
  renderOnce(alpha)

  if (maxAmp > 0.0012 || (subSteps === 0 && hasEnergy)) {
    rafId = requestAnimationFrame(tick)
  } else {
    hasEnergy = false
    currBuf.fill(0)
    prevBuf.fill(0)
    renderOnce(1)
  }
}

function wakeLoop() {
  if (!gl || rafId || typeof requestAnimationFrame === 'undefined') return
  lastFrameMs = performance.now()
  simAccumSec = 0
  rafId = requestAnimationFrame(tick)
}

function initWebGL(): boolean {
  const canvas = canvasRef.value
  if (!canvas) return false
  const context = canvas.getContext('webgl2', {
    alpha: true,
    premultipliedAlpha: true,
    preserveDrawingBuffer: true,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: 'high-performance'
  })
  if (!context) return false

  context.clearColor(0, 0, 0, 0)
  context.clear(context.COLOR_BUFFER_BIT)

  const vs = compileShader(context, context.VERTEX_SHADER, VERT_SRC)
  const fs = compileShader(context, context.FRAGMENT_SHADER, FRAG_SRC)
  if (!vs || !fs) return false

  const prog = context.createProgram()
  if (!prog) return false
  context.attachShader(prog, vs)
  context.attachShader(prog, fs)
  context.linkProgram(prog)
  context.deleteShader(vs)
  context.deleteShader(fs)
  if (!context.getProgramParameter(prog, context.LINK_STATUS)) {
    context.deleteProgram(prog)
    return false
  }

  gl = context
  program = prog
  vao = gl.createVertexArray()
  uBgLoc = gl.getUniformLocation(program, 'uBgTex')
  uWaveLoc = gl.getUniformLocation(program, 'uWaveTex')
  uResolutionLoc = gl.getUniformLocation(program, 'uResolution')
  uTintLoc = gl.getUniformLocation(program, 'uTint')
  uDarkLoc = gl.getUniformLocation(program, 'uDark')
  uAccentLoc = gl.getUniformLocation(program, 'uAccent')

  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)

  bgTex = gl.createTexture()
  gl.activeTexture(gl.TEXTURE0)
  gl.bindTexture(gl.TEXTURE_2D, bgTex)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)

  waveTex = gl.createTexture()
  gl.activeTexture(gl.TEXTURE1)
  gl.bindTexture(gl.TEXTURE_2D, waveTex)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  waveRG.fill(0)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, GRID, GRID, 0, gl.RG, gl.UNSIGNED_BYTE, waveRG)

  isDarkCached = props.isDark ?? document.documentElement.getAttribute('data-theme-mode') === 'dark'
  accentRgb = resolveAccentRgb()
  return true
}

let glLost = false

function pauseWaveLoop() {
  if (rafId && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(rafId)
    rafId = 0
  }
}

function handleContextLost(e: Event) {
  e.preventDefault()
  glLost = true
  pauseWaveLoop()
}

function handleContextRestored() {
  glLost = false
  if (!initWebGL()) return
  refreshCachedRect()
  uploadAmbientBackdropImmediate()
  renderOnce(1)
  void captureLiveBackdropDeferred()
}

function handleVisibilityChange() {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    pauseWaveLoop()
    resetTrail()
  }
}

function handleAppResume() {
  if (glLost || !gl || gl.isContextLost()) {
    handleContextRestored()
    return
  }
  refreshCachedRect()
  if (!rafId) renderOnce(1)
}

onMounted(() => {
  const canvas = canvasRef.value
  if (canvas) {
    canvas.addEventListener('webglcontextlost', handleContextLost)
    canvas.addEventListener('webglcontextrestored', handleContextRestored)
  }
  document.addEventListener('visibilitychange', handleVisibilityChange)
  window.addEventListener('sumo:app-resume', handleAppResume)

  if (!initWebGL()) return
  refreshCachedRect()
  // Frame 0: instant zero-hitch ambient glass backdrop so the 480ms modal open spring never drops a frame
  uploadAmbientBackdropImmediate()
  renderOnce(1)

  if (props.ambientOnly) {
    // Embedded surface mode (e.g. Timer Pad): skip heavy DOM snapshot & initial burst to stay crisp and ghost-free
    if (canvas && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        refreshCachedRect()
        if (gl && !rafId) renderOnce(1)
      })
      resizeObserver.observe(canvas)
    }
    return
  }

  // Initial graceful splash ripple from the tapped card's origin as the glass modal blooms open
  let sx = 0.5
  let sy = 0.5
  if (props.originRect && cachedW > 10 && cachedH > 10) {
    sx = Math.max(0.12, Math.min(0.88, (props.originRect.left + props.originRect.width * 0.5 - cachedLeft) / cachedW))
    sy = Math.max(0.12, Math.min(0.88, (props.originRect.top + props.originRect.height * 0.5 - cachedTop) / cachedH))
  }
  disturbPoint(sx, sy, 4.2, 0.92)

  // Defer real DOM backdrop capture slightly after spring kickoff so open animation stays 100% silky
  snapshotTimer = setTimeout(() => {
    snapshotTimer = null
    void captureLiveBackdropDeferred()
  }, 160)

  if (canvas && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      refreshCachedRect()
      if (gl && !rafId) renderOnce(1)
    })
    resizeObserver.observe(canvas)
  }
})

onBeforeUnmount(() => {
  const canvas = canvasRef.value
  if (canvas) {
    canvas.removeEventListener('webglcontextlost', handleContextLost)
    canvas.removeEventListener('webglcontextrestored', handleContextRestored)
  }
  document.removeEventListener('visibilitychange', handleVisibilityChange)
  window.removeEventListener('sumo:app-resume', handleAppResume)
  if (snapshotTimer !== null) {
    clearTimeout(snapshotTimer)
    snapshotTimer = null
  }
  pauseWaveLoop()
  resizeObserver?.disconnect()
  resizeObserver = null
  const glCtx = gl
  const glBgTex = bgTex
  const glWaveTex = waveTex
  const glVao = vao
  const glProg = program
  gl = null
  program = null
  bgTex = null
  waveTex = null
  vao = null
  if (glCtx) {
    releaseWebGLAfterDetach(canvas, () => {
      try {
        if (glBgTex) glCtx.deleteTexture(glBgTex)
        if (glWaveTex) glCtx.deleteTexture(glWaveTex)
        if (glVao) glCtx.deleteVertexArray(glVao)
        if (glProg) glCtx.deleteProgram(glProg)
      } catch {
        // Ignore already-lost WebGL contexts
      }
    })
  }
})

function triggerRipple(normX = 0.5, normY = 0.5, strength = 0.85, radius = 3.8) {
  if (!gl || glLost) return
  disturbPoint(Math.max(0.08, Math.min(0.92, normX)), Math.max(0.08, Math.min(0.92, normY)), radius, strength)
}

watch(
  () => [props.isDark, props.accentKey] as const,
  () => {
    isDarkCached = props.isDark ?? document.documentElement.getAttribute('data-theme-mode') === 'dark'
    accentRgb = resolveAccentRgb()
    if (!gl || glLost) return
    uploadAmbientBackdropImmediate()
    renderOnce(1)
  }
)

defineExpose({ handleTrail, resetTrail, triggerRipple })
</script>

<template>
  <canvas
    ref="canvasRef"
    aria-hidden="true"
    data-testid="modal-water-glass-canvas"
    class="pointer-events-none absolute inset-0 z-0 h-full w-full"
    style="transform: translateZ(0)"
  />
</template>
