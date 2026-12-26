<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { isAndroidNative } from '@/utils/mobileEnv'
import { releaseWebGLAfterDetach } from '@/utils/webglCleanup'

const props = withDefaults(
  defineProps<{
    /** Increment to play the full prismatic chromatic shockwave + refractive rim dissipation */
    burstKey: number
    /** Corner radius in CSS pixels matching the host card (default 28) */
    cornerRadius?: number
  }>(),
  {
    cornerRadius: 28
  }
)

const canvasRef = ref<HTMLCanvasElement | null>(null)

const VERT_300 = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`

const VERT_100 = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`

const SHARED_BODY = `
uniform vec2 u_res;
uniform float u_progress; // 0..1 full lifecycle
uniform vec2 u_origin;    // normalized 0..1 dome origin (top-down)
uniform float u_strength; // 1.0 for launch burst, 0.55 for tap pulse
uniform float u_radiusPx; // card corner radius in physical px

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// Signed distance to rounded box centered at 0 (negative inside, 0 on border)
float sdRoundedBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

float easeOutCubic(float x) {
  float k = 1.0 - clamp(x, 0.0, 1.0);
  return 1.0 - k * k * k;
}

float easeOutQuart(float x) {
  float k = 1.0 - clamp(x, 0.0, 1.0);
  return 1.0 - k * k * k * k;
}

vec4 shadePrismatic(vec2 vuv) {
  float t = clamp(u_progress, 0.0, 1.0);
  if (t <= 0.001 || t >= 0.999) {
    return vec4(0.0);
  }

  float minDim = max(min(u_res.x, u_res.y), 1.0);
  vec2 ratio = u_res / minDim;
  vec2 uv = vec2(vuv.x, 1.0 - vuv.y); // top-down UV

  // === Phase 1: Expanding Chromatic-Aberration Shockwave Dome (t: 0.0 -> 0.58) ===
  vec2 p = (uv - u_origin) * ratio;
  float dist = length(p);
  float ang = atan(p.y, p.x);

  float waveT = clamp(t / 0.56, 0.0, 1.0);
  float waveR = mix(0.16, 1.58, easeOutCubic(waveT));
  float waveFade = smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(0.30, 0.56, t));

  // Velvety wide band with R / G / B optical prism wavelength separation
  float bandW = mix(0.125, 0.185, waveT);
  float disp = 0.068 * (1.0 - 0.35 * waveT);

  // Organic subtle directional skew (warm pink-magenta upper-left, warm peach-gold right, cyan-violet inner)
  float skewR = 0.022 * sin(ang + 2.2);
  float skewB = -0.020 * cos(ang - 0.8);

  float dR = dist - (waveR + disp + skewR);
  float dG = dist - waveR;
  float dB = dist - (waveR - disp + skewB);

  float ringR = exp(-(dR * dR) / (2.0 * bandW * bandW));
  float ringG = exp(-(dG * dG) / (2.0 * (bandW * 0.92) * (bandW * 0.92)));
  float ringB = exp(-(dB * dB) / (2.0 * bandW * bandW));

  // Rich chromatic palette matching reference frames 000..002
  vec3 domeCol = vec3(0.0);
  domeCol += vec3(1.00, 0.28, 0.64) * ringR * 0.92;   // luminous rose-magenta outer crest
  domeCol += vec3(1.00, 0.78, 0.42) * ringG * 0.68;   // warm peach-gold core
  domeCol += vec3(0.32, 0.74, 1.00) * ringB * 0.88;   // electric sky-cyan inner crest
  // Soft pearl-white crest fusion where bands overlap
  float coreOverlap = ringR * ringG * ringB;
  domeCol += vec3(0.42, 0.40, 0.46) * pow(coreOverlap, 0.65);
  domeCol *= waveFade * 0.95;

  // Subtle dark-violet optical halo trailing behind the dome
  float innerWash = exp(-pow(max(0.0, waveR - dist) / 0.42, 2.0)) * smoothstep(waveR + 0.05, waveR - 0.12, dist);
  domeCol += vec3(0.14, 0.10, 0.24) * innerWash * waveFade * 0.45;

  // === Phase 2: Rounded-Rect Inner Perimeter Chromatic Refraction & Graceful Dissipation (t: 0.28 -> 1.0) ===
  vec2 pxPos = (vuv - 0.5) * u_res;
  vec2 halfBox = u_res * 0.5;
  float sd = sdRoundedBox(pxPos, halfBox, min(u_radiusPx, minDim * 0.45));
  float distInside = max(0.0, -sd) / minDim; // 0 at border -> positive inward

  // Rim ignites smoothly as the dome hits the card walls, then dissolves completely to zero
  float rimIn = smoothstep(0.24, 0.44, t);
  float rimOut = 1.0 - easeOutQuart(clamp((t - 0.44) / 0.56, 0.0, 1.0));
  float rimEnv = rimIn * rimOut;

  // Spectral color distribution around the rounded perimeter (gold top-left, violet/magenta right, cyan bottom)
  vec2 centered = uv - 0.5;
  float rimAng = atan(centered.y, centered.x); // -pi..pi
  float wGold = pow(0.5 + 0.5 * cos(rimAng + 2.35), 1.6);     // top-left warm gold
  float wMagenta = pow(0.5 + 0.5 * cos(rimAng + 0.45), 1.5);  // top-right & right orchid-magenta
  float wCyan = pow(0.5 + 0.5 * cos(rimAng - 1.45), 1.5);     // bottom & left ice-cyan

  // 3-layer optical chromatic rim decay inward (crisp hairline + prismatic mid-bevel + soft inner aura)
  float rimThin = exp(-distInside * 92.0);
  float rimDispR = exp(-max(0.0, distInside - 0.004) * 32.0);
  float rimDispG = exp(-max(0.0, distInside - 0.011) * 26.0);
  float rimDispB = exp(-max(0.0, distInside - 0.019) * 22.0);

  vec3 prismTint =
    vec3(1.00, 0.84, 0.36) * wGold +
    vec3(0.92, 0.32, 0.86) * wMagenta +
    vec3(0.24, 0.86, 0.96) * wCyan;
  prismTint = normalize(prismTint + vec3(0.18)) * 1.15;

  vec3 rimCol = vec3(0.0);
  rimCol.r = (rimDispR * 0.78 + rimThin * 0.65) * (0.55 + 0.65 * prismTint.r);
  rimCol.g = (rimDispG * 0.72 + rimThin * 0.62) * (0.52 + 0.65 * prismTint.g);
  rimCol.b = (rimDispB * 0.84 + rimThin * 0.68) * (0.55 + 0.65 * prismTint.b);
  rimCol *= rimEnv * 0.88;

  // Delicate fine film grain on luminous bands (matches reference frosted grain texture)
  float grain = (hash12(gl_FragCoord.xy + vec2(t * 97.0, t * 53.0)) - 0.5) * 0.065;
  vec3 total = max(vec3(0.0), (domeCol + rimCol) * u_strength);
  float lum = max(total.r, max(total.g, total.b));
  total = max(vec3(0.0), total + grain * smoothstep(0.04, 0.35, lum));

  return vec4(total, clamp(lum * 1.25, 0.0, 1.0));
}
`

