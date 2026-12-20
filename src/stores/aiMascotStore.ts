import { defineStore } from 'pinia'
import { ref } from 'vue'
import { playPetSound } from '@/core/petSoundEngine'
import { useSettingStore } from '@/stores/settingStore'
import { isCapacitorNative } from '@/utils/mobileEnv'

export type MascotMood =
  | 'idle'
  | 'happy'
  | 'love'
  | 'excited'
  | 'surprised'
  | 'thinking'
  | 'confused'
  | 'sleepy'
  | 'angry'
  | 'sad'
  | 'cool'
  | 'dizzy'
  | 'shy'
  | 'celebrate'

export type MascotIdleAction = 'none' | 'spin' | 'meditate' | 'stretch' | 'playCube' | 'nap'

export interface MascotPosition {
  x: number
  y: number
}

export interface MascotMoodMeta {
  id: MascotMood
  emoji: string
  labelZh: string
  labelEn: string
  lineZh: string
  lineEn: string
}

export interface MascotIdleActionMeta {
  id: Exclude<MascotIdleAction, 'none'>
  emoji: string
  labelZh: string
  labelEn: string
  lineZh: string
  lineEn: string
  durationMs: number
}

export const MASCOT_MIN_SCALE = 0.6
export const MASCOT_MAX_SCALE = 2.0
export const MASCOT_SCALE_STEP = 0.1

export const MASCOT_IDLE_ACTION_CATALOG: readonly MascotIdleActionMeta[] = [
  {
    id: 'spin',
    emoji: '🌀',
    labelZh: '转圈',
    labelEn: 'Spin',
    lineZh: '咻咻——原地转两圈热热身，准备提速啦！',
    lineEn: 'Wheee— twirling around to warm up for a fast solve!',
    durationMs: 2400
  },
  {
    id: 'meditate',
    emoji: '🧘',
    labelZh: '打坐',
    labelEn: 'Zen',
    lineZh: '心静如水… 凌空打坐冥想，在脑海里盲推 8 步十字…',
    lineEn: 'Floating in zen meditation… visualizing an 8-move Cross…',
    durationMs: 6400
  },
  {
    id: 'stretch',
    emoji: '🙆',
    labelZh: '伸懒腰',
    labelEn: 'Stretch',
    lineZh: '嗯啊——伸个大懒腰放松下手腕，拧魔方不累手！',
    lineEn: 'Ahhh— big cozy stretch to keep those wrists nimble!',
    durationMs: 2500
  },
  {
    id: 'playCube',
    emoji: '🧊',
    labelZh: '玩魔方',
    labelEn: 'Juggle',
    lineZh: '哒哒哒！我自己也在偷偷抛接迷你魔方练手速哦~',
    lineEn: 'Clack-clack! Practicing TPS with my mini WCA cube~',
    durationMs: 5200
  },
  {
    id: 'nap',
    emoji: '💤',
    labelZh: '打盹',
    labelEn: 'Nap',
    lineZh: '呼呼… 眯一小会儿，你开始拧魔方我就秒醒！',
    lineEn: 'Zzz… taking a tiny catnap until your next solve!',
    durationMs: 7500
  }
]

