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

const VERT_SRC = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`

const FRAG_SRC = `
#ifdef GL_OES_standard_derivatives
#extension GL_OES_standard_derivatives : enable
#endif
precision highp float;

varying vec2 v_uv;
uniform vec2 u_res;
uniform float u_time;
uniform vec2 u_pointer;
uniform float u_hover;
uniform float u_intensity;

// Fast 2D hash & smooth value noise for crisp organic elevation fields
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
  e += 0.56 * gnoise(p + vec2(t * 0.08, -t * 0.06));
  e += 0.30 * gnoise(p * 1.92 + vec2(-t * 0.11, t * 0.09) + 3.7);
  e += 0.14 * gnoise(p * 3.65 + vec2(t * 0.06, t * 0.07) + 9.2);

  // Subtle multi-peak ambient topography reminiscent of the reference card
  vec2 dTeal = (uv - vec2(0.24, 0.34)) * aspect;
  e += 0.34 * exp(-dot(dTeal, dTeal) / 0.085);

  vec2 dRight = (uv - vec2(0.84, 0.56)) * aspect;
  e -= 0.24 * exp(-dot(dRight, dRight) / 0.11);

  // Interactive Gaussian topographic mound under cursor / finger
  vec2 dp = (uv - u_pointer) * aspect;
  float r2 = dot(dp, dp);
  float mound = 0.62 * exp(-r2 / 0.046);
  float ring = 0.11 * sin(sqrt(r2) * 24.0 - t * 2.2) * exp(-r2 / 0.075);
  e += u_hover * (mound + ring);

  return e;
}

vec3 topoPalette(float t) {
  // Iridescent spectrum tuned to reference: deep teal -> electric violet -> orchid magenta -> warm gold
  vec3 teal = vec3(0.08, 0.78, 0.72);
  vec3 indigo = vec3(0.39, 0.38, 0.95);
  vec3 magenta = vec3(0.88, 0.29, 0.66);
  vec3 amber = vec3(0.95, 0.68, 0.22);

  float x = fract(t);
  if (x < 0.33) {
    return mix(teal, indigo, smoothstep(0.0, 0.33, x));
  } else if (x < 0.66) {
    return mix(indigo, magenta, smoothstep(0.33, 0.66, x));
  } else {
    return mix(magenta, amber, smoothstep(0.66, 1.0, x));
  }
}