const FRAG_300 = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 fragColor;
${SHARED_BODY}
void main() {
  fragColor = shadePrismatic(v_uv);
}
`

const FRAG_100 = `
precision highp float;
varying vec2 v_uv;
${SHARED_BODY}
void main() {
  gl_FragColor = shadePrismatic(v_uv);
}
`

const DURATION_MS = 1650

let rafId = 0
let gl: WebGLRenderingContext | null = null
let program: WebGLProgram | null = null
let buffer: WebGLBuffer | null = null
let use2DFallback = false
let animStartTs = 0
let animDuration = DURATION_MS
let originX = 0.5
let originY = 0.84
let burstStrength = 1.0
let uResLoc: WebGLUniformLocation | null = null
let uProgLoc: WebGLUniformLocation | null = null
let uOrigLoc: WebGLUniformLocation | null = null
let uStrLoc: WebGLUniformLocation | null = null
let uRadLoc: WebGLUniformLocation | null = null

function compileShader(ctx: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const sh = ctx.createShader(type)
  if (!sh) return null
  ctx.shaderSource(sh, src)
  ctx.compileShader(sh)
  if (!ctx.getShaderParameter(sh, ctx.COMPILE_STATUS)) {
    ctx.deleteShader(sh)
    return null
  }
  return sh
}

function initWebGL(canvas: HTMLCanvasElement): boolean {
  const opts: WebGLContextAttributes = {
    alpha: true,
    premultipliedAlpha: false,
    preserveDrawingBuffer: true,
    antialias: false,
    depth: false,
    powerPreference: 'low-power'
  }
  const gl2 = canvas.getContext('webgl2', opts) as WebGL2RenderingContext | null
  const isGl2 = Boolean(gl2)
  const ctx: WebGLRenderingContext | null = gl2 ?? (canvas.getContext('webgl', opts) as WebGLRenderingContext | null)
  if (!ctx) return false

  const vs = compileShader(ctx, ctx.VERTEX_SHADER, isGl2 ? VERT_300 : VERT_100)
  const fs = compileShader(ctx, ctx.FRAGMENT_SHADER, isGl2 ? FRAG_300 : FRAG_100)
  if (!vs || !fs) {
    if (vs) ctx.deleteShader(vs)
    if (fs) ctx.deleteShader(fs)
    return false
  }

  const prog = ctx.createProgram()
  if (!prog) return false
  ctx.attachShader(prog, vs)
  ctx.attachShader(prog, fs)
  ctx.linkProgram(prog)
  ctx.deleteShader(vs)
  ctx.deleteShader(fs)
  if (!ctx.getProgramParameter(prog, ctx.LINK_STATUS)) {
    ctx.deleteProgram(prog)
    return false
  }

  const buf = ctx.createBuffer()
  if (!buf) {
    ctx.deleteProgram(prog)
    return false
  }
  ctx.bindBuffer(ctx.ARRAY_BUFFER, buf)
  ctx.bufferData(ctx.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), ctx.STATIC_DRAW)

  const posLoc = ctx.getAttribLocation(prog, 'a_pos')
  ctx.enableVertexAttribArray(posLoc)
  ctx.vertexAttribPointer(posLoc, 2, ctx.FLOAT, false, 0, 0)

  gl = ctx
  program = prog
  buffer = buf
  uResLoc = ctx.getUniformLocation(prog, 'u_res')
  uProgLoc = ctx.getUniformLocation(prog, 'u_progress')
  uOrigLoc = ctx.getUniformLocation(prog, 'u_origin')
  uStrLoc = ctx.getUniformLocation(prog, 'u_strength')
  uRadLoc = ctx.getUniformLocation(prog, 'u_radiusPx')
  return true
}

function syncCanvasSize(canvas: HTMLCanvasElement): number {
  const cssW = canvas.clientWidth || canvas.parentElement?.clientWidth || 320
  const cssH = canvas.clientHeight || canvas.parentElement?.clientHeight || 416
  const maxDpr = isAndroidNative() ? 1.35 : 1.75
  const dpr = Math.min(window.devicePixelRatio || 1, maxDpr)
  const w = Math.max(2, Math.round(cssW * dpr))
  const h = Math.max(2, Math.round(cssH * dpr))
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }
  return dpr
}

function render2DFallback(canvas: HTMLCanvasElement, t: number) {
  const ctx2d = canvas.getContext('2d')
  if (!ctx2d) return
  const w = canvas.width
  const h = canvas.height
  ctx2d.clearRect(0, 0, w, h)
  if (t <= 0.001 || t >= 0.999) return

  const cx = originX * w
  const cy = originY * h
  const maxR = Math.hypot(w, h) * 1.05
  const waveT = Math.min(1, t / 0.58)
  const r = maxR * (0.1 + 0.9 * (1 - Math.pow(1 - waveT, 3)))
  const waveAlpha = Math.sin(Math.min(1, waveT) * Math.PI) * 0.72 * burstStrength
  if (waveAlpha > 0.01) {
    const grad = ctx2d.createRadialGradient(cx, cy, Math.max(1, r * 0.55), cx, cy, Math.max(2, r * 1.18))
    grad.addColorStop(0, 'rgba(56, 189, 248, 0)')
    grad.addColorStop(0.45, `rgba(56, 189, 248, ${(waveAlpha * 0.65).toFixed(3)})`)
    grad.addColorStop(0.7, `rgba(253, 186, 116, ${(waveAlpha * 0.62).toFixed(3)})`)
    grad.addColorStop(0.86, `rgba(244, 114, 182, ${(waveAlpha * 0.72).toFixed(3)})`)
    grad.addColorStop(1, 'rgba(244, 114, 182, 0)')
    ctx2d.fillStyle = grad
    ctx2d.fillRect(0, 0, w, h)
  }

  const rimAlpha = Math.max(0, Math.min(1, (t - 0.25) / 0.2)) * Math.max(0, 1 - Math.max(0, (t - 0.45) / 0.55)) * 0.75 * burstStrength
  if (rimAlpha > 0.01) {
    const rimGrad = ctx2d.createLinearGradient(0, 0, w, h)
    rimGrad.addColorStop(0, `rgba(253, 224, 71, ${rimAlpha.toFixed(3)})`)
    rimGrad.addColorStop(0.5, `rgba(232, 121, 249, ${rimAlpha.toFixed(3)})`)
    rimGrad.addColorStop(1, `rgba(56, 189, 248, ${rimAlpha.toFixed(3)})`)
    ctx2d.strokeStyle = rimGrad
    ctx2d.lineWidth = Math.max(6, w * 0.03)
    ctx2d.strokeRect(0, 0, w, h)
  }
}

function stopLoop() {
  if (rafId && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(rafId)
    rafId = 0
  }
}

function clearCanvas() {
  const c = canvasRef.value
  if (!c) return
  if (!use2DFallback && gl) {
    gl.viewport(0, 0, c.width, c.height)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
  } else if (use2DFallback) {
    c.getContext('2d')?.clearRect(0, 0, c.width, c.height)
  }
}

function playShockwave(nx = 0.5, ny = 0.84, strength = 1.0, durationMs = DURATION_MS) {
  if (typeof window === 'undefined' || typeof requestAnimationFrame === 'undefined') return
  const reduced =
    typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reduced) {
    clearCanvas()
    return
  }
  stopLoop()
  originX = Math.max(0.05, Math.min(0.95, nx))
  originY = Math.max(0.05, Math.min(0.95, ny))
  burstStrength = strength
  animDuration = durationMs
  animStartTs = performance.now()

  const step = (now: number) => {
    const c = canvasRef.value
    if (!c) {
      rafId = 0
      return
    }
    const dpr = syncCanvasSize(c)
    const t = (now - animStartTs) / animDuration
    if (t >= 1) {
      clearCanvas()
      rafId = 0
      return
    }

    if (!use2DFallback && gl && program) {
      gl.viewport(0, 0, c.width, c.height)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.useProgram(program)
      gl.uniform2f(uResLoc, c.width, c.height)
      gl.uniform1f(uProgLoc, t)
      gl.uniform2f(uOrigLoc, originX, originY)
      gl.uniform1f(uStrLoc, burstStrength)
      gl.uniform1f(uRadLoc, props.cornerRadius * dpr)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    } else {
      render2DFallback(c, t)
    }

    rafId = requestAnimationFrame(step)
  }

  rafId = requestAnimationFrame(step)
}

defineExpose({
  playShockwave
})

watch(
  () => props.burstKey,
  (k) => {
    if (k > 0) {
      playShockwave(0.5, 0.84, 1.0, DURATION_MS)
    }
  }
)

onMounted(() => {
  const c = canvasRef.value
  if (!c || typeof window === 'undefined') return
  const ok = initWebGL(c)
  use2DFallback = !ok
  syncCanvasSize(c)
  playShockwave(0.5, 0.84, 1.0, DURATION_MS)
})

onBeforeUnmount(() => {
  stopLoop()
  const canvas = canvasRef.value
  const glCtx = gl
  const glBuf = buffer
  const glProg = program
  gl = null
  buffer = null
  program = null
  if (glCtx) {
    releaseWebGLAfterDetach(canvas, () => {
      try {
        if (glBuf) glCtx.deleteBuffer(glBuf)
        if (glProg) glCtx.deleteProgram(glProg)
        glCtx.getExtension('WEBGL_lose_context')?.loseContext()
      } catch {
        // Ignore already-lost WebGL contexts
      }
    })
  }
})
</script>

<template>
  <canvas
    ref="canvasRef"
    data-testid="record-prismatic-shockwave"
    aria-hidden="true"
    class="pointer-events-none absolute inset-0 z-[15] h-full w-full"
    style="mix-blend-mode: screen"
  />
</template>
