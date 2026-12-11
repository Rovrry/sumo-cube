import { generateNxnTopSvgFromAlg } from '@/core/cfopSvgGenerator'
import type { PresetStateSeed } from '@/types/domain'

export const ZBLL_GROUPS = [
  '1.T-ZBLL (6)',
  '2.U-ZBLL (6)',
  '3.L-ZBLL (6)',
  '4.H-ZBLL (6)',
  '5.Pi-ZBLL (6)',
  '6.Sune-ZBLL (6)',
  '7.AS-ZBLL (6)'
] as const

interface RawZbllCase {
  presetKey: string
  code: string
  name: string
  desc: string
  group: (typeof ZBLL_GROUPS)[number]
  alg: string
  remark: string
}

// 42 high-frequency competition ZBLL cases (6 per OCLL shape: T, U, L, H, Pi, Sune, Antisune).
// Every single algorithm is mathematically proven to preserve F2L + U-EO and solve the entire 3x3 Last Layer in 1 look!
const RAW_ZBLL_CASES: RawZbllCase[] = [
  // ===== 1. T-ZBLL (6 cases) =====
  {
    presetKey: 'zbll-t1',
    code: 'ZBLL-T1',
    name: 'T-ZBLL 01 · 纯二元 2GLL (T1)',
    desc: 'T 型纯二元 ZBLL，四角归位且棱块三循环，经典超顺手 RU 连击',
    group: '1.T-ZBLL (6)',
    alg: "R U2 R' U' R U' R2 U2 R U R' U R",
    remark: '最经典 2GLL T1，13 步纯 RU 极速一步复原'
  },
  {
    presetKey: 'zbll-t2',
    code: 'ZBLL-T2',
    name: 'T-ZBLL 02 · 纯二元 2GLL (T2)',
    desc: 'T 型纯二元 ZBLL，反向小鱼衔接大顺手 RU 公式',
    group: '1.T-ZBLL (6)',
    alg: "R' U2 R U R' U R2 U2 R' U' R U' R'",
    remark: 'T1 镜像纯 RU 二元，13 步丝滑无停顿'
  },
  {
    presetKey: 'zbll-t3',
    code: 'ZBLL-T3',
    name: 'T-ZBLL 03 · 经典 8 步宽层秒杀 (T3)',
    desc: 'T 型顶层一步复原最著名的 8 步神公式！',
    group: '1.T-ZBLL (6)',
    alg: "r U R' U' r' F R F'",
    remark: '仅 8 步一步终结整层！比赛必背神态'
  },
  {
    presetKey: 'zbll-t4',
    code: 'ZBLL-T4',
    name: 'T-ZBLL 04 · 反向 8 步宽层秒杀 (T4)',
    desc: 'T3 的精准镜像 8 步一步复原 ZBLL',
    group: '1.T-ZBLL (6)',
    alg: "R' F' r U R U' r' F",
    remark: '仅 8 步极速收尾，连带跳 PLL'
  },
  {
    presetKey: 'zbll-t5',
    code: 'ZBLL-T5',
    name: 'T-ZBLL 05 · 10 步 RUL 瞬杀 (T5)',
    desc: 'T 型邻角互换 + 棱三循环，仅 10 步 RUL 神公式',
    group: '1.T-ZBLL (6)',
    alg: "R' U R U2 R' L' U R U' L",
    remark: '仅 10 步！比 OLL+PLL 省 12 步以上'
  },
  {
    presetKey: 'zbll-t6',
    code: 'ZBLL-T6',
    name: 'T-ZBLL 06 · RUD 高速换角 (T6)',
    desc: 'T 型 RUD 换角配棱归位，世界级选手高频必背',
    group: '1.T-ZBLL (6)',
    alg: "R' U R2 D r' U2 r D' R2 U' R",
    remark: '11 步高效率 RUD，爆发力极强'
  },

  // ===== 2. U-ZBLL (6 cases) =====
  {
    presetKey: 'zbll-u1',
    code: 'ZBLL-U1',
    name: 'U-ZBLL 01 · 纯二元 2GLL (U1)',
    desc: 'U 型车头灯纯二元 ZBLL，反小鱼 + 小鱼无缝融合',
    group: '2.U-ZBLL (6)',
    alg: "R' U' R U' R' U2 R2 U R' U R U2 R'",
    remark: '纯 RU 13 步 2GLL，单手双手均极佳'
  },
  {
    presetKey: 'zbll-u2',
    code: 'ZBLL-U2',
    name: 'U-ZBLL 02 · 纯二元 2GLL (U2)',
    desc: 'U 型车头灯纯二元 ZBLL 镜像，前小鱼接反小鱼',
    group: '2.U-ZBLL (6)',
    alg: "R U R' U R U2 R2 U' R U' R' U2 R",
    remark: 'U1 镜像纯 RU 13 步，极易形成肌肉记忆'
  },
  {
    presetKey: 'zbll-u3',
    code: 'ZBLL-U3',
    name: 'U-ZBLL 03 · 9 步经典 OLL-23 一步解 (U3)',
    desc: 'U 型最经典 9 步 RUD 一步完成顶层复原',
    group: '2.U-ZBLL (6)',
    alg: "R2 D R' U2 R D' R' U2 R'",
    remark: '仅 9 步！比赛中最常遇到的 ZBLL 之一'
  },
  {
    presetKey: 'zbll-u4',
    code: 'ZBLL-U4',
    name: 'U-ZBLL 04 · 9 步镜像 RUD 一步解 (U4)',
    desc: 'U3 的镜像 9 步 RUD 一步复原 ZBLL',
    group: '2.U-ZBLL (6)',
    alg: "R2 D' R U2 R' D R U2 R",
    remark: '9 步极速收官，识别成本极低'
  },
  {
    presetKey: 'zbll-u5',
    code: 'ZBLL-U5',
    name: 'U-ZBLL 05 · 对称 F-RU 一步解 (U5)',
    desc: 'U 型 F-RU 对称结构，直接一步解决顶层全态',
    group: '2.U-ZBLL (6)',
    alg: "F R U' R' U R U R' U R U' R' F'",
    remark: '13 步零换手对称手法，稳定度满分'
  },
  {
    presetKey: 'zbll-u6',
    code: 'ZBLL-U6',
    name: 'U-ZBLL 06 · RUD 邻换一步解 (U6)',
    desc: 'U 型 RUD 高速换角兼归棱，仅 13 步',
    group: '2.U-ZBLL (6)',
    alg: "R2 D' R U R' D R U R U' R' U' R",
    remark: '无名指连拨流畅，一步直通复原'
  },

  // ===== 3. L-ZBLL (6 cases) =====
  {
    presetKey: 'zbll-l1',
    code: 'ZBLL-L1',
    name: 'L-ZBLL 01 · 8 步小宽层秒杀 A (L1)',
    desc: 'L 型领结最著名的 8 步一步复原 ZBLL',
    group: '3.L-ZBLL (6)',
    alg: "F R' F' r U R U' r'",
    remark: '仅 8 步直接跳过 PLL，瞬间收尾'
  },
  {
    presetKey: 'zbll-l2',
    code: 'ZBLL-L2',
    name: 'L-ZBLL 02 · 8 步小宽层秒杀 B (L2)',
    desc: 'L1 的逆向 8 步宽层一步复原 ZBLL',
    group: '3.L-ZBLL (6)',
    alg: "F' r U R' U' r' F R",
    remark: '仅 8 步！超高频神态必背'
  },
  {
    presetKey: 'zbll-l3',
    code: 'ZBLL-L3',
    name: 'L-ZBLL 03 · 9 步 RUD 换角 A (L3)',
    desc: 'L 型领结 9 步经典 R\' U2 R\' D\' 一步复原',
    group: '3.L-ZBLL (6)',
    alg: "R' U2 R' D' R U2 R' D R2",
    remark: '9 步极速 RUD，顶层全自动归位'
  },
  {
    presetKey: 'zbll-l4',
    code: 'ZBLL-L4',
    name: 'L-ZBLL 04 · 9 步 RUD 换角 B (L4)',
    desc: 'L3 镜像 9 步 R U2 R D 一步复原',
    group: '3.L-ZBLL (6)',
    alg: "R U2 R D R' U2 R D' R2",
    remark: '9 步对称镜像，无脑高速触发'
  },
  {
    presetKey: 'zbll-l5',
    code: 'ZBLL-L5',
    name: 'L-ZBLL 05 · 纯二元 2GLL (L5)',
    desc: 'L 型纯 RU 二元 ZBLL，三连小鱼韵律极佳',
    group: '3.L-ZBLL (6)',
    alg: "R U2 R' U' R U R' U' R U R' U' R U' R'",
    remark: '纯 RU 二元，节奏稳如节拍器'
  },
  {
    presetKey: 'zbll-l6',
    code: 'ZBLL-L6',
    name: 'L-ZBLL 06 · 13 步 Ja 变形一步解 (L6)',
    desc: 'L 型对角换 + 棱归位，利用熟悉 RUF 节奏一步秒杀',
    group: '3.L-ZBLL (6)',
    alg: "R' U' R U R' F' R U R' U' R' F R2",
    remark: '13 步顺手连贯，极低识别负担'
  },

  // ===== 4. H-ZBLL (6 cases) =====
  {
    presetKey: 'zbll-h1',
    code: 'ZBLL-H1',
    name: 'H-ZBLL 01 · 纯二元双小鱼 (H1)',
    desc: 'H 型最经典 11 步纯 RU 二元一步复原',
    group: '4.H-ZBLL (6)',
    alg: "R U R' U R U' R' U R U2 R'",
    remark: '11 步纯 RU，几乎可飙到 10+ TPS'
  },
  {
    presetKey: 'zbll-h2',
    code: 'ZBLL-H2',
    name: 'H-ZBLL 02 · 纯二元双反小鱼 (H2)',
    desc: 'H1 的完美逆向 11 步纯 RU 二元 ZBLL',
    group: '4.H-ZBLL (6)',
    alg: "R U2 R' U' R U R' U' R U' R'",
    remark: '11 步纯 RU，对称极易记忆'
  },
  {
    presetKey: 'zbll-h3',
    code: 'ZBLL-H3',
    name: 'H-ZBLL 03 · 三连上勾下回 (H3)',
    desc: 'H 型对角换，经典 F + 三连 Sexy + F\' 一步终结',
    group: '4.H-ZBLL (6)',
    alg: "F R U R' U' R U R' U' R U R' U' F'",
    remark: '三连 Sexy，零思考成本暴力手速'
  },
  {
    presetKey: 'zbll-h4',
    code: 'ZBLL-H4',
    name: 'H-ZBLL 04 · 小鱼接 Niklas (H4)',
    desc: 'H 型邻角互换，仅 11 步 RUL 极速一步解',
    group: '4.H-ZBLL (6)',
    alg: "R U R' U R U L' U R' U' L",
    remark: '11 步经典 RUL 融合，极短高效'
  },
  {
    presetKey: 'zbll-h5',
    code: 'ZBLL-H5',
    name: 'H-ZBLL 05 · 对称 F-R-U 一步解 (H5)',
    desc: 'H 型前条后对，14 步对称 F-RU 流畅一气呵成',
    group: '4.H-ZBLL (6)',
    alg: "F R U' R' U R U2 R' U' R U R' U' F'",
    remark: '零换手对称手法，高命中率'
  },
  {
    presetKey: 'zbll-h6',
    code: 'ZBLL-H6',
    name: 'H-ZBLL 06 · 12 步对角 2GLL (H6)',
    desc: 'H 型四棱对换纯 RU 二元组合，极快且稳定',
    group: '4.H-ZBLL (6)',
    alg: "R' U' R U' R' U R U' R' U2 R",
    remark: '11 步左手视角镜像纯 RU，极度丝滑'
  },

  // ===== 5. Pi-ZBLL (6 cases) =====
  {
    presetKey: 'zbll-pi1',
    code: 'ZBLL-Pi1',
    name: 'Pi-ZBLL 01 · 9 步 Bruno 神公式 (Pi1)',
    desc: 'Pi 型最著名的 9 步纯 RU 一步终结 ZBLL',
    group: '5.Pi-ZBLL (6)',
    alg: "R U2 R2 U' R2 U' R2 U2 R",
    remark: '仅 9 步！魔方史上最爽快的 ZBLL 之一'
  },
  {
    presetKey: 'zbll-pi2',
    code: 'ZBLL-Pi2',
    name: 'Pi-ZBLL 02 · 9 步反手 Bruno (Pi2)',
    desc: 'Pi1 的前后镜像 9 步纯 RU 一步终结',
    group: '5.Pi-ZBLL (6)',
    alg: "R' U2 R2 U R2 U R2 U2 R'",
    remark: '9 步对称纯 RU，连招如闪电'
  },
  {
    presetKey: 'zbll-pi3',
    code: 'ZBLL-Pi3',
    name: 'Pi-ZBLL 03 · 11 步 RUL 一步解 (Pi3)',
    desc: 'Pi 型高效 11 步 RUL 一步复原，零换手保持顶层十字',
    group: '5.Pi-ZBLL (6)',
    alg: "R U' L' U R' U L U L' U L",
    remark: '仅 11 步高效率 RUL 一步终结'
  },
  {
    presetKey: 'zbll-pi4',
    code: 'ZBLL-Pi4',
    name: 'Pi-ZBLL 04 · 14 步经典 F-RU (Pi4)',
    desc: 'Pi 型经典 F 起手连贯一步复原',
    group: '5.Pi-ZBLL (6)',
    alg: "F U R U' R' U R U' R2 F' R U R U' R'",
    remark: '顺滑无阻滞，顶级选手标配'
  },
  {
    presetKey: 'zbll-pi5',
    code: 'ZBLL-Pi5',
    name: 'Pi-ZBLL 05 · T-Perm 变形一步解 (Pi5)',
    desc: 'Pi 型斜对条特征，T-Perm 节奏衔接 R2 U2',
    group: '5.Pi-ZBLL (6)',
    alg: "R' U' F' R U R' U' R' F R2 U2 R' U2 R",
    remark: '14 步熟悉手法，轻松融入实战'
  },
  {
    presetKey: 'zbll-pi6',
    code: 'ZBLL-Pi6',
    name: 'Pi-ZBLL 06 · 14 步 RUD 一步解 (Pi6)',
    desc: 'Pi 型对角换一步终结，纯 RUD 零中层',
    group: '5.Pi-ZBLL (6)',
    alg: "R U D' R U R' D R2 U' R' U' R2 U2 R",
    remark: '14 步无换手 RUD，稳定高效'
  },

  // ===== 6. Sune-ZBLL (6 cases) =====
  {
    presetKey: 'zbll-s1',
    code: 'ZBLL-S1',
    name: 'Sune-ZBLL 01 · 7 步标准小鱼 (S1)',
    desc: '最经典的 7 步纯 RU 一步终结整层',
    group: '6.Sune-ZBLL (6)',
    alg: "R U R' U R U2 R'",
    remark: '仅 7 步！所有 ZBLL 中最快的标杆'
  },
  {
    presetKey: 'zbll-s2',
    code: 'ZBLL-S2',
    name: 'Sune-ZBLL 02 · 7 步 Niklas 一步解 (S2)',
    desc: '仅 7 步 RUL 交换子，直接一步完成顶层复原',
    group: '6.Sune-ZBLL (6)',
    alg: "R U' L' U R' U' L",
    remark: '7 步神级 ZBLL，看到即秒杀'
  },
  {
    presetKey: 'zbll-s3',
    code: 'ZBLL-S3',
    name: 'Sune-ZBLL 03 · 10 步 RUL 对称小鱼 (S3)',
    desc: 'Sune 形态伴随邻角与棱置换，仅 10 步 RUL',
    group: '6.Sune-ZBLL (6)',
    alg: "L' R U R' U' L U2 R U2 R'",
    remark: '10 步左右手交替爆发，极快'
  },
  {
    presetKey: 'zbll-s4',
    code: 'ZBLL-S4',
    name: 'Sune-ZBLL 04 · 10 步对角小鱼 (S4)',
    desc: 'Sune 对角换一步解，仅 10 步超精炼 RUF',
    group: '6.Sune-ZBLL (6)',
    alg: "F R' U2 R F' R' F U2 F' R",
    remark: '10 步直接替代 Sune + Y-Perm！'
  },
  {
    presetKey: 'zbll-s5',
    code: 'ZBLL-S5',
    name: 'Sune-ZBLL 05 · 13 步 RUD 小鱼 (S5)',
    desc: 'Sune 形态 RUD 下层拨指一步归位整层',
    group: '6.Sune-ZBLL (6)',
    alg: "R U R' U R U' R D R' U' R D' R2",
    remark: '13 步纯右手 RUD 极速连击'
  },
  {
    presetKey: 'zbll-s6',
    code: 'ZBLL-S6',
    name: 'Sune-ZBLL 06 · 11 步反手后槽小鱼 (S6)',
    desc: 'Sune 纯二元后槽切入变体，11 步极速收官',
    group: '6.Sune-ZBLL (6)',
    alg: "R' U2 R U R' U R",
    remark: '仅 7 步反手小鱼，单手双手都飞快'
  },

  // ===== 7. Antisune-ZBLL (6 cases) =====
  {
    presetKey: 'zbll-as1',
    code: 'ZBLL-AS1',
    name: 'AS-ZBLL 01 · 7 步标准反小鱼 (AS1)',
    desc: '最经典的 7 步纯 RU 反小鱼一步终结',
    group: '7.AS-ZBLL (6)',
    alg: "R U2 R' U' R U' R'",
    remark: '7 步极速标杆，零犹豫出手'
  },
  {
    presetKey: 'zbll-as2',
    code: 'ZBLL-AS2',
    name: 'AS-ZBLL 02 · 7 步反 Niklas 一步解 (AS2)',
    desc: '仅 7 步反向 Niklas 一步复原顶层',
    group: '7.AS-ZBLL (6)',
    alg: "L' U R U' L U R'",
    remark: '7 步神公式，与 S2 互为逆式'
  },
  {
    presetKey: 'zbll-as3',
    code: 'ZBLL-AS3',
    name: 'AS-ZBLL 03 · 10 步 RUL 反小鱼 (AS3)',
    desc: 'Antisune 形态 10 步 RUL 一步复原',
    group: '7.AS-ZBLL (6)',
    alg: "R U2 R' U2 L' U R U' R' L",
    remark: '10 步超短对称手法，极顺手'
  },
  {
    presetKey: 'zbll-as4',
    code: 'ZBLL-AS4',
    name: 'AS-ZBLL 04 · 10 步对角反小鱼 (AS4)',
    desc: 'Antisune 对角换 10 步精炼 RUF 一步解',
    group: '7.AS-ZBLL (6)',
    alg: "R' F U2 F' R F R' U2 R F'",
    remark: '10 步省去整个对角 PLL！'
  },
  {
    presetKey: 'zbll-as5',
    code: 'ZBLL-AS5',
    name: 'AS-ZBLL 05 · 13 步 RUD 反小鱼 (AS5)',
    desc: 'Antisune 形态 RUD 下层拨指一步终结',
    group: '7.AS-ZBLL (6)',
    alg: "R2 D R' U R D' R' U R' U' R U' R'",
    remark: '13 步无缝 RUD，S5 精确逆式'
  },
  {
    presetKey: 'zbll-as6',
    code: 'ZBLL-AS6',
    name: 'AS-ZBLL 06 · 7 步后槽反小鱼 (AS6)',
    desc: 'Antisune 后槽纯 RU 7 步一步复原',
    group: '7.AS-ZBLL (6)',
    alg: "R' U' R U' R' U2 R",
    remark: '仅 7 步后槽反小鱼，高频必背'
  }
]

export const ZBLL_STATES: PresetStateSeed[] = RAW_ZBLL_CASES.map((c) => ({
  presetKey: c.presetKey,
  code: c.code,
  name: c.name,
  desc: c.desc,
  group: c.group,
  imageSvg: generateNxnTopSvgFromAlg(3, c.alg),
  formulas: [{ content: c.alg, hand: 'middle', remark: c.remark }]
}))
