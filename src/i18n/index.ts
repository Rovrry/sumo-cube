import { computed } from 'vue'
import { useSettingStore } from '@/stores/settingStore'
import type { AppLocale } from '@/types/domain'

const MESSAGES = {
  'zh-CN': {
    // Brand & Sidebar
    'brand.subtitle': 'Linux 魔方公式库',
    'nav.library': '公式库',
    'nav.timer': '训练计时',
    'nav.smartCube': '智能魔方',
    'nav.searchPlaceholder': '搜索状态 / 公式',
    'nav.systems': '公式体系',
    'nav.newModule': '新建自定义模块',
    'nav.emptyModules': '当前阶数暂无模块，点击右上角 + 创建',
    'nav.sets': '状态集分组',
    'nav.newSet': '新建状态集',
    'nav.settings': '设置、主题与备份',
    'nav.about': '关于、开源致谢与卸载教程',
    'nav.toggleLight': '切换浅色外观',
    'nav.toggleDark': '切换深色外观',
    'nav.switchLang': '切换语言 (中/EN)',

    // Common
    'common.save': '保存',
    'common.cancel': '取消',
    'common.copy': '复制',
    'common.copied': '已复制',
    'common.close': '关闭',
    'common.reset': '重置',
    'common.delete': '删除',
    'common.clear': '清空',
    'common.all': '全部',
    'common.mastered': '已掌握',
    'common.unmastered': '未掌握',

    // Settings
    'settings.title': '设置、主题与数据管理',
    'settings.subtitle': '纯离线本地存储，所有修改实时保存在本地数据库，支持随时快照与 JSON 备份迁移。',
    'settings.languageTitle': '界面语言 / Language',
    'settings.languageHint': '切换后立即全局生效（包括界面导航、计时器、智能魔方与 AI 复盘输出语言）',
    'settings.appearanceTitle': '外观与配色主题',
    'settings.themeHint': '黑白明暗切换请点击左侧栏顶部日/月图标',
    'settings.accentColor': '强调色',
    'settings.typographyTitle': '字体与字号调节',
    'settings.typographyReset': '恢复默认',
    'settings.uiFontSize': '全局界面字号',
    'settings.formulaFontSize': '公式展示字号（独立调节）',
    'settings.fontFamily': '字体风格',
    'settings.fontPreview': '实时排版预览',
    'settings.aiTitle': 'AI 复盘分析 · 外部大模型接口配置',
    'settings.aiDesc': '用于智能魔方 L1–L3 复原成绩分析（支持 OpenAI 兼容协议、Claude 原生协议与本地 Ollama，支持流式极速返回）。',
    'settings.backupTitle': '公式库数据与备份',
    'settings.exportJson': '导出 JSON 全部备份',
    'settings.importJson': '导入 JSON 备份（兼容 CubeBase）',
    'settings.createSnapshot': '立即创建本地快照',
    'settings.restorePresets': '补充缺失官方预设（2×2 / 3×3 / 4×4）',
    'settings.resetMode': '重置当前阶数',
    'settings.snapshots': '本地快照历史',
    'settings.noSnapshots': '暂无本地快照。每次覆盖导入或重置前系统会自动保存一份快照。',
    'settings.letterMapTitle': '字母动作图示映射',
    'settings.letterMapDesc': '默认内置经审计的 2×2 / 3×3 / 4×4 矢量动作图示，支持按字母自定义上传替换或恢复默认。',

    // Timer
    'timer.title': '魔方训练计时器',
    'timer.subtitle': '按自定义快捷键或点击计时区启停，每把自动附带年月日时间与随机打乱存档',
    'timer.todayCount': '今日 {n} 次',
    'timer.smartLinked': '智能魔方联动中',
    'timer.scrambleLabel': '标准随机打乱',
    'timer.newScramble': '换一条',
    'timer.best': '最佳单次',
    'timer.mean': '平均',
    'timer.ao5': 'Ao5 · 最佳',
    'timer.ao12': 'Ao12（去头尾）',
    'timer.history': '成绩记录',
    'timer.allDates': '全部日期',
    'timer.empty': '按触发键或点击左侧面板开始第一次计时',
    'timer.instantMode': '轻按即启停',
    'timer.holdMode': '长按 1.0s 起表',
    'timer.mouseToggle': '鼠标启停',
    'timer.replayExport': '回放 / 导出视频',

    // Smart Cube
    'smart.title': 'CubeBridge 智能魔方',
    'smart.subtitle': '电脑蓝牙直连 GAN / 魔域 / 奇艺智能魔方 · 54 色实时体态同步、手机网页陀螺仪测延迟与离线视频导出',
    'smart.connectBle': '连接蓝牙魔方',
    'smart.macKey': 'MAC 密钥',
    'smart.virtualCube': '虚拟魔方',
    'smart.guide': '连接教程',
    'smart.disconnect': '断开',
    'smart.disconnected': '未连接硬件',
    'smart.scanning': '正在扫描蓝牙智能魔方...',
    'smart.connecting': '正在建立 GATT 连接...',
    'smart.stageTitle': '实时魔方体态（3D + 陀螺仪）',
    'smart.solved': '已复原',
    'smart.solving': '打乱 / 复原中',
    'smart.gyro': '陀螺仪',
    'smart.calibrate': '校准朝向',
    'smart.tabRecords': '纪录',
    'smart.tabAi': 'AI 分析',
    'smart.tabExport': '导出',
    'smart.tabPhone': '手机',
    'smart.netTitle': '54 色展开态',
    'smart.keypadTitle': '手动步进测试 & 实时事件流',

    // AI Analysis
    'ai.panelTitle': 'AI 复原分析（流式极速版）',
    'ai.modelConfig': '模型配置',
    'ai.hideConfig': '收起配置',
    'ai.ready': '外部大模型已就绪',
    'ai.unconfiguredTitle': '尚未配置外部大模型 API，无法使用 AI 分析',
    'ai.unconfiguredDesc': '请在下方选择服务商（DeepSeek / 通义千问 / Claude / OpenAI / 本地 Ollama）、拉取网关模型、开启开关并保存。',
    'ai.startBtn': '开始 AI 极速分析（秒开大弹窗）',
    'ai.analyzingBtn': '流式分析中，点击查看大弹窗...',
    'ai.openLastModal': '打开上次 AI 复盘报告弹窗',
    'ai.speedFast': '极速 (2–5s)',
    'ai.speedBalanced': '均衡',
    'ai.speedDeep': '深度慢思考',

    // About
    'about.uninstallTitle': 'Linux 彻底卸载',
    'about.attributionTitle': '开源致谢与许可声明'
  },
  'en-US': {
    // Brand & Sidebar
    'brand.subtitle': 'Linux Cube Algorithm Library',
    'nav.library': 'Library',
    'nav.timer': 'Timer',
    'nav.smartCube': 'Smart Cube',
    'nav.searchPlaceholder': 'Search cases / algs',
    'nav.systems': 'Methods',
    'nav.newModule': 'New Custom Module',
    'nav.emptyModules': 'No modules for this puzzle yet. Click + above to create one.',
    'nav.sets': 'Case Groups',
    'nav.newSet': 'New Group',
    'nav.settings': 'Settings, Theme & Backup',
    'nav.about': 'About, Credits & Uninstall',
    'nav.toggleLight': 'Switch to Light Mode',
    'nav.toggleDark': 'Switch to Dark Mode',
    'nav.switchLang': 'Switch Language (中/EN)',

    // Common
    'common.save': 'Save',
    'common.cancel': 'Cancel',
    'common.copy': 'Copy',
    'common.copied': 'Copied',
    'common.close': 'Close',
    'common.reset': 'Reset',
    'common.delete': 'Delete',
    'common.clear': 'Clear',
    'common.all': 'All',
    'common.mastered': 'Mastered',
    'common.unmastered': 'Learning',

    // Settings
    'settings.title': 'Settings, Theme & Data',
    'settings.subtitle': 'Pure offline local storage. Every change is saved locally with instant snapshots and JSON backup.',
    'settings.languageTitle': 'Language / 界面语言',
    'settings.languageHint': 'Applies instantly across navigation, timer, smart cube studio, and AI coach output language.',
    'settings.appearanceTitle': 'Appearance & Accent',
    'settings.themeHint': 'Use the top-left Sun/Moon icon in the sidebar to toggle Light/Dark mode.',
    'settings.accentColor': 'Accent Color',
    'settings.typographyTitle': 'Font & Typography',
    'settings.typographyReset': 'Reset Defaults',
    'settings.uiFontSize': 'Global UI Font Size',
    'settings.formulaFontSize': 'Algorithm Font Size (Independent)',
    'settings.fontFamily': 'Font Family',
    'settings.fontPreview': 'Live Typography Preview',
    'settings.aiTitle': 'AI Solve Coach · External LLM Gateway',
    'settings.aiDesc': 'Powers streaming L1–L3 smart cube analysis (supports OpenAI-compatible APIs, native Claude Anthropic, and local Ollama).',
    'settings.backupTitle': 'Library Data & Backups',
    'settings.exportJson': 'Export Full JSON Backup',
    'settings.importJson': 'Import JSON Backup',
    'settings.createSnapshot': 'Create Local Snapshot',
    'settings.restorePresets': 'Restore Official Presets (2×2 / 3×3 / 4×4)',
    'settings.resetMode': 'Reset Current Puzzle',
    'settings.snapshots': 'Local Snapshots',
    'settings.noSnapshots': 'No snapshots yet. One is automatically created before every destructive import or reset.',
    'settings.letterMapTitle': 'Move Notation Icons',
    'settings.letterMapDesc': 'Built-in audited 2x2 / 3x3 / 4x4 vector move icons; upload custom replacements anytime.',

    // Timer
    'timer.title': 'Speedcubing Timer',
    'timer.subtitle': 'Start/stop with your custom keybind or mouse click. Every solve stores full date, time & scramble.',
    'timer.todayCount': 'Today: {n}',
    'timer.smartLinked': 'Smart Cube Linked',
    'timer.scrambleLabel': 'WCA Random Scramble',
    'timer.newScramble': 'Next',
    'timer.best': 'Best Single',
    'timer.mean': 'Session Mean',
    'timer.ao5': 'Ao5 · Best',
    'timer.ao12': 'Ao12 (Trimmed)',
    'timer.history': 'Solve History',
    'timer.allDates': 'All Dates',
    'timer.empty': 'Press trigger key or click the pad to start timing',
    'timer.instantMode': 'Instant Tap',
    'timer.holdMode': 'Hold 1.0s Start',
    'timer.mouseToggle': 'Mouse Trigger',
    'timer.replayExport': 'Replay / Export Video',

    // Smart Cube
    'smart.title': 'CubeBridge Smart Cube',
    'smart.subtitle': 'Direct Linux BLE for GAN / MoYu / QiYi · Live 54-sticker posture, phone gyro latency & offline HD video export',
    'smart.connectBle': 'Connect BLE Cube',
    'smart.macKey': 'MAC Key',
    'smart.virtualCube': 'Virtual Cube',
    'smart.guide': 'Guide',
    'smart.disconnect': 'Disconnect',
    'smart.disconnected': 'Not Connected',
    'smart.scanning': 'Scanning BLE cubes...',
    'smart.connecting': 'Connecting GATT...',
    'smart.stageTitle': 'Real-Time 3D Posture & Gyro',
    'smart.solved': 'Solved',
    'smart.solving': 'Scrambled / Solving',
    'smart.gyro': 'Gyro',
    'smart.calibrate': 'Calibrate',
    'smart.tabRecords': 'Records',
    'smart.tabAi': 'AI Coach',
    'smart.tabExport': 'Export',
    'smart.tabPhone': 'Phone',
    'smart.netTitle': 'Live 54-Sticker Net',
    'smart.keypadTitle': 'Manual Test Keypad & Event Log',

    // AI Analysis
    'ai.panelTitle': 'AI Solve Coach (Fast Stream)',
    'ai.modelConfig': 'API Config',
    'ai.hideConfig': 'Hide Config',
    'ai.ready': 'External LLM Ready',
    'ai.unconfiguredTitle': 'External LLM API not configured — AI Analysis unavailable',
    'ai.unconfiguredDesc': 'Configure a provider below (DeepSeek / Qwen / Claude / OpenAI / Ollama), fetch models, enable the toggle, and save.',
    'ai.startBtn': 'Run Fast AI Analysis (Modal)',
    'ai.analyzingBtn': 'Streaming live — Open Modal...',
    'ai.openLastModal': 'Open Last AI Report Modal',
    'ai.speedFast': 'Fast (2–5s)',
    'ai.speedBalanced': 'Balanced',
    'ai.speedDeep': 'Deep Think',

    // About
    'about.uninstallTitle': 'Linux Complete Uninstall',
    'about.attributionTitle': 'Open-Source Credits & License'
  }
} as const

