import type { PresetStateSeed } from '@/types/domain'
import {
  generateF2lSvgFromAlg,
  generateOllSvgFromAlg,
  generatePllSvgFromAlg
} from '@/core/cfopSvgGenerator'

export const LBL_GROUPS = [
  '1.底层十字',
  '2.底层角块',
  '3.中层棱块',
  '4.顶层十字',
  '5.顶面翻黄',
  '6.顶层归角',
  '7.顶层归棱'
] as const

type LblGroup = (typeof LBL_GROUPS)[number]

interface RawLblCase {
  code: string
  name: string
  group: LblGroup
  desc: string
  diagram: 'f2l' | 'oll' | 'pll'
  arrows?: Array<[number, number, boolean?]>
  formulas: Array<{ content: string; hand?: 'top' | 'middle' | 'bottom' | ''; remark?: string }>
}

const RAW_LBL_CASES: RawLblCase[] = [
  // 1. 底层十字（Cross）
  {
    code: 'LBL-101',
    name: '底层十字 · 棱块原地翻转',
    group: '1.底层十字',
    desc: '白棱块已在顶层对准中心色但白色朝前，三步翻正归位到底层',
    diagram: 'f2l',
    formulas: [
      { content: "F R' D' R F2", hand: 'middle', remark: '经典官方底层十字翻棱（白中心朝下）' },
      { content: "F' U L' U' F2", hand: 'middle', remark: '顶层顺手转出再入底' }
    ]
  },
  {
    code: 'LBL-102',
    name: '底层十字 · 中层侧棱入底',
    group: '1.底层十字',
    desc: '目标白棱位于中层右前位置，直接提至顶层再归位',
    diagram: 'f2l',
    formulas: [
      { content: "R' F R F'", hand: 'middle', remark: '保持其他十字棱不乱的侧棱归底' }
    ]
  },

  // 2. 底层角块（第一层）
  {
    code: 'LBL-201',
    name: '底层角块 · 右手上勾下回（白朝右）',
    group: '2.底层角块',
    desc: '白角在顶层右前且白色朝右，最核心新手基本功口诀',
    diagram: 'f2l',
    formulas: [
      { content: "R U R' U'", hand: 'middle', remark: '新手第一核心口诀：上、勾、下、回（Sexy Move）' },
      { content: "R U R'", hand: 'middle', remark: '精简三步直接入槽' }
    ]
  },
  {
    code: 'LBL-202',
    name: '底层角块 · 右手反上勾（白朝前）',
    group: '2.底层角块',
    desc: '白角在顶层右前且白色朝前，一步顺手归入右前底角',
    diagram: 'f2l',
    formulas: [
      { content: "U R U' R'", hand: 'middle', remark: '口诀：勾、上、回、下（一气呵成）' },
      { content: "F' U' F", hand: 'middle', remark: '前侧三步免停顿版' }
    ]
  },
  {
    code: 'LBL-203',
    name: '底层角块 · 白色朝上（三遍上勾下回）',
    group: '2.底层角块',
    desc: '白角在顶层右前且白色朝上，连做三遍“上勾下回”自动归位',
    diagram: 'f2l',
    formulas: [
      { content: "(R U R' U')3", hand: 'middle', remark: '连做 3 次“上勾下回”，最容易记忆' },
      { content: "R U2 R' U' R U R'", hand: 'middle', remark: '进阶七步直入版' }
    ]
  },
  {
    code: 'LBL-204',
    name: '底层角块 · 左手对称上勾下回',
    group: '2.底层角块',
    desc: '白角在顶层左前且白色朝左，左手镜像口诀归位左前底角',
    diagram: 'f2l',
    formulas: [
      { content: "L' U' L U", hand: 'middle', remark: '左手口诀：左上、左勾、左下、左回' },
      { content: "U' L' U L", hand: 'middle', remark: '左角白朝前四步入槽' }
    ]
  },
  {
    code: 'LBL-205',
    name: '底层角块 · 底角色向错误弹出',
    group: '2.底层角块',
    desc: '白角已落入底槽但朝向不对（白朝右/前），连续上勾下回自动翻正',
    diagram: 'f2l',
    formulas: [
      { content: "(R U R' U')2", hand: 'middle', remark: '底角白朝右：做 2 次“上勾下回”翻正' },
      { content: "(R U R' U')4", hand: 'middle', remark: '底角白朝前：做 4 次“上勾下回”翻正' }
    ]
  },

  // 3. 中层棱块（第二层）
  {
    code: 'LBL-301',
    name: '中层棱块 · 顶棱向右入槽（远切回回）',
    group: '3.中层棱块',
    desc: '顶层棱块前色对准中心，目标在中层右侧（右前槽）',
    diagram: 'f2l',
    formulas: [
      { content: "U R U' R' U' F' U F", hand: 'middle', remark: '官方标准八步：远离右侧 → 右手入角 → 前侧补回' },
      { content: "U R U' R' y' R' U' R y", hand: 'middle', remark: '转体后纯右手版' }
    ]
  },
  {
    code: 'LBL-302',
    name: '中层棱块 · 顶棱向左入槽（镜像）',
    group: '3.中层棱块',
    desc: '顶层棱块前色对准中心，目标在中层左侧（左前槽）',
    diagram: 'f2l',
    formulas: [
      { content: "U' L' U L U F U' F'", hand: 'middle', remark: '官方标准八步：远离左侧 → 左手入角 → 前侧补回' }
    ]
  },
  {
    code: 'LBL-303',
    name: '中层棱块 · 槽内棱块原地翻转',
    group: '3.中层棱块',
    desc: '中层右前棱块位置正确但两色装反，一次性弹出再翻正归入',
    diagram: 'f2l',
    formulas: [
      { content: "R U' R' U2 F' U2 F U' F' U F", hand: 'middle', remark: '标准一步到位原地翻中棱（亦可连做两次向右入槽）' }
    ]
  },

  // 4. 顶层十字（架黄十字）
  {
    code: 'LBL-401',
    name: '顶层十字 · 一字架十字（经典六步法）',
    group: '4.顶层十字',
    desc: '顶面出现横向黄色“一字”，一次六步法直接架出顶面黄十字',
    diagram: 'oll',
    formulas: [
      { content: "F R U R' U' F'", hand: 'middle', remark: '最经典官方六步法：前顺 + 上勾下回 + 前逆' }
    ]
  },
  {
    code: 'LBL-402',
    name: '顶层十字 · 小拐弯（9点钟）架十字',
    group: '4.顶层十字',
    desc: '顶面黄色呈小拐弯（置于左上 9 点钟方向），一次到位架十字',
    diagram: 'oll',
    formulas: [
      { content: "f R U R' U' f'", hand: 'middle', remark: '宽层前两层六步法：一步直接成十字' },
      { content: "F R U R' U' R U R' U' F'", hand: 'middle', remark: '单层前顺 + 两遍上勾下回 + 前逆' }
    ]
  },
  {
    code: 'LBL-403',
    name: '顶层十字 · 中心单点架十字',
    group: '4.顶层十字',
    desc: '顶面仅中心为黄色，先做单层六步法变小拐弯，再做宽层六步法',
    diagram: 'oll',
    formulas: [
      { content: "F R U R' U' F' f R U R' U' f'", hand: 'middle', remark: '单层六步法 + 宽层六步法直接成十字' }
    ]
  },

  // 5. 顶面翻黄（小鱼公式）
  {
    code: 'LBL-501',
    name: '顶面翻黄 · 小鱼 1（右手正小鱼）',
    group: '5.顶面翻黄',
    desc: '顶面出现十字加左下角（鱼头朝左下、鱼尾右前黄块朝前），一次翻全黄',
    diagram: 'oll',
    formulas: [
      { content: "R U R' U R U2 R'", hand: 'middle', remark: '官方小鱼 1 口诀：上勾下、勾、上勾勾下' }
    ]
  },
  {
    code: 'LBL-502',
    name: '顶面翻黄 · 小鱼 2（反小鱼 / 左手小鱼）',
    group: '5.顶面翻黄',
    desc: '鱼头朝右前（或左上镜像），一次完成整个黄色顶面',
    diagram: 'oll',
    formulas: [
      { content: "R U2 R' U' R U' R'", hand: 'middle', remark: '右手反小鱼七步极顺手' },
      { content: "L' U' L U' L' U2 L", hand: 'middle', remark: '左手镜像小鱼 2' }
    ]
  },

  // 6. 顶层归角（寻眼归角）
  {
    code: 'LBL-601',
    name: '顶层归角 · 同色双眼归位（官方公式）',
    group: '6.顶层归角',
    desc: '找到侧面同色“大眼睛”放后面（或左侧），一次完成顶层四角归位',
    diagram: 'pll',
    arrows: [[2, 8], [8, 6], [6, 2]],
    formulas: [
      { content: "x R' U R' D2 R U' R' D2 R2 x'", hand: 'bottom', remark: '官方经典顶角三循环（同色双眼置于左后大块）' },
      { content: "R' F R' B2 R F' R' B2 R2", hand: 'middle', remark: '免整体转体版（同色双眼放后侧）' }
    ]
  },
  {
    code: 'LBL-602',
    name: '顶层归角 · 无双眼对角互换',
    group: '6.顶层归角',
    desc: '四面均无同色眼睛时，做一次对角换（或做两次 LBL-601）归正四角',
    diagram: 'pll',
    arrows: [[0, 8, true], [1, 3, true]],
    formulas: [
      { content: "F R U' R' U' R U R' F' R U R' U' R' F R F'", hand: 'middle', remark: '一步对角归位（兼容 CFOP Y-perm）' }
    ]
  },

  // 7. 顶层归棱（三棱换收尾）
  {
    code: 'LBL-701',
    name: '顶层归棱 · 逆时针三棱换（收尾）',
    group: '7.顶层归棱',
    desc: '已复原的完整面朝后，其余三棱逆时针循环归位',
    diagram: 'pll',
    arrows: [[7, 3], [3, 5], [5, 7]],
    formulas: [
      { content: "R U' R U R U R U' R' U' R2", hand: 'middle', remark: '官方纯 RU 顺手逆三棱（衔接 CFOP Ua）' },
      { content: "F2 U L R' F2 L' R U F2", hand: 'middle', remark: '经典层先法对称口诀版' }
    ]
  },
  {
    code: 'LBL-702',
    name: '顶层归棱 · 顺时针三棱换（收尾）',
    group: '7.顶层归棱',
    desc: '已复原的完整面朝后，其余三棱顺时针循环归位',
    diagram: 'pll',
    arrows: [[7, 5], [5, 3], [3, 7]],
    formulas: [
      { content: "R2 U R U R' U' R' U' R' U R'", hand: 'middle', remark: '官方纯 RU 顺手顺三棱（衔接 CFOP Ub）' },
      { content: "F2 U' L R' F2 L' R U' F2", hand: 'middle', remark: '经典层先法对称口诀版' }
    ]
  },
  {
    code: 'LBL-703',
    name: '顶层归棱 · 十字对棱互换（四面无完整条）',
    group: '7.顶层归棱',
    desc: '前后棱互换且左右棱互换，四面均呈中间异色形态',
    diagram: 'pll',
    arrows: [[1, 7, true], [3, 5, true]],
    formulas: [
      { content: "M2 U M2 U2 M2 U M2", hand: 'middle', remark: '超易记七步对棱互换（衔接 CFOP H-perm）' }
    ]
  },
  {
    code: 'LBL-704',
    name: '顶层归棱 · 邻棱两两互换',
    group: '7.顶层归棱',
    desc: '前右棱互换且后左棱互换，一步收尾复原全魔方',
    diagram: 'pll',
    arrows: [[1, 3, true], [5, 7, true]],
    formulas: [
      { content: "M2 U M2 U M' U2 M2 U2 M'", hand: 'middle', remark: '中层 M 与顶层 U 交替收尾（衔接 CFOP Z-perm）' }
    ]
  }
]

export const CFOP_LBL_STATES: PresetStateSeed[] = RAW_LBL_CASES.map((item) => {
  const primary = item.formulas[0].content
  const imageSvg =
    item.diagram === 'oll'
      ? generateOllSvgFromAlg(primary)
      : item.diagram === 'pll'
        ? generatePllSvgFromAlg(primary, item.arrows ?? [])
        : generateF2lSvgFromAlg(primary)

  return {
    presetKey: `cfop3x3:${item.code}`,
    code: item.code,
    name: item.name,
    desc: item.desc,
    group: item.group,
    imageSvg,
    formulas: item.formulas
  }
})
