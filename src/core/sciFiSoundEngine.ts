export type SciFiIntroSoundEvent = 'layerTurn' | 'quantumLock' | 'vaultUnseal' | 'revealWhoosh'

interface AudioContextLike {
  currentTime: number
  state: string
  sampleRate: number
  destination: AudioNode
  resume: () => Promise<void>
  createOscillator: () => OscillatorNode
  createGain: () => GainNode
  createBiquadFilter: () => BiquadFilterNode
  createBuffer: (channels: number, length: number, sampleRate: number) => AudioBuffer
  createBufferSource: () => AudioBufferSourceNode
}

let sharedIntroAudioCtx: AudioContextLike | null = null

function getIntroAudioContext(): AudioContextLike | null {
  if (typeof window === 'undefined') return null
  const Ctx =
    (window as Window & { AudioContext?: new () => AudioContextLike; webkitAudioContext?: new () => AudioContextLike })
      .AudioContext ||
    (window as Window & { webkitAudioContext?: new () => AudioContextLike }).webkitAudioContext
  if (!Ctx) return null
  try {
    if (!sharedIntroAudioCtx) {
      sharedIntroAudioCtx = new Ctx()
    }
    if (sharedIntroAudioCtx.state === 'suspended') {
      void sharedIntroAudioCtx.resume().catch(() => {})
    }
    return sharedIntroAudioCtx
  } catch {
    return null
  }
}

function scheduleTone(
  ctx: AudioContextLike,
  opts: {
    startFreq: number
    endFreq?: number
    delay?: number
    duration: number
    type?: OscillatorType
    gain: number
  }
): void {
  try {
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    const start = ctx.currentTime + 0.01 + (opts.delay ?? 0)
    const end = start + opts.duration
    const peak = Math.min(0.16, opts.gain)

    osc.type = opts.type ?? 'sine'
    osc.frequency.setValueAtTime(opts.startFreq, start)
    if (opts.endFreq && opts.endFreq !== opts.startFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(35, opts.endFreq), end)
    }

    g.gain.setValueAtTime(0.0001, start)
    g.gain.exponentialRampToValueAtTime(peak, start + Math.min(0.025, opts.duration * 0.25))
    g.gain.exponentialRampToValueAtTime(0.0001, end)

    osc.connect(g)
    g.connect(ctx.destination)
    osc.start(start)
    osc.stop(end + 0.02)
  } catch {
    // Ignore restricted audio environments
  }
}

function schedulePneumaticHiss(ctx: AudioContextLike, durationSec: number, gainPeak: number): void {
  try {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec))
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * 0.42))
    }
    const src = ctx.createBufferSource()
    src.buffer = buffer

    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.setValueAtTime(2400, ctx.currentTime + 0.01)
    filter.frequency.exponentialRampToValueAtTime(900, ctx.currentTime + 0.01 + durationSec)
    filter.Q.setValueAtTime(2.2, ctx.currentTime + 0.01)

    const g = ctx.createGain()
    const start = ctx.currentTime + 0.01
    g.gain.setValueAtTime(0.0001, start)
    g.gain.exponentialRampToValueAtTime(gainPeak, start + 0.03)
    g.gain.exponentialRampToValueAtTime(0.0001, start + durationSec)

    src.connect(filter)
    filter.connect(g)
    g.connect(ctx.destination)
    src.start(start)
  } catch {
    // Ignore restricted audio environments
  }
}

export function playSciFiIntroSound(event: SciFiIntroSoundEvent, enabled = true, stepIndex = 0): void {
  if (!enabled) return
  const ctx = getIntroAudioContext()
  if (!ctx) return

  switch (event) {
    case 'layerTurn': {
      // Crisp metallic magnetic-detent servo click + ascending harmonic per step
      const pitchShift = 1 + stepIndex * 0.11
      scheduleTone(ctx, {
        startFreq: 190 * pitchShift,
        endFreq: 310 * pitchShift,
        duration: 0.14,
        type: 'triangle',
        gain: 0.065
      })
      scheduleTone(ctx, {
        startFreq: 760 * pitchShift,
        endFreq: 480 * pitchShift,
        delay: 0.1,
        duration: 0.045,
        type: 'sine',
        gain: 0.055
      })
      return
    }

    case 'quantumLock':
      // Deep resonant sub-bass lock + crisp metallic cyan harmonic ping
      scheduleTone(ctx, { startFreq: 118, endFreq: 54, duration: 0.34, type: 'sine', gain: 0.14 })
      scheduleTone(ctx, { startFreq: 523.25, duration: 0.28, delay: 0.03, type: 'triangle', gain: 0.07 })
      scheduleTone(ctx, { startFreq: 1046.5, duration: 0.36, delay: 0.06, type: 'sine', gain: 0.06 })
      return

    case 'vaultUnseal':
      // Pneumatic mechanical box unlatch + warm futuristic sci-fi energy chord
      schedulePneumaticHiss(ctx, 0.32, 0.055)
      scheduleTone(ctx, { startFreq: 261.63, endFreq: 261.63, duration: 0.72, delay: 0.04, type: 'sine', gain: 0.07 })
      scheduleTone(ctx, { startFreq: 392.0, duration: 0.72, delay: 0.08, type: 'triangle', gain: 0.055 })
      scheduleTone(ctx, { startFreq: 587.33, duration: 0.75, delay: 0.12, type: 'sine', gain: 0.05 })
      scheduleTone(ctx, { startFreq: 659.25, duration: 0.78, delay: 0.16, type: 'sine', gain: 0.045 })
      scheduleTone(ctx, { startFreq: 987.77, duration: 0.82, delay: 0.2, type: 'sine', gain: 0.035 })
      return

    case 'revealWhoosh':
      scheduleTone(ctx, { startFreq: 220, endFreq: 520, duration: 0.24, type: 'sine', gain: 0.045 })
      scheduleTone(ctx, { startFreq: 520, endFreq: 180, delay: 0.22, duration: 0.28, type: 'sine', gain: 0.035 })
      return
  }
}
