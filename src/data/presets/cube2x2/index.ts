import type { PresetModuleSeed, PresetPackDefinition, PresetStateSeed } from '@/types/domain'
import {
  generateModuleIconSvg,
  generateNxnIsoSvgFromAlg,
  generateNxnTopSvgFromAlg
} from '@/core/cfopSvgGenerator'

export const CUBE_2X2_PRESET_VERSION = '1.0.0'

export const ORTEGA_GROUPS = ['1.顶层翻色 (OLL)', '2.上下层归位 (PBL)'] as const
export const CLL_GROUPS = ['1.翻角一步 (Sune/AS)', '2.对称态 (H/Pi)', '3.双角态 (T/U/L)'] as const

const ORTEGA_STATES: PresetStateSeed[] = [
  // ===== 1. Ortega OLL (7 cases) =====
  {
    presetKey: '2x2-ortega-oll-sune',
    code: 'OLL-Sune',
    name: 'Ortega OLL · 小鱼 1 (Sune)',
    desc: '顶面仅左前 1 块黄色，右前角黄色朝前，二阶最高频翻色公式',
    group: '1.顶层翻色 (OLL)',
    imageSvg: generateNxnTopSvgFromAlg(2, "R U R' U R U2 R'", { ollOnly: true }),
    formulas: [
      { content: "R U R' U R U2 R'", hand: 'middle', remark: '标准顺手 Sune，7 步必背' }
    ]
  },
  {
    presetKey: '2x2-ortega-oll-antisune',
    code: 'OLL-AS',
    name: 'Ortega OLL · 小鱼 2 (Anti-Sune)',
    desc: '顶面仅右后 1 块黄色，右前角黄色朝右，Sune 逆向手法',
    group: '1.顶层翻色 (OLL)',
    imageSvg: generateNxnTopSvgFromAlg(2, "R U2 R' U' R U' R'", { ollOnly: true }),
    formulas: [
      { content: "R U2 R' U' R U' R'", hand: 'middle', remark: '右手标准 Anti-Sune' },
      { content: "L' U' L U' L' U2 L", hand: 'middle', remark: '左手镜像备选' }
    ]
  },
  {
    presetKey: '2x2-ortega-oll-h',
    code: 'OLL-H',
    name: 'Ortega OLL · 双车灯 (H)',
    desc: '顶面 0 块黄色，前后两侧各有一对黄色车灯，5 步秒杀',
    group: '1.顶层翻色 (OLL)',
    imageSvg: generateNxnTopSvgFromAlg(2, 'R2 U2 R U2 R2', { ollOnly: true }),
    formulas: [
      { content: 'R2 U2 R U2 R2', hand: 'middle', remark: '二阶神技：仅 5 步纯 RU 完成翻色' }
    ]
  },
  {
    presetKey: '2x2-ortega-oll-pi',
    code: 'OLL-Pi',
    name: 'Ortega OLL · 单侧灯 (Pi)',
    desc: '顶面 0 块黄色，左侧一对车灯、右侧前后各 1 块黄色',
    group: '1.顶层翻色 (OLL)',
    imageSvg: generateNxnTopSvgFromAlg(2, "F (R U R' U')2 F'", { ollOnly: true }),
    formulas: [
      { content: "F (R U R' U')2 F'", hand: 'middle', remark: 'F + 两次上勾下回 + F\'，顺滑连贯' },
      { content: "R U2 R2 U' R2 U' R2 U2 R", hand: 'middle', remark: '纯 RU 速拧版 (Bruno)' }
    ]
  },
  {
    presetKey: '2x2-ortega-oll-t',
    code: 'OLL-T',
    name: 'Ortega OLL · T 型双黄 (T)',
    desc: '顶面右侧 2 块黄色相邻，左侧两角黄色分别朝前和朝后',
    group: '1.顶层翻色 (OLL)',
    imageSvg: generateNxnTopSvgFromAlg(2, "R U R' U' R' F R F'", { ollOnly: true }),
    formulas: [
      { content: "R U R' U' R' F R F'", hand: 'middle', remark: 'Sexy + Sledgehammer，极速 8 步' }
    ]
  },
  {
    presetKey: '2x2-ortega-oll-u',
    code: 'OLL-U',
    name: 'Ortega OLL · U 型车灯 (U)',
    desc: '顶面后侧 2 块黄色相邻，前侧两角黄色组成车灯朝前',
    group: '1.顶层翻色 (OLL)',
    imageSvg: generateNxnTopSvgFromAlg(2, "F R U R' U' F'", { ollOnly: true }),
    formulas: [
      { content: "F R U R' U' F'", hand: 'middle', remark: '仅 6 步 FRURUF，极易上手' }
    ]
  },
  {
    presetKey: '2x2-ortega-oll-l',
    code: 'OLL-L',
    name: 'Ortega OLL · 斜对角 (L)',
    desc: '顶面 2 块黄色呈斜对角分布，前右与后左朝向侧面',
    group: '1.顶层翻色 (OLL)',
    imageSvg: generateNxnTopSvgFromAlg(2, "F R' F' R U R U' R'", { ollOnly: true }),
    formulas: [
      { content: "F R' F' R U R U' R'", hand: 'middle', remark: '反向 Sledge + 逆 Sexy，8 步流畅' }
    ]
  },

  // ===== 2. Ortega PBL (5 cases) =====
  {
    presetKey: '2x2-ortega-pbl-adj',
    code: 'PBL-Adj',
    name: 'Ortega PBL · 仅顶邻角交换 (T)',
    desc: '底层已完整，顶层左侧有同色条，右侧两角互换',
    group: '2.上下层归位 (PBL)',
    imageSvg: generateNxnTopSvgFromAlg(2, "R U R' U' R' F R2 U' R' U' R U R' F'", {
      arrows: [[1, 3, true]]
    }),
    formulas: [
      { content: "R U R' U' R' F R2 U' R' U' R U R' F'", hand: 'middle', remark: '经典 T-Perm，与三阶无缝通用' },
      { content: "R U R' F' R U R' U' R' F R2 U' R'", hand: 'middle', remark: 'Jb-Perm 少 1 步速拧备选' }
    ]
  },
  {
    presetKey: '2x2-ortega-pbl-diag',
    code: 'PBL-Diag',
    name: 'Ortega PBL · 仅顶对角交换 (Y)',
    desc: '底层已完整，顶层无同色条，需对角两角互换',
    group: '2.上下层归位 (PBL)',
    imageSvg: generateNxnTopSvgFromAlg(2, "F R U' R' U' R U R' F' R U R' U' R' F R F'", {
      arrows: [[0, 3, true]]
    }),
    formulas: [
      { content: "F R U' R' U' R U R' F' R U R' U' R' F R F'", hand: 'middle', remark: '经典 Y-Perm，二阶去掉尾步更干脆' },
      { content: "R U' R' U' F2 U' R U R' D R2", hand: 'middle', remark: '短步进阶速拧版' }
    ]
  },
  {
    presetKey: '2x2-ortega-pbl-adj-adj',
    code: 'PBL-AA',
    name: 'Ortega PBL · 上下均邻角交换',
    desc: '顶层与底层各有一对同色条，双同色条均置于前方直接归位',
    group: '2.上下层归位 (PBL)',
    imageSvg: generateNxnIsoSvgFromAlg(2, "R2 U' B2 U2 R2 U' R2"),
    formulas: [
      { content: "R2 U' B2 U2 R2 U' R2", hand: 'middle', remark: '双条放前方，7 步经典 Ortega 核心公式' }
    ]
  },
  {
    presetKey: '2x2-ortega-pbl-adj-diag',
    code: 'PBL-AD',
    name: 'Ortega PBL · 顶邻角 + 底对角',
    desc: '顶层有一对同色条（置于后方），底层无同色条需对角交换',
    group: '2.上下层归位 (PBL)',
    imageSvg: generateNxnIsoSvgFromAlg(2, "R U' R F2 R' U R'"),
    formulas: [
      { content: "R U' R F2 R' U R'", hand: 'middle', remark: '顶条放后方，7 步极速双层同步归位' }
    ]
  },
  {
    presetKey: '2x2-ortega-pbl-diag-diag',
    code: 'PBL-DD',
    name: 'Ortega PBL · 上下均对角交换',
    desc: '顶层与底层均无同色条，3 步公式瞬间复原全魔方',
    group: '2.上下层归位 (PBL)',
    imageSvg: generateNxnIsoSvgFromAlg(2, 'R2 F2 R2'),
    formulas: [
      { content: 'R2 F2 R2', hand: 'middle', remark: '全二阶最快 PBL，仅 3 步！' }
    ]
  }
]

