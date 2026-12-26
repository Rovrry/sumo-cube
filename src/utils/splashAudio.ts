/**
 * Procedural Web Audio synthesizer tightly synchronized to LaunchSplashOverlay's 4-act timeline.
 * Zero external audio files, offline-safe, soft studio mastering, smooth fade-out on skip/unmount.
 */

export interface SplashAudioController {
  start: () => boolean
  stop: (fadeMs?: number) => void
}

type AudioContextCtor = typeof AudioContext

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor }
  return w.AudioContext || w.webkitAudioContext || null
}

function createNoiseBuffer(ctx: AudioContext, durationSec = 1.2): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec))
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  // Slightly pink-tilted smooth noise for silky air whooshes & vellum brush glides
  let b0 = 0
  let b1 = 0
  let b2 = 0
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1
    b0 = 0.99765 * b0 + white * 0.099046
    b1 = 0.963 * b1 + white * 0.2965164
    b2 = 0.57 * b2 + white * 1.0526913
    data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.16
  }
  return buffer
}

export function createSplashAudioEngine(): SplashAudioController {
  let ctx: AudioContext | null = null
  let master: GainNode | null = null
  let stopped = false
  let resumeListenerBound = false

  function removeResumeListeners() {
    if (!resumeListenerBound || typeof window === 'undefined') return
    resumeListenerBound = false
    window.removeEventListener('pointerdown', handleGestureResume, true)
    window.removeEventListener('keydown', handleGestureResume, true)
  }

  function handleGestureResume() {
    if (!ctx || stopped) return
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {})
    }
    removeResumeListeners()
  }

  function playTone(
    ac: AudioContext,
    dest: AudioNode,
    t0: number,
    opts: {
      type?: OscillatorType
      freqStart: number
      freqEnd?: number
      duration: number
      gain: number
      attack?: number
    }
  ) {
    const osc = ac.createOscillator()
    const env = ac.createGain()
    osc.type = opts.type ?? 'sine'
    osc.frequency.setValueAtTime(opts.freqStart, t0)
    if (opts.freqEnd && opts.freqEnd !== opts.freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqEnd), t0 + opts.duration)
    }

    const attack = opts.attack ?? 0.008
    env.gain.setValueAtTime(0.0001, t0)
    env.gain.linearRampToValueAtTime(opts.gain, t0 + attack)
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.duration)

    osc.connect(env)
    env.connect(dest)
    osc.start(t0)
    osc.stop(t0 + opts.duration + 0.02)
  }

  function playFilteredNoise(
    ac: AudioContext,
    dest: AudioNode,
    noiseBuf: AudioBuffer,
    t0: number,
    opts: {
      filterType?: BiquadFilterType
      freqStart: number
      freqEnd: number
      q?: number
      duration: number
      gain: number
      attack?: number
    }
  ) {
    const src = ac.createBufferSource()
    src.buffer = noiseBuf
    src.loop = true

    const filter = ac.createBiquadFilter()
    filter.type = opts.filterType ?? 'bandpass'
    filter.Q.setValueAtTime(opts.q ?? 2.2, t0)
    filter.frequency.setValueAtTime(opts.freqStart, t0)
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, opts.freqEnd), t0 + opts.duration)

    const env = ac.createGain()
    const attack = opts.attack ?? Math.min(0.04, opts.duration * 0.25)
    env.gain.setValueAtTime(0.0001, t0)
    env.gain.linearRampToValueAtTime(opts.gain, t0 + attack)
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.duration)

    src.connect(filter)
    filter.connect(env)
    env.connect(dest)
    src.start(t0)
    src.stop(t0 + opts.duration + 0.03)
  }

  function scheduleFullScore(ac: AudioContext, dest: AudioNode) {
    const base = ac.currentTime + 0.02
    const noiseBuf = createNoiseBuffer(ac, 1.0)

    // ==================== ACT 1A (0.00s -> 0.88s): 3D Die-Cut Sticker Cluster Burst ====================
    // Center Hero Tiger-Hat Sticker elastic pop
    playTone(ac, dest, base + 0.01, {
      type: 'sine',
      freqStart: 275,
      freqEnd: 540,
      duration: 0.14,
      gain: 0.26,
      attack: 0.006
    })
    playTone(ac, dest, base + 0.015, {
      type: 'triangle',
      freqStart: 550,
      freqEnd: 740,
      duration: 0.08,
      gain: 0.09,
      attack: 0.004
    })

    // 7 satellite stickers bursting out in playful rising pentatonic bubbles
    const satBursts: Array<{ ms: number; freq: number }> = [
      { ms: 42, freq: 523.25 }, // C5
      { ms: 76, freq: 587.33 }, // D5
      { ms: 96, freq: 659.25 }, // E5
      { ms: 112, freq: 783.99 }, // G5
      { ms: 124, freq: 880.0 }, // A5
      { ms: 136, freq: 1046.5 }, // C6
      { ms: 150, freq: 1174.66 } // D6
    ]
    for (const item of satBursts) {
      const t = base + item.ms / 1000
      playTone(ac, dest, t, {
        type: 'sine',
        freqStart: item.freq * 0.72,
        freqEnd: item.freq,
        duration: 0.095,
        gain: 0.125,
        attack: 0.005
      })
      // Soft damped tabletop settle tap ~390ms later
      playTone(ac, dest, t + 0.39, {
        type: 'triangle',
        freqStart: 195,
        freqEnd: 92,
        duration: 0.055,
        gain: 0.045,
        attack: 0.003
      })
    }

    // ==================== ACT 1B (0.92s -> 1.10s): Magnetic Snap Gather ====================
    playFilteredNoise(ac, dest, noiseBuf, base + 0.92, {
      filterType: 'bandpass',
      freqStart: 360,
      freqEnd: 1750,
      q: 2.0,
      duration: 0.165,
      gain: 0.22,
      attack: 0.025
    })
    playTone(ac, dest, base + 1.075, {
      type: 'sine',
      freqStart: 420,
      freqEnd: 240,
      duration: 0.065,
      gain: 0.14,
      attack: 0.004
    })

    // ==================== ACT 2 (1.10s -> 1.66s): 3D Coin Flip & Speed Pills ====================
    // Crisp ceramic-metallic coin flip + spin air
    playFilteredNoise(ac, dest, noiseBuf, base + 1.11, {
      filterType: 'bandpass',
      freqStart: 950,
      freqEnd: 2700,
      q: 3.1,
      duration: 0.24,
      gain: 0.14,
      attack: 0.015
    })
    playTone(ac, dest, base + 1.12, {
      type: 'sine',
      freqStart: 1318.5,
      freqEnd: 1396.9,
      duration: 0.34,
      gain: 0.17,
      attack: 0.005
    })
    playTone(ac, dest, base + 1.122, {
      type: 'triangle',
      freqStart: 2637.0,
      freqEnd: 2637.0,
      duration: 0.2,
      gain: 0.06,
      attack: 0.004
    })
    // Comic speed-pill micro sparks
    playTone(ac, dest, base + 1.19, {
      type: 'sine',
      freqStart: 1760,
      freqEnd: 2349,
      duration: 0.08,
      gain: 0.075,
      attack: 0.003
    })
    playTone(ac, dest, base + 1.23, {
      type: 'sine',
      freqStart: 1975,
      freqEnd: 2637,
      duration: 0.08,
      gain: 0.065,
      attack: 0.003
    })

    // ==================== ACT 3 (1.68s -> 2.60s): Golden Ink Brush Calligraphy ====================
    // Left Tiger-Hat Emblem pop-in
    playTone(ac, dest, base + 1.74, {
      type: 'sine',
      freqStart: 392,
      freqEnd: 587.33,
      duration: 0.13,
      gain: 0.16,
      attack: 0.006
    })

    // 4 cursive brush strokes ("S", "u", "M", "o") — silky vellum glide + delicate harp accents
    const strokes: Array<{ ms: number; dur: number; note: number; f0: number; f1: number }> = [
      { ms: 1720, dur: 0.24, note: 783.99, f0: 1700, f1: 3100 }, // S (G5)
      { ms: 1910, dur: 0.21, note: 880.0, f0: 1900, f1: 3300 }, // u (A5)
      { ms: 2070, dur: 0.26, note: 987.77, f0: 1800, f1: 3500 }, // M (B5)
      { ms: 2290, dur: 0.2, note: 1174.66, f0: 2100, f1: 3600 } // o (D6)
    ]
    for (const s of strokes) {
      const t = base + s.ms / 1000
      playFilteredNoise(ac, dest, noiseBuf, t, {
        filterType: 'bandpass',
        freqStart: s.f0,
        freqEnd: s.f1,
        q: 2.6,
        duration: s.dur,
        gain: 0.105,
        attack: 0.025
      })
      playTone(ac, dest, t + 0.01, {
        type: 'sine',
        freqStart: s.note,
        duration: 0.22,
        gain: 0.075,
        attack: 0.007
      })
    }

    // Trailing period dot "." golden spark chime (2445ms)
    const dotT = base + 2.445
    playTone(ac, dest, dotT, {
      type: 'sine',
      freqStart: 1318.51, // E6
      duration: 0.56,
      gain: 0.19,
      attack: 0.005
    })
    playTone(ac, dest, dotT + 0.006, {
      type: 'sine',
      freqStart: 1975.53, // B6
      duration: 0.42,
      gain: 0.095,
      attack: 0.005
    })
    playTone(ac, dest, dotT + 0.012, {
      type: 'triangle',
      freqStart: 2637.02, // E7 shimmer
      duration: 0.28,
      gain: 0.045,
      attack: 0.005
    })

    // ==================== ACT 4 (2.62s -> 3.45s): Studio Lockup & Bouncing Subtitle ====================
    // Warm translucent studio Cadd9 resolution bloom
    const chordT = base + 2.62
    const chordFreqs = [523.25, 659.25, 783.99, 1174.66] // C5, E5, G5, D6
    chordFreqs.forEach((freq, idx) => {
      playTone(ac, dest, chordT + idx * 0.018, {
        type: 'sine',
        freqStart: freq,
        duration: 0.88,
        gain: idx === 3 ? 0.055 : 0.075,
        attack: 0.055
      })
    })

    // Feather-light bouncing character ticks for "素 魔 · S U M O"
    const charNotes = [1046.5, 1174.66, 1318.51, 1567.98, 1760.0, 1975.53, 2093.0]
    charNotes.forEach((freq, idx) => {
      playTone(ac, dest, base + 2.63 + idx * 0.038, {
        type: 'sine',
        freqStart: freq,
        duration: 0.085,
        gain: 0.038,
        attack: 0.004
      })
    })
  }

  return {
    start(): boolean {
      if (stopped) return false
      const Ctor = getAudioContextCtor()
      if (!Ctor) return false
      try {
        ctx = new Ctor()
        master = ctx.createGain()
        // Gentle low-pass smoothing filter so phone speakers sound silky & organic
        const softener = ctx.createBiquadFilter()
        softener.type = 'lowpass'
        softener.frequency.setValueAtTime(7600, ctx.currentTime)
        softener.Q.setValueAtTime(0.6, ctx.currentTime)

        master.gain.setValueAtTime(0.36, ctx.currentTime)
        master.connect(softener)
        softener.connect(ctx.destination)

        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => {})
          if (!resumeListenerBound && typeof window !== 'undefined') {
            resumeListenerBound = true
            window.addEventListener('pointerdown', handleGestureResume, true)
            window.addEventListener('keydown', handleGestureResume, true)
          }
        }

        scheduleFullScore(ctx, master)
        return true
      } catch {
        return false
      }
    },

    stop(fadeMs = 130) {
      if (stopped) return
      stopped = true
      removeResumeListeners()
      const ac = ctx
      const m = master
      ctx = null
      master = null
      if (!ac) return
      try {
        const now = ac.currentTime
        if (m) {
          m.gain.cancelScheduledValues(now)
          m.gain.setValueAtTime(Math.max(0.0001, m.gain.value), now)
          m.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(0.02, fadeMs / 1000))
        }
        window.setTimeout(() => {
          void ac.close().catch(() => {})
        }, fadeMs + 40)
      } catch {
        void ac.close().catch(() => {})
      }
    }
  }
}
