import type { PresetStateSeed } from '@/types/domain'
import {
  generateOllSvgFromAlg,
  generatePllSvgFromAlg,
  generateStagedIsoSvgFromAlg,
  generateStagedTopSvgFromAlg
} from '@/core/cfopSvgGenerator'
import { resolveStageMaskForCase } from '@/core/cubeStageMask'

export const ROUX_GROUPS = [
  '1.建桥核心 (FB/SB)',
  '2.二步 CMLL · 翻角',
  '3.二步 CMLL · 归角',
  '4.一步 CMLL 精选',
  '5.LSE 4a · 棱块色向',
  '6.LSE 4b/4c · 棱块归位'
] as const

type RouxGroup = (typeof ROUX_GROUPS)[number]

interface RawRouxCase {
  code: string
  name: string
  group: RouxGroup
  desc: string
  diagram: 'f2l' | 'oll' | 'pll'
  arrows?: Array<[number, number, boolean?]>
  formulas: Array<{ content: string; hand?: 'top' | 'middle' | 'bottom' | ''; remark?: string }>
}

/**
 * Authentic 36-case Roux Method (桥式) 3x3 preset pack:
 * - Stage 1 & 2: First Block / Second Block core r/R/M/U blockbuilding inserts
 * - Stage 3: Complete 2-Look CMLL (7 orientations + 2 permutations) + 9 high-frequency 1-Look CMLL cases
 * - Stage 4: Complete LSE (4a Edge Orientation + 4b UL/UR + 4c M-slice final permutation)
 */