export type I18nKey = keyof (typeof MESSAGES)['zh-CN']

const BUILTIN_ENTITY_EN: Record<string, string> = {
  全部状态: 'All Cases',
  层先法: 'Beginner LBL',
  '桥式 (Roux)': 'Roux Method',
  基础入槽: 'Basic Inserts',
  顶层分离: 'Top Separation',
  连体拆分: 'Connected Pairs',
  槽内还原: 'Corner/Edge in Slot',
  '1.底面十字': '1. Base Cross',
  '2.底层四角': '2. First Layer Corners',
  '3.中层四棱': '3. Second Layer Edges',
  '4.顶层棱翻色': '4. Top Cross (Edges)',
  '5.顶层角翻色': '5. Orient Top Corners',
  '6.顶层角归位': '6. Permute Top Corners',
  '7.顶层棱归位': '7. Permute Top Edges',
  '1.底层十字': '1. Base Cross',
  '2.底层角块': '2. First Layer Corners',
  '3.中层棱块': '3. Second Layer Edges',
  '4.顶层十字': '4. Top Cross (Edges)',
  '5.顶面翻黄': '5. Orient Top Corners',
  '6.顶层归角': '6. Permute Top Corners',
  '7.顶层归棱': '7. Permute Top Edges',
  '1.建桥核心 (FB/SB)': '1. Blockbuilding (FB/SB)',
  '2.二步 CMLL · 翻角': '2. 2-Look CMLL · Orient',
  '3.二步 CMLL · 归角': '3. 2-Look CMLL · Permute',
  '4.一步 CMLL 精选': '4. 1-Look CMLL Essentials',
  '5.LSE 4a · 棱块色向': '5. LSE 4a · Edge Orientation',
  '6.LSE 4b/4c · 棱块归位': '6. LSE 4b/4c · ULUR & 4c',
  'Ortega 面先法': 'Ortega Method',
  'CLL 精选': 'CLL Essentials',
  '1.顶层翻色 (OLL)': '1. Top Orientation (OLL)',
  '2.上下层归位 (PBL)': '2. Both Layers (PBL)',
  '1.翻角一步 (Sune/AS)': '1. Sune / Anti-Sune',
  '2.对称态 (H/Pi)': '2. Symmetric (H / Pi)',
  '3.双角态 (T/U/L)': '3. Two-Corner (T / U / L)',
  '降阶法 / Yau 核心': 'Redux / Yau Core',
  '四阶特殊情况 (Parity)': '4×4 Parity Cases',
  '1.中心合并与 Yau 基础': '1. Last 2 Centers & Yau',
  '2.最后两组棱 (L2E)': '2. Last 2 Edges (L2E)',
  '1.OLL 单翻棱特殊': '1. OLL Edge Flip Parity',
  '2.PLL 棱块特殊': '2. PLL Edge/Corner Parity',
  'WV (冬季变体)': 'WV (Winter Variation)',
  '1.H 十字 (4)': '1. H (4)',
  '2.Pi 双灯 (6)': '2. Pi (6)',
  '3.T 锤子 (6)': '3. T (6)',
  '4.U 车头灯 (6)': '4. U (6)',
  '5.L 领结 (6)': '5. L (6)',
  '6.Sune 小鱼 (6)': '6. Sune (6)',
  '7.AS 反小鱼 (6)': '7. Antisune (6)',
  '1.连体标配控棱 (6)': '1. Joined Pair EO (6)',
  '2.分体直入控棱 (6)': '2. Split Pair EO (6)',
  '3.零棱全翻点控棱 (6)': '3. Dot OLL Avoid (6)',
  '4.槽内与反手控棱 (6)': '4. In-Slot EO (6)',
  '1.多角已正 / 入槽跳O (4)': '1. Multi-Oriented (4)',
  '2.双角已正变体 (4)': '2. Two-Corner Oriented (4)',
  '3.单角 / 零角跳O (4)': '3. One / Zero Oriented (4)'
}

export function localizeBuiltInLabel(raw: string, locale: AppLocale): string {
  if (locale !== 'en-US') return raw
  return BUILTIN_ENTITY_EN[raw] ?? raw
}

export function useI18n() {
  const settings = useSettingStore()
  const locale = computed<AppLocale>(() => settings.locale)
  const isEn = computed(() => settings.locale === 'en-US')

  function t(key: I18nKey, params?: Record<string, string | number>): string {
    const dict = MESSAGES[settings.locale] ?? MESSAGES['zh-CN']
    let text: string = dict[key] ?? MESSAGES['zh-CN'][key] ?? key
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        text = text.replace(`{${k}}`, String(v))
      }
    }
    return text
  }

  function entityName(raw: string): string {
    return localizeBuiltInLabel(raw, settings.locale)
  }

  return {
    locale,
    isEn,
    t,
    entityName,
    setLocale: settings.setLocale,
    toggleLocale: settings.toggleLocale
  }
}
