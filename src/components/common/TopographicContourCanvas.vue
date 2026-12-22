<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { isAndroidNative } from '@/utils/mobileEnv'

const props = withDefaults(
  defineProps<{
    /** Interactive pointer coordinates normalized 0..1 inside the host element */
    pointerX?: number
    pointerY?: number
    /** Whether pointer / finger is actively hovering or dragging over the card */
    pointerActive?: boolean
    /** Overall intensity scale (1.0 for hero card, 0.45 for subtle backdrop) */
    intensity?: number
  }>(),
  {
    pointerX: 0.5,
    pointerY: 0.5,
    pointerActive: false,
    intensity: 1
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
uniform float u_time;
uniform vec2 u_pointer;
uniform float u_hover;
uniform float u_intensity;

vec2 hash2(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return -1.0 + 2.0 * fract(sin(p) * 43758.5453123);
}

float gnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = dot(hash2(i + vec2(0.0, 0.0)), f - vec2(0.0, 0.0));
  float b = dot(hash2(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0));
  float c = dot(hash2(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0));
  float d = dot(hash2(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float elevation(vec2 uv, float t, vec2 aspect) {
  vec2 p = uv * aspect * 2.15;
  float e = 0.0;
  e += 0.56 * gnoise(p + vec2(t * 0.09, -t * 0.06));
  e += 0.30 * gnoise(p * 1.92 + vec2(-t * 0.11, t * 0.09) + 3.7);
  e += 0.14 * gnoise(p * 3.65 + vec2(t * 0.06, t * 0.07) + 9.2);

  // Signature twin ambient topographic peaks matching reference card
  vec2 dTeal = (uv - vec2(0.26, 0.64)) * aspect;
  e += 0.38 * exp(-dot(dTeal, dTeal) / 0.085);

  vec2 dRight = (uv - vec2(0.82, 0.36)) * aspect;
  e -= 0.28 * exp(-dot(dRight, dRight) / 0.105);

  // Interactive Gaussian topographic mountain under pointer / finger
  vec2 dp = (uv - u_pointer) * aspect;
  float r2 = dot(dp, dp);
  float mound = 0.68 * exp(-r2 / 0.044);
  float ring = 0.12 * sin(sqrt(r2) * 24.0 - t * 2.4) * exp(-r2 / 0.072);
  e += u_hover * (mound + ring);

  return e;
}

vec3 topoPalette(float t) {
  vec3 teal = vec3(0.11, 0.86, 0.78);
  vec3 indigo = vec3(0.45, 0.44, 0.98);
  vec3 magenta = vec3(0.92, 0.34, 0.72);
  vec3 amber = vec3(0.98, 0.74, 0.26);

  float x = fract(t);
  if (x < 0.33) {
    return mix(teal, indigo, smoothstep(0.0, 0.33, x));
  } else if (x < 0.66) {
    return mix(indigo, magenta, smoothstep(0.33, 0.66, x));
  } else {
    return mix(magenta, amber, smoothstep(0.66, 1.0, x));
  }
}

vec4 shadeTopo(vec2 vuv, float fwOverride) {
  vec2 aspect = vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  vec2 uv = vec2(vuv.x, 1.0 - vuv.y);

  float h = elevation(uv, u_time, aspect);
  float levels = 11.5;
  float scaled = h * levels;

  float fw = fwOverride;
  if (fw <= 0.0) {
    // Analytical finite-difference fallback when fwidth is unavailable
    vec2 stepUv = 1.0 / max(u_res, vec2(1.0));
    float hx = elevation(uv + vec2(stepUv.x, 0.0), u_time, aspect) * levels;
    float hy = elevation(uv + vec2(0.0, stepUv.y), u_time, aspect) * levels;
    fw = abs(hx - scaled) + abs(hy - scaled);
  }
  fw = max(fw, 0.0008);

  float cellDist = abs(fract(scaled - 0.5) - 0.5) / fw;
  float line = 1.0 - smoothstep(0.55, 1.68, cellDist);
  float softGlow = 1.0 - smoothstep(0.45, 4.6, cellDist);

  vec2 dp = (uv - u_pointer) * aspect;
  float dist = length(dp);
  float spotCore = exp(-(dist * dist) / 0.042) * u_hover;
  float spotHalo = exp(-(dist * dist) / 0.16) * u_hover;

  float paletteCoord = h * 0.56 + uv.x * 0.44 + (1.0 - uv.y) * 0.16 + 0.08;
  vec3 baseCol = topoPalette(paletteCoord);

  vec3 goldPeak = vec3(1.0, 0.89, 0.38);
  vec3 roseRim = vec3(0.97, 0.46, 0.72);
  vec3 lineCol = mix(baseCol, roseRim, spotHalo * 0.48);
  lineCol = mix(lineCol, goldPeak, spotCore * 0.94);

  vec3 bg = vec3(0.048, 0.044, 0.066);
  vec2 dBgTeal = (uv - vec2(0.26, 0.66)) * aspect;
  vec2 dBgRose = (uv - vec2(0.82, 0.28)) * aspect;
  bg += vec3(0.02, 0.06, 0.07) * exp(-dot(dBgTeal, dBgTeal) / 0.22);
  bg += vec3(0.07, 0.022, 0.068) * exp(-dot(dBgRose, dBgRose) / 0.24);
  bg += vec3(0.11, 0.075, 0.02) * spotCore * 0.65;

  float restAlpha = (0.48 + 0.26 * smoothstep(-0.35, 0.55, h)) * u_intensity;
  float activeAlpha = mix(restAlpha, 0.98 * u_intensity, spotCore * 0.9 + spotHalo * 0.28);

  vec2 edge = abs(vuv - 0.5) * 2.0;
  float vig = 1.0 - smoothstep(0.72, 1.24, length(edge * vec2(0.84, 0.94)));

  vec3 col = bg;
  col += lineCol * softGlow * (0.18 + 0.32 * spotCore) * u_intensity * (0.65 + 0.35 * vig);
  col = mix(col, lineCol, clamp(line * activeAlpha * (0.62 + 0.38 * vig), 0.0, 1.0));

  return vec4(col, 1.0);
}
`

const FRAG_300 = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 fragColor;
${SHARED_BODY}
void main() {
  vec2 aspect = vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  vec2 uv = vec2(v_uv.x, 1.0 - v_uv.y);
  float scaled = elevation(uv, u_time, aspect) * 11.5;
  fragColor = shadeTopo(v_uv, fwidth(scaled));
}
`

const FRAG_100 = `
precision highp float;
varying vec2 v_uv;
${SHARED_BODY}
void main() {
  gl_FragColor = shadeTopo(v_uv, 0.0);
}
`

let rafId = 0
let gl: WebGLRenderingContext | null = null
let program: WebGLProgram | null = null
let buffer: WebGLBuffer | null = null
let ro: ResizeObserver | null = null
let use2DFallback = false

let smoothX = 0.5
let smoothY = 0.5
let smoothHover = 0
let startTime = 0
let lastFrameTs = 0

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
    alpha: false,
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
  return true
}

function syncCanvasSize(canvas: HTMLCanvasElement): boolean {
  const cssW = canvas.clientWidth || canvas.parentElement?.clientWidth || 320
  const cssH = canvas.clientHeight || canvas.parentElement?.clientHeight || 192
  if (cssW < 2 || cssH < 2) return false
  const maxDpr = isAndroidNative() ? 1.5 : 2
  const dpr = Math.min(window.devicePixelRatio || 1, maxDpr)
  const w = Math.max(2, Math.round(cssW * dpr))
  const h = Math.max(2, Math.round(cssH * dpr))
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }
  return true
}

function render2DFallback(canvas: HTMLCanvasElement, t: number) {
  const ctx2d = canvas.getContext('2d')
  if (!ctx2d) return
  const w = canvas.width
  const h = canvas.height
  ctx2d.fillStyle = '#0c0b10'
  ctx2d.fillRect(0, 0, w, h)

  const px = smoothX * w
  const py = smoothY * h
  const rings = 9
  for (let i = 0; i < rings; i++) {
    const baseR = (i + 1) * Math.min(w, h) * 0.13
    const hue = 175 + i * 24 + smoothHover * 45
    ctx2d.beginPath()
    for (let a = 0; a <= 64; a++) {
      const ang = (a / 64) * Math.PI * 2
      const wobble =
        Math.sin(ang * 3 + t * 0.9 + i) * 14 +
        Math.cos(ang * 2 - t * 0.6 + i * 0.7) * 10
      const cx = w * 0.28 + (px - w * 0.28) * smoothHover * 0.65
      const cy = h * 0.62 + (py - h * 0.62) * smoothHover * 0.65
      const r = baseR + wobble
      const x = cx + Math.cos(ang) * r * 1.35
      const y = cy + Math.sin(ang) * r * 0.85
      if (a === 0) ctx2d.moveTo(x, y)
      else ctx2d.lineTo(x, y)
    }
    ctx2d.closePath()
    ctx2d.strokeStyle = smoothHover > 0.2 && i < 4
      ? `hsla(${46 + i * 8}, 95%, 64%, ${0.42 + smoothHover * 0.4})`
      : `hsla(${hue % 360}, 78%, 58%, ${0.26 + (i % 3) * 0.08})`
    ctx2d.lineWidth = Math.max(1.2, w / 360)
    ctx2d.stroke()
  }
}

onMounted(() => {
  const canvas = canvasRef.value
  if (!canvas || typeof window === 'undefined') return

  const glOk = initWebGL(canvas)
  use2DFallback = !glOk

  syncCanvasSize(canvas)
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(() => syncCanvasSize(canvas))
    ro.observe(canvas)
  }

  const uRes = gl && program ? gl.getUniformLocation(program, 'u_res') : null
  const uTime = gl && program ? gl.getUniformLocation(program, 'u_time') : null
  const uPointer = gl && program ? gl.getUniformLocation(program, 'u_pointer') : null
  const uHover = gl && program ? gl.getUniformLocation(program, 'u_hover') : null
  const uIntensity = gl && program ? gl.getUniformLocation(program, 'u_intensity') : null

  const reduced =
    typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

  startTime = performance.now()
  lastFrameTs = startTime

  const renderFrame = (now: number) => {
    const c = canvasRef.value
    if (!c) return
    syncCanvasSize(c)

    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTs) / 1000))
    lastFrameTs = now

    const kPos = 1 - Math.exp(-13 * dt)
    const kHover = 1 - Math.exp(-(props.pointerActive ? 11 : 5.5) * dt)
    smoothX += (props.pointerX - smoothX) * kPos
    smoothY += (props.pointerY - smoothY) * kPos
    smoothHover += ((props.pointerActive ? 1 : 0) - smoothHover) * kHover

    const tSec = reduced ? 0.8 : (now - startTime) * 0.001

    if (!use2DFallback && gl && program) {
      gl.viewport(0, 0, c.width, c.height)
      gl.useProgram(program)
      gl.uniform2f(uRes, c.width, c.height)
      gl.uniform1f(uTime, tSec)
      gl.uniform2f(uPointer, smoothX, smoothY)
      gl.uniform1f(uHover, smoothHover)
      gl.uniform1f(uIntensity, props.intensity)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    } else {
      render2DFallback(c, tSec)
    }

    if (!reduced) {
      rafId = requestAnimationFrame(renderFrame)
    }
  }

  rafId = requestAnimationFrame(renderFrame)
})

onBeforeUnmount(() => {
  if (rafId && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(rafId)
    rafId = 0
  }
  ro?.disconnect()
  ro = null
  if (gl) {
    if (buffer) gl.deleteBuffer(buffer)
    if (program) gl.deleteProgram(program)
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    gl = null
    buffer = null
    program = null
  }
})
</script>

<template>
  <canvas
    ref="canvasRef"
    data-testid="topo-contour-canvas"
    aria-hidden="true"
    class="pointer-events-none absolute inset-0 h-full w-full"
    style="background: #0c0b10"
  />
</template>