void main() {
  vec2 aspect = vec2(u_res.x / max(u_res.y, 1.0), 1.0);
  // Flip Y so u_pointer matches DOM top-down coordinates
  vec2 uv = vec2(v_uv.x, 1.0 - v_uv.y);

  float h = elevation(uv, u_time, aspect);

  // Razor-crisp GPU anti-aliased iso-contour lines via screen-space derivatives
  float levels = 11.5;
  float scaled = h * levels;
  float fw = max(fwidth(scaled), 0.0005);
  float cellDist = abs(fract(scaled - 0.5) - 0.5) / fw;
  float line = 1.0 - smoothstep(0.45, 1.48, cellDist);

  // Secondary whisper-thin contour glow
  float softGlow = 1.0 - smoothstep(0.4, 4.2, cellDist);

  // Interactive warm-gold spotlight centered on cursor / touch
  vec2 dp = (uv - u_pointer) * aspect;
  float dist = length(dp);
  float spotCore = exp(-(dist * dist) / 0.038) * u_hover;
  float spotHalo = exp(-(dist * dist) / 0.145) * u_hover;

  // Ambient teal highlight on lower-left valley + violet/magenta sweep across card
  float paletteCoord = h * 0.58 + uv.x * 0.42 + (1.0 - uv.y) * 0.16 + 0.12;
  vec3 baseCol = topoPalette(paletteCoord);

  // Warm solar gold elevation highlight around active pointer
  vec3 goldPeak = vec3(0.99, 0.87, 0.36);
  vec3 roseRim = vec3(0.96, 0.44, 0.68);
  vec3 lineCol = mix(baseCol, roseRim, spotHalo * 0.48);
  lineCol = mix(lineCol, goldPeak, spotCore * 0.92);

  // Deep obsidian surface base with subtle ambient radial depth
  vec3 bg = vec3(0.047, 0.043, 0.063);
  bg += vec3(0.015, 0.045, 0.055) * exp(-dot((uv - vec2(0.24, 0.68)) * aspect, (uv - vec2(0.24, 0.68)) * aspect) / 0.22);
  bg += vec3(0.055, 0.018, 0.052) * exp(-dot((uv - vec2(0.82, 0.28)) * aspect, (uv - vec2(0.82, 0.28)) * aspect) / 0.24);
  bg += vec3(0.08, 0.055, 0.015) * spotCore * 0.55;

  // Contour visibility: moody subtle at rest, vividly illuminated near pointer
  float restAlpha = (0.34 + 0.22 * smoothstep(-0.35, 0.55, h)) * u_intensity;
  float activeAlpha = mix(restAlpha, 0.96 * u_intensity, spotCore * 0.88 + spotHalo * 0.25);

  // Subtle edge vignette so card corners feel velvety
  vec2 edge = abs(v_uv - 0.5) * 2.0;
  float vig = 1.0 - smoothstep(0.68, 1.18, length(edge * vec2(0.85, 0.95)));

  vec3 col = bg;
  col += lineCol * softGlow * (0.14 + 0.28 * spotCore) * u_intensity * vig;
  col = mix(col, lineCol, clamp(line * activeAlpha * (0.55 + 0.45 * vig), 0.0, 1.0));

  gl_FragColor = vec4(col, 1.0);
}
`

let rafId = 0
let gl: WebGLRenderingContext | null = null
let program: WebGLProgram | null = null
let buffer: WebGLBuffer | null = null
let ro: ResizeObserver | null = null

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
  const ctx =
    (canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' }) as
      | WebGLRenderingContext
      | null) ??
    (canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' }) as
      | WebGLRenderingContext
      | null)
  if (!ctx) return false

  // Enable fwidth() in WebGL1
  if (typeof WebGL2RenderingContext === 'undefined' || !(ctx instanceof WebGL2RenderingContext)) {
    ctx.getExtension('OES_standard_derivatives')
  }

  const vs = compileShader(ctx, ctx.VERTEX_SHADER, VERT_SRC)
  const fs = compileShader(ctx, ctx.FRAGMENT_SHADER, FRAG_SRC)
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

function syncCanvasSize(canvas: HTMLCanvasElement) {
  const rect = canvas.getBoundingClientRect()
  const maxDpr = isAndroidNative() ? 1.5 : 2
  const dpr = Math.min(window.devicePixelRatio || 1, maxDpr)
  const w = Math.max(2, Math.round(rect.width * dpr))
  const h = Math.max(2, Math.round(rect.height * dpr))
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }
}

onMounted(() => {
  const canvas = canvasRef.value
  if (!canvas || typeof window === 'undefined') return
  if (!initWebGL(canvas) || !gl || !program) return

  syncCanvasSize(canvas)
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(() => syncCanvasSize(canvas))
    ro.observe(canvas)
  }

  const uRes = gl.getUniformLocation(program, 'u_res')
  const uTime = gl.getUniformLocation(program, 'u_time')
  const uPointer = gl.getUniformLocation(program, 'u_pointer')
  const uHover = gl.getUniformLocation(program, 'u_hover')
  const uIntensity = gl.getUniformLocation(program, 'u_intensity')

  const reduced =
    typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

  startTime = performance.now()
  lastFrameTs = startTime

  const renderFrame = (now: number) => {
    if (!gl || !program || !canvasRef.value) return
    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTs) / 1000))
    lastFrameTs = now

    const kPos = 1 - Math.exp(-13 * dt)
    const kHover = 1 - Math.exp(-(props.pointerActive ? 11 : 5.5) * dt)
    smoothX += (props.pointerX - smoothX) * kPos
    smoothY += (props.pointerY - smoothY) * kPos
    smoothHover += ((props.pointerActive ? 1 : 0) - smoothHover) * kHover

    gl.viewport(0, 0, canvasRef.value.width, canvasRef.value.height)
    gl.useProgram(program)
    gl.uniform2f(uRes, canvasRef.value.width, canvasRef.value.height)
    gl.uniform1f(uTime, reduced ? 0.8 : (now - startTime) * 0.001)
    gl.uniform2f(uPointer, smoothX, smoothY)
    gl.uniform1f(uHover, smoothHover)
    gl.uniform1f(uIntensity, props.intensity)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)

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