const RAW_ROUX_CASES: RawRouxCase[] = [
  // 1. 建桥核心 (FB / SB)
  {
    code: 'ROUX-B01',
    name: '右桥入槽 · 标准三步右入',
    group: '1.建桥核心 (FB/SB)',
    desc: '右桥（Second Block）角棱分离异色，顺手三步直接入右前槽',
    diagram: 'f2l',
    formulas: [
      { content: "R U R'", hand: 'middle', remark: '右桥前槽最常用三步入槽' },
      { content: "r U R'", hand: 'middle', remark: '宽转 r 顺带调整中层中心/底棱' }
    ]
  },
  {
    code: 'ROUX-B02',
    name: '右桥入槽 · 宽转 r 同步拼对',
    group: '1.建桥核心 (FB/SB)',
    desc: '桥式独有宽转 r/r\' 技巧，在不破坏左桥前提下自由借用 M 层拼右桥对',
    diagram: 'f2l',
    formulas: [
      { content: "r U r'", hand: 'middle', remark: '右桥后槽/前槽高频 r-gen 拼对' },
      { content: "r U' r'", hand: 'middle', remark: '反向宽转 r 入槽' }
    ]
  },
  {
    code: 'ROUX-B03',
    name: '右桥入槽 · 后槽反手直入',
    group: '1.建桥核心 (FB/SB)',
    desc: '优先完成右桥后槽（RB）保留前方观察视野，零整体换手',
    diagram: 'f2l',
    formulas: [
      { content: "R' U' R", hand: 'middle', remark: '右后槽三步顺手入槽' },
      { content: "r' U' R", hand: 'middle', remark: '带中层底棱顺手归位' }
    ]
  },
  {
    code: 'ROUX-B04',
    name: '右桥入槽 · 勾上回下衔接',
    group: '1.建桥核心 (FB/SB)',
    desc: '顶层配对后四步干脆入槽，保持左桥与中层高度自由',
    diagram: 'f2l',
    formulas: [
      { content: "U R U' R'", hand: 'middle', remark: '右前槽四步无换手入槽' },
      { content: "U' R' U R", hand: 'middle', remark: '右后槽四步镜像入槽' }
    ]
  },
  {
    code: 'ROUX-B05',
    name: '右桥底棱 · M 层无损调棱',
    group: '1.建桥核心 (FB/SB)',
    desc: '利用桥式开放中层（M 层）把 DR 底棱快速带入右桥底部，无需 F/B 转动',
    diagram: 'f2l',
    formulas: [
      { content: "M' U2 M", hand: 'middle', remark: '桥式最核心 DR 底棱定位手法' },
      { content: "M U2 M'", hand: 'middle', remark: '前向 M 拨动定位底棱' }
    ]
  },
  {
    code: 'ROUX-B06',
    name: '右桥拆解 · 顶层翻角配对',
    group: '1.建桥核心 (FB/SB)',
    desc: '角块底色朝上时的经典 r/R/U 混合连贯配对入槽',
    diagram: 'f2l',
    formulas: [
      { content: "R U2 R' U' R U R'", hand: 'middle', remark: '纯 R/U 无换手直接配对入右前槽' },
      { content: "r U2 R' U' R U r'", hand: 'middle', remark: '宽转起止，兼顾中层棱块色向' }
    ]
  },

  // 2. 二步 CMLL · 翻角 (7 态完整覆盖)
  {
    code: 'ROUX-C01',
    name: 'CMLL · Sune（小鱼顺）',
    group: '2.二步 CMLL · 翻角',
    desc: '顶面 1 角已翻正，其余三角顺时针待翻；桥式 2-Look CMLL 必背',
    diagram: 'oll',
    formulas: [
      { content: "R U R' U R U2 R'", hand: 'middle', remark: '经典小鱼，完全保护左右 1×2×3 桥块' }
    ]
  },
  {
    code: 'ROUX-C02',
    name: 'CMLL · Anti-Sune（小鱼逆）',
    group: '2.二步 CMLL · 翻角',
    desc: '顶面 1 角已翻正，其余三角逆时针待翻',
    diagram: 'oll',
    formulas: [
      { content: "R U2 R' U' R U' R'", hand: 'middle', remark: '纯 R/U 极速逆小鱼' },
      { content: "R' U' R U' R' U2 R", hand: 'middle', remark: '右后起手顺手版' }
    ]
  },
  {
    code: 'ROUX-C03',
    name: 'CMLL · H（双车灯）',
    group: '2.二步 CMLL · 翻角',
    desc: '顶面 0 角翻正，前后各一对同向顶色（双眼对称）',
    diagram: 'oll',
    formulas: [
      { content: "F R U R' U' R U R' U' R U R' U' F'", hand: 'middle', remark: '三连 Sexy Move，记忆零负担' },
      { content: "R U R' U R U' R' U R U2 R'", hand: 'middle', remark: '纯 R/U 速拧主力公式' }
    ]
  },
  {
    code: 'ROUX-C04',
    name: 'CMLL · Pi（π 字形）',
    group: '2.二步 CMLL · 翻角',
    desc: '顶面 0 角翻正，左侧一对车灯，右侧两角背向朝外',
    diagram: 'oll',
    formulas: [
      { content: "R U2 R2 U' R2 U' R2 U2 R", hand: 'middle', remark: '纯 R/U 经典 Pi 公式，不伤左右桥' },
      { content: "F R U R' U' R U R' U' F'", hand: 'middle', remark: '两连 Sexy Move 易记版' }
    ]
  },
  {
    code: 'ROUX-C05',
    name: 'CMLL · U（单车灯 / Headlights）',
    group: '2.二步 CMLL · 翻角',
    desc: '顶面后两角已翻正，前两角同向朝前（车灯）',
    diagram: 'oll',
    formulas: [
      { content: "R2 D R' U2 R D' R' U2 R'", hand: 'middle', remark: '速拧标配纯转角公式，零多余步' },
      { content: "F R U R' U' F'", hand: 'middle', remark: '桥式无需保顶棱时的 6 步超短翻角（配合 U 调整）' }
    ]
  },
  {
    code: 'ROUX-C06',
    name: 'CMLL · T（变色龙 / Chameleon）',
    group: '2.二步 CMLL · 翻角',
    desc: '顶面右两角已翻正，左两角分别朝前和朝后',
    diagram: 'oll',
    formulas: [
      { content: "r U R' U' r' F R F'", hand: 'middle', remark: '桥式招牌 8 步超顺手翻角公式' }
    ]
  },
  {
    code: 'ROUX-C07',
    name: 'CMLL · L（领结 / Bowtie）',
    group: '2.二步 CMLL · 翻角',
    desc: '顶面对角两角已翻正，另两角斜对未翻',
    diagram: 'oll',
    formulas: [
      { content: "F' r U R' U' r' F R", hand: 'middle', remark: 'T 型公式循环移位，8 步行云流水' }
    ]
  },

  // 3. 二步 CMLL · 归角 (2 态完整覆盖)
  {
    code: 'ROUX-C08',
    name: 'CMLL · 邻角交换（J-Perm / T-Perm）',
    group: '3.二步 CMLL · 归角',
    desc: '顶面四角色向已全正，左侧有一对同色大灯，交换右侧相邻两角',
    diagram: 'pll',
    arrows: [[2, 8, true]],
    formulas: [
      { content: "R U R' F' R U R' U' R' F R2 U' R'", hand: 'middle', remark: 'Jb-Perm 主力邻角交换，无损左右桥' },
      { content: "R U R' U' R' F R2 U' R' U' R U R' F'", hand: 'middle', remark: 'T-Perm 通用备选' }
    ]
  },
  {
    code: 'ROUX-C09',
    name: 'CMLL · 对角交换（Y-Perm）',
    group: '3.二步 CMLL · 归角',
    desc: '顶面四角色向已全正，四周均无同色大灯，一步完成对角交换',
    diagram: 'pll',
    arrows: [[0, 8, true]],
    formulas: [
      { content: "F R U' R' U' R U R' F' R U R' U' R' F R F'", hand: 'middle', remark: '经典 Y-Perm 对角交换，保护左右双桥' }
    ]
  },

  // 4. 一步 CMLL 精选 (高频 1-Look CMLL)
  {
    code: 'ROUX-M01',
    name: '1-Look CMLL · H 列条（Columns）',
    group: '4.一步 CMLL 精选',
    desc: 'H 型翻角且左右两侧为同色列条，7 步超短一步翻归同步完成',
    diagram: 'oll',
    formulas: [
      { content: "R U2 R' U' R U R' U' R U' R'", hand: 'middle', remark: '桥式经典 11 步纯 R/U H-Columns' }
    ]
  },
  {
    code: 'ROUX-M02',
    name: '1-Look CMLL · H 前后同色（Rows）',
    group: '4.一步 CMLL 精选',
    desc: 'H 型翻角且前排与后排各自成同色对',
    diagram: 'oll',
    formulas: [
      { content: "F R U R' U' R U R' U' R U R' U' F'", hand: 'middle', remark: '桥式标准 H-Rows 一步完成四角' }
    ]
  },
  {
    code: 'ROUX-M03',
    name: '1-Look CMLL · Pi 左条右对',
    group: '4.一步 CMLL 精选',
    desc: 'Pi 型翻角高频态，纯 R/U/F 流畅衔接',
    diagram: 'oll',
    formulas: [
      { content: "F R U R' U' R U R' U' F'", hand: 'middle', remark: '10 步干脆解决 Pi 对角关系' }
    ]
  },
  {
    code: 'ROUX-M04',
    name: '1-Look CMLL · Pi 反手长桥',
    group: '4.一步 CMLL 精选',
    desc: 'Pi 型另一高频一步态，纯 R/U 节奏极快',
    diagram: 'oll',
    formulas: [
      { content: "R' U' R U' R' U R U' R' U2 R", hand: 'middle', remark: '右后连贯手顺，无换手' }
    ]
  },
  {
    code: 'ROUX-M05',
    name: '1-Look CMLL · U 前后对角（Slash）',
    group: '4.一步 CMLL 精选',
    desc: 'U 型翻角一步态，利用 F R U R\' U\' F\' 派生手法一步归角',
    diagram: 'oll',
    formulas: [
      { content: "F R U R' U' F'", hand: 'middle', remark: '桥式无需保留 M 层棱块，6 步直接收掉 CMLL！' }
    ]
  },
  {
    code: 'ROUX-M06',
    name: '1-Look CMLL · U 前条反手（Backslash）',
    group: '4.一步 CMLL 精选',
    desc: 'U 型带前条的经典桥式宽转一步公式',
    diagram: 'oll',
    formulas: [
      { content: "R2 D R' U2 R D' R' U2 R'", hand: 'middle', remark: '高速 D/R/U 联动，无损双桥' }
    ]
  },
  {
    code: 'ROUX-M07',
    name: '1-Look CMLL · T 左右条（Left Bar）',
    group: '4.一步 CMLL 精选',
    desc: 'T 型高频一步 CMLL，借用宽转与 F 层 8 步收尾',
    diagram: 'oll',
    formulas: [
      { content: "r U R' U' r' F R F'", hand: 'middle', remark: 'T 型招牌 8 步一步完成' }
    ]
  },
  {
    code: 'ROUX-M08',
    name: '1-Look CMLL · L 对角速解',
    group: '4.一步 CMLL 精选',
    desc: 'L 型领结一步 CMLL，8 步即可同时定角向与角位',
    diagram: 'oll',
    formulas: [
      { content: "F' r U R' U' r' F R", hand: 'middle', remark: '8 步超短 L 型 CMLL' }
    ]
  },
  {
    code: 'ROUX-M09',
    name: '1-Look CMLL · Niklas 邻换翻角',
    group: '4.一步 CMLL 精选',
    desc: '桥式高频 Niklas 手法，8 步纯 R/U/L 解决特定 Sune/L 一步角块',
    diagram: 'oll',
    formulas: [
      { content: "R U' L' U R' U' L", hand: 'middle', remark: '7 步 Niklas 经典翻归一体公式' }
    ]
  },

  // 5. LSE 4a · 最后六棱色向 (Edge Orientation - 全 7 态)
  {
    code: 'ROUX-E01',
    name: 'LSE 4a · 经典箭头（3 顶 + 1 底）',
    group: '5.LSE 4a · 棱块色向',
    desc: '桥式最核心的 4 坏棱“箭头态”（UF/UL/UR 与 DF），三步直接全翻正',
    diagram: 'f2l',
    formulas: [
      { content: "M' U M", hand: 'middle', remark: 'LSE 4a 最基础三步核心箭头公式' },
      { content: "M' U' M", hand: 'middle', remark: '左手 U\' 镜像对称版' }
    ]
  },
  {
    code: 'ROUX-E02',
    name: 'LSE 4a · 顶面 2 邻坏棱（UF + UR）',
    group: '5.LSE 4a · 棱块色向',
    desc: '仅顶层相邻两棱翻反，两次 M\'/U 衔接转成箭头一步翻正',
    diagram: 'f2l',
    formulas: [
      { content: "M' U' M U2 M' U' M", hand: 'middle', remark: '7 步标准 M/U 邻棱翻色' },
      { content: "M' U M U2 M' U M", hand: 'middle', remark: '对称 U 方向版' }
    ]
  },
  {
    code: 'ROUX-E03',
    name: 'LSE 4a · 顶面 2 对坏棱（UF + UB）',
    group: '5.LSE 4a · 棱块色向',
    desc: '顶层前后两相对棱块色向翻反',
    diagram: 'f2l',
    formulas: [
      { content: "M' U M U' M' U M", hand: 'middle', remark: '7 步顺手对棱翻色' }
    ]
  },
  {
    code: 'ROUX-E04',
    name: 'LSE 4a · 顶面 4 全坏棱（4 Top）',
    group: '5.LSE 4a · 棱块色向',
    desc: '顶层 4 棱全部翻反、底层 2 棱已正，先提成箭头再收尾',
    diagram: 'f2l',
    formulas: [
      { content: "M' U2 M' U2 M' U M", hand: 'middle', remark: '经典 7 步四顶坏棱公式' }
    ]
  },
  {
    code: 'ROUX-E05',
    name: 'LSE 4a · 2 顶邻 + 2 底（4 坏棱）',
    group: '5.LSE 4a · 棱块色向',
    desc: '顶层 2 邻棱与底层 2 棱均翻反，通过 M 拨动快速化归箭头',
    diagram: 'f2l',
    formulas: [
      { content: "M U M' U2 M' U M", hand: 'middle', remark: '7 步化归标准箭头态' }
    ]
  },
  {
    code: 'ROUX-E06',
    name: 'LSE 4a · 底层 2 坏棱（DF + DB）',
    group: '5.LSE 4a · 棱块色向',
    desc: '顶层 4 棱已全正，仅底中层前后 2 棱翻反',
    diagram: 'f2l',
    formulas: [
      { content: "M' U2 M U2 M' U' M", hand: 'middle', remark: '将底棱提上中层并翻正' }
    ]
  },
  {
    code: 'ROUX-E07',
    name: 'LSE 4a · 六棱全反（6-Flip）',
    group: '5.LSE 4a · 棱块色向',
    desc: '最后六棱全部翻反的极限态，连贯纯 M/U 指法快速全翻正',
    diagram: 'f2l',
    formulas: [
      { content: "M' U M U M' U M' U M' U M", hand: 'middle', remark: '经典全六棱 M/U 翻色连击' }
    ]
  },

  // 6. LSE 4b / 4c · UL/UR 归位与中层最终归位
  {
    code: 'ROUX-L01',
    name: 'LSE 4b · UL/UR 对棱入位（M2 插入）',
    group: '6.LSE 4b/4c · 棱块归位',
    desc: '将左右顶棱（UL/UR）配对至底层后一步 M2 抬回顶层形成左右完整柱面',
    diagram: 'f2l',
    formulas: [
      { content: "M2 U' M' U2 M U' M2", hand: 'middle', remark: '桥式 4b/4c 高频纯 M/U 逆时针三棱轮换' }
    ]
  },
  {
    code: 'ROUX-L02',
    name: 'LSE 4c · 中层顺时针三棱循环',
    group: '6.LSE 4b/4c · 棱块归位',
    desc: '左右桥与 UL/UR 已全好，M 层三棱顺时针轮换收官',
    diagram: 'f2l',
    formulas: [
      { content: "M2 U M U2 M' U M2", hand: 'middle', remark: 'Ua 型纯 M/U 极速收官公式' }
    ]
  },
  {
    code: 'ROUX-L03',
    name: 'LSE 4c · 对棱对换（H-Perm 收官）',
    group: '6.LSE 4b/4c · 棱块归位',
    desc: '顶层对棱互换（中层全部归位），桥式选手最爽的 M2/U 爆手速收尾',
    diagram: 'pll',
    arrows: [
      [1, 7, true],
      [3, 5, true]
    ],
    formulas: [
      { content: "M2 U M2 U2 M2 U M2", hand: 'middle', remark: '7 步 H-Perm，纯 M2/U 极限手速' }
    ]
  },
  {
    code: 'ROUX-L04',
    name: 'LSE 4c · 邻棱对换（Z-Perm 收官）',
    group: '6.LSE 4b/4c · 棱块归位',
    desc: '顶层两组邻棱互换，纯 M/U 指法无缝收尾',
    diagram: 'pll',
    arrows: [
      [1, 5, true],
      [3, 7, true]
    ],
    formulas: [
      { content: "M2 U M2 U M' U2 M2 U2 M'", hand: 'middle', remark: '9 步纯 M/U 经典 Z-Perm' }
    ]
  },
  {
    code: 'ROUX-L05',
    name: 'LSE 4c · 四点花型（Dots / 中心错位）',
    group: '6.LSE 4b/4c · 棱块归位',
    desc: '四面中心块与中层棱块两两错位（4c Dots 经典态），四步瞬解',
    diagram: 'f2l',
    formulas: [
      { content: "E2 M' E2 M", hand: 'middle', remark: '4 步极简四点花归位' },
      { content: "M2 U2 M2 U2", hand: 'middle', remark: '顶底中层双棱对换（U2 M2 节奏极快）' }
    ]
  }
]

function buildRouxSvg(item: RawRouxCase): string {
  const primary = item.formulas[0].content
  const stage = resolveStageMaskForCase({ code: item.code, moduleName: '桥式 (Roux)' })
  if (stage === 'roux-cmll') {
    return generateStagedTopSvgFromAlg(primary, 'roux-cmll', item.arrows ?? [])
  }
  if (item.diagram === 'oll') return generateOllSvgFromAlg(primary)
  if (item.diagram === 'pll') return generatePllSvgFromAlg(primary, item.arrows ?? [])
  return generateStagedIsoSvgFromAlg(primary, stage)
}

export const ROUX_STATES: PresetStateSeed[] = RAW_ROUX_CASES.map((item) => ({
  presetKey: `roux-${item.code.toLowerCase()}`,
  code: item.code,
  name: item.name,
  desc: item.desc,
  group: item.group,
  imageSvg: buildRouxSvg(item),
  formulas: item.formulas
}))
