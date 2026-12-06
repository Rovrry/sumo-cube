import { defineStore } from 'pinia'
import { ref } from 'vue'
import { useSettingStore } from '@/stores/settingStore'

export type MascotMood = 'idle' | 'happy' | 'thinking' | 'dizzy' | 'celebrate' | 'shy'

export interface MascotPosition {
  x: number
  y: number
}

const MASCOT_VISIBLE_KEY = 'cubebase-mascot-visible'
const MASCOT_POS_KEY = 'cubebase-mascot-pos'

const TIPS_ZH = [
  'F2L 降速 15% 练预判（Lookahead），往往比盲目狂飙手速提速更快！',
  '刚补齐了二阶 Ortega/CLL 与四阶 Parity 公式，快切去 2×2 / 4×4 看看吧！',
  '计时器已升级为「长按 1.0 秒变绿松手起表」，和赛场手感更接近哦~',
  '在智能魔方页点 AI 极速分析，2–5 秒即可秒开 L1–L3 复盘大弹窗！',
  '试试按 Ctrl+\\ 一键收起左侧栏，享受大屏专注拧魔方体验！',
  '桥式（Roux）核心是少换手 + M 层流畅节奏，36 态精选已在三阶等你！',
  '四阶对棱特殊公式 MR2 U2 MR2 Uw2 MR2 MU2 只有 6 步，超好背！',
  '按 Ctrl+K 可以随时全库模糊搜索任意 OLL / PLL / CMLL 状态。'
]

const TIPS_EN = [
  'Slowing F2L down 15% for lookahead beats rushing with pauses every time!',
  'New 2×2 Ortega/CLL & 4×4 Parity presets are ready — switch puzzle mode to explore!',
  'Timer now defaults to a 1.0s hold-to-ready start for competition-like focus.',
  'Try Fast Mode in Smart Cube → AI Coach for 2–5s streaming L1–L3 feedback!',
  'Press Ctrl+\\ anytime to collapse the sidebar for a spacious distraction-free stage.',
  'Roux Method shines with minimal rotations and fluid M-slice flow — 36 cases inside!',
  '4×4 Opposite PLL Parity (MR2 U2 MR2 Uw2 MR2 MU2) is only 6 moves — super quick!',
  'Press Ctrl+K anywhere to fuzzy-search any OLL, PLL, CMLL, or Parity case.'
]

const POKE_LINES_ZH = [
  '别戳啦，我的角块都要被你戳翻色啦 >_<',
  '呜哇！再戳我就要变成 OLL 特殊情况了！',
  '好好好，我认输！快去练两把 F2L 吧 >///<'
]

const POKE_LINES_EN = [
  'Hey! Stop poking or you will twist my corners! >_<',
  'Whoa! Poke me again and I will turn into a 4×4 parity!',
  'Okay okay, I yield! Go practice two F2L pairs! >///<'
]

const DRAG_LINES_ZH = [
  '哎呀头晕啦！放我下来嘛~',
  '起飞咯——我的陀螺仪转晕啦！',
  '轻点轻点，色块要甩飞啦！'
]

const DRAG_LINES_EN = [
  'Whoa, dizzy! Put me down~',
  'Wheee— my gyro is spinning out!',
  'Careful, my stickers might fly off!'
]

function readStoredVisible(): boolean {
  if (typeof localStorage === 'undefined') return true
  return localStorage.getItem(MASCOT_VISIBLE_KEY) !== 'false'
}

