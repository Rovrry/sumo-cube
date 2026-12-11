import type { PresetStateSeed } from '@/types/domain'
import {
  generateCrossOnTopSvgFromAlg,
  generateDaisySvgFromAlg,
  generateOllSvgFromAlg,
  generatePllSvgFromAlg,
  generateStagedIsoSvgFromAlg,
  generateStagedTopSvgFromAlg
} from '@/core/cfopSvgGenerator'
import { resolveStageMaskForCase } from '@/core/cubeStageMask'

export const LBL_GROUPS = [
  '1.底面十字',
  '2.底层四角',
  '3.中层四棱',
  '4.顶层棱翻色',
  '5.顶层角翻色',
  '6.顶层角归位',
  '7.顶层棱归位'
] as const

/** Maps legacy v1.0–v1.4 LBL group names to the clearer color-neutral 7-step names in v1.5+ */
export const LBL_LEGACY_GROUP_RENAMES: Record<string, (typeof LBL_GROUPS)[number]> = {
  '1.底层十字': '1.底面十字',
  '2.底层角块': '2.底层四角',
  '3.中层棱块': '3.中层四棱',
  '4.顶层十字': '4.顶层棱翻色',
  '5.顶面翻黄': '5.顶层角翻色',
  '6.顶层归角': '6.顶层角归位',
  '7.顶层归棱': '7.顶层棱归位'
}

type LblGroup = (typeof LBL_GROUPS)[number]

interface RawLblCase {
  code: string
  name: string
  group: LblGroup
  desc: string
  diagram: 'crossTop' | 'daisy' | 'f2l' | 'oll' | 'pll'
  arrows?: Array<[number, number, boolean?]>
  formulas: Array<{ content: string; hand?: 'top' | 'middle' | 'bottom' | ''; remark?: string }>
}

