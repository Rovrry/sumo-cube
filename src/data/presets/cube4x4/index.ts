import type { PresetModuleSeed, PresetPackDefinition, PresetStateSeed } from '@/types/domain'
import {
  generateModuleIconSvg,
  generateNxnIsoSvgFromAlg,
  generateNxnTopSvgFromAlg
} from '@/core/cfopSvgGenerator'

export const CUBE_4X4_PRESET_VERSION = '1.0.0'

export const REDUX4_GROUPS = ['1.中心合并与 Yau 基础', '2.最后两组棱 (L2E)'] as const
export const PARITY4_GROUPS = ['1.OLL 单翻棱特殊', '2.PLL 棱块特殊'] as const

const REDUX4_STATES: PresetStateSeed[] = [
  // ===== 1. Center Building & Yau Foundations (4 cases) =====
  {
    presetKey: '4x4-l2c-bar',
    code: 'L2C-Bar',
    name: '两中心 · 整条并面 (Bar)',
    desc: '将前面已拼好的 1×2 中心条快速并入顶面中心，不破坏其他四面中心',
    group: '1.中心合并与 Yau 基础',
    imageSvg: generateNxnIsoSvgFromAlg(4, "Rw U2 Rw'"),
    formulas: [
      { content: "Rw U2 Rw'", hand: 'middle', remark: '最基础 3 步中心条入面' }
    ]
  },
  {
    presetKey: '4x4-l2c-single',
    code: 'L2C-1',
    name: '两中心 · 单块互换 (右手)',
    desc: '最后两面中心各差 1 块，用类似小鱼的宽层手法快速交换单块中心',
    group: '1.中心合并与 Yau 基础',
    imageSvg: generateNxnIsoSvgFromAlg(4, "Rw U Rw' U Rw U2 Rw'"),
    formulas: [
      { content: "Rw U Rw' U Rw U2 Rw'", hand: 'middle', remark: '经典宽层 Sune 单块换中心' }
    ]
  },
  {
    presetKey: '4x4-l2c-single-rev',
    code: 'L2C-2',
    name: '两中心 · 单块互换 (反向)',
    desc: '最后两面中心对位镜像单块交换，免去额外调整 U 层',
    group: '1.中心合并与 Yau 基础',
    imageSvg: generateNxnIsoSvgFromAlg(4, "Rw U' Rw' U' Rw U2 Rw'"),
    formulas: [
      { content: "Rw U' Rw' U' Rw U2 Rw'", hand: 'middle', remark: '镜像单块中心互换' }
    ]
  },
  {
    presetKey: '4x4-l2c-comm',
    code: 'L2C-Comm',
    name: '两中心 · 精准换位子 (Commutator)',
    desc: '仅精准置换顶面与前面指定单块中心，完全不扰动其余中心与底棱（Yau 核心）',
    group: '1.中心合并与 Yau 基础',
    imageSvg: generateNxnIsoSvgFromAlg(4, "Rw U' Lw' U Rw' U' Lw"),
    formulas: [
      { content: "Rw U' Lw' U Rw' U' Lw", hand: 'middle', remark: '高阶通用 Niklas 中心换位子' }
    ]
  },

  // ===== 2. Last 2 Edges / Edge Pairing (6 cases) =====
  {
    presetKey: '4x4-l2e-flip-std',
    code: 'L2E-Std',
    name: '最后两棱 · 标准翻转合并 (Uw\')',
    desc: '四阶降阶法必背！两对同色棱位于同水平层时，切层 + 翻棱 + 还原一步并好两对棱',
    group: '2.最后两组棱 (L2E)',
    imageSvg: generateNxnIsoSvgFromAlg(4, "Uw' R U R' F R' F' R Uw"),
    formulas: [
      { content: "Uw' R U R' F R' F' R Uw", hand: 'middle', remark: '最经典 L2E 必背公式，保护全部 6 个中心' }
    ]
  },
  {
    presetKey: '4x4-l2e-flip-dw',
    code: 'L2E-Dw',
    name: '最后两棱 · 底层宽切合并 (Dw)',
    desc: '底宽层 Dw 切入配合短翻棱手法，仅 7 步完成最后两组棱合并',
    group: '2.最后两组棱 (L2E)',
    imageSvg: generateNxnIsoSvgFromAlg(4, "Dw R F' U R' F Dw'"),
    formulas: [
      { content: "Dw R F' U R' F Dw'", hand: 'middle', remark: '7 步极速 Dw 并棱，速拧常用' }
    ]
  },
  {
    presetKey: '4x4-l2e-flip-left',
    code: 'L2E-Left',
    name: '最后两棱 · 左侧镜像翻转合并',
    desc: '目标棱在左侧槽位时免换手直接左手翻棱合并',
    group: '2.最后两组棱 (L2E)',
    imageSvg: generateNxnIsoSvgFromAlg(4, "Uw L' U' L F' L F L' Uw'"),
    formulas: [
      { content: "Uw L' U' L F' L F L' Uw'", hand: 'middle', remark: '左手镜像 L2E 并棱' }
    ]
  },
  {
    presetKey: '4x4-l2e-edge-flip',
    code: 'L2E-Flip',
    name: '通用技巧 · 右前槽位就地翻棱',
    desc: 'Yau / 3-2-3 并棱过程中将 FR 槽位棱对原地翻转 180°，不影响已并好的左侧棱',
    group: '2.最后两组棱 (L2E)',
    imageSvg: generateNxnIsoSvgFromAlg(4, "R U R' F R' F' R"),
    formulas: [
      { content: "R U R' F R' F' R", hand: 'middle', remark: '高频 7 步翻棱核心动作' }
    ]
  },
  {
    presetKey: '4x4-l2e-323',
    code: 'L2E-323',
    name: '3-2-3 批量并棱 · 右槽替补切入',
    desc: 'Yau 法 3-2-3 阶段将顶层未并棱切入右前槽并同步完成一组棱合并',
    group: '2.最后两组棱 (L2E)',
    imageSvg: generateNxnIsoSvgFromAlg(4, "Uw R U' R' U' F' U F Uw'"),
    formulas: [
      { content: "Uw R U' R' U' F' U F Uw'", hand: 'middle', remark: 'Yau 3-2-3 高效顺手换槽手法' }
    ]
  },
  {
    presetKey: '4x4-l2e-swap',
    code: 'L2E-Swap',
    name: '最后两棱 · 内层双棱直接互换',
    desc: '当最后两组棱斜向交叉错位时，用内层切步直接完成对位配对',
    group: '2.最后两组棱 (L2E)',
    imageSvg: generateNxnIsoSvgFromAlg(4, "Dw R U R' F R' F' R Dw'"),
    formulas: [
      { content: "Dw R U R' F R' F' R Dw'", hand: 'middle', remark: '下双层同步翻棱，避免整体翻转' }
    ]
  }
]

