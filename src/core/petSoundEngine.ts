import type { MascotIdleAction, MascotMood } from '@/stores/aiMascotStore'

export type PetSoundEvent =
  | 'click'
  | 'dragStart'
  | 'dragLand'
  | 'scaleUp'
  | 'scaleDown'
  | 'recordFanfare'
  | `mood:${MascotMood}`
  | `idle:${Exclude<MascotIdleAction, 'none'>}`

interface AudioContextLike {
  currentTime: number
  state: string
  destination: AudioNode
  resume: () => Promise<void>
  createOscillator: () => OscillatorNode
  createGain: () => GainNode
}

let sharedAudioCtx: AudioContextLike | null = null

function getAudioContext(): AudioContextLike | null {
  if (typeof window === 'undefined') return null
  const Ctx =
    (window as Window & { AudioContext?: new () => AudioContextLike; webkitAudioContext?: new () => AudioContextLike })
      .AudioContext ||
    (window as Window & { webkitAudioContext?: new () => AudioContextLike }).webkitAudioContext
  if (!Ctx) return null
  try {
    if (!sharedAudioCtx) {
      sharedAudioCtx = new Ctx()
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume().catch(() => {})
    }
    return sharedAudioCtx
  } catch {
    return null
  }
}

export function unlockAudioContext(): void {
  void getAudioContext()
}

export function playWheelTickSound(): void {
  const ctx = getAudioContext()
  if (!ctx) return
  const start = ctx.currentTime + 0.002
  try {
    // Crisp tactile mechanical wheel detent click (dual micro-transient, ~14ms)
    const bodyOsc = ctx.createOscillator()
    const bodyGain = ctx.createGain()
    bodyOsc.type = 'triangle'
    bodyOsc.frequency.setValueAtTime(1680, start)
    bodyOsc.frequency.exponentialRampToValueAtTime(520, start + 0.015)
    bodyGain.gain.setValueAtTime(0.0001, start)
    bodyGain.gain.exponentialRampToValueAtTime(0.11, start + 0.002)
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.016)
    bodyOsc.connect(bodyGain)
    bodyGain.connect(ctx.destination)
    bodyOsc.start(start)
    bodyOsc.stop(start + 0.02)

    const clickOsc = ctx.createOscillator()
    const clickGain = ctx.createGain()
    clickOsc.type = 'sine'
    clickOsc.frequency.setValueAtTime(3200, start)
    clickOsc.frequency.exponentialRampToValueAtTime(1350, start + 0.008)
    clickGain.gain.setValueAtTime(0.0001, start)
    clickGain.gain.exponentialRampToValueAtTime(0.055, start + 0.0012)
    clickGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.009)
    clickOsc.connect(clickGain)
    clickGain.connect(ctx.destination)
    clickOsc.start(start)
    clickOsc.stop(start + 0.012)
  } catch {
    // Gracefully ignore audio errors in restricted environments
  }
}

interface ToneSpec {
  freq: number
  endFreq?: number
  delay?: number
  duration: number
  type?: OscillatorType
  gain?: number
}

function playTones(tones: ToneSpec[]): void {
  const ctx = getAudioContext()
  if (!ctx) return
  const base = ctx.currentTime + 0.01

  for (const t of tones) {
    try {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      const start = base + (t.delay ?? 0)
      const end = start + t.duration
      const peak = Math.min(0.18, t.gain ?? 0.08)

      osc.type = t.type ?? 'sine'
      osc.frequency.setValueAtTime(t.freq, start)
      if (t.endFreq && t.endFreq !== t.freq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, t.endFreq), end)
      }

      gain.gain.setValueAtTime(0.0001, start)
      gain.gain.exponentialRampToValueAtTime(peak, start + Math.min(0.025, t.duration * 0.25))
      gain.gain.exponentialRampToValueAtTime(0.0001, end)

      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(start)
      osc.stop(end + 0.02)
    } catch {
      // Gracefully ignore audio scheduling errors in restricted environments
    }
  }
}