const CLL_STATES: PresetStateSeed[] = [
  // ===== 1. Sune / Anti-Sune (4 cases) =====
  {
    presetKey: '2x2-cll-sune-1',
    code: 'CLL-S1',
    name: 'CLL Sune · 顺手基础态',
    desc: '底层完整，顶层小鱼 1 形态，7 步一步完成顶层翻色与归位',
    group: '1.翻角一步 (Sune/AS)',
    imageSvg: generateNxnTopSvgFromAlg(2, "R U R' U R U2 R'"),
    formulas: [{ content: "R U R' U R U2 R'", hand: 'middle', remark: '标准 Sune CLL' }]
  },
  {
    presetKey: '2x2-cll-sune-2',
    code: 'CLL-S2',
    name: 'CLL Sune · 左手对角换',
    desc: '底层完整，小鱼 1 形态配合左前角对换，8 步连贯无换手',
    group: '1.翻角一步 (Sune/AS)',
    imageSvg: generateNxnTopSvgFromAlg(2, "L' U2 L U2 L F' L' F"),
    formulas: [{ content: "L' U2 L U2 L F' L' F", hand: 'middle', remark: '左手高频 CLL 精选' }]
  },
  {
    presetKey: '2x2-cll-as-1',
    code: 'CLL-AS1',
    name: 'CLL Anti-Sune · 顺手基础态',
    desc: '底层完整，顶层小鱼 2 形态，7 步一步直达复原',
    group: '1.翻角一步 (Sune/AS)',
    imageSvg: generateNxnTopSvgFromAlg(2, "R U2 R' U' R U' R'"),
    formulas: [{ content: "R U2 R' U' R U' R'", hand: 'middle', remark: '标准 Anti-Sune CLL' }]
  },
  {
    presetKey: '2x2-cll-as-2',
    code: 'CLL-AS2',
    name: 'CLL Anti-Sune · 右手对角换',
    desc: '底层完整，小鱼 2 镜像形态，8 步右手高频连贯公式',
    group: '1.翻角一步 (Sune/AS)',
    imageSvg: generateNxnTopSvgFromAlg(2, "R U2 R' U2 R' F R F'"),
    formulas: [{ content: "R U2 R' U2 R' F R F'", hand: 'middle', remark: '右手高频 CLL，极易记' }]
  },

  // ===== 2. H / Pi (4 cases) =====
  {
    presetKey: '2x2-cll-h-1',
    code: 'CLL-H1',
    name: 'CLL H · 双同色条 (5 步)',
    desc: '顶面 0 黄双车灯，侧面呈现两组相邻同色条，5 步极速复原',
    group: '2.对称态 (H/Pi)',
    imageSvg: generateNxnTopSvgFromAlg(2, 'R2 U2 R U2 R2'),
    formulas: [{ content: 'R2 U2 R U2 R2', hand: 'middle', remark: '二阶最快 CLL 之一，5 步纯 RU' }]
  },
  {
    presetKey: '2x2-cll-h-2',
    code: 'CLL-H2',
    name: 'CLL H · 纵列对色态',
    desc: '顶面 0 黄双车灯，F + 3 次 Sexy + F\' 稳定一步复原',
    group: '2.对称态 (H/Pi)',
    imageSvg: generateNxnTopSvgFromAlg(2, "F (R U R' U')3 F'"),
    formulas: [{ content: "F (R U R' U')3 F'", hand: 'middle', remark: '三连上勾下回，零记忆成本' }]
  },
  {
    presetKey: '2x2-cll-pi-1',
    code: 'CLL-Pi1',
    name: 'CLL Pi · 双 Sexy 态',
    desc: '顶面 0 黄单侧车灯，F + 2 次 Sexy + F\' 一步完成翻角归位',
    group: '2.对称态 (H/Pi)',
    imageSvg: generateNxnTopSvgFromAlg(2, "F (R U R' U')2 F'"),
    formulas: [{ content: "F (R U R' U')2 F'", hand: 'middle', remark: '高频必背 Pi 态' }]
  },
  {
    presetKey: '2x2-cll-pi-2',
    code: 'CLL-Pi2',
    name: 'CLL Pi · Bruno 纯 RU 态',
    desc: '顶面 0 黄单侧车灯，纯 RU 9 步速拧爆发公式',
    group: '2.对称态 (H/Pi)',
    imageSvg: generateNxnTopSvgFromAlg(2, "R U2 R2 U' R2 U' R2 U2 R"),
    formulas: [{ content: "R U2 R2 U' R2 U' R2 U2 R", hand: 'middle', remark: '经典 Bruno，TPS 上限极高' }]
  },

  // ===== 3. T / U / L (4 cases) =====
  {
    presetKey: '2x2-cll-t-1',
    code: 'CLL-T1',
    name: 'CLL T · 变色龙右手态',
    desc: '顶面右侧两黄，Sexy + Sledge 8 步一步复原',
    group: '3.双角态 (T/U/L)',
    imageSvg: generateNxnTopSvgFromAlg(2, "R U R' U' R' F R F'"),
    formulas: [{ content: "R U R' U' R' F R F'", hand: 'middle', remark: '右手 8 步经典 CLL' }]
  },
  {
    presetKey: '2x2-cll-t-2',
    code: 'CLL-T2',
    name: 'CLL T · 变色龙左手态',
    desc: '顶面左侧两黄，左手对称 8 步一步复原',
    group: '3.双角态 (T/U/L)',
    imageSvg: generateNxnTopSvgFromAlg(2, "L' U' L U L F' L' F"),
    formulas: [{ content: "L' U' L U L F' L' F", hand: 'middle', remark: '左手镜像 8 步 CLL' }]
  },
  {
    presetKey: '2x2-cll-u-1',
    code: 'CLL-U1',
    name: 'CLL U · 6 步极速车灯',
    desc: '顶面后侧两黄、前侧黄车灯，6 步 FRURUF 直接收官',
    group: '3.双角态 (T/U/L)',
    imageSvg: generateNxnTopSvgFromAlg(2, "F R U R' U' F'"),
    formulas: [{ content: "F R U R' U' F'", hand: 'middle', remark: '6 步最顺手 U-CLL' }]
  },
  {
    presetKey: '2x2-cll-l-1',
    code: 'CLL-L1',
    name: 'CLL L · 领结斜角态',
    desc: '顶面斜对角两黄，8 步反 Sledge + 逆 Sexy 一步复原',
    group: '3.双角态 (T/U/L)',
    imageSvg: generateNxnTopSvgFromAlg(2, "F R' F' R U R U' R'"),
    formulas: [{ content: "F R' F' R U R U' R'", hand: 'middle', remark: '8 步经典 L-CLL' }]
  }
]

const CUBE_2X2_MODULES: PresetModuleSeed[] = [
  {
    key: 'ORTEGA',
    name: 'Ortega 面先法',
    desc: '二阶最热门速拧入门与 sub-4 体系：一面 → 顶面 OLL (7 态) → 上下同归 PBL (5 态)',
    color: '#0D9488',
    iconSvg: generateModuleIconSvg('ORTEGA'),
    groups: [...ORTEGA_GROUPS],
    states: ORTEGA_STATES
  },
  {
    key: 'CLL',
    name: 'CLL 精选',
    desc: '二阶进阶一步顶层公式：底层完整后一步同时完成顶层翻色与归位（12 态高频精选）',
    color: '#2563EB',
    iconSvg: generateModuleIconSvg('CLL'),
    groups: [...CLL_GROUPS],
    states: CLL_STATES
  }
]

export const CUBE_2X2_PRESET: PresetPackDefinition = {
  id: 'cube-2x2-community',
  version: CUBE_2X2_PRESET_VERSION,
  cubeMode: '2x2',
  modules: CUBE_2X2_MODULES
}