const RAW_LBL_CASES: RawLblCase[] = [
  // =========================================================================
  // 1. 底面十字（新手拼十字视角：底色朝上直视观察，拼齐后翻到底部 z2；兼顾小花法）
  // =========================================================================
  {
    code: 'LBL-101',
    name: '底面十字 · 中层侧棱上顶（底色朝上）',
    group: '1.底面十字',
    desc: '把目标白面朝上拼十字：中层右前白棱白朝前，先让位 U\' 再 R 拉上顶面并 U 复位（不破坏其余 3 条十字棱）',
    diagram: 'crossTop',
    formulas: [
      { content: "U' R U", hand: 'middle', remark: '底色朝上视角：让位 → 上提 → 复位，保护另外 3 条十字棱不乱' },
      { content: "U L' U'", hand: 'middle', remark: '左侧对称版本（目标棱在中层左前）' }
    ]
  },
  {
    code: 'LBL-102',
    name: '底面十字 · 顶棱翻反原位翻正（底色朝上）',
    group: '1.底面十字',
    desc: '白面朝上时，前上白棱位置已对准中心但白色朝前翻反，4 步翻正归位且其余 3 条十字棱保持不变',
    diagram: 'crossTop',
    formulas: [
      { content: "F U' R U", hand: 'middle', remark: '经典 4 步顶视翻棱：前顺拨到中层 → 让位上提 → 复位' },
      { content: "F' U L' U'", hand: 'middle', remark: '左手对称 4 步翻棱版' }
    ]
  },
  {
    code: 'LBL-103',
    name: '底面十字 · 底部白棱提至顶面（底色朝上）',
    group: '1.底面十字',
    desc: '白面朝上时，目标白棱落在最底前侧：白色朝前用 4 步翻正上顶；白色朝下直接转 F2 一步上顶',
    diagram: 'crossTop',
    formulas: [
      { content: "F' U' R U", hand: 'middle', remark: '底前棱白朝前：4 步翻正拉上顶面十字（其余 3 棱不乱）' },
      { content: 'F2', hand: 'middle', remark: '底前棱白朝下：直接转 180°（F2）一步到位上顶' }
    ]
  },
  {
    code: 'LBL-104',
    name: '底面十字 · 相邻十字棱错位互换（底色朝上）',
    group: '1.底面十字',
    desc: '顶面白色十字已拼出，但前、右两条棱与侧面中心色对反，5 步直接互换；四棱全对齐后整体翻到底部（z2）进入第 2 步',
    diagram: 'crossTop',
    formulas: [
      { content: "R' U' R U R'", hand: 'middle', remark: '纯右手 5 步互换相邻两条十字棱，拼完记得把白十字翻到最底层' },
      { content: "F2 D R2 D' F2", hand: 'middle', remark: '直观下放对调版（把前右两棱放到底层交换再翻回）' }
    ]
  },
  {
    code: 'LBL-105',
    name: '底面十字 · 小花法对齐转底（全程免翻魔方）',
    group: '1.底面十字',
    desc: '零基础小花法：黄心朝上先把 4 个白棱凑成四瓣小花，转动顶层让白瓣侧色对准前面中心色后做 F2 落入底层十字',
    diagram: 'daisy',
    formulas: [
      { content: 'F2', hand: 'middle', remark: '四瓣小花逐一对准侧面中心色并转 F2 落底，天然完成白底十字、无缝衔接第 2 步' }
    ]
  },

  // =========================================================================
  // 2. 底层四角（此时底面十字放在最底层，用上勾下回归位 4 个底角）
  // =========================================================================
  {
    code: 'LBL-201',
    name: '底层四角 · 右手上勾下回（白朝右）',
    group: '2.底层四角',
    desc: '白十字朝下，白角在顶层右前且白色朝右，最核心新手基本功口诀一步归位右前底角',
    diagram: 'f2l',
    formulas: [
      { content: "R U R' U'", hand: 'middle', remark: '新手第一核心口诀：上、勾、下、回（Sexy Move）' },
      { content: "R U R'", hand: 'middle', remark: '精简三步直接入底角' }
    ]
  },
  {
    code: 'LBL-202',
    name: '底层四角 · 右手勾上回下（白朝前）',
    group: '2.底层四角',
    desc: '白角在顶层右前且白色朝前，一步顺手归入右前底角',
    diagram: 'f2l',
    formulas: [
      { content: "U R U' R'", hand: 'middle', remark: '口诀：勾、上、回、下（一气呵成）' },
      { content: "F' U' F", hand: 'middle', remark: '前侧三步免停顿版' }
    ]
  },
  {
    code: 'LBL-203',
    name: '底层四角 · 白色朝上（三遍上勾下回）',
    group: '2.底层四角',
    desc: '白角在顶层右前且白色朝上，连做三遍“上勾下回”自动归位，无需背新公式',
    diagram: 'f2l',
    formulas: [
      { content: "(R U R' U')3", hand: 'middle', remark: '连做 3 次“上勾下回”，零负担最易记' },
      { content: "R U2 R' U' R U R'", hand: 'middle', remark: '进阶七步直入版' }
    ]
  },
  {
    code: 'LBL-204',
    name: '底层四角 · 左手镜像上勾下回（左前槽）',
    group: '2.底层四角',
    desc: '白角在顶层左前且白色朝左，左手镜像口诀归位左前底角',
    diagram: 'f2l',
    formulas: [
      { content: "L' U' L U", hand: 'middle', remark: '左手口诀：左上、左勾、左下、左回' },
      { content: "U' L' U L", hand: 'middle', remark: '左角白朝前四步入槽' }
    ]
  },
  {
    code: 'LBL-205',
    name: '底层四角 · 底角已在槽内但翻反',
    group: '2.底层四角',
    desc: '白角已落入右前底槽但朝向不对（白朝右或朝前），连续做上勾下回自动弹出并翻正',
    diagram: 'f2l',
    formulas: [
      { content: "(R U R' U')2", hand: 'middle', remark: '底角白朝右：连做 2 遍“上勾下回”原地翻正' },
      { content: "(R U R' U')4", hand: 'middle', remark: '底角白朝前：连做 4 遍“上勾下回”原地翻正' }
    ]
  },

  // =========================================================================
  // 3. 中层四棱（还原第二层 4 个中层棱块）
  // =========================================================================
  {
    code: 'LBL-301',
    name: '中层四棱 · 顶棱向右入槽（远切回回）',
    group: '3.中层四棱',
    desc: '顶层不含黄色的棱块前色对准中心，目标在中层右侧（右前槽），八步顺手入槽',
    diagram: 'f2l',
    formulas: [
      { content: "U R U' R' U' F' U F", hand: 'middle', remark: '经典八步：远离目标槽 → 右手提角 → 前侧补回底角' },
      { content: "U R U' R' y' R' U' R y", hand: 'middle', remark: '转体后纯右手顺手版' }
    ]
  },
  {
    code: 'LBL-302',
    name: '中层四棱 · 顶棱向左入槽（左镜像）',
    group: '3.中层四棱',
    desc: '顶层不含黄色的棱块前色对准中心，目标在中层左侧（左前槽），与向右入槽完全左右对称',
    diagram: 'f2l',
    formulas: [
      { content: "U' L' U L U F U' F'", hand: 'middle', remark: '经典八步左镜像：远离左侧 → 左手提角 → 前侧补回底角' }
    ]
  },
  {
    code: 'LBL-303',
    name: '中层四棱 · 槽内棱块装反弹出翻正',
    group: '3.中层四棱',
    desc: '中层右前棱块位置对但两色装反（或被其他棱占用），可一步翻正，新手也可直接做一遍 LBL-301 顶出后再重新归位',
    diagram: 'f2l',
    formulas: [
      { content: "R U' R' U2 F' U2 F U' F' U F", hand: 'middle', remark: '一步到位原地翻中棱（新手不想记可先做一遍 LBL-301 把错棱顶回顶层）' }
    ]
  },

  // =========================================================================
  // 4. 顶层棱翻色（架顶层十字：点 → 9点小拐弯 → 横一字 → 顶面十字）
  // =========================================================================
  {
    code: 'LBL-401',
    name: '顶层棱翻色 · 横向“一字”架十字',
    group: '4.顶层棱翻色',
    desc: '顶面出现横向黄色“一字”，做一次经典六步法（前顺 + 上勾下回 + 前逆）直接架出顶层十字',
    diagram: 'oll',
    formulas: [
      { content: "F R U R' U' F'", hand: 'middle', remark: '核心必背六步法：F + (R U R\' U\') + F\'，仅记这一条即可解决全部第 4 步' }
    ]
  },
  {
    code: 'LBL-402',
    name: '顶层棱翻色 · “9点钟小拐弯”架十字',
    group: '4.顶层棱翻色',
    desc: '顶面黄色呈小拐弯（摆在左上 9 点钟位置），前顺 + 连做两遍上勾下回 + 前逆即可一步成十字',
    diagram: 'oll',
    formulas: [
      { content: "F R U R' U' R U R' U' F'", hand: 'middle', remark: '新手免背新公式：F + 两遍上勾下回 + F\'（或连做两遍 LBL-401）' },
      { content: "f R U R' U' f'", hand: 'middle', remark: '进阶宽层六步法：前两层一起转，一步直接出十字' }
    ]
  },
  {
    code: 'LBL-403',
    name: '顶层棱翻色 · 中心单点架十字',
    group: '4.顶层棱翻色',
    desc: '顶面四条棱均未翻正（仅中心为黄色），先做一次六步法变小拐弯，摆到 9 点钟再做一次即出顶层十字',
    diagram: 'oll',
    formulas: [
      { content: "F R U R' U' F' U2 F R U R' U' R U R' U' F'", hand: 'middle', remark: '纯六步法两段串联，零额外记忆负担' },
      { content: "F R U R' U' F' f R U R' U' f'", hand: 'middle', remark: '进阶短版：单层六步 + 宽层六步' }
    ]
  },

  // =========================================================================
  // 5. 顶层角翻色（全部 7 种十字后形态：仅用小鱼 1 / 小鱼 2 全覆盖 + 一步进阶）
  // =========================================================================
  {
    code: 'LBL-501',
    name: '顶层角翻色 · 小鱼 1（右手正小鱼）',
    group: '5.顶层角翻色',
    desc: '顶面十字加左下 1 个黄角（鱼头朝左下、右前角黄色朝前），做一次小鱼 1 立即翻全顶面',
    diagram: 'oll',
    formulas: [
      { content: "R U R' U R U2 R'", hand: 'middle', remark: '核心必背小鱼 1 口诀：上勾下、勾、上勾勾下（第 5 步基石公式）' }
    ]
  },
  {
    code: 'LBL-502',
    name: '顶层角翻色 · 小鱼 2（反小鱼 / 左手小鱼）',
    group: '5.顶层角翻色',
    desc: '顶面十字加右上 1 个黄角（鱼头朝右上，与小鱼 1 互逆），7 步一步翻全顶面',
    diagram: 'oll',
    formulas: [
      { content: "R U2 R' U' R U' R'", hand: 'middle', remark: '右手反小鱼 7 步极顺手（也可改用左手镜像版）' },
      { content: "L' U' L U' L' U2 L", hand: 'middle', remark: '左手镜像小鱼 2（鱼头朝右下时左手顺手做）' }
    ]
  },
  {
    code: 'LBL-503',
    name: '顶层角翻色 · 十字双侧眼（对称十字）',
    group: '5.顶层角翻色',
    desc: '顶面只有纯十字，左右两侧各有 2 个黄色对称大眼睛；免背新公式，连做两遍小鱼 1 直接翻全顶面',
    diagram: 'oll',
    formulas: [
      { content: "(R U R' U R U2 R')2", hand: 'middle', remark: '新手免背新公式：左右双侧眼摆好，连续做 2 遍小鱼 1 直接全黄' },
      { content: "R U2 R' U' R U R' U' R U' R'", hand: 'middle', remark: '进阶 11 步一步到位版（衔接 CFOP OLL-21）' }
    ]
  },
  {
    code: 'LBL-504',
    name: '顶层角翻色 · 十字单侧眼（车头灯）',
    group: '5.顶层角翻色',
    desc: '顶面只有纯十字，左侧有 2 个黄色大眼睛、前后各 1 个黄点；免背新公式，小鱼 1 + U\' + 小鱼 1 两步翻全顶面',
    diagram: 'oll',
    formulas: [
      { content: "R U R' U R U2 R' U' R U R' U R U2 R'", hand: 'middle', remark: '新手免背新公式：左侧大眼做小鱼 1 变出正小鱼 → U\' 摆正 → 再做小鱼 1' },
      { content: "R U2 R2 U' R2 U' R2 U2 R", hand: 'middle', remark: '进阶纯 RU 一步到位版（衔接 CFOP OLL-22）' }
    ]
  },
  {
    code: 'LBL-505',
    name: '顶层角翻色 · 坦克双头灯（后二角已正）',
    group: '5.顶层角翻色',
    desc: '顶面后侧两角已黄、前侧两角黄色同时朝前（双头灯）；免背新公式，小鱼 1 + U + 小鱼 2 翻全顶面',
    diagram: 'oll',
    formulas: [
      { content: "R U R' U R U2 R' U R U2 R' U' R U' R'", hand: 'middle', remark: '新手免背新公式：双头灯朝前，小鱼 1 → U → 小鱼 2' },
      { content: "R2 D R' U2 R D' R' U2 R'", hand: 'middle', remark: '进阶 9 步一步到位版（衔接 CFOP OLL-23）' }
    ]
  },
  {
    code: 'LBL-506',
    name: '顶层角翻色 · 小人侧头灯（右二角已正）',
    group: '5.顶层角翻色',
    desc: '顶面右侧两角已黄，左侧两角黄色分别朝前、朝后分向；免背新公式，小鱼 1 + U\' + 小鱼 2 翻全顶面',
    diagram: 'oll',
    formulas: [
      { content: "R U R' U R U2 R' U' R U2 R' U' R U' R'", hand: 'middle', remark: '新手免背新公式：右侧已正，小鱼 1 → U\' → 小鱼 2' },
      { content: "r U R' U' r' F R F'", hand: 'middle', remark: '进阶 8 步一步到位版（衔接 CFOP OLL-24）' }
    ]
  },
  {
    code: 'LBL-507',
    name: '顶层角翻色 · 蝴蝶对角态（对角二角已正）',
    group: '5.顶层角翻色',
    desc: '顶面左上与右下对角已黄，前左黄朝前、后右黄朝右；免背新公式，小鱼 1 + U2 + 小鱼 2 翻全顶面',
    diagram: 'oll',
    formulas: [
      { content: "R U R' U R U2 R' U2 R U2 R' U' R U' R'", hand: 'middle', remark: '新手免背新公式：按图示摆正，小鱼 1 → U2 → 小鱼 2' },
      { content: "F' r U R' U' r' F R", hand: 'middle', remark: '进阶 8 步一步到位版（衔接 CFOP OLL-25）' }
    ]
  },

  // =========================================================================
  // 6. 顶层角归位（找同色双眼放后侧；无双眼直接做两遍免背新公式）
  // =========================================================================
  {
    code: 'LBL-601',
    name: '顶层角归位 · 同色双眼放后侧归角',
    group: '6.顶层角归位',
    desc: '观察顶层四侧面，找到一组同色角块“大眼睛”放到后面，做一次免转体 9 步归角公式即完成顶层四角归位',
    diagram: 'pll',
    arrows: [[2, 8], [8, 6], [6, 2]],
    formulas: [
      { content: "R' F R' B2 R F' R' B2 R2", hand: 'middle', remark: '新手免转体经典 9 步归角（同色双眼放后侧，不翻转魔方）' },
      { content: "x R' U R' D2 R U' R' D2 R2 x'", hand: 'bottom', remark: '顺手 D2 版（同色双眼放后侧，把顶面翻到前面用 D2 提速）' },
      { content: "R U R' U' R' F R2 U' R' U' R U R' F'", hand: 'middle', remark: '进阶 T-Perm 版（同色双眼放左侧，无缝过渡 CFOP）' }
    ]
  },
  {
    code: 'LBL-602',
    name: '顶层角归位 · 四面无双眼（做两遍归角）',
    group: '6.顶层角归位',
    desc: '四面均找不到同色大眼睛时无需背新公式：直接做一遍 LBL-601 变出大眼睛，U 摆到后面再做一遍即四角全归位',
    diagram: 'pll',
    arrows: [[0, 8, true], [2, 6, true]],
    formulas: [
      { content: "R' F R' B2 R F' R' B2 R2 U R' F R' B2 R F' R' B2 R2", hand: 'middle', remark: '新手零新公式：连做两遍 LBL-601（中间 U 把新出现的双眼摆到后面）' },
      { content: "F R U' R' U' R U R' F' R U R' U' R' F R F'", hand: 'middle', remark: '进阶一步对角归位版（衔接 CFOP Y-Perm）' }
    ]
  },

  // =========================================================================
  // 7. 顶层棱归位（三棱换收尾还原全魔方）
  // =========================================================================
  {
    code: 'LBL-701',
    name: '顶层棱归位 · 逆时针三棱换（收尾）',
    group: '7.顶层棱归位',
    desc: '将已完全复原的一面朝后，其余三棱逆时针循环一次收尾复原整个魔方',
    diagram: 'pll',
    arrows: [[7, 3], [3, 5], [5, 7]],
    formulas: [
      { content: "R U' R U R U R U' R' U' R2", hand: 'middle', remark: '纯 RU 顺手逆三棱（衔接 CFOP Ua，只背这一条也可解决全部第 7 步）' },
      { content: "F2 U L R' F2 L' R U F2", hand: 'middle', remark: '经典层先法对称口诀版' }
    ]
  },
  {
    code: 'LBL-702',
    name: '顶层棱归位 · 顺时针三棱换（收尾）',
    group: '7.顶层棱归位',
    desc: '将已完全复原的一面朝后，其余三棱顺时针循环一次收尾（也可将 LBL-701 连做两遍）',
    diagram: 'pll',
    arrows: [[7, 5], [5, 3], [3, 7]],
    formulas: [
      { content: "R2 U R U R' U' R' U' R' U R'", hand: 'middle', remark: '纯 RU 顺手顺三棱（衔接 CFOP Ub）' },
      { content: "F2 U' L R' F2 L' R U' F2", hand: 'middle', remark: '经典层先法对称口诀版' }
    ]
  },
  {
    code: 'LBL-703',
    name: '顶层棱归位 · 十字对棱互换（四面无完整面）',
    group: '7.顶层棱归位',
    desc: '前后棱互换且左右棱互换，四面均呈中间异色；七步中层收尾（不想多记也可任意方向做一次 LBL-701 变出完整面再收尾）',
    diagram: 'pll',
    arrows: [[1, 7, true], [3, 5, true]],
    formulas: [
      { content: 'M2 U M2 U2 M2 U M2', hand: 'middle', remark: '超易记七步对棱互换（衔接 CFOP H-Perm）' }
    ]
  },
  {
    code: 'LBL-704',
    name: '顶层棱归位 · 邻棱两两互换',
    group: '7.顶层棱归位',
    desc: '前右棱互换且后左棱互换，一步收尾复原全魔方（不想多记也可做一次 LBL-701 变出完整面再收尾）',
    diagram: 'pll',
    arrows: [[1, 3, true], [5, 7, true]],
    formulas: [
      { content: "M2 U M2 U M' U2 M2 U2 M'", hand: 'middle', remark: '中层 M 与顶层 U 交替收尾（衔接 CFOP Z-Perm）' }
    ]
  }
]