const PARITY4_STATES: PresetStateSeed[] = [
  // ===== 1. 4x4 OLL Parity (3 cases) =====
  {
    presetKey: '4x4-parity-oll-lucas',
    code: 'OLL-P1',
    name: '四阶 OLL 特殊 · Lucas 速拧单翻棱',
    desc: '四阶最著名单组棱翻转特殊情况（三阶不存在），Lucas 公式全指法最顺滑',
    group: '1.OLL 单翻棱特殊',
    imageSvg: generateNxnTopSvgFromAlg(
      4,
      "Rw U2 x Rw U2 Rw U2 Rw' U2 Lw U2 Rw' U2 Rw U2 Rw' U2 Rw'",
      { ollOnly: true }
    ),
    formulas: [
      {
        content: "Rw U2 x Rw U2 Rw U2 Rw' U2 Lw U2 Rw' U2 Rw U2 Rw' U2 Rw'",
        hand: 'middle',
        remark: '世界级速拧首选 Lucas OLL Parity（仅翻转前上 UF 棱对）'
      }
    ]
  },
  {
    presetKey: '4x4-parity-oll-pure',
    code: 'OLL-P2',
    name: '四阶 OLL 特殊 · 经典纯单翻棱',
    desc: '纯粹仅翻转前上 UF 一组棱块，不改变任何角块位置与色向',
    group: '1.OLL 单翻棱特殊',
    imageSvg: generateNxnTopSvgFromAlg(
      4,
      "Rw2 B2 U2 Lw U2 Rw' U2 Rw U2 F2 Rw F2 Lw' B2 Rw2",
      { ollOnly: true }
    ),
    formulas: [
      {
        content: "Rw2 B2 U2 Lw U2 Rw' U2 Rw U2 F2 Rw F2 Lw' B2 Rw2",
        hand: 'middle',
        remark: '经典无换角纯 OLL Parity，适合作为备用或记忆校验'
      }
    ]
  },
  {
    presetKey: '4x4-parity-oll-inner',
    code: 'OLL-P3',
    name: '四阶 OLL 特殊 · 内层单层翻棱',
    desc: '使用内层 MR/ML 完成纯单翻棱，便于理解四阶奇偶置换原理',
    group: '1.OLL 单翻棱特殊',
    imageSvg: generateNxnTopSvgFromAlg(
      4,
      "MR2 B2 U2 ML U2 MR' U2 MR U2 F2 MR F2 ML' B2 MR2",
      { ollOnly: true }
    ),
    formulas: [
      {
        content: "MR2 B2 U2 ML U2 MR' U2 MR U2 F2 MR F2 ML' B2 MR2",
        hand: 'middle',
        remark: '纯内层单翻棱公式，仅动前上 2 块中棱'
      }
    ]
  },

  // ===== 2. 4x4 PLL Parity (5 cases) =====
  {
    presetKey: '4x4-parity-pll-opp',
    code: 'PLL-Opp',
    name: '四阶 PLL 特殊 · 对棱互换 (必背)',
    desc: '顶层仅前后两组棱块互换，仅 6 步的超神公式，四阶出现概率 50%',
    group: '2.PLL 棱块特殊',
    imageSvg: generateNxnTopSvgFromAlg(4, 'MR2 U2 MR2 Uw2 MR2 MU2', {
      arrows: [
        [1, 13, true],
        [2, 14, true]
      ]
    }),
    formulas: [
      { content: 'MR2 U2 MR2 Uw2 MR2 MU2', hand: 'middle', remark: '四阶第一必背 6 步神公式！' },
      { content: 'MR2 U2 MR2 Uw2 MR2 Uw2 U2', hand: 'middle', remark: '不用 MU2 的 Uw2 替代指法' }
    ]
  },
  {
    presetKey: '4x4-parity-pll-adj',
    code: 'PLL-Adj',
    name: '四阶 PLL 特殊 · 邻棱互换',
    desc: '顶层仅前面与右侧两组相邻棱块互换，R\' U R U\' 衔接对棱特殊一步到位',
    group: '2.PLL 棱块特殊',
    imageSvg: generateNxnTopSvgFromAlg(4, "R' U R U' MR2 U2 MR2 Uw2 MR2 MU2 U R' U' R", {
      arrows: [[14, 11, true]]
    }),
    formulas: [
      {
        content: "R' U R U' MR2 U2 MR2 Uw2 MR2 MU2 U R' U' R",
        hand: 'middle',
        remark: 'Setup + 对棱特殊 + 还原 Setup，零额外记忆'
      }
    ]
  },
  {
    presetKey: '4x4-parity-pll-adj-corners',
    code: 'PLL-AdjC',
    name: '四阶 PLL 特殊 · 仅两邻角互换',
    desc: '顶层仅右侧两相邻角块互换（棱块全对），T-Perm 接对棱特殊直接复原',
    group: '2.PLL 棱块特殊',
    imageSvg: generateNxnTopSvgFromAlg(
      4,
      "R U R' U' R' F R2 U' R' U' R U R' F' U MR2 U2 MR2 Uw2 MR2 MU2 U'",
      {
        arrows: [[3, 15, true]]
      }
    ),
    formulas: [
      {
        content: "R U R' U' R' F R2 U' R' U' R U R' F' U MR2 U2 MR2 Uw2 MR2 MU2 U'",
        hand: 'middle',
        remark: 'T-Perm 抵消对棱换 = 纯两邻角互换'
      }
    ]
  },
  {
    presetKey: '4x4-parity-pll-diag-corners',
    code: 'PLL-DiagC',
    name: '四阶 PLL 特殊 · 仅两对角互换',
    desc: '顶层仅斜对角两角块互换（四棱全对），对棱特殊 + Y-Perm 组合解决',
    group: '2.PLL 棱块特殊',
    imageSvg: generateNxnTopSvgFromAlg(
      4,
      "MR2 U2 MR2 Uw2 MR2 MU2 U R' U R U' R' F' U' F R U R' F R' F' R U' R U'",
      {
        arrows: [[0, 15, true]]
      }
    ),
    formulas: [
      {
        content: "MR2 U2 MR2 Uw2 MR2 MU2 U R' U R U' R' F' U' F R U R' F R' F' R U' R U'",
        hand: 'middle',
        remark: '对棱特殊抵消 Nb-Perm 对棱 = 纯斜对角两角互换'
      },
      {
        content: "F R U' R' U' R U R' F' R U R' U' R' F R F' U2 R' U R U' MR2 U2 MR2 Uw2 MR2 MU2 U R' U' R U2",
        hand: 'middle',
        remark: '记忆最简版：Y-Perm + 邻棱特殊抵消双邻棱'
      }
    ]
  },
  {
    presetKey: '4x4-parity-pll-opp-h',
    code: 'PLL-Opp2',
    name: '四阶 PLL 特殊 · 仅左右对棱互换',
    desc: '直接对左右两侧（UL 与 UR）进行对棱互换，省去 U 调整',
    group: '2.PLL 棱块特殊',
    imageSvg: generateNxnTopSvgFromAlg(4, "U MR2 U2 MR2 Uw2 MR2 MU2 U'", {
      arrows: [
        [4, 7, true],
        [8, 11, true]
      ]
    }),
    formulas: [
      {
        content: "U MR2 U2 MR2 Uw2 MR2 MU2 U'",
        hand: 'middle',
        remark: 'U + 对棱特殊 + U\'，直接换左右棱'
      }
    ]
  }
]

const CUBE_4X4_MODULES: PresetModuleSeed[] = [
  {
    key: 'REDUX4',
    name: '降阶法 / Yau 核心',
    desc: '四阶主流降阶与 Yau 速拧核心技巧：最后两中心合并、3-2-3 与最后两组棱 L2E（10 态）',
    color: '#0D9488',
    iconSvg: generateModuleIconSvg('REDUX4'),
    groups: [...REDUX4_GROUPS],
    states: REDUX4_STATES
  },
  {
    key: 'PARITY4',
    name: '四阶特殊情况 (Parity)',
    desc: '四阶独有高频奇偶特殊情况全集：OLL 单翻棱 + PLL 对棱/邻棱/纯双角互换（8 态）',
    color: '#DC2626',
    iconSvg: generateModuleIconSvg('PARITY4'),
    groups: [...PARITY4_GROUPS],
    states: PARITY4_STATES
  }
]

export const CUBE_4X4_PRESET: PresetPackDefinition = {
  id: 'cube-4x4-community',
  version: CUBE_4X4_PRESET_VERSION,
  cubeMode: '4x4',
  modules: CUBE_4X4_MODULES
}