function readStoredPos(): MascotPosition | null {
  if (typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(MASCOT_POS_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<MascotPosition>
    if (typeof parsed.x === 'number' && typeof parsed.y === 'number' && Number.isFinite(parsed.x) && Number.isFinite(parsed.y)) {
      return { x: parsed.x, y: parsed.y }
    }
  } catch {
    // Ignore malformed stored position
  }
  return null
}

export const useAiMascotStore = defineStore('aiMascot', () => {
  const visible = ref<boolean>(readStoredVisible())
  const position = ref<MascotPosition | null>(readStoredPos())
  const mood = ref<MascotMood>('idle')
  const bubbleText = ref<string>('')
  const menuOpen = ref<boolean>(false)
  const pokeStreak = ref<number>(0)

  let tipIndex = 0
  let bubbleTimer: ReturnType<typeof setTimeout> | null = null
  let moodTimer: ReturnType<typeof setTimeout> | null = null
  let lastPokeMs = 0

  function isEnLocale(): boolean {
    return useSettingStore().locale === 'en-US'
  }

  function clearTimers(): void {
    if (bubbleTimer !== null) {
      clearTimeout(bubbleTimer)
      bubbleTimer = null
    }
    if (moodTimer !== null) {
      clearTimeout(moodTimer)
      moodTimer = null
    }
  }

  function setVisible(next: boolean): void {
    visible.value = next
    if (!next) {
      menuOpen.value = false
      bubbleText.value = ''
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(MASCOT_VISIBLE_KEY, String(next))
    }
  }

  function setPosition(pos: MascotPosition | null): void {
    position.value = pos
    if (typeof localStorage !== 'undefined') {
      if (pos) localStorage.setItem(MASCOT_POS_KEY, JSON.stringify(pos))
      else localStorage.removeItem(MASCOT_POS_KEY)
    }
  }

  function say(text: string, nextMood: MascotMood = 'happy', durationMs = 4200): void {
    clearTimers()
    mood.value = nextMood
    bubbleText.value = text
    if (durationMs > 0) {
      bubbleTimer = setTimeout(() => {
        if (!menuOpen.value) {
          bubbleText.value = ''
        }
      }, durationMs)
      moodTimer = setTimeout(() => {
        if (mood.value === nextMood) mood.value = 'idle'
      }, Math.min(durationMs, 3500))
    }
  }

  function triggerClickReaction(): void {
    const now = Date.now()
    if (now - lastPokeMs < 1800) {
      pokeStreak.value += 1
    } else {
      pokeStreak.value = 1
    }
    lastPokeMs = now

    const en = isEnLocale()
    if (pokeStreak.value >= 3) {
      const pool = en ? POKE_LINES_EN : POKE_LINES_ZH
      const line = pool[(pokeStreak.value - 3) % pool.length]
      menuOpen.value = true
      say(line, 'shy', 4500)
      return
    }

    const tips = en ? TIPS_EN : TIPS_ZH
    const line = tips[tipIndex % tips.length]
    tipIndex += 1
    menuOpen.value = !menuOpen.value
    say(line, 'happy', 5500)
  }

  function triggerDragDizzy(): void {
    menuOpen.value = false
    const en = isEnLocale()
    const pool = en ? DRAG_LINES_EN : DRAG_LINES_ZH
    const line = pool[Math.floor(Date.now() / 1000) % pool.length]
    say(line, 'dizzy', 0)
  }

  function triggerDragLanded(): void {
    const en = isEnLocale()
    say(en ? 'Safe landing! Ready to cube!' : '安全贴边着陆！随时待命~', 'happy', 2600)
  }

  function celebrateSolve(timeMs: number, isNewBest: boolean): void {
    if (!visible.value) return
    const sec = (timeMs / 1000).toFixed(2)
    const en = isEnLocale()
    if (isNewBest) {
      say(
        en ? `New Personal Best ${sec}s! Blazing fast!` : `刷新个人纪录 ${sec}s！手速起飞啦！`,
        'celebrate',
        5200
      )
    } else {
      say(
        en ? `Nice solve: ${sec}s! Keep the flow going!` : `漂亮！本把 ${sec}s，保持节奏继续冲！`,
        'happy',
        2600
      )
    }
  }

  function setAiThinking(active: boolean): void {
    if (!visible.value) return
    const en = isEnLocale()
    if (active) {
      say(en ? 'Analyzing your solve live...' : '正在高速流式分析你的复原...', 'thinking', 0)
    } else if (mood.value === 'thinking') {
      say(en ? 'AI Coaching Report is ready!' : 'AI 深度复盘报告已生成！', 'celebrate', 3200)
    }
  }

  function closeMenu(): void {
    menuOpen.value = false
    bubbleText.value = ''
  }

  return {
    visible,
    position,
    mood,
    bubbleText,
    menuOpen,
    pokeStreak,
    setVisible,
    setPosition,
    say,
    triggerClickReaction,
    triggerDragDizzy,
    triggerDragLanded,
    celebrateSolve,
    setAiThinking,
    closeMenu
  }
})