export const MASCOT_MOOD_CATALOG: readonly MascotMoodMeta[] = [
  {
    id: 'idle',
    emoji: '👀',
    labelZh: '盯鼠待机',
    labelEn: 'Watch',
    lineZh: '我正在跟着你的鼠标指针看哦，随时准备陪你练魔方！',
    lineEn: 'Eyes locked on your cursor — ready to cube anytime!'
  },
  {
    id: 'happy',
    emoji: '😊',
    labelZh: '开心',
    labelEn: 'Happy',
    lineZh: '今天手感一定超棒，来一把流畅无停顿的 F2L 吧！',
    lineEn: 'Great vibes today! Ready for a buttery-smooth F2L solve!'
  },
  {
    id: 'love',
    emoji: '😍',
    labelZh: '星星眼',
    labelEn: 'Love',
    lineZh: '哇！你的手法太丝滑了，眼睛都冒桃心啦！',
    lineEn: 'Whoa! That fingertrick flow gave me heart-eyes!'
  },
  {
    id: 'excited',
    emoji: '🤩',
    labelZh: '热血燃',
    labelEn: 'Hyped',
    lineZh: '火力全开！这一把绝对要刷新你的最好成绩！',
    lineEn: 'Full throttle! This solve is totally gonna smash your PB!'
  },
  {
    id: 'surprised',
    emoji: '😮',
    labelZh: '惊讶',
    labelEn: 'Surprised',
    lineZh: '诶？！居然跳 OLL 了？！手速快到我都没看清！',
    lineEn: 'Whoa?! An OLL skip?! That was so fast I blinked!'
  },
  {
    id: 'thinking',
    emoji: '🤔',
    labelZh: '思考',
    labelEn: 'Thinking',
    lineZh: '正在高速扫描最佳十字路线与前两层预判方案…',
    lineEn: 'Scanning optimal Cross paths and F2L lookahead lines…'
  },
  {
    id: 'confused',
    emoji: '🤨',
    labelZh: '疑惑',
    labelEn: 'Confused',
    lineZh: '咦？刚才这步好像转成镜像公式了，要不要再核对下？',
    lineEn: 'Wait… was that the mirror case? Let us double-check!'
  },
  {
    id: 'sleepy',
    emoji: '😴',
    labelZh: '打盹',
    labelEn: 'Sleepy',
    lineZh: '呼呼… Zzz… 梦里都在顺畅拧完四阶特殊情况…',
    lineEn: 'Zzz… dreaming about solving 4×4 parity in 2 seconds…'
  },
  {
    id: 'angry',
    emoji: '😤',
    labelZh: '生气',
    labelEn: 'Angry',
    lineZh: '哼！虎尾都炸毛啦！别一直戳我小虎帽，再戳给你发四阶单翻棱！',
    lineEn: 'Hmph! My tail is all puffed up! Stop poking my ears or I summon 4×4 parity!'
  },
  {
    id: 'sad',
    emoji: '🥺',
    labelZh: '委屈',
    labelEn: 'Sad',
    lineZh: '呜呜… 差 0.02 秒就破纪录了，下次一定能稳稳拿下！',
    lineEn: 'Aww… missed PB by 0.02s! We will nail it next solve!'
  },
  {
    id: 'cool',
    emoji: '😎',
    labelZh: '酷炫',
    labelEn: 'Cool',
    lineZh: '戴上墨镜，盲拧气场全开 —— Sub-10 指日可待！',
    lineEn: 'Shades on, zero pauses — Sub-10 energy unlocked!'
  },
  {
    id: 'dizzy',
    emoji: '😵',
    labelZh: '晕眩',
    labelEn: 'Dizzy',
    lineZh: '天旋地转啦——我的六轴陀螺仪快转冒烟了！',
    lineEn: 'Spinning out— my 6-axis gyro is totally dizzy!'
  },
  {
    id: 'shy',
    emoji: '😳',
    labelZh: '害羞',
    labelEn: 'Shy',
    lineZh: '别、别这么一直戳我嘛，我的角块都要害羞翻色啦 >///<',
    lineEn: 'H-hey, stop poking so much, my corners are blushing >///<'
  },
  {
    id: 'celebrate',
    emoji: '🥳',
    labelZh: '庆祝',
    labelEn: 'Celebrate',
    lineZh: '太强啦！撒花庆祝！你就是全场的魔方之星！',
    lineEn: 'Woohoo! Confetti time! Absolute speedcubing mastery!'
  }
]

const MASCOT_VISIBLE_KEY = 'cubebase-mascot-visible'
const MASCOT_POS_KEY = 'cubebase-mascot-pos'
const MASCOT_SCALE_KEY = 'cubebase-mascot-scale'
const MASCOT_SOUND_KEY = 'cubebase-mascot-sound'