export function playPetSound(event: PetSoundEvent, enabled = true): void {
  if (!enabled) return

  switch (event) {
    case 'click':
      // Cute bright feline chirp
      playTones([
        { freq: 620, endFreq: 860, duration: 0.09, type: 'sine', gain: 0.085 },
        { freq: 930, endFreq: 1080, delay: 0.055, duration: 0.07, type: 'triangle', gain: 0.05 }
      ])
      return

    case 'dragStart':
      playTones([{ freq: 380, endFreq: 740, duration: 0.13, type: 'sine', gain: 0.065 }])
      return

    case 'dragLand':
      playTones([
        { freq: 520, endFreq: 350, duration: 0.075, type: 'sine', gain: 0.075 },
        { freq: 420, endFreq: 560, delay: 0.06, duration: 0.09, type: 'triangle', gain: 0.055 }
      ])
      return

    case 'scaleUp':
      playTones([{ freq: 580, endFreq: 760, duration: 0.065, type: 'sine', gain: 0.055 }])
      return

    case 'scaleDown':
      playTones([{ freq: 640, endFreq: 470, duration: 0.065, type: 'sine', gain: 0.055 }])
      return

    case 'recordFanfare':
      // Radiant PB victory arpeggio + shimmering high chord
      playTones([
        { freq: 523.25, duration: 0.12, delay: 0.0, type: 'triangle', gain: 0.11 }, // C5
        { freq: 659.25, duration: 0.12, delay: 0.08, type: 'triangle', gain: 0.11 }, // E5
        { freq: 783.99, duration: 0.13, delay: 0.16, type: 'triangle', gain: 0.11 }, // G5
        { freq: 1046.5, duration: 0.34, delay: 0.24, type: 'triangle', gain: 0.12 }, // C6
        { freq: 1318.5, duration: 0.32, delay: 0.30, type: 'sine', gain: 0.08 }, // E6
        { freq: 1567.98, duration: 0.38, delay: 0.36, type: 'sine', gain: 0.075 } // G6
      ])
      return

    case 'mood:idle':
      playTones([{ freq: 523.25, endFreq: 587.33, duration: 0.09, type: 'sine', gain: 0.05 }])
      return

    case 'mood:happy':
      playTones([
        { freq: 659.25, duration: 0.09, type: 'sine', gain: 0.075 },
        { freq: 880, delay: 0.075, duration: 0.12, type: 'sine', gain: 0.075 }
      ])
      return

    case 'mood:love':
      playTones([
        { freq: 659.25, duration: 0.1, type: 'sine', gain: 0.065 },
        { freq: 830.61, delay: 0.08, duration: 0.11, type: 'sine', gain: 0.065 },
        { freq: 987.77, delay: 0.16, duration: 0.18, type: 'sine', gain: 0.07 }
      ])
      return

    case 'mood:excited':
      playTones([
        { freq: 587.33, duration: 0.07, type: 'triangle', gain: 0.08 },
        { freq: 783.99, delay: 0.06, duration: 0.07, type: 'triangle', gain: 0.08 },
        { freq: 1174.66, delay: 0.12, duration: 0.15, type: 'sine', gain: 0.085 }
      ])
      return

    case 'mood:surprised':
      playTones([{ freq: 440, endFreq: 1020, duration: 0.14, type: 'sine', gain: 0.075 }])
      return

    case 'mood:thinking':
      playTones([
        { freq: 440, duration: 0.09, type: 'sine', gain: 0.055 },
        { freq: 523.25, delay: 0.11, duration: 0.11, type: 'sine', gain: 0.055 }
      ])
      return

    case 'mood:confused':
      playTones([{ freq: 390, endFreq: 610, duration: 0.17, type: 'triangle', gain: 0.065 }])
      return

    case 'mood:sleepy':
      playTones([
        { freq: 440, endFreq: 349.23, duration: 0.22, type: 'sine', gain: 0.05 },
        { freq: 349.23, endFreq: 293.66, delay: 0.2, duration: 0.26, type: 'sine', gain: 0.045 }
      ])
      return

    case 'mood:angry':
      playTones([
        { freq: 230, endFreq: 170, duration: 0.11, type: 'sawtooth', gain: 0.05 },
        { freq: 210, endFreq: 150, delay: 0.11, duration: 0.12, type: 'sawtooth', gain: 0.05 }
      ])
      return

    case 'mood:sad':
      playTones([
        { freq: 493.88, duration: 0.14, type: 'sine', gain: 0.06 },
        { freq: 440, delay: 0.13, duration: 0.15, type: 'sine', gain: 0.055 },
        { freq: 392, delay: 0.26, duration: 0.22, type: 'sine', gain: 0.05 }
      ])
      return

    case 'mood:cool':
      playTones([
        { freq: 329.63, duration: 0.11, type: 'triangle', gain: 0.07 },
        { freq: 493.88, delay: 0.09, duration: 0.18, type: 'triangle', gain: 0.075 }
      ])
      return

    case 'mood:dizzy':
      playTones([
        { freq: 520, endFreq: 720, duration: 0.08, type: 'sine', gain: 0.06 },
        { freq: 720, endFreq: 460, delay: 0.08, duration: 0.09, type: 'sine', gain: 0.06 },
        { freq: 460, endFreq: 680, delay: 0.17, duration: 0.1, type: 'sine', gain: 0.055 }
      ])
      return

    case 'mood:shy':
      playTones([
        { freq: 740, endFreq: 900, duration: 0.08, type: 'sine', gain: 0.06 },
        { freq: 860, endFreq: 780, delay: 0.075, duration: 0.09, type: 'sine', gain: 0.055 }
      ])
      return

    case 'mood:celebrate':
      playTones([
        { freq: 523.25, duration: 0.09, type: 'triangle', gain: 0.085 },
        { freq: 659.25, delay: 0.07, duration: 0.09, type: 'triangle', gain: 0.085 },
        { freq: 783.99, delay: 0.14, duration: 0.1, type: 'triangle', gain: 0.085 },
        { freq: 1046.5, delay: 0.21, duration: 0.22, type: 'sine', gain: 0.09 }
      ])
      return

    case 'idle:drawCircles':
      // Cute soft rhythmic doodle chirps while drawing circles with a stick
      playTones([
        { freq: 480, endFreq: 560, duration: 0.08, type: 'sine', gain: 0.05 },
        { freq: 560, endFreq: 460, delay: 0.12, duration: 0.09, type: 'sine', gain: 0.05 },
        { freq: 520, endFreq: 620, delay: 0.25, duration: 0.1, type: 'triangle', gain: 0.045 }
      ])
      return

    case 'idle:nap':
      playTones([{ freq: 392, endFreq: 311, duration: 0.26, type: 'sine', gain: 0.045 }])
      return
  }
}
