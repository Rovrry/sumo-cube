import { generateStagedTopSvgFromAlg } from '@/core/cfopSvgGenerator'
import type { PresetStateSeed } from '@/types/domain'

export const COLL_GROUPS = [
  '1.H 十字 (4)',
  '2.Pi 双灯 (6)',
  '3.T 锤子 (6)',
  '4.U 车头灯 (6)',
  '5.L 领结 (6)',
  '6.Sune 小鱼 (6)',
  '7.AS 反小鱼 (6)'
] as const

interface RawCollCase {
  presetKey: string
  code: string
  name: string
  desc: string
  group: (typeof COLL_GROUPS)[number]
  alg: string
  remark: string
  altAlg?: string
  altRemark?: string
}

const RAW_COLL_CASES: RawCollCase[] = [
  // ===== 1. H (4 cases) =====
  {
    presetKey: 'coll-h1',
    code: 'COLL-H1',
    name: 'H1 · 全同色条 (Double Sune)',
    desc: 'H 型顶层，前后同色条且左右同色条，最经典的纯二元顺手公式',
    group: '1.H 十字 (4)',
    alg: "R U R' U R U' R' U R U2 R'",
    remark: 'RU 二元连贯小鱼组合，几乎零换手'
  },
  {
    presetKey: 'coll-h2',
    code: 'COLL-H2',
    name: 'H2 · 对角换 (F-Sexy3-F\')',
    desc: 'H 型顶层，前后为对色条，左右为对色条，经典三连上勾下回',
    group: '1.H 十字 (4)',
    alg: "F R U R' U' R U R' U' R U R' U' F'",
    remark: '三连 Sexy Move，极易记忆与高速触发'
  },
  {
    presetKey: 'coll-h3',
    code: 'COLL-H3',
    name: 'H3 · 左条右对 (前侧邻换)',
    desc: 'H 型顶层，一侧形成同色条而对侧为对色，经典 RUF 速拧公式',
    group: '1.H 十字 (4)',
    alg: "R U R' U R U L' U R' U' L",
    remark: '经典 Sune 衔接 Niklas，稳定性极高'
  },
  {
    presetKey: 'coll-h4',
    code: 'COLL-H4',
    name: 'H4 · 前条后对 (右侧邻换)',
    desc: 'H 型顶层，前面同色条且背面为对色，流畅 RUF 公式',
    group: '1.H 十字 (4)',
    alg: "F R U' R' U R U2 R' U' R U R' U' F'",
    remark: 'F 起手对称 RUF 节奏，无需换手'
  },

  // ===== 2. Pi (6 cases) =====
  {
    presetKey: 'coll-pi1',
    code: 'COLL-Pi1',
    name: 'Pi1 · 同色对条 (Bruno)',
    desc: 'Pi 型顶层，右侧两贴片同色且斜角配对，经典 Bruno RU 二元公式',
    group: '2.Pi 双灯 (6)',
    alg: "R U2 R2 U' R2 U' R2 U2 R",
    remark: '最著名 9 步二元 Bruno 公式，手速极快'
  },
  {
    presetKey: 'coll-pi2',
    code: 'COLL-Pi2',
    name: 'Pi2 · 前后同色 (对角变体)',
    desc: 'Pi 型顶层，前后侧出现同色配对特征',
    group: '2.Pi 双灯 (6)',
    alg: "F U R U' R' U R U' R2 F' R U R U' R'",
    remark: '流畅 F-RU 衔接，适合高速盲判'
  },
  {
    presetKey: 'coll-pi3',
    code: 'COLL-Pi3',
    name: 'Pi3 · 斜对条 A',
    desc: 'Pi 型顶层，左侧车头灯与右前贴片同色配对',
    group: '2.Pi 双灯 (6)',
    alg: "R' U' F' R U R' U' R' F R2 U2 R' U2 R",
    remark: '经典 T-Perm 变形接 R2 U2，容错佳'
  },
  {
    presetKey: 'coll-pi4',
    code: 'COLL-Pi4',
    name: 'Pi4 · 斜对条 B',
    desc: 'Pi 型顶层，左侧车头灯与右后贴片同色配对',
    group: '2.Pi 双灯 (6)',
    alg: "R U R' U' R' F R2 U R' U' R U R' U' F'",
    remark: '起手顺滑，中段 F 压指自然连贯'
  },
  {
    presetKey: 'coll-pi5',
    code: 'COLL-Pi5',
    name: 'Pi5 · 左侧对色 A (RUL 对称)',
    desc: 'Pi 型顶层，左侧两角为对色且右侧外翻同色，纯 RUL 保持顶层十字',
    group: '2.Pi 双灯 (6)',
    alg: "R U' L' U R' U L U L' U L",
    remark: '11 步经典 RUL，完美保持顶层十字不翻棱'
  },
  {
    presetKey: 'coll-pi6',
    code: 'COLL-Pi6',
    name: 'Pi6 · 左侧对色 B (反手对称)',
    desc: 'Pi 型顶层，对角互换经典 RUD/RUF 公式',
    group: '2.Pi 双灯 (6)',
    alg: "R' F' U' F U' R U S' R' U R S",
    altAlg: "R U D' R U R' D R2 U' R' U' R2 U2 R",
    remark: '现代 S 层高速手法；备用为纯 RUD 无中层版'
  },

  // ===== 3. T (6 cases) =====
  {
    presetKey: 'coll-t1',
    code: 'COLL-T1',
    name: 'T1 · 双同色条 (二元纯换)',
    desc: 'T 型顶层，前后均呈同色条，顶层角块相对位置已好',
    group: '3.T 锤子 (6)',
    alg: "R U2 R' U' R U' R2 U2 R U R' U R",
    remark: '纯 RU 二元 13 步，极适合单手与双手速拧'
  },
  {
    presetKey: 'coll-t2',
    code: 'COLL-T2',
    name: 'T2 · 仅前同色 (对角邻换)',
    desc: 'T 型顶层，前侧两角对色、右侧相邻角块对调',
    group: '3.T 锤子 (6)',
    alg: "R' U R U2 R' L' U R U' L",
    remark: '仅 10 步超短神公式，RUL 高效联动'
  },
  {
    presetKey: 'coll-t3',
    code: 'COLL-T3',
    name: 'T3 · 左前后对色 (小宽层锤)',
    desc: 'T 型顶层，最经典的 8 步小宽层 r 锤子公式',
    group: '3.T 锤子 (6)',
    alg: "R' F' r U R U' r' F",
    remark: '仅 8 步！全 COLL 中最快公式之一'
  },
  {
    presetKey: 'coll-t4',
    code: 'COLL-T4',
    name: 'T4 · 双对色条 (纯对角换)',
    desc: 'T 型顶层，四面角块对角互换形态',
    group: '3.T 锤子 (6)',
    alg: "F R U R' U' R U' R' U' R U R' F'",
    remark: '经典对称 F-RU-F\' 结构，顺手无卡顿'
  },
  {
    presetKey: 'coll-t5',
    code: 'COLL-T5',
    name: 'T5 · 右同色条 (正向小宽层)',
    desc: 'T 型顶层，T3 的手势镜像 8 步神公式',
    group: '3.T 锤子 (6)',
    alg: "r U R' U' r' F R F'",
    remark: '仅 8 步经典 OLL-24 顺手公式'
  },
  {
    presetKey: 'coll-t6',
    code: 'COLL-T6',
    name: 'T6 · 左同色条 (RUD 换角)',
    desc: 'T 型顶层，左侧两角同色配对，经典 RUD 下层拨指',
    group: '3.T 锤子 (6)',
    alg: "R' U R2 D r' U2 r D' R2 U' R",
    remark: '无名指拨 D/D\'，宽层 r\' U2 r 干脆利落'
  },

  // ===== 4. U (6 cases) =====
  {
    presetKey: 'coll-u1',
    code: 'COLL-U1',
    name: 'U1 · 双同色条 (纯 RU 二元)',
    desc: 'U 型车头灯，前后角块均同色，纯 RU 二元直接定向保角',
    group: '4.U 车头灯 (6)',
    alg: "R' U' R U' R' U2 R2 U R' U R U2 R'",
    remark: '反小鱼 + 小鱼双连纯 RU 二元，高速无换手'
  },
  {
    presetKey: 'coll-u2',
    code: 'COLL-U2',
    name: 'U2 · 车头灯对角换',
    desc: 'U 型车头灯，前后均为对色，对角角块互换',
    group: '4.U 车头灯 (6)',
    alg: "R' F R U' R' U' R U R' F' R U R' U' R' F R F' R",
    remark: 'Y-Perm 共轭结构，识别直接稳定'
  },
  {
    presetKey: 'coll-u3',
    code: 'COLL-U3',
    name: 'U3 · 右同色条 (OLL-23 经典)',
    desc: 'U 型车头灯，最著名的 9 步 R2 D R\' U2 R D\' R\' U2 R\'',
    group: '4.U 车头灯 (6)',
    alg: "R2 D R' U2 R D' R' U2 R'",
    remark: '必背 9 步 RUD 神公式，比赛超高频出现'
  },
  {
    presetKey: 'coll-u4',
    code: 'COLL-U4',
    name: 'U4 · 前对后同 (斜角配对)',
    desc: 'U 型车头灯，背面同色且前侧对色，纯 F-RU 流畅连贯',
    group: '4.U 车头灯 (6)',
    alg: "F R U' R' U R U R' U R U' R' F'",
    remark: '13 步对称 F-RU 公式，几乎零失误'
  },
  {
    presetKey: 'coll-u5',
    code: 'COLL-U5',
    name: 'U5 · 左同色条 (U3 镜像)',
    desc: 'U 型车头灯，U3 的前后镜像 9 步 RUD 公式',
    group: '4.U 车头灯 (6)',
    alg: "R2 D' R U2 R' D R U2 R",
    remark: '9 步对称镜像，与 U3 配对秒背'
  },
  {
    presetKey: 'coll-u6',
    code: 'COLL-U6',
    name: 'U6 · 前同后对 (双侧斜配)',
    desc: 'U 型车头灯，前侧同色而背面为对色，高效 RUD 衔接',
    group: '4.U 车头灯 (6)',
    alg: "R2 D' R U R' D R U R U' R' U' R",
    remark: '13 步紧凑 RUD，衔接 UPLL 顺滑'
  },

  // ===== 5. L (6 cases) =====
  {
    presetKey: 'coll-l1',
    code: 'COLL-L1',
    name: 'L1 · 纯二元三连小鱼',
    desc: 'L 型领结对角已翻，四角相对顺序已对，纯 RU 流畅解法',
    group: '5.L 领结 (6)',
    alg: "R U2 R' U' R U R' U' R U R' U' R U' R'",
    remark: '纯 RU 二元，节奏感极佳'
  },
  {
    presetKey: 'coll-l2',
    code: 'COLL-L2',
    name: 'L2 · 左侧对色 (R\' U2 换角)',
    desc: 'L 型领结，经典 9 步 RUD 换角神公式',
    group: '5.L 领结 (6)',
    alg: "R' U2 R' D' R U2 R' D R2",
    remark: '仅 9 步！和 L3 互为镜像必背'
  },
  {
    presetKey: 'coll-l3',
    code: 'COLL-L3',
    name: 'L3 · 右侧对色 (R U2 换角)',
    desc: 'L 型领结，L2 镜像 9 步 RUD 换角神公式',
    group: '5.L 领结 (6)',
    alg: "R U2 R D R' U2 R D' R2",
    remark: '仅 9 步高效 RUD，指法利落'
  },
  {
    presetKey: 'coll-l4',
    code: 'COLL-L4',
    name: 'L4 · 经典 8 步 OLL-25 (A)',
    desc: 'L 型领结，经典 8 步宽层小锤子公式',
    group: '5.L 领结 (6)',
    alg: "F R' F' r U R U' r'",
    remark: '8 步超短神公式，比赛秒杀形态'
  },
  {
    presetKey: 'coll-l5',
    code: 'COLL-L5',
    name: 'L5 · 经典 8 步 OLL-25 (B)',
    desc: 'L 型领结，L4 逆向 8 步宽层小锤子公式',
    group: '5.L 领结 (6)',
    alg: "F' r U R' U' r' F R",
    remark: '8 步极速手法，直接跳过对角换'
  },
  {
    presetKey: 'coll-l6',
    code: 'COLL-L6',
    name: 'L6 · 领结对角换',
    desc: 'L 型领结，对角两角需互换，经典短 RUF 公式',
    group: '5.L 领结 (6)',
    alg: "R' U' R U R' F' R U R' U' R' F R2",
    remark: '13 步类 Ja-Perm 结构，超好发力'
  },

  // ===== 6. Sune (6 cases) =====
  {
    presetKey: 'coll-s1',
    code: 'COLL-S1',
    name: 'Sune1 · 经典 7 步小鱼',
    desc: '标准 Sune 形态，7 步直接完成定向与角块归位',
    group: '6.Sune 小鱼 (6)',
    alg: "R U R' U R U2 R'",
    remark: '魔方界最著名 7 步 Sune 公式'
  },
  {
    presetKey: 'coll-s2',
    code: 'COLL-S2',
    name: 'Sune2 · RUD 邻角换',
    desc: 'Sune 形态伴随相邻角块置换，经典 RUD 手法',
    group: '6.Sune 小鱼 (6)',
    alg: "R U R' U R U' R D R' U' R D' R2",
    remark: '13 步 RUD 流畅衔接，无需左手动作'
  },
  {
    presetKey: 'coll-s3',
    code: 'COLL-S3',
    name: 'Sune3 · RUL 对称小鱼',
    desc: 'Sune 形态的 RUL 换角变体，仅 10 步',
    group: '6.Sune 小鱼 (6)',
    alg: "L' R U R' U' L U2 R U2 R'",
    remark: '10 步短公式，左右手同步发力极快'
  },
  {
    presetKey: 'coll-s4',
    code: 'COLL-S4',
    name: 'Sune4 · 对角小鱼 (RUF 高速)',
    desc: 'Sune 形态对角角块互换，精准保持顶层棱朝向',
    group: '6.Sune 小鱼 (6)',
    alg: "R U R' U R U2 R' F R U' R' U' R U R' F' R U R' U' R' F R F'",
    remark: '经典 Sune 衔接 Y-Perm，识别直给零失误'
  },
  {
    presetKey: 'coll-s5',
    code: 'COLL-S5',
    name: 'Sune5 · Niklas 7 步神公式',
    desc: 'Sune 形态的 7 步 Niklas 换角，超级经典',
    group: '6.Sune 小鱼 (6)',
    alg: "R U' L' U R' U' L",
    remark: '仅 7 步交换子，单手/双手通用必背'
  },
  {
    presetKey: 'coll-s6',
    code: 'COLL-S6',
    name: 'Sune6 · 邻换小鱼 (14 步 RUF)',
    desc: 'Sune 形态第六种角块置换，完整覆盖 Sune 全部 6 态',
    group: '6.Sune 小鱼 (6)',
    alg: "R U R' F' R U2 R' U2 R' F R U R U2 R'",
    remark: '经典 15 步纯 RUF 速拧小鱼邻换，手速流畅'
  },

  // ===== 7. Antisune (6 cases) =====
  {
    presetKey: 'coll-as1',
    code: 'COLL-AS1',
    name: 'AS1 · 经典 7 步反小鱼',
    desc: '标准 Antisune 形态，7 步直接完成定向与角块归位',
    group: '7.AS 反小鱼 (6)',
    alg: "R U2 R' U' R U' R'",
    remark: '7 步标准反小鱼，双手单手皆极快'
  },
  {
    presetKey: 'coll-as2',
    code: 'COLL-AS2',
    name: 'AS2 · RUD 反小鱼邻换',
    desc: 'Antisune 形态的 RUD 邻角置换变体',
    group: '7.AS 反小鱼 (6)',
    alg: "R2 D R' U R D' R' U R' U' R U' R'",
    remark: 'Sune2 精确逆公式，13 步 RUD 无换手'
  },
  {
    presetKey: 'coll-as3',
    code: 'COLL-AS3',
    name: 'AS3 · RUL 对称反小鱼',
    desc: 'Antisune 形态的 10 步 RUL 换角变体',
    group: '7.AS 反小鱼 (6)',
    alg: "R U2 R' U2 L' U R U' R' L",
    remark: 'Sune3 逆公式，仅 10 步超干脆'
  },
  {
    presetKey: 'coll-as4',
    code: 'COLL-AS4',
    name: 'AS4 · 对角反小鱼',
    desc: 'Antisune 形态对角角块互换，精准保持顶层棱朝向',
    group: '7.AS 反小鱼 (6)',
    alg: "L' U R U' L U R' U R2 D R' U R D' R' U R' U' R U' R'",
    remark: 'Sune4 精确逆公式，完整覆盖反小鱼对角换'
  },
  {
    presetKey: 'coll-as5',
    code: 'COLL-AS5',
    name: 'AS5 · 反向 Niklas 7 步',
    desc: 'Antisune 形态的 7 步反向 Niklas 交换子',
    group: '7.AS 反小鱼 (6)',
    alg: "L' U R U' L U R'",
    remark: '仅 7 步极速换角，与 Sune5 成对记忆'
  },
  {
    presetKey: 'coll-as6',
    code: 'COLL-AS6',
    name: 'AS6 · 反小鱼第六角换 (15 步 RUF)',
    desc: 'Antisune 形态第六种角块置换，完整补齐 40 态 COLL',
    group: '7.AS 反小鱼 (6)',
    alg: "R U2 R' U' R' F' R U2 R U2 R' F R U' R'",
    remark: 'Sune6 精确逆公式，40/40 COLL 完整收官'
  }
]

export const COLL_STATES: PresetStateSeed[] = RAW_COLL_CASES.map((c) => ({
  presetKey: c.presetKey,
  code: c.code,
  name: c.name,
  desc: c.desc,
  group: c.group,
  imageSvg: generateStagedTopSvgFromAlg(c.alg, 'corners-perm'),
  formulas: [
    { content: c.alg, hand: 'middle', remark: c.remark },
    ...(c.altAlg ? [{ content: c.altAlg, hand: 'middle' as const, remark: c.altRemark ?? '备用手法' }] : [])
  ]
}))