const TIPS_ZH = [
  'F2L 降速 15% 练预判（Lookahead），往往比盲目狂飙手速提速更快！',
  '二阶 Ortega/CLL 与四阶 Parity 全部 42 态公式已就绪，切换阶数就能练！',
  '计时器默认「长按 1.0 秒变绿松手起表」，鼠标悬停在我身上滚动滚轮就能放大缩小哦~',
  '右键点我可以随机表演一个新表情，拖到屏幕任意位置我都会乖乖待在原地！',
  '在智能魔方页点 AI 极速分析，2–5 秒即可秒开流式复盘大弹窗！',
  '试试按 Ctrl+\\ 一键收起左侧栏，享受大屏专注拧魔方体验！',
  '桥式（Roux）核心是少换手 + M 层流畅节奏，36 态精选已在三阶等你！',
  '四阶对棱特殊公式 MR2 U2 MR2 Uw2 MR2 MU2 只有 6 步，超好背！'
]

const TIPS_EN = [
  'Slowing F2L down 15% for lookahead beats rushing with pauses every time!',
  'All 42 official 2×2 Ortega/CLL & 4×4 Parity presets are ready to practice!',
  'Hover over me and scroll your mouse wheel to resize me anytime!',
  'Right-click me for a surprise expression, or drag me anywhere — I stay right where you drop me!',
  'Try Fast Mode in Smart Cube → AI Coach for 2–5s streaming feedback!',
  'Press Ctrl+\\ anytime to collapse the sidebar for a distraction-free stage.',
  'Roux Method shines with minimal rotations and fluid M-slice flow — 36 cases inside!',
  '4×4 Opposite PLL Parity (MR2 U2 MR2 Uw2 MR2 MU2) is only 6 moves — super quick!'
]

const POKE_SHY_ZH = [
  '呜呜… 别戳啦，小虎帽和尾巴都要害羞卷起来啦 >_<',
  '呜哇！再戳我就要脸红成 OLL 特殊情况了 >///<'
]

const POKE_SHY_EN = [
  'Meow… stop poking, my ears and tail are curling up shyly! >_<',
  'Whoa! Poke me again and I will blush into an OLL parity! >///<'
]

const POKE_ANGRY_ZH = [
  '哼！连续戳这么多次，尾巴都炸毛啦！快去练两把 F2L 赔罪！',
  '小虎帽都被你戳歪啦！再戳我就开启虎帽少女狂暴模式😤'
]

const POKE_ANGRY_EN = [
  'Hmph! So many pokes — my tail is totally puffed up! Go solve two F2L pairs!',
  'Hey, my tiger hat is crooked! One more poke and I unleash 4×4 parity! 😤'
]

const DRAG_LINES_ZH = [
  '喵呜头晕啦！尾巴甩成螺旋桨了，快放我下来~',
  '起飞咯——小脚悬空啦，我的陀螺仪转晕咯！',
  '轻点轻点，尾尖的小魔方吊坠要甩飞啦！'
]

const DRAG_LINES_EN = [
  'Meow, dizzy! My tail is spinning like a propeller, put me down~',
  'Wheee— my paws are dangling in mid-air!',
  'Careful, the mini cube charm on my tail might fly off!'
]

function clampScale(val: number): number {
  const rounded = Math.round(val * 100) / 100
  return Math.max(MASCOT_MIN_SCALE, Math.min(MASCOT_MAX_SCALE, rounded))
}

