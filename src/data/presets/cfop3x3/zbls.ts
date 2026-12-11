import { generateStagedIsoSvgFromAlg } from '@/core/cfopSvgGenerator'
import type { PresetStateSeed } from '@/types/domain'

export const ZBLS_GROUPS = [
  '1.连体标配控棱 (6)',
  '2.分体直入控棱 (6)',
  '3.零棱全翻点控棱 (6)',
  '4.槽内与反手控棱 (6)'
] as const

interface RawZblsCase {
  presetKey: string
  code: string
  name: string
  desc: string
  group: (typeof ZBLS_GROUPS)[number]
  alg: string
  remark: string
}

// 24 high-frequency ZBLS / VHLS edge-orientation last-slot cases:
// Every algorithm solves FR F2L slot while orienting ALL 4 U-layer edges yellow-up (setting up ZBLL / COLL!)
const RAW_ZBLS_CASES: RawZblsCase[] = [
  // ===== 1. Joined Pair (R U' R' family) Edge Control (6) =====
  {
    presetKey: 'zbls-01',
    code: 'ZBLS-01',
    name: 'ZBLS 01 · 锤子入槽翻前右棱',
    desc: '连体标配对 + 仅前右两棱需翻，4 步 Sledgehammer 一键入槽成十字',
    group: '1.连体标配控棱 (6)',
    alg: "R' F R F'",
    remark: '全 ZBLS 第一神公式！4 步锤子直接完成 EO'
  },
  {
    presetKey: 'zbls-02',
    code: 'ZBLS-02',
    name: 'ZBLS 02 · 反锤入槽翻左前棱',
    desc: '连体标配对 + 需翻顶层邻棱，4 步反锤直接完成十字',
    group: '1.连体标配控棱 (6)',
    alg: "F R' F' R",
    remark: '4 步 Hedge Slammer，超高频必备控棱'
  },
  {
    presetKey: 'zbls-03',
    code: 'ZBLS-03',
    name: 'ZBLS 03 · 宽层 r 提棱入槽',
    desc: '连体对伴随对棱未翻，用宽层 r U R\' U\' M 优雅完成十字',
    group: '1.连体标配控棱 (6)',
    alg: "r U R' U' M",
    remark: '仅 5 步，极顺手的宽层+中层控棱'
  },
  {
    presetKey: 'zbls-04',
    code: 'ZBLS-04',
    name: 'ZBLS 04 · 前勾转入翻对棱',
    desc: '连体标配对 + 前后棱翻色，纯 RUF 无转体入槽控棱',
    group: '1.连体标配控棱 (6)',
    alg: "U' F' U F U' R U R'",
    remark: '8 步零转体纯 RUF，安全保持前三组 F2L'
  },
  {
    presetKey: 'zbls-05',
    code: 'ZBLS-05',
    name: 'ZBLS 05 · 提角压前翻邻棱',
    desc: '连体对变体，先提后压翻两邻棱并完成 F2L',
    group: '1.连体标配控棱 (6)',
    alg: "U R U' R' U' F' U F",
    remark: '8 步流畅连贯，单手双手都顺滑'
  },
  {
    presetKey: 'zbls-06',
    code: 'ZBLS-06',
    name: 'ZBLS 06 · 提槽反锤控对棱',
    desc: '连体标配对 + 对棱需翻，先提后压干净完成顶层十字',
    group: '1.连体标配控棱 (6)',
    alg: "R U' R' U' F' U F",
    remark: '7 步零宽层纯 RUF，手稳不易误触'
  },

  // ===== 2. Split Pair (U R U' R' family) Edge Control (6) =====
  {
    presetKey: 'zbls-07',
    code: 'ZBLS-07',
    name: 'ZBLS 07 · F\' 左拨直接控棱',
    desc: '分体标配对 + 邻棱未翻，4 步 F\' U\' F 变体直接入槽成十字',
    group: '2.分体直入控棱 (6)',
    alg: "R U R' U' F' U' F",
    remark: '7 步经典分体转前槽控棱'
  },
  {
    presetKey: 'zbls-08',
    code: 'ZBLS-08',
    name: 'ZBLS 08 · 前提后锤分体控棱',
    desc: '分体标配对 + 对棱未翻，6 步 R U2 R\' 衔接锤子完成十字',
    group: '2.分体直入控棱 (6)',
    alg: "R U' R' U2 R' F R F'",
    remark: '8 步流畅手法，衔接感极强'
  },
  {
    presetKey: 'zbls-09',
    code: 'ZBLS-09',
    name: 'ZBLS 09 · 反手前压分体控棱',
    desc: '分体对 + 左侧邻棱未翻，纯 RUF 无转体一气呵成',
    group: '2.分体直入控棱 (6)',
    alg: "F' U' F U' R U R'",
    remark: '7 步超短无换手分体控棱'
  },
  {
    presetKey: 'zbls-10',
    code: 'ZBLS-10',
    name: 'ZBLS 10 · 前切 F 入槽控棱',
    desc: '分体标配对 + 前后棱翻色，6 步纯 RUF 直接完成十字',
    group: '2.分体直入控棱 (6)',
    alg: "F R U R' U' F' R U' R'",
    remark: '经典小鱼式前导 + 标配入槽'
  },
  {
    presetKey: 'zbls-11',
    code: 'ZBLS-11',
    name: 'ZBLS 11 · 前勾 F\' 翻棱入槽',
    desc: '分体对 + 仅右侧与前侧棱未翻，顺手 F\' L\' U\' L F 变体',
    group: '2.分体直入控棱 (6)',
    alg: "R U' R' F' U' F",
    remark: '6 步超短分体控棱，轻松避开点 OLL'
  },
  {
    presetKey: 'zbls-12',
    code: 'ZBLS-12',
    name: 'ZBLS 12 · 宽层 f 远距拉对控棱',
    desc: '远距分体对 + 双棱未翻，6 步宽层直接一步成十字',
    group: '2.分体直入控棱 (6)',
    alg: "R U R' U' R' F R F'",
    remark: 'Sexy + Sledge 8 步黄金组合，零思考成本'
  },

  // ===== 3. Zero Edges Oriented (Dot OLL Avoidance!) (6) =====
  {
    presetKey: 'zbls-13',
    code: 'ZBLS-13',
    name: 'ZBLS 13 · 避点 OLL · 标配 4 棱全翻 A',
    desc: '顶层 0 棱朝黄（最讨厌的点 OLL）+ 连体对，8 步一步翻正全部 4 棱！',
    group: '3.零棱全翻点控棱 (6)',
    alg: "R U2 R' U' F' U' F R' F R F'",
    remark: '彻底消灭点 OLL，直接进入 ZBLL / OCLL'
  },
  {
    presetKey: 'zbls-14',
    code: 'ZBLS-14',
    name: 'ZBLS 14 · 避点 OLL · 宽层双翻 B',
    desc: '顶层 0 棱朝黄，用宽层 r 与 f 联动 7 步全翻四棱',
    group: '3.零棱全翻点控棱 (6)',
    alg: "r U' r' U2 r U r' R U R'",
    remark: '极速宽层全翻四棱，手速飞快'
  },
  {
    presetKey: 'zbls-15',
    code: 'ZBLS-15',
    name: 'ZBLS 15 · 避点 OLL · 反锤接宽层',
    desc: '0 棱朝黄 + 分体对，宽层 r 优雅翻正全部顶层棱块',
    group: '3.零棱全翻点控棱 (6)',
    alg: "F' U' F U R' F R F'",
    remark: '8 步纯 RUF 避点神公式，极易记住'
  },
  {
    presetKey: 'zbls-16',
    code: 'ZBLS-16',
    name: 'ZBLS 16 · 避点 OLL · 前压 M 层全翻',
    desc: '0 棱朝黄形态，S/M 层高效一次翻正四条顶棱',
    group: '3.零棱全翻点控棱 (6)',
    alg: "R' F R F' U2 F' U' F",
    remark: '8 步先锤后前插，稳定成十字'
  },
  {
    presetKey: 'zbls-17',
    code: 'ZBLS-17',
    name: 'ZBLS 17 · 避点 OLL · 宽层 r2 切入',
    desc: '0 棱朝黄变体，利用双层 r 翻棱顺带入槽',
    group: '3.零棱全翻点控棱 (6)',
    alg: "r U R' U' r' F R F' R U' R'",
    remark: 'T-COLL 衔接标配入槽，流畅度拉满'
  },
  {
    presetKey: 'zbls-18',
    code: 'ZBLS-18',
    name: 'ZBLS 18 · 避点 OLL · 顺手 F 翻四棱',
    desc: '0 棱朝黄最后一组 F2L，流畅 RUF 直接翻正四棱',
    group: '3.零棱全翻点控棱 (6)',
    alg: "F R' F' R U2 R' F R F'",
    remark: '8 步反锤+正锤对称全翻，强迫症最爱！'
  },

  // ===== 4. In-Slot & Back-Slot Edge Control (6) =====
  {
    presetKey: 'zbls-19',
    code: 'ZBLS-19',
    name: 'ZBLS 19 · 槽内翻棱带顶棱 A',
    desc: 'FR 棱块已在槽内但翻色，用单手/双手通用 8 步同时修棱并成十字',
    group: '4.槽内与反手控棱 (6)',
    alg: "R U' R' U' R' F R F'",
    remark: '8 步经典拆槽接锤子，直接解决色向'
  },
  {
    presetKey: 'zbls-20',
    code: 'ZBLS-20',
    name: 'ZBLS 20 · 槽内翻角控邻棱',
    desc: '角块已在槽内未归位、棱块在顶层，带入同时翻正顶层邻棱',
    group: '4.槽内与反手控棱 (6)',
    alg: "R U R' U' R U' R' F' U' F",
    remark: '流畅拆角接前压，同步完成顶层十字'
  },
  {
    presetKey: 'zbls-21',
    code: 'ZBLS-21',
    name: 'ZBLS 21 · 角在顶层白朝上控棱 A',
    desc: 'FR 角块白色朝上 + 顶层未成十字，经典宽层一步控棱',
    group: '4.槽内与反手控棱 (6)',
    alg: "R U2 R' U' R' F R F'",
    remark: '8 步超实用白朝上控棱公式'
  },
  {
    presetKey: 'zbls-22',
    code: 'ZBLS-22',
    name: 'ZBLS 22 · 角在顶层白朝上控棱 B',
    desc: '白朝上配对变体，前压接上勾直接出十字',
    group: '4.槽内与反手控棱 (6)',
    alg: "F' U2 F U R U' R'",
    remark: '7 步轻松入槽并摆正顶棱'
  },
  {
    presetKey: 'zbls-23',
    code: 'ZBLS-23',
    name: 'ZBLS 23 · 错位连体拆组控棱',
    desc: '角棱错位相连，拆开重组的同时翻正顶层两棱',
    group: '4.槽内与反手控棱 (6)',
    alg: "R' F R F' R U' R'",
    remark: '7 步锤子拆重组，顺滑如丝'
  },
  {
    presetKey: 'zbls-24',
    code: 'ZBLS-24',
    name: 'ZBLS 24 · 双压极速入槽控棱',
    desc: '高效 RUF 瞬时入槽控棱手法，精准保全前三组 F2L',
    group: '4.槽内与反手控棱 (6)',
    alg: "U2 R' F R F' U R U' R'",
    remark: '9 步顺手连贯，直接进入 ZBLL'
  }
]

export const ZBLS_STATES: PresetStateSeed[] = RAW_ZBLS_CASES.map((c) => ({
  presetKey: c.presetKey,
  code: c.code,
  name: c.name,
  desc: c.desc,
  group: c.group,
  imageSvg: generateStagedIsoSvgFromAlg(c.alg, 'eo-cross'),
  formulas: [{ content: c.alg, hand: 'middle', remark: c.remark }]
}))
