import type { PresetStateSeed } from '@/types/domain'
import { generatePllSvgFromAlg } from '@/core/cfopSvgGenerator'

interface RawPllCase {
  code: string
  name: string
  group: '棱块循环' | '角块循环' | '邻角交换' | '对角交换' | 'G顺逆'
  desc: string
  arrows: Array<[number, number, boolean?]>
  formulas: Array<{ content: string; hand?: 'top' | 'middle' | 'bottom' | ''; remark?: string }>
}

const RAW_PLL_CASES: RawPllCase[] = [
  {
    code: 'Ua',
    name: 'PLL Ua 逆三棱',
    group: '棱块循环',
    desc: '后侧完整条，前三棱逆时针三循环',
    arrows: [[7, 3], [3, 5], [5, 7]],
    formulas: [
      { content: "R U' R U R U R U' R' U' R2", hand: 'middle', remark: '主流 RU 高速版' },
      { content: "M2 U M U2 M' U M2", hand: 'middle', remark: 'MU 极速手指版' }
    ]
  },
  {
    code: 'Ub',
    name: 'PLL Ub 顺三棱',
    group: '棱块循环',
    desc: '后侧完整条，前三棱顺时针三循环',
    arrows: [[7, 5], [5, 3], [3, 7]],
    formulas: [
      { content: "R2 U R U R' U' R' U' R' U R'", hand: 'middle', remark: '主流 RU 高速版' },
      { content: "M2 U' M U2 M' U' M2", hand: 'middle', remark: 'MU 极速手指版' }
    ]
  },
  {
    code: 'H',
    name: 'PLL H 十字对棱换',
    group: '棱块循环',
    desc: '前后棱对换、左右棱对换',
    arrows: [[1, 7, true], [3, 5, true]],
    formulas: [
      { content: "M2 U M2 U2 M2 U M2", hand: 'middle', remark: '最经典极速 MU' }
    ]
  },
  {
    code: 'Z',
    name: 'PLL Z 邻棱对换',
    group: '棱块循环',
    desc: '前右棱互换、后左棱互换',
    arrows: [[1, 3, true], [5, 7, true]],
    formulas: [
      { content: "M2 U M2 U M' U2 M2 U2 M'", hand: 'middle', remark: '经典 MU 顺手版' },
      { content: "M' U' M2 U' M2 U' M' U2 M2", hand: 'middle', remark: '连贯单向 U 推版' }
    ]
  },
  {
    code: 'Aa',
    name: 'PLL Aa 顺三角',
    group: '角块循环',
    desc: '左后大块，其余三角顺时针三循环',
    arrows: [[2, 8], [8, 6], [6, 2]],
    formulas: [
      { content: "x R' U R' D2 R U' R' D2 R2 x'", hand: 'bottom', remark: '主流 x 转体 D2 版' }
    ]
  },
  {
    code: 'Ab',
    name: 'PLL Ab 逆三角',
    group: '角块循环',
    desc: '左后大块，其余三角逆时针三循环',
    arrows: [[2, 6], [6, 8], [8, 2]],
    formulas: [
      { content: "x R2 D2 R U R' D2 R U' R x'", hand: 'top', remark: '主流 x 转体 D2 版' }
    ]
  },
  {
    code: 'E',
    name: 'PLL E 双邻角换',
    group: '角块循环',
    desc: '无同色条，左侧两角互换、右侧两角互换',
    arrows: [[0, 6, true], [2, 8, true]],
    formulas: [
      { content: "x' R U' R' D R U R' D' R U R' D R U' R' D' x", hand: 'middle', remark: 'WCA 竞速标准 E-perm' }
    ]
  },
  {
    code: 'T',
    name: 'PLL T 经典 T 字换',
    group: '邻角交换',
    desc: '左侧双眼，右两角与左右棱同时互换',
    arrows: [[2, 8, true], [3, 5, true]],
    formulas: [
      { content: "R U R' U' R' F R2 U' R' U' R U R' F'", hand: 'middle', remark: '最经典顺手 T-perm' }
    ]
  },
  {
    code: 'Jb',
    name: 'PLL Jb 右 J 换',
    group: '邻角交换',
    desc: '左侧一整条，右前/右后角与右/前棱互换',
    arrows: [[2, 8, true], [5, 7, true]],
    formulas: [
      { content: "R U R' F' R U R' U' R' F R2 U' R' U'", hand: 'middle', remark: '极速主流 Jb' }
    ]
  },
  {
    code: 'Ja',
    name: 'PLL Ja 左 J 换',
    group: '邻角交换',
    desc: '左侧一整条，右两角与后右棱互换',
    arrows: [[2, 8, true], [1, 5, true]],
    formulas: [
      { content: "x R2 F R F' R U2 r' U r U2 x'", hand: 'top', remark: '高速右手宽转版' },
      { content: "L' U' L F L' U' L U L F' L2 U L U", hand: 'middle', remark: '左手镜像 Jb' }
    ]
  },
  {
    code: 'Ra',
    name: 'PLL Ra 左眼 R 换',
    group: '邻角交换',
    desc: '左面双眼、右后连块，右两角与前后左邻棱互换',
    arrows: [[2, 8, true], [1, 3, true]],
    formulas: [
      { content: "R U' R' U' R U R D R' U' R D' R' U2 R' U'", hand: 'middle', remark: '主流 RUD 高速版' },
      { content: "R U R' F' R U2 R' U2 R' F R U R U2 R' U'", hand: 'middle', remark: '经典 RUF 易记版' }
    ]
  },
  {
    code: 'Rb',
    name: 'PLL Rb 后眼 R 换',
    group: '邻角交换',
    desc: '后面双眼、右前连块，前两角与右后邻棱互换',
    arrows: [[6, 8, true], [1, 5, true]],
    formulas: [
      { content: "R' U2 R U2 R' F R U R' U' R' F' R2 U'", hand: 'middle', remark: '主流顺手 Rb' }
    ]
  },
  {
    code: 'F',
    name: 'PLL F 长条 F 换',
    group: '邻角交换',
    desc: '左侧完整长条，右两角与前后棱互换',
    arrows: [[2, 8, true], [1, 7, true]],
    formulas: [
      { content: "R' U' F' R U R' U' R' F R2 U' R' U' R U R' U R", hand: 'middle', remark: 'T-perm 变形主流版' }
    ]
  },
  {
    code: 'V',
    name: 'PLL V 左前大块对角换',
    group: '对角交换',
    desc: '左前 2×2 大块，左前/右后对角与前/右棱互换',
    arrows: [[0, 8, true], [1, 5, true]],
    formulas: [
      { content: "R' U R' U' y R' F' R2 U' R' U R' F R F y'", hand: 'middle', remark: '经典转体 V-perm' },
      { content: "R' U R U' R' f' U' R U2 R' U' R U' R' f R", hand: 'middle', remark: '免转体宽 f 版' }
    ]
  },
  {
    code: 'Y',
    name: 'PLL Y 对角 Y 换',
    group: '对角交换',
    desc: '左后与右前各一组连块，左后/右前对角与后左棱互换',
    arrows: [[0, 8, true], [1, 3, true]],
    formulas: [
      { content: "F R U' R' U' R U R' F' R U R' U' R' F R F'", hand: 'middle', remark: '最经典顺手 Y-perm' }
    ]
  },
  {
    code: 'Na',
    name: 'PLL Na 右对角 N 换',
    group: '对角交换',
    desc: '四面均有 2 格连块（右偏），对角与对棱同时互换',
    arrows: [[2, 6, true], [3, 5, true]],
    formulas: [
      { content: "R U R' U R U R' F' R U R' U' R' F R2 U' R' U2 R U' R'", hand: 'middle', remark: 'Jb 嵌套主流版' }
    ]
  },
  {
    code: 'Nb',
    name: 'PLL Nb 左对角 N 换',
    group: '对角交换',
    desc: '四面均有 2 格连块（左偏），对角与对棱同时互换',
    arrows: [[0, 8, true], [3, 5, true]],
    formulas: [
      { content: "R' U R U' R' F' U' F R U R' F R' F' R U' R", hand: 'middle', remark: '主流高速 Nb' }
    ]
  },
  {
    code: 'Ga',
    name: 'PLL Ga',
    group: 'G顺逆',
    desc: '左面双眼、前右连块，三角三棱同向三循环',
    arrows: [[0, 8], [8, 2], [2, 0], [3, 5], [5, 7], [7, 3]],
    formulas: [
      { content: "R2 U R' U R' U' R U' R2 D U' R' U R D'", hand: 'middle', remark: '主流 RUD 高速版' }
    ]
  },
  {
    code: 'Gb',
    name: 'PLL Gb',
    group: 'G顺逆',
    desc: '左面双眼、后右连块，Ga 逆向公式',
    arrows: [[0, 2], [2, 8], [8, 0], [3, 7], [7, 5], [5, 3]],
    formulas: [
      { content: "R' U' R U D' R2 U R' U R U' R U' R2 D", hand: 'middle', remark: '主流 RUD 高速版' }
    ]
  },
  {
    code: 'Gc',
    name: 'PLL Gc',
    group: 'G顺逆',
    desc: '左面双眼、后左连块，三角三棱三循环',
    arrows: [[0, 2], [2, 8], [8, 0], [1, 5], [5, 3], [3, 1]],
    formulas: [
      { content: "R2 U' R U' R U R' U R2 D' U R U' R' D", hand: 'middle', remark: '主流 RUD 高速版' }
    ]
  },
  {
    code: 'Gd',
    name: 'PLL Gd',
    group: 'G顺逆',
    desc: '左面双眼、前左连块，Gc 逆向公式',
    arrows: [[0, 8], [8, 2], [2, 0], [1, 3], [3, 5], [5, 1]],
    formulas: [
      { content: "R U R' U' D R2 U' R U' R' U R' U R2 D'", hand: 'middle', remark: '主流 RUD 高速版' }
    ]
  }
]

export const PLL_GROUPS = ['棱块循环', '角块循环', '邻角交换', '对角交换', 'G顺逆']

export const CFOP_PLL_STATES: PresetStateSeed[] = RAW_PLL_CASES.map((item) => ({
  presetKey: `cfop3x3:PLL-${item.code}`,
  code: `PLL-${item.code}`,
  name: item.name,
  desc: item.desc,
  group: item.group,
  imageSvg: generatePllSvgFromAlg(item.formulas[0].content, item.arrows),
  formulas: item.formulas
}))
