import { generateStagedIsoSvgFromAlg } from '@/core/cfopSvgGenerator'
import type { PresetStateSeed } from '@/types/domain'

export const WV_GROUPS = [
  '1.多角已正 / 入槽跳O (4)',
  '2.双角已正变体 (4)',
  '3.单角 / 零角跳O (4)'
] as const

interface RawWvCase {
  presetKey: string
  code: string
  name: string
  desc: string
  group: (typeof WV_GROUPS)[number]
  alg: string
  remark: string
}

// 12 core competition Winter Variation (WV) cases:
// Last FR pair already joined for R U' R' & U edges oriented -> 1 alg finishes F2L + OLL Skip!
const RAW_WV_CASES: RawWvCase[] = [
  // ===== 1. Multi-corner oriented / foundational =====
  {
    presetKey: 'wv-01',
    code: 'WV-01',
    name: 'WV 01 · 三角全正 (基础入槽)',
    desc: '顶层三个游离角块已全部朝黄，直接标准三步入槽即跳 OLL',
    group: '1.多角已正 / 入槽跳O (4)',
    alg: "R U' R'",
    remark: 'WV 基准形态，3 步直接跳 OLL'
  },
  {
    presetKey: 'wv-02',
    code: 'WV-02',
    name: 'WV 02 · 反手直入 (U R U\' R\')',
    desc: '左前与右后已翻色、左后朝黄，仅 4 步顺手 U R U\' R\' 跳 OLL',
    group: '1.多角已正 / 入槽跳O (4)',
    alg: "U R U' R'",
    remark: '最基础 4 步实战超高频跳 OLL'
  },
  {
    presetKey: 'wv-03',
    code: 'WV-03',
    name: 'WV 03 · 6 步经典前压跳 O',
    desc: '单角朝黄 + 双角顺翻，经典 6 步连贯 RU 公式',
    group: '1.多角已正 / 入槽跳O (4)',
    alg: "U R2 D R' U' R D' R2",
    remark: '8 步超顺滑 RUD 跳 OLL'
  },
  {
    presetKey: 'wv-04',
    code: 'WV-04',
    name: 'WV 04 · 6 步反勾跳 O',
    desc: 'UFL/UBR 双角对称朝向，7 步 RU 二元秒跳 OLL',
    group: '1.多角已正 / 入槽跳O (4)',
    alg: "R U2 R' U' R U R' U2 R U' R'",
    remark: '纯 RU 二元高速连击，识别极直观'
  },

  // ===== 2. Two corners oriented =====
  {
    presetKey: 'wv-05',
    code: 'WV-05',
    name: 'WV 05 · 双后角已正 (经典跳 O)',
    desc: '后排 UBL 与 UBR 两角均朝黄、UFL 顺翻，经典 L-R 联动跳 OLL',
    group: '2.双角已正变体 (4)',
    alg: "U L' U2 R U' R' U2 L R U' R'",
    remark: '11 步高稳定性 L-R 跳 OLL，精准保持前三槽'
  },
  {
    presetKey: 'wv-06',
    code: 'WV-06',
    name: 'WV 06 · 对角已正 (6 步 L-U-R)',
    desc: '左前与右后两角朝黄，左后角外翻，经典 7 步 L\' U R U\' R\' L',
    group: '2.双角已正变体 (4)',
    alg: "L' U2 R U R' U2 L",
    remark: '7 步左右联动，干脆利落'
  },
  {
    presetKey: 'wv-07',
    code: 'WV-07',
    name: 'WV 07 · 左排双角已正',
    desc: '左侧 UFL 与 UBL 两角均朝黄、UBR 右翻，纯 RU 高速跳 O',
    group: '2.双角已正变体 (4)',
    alg: "R U R' U' R U' R'",
    remark: '7 步双 Sexy 变体，手速爆炸！'
  },
  {
    presetKey: 'wv-08',
    code: 'WV-08',
    name: 'WV 08 · 左前右后对角 (变体)',
    desc: 'UFL 与 UBR 朝黄、UBL 后翻，经典 7 步 R\' F R U R U\' R\' F\'',
    group: '2.双角已正变体 (4)',
    alg: "R' F R U R U' R' F'",
    remark: '8 步零换手 RUF 跳 OLL'
  },

  // ===== 3. One / Zero corners oriented =====
  {
    presetKey: 'wv-09',
    code: 'WV-09',
    name: 'WV 09 · 仅 UBR 已正 (纯 RU)',
    desc: '仅右后角朝黄、左前与左后同向翻色，纯 RU 高速神公式',
    group: '3.单角 / 零角跳O (4)',
    alg: "R U' R' U R U2 R' U' R U' R'",
    remark: '11 步纯 RU 连拨，零换手秒跳 OLL'
  },
  {
    presetKey: 'wv-10',
    code: 'WV-10',
    name: 'WV 10 · 仅 UFL 已正 (7 步纯 RU)',
    desc: '仅左前角朝黄，经典 7 步纯 RU 优雅带入直接跳 OLL',
    group: '3.单角 / 零角跳O (4)',
    alg: "R U2 R' U2 R U' R'",
    remark: '仅 7 步超短纯 RU 跳 OLL，手速飞快'
  },
  {
    presetKey: 'wv-11',
    code: 'WV-11',
    name: 'WV 11 · 零角已正 A (全顺翻)',
    desc: '三个游离角全未朝黄且呈顺时针，7 步纯 RU 魔幻跳 OLL',
    group: '3.单角 / 零角跳O (4)',
    alg: "R U' R' U' R U' R' U R U2 R'",
    remark: '纯 RU 11 步，零角全翻直接变全黄！'
  },
  {
    presetKey: 'wv-12',
    code: 'WV-12',
    name: 'WV 12 · 零角已正 B (全逆翻)',
    desc: '三个游离角全未朝黄且呈逆时针，经典 7 步小鱼变形入槽',
    group: '3.单角 / 零角跳O (4)',
    alg: "R U2 R' U R U2 R' U R U' R'",
    remark: '纯 RU 高速连拨，实用度极高'
  }
]

export const WV_STATES: PresetStateSeed[] = RAW_WV_CASES.map((c) => ({
  presetKey: c.presetKey,
  code: c.code,
  name: c.name,
  desc: c.desc,
  group: c.group,
  imageSvg: generateStagedIsoSvgFromAlg(c.alg, 'oll'),
  formulas: [{ content: c.alg, hand: 'middle', remark: c.remark }]
}))