function readStoredVisible(): boolean {
  if (typeof localStorage === 'undefined') return !isCapacitorNative()
  const raw = localStorage.getItem(MASCOT_VISIBLE_KEY)
  if (raw === null) return !isCapacitorNative()
  return raw !== 'false'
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

function readStoredScale(): number {
  if (typeof localStorage === 'undefined') return 1
  const raw = Number(localStorage.getItem(MASCOT_SCALE_KEY))
  if (Number.isFinite(raw) && raw >= MASCOT_MIN_SCALE && raw <= MASCOT_MAX_SCALE) {
    return clampScale(raw)
  }
  return 1
}

function readStoredSoundEnabled(): boolean {
  if (typeof localStorage === 'undefined') return true
  return localStorage.getItem(MASCOT_SOUND_KEY) !== 'false'
}

export function getMoodMeta(id: MascotMood): MascotMoodMeta {
  return MASCOT_MOOD_CATALOG.find((m) => m.id === id) ?? MASCOT_MOOD_CATALOG[0]
}

export function getIdleActionMeta(id: Exclude<MascotIdleAction, 'none'>): MascotIdleActionMeta {
  return MASCOT_IDLE_ACTION_CATALOG.find((a) => a.id === id) ?? MASCOT_IDLE_ACTION_CATALOG[0]
}

export const useAiMascotStore = defineStore('aiMascot', () => {
  const visible = ref<boolean>(readStoredVisible())
  const position = ref<MascotPosition | null>(readStoredPos())
  const scale = ref<number>(readStoredScale())
  const soundEnabled = ref<boolean>(readStoredSoundEnabled())
  const mood = ref<MascotMood>('idle')
  const idleAction = ref<MascotIdleAction>('none')
  const bubbleText = ref<string>('')
  const menuOpen = ref<boolean>(false)
  const pokeStreak = ref<number>(0)
  const showcaseActive = ref<boolean>(false)

  let tipIndex = 0
  let showcaseIndex = 0
  let bubbleTimer: ReturnType<typeof setTimeout> | null = null
  let moodTimer: ReturnType<typeof setTimeout> | null = null
  let idleActionTimer: ReturnType<typeof setTimeout> | null = null
  let showcaseTimer: ReturnType<typeof setInterval> | null = null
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

  function stopIdleAction(): void {
    if (idleActionTimer !== null) {
      clearTimeout(idleActionTimer)
      idleActionTimer = null
    }
    idleAction.value = 'none'
  }

  function stopShowcase(): void {
    showcaseActive.value = false
    if (showcaseTimer !== null) {
      clearInterval(showcaseTimer)
      showcaseTimer = null
    }
  }

  function setVisible(next: boolean): void {
    visible.value = next
    if (!next) {
      stopShowcase()
      stopIdleAction()
      menuOpen.value = false
      bubbleText.value = ''
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(MASCOT_VISIBLE_KEY, String(next))
    }
  }

  function setSoundEnabled(next: boolean): void {
    soundEnabled.value = next
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(MASCOT_SOUND_KEY, String(next))
    }
    if (next) {
      playPetSound('click', true)
    }
  }

  function toggleSound(): void {
    setSoundEnabled(!soundEnabled.value)
  }

  function setPosition(pos: MascotPosition | null): void {
    position.value = pos
    if (typeof localStorage !== 'undefined') {
      if (pos) localStorage.setItem(MASCOT_POS_KEY, JSON.stringify(pos))
      else localStorage.removeItem(MASCOT_POS_KEY)
    }
  }

  function setScale(next: number): void {
    const prev = scale.value
    const clamped = clampScale(next)
    scale.value = clamped
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(MASCOT_SCALE_KEY, String(clamped))
    }
    if (clamped > prev) {
      playPetSound('scaleUp', soundEnabled.value)
    } else if (clamped < prev) {
      playPetSound('scaleDown', soundEnabled.value)
    }
  }

  function adjustScale(delta: number): void {
    setScale(scale.value + delta)
  }

  function resetScale(): void {
    setScale(1)
  }

  function resetPositionAndScale(): void {
    setPosition(null)
    setScale(1)
  }

  function say(text: string, nextMood: MascotMood = 'happy', durationMs = 4200): void {
    clearTimers()
    mood.value = nextMood
    bubbleText.value = text
    if (durationMs > 0) {
      bubbleTimer = setTimeout(() => {
        if (!menuOpen.value && !showcaseActive.value) {
          bubbleText.value = ''
        }
      }, durationMs)
      moodTimer = setTimeout(() => {
        if (mood.value === nextMood && !showcaseActive.value) {
          mood.value = 'idle'
        }
      }, Math.min(durationMs, 3800))
    }
  }

  function triggerIdleAction(
    action: Exclude<MascotIdleAction, 'none'>,
    options?: { fromAuto?: boolean; keepMenu?: boolean }
  ): void {
    if (!visible.value) return
    stopShowcase()
    stopIdleAction()
    clearTimers()

    const meta = getIdleActionMeta(action)
    mood.value = action === 'nap' ? 'sleepy' : 'idle'
    idleAction.value = action

    if (options?.keepMenu !== undefined) {
      menuOpen.value = options.keepMenu
    }

    if (!options?.fromAuto) {
      const en = isEnLocale()
      bubbleText.value = en ? meta.lineEn : meta.lineZh
      playPetSound(`idle:${action}`, soundEnabled.value)
      bubbleTimer = setTimeout(() => {
        if (!menuOpen.value && !showcaseActive.value) {
          bubbleText.value = ''
        }
      }, meta.durationMs)
    }

    idleActionTimer = setTimeout(() => {
      if (idleAction.value === action) {
        idleAction.value = 'none'
        if (action === 'nap' && mood.value === 'sleepy') {
          mood.value = 'idle'
        }
      }
    }, meta.durationMs)
  }

  function triggerExpression(
    nextMood: MascotMood,
    options?: { keepMenu?: boolean; durationMs?: number; fromShowcase?: boolean }
  ): void {
    stopIdleAction()
    if (!options?.fromShowcase) {
      stopShowcase()
    }
    if (options?.keepMenu !== undefined) {
      menuOpen.value = options.keepMenu
    }
    const meta = getMoodMeta(nextMood)
    const en = isEnLocale()
    const durationMs = options?.durationMs ?? (nextMood === 'idle' || nextMood === 'sleepy' ? 3200 : 4400)
    playPetSound(`mood:${nextMood}`, soundEnabled.value)
    say(en ? meta.lineEn : meta.lineZh, nextMood, durationMs)
  }

  function triggerRandomExpression(): void {
    stopShowcase()
    stopIdleAction()
    const candidates = MASCOT_MOOD_CATALOG.filter((m) => m.id !== mood.value && m.id !== 'idle')
    const picked = candidates[Math.floor(Math.random() * candidates.length)] ?? MASCOT_MOOD_CATALOG[1]
    const en = isEnLocale()
    playPetSound(`mood:${picked.id}`, soundEnabled.value)
    say(en ? picked.lineEn : picked.lineZh, picked.id, 4200)
  }

  function startShowcase(): void {
    stopShowcase()
    stopIdleAction()
    showcaseActive.value = true
    showcaseIndex = 0
    const playStep = () => {
      const meta = MASCOT_MOOD_CATALOG[showcaseIndex % MASCOT_MOOD_CATALOG.length]
      showcaseIndex += 1
      triggerExpression(meta.id, { durationMs: 0, fromShowcase: true })
    }
    playStep()
    showcaseTimer = setInterval(playStep, 2200)
  }

  function toggleShowcase(): void {
    if (showcaseActive.value) {
      stopShowcase()
      mood.value = 'idle'
      return
    }
    startShowcase()
  }

  function triggerClickReaction(): void {
    stopShowcase()
    stopIdleAction()
    const now = Date.now()
    if (now - lastPokeMs < 1800) {
      pokeStreak.value += 1
    } else {
      pokeStreak.value = 1
    }
    lastPokeMs = now

    const en = isEnLocale()
    if (pokeStreak.value >= 5) {
      const pool = en ? POKE_ANGRY_EN : POKE_ANGRY_ZH
      const line = pool[(pokeStreak.value - 5) % pool.length]
      menuOpen.value = true
      playPetSound('mood:angry', soundEnabled.value)
      say(line, 'angry', 4600)
      return
    }
    if (pokeStreak.value >= 3) {
      const pool = en ? POKE_SHY_EN : POKE_SHY_ZH
      const line = pool[(pokeStreak.value - 3) % pool.length]
      menuOpen.value = true
      playPetSound('mood:shy', soundEnabled.value)
      say(line, 'shy', 4400)
      return
    }

    const tips = en ? TIPS_EN : TIPS_ZH
    const line = tips[tipIndex % tips.length]
    const clickMoods: MascotMood[] = ['happy', 'excited', 'love', 'cool']
    const nextMood = clickMoods[tipIndex % clickMoods.length]
    tipIndex += 1
    menuOpen.value = !menuOpen.value
    playPetSound('click', soundEnabled.value)
    say(line, nextMood, 5400)
  }

  function triggerDragDizzy(): void {
    stopShowcase()
    stopIdleAction()
    menuOpen.value = false
    const en = isEnLocale()
    const pool = en ? DRAG_LINES_EN : DRAG_LINES_ZH
    const line = pool[Math.floor(Date.now() / 1000) % pool.length]
    playPetSound('mood:dizzy', soundEnabled.value)
    say(line, 'dizzy', 0)
  }

  function triggerDragLanded(): void {
    const en = isEnLocale()
    playPetSound('dragLand', soundEnabled.value)
    say(en ? 'Settled right here! Ready to cube!' : '就在这里安家啦！随时陪你拧魔方~', 'happy', 2600)
  }

  function enterSleepy(): void {
    if (!visible.value || menuOpen.value || showcaseActive.value || mood.value !== 'idle' || idleAction.value !== 'none') return
    clearTimers()
    mood.value = 'sleepy'
    idleAction.value = 'nap'
    bubbleText.value = ''
  }

  function wakeUpFromSleep(): void {
    if (mood.value !== 'sleepy' && idleAction.value !== 'nap') return
    stopIdleAction()
    const en = isEnLocale()
    playPetSound('mood:surprised', soundEnabled.value)
    say(en ? 'Whoa, I am awake! Ready to cube!' : '哎呀醒啦！精神满满继续练！', 'surprised', 2400)
  }

  function celebrateRecord(title: string, timeText: string, deltaText?: string): void {
    if (!visible.value) return
    stopShowcase()
    stopIdleAction()
    const suffix = deltaText ? ` (${deltaText})` : ''
    say(`${title} · ${timeText}${suffix}`, 'celebrate', 5200)
  }

  function celebrateSolve(timeMs: number, isNewBest: boolean): void {
    if (!visible.value) return
    stopShowcase()
    stopIdleAction()
    const sec = (timeMs / 1000).toFixed(2)
    const en = isEnLocale()
    if (isNewBest) {
      playPetSound('mood:celebrate', soundEnabled.value)
      say(
        en ? `New Personal Best ${sec}s! Blazing fast!` : `刷新个人纪录 ${sec}s！手速起飞啦！`,
        'celebrate',
        5200
      )
    } else {
      playPetSound('mood:happy', soundEnabled.value)
      say(
        en ? `Nice solve: ${sec}s! Keep the flow going!` : `漂亮！本把 ${sec}s，保持节奏继续冲！`,
        'excited',
        2800
      )
    }
  }

  function setAiThinking(active: boolean): void {
    if (!visible.value) return
    stopShowcase()
    stopIdleAction()
    const en = isEnLocale()
    if (active) {
      playPetSound('mood:thinking', soundEnabled.value)
      say(en ? 'Analyzing your solve live...' : '正在高速流式分析你的复原...', 'thinking', 0)
    } else if (mood.value === 'thinking') {
      playPetSound('mood:celebrate', soundEnabled.value)
      say(en ? 'AI Coaching Report is ready!' : 'AI 深度复盘报告已生成！', 'celebrate', 3400)
    }
  }

  function closeMenu(): void {
    stopShowcase()
    menuOpen.value = false
    bubbleText.value = ''
  }

  return {
    visible,
    position,
    scale,
    soundEnabled,
    mood,
    idleAction,
    bubbleText,
    menuOpen,
    pokeStreak,
    showcaseActive,
    setVisible,
    setSoundEnabled,
    toggleSound,
    setPosition,
    setScale,
    adjustScale,
    resetScale,
    resetPositionAndScale,
    say,
    triggerIdleAction,
    stopIdleAction,
    triggerExpression,
    triggerRandomExpression,
    startShowcase,
    stopShowcase,
    toggleShowcase,
    triggerClickReaction,
    triggerDragDizzy,
    triggerDragLanded,
    enterSleepy,
    wakeUpFromSleep,
    celebrateRecord,
    celebrateSolve,
    setAiThinking,
    closeMenu
  }
})
