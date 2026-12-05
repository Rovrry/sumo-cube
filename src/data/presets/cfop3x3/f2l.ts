import type { PresetStateSeed } from '@/types/domain'
import { generateF2lSvgFromAlg } from '@/core/cfopSvgGenerator'

interface RawF2lCase {
  num: number
  name: string
  group: '基础入槽' | '顶层分离' | '连体拆分' | '槽内还原'
  desc: string
  formulas: Array<{ content: string; hand?: 'top' | 'middle' | 'bottom' | ''; remark?: string }>
}

const RAW_F2L_CASES: RawF2lCase[] = [
  { num: 1, name: 'F2L 01 标态右入', group: '基础入槽', desc: '角棱分离异色，顶层直接三步入右前槽', formulas: [{ content: "U R U' R'", hand: 'middle', remark: '最基础标准右入槽' }] },
  { num: 2, name: 'F2L 02 标态前入', group: '基础入槽', desc: '角棱分离异色，前侧直接三步入槽', formulas: [{ content: "U' F' U F", hand: 'middle', remark: '免转体前入槽' }, { content: "y' U' L' U L", hand: 'middle', remark: '转体左手入槽' }] },
  { num: 3, name: 'F2L 03 标态前下', group: '基础入槽', desc: '角棱贴合且顶色一致，前侧直接入槽', formulas: [{ content: "F' U' F", hand: 'middle', remark: '免转体前侧入槽' }, { content: "y' L' U' L", hand: 'middle', remark: '转体左手入槽' }] },
  { num: 4, name: 'F2L 04 标态右下', group: '基础入槽', desc: '角棱贴合且顶色一致，右侧直接入槽', formulas: [{ content: "R U R'", hand: 'middle', remark: '三步直接右入槽' }] },

  { num: 5, name: 'F2L 05 顶层同色右分', group: '顶层分离', desc: '角块白朝右、棱块在左后，与角块顶色相同', formulas: [{ content: "U' R U R' U2 R U' R'", hand: 'middle', remark: '经典同色分离右入' }] },
  { num: 6, name: 'F2L 06 顶层同色前分', group: '顶层分离', desc: '角块白朝前、棱块在左前，与角块顶色相同', formulas: [{ content: "U F' U' F U2 F' U F", hand: 'middle', remark: '免转体版本' }, { content: "d R' U' R U2 R' U R", hand: 'middle', remark: '小 d 转槽顺手版' }] },
  { num: 7, name: 'F2L 07 顶层同色远右', group: '顶层分离', desc: '角块白朝右、棱块在后侧，需 U2 藏角配对', formulas: [{ content: "U' R U2 R' U2 R U' R'", hand: 'middle', remark: '藏角双转配对' }] },
  { num: 8, name: 'F2L 08 顶层同色远前', group: '顶层分离', desc: '角块白朝前、棱块在右侧，免转体或 d 转换槽', formulas: [{ content: "U F' U2 F U2 F' U F", hand: 'middle', remark: '免转体标准版' }, { content: "d R' U2 R U2 R' U R", hand: 'middle', remark: '右手顺手版' }] },
  { num: 9, name: 'F2L 09 顶层异色右后', group: '顶层分离', desc: '角块白朝右、顶色异色且棱在右侧', formulas: [{ content: "U' R U' R' U F' U' F", hand: 'middle', remark: '异色拆分前入' }, { content: "U' R U' R' d R' U' R", hand: 'middle', remark: '无 F 转版本' }] },
  { num: 10, name: 'F2L 10 顶层异色前右', group: '顶层分离', desc: '角块白朝前、顶色异色且棱在后侧', formulas: [{ content: "U' R U R' U R U R'", hand: 'middle', remark: '纯 RU 高速版' }] },

  { num: 11, name: 'F2L 11 错连同色右', group: '连体拆分', desc: '角棱相邻但错位连体，角白朝右', formulas: [{ content: "U' R U2 R' U F' U' F", hand: 'middle', remark: '错连拆分前入' }, { content: "y' R U2 R2 U' R2 U' R'", hand: 'middle', remark: '进阶纯 RU' }] },
  { num: 12, name: 'F2L 12 错连同色前', group: '连体拆分', desc: '角棱相邻错连，角白朝前', formulas: [{ content: "R U' R' U R U' R' U2 R U' R'", hand: 'middle', remark: '纯 RU 拆连' }, { content: "U F' U2 F U' R U R'", hand: 'middle', remark: '八步高效拆入' }] },
  { num: 13, name: 'F2L 13 错连异色前', group: '连体拆分', desc: '角白朝前与右侧棱块异色相连', formulas: [{ content: "U F' U F U' F' U' F", hand: 'middle', remark: '免转体前拆标准版' }, { content: "y U R' U R U' R' U' R y'", hand: 'middle', remark: '转体后纯 RU' }] },
  { num: 14, name: 'F2L 14 错连异色右', group: '连体拆分', desc: '角白朝右与前侧棱块异色相连', formulas: [{ content: "U' R U' R' U R U R'", hand: 'middle', remark: '纯 RU 八步拆入' }] },
  { num: 15, name: 'F2L 15 错连反色右', group: '连体拆分', desc: '角白朝右与右侧棱块反色相连', formulas: [{ content: "R U R' U2 R U' R' U R U' R'", hand: 'middle', remark: '纯 RU 标准公式' }, { content: "R' D' R U' R' D R U R U' R'", hand: 'middle', remark: '进阶无转体' }] },
  { num: 16, name: 'F2L 16 错连反色前', group: '连体拆分', desc: '角白朝前与后侧棱块反色相连', formulas: [{ content: "R U' R' U2 F' U' F", hand: 'middle', remark: '经典七步高效版' }] },

  { num: 17, name: 'F2L 17 白朝上远棱右', group: '顶层分离', desc: '角块白色朝上，棱块在右侧顶层', formulas: [{ content: "R U2 R' U' R U R'", hand: 'middle', remark: '七步经典纯 RU' }] },
  { num: 18, name: 'F2L 18 白朝上远棱前', group: '顶层分离', desc: '角块白色朝上，棱块在前侧顶层', formulas: [{ content: "F' U2 F U F' U' F", hand: 'middle', remark: '免转体对称版' }, { content: "y' R' U2 R U R' U' R", hand: 'middle', remark: '转体纯 RU' }] },
  { num: 19, name: 'F2L 19 白朝上对棱右', group: '顶层分离', desc: '角块白色朝上，棱块在后侧顶层', formulas: [{ content: "U R U2 R' U R U' R'", hand: 'middle', remark: '八步纯 RU 高速' }] },
  { num: 20, name: 'F2L 20 白朝上对棱前', group: '顶层分离', desc: '角块白色朝上，棱块在左侧顶层', formulas: [{ content: "U' F' U2 F U' F' U F", hand: 'middle', remark: '免转体八步版' }, { content: "y' U' R' U2 R U' R' U R", hand: 'middle', remark: '转体纯 RU' }] },
  { num: 21, name: 'F2L 21 白朝上近棱右', group: '顶层分离', desc: '角块白色朝上，棱块在右侧且与白角分离', formulas: [{ content: "R U' R' U2 R U R'", hand: 'middle', remark: '七步经典' }] },
  { num: 22, name: 'F2L 22 白朝上近棱前', group: '顶层分离', desc: '角块白色朝上，棱块在左侧且方向对齐前侧', formulas: [{ content: "F' U F U2 F' U' F", hand: 'middle', remark: '免转体七步' }, { content: "r U' r' U2 r U r'", hand: 'middle', remark: '宽转无转体神技' }] },
  { num: 23, name: 'F2L 23 白朝上连体右', group: '连体拆分', desc: '角块白色朝上与前棱相连', formulas: [{ content: "U R U' R' U' R U' R' U R U' R'", hand: 'middle', remark: '纯 RU 流畅连贯' }, { content: "U2 R2 U2 R' U' R U' R2", hand: 'middle', remark: '短步高阶版' }] },
  { num: 24, name: 'F2L 24 白朝上连体前', group: '连体拆分', desc: '角块白色朝上与右棱相连', formulas: [{ content: "U' F' U F U F' U F U' F' U F", hand: 'middle', remark: '免转体对称' }, { content: "F U R U' R' F' R U' R'", hand: 'middle', remark: '九步顺手版' }] },

  { num: 25, name: 'F2L 25 角在槽白朝下前', group: '槽内还原', desc: '角块已在槽内且白色朝下，棱在顶层前侧', formulas: [{ content: "U' F' U F U R U' R'", hand: 'middle', remark: '基础八步提插' }, { content: "R' F' R U R U' R' F", hand: 'middle', remark: '无停顿高阶' }] },
  { num: 26, name: 'F2L 26 角在槽白朝下右', group: '槽内还原', desc: '角块已在槽内且白色朝下，棱在顶层右侧', formulas: [{ content: "U R U' R' U' F' U F", hand: 'middle', remark: '基础八步提插' }] },
  { num: 27, name: 'F2L 27 角在槽白朝前', group: '槽内还原', desc: '角块在槽内白色朝前，棱块在顶层右前对齐', formulas: [{ content: "R U' R' U R U' R'", hand: 'middle', remark: '七步纯 RU' }] },
  { num: 28, name: 'F2L 28 角在槽白朝右', group: '槽内还原', desc: '角块在槽内白色朝右，棱块在顶层前侧对齐', formulas: [{ content: "R U R' U' F R' F' R", hand: 'middle', remark: '免转体八步' }, { content: "F' U F U' F' U F", hand: 'middle', remark: '对称七步' }] },
  { num: 29, name: 'F2L 29 角在槽白朝右反', group: '槽内还原', desc: '角块在槽内白色朝右，棱块在顶层反向', formulas: [{ content: "R' F R F' R' F R F'", hand: 'middle', remark: '双大锤顺手入槽' }] },
  { num: 30, name: 'F2L 30 角在槽白朝前反', group: '槽内还原', desc: '角块在槽内白色朝前，棱块在顶层反向', formulas: [{ content: "R U R' U' R U R'", hand: 'middle', remark: '七步经典纯 RU' }] },

  { num: 31, name: 'F2L 31 棱在槽反白朝上', group: '槽内还原', desc: '棱块在槽内翻转，角块在顶层白色朝上', formulas: [{ content: "R U' R' U F' U F", hand: 'middle', remark: '七步免转体' }, { content: "U' R' F R F' R U' R'", hand: 'middle', remark: '顺手大锤版' }] },
  { num: 32, name: 'F2L 32 棱在槽正白朝上', group: '槽内还原', desc: '棱块在槽内正向，角块在顶层白色朝上', formulas: [{ content: "(R U R' U')3", hand: 'middle', remark: '三次上勾下回最易记' }, { content: "U R U' R' U R U' R' U R U' R'", hand: 'middle', remark: '连续推勾版' }] },
  { num: 33, name: 'F2L 33 棱在槽正白朝前', group: '槽内还原', desc: '棱块在槽内正向，角块在顶层白色朝前', formulas: [{ content: "U' R U' R' U2 R U' R'", hand: 'middle', remark: '纯 RU 八步' }] },
  { num: 34, name: 'F2L 34 棱在槽正白朝右', group: '槽内还原', desc: '棱块在槽内正向，角块在顶层白色朝右', formulas: [{ content: "U R U R' U2 R U R'", hand: 'middle', remark: '纯 RU 八步' }] },
  { num: 35, name: 'F2L 35 棱在槽反白朝前', group: '槽内还原', desc: '棱块在槽内翻转，角块在顶层白色朝前', formulas: [{ content: "U' R U R' U F' U' F", hand: 'middle', remark: '八步经典提入' }] },
  { num: 36, name: 'F2L 36 棱在槽反白朝右', group: '槽内还原', desc: '棱块在槽内翻转，角块在顶层白色朝右', formulas: [{ content: "U F' U' F U' R U R'", hand: 'middle', remark: '八步免转体' }, { content: "U2 R' F R F' U2 R U R'", hand: 'middle', remark: '大锤顺手版' }] },

  { num: 37, name: 'F2L 37 槽内角正棱反', group: '槽内还原', desc: '角块完全归位，棱块在槽内色向相反', formulas: [{ content: "R U' R' U2 F' U2 F U' F' U F", hand: 'middle', remark: '标准提棱重入' }, { content: "R2 U2 F R2 F' U2 R' U R'", hand: 'middle', remark: '九步高速公式' }] },
  { num: 38, name: 'F2L 38 槽内角翻白右棱正', group: '槽内还原', desc: '角棱均在槽内，棱正向、角白朝右', formulas: [{ content: "R U' R' U' R U R' U2 R U' R'", hand: 'middle', remark: '纯 RU 流畅公式' }] },
  { num: 39, name: 'F2L 39 槽内角翻白前棱正', group: '槽内还原', desc: '角棱均在槽内，棱正向、角白朝前', formulas: [{ content: "R U' R' U R U2 R' U R U' R'", hand: 'middle', remark: '纯 RU 流畅公式' }] },
  { num: 40, name: 'F2L 40 槽内角翻白右棱反', group: '槽内还原', desc: '角棱均在槽内，棱翻转、角白朝右', formulas: [{ content: "R U' R' F' U' F U' R U' R'", hand: 'middle', remark: '十步拆槽入' }, { content: "r U' r' U2 r U r' R U R'", hand: 'middle', remark: '宽转无转体版' }] },
  { num: 41, name: 'F2L 41 槽内角翻白前棱反', group: '槽内还原', desc: '角棱均在槽内，棱翻转、角白朝前', formulas: [{ content: "R U R' U' R U' R' U2 F' U' F", hand: 'middle', remark: '经典十一步' }, { content: "R U F R U R' U' F' R'", hand: 'middle', remark: '九步精简版' }] }
]

export const F2L_GROUPS = ['基础入槽', '顶层分离', '连体拆分', '槽内还原']

export const CFOP_F2L_STATES: PresetStateSeed[] = RAW_F2L_CASES.map((item) => {
  const numStr = String(item.num).padStart(2, '0')
  return {
    presetKey: `cfop3x3:F2L-${numStr}`,
    code: `F2L-${numStr}`,
    name: item.name,
    desc: item.desc,
    group: item.group,
    imageSvg: generateF2lSvgFromAlg(item.formulas[0].content),
    formulas: item.formulas
  }
})