/** Legacy built-in LBL formula strings from preset versions <= 1.4.0 (used to detect untouched defaults during v1.5.0 migration) */
export const LBL_LEGACY_BUILT_IN_FORMULAS: ReadonlySet<string> = new Set([
  "F R' D' R F2",
  "F' U L' U' F2",
  "R' F R F'",
  "f R U R' U' f'",
  "F R U R' U' R U R' U' F'",
  "F R U R' U' F' f R U R' U' f'",
  "x R' U R' D2 R U' R' D2 R2 x'",
  "R' F R' B2 R F' R' B2 R2",
  "F R U' R' U' R U R' F' R U R' U' R' F R F'"
])

export const CFOP_LBL_STATES: PresetStateSeed[] = RAW_LBL_CASES.map((item) => {
  const primary = item.formulas[0].content
  const stage = resolveStageMaskForCase({ code: item.code, moduleName: '层先法' })
  const imageSvg =
    item.diagram === 'crossTop'
      ? generateCrossOnTopSvgFromAlg(primary)
      : item.diagram === 'daisy'
        ? generateDaisySvgFromAlg(primary)
        : item.diagram === 'oll'
          ? stage === 'eo-cross'
            ? generateStagedTopSvgFromAlg(primary, 'eo-cross')
            : generateOllSvgFromAlg(primary)
          : item.diagram === 'pll'
            ? stage === 'corners-perm'
              ? generateStagedTopSvgFromAlg(primary, 'corners-perm', item.arrows ?? [])
              : generatePllSvgFromAlg(primary, item.arrows ?? [])
            : generateStagedIsoSvgFromAlg(primary, stage)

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
