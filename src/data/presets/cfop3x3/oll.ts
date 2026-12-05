import type { PresetStateSeed } from '@/types/domain'
import { generateOllSvgFromAlg } from '@/core/cfopSvgGenerator'

interface RawOllCase {
  num: number
  name: string
  group: '点O' | '十字O' | '一字O' | 'L形O' | '小鱼与大鱼' | 'T/C/P/W形' | '闪电与折角' | '田字与骑士'
  desc: string
  formulas: Array<{ content: string; hand?: 'top' | 'middle' | 'bottom' | ''; remark?: string }>
}

const RAW_OLL_CASES: RawOllCase[] = [
  // 点 O (Dot: OLL 1, 2, 3, 4, 17, 18, 19, 20)
  { num: 1, name: 'OLL 01 跑道点', group: '点O', desc: '顶面仅中心黄，左右各三条黄边', formulas: [{ content: "R U2 R2 F R F' U2 R' F R F'", hand: 'middle', remark: '经典双大锤点 O' }] },
  { num: 2, name: 'OLL 02 僵尸点', group: '点O', desc: '顶面仅中心黄，左侧三连黄', formulas: [{ content: "F R U R' U' F' f R U R' U' f'", hand: 'middle', remark: '单层 F + 宽层 f 极易记' }] },
  { num: 3, name: 'OLL 03 反逗号点', group: '点O', desc: '中心加单角黄，顺时针分布', formulas: [{ content: "f R U R' U' f' U' F R U R' U' F'", hand: 'middle', remark: '两段六步法组合' }] },
  { num: 4, name: 'OLL 04 正逗号点', group: '点O', desc: '中心加单角黄，逆时针分布', formulas: [{ content: "f R U R' U' f' U F R U R' U' F'", hand: 'middle', remark: 'OLL 03 镜像组合' }] },
  // 田字 (Square: OLL 5, 6)
  { num: 5, name: 'OLL 05 右下田字', group: '田字与骑士', desc: '右后 2×2 黄色田字块', formulas: [{ content: "r' U2 R U R' U r", hand: 'middle', remark: '七步高速宽转' }] },
  { num: 6, name: 'OLL 06 右上田字', group: '田字与骑士', desc: '右前 2×2 黄色田字块', formulas: [{ content: "r U2 R' U' R U' r'", hand: 'middle', remark: 'OLL 05 镜像七步' }] },
  // 闪电 (Lightning: OLL 7, 8, 11, 12, 39, 40)
  { num: 7, name: 'OLL 07 小闪电右', group: '闪电与折角', desc: '宽层小鱼起步的经典闪电', formulas: [{ content: "r U R' U R U2 r'", hand: 'middle', remark: '宽转小鱼七步极速' }] },
  { num: 8, name: 'OLL 08 小闪电左', group: '闪电与折角', desc: 'OLL 07 对称宽转反小鱼', formulas: [{ content: "l' U' L U' L' U2 l", hand: 'middle', remark: '左手镜像七步' }, { content: "r' U' R U' R' U2 r", hand: 'middle', remark: '右手宽转版本' }] },
  // 大鱼 / 鱼形 (Fish: OLL 9, 10, 35, 37)
  { num: 9, name: 'OLL 09 飞鱼右', group: '小鱼与大鱼', desc: '鱼形加前右眼', formulas: [{ content: "R U R' U' R' F R2 U R' U' F'", hand: 'middle', remark: '流畅大锤连贯版' }] },
  { num: 10, name: 'OLL 10 飞鱼左', group: '小鱼与大鱼', desc: 'OLL 09 镜像鱼形', formulas: [{ content: "R U R' U R' F R F' R U2 R'", hand: 'middle', remark: '主流右手顺手版' }] },
  { num: 11, name: 'OLL 11 大闪电右', group: '闪电与折角', desc: '右后小闪电形态', formulas: [{ content: "r' R2 U R' U R U2 R' U M'", hand: 'middle', remark: '宽转衔接 M 极速' }, { content: "r U R' U R' F R F' R U2 r'", hand: 'middle', remark: '顺手大锤版' }] },
  { num: 12, name: 'OLL 12 大闪电左', group: '闪电与折角', desc: 'OLL 11 镜像闪电', formulas: [{ content: "M' R' U' R U' R' U2 R U' M", hand: 'middle', remark: 'MU 流畅版' }, { content: "F R U R' U' F' U F R U R' U' F'", hand: 'middle', remark: '双六步易记版' }] },
  // 骑士 (Knight Move: OLL 13, 14, 15, 16)
  { num: 13, name: 'OLL 13 骑士右前', group: '田字与骑士', desc: '马步形，前侧三连黄条', formulas: [{ content: "F U R U' R2 F' R U R U' R'", hand: 'middle', remark: '高速右手 RUF' }, { content: "r U' r' U' r U r' y' R' U R y", hand: 'middle', remark: '易记宽转版' }] },
  { num: 14, name: 'OLL 14 骑士左前', group: '田字与骑士', desc: 'OLL 13 镜像马步形', formulas: [{ content: "R' F R U R' F' R F U' F'", hand: 'middle', remark: '经典十步无转体' }] },
  { num: 15, name: 'OLL 15 骑士右后', group: '田字与骑士', desc: '反马步形态', formulas: [{ content: "r' U' r R' U' R U r' U r", hand: 'middle', remark: '经典对称宽转' }] },
  { num: 16, name: 'OLL 16 骑士左后', group: '田字与骑士', desc: 'OLL 15 镜像反马步', formulas: [{ content: "r U r' R U R' U' r U' r'", hand: 'middle', remark: '主流极速宽转' }] },
  // 其余点 O
  { num: 17, name: 'OLL 17 斜对角点', group: '点O', desc: '对角两角黄、无棱黄', formulas: [{ content: "R U R' U R' F R F' U2 R' F R F'", hand: 'middle', remark: '双大锤流畅版' }] },
  { num: 18, name: 'OLL 18 皇冠点', group: '点O', desc: '前侧两角黄、后侧三连黄', formulas: [{ content: "r U R' U R U2 r2 U' R U' R' U2 r", hand: 'middle', remark: '正反小鱼连贯' }] },
  { num: 19, name: 'OLL 19 兔子点', group: '点O', desc: '后侧两角黄、前侧无连续条', formulas: [{ content: "r' R U R U R' U' r R2 F R F'", hand: 'middle', remark: 'M 提切接大锤' }] },
  { num: 20, name: 'OLL 20 X 形四角点', group: '点O', desc: '四角全黄、四棱全翻（X 型）', formulas: [{ content: "r U R' U' M2 U R U' R' U' M'", hand: 'middle', remark: '极速 MU 经典版' }] },
  // 十字 O (All Edges Oriented / OCLL: OLL 21–27)
  { num: 21, name: 'OLL 21 十字双车灯', group: '十字O', desc: '顶面十字，前后各一对车灯', formulas: [{ content: "R U2 R' U' R U R' U' R U' R'", hand: 'middle', remark: '纯 RU 经典双鱼' }, { content: "F (R U R' U')3 F'", hand: 'middle', remark: '三次上勾下回入门版' }] },
  { num: 22, name: 'OLL 22 十字单车灯', group: '十字O', desc: '顶面十字，左侧车灯、右侧分飞', formulas: [{ content: "R U2 R2 U' R2 U' R2 U2 R", hand: 'middle', remark: '纯 RU 九步极速' }] },
  { num: 23, name: 'OLL 23 十字车头灯', group: '十字O', desc: '顶面两角黄，前侧一对车灯', formulas: [{ content: "R2 D' R U2 R' D R U2 R", hand: 'middle', remark: '经典九步 RUD' }] },
  { num: 24, name: 'OLL 24 十字螃蟹', group: '十字O', desc: '顶面两邻角黄，左右各一黄', formulas: [{ content: "r U R' U' r' F R F'", hand: 'middle', remark: '八步神级宽转' }] },
  { num: 25, name: 'OLL 25 十字领结', group: '十字O', desc: '顶面对角两角黄', formulas: [{ content: "F' r U R' U' r' F R", hand: 'middle', remark: '八步经典宽转' }] },
  { num: 26, name: 'OLL 26 反小鱼', group: '十字O', desc: '顶面十字加单角（逆时针翻三角）', formulas: [{ content: "R U2 R' U' R U' R'", hand: 'middle', remark: '七步经典反小鱼' }] },
  { num: 27, name: 'OLL 27 正小鱼', group: '十字O', desc: '顶面十字加单角（顺时针翻三角）', formulas: [{ content: "R U R' U R U2 R'", hand: 'middle', remark: '最经典七步小鱼' }] },
  // 折角 / All Corners Oriented (OLL 28, 57)
  { num: 28, name: 'OLL 28 邻棱翻', group: '闪电与折角', desc: '四角已黄，仅两邻棱未翻', formulas: [{ content: "r U R' U' M U R U' R'", hand: 'middle', remark: '九步极速 rM' }] },
  // 折角 Awkward (OLL 29, 30, 41, 42)
  { num: 29, name: 'OLL 29 折角右', group: '闪电与折角', desc: '不规则折角形态（右）', formulas: [{ content: "R U R' U' R U' R' F' U' F R U R'", hand: 'middle', remark: '纯顺手无转体' }] },
  { num: 30, name: 'OLL 30 折角左', group: '闪电与折角', desc: 'OLL 29 镜像折角', formulas: [{ content: "F R' F R2 U' R' U' R U R' F2", hand: 'middle', remark: '主流高速版' }] },
  // P 形 (P-Shape: OLL 31, 32, 43, 44)
  { num: 31, name: 'OLL 31 正 P 右', group: 'T/C/P/W形', desc: '右侧 P 字形块', formulas: [{ content: "R' U' F U R U' R' F' R", hand: 'middle', remark: '经典九步顺手' }] },
  { num: 32, name: 'OLL 32 反 P 左', group: 'T/C/P/W形', desc: 'OLL 31 镜像 P 形', formulas: [{ content: "S R U R' U' R' F R f'", hand: 'middle', remark: '高速 S 层版本' }, { content: "R U B' U' R' U R B R'", hand: 'middle', remark: '经典九步版' }] },
  // T 形 (T-Shape: OLL 33, 45)
  { num: 33, name: 'OLL 33 钥匙 T', group: 'T/C/P/W形', desc: 'T 字形，右侧两角分飞', formulas: [{ content: "R U R' U' R' F R F'", hand: 'middle', remark: '上勾下回加大锤八步神式' }] },
  // C 形 (C-Shape: OLL 34, 46)
  { num: 34, name: 'OLL 34 城市 C', group: 'T/C/P/W形', desc: 'C 字形加前侧车灯', formulas: [{ content: "R U R2 U' R' F R U R U' F'", hand: 'middle', remark: '主流 RUF 顺手' }] },
  // 鱼形 (OLL 35, 37)
  { num: 35, name: 'OLL 35 肥鱼', group: '小鱼与大鱼', desc: '对角 2×2 加单角鱼形', formulas: [{ content: "R U2 R2 F R F' R U2 R'", hand: 'middle', remark: '九步经典大锤' }] },
  // W 形 (W-Shape: OLL 36, 38)
  { num: 36, name: 'OLL 36 左 W', group: 'T/C/P/W形', desc: '阶梯状 W 形（左）', formulas: [{ content: "L' U' L U' L' U L U L F' L' F", hand: 'middle', remark: '左手镜像 W' }, { content: "R' U' R U' R' U R U l U' R' U x", hand: 'middle', remark: '右手顺手版' }] },
  { num: 37, name: 'OLL 37 钻石鱼', group: '小鱼与大鱼', desc: '左上 2×2 对称鱼形', formulas: [{ content: "F R U' R' U' R U R' F'", hand: 'middle', remark: 'Y-perm 前半段九步极速' }] },
  { num: 38, name: 'OLL 38 右 W', group: 'T/C/P/W形', desc: '阶梯状 W 形（右）', formulas: [{ content: "R U R' U R U' R' U' R' F R F'", hand: 'middle', remark: '经典流畅右 W' }] },
  // 大闪电 (OLL 39, 40)
  { num: 39, name: 'OLL 39 宽闪电右', group: '闪电与折角', desc: 'Z 字宽闪电（右）', formulas: [{ content: "L F' L' U' L U F U' L'", hand: 'middle', remark: '九步经典' }, { content: "f' L' U' L U f U' R U R' U' R' F R F'", hand: 'middle', remark: '拆解组合' }] },
  { num: 40, name: 'OLL 40 宽闪电左', group: '闪电与折角', desc: 'Z 字宽闪电（左）', formulas: [{ content: "R' F R U R' U' F' U R", hand: 'middle', remark: '九步极速右手' }] },
  // 折角 (OLL 41, 42)
  { num: 41, name: 'OLL 41 折角双车灯右', group: '闪电与折角', desc: '折角形态带前侧车灯', formulas: [{ content: "R U R' U R U2 R' F R U R' U' F'", hand: 'middle', remark: '小鱼接六步法极易记' }] },
  { num: 42, name: 'OLL 42 折角双车灯左', group: '闪电与折角', desc: 'OLL 41 镜像折角', formulas: [{ content: "R' U' R U' R' U2 R F R U R' U' F'", hand: 'middle', remark: '反小鱼接六步法极易记' }] },
  // P 形 (OLL 43, 44)
  { num: 43, name: 'OLL 43 左侧反 P', group: 'T/C/P/W形', desc: '反 P 形带右侧三连黄条', formulas: [{ content: "R' U' F' U F R", hand: 'middle', remark: '六步极速公式' }, { content: "f' L' U' L U f", hand: 'middle', remark: '宽转六步版' }] },
  { num: 44, name: 'OLL 44 右侧正 P', group: 'T/C/P/W形', desc: '正 P 形带左侧三连黄条', formulas: [{ content: "f R U R' U' f'", hand: 'middle', remark: '最经典宽层六步法' }] },
  // T 形 (OLL 45)
  { num: 45, name: 'OLL 45 经典六步 T', group: 'T/C/P/W形', desc: '标准 T 字形，左侧三连条', formulas: [{ content: "F R U R' U' F'", hand: 'middle', remark: '最著名六步法' }] },
  // C 形 (OLL 46)
  { num: 46, name: 'OLL 46 经典 C', group: 'T/C/P/W形', desc: '标准 C 字形，右侧三连条', formulas: [{ content: "R' U' R' F R F' U R", hand: 'middle', remark: '八步极速大锤' }] },
  // 小 L 形 (Small L: OLL 47–50, 53, 54)
  { num: 47, name: 'OLL 47 小 L 顺双六', group: 'L形O', desc: '小 L 形带右侧三连条', formulas: [{ content: "R' U' R' F R F' R' F R F' U R", hand: 'middle', remark: '双大锤流畅版' }, { content: "F' L' U' L U L' U' L U F", hand: 'middle', remark: '左手双六步法' }] },
  { num: 48, name: 'OLL 48 小 L 逆双六', group: 'L形O', desc: '小 L 形带左侧三连条', formulas: [{ content: "F R U R' U' R U R' U' F'", hand: 'middle', remark: '十步双六步法极顺手' }] },
  { num: 49, name: 'OLL 49 小 L 宽转右', group: 'L形O', desc: '小 L 形，前侧连条右侧单点', formulas: [{ content: "r U' r2 U r2 U r2 U' r", hand: 'middle', remark: '九步极速宽转' }] },
  { num: 50, name: 'OLL 50 小 L 宽转左', group: 'L形O', desc: 'OLL 49 镜像宽转小 L', formulas: [{ content: "r' U r2 U' r2 U' r2 U r'", hand: 'middle', remark: '九步极速镜像宽转' }] },
  // 一字 O (Line: OLL 51, 52, 55, 56)
  { num: 51, name: 'OLL 51 一字双六', group: '一字O', desc: '顶面横一字，左侧三连条', formulas: [{ content: "f R U R' U' R U R' U' f'", hand: 'middle', remark: '宽层双六步法极顺' }] },
  { num: 52, name: 'OLL 52 一字竖三连', group: '一字O', desc: '顶面竖一字，左侧三连条', formulas: [{ content: "R U R' U R U' B U' B' R'", hand: 'middle', remark: '经典十步' }, { content: "R' F' U' F U' R U R' U R", hand: 'middle', remark: '主流 RUF 高速版' }] },
  // 小 L (OLL 53, 54)
  { num: 53, name: 'OLL 53 小 L 双车灯左', group: 'L形O', desc: '小 L 形带左侧三连条与右车灯', formulas: [{ content: "r' U' R U' R' U R U' R' U2 r", hand: 'middle', remark: '经典宽转双鱼' }] },
  { num: 54, name: 'OLL 54 小 L 双车灯右', group: 'L形O', desc: 'OLL 53 镜像小 L', formulas: [{ content: "r U R' U R U' R' U R U2 r'", hand: 'middle', remark: '主流宽转双鱼' }] },
  // 一字 O (OLL 55, 56)
  { num: 55, name: 'OLL 55 高速公路一字', group: '一字O', desc: '顶面竖一字，左右各三连黄条', formulas: [{ content: "R' F R U R U' R2 F' R2 U' R' U R U R'", hand: 'middle', remark: '主流无转体高速版' }, { content: "r U2 R2 F R F' U2 r' F R F'", hand: 'middle', remark: '双大锤易记版' }] },
  { num: 56, name: 'OLL 56 一字对称眼', group: '一字O', desc: '顶面横一字，两侧对称车灯', formulas: [{ content: "r U r' U R U' R' U R U' R' r U' r'", hand: 'middle', remark: '宽转套双上勾下回' }] },
  // H 形对棱翻 (OLL 57)
  { num: 57, name: 'OLL 57 对棱翻 H', group: '一字O', desc: '四角已黄，仅前后两对棱未翻', formulas: [{ content: "R U R' U' M' U R U' r'", hand: 'middle', remark: '九步极速神式' }] }
]

export const OLL_GROUPS = [
  '点O',
  '十字O',
  '一字O',
  'L形O',
  '小鱼与大鱼',
  'T/C/P/W形',
  '闪电与折角',
  '田字与骑士'
]

export const CFOP_OLL_STATES: PresetStateSeed[] = RAW_OLL_CASES.map((item) => {
  const numStr = String(item.num).padStart(2, '0')
  return {
    presetKey: `cfop3x3:OLL-${numStr}`,
    code: `OLL-${numStr}`,
    name: item.name,
    desc: item.desc,
    group: item.group,
    imageSvg: generateOllSvgFromAlg(item.formulas[0].content),
    formulas: item.formulas
  }
})
