import { generateStagedIsoSvgFromAlg } from '@/core/cfopSvgGenerator'
import type { PresetStateSeed } from '@/types/domain'

export const BLD_GROUPS = [
  '1.基础逐块法 · OP / M2 (9)',
  '2.奇偶校验 · Parity (4)',
  '3.原地翻棱与翻角 · Flip & Twist (4)',
  '4.高频三循环 · 3-Style 棱 (4)',
  '5.高频三循环 · 3-Style 角 (4)'
] as const

interface RawBldCase {
  presetKey: string
  code: string
  name: string
  desc: string
  group: (typeof BLD_GROUPS)[number]
  alg: string
  remark: string
  altAlg?: string
  altRemark?: string
}

// 25 authentic WCA 3x3 Blindfolded (3BLD) competition algorithms:
// Covers Old Pochmann (OP), M2 edges (incl. all 4 M-slice special targets),
// OP / M2 / 3-Style Parity, pure 2-edge flip & 2-corner twist, and UF/UFR 3-Style commutators.
const RAW_BLD_CASES: RawBldCase[] = [
  // ===== 1. Base Methods: Old Pochmann (OP) & M2 (9) =====
  {
    presetKey: 'bld-op-edge-t',
    code: 'BLD-OP01',
    name: 'OP 棱块主公式 · T-Perm (UR ↔ UL)',
    desc: 'Old Pochmann 棱块核心公式：交换缓冲位 UR 与目标位 UL（同时交换 UFR ↔ UBR），配合 Setup 复原全部棱块',
    group: '1.基础逐块法 · OP / M2 (9)',
    alg: "R U R' U' R' F R2 U' R' U' R U R' F'",
    remark: 'OP 棱块标准主公式（缓冲 UR → 目标 UL），Setup 不可动 R/U 面'
  },
  {
    presetKey: 'bld-op-edge-jb',
    code: 'BLD-OP02',
    name: 'OP 棱块直换前棱 · Jb-Perm (UR ↔ UF)',
    desc: 'Old Pochmann 免 Setup 直换前棱：交换缓冲位 UR 与 UF，角块副作用同样为 UFR ↔ UBR',
    group: '1.基础逐块法 · OP / M2 (9)',
    alg: "R U R' F' R U R' U' R' F R2 U' R' U'",
    remark: 'OP 遇到 UF 棱或需避免 Setup 冲突时直接执行'
  },
  {
    presetKey: 'bld-op-edge-ja',
    code: 'BLD-OP03',
    name: 'OP 棱块直换后棱 · Ja-Perm (UR ↔ UB)',
    desc: 'Old Pochmann 免 Setup 直换后棱：交换缓冲位 UR 与 UB，角块副作用保持 UFR ↔ UBR 一致',
    group: '1.基础逐块法 · OP / M2 (9)',
    alg: "R' U2 R U R' U2 L U' R U L'",
    remark: 'OP 遇到 UB 棱免 Setup 直接交换，11 步高稳定手法'
  },
  {
    presetKey: 'bld-op-corner-y',
    code: 'BLD-OP04',
    name: 'OP 角块主公式 · 修正 Y-Perm (UBL ↔ DFR)',
    desc: 'Old Pochmann 角块核心公式（去首尾 F 的 Y-Perm）：交换缓冲角 UBL 与目标角 DFR（同时交换 UL ↔ UB）',
    group: '1.基础逐块法 · OP / M2 (9)',
    alg: "R U' R' U' R U R' F' R U R' U' R' F R",
    remark: 'OP 角块主公式（缓冲 UBL → 目标 DFR），Setup 不可动 U/L/B 面'
  },
  {
    presetKey: 'bld-m2-core',
    code: 'BLD-M201',
    name: 'M2 棱块核心 · 单步中层 (DF ↔ UB)',
    desc: 'M2 盲拧法最核心单步交换：直接交换缓冲棱 DF 与目标棱 UB，偶数次编码后 M 层中心自动归正',
    group: '1.基础逐块法 · OP / M2 (9)',
    alg: 'M2',
    remark: 'M2 基础交换（缓冲 DF → 目标 UB），配对称 Setup 极速复原棱块'
  },
  {
    presetKey: 'bld-m2-uf',
    code: 'BLD-M202',
    name: 'M2 特殊中层 · UF 棱位',
    desc: 'M2 中层特殊位 UF（奇数编码位直接执行；若落在偶数编码位则改执行 DB 公式）',
    group: '1.基础逐块法 · OP / M2 (9)',
    alg: "U2 M' U2 M'",
    remark: '仅 4 步极简 MU，DF → UF → DB 循环并推进 M 层奇偶状态'
  },
  {
    presetKey: 'bld-m2-db',
    code: 'BLD-M203',
    name: 'M2 特殊中层 · DB 棱位',
    desc: 'M2 中层特殊位 DB（与 UF 互为逆公式；偶数位遇到 UF 时也执行此公式）',
    group: '1.基础逐块法 · OP / M2 (9)',
    alg: 'M U2 M U2',
    remark: '4 步 MU，与 UF 公式严格互逆，中层奇偶切换必背'
  },
  {
    presetKey: 'bld-m2-fu',
    code: 'BLD-M204',
    name: 'M2 特殊翻棱 · FU 翻色位',
    desc: 'M2 中层翻色目标位 FU（奇数编码位直接执行；若落在偶数编码位则改执行 BD 公式）',
    group: '1.基础逐块法 · OP / M2 (9)',
    alg: "D M' U R2 U' M U R2 U' D' M2",
    remark: 'WCA 经典 M2 FU 公式，11 步完成翻色中层交换'
  },
  {
    presetKey: 'bld-m2-bd',
    code: 'BLD-M205',
    name: 'M2 特殊翻棱 · BD 翻色位',
    desc: 'M2 中层翻色目标位 BD（与 FU 互为逆公式；偶数位遇到 FU 时也执行此公式）',
    group: '1.基础逐块法 · OP / M2 (9)',
    alg: "M2 D U R2 U' M' U R2 U' M D'",
    remark: 'FU 公式的完整逆序，11 步稳妥归位 BD 翻色棱'
  },

  // ===== 2. Parity (4) =====
  {
    presetKey: 'bld-par-op-ra',
    code: 'BLD-PAR01',
    name: 'OP 标准奇偶 · Ra-Perm (UL↔UB / UFR↔UBR)',
    desc: 'Old Pochmann 棱角均为奇数编码时使用：在棱块复原完后执行一次，抵消 UFR↔UBR 并为角块预置 UL↔UB',
    group: '2.奇偶校验 · Parity (4)',
    alg: "R U' R' U' R U R D R' U' R D' R' U2 R' U'",
    remark: 'OP 最经典奇偶校验（Ra-Perm），在棱块与角块之间执行'
  },
  {
    presetKey: 'bld-par-m2-op',
    code: 'BLD-PAR02',
    name: 'M2 / OP 中层奇偶 (修正 M2 + UL↔UB)',
    desc: 'M2 棱块 + OP 角块组合遇到奇数编码时执行：先将错位 M 层复原并交换 UL↔UB，随后照常执行 OP 角块即可',
    group: '2.奇偶校验 · Parity (4)',
    alg: "D' L2 D M2 D' L2 D",
    remark: 'M2/OP 必备 7 步中层奇偶公式，结构对称极易记忆',
    altAlg: "U' F2 U M2 U' F2 U",
    altRemark: '顶层替代手法（等价状态，可按顺手方向二选一）'
  },
  {
    presetKey: 'bld-par-3style-f',
    code: 'BLD-PAR03',
    name: '3-Style 奇偶 · F-Perm (UF↔UB / UFR↔UBR)',
    desc: 'UF 棱缓冲 + UFR 角缓冲的 3-Style 常见奇偶公式：同时交换 UF↔UB 与 UFR↔UBR',
    group: '2.奇偶校验 · Parity (4)',
    alg: "R' U' F' R U R' U' R' F R2 U' R' U' R U R' U R",
    remark: '标准 F-Perm，配合单步 Setup 可处理多数 UF/UFR 奇偶'
  },
  {
    presetKey: 'bld-par-3style-y',
    code: 'BLD-PAR04',
    name: '3-Style 对角奇偶 · Y-Perm (UF↔UR / UFR↔UBL)',
    desc: 'UF/UFR 缓冲对角奇偶公式（U2 共轭 Y-Perm）：直接交换 UF↔UR 与对角 UFR↔UBL',
    group: '2.奇偶校验 · Parity (4)',
    alg: "U2 F R U' R' U' R U R' F' R U R' U' R' F R F' U2",
    remark: 'UF/UFR 对角角块奇偶收尾，零转体直出'
  },

  // ===== 3. Pure Edge Flip & Corner Twist (4) =====
  {
    presetKey: 'bld-eo-uf-ub',
    code: 'BLD-EO01',
    name: '原地双棱翻色 · 对棱 (UF + UB)',
    desc: '仅原地翻转顶层前棱 UF 与后棱 UB 的色向，不破坏其余 10 个棱块与全部角块',
    group: '3.原地翻棱与翻角 · Flip & Twist (4)',
    alg: "M' U M' U M' U2 M U M U M U2",
    remark: '12 步纯 MU 双棱翻色，节奏极顺且零副作用'
  },
  {
    presetKey: 'bld-eo-uf-ur',
    code: 'BLD-EO02',
    name: '原地双棱翻色 · 邻棱 (UF + UR)',
    desc: '仅原地翻转顶层相邻双棱 UF 与 UR 的色向，其余所有块位置与色向完全不变',
    group: '3.原地翻棱与翻角 · Flip & Twist (4)',
    alg: "R' U2 R2 U R' U' R' U2 r U R U' r'",
    remark: '13 步 WCA 高频相邻双翻棱公式，免 Setup 直接翻邻棱'
  },
  {
    presetKey: 'bld-co-sune-ccw-cw',
    code: 'BLD-CO01',
    name: '原地双角翻色 · 双小鱼 (UFR 逆 + UBR 顺)',
    desc: '仅原地旋转右侧两角：UFR 逆时针翻色、UBR 顺时针翻色，所有棱块与其余六角完全不动',
    group: '3.原地翻棱与翻角 · Flip & Twist (4)',
    alg: "R U2 R' U' R U' R' L' U2 L U L' U L",
    remark: '14 步经典右反小鱼 + 左小鱼组合，盲拧实战极稳'
  },
  {
    presetKey: 'bld-co-comm-cw-ccw',
    code: 'BLD-CO02',
    name: '原地双角翻色 · 交换子 (UFR 顺 + UBR 逆)',
    desc: '纯交换子原地双角翻色 [(R\' D R D\')2, U]：UFR 顺时针、UBR 逆时针；将 U 改为 U2/U\' 可翻任意两顶角',
    group: '3.原地翻棱与翻角 · Flip & Twist (4)',
    alg: "R' D R D' R' D R D' U D R' D' R D R' D' R U'",
    remark: '万能顶层翻角交换子：仅改中间 U 步即可通杀顶层任意两角'
  },

  // ===== 4. 3-Style Edge Commutators (UF Buffer, 4) =====
  {
    presetKey: 'bld-3e-uf-ub-df',
    code: 'BLD-3E01',
    name: '3-Style 棱三循环 · UF → UB → DF',
    desc: '4 步中层交换子 [M\', U2]：纯三循环 UF、UB、DF 三个中层棱，不改变其他任何块',
    group: '4.高频三循环 · 3-Style 棱 (4)',
    alg: "M' U2 M U2",
    remark: '结构 [M\', U2]，3-Style 棱块入门必背 4 步极速循环'
  },
  {
    presetKey: 'bld-3e-uf-ul-ur',
    code: 'BLD-3E02',
    name: '3-Style 棱三循环 · UF → UL → UR (MU 顶层三棱)',
    desc: '7 步纯 MU 顶层三棱循环（MU 版 U-Perm）：纯三循环 UF、UL、UR，零换手高速连拨',
    group: '4.高频三循环 · 3-Style 棱 (4)',
    alg: "M2 U M U2 M' U M2",
    remark: '经典 MU U-Perm，顶层三棱高频 3-Style 必备'
  },
  {
    presetKey: 'bld-3e-uf-ub-fr',
    code: 'BLD-3E03',
    name: '3-Style 棱三循环 · UF → UB → FR',
    desc: '8 步纯交换子 [M\', U R U\']：从 UF 缓冲出发三循环 UF、UB、FR，中层切入与顶层插入无缝衔接',
    group: '4.高频三循环 · 3-Style 棱 (4)',
    alg: "M' U R U' M U R' U'",
    remark: '结构 [M\', U R U\']，经典 M-Layer 插入型 3-Style 范例'
  },
  {
    presetKey: 'bld-3e-uf-ur-dr',
    code: 'BLD-3E04',
    name: '3-Style 棱三循环 · UF → UR → DR',
    desc: '8 步纯交换子 [R\' E\' R, U\']：利用赤道层 E 完成顶层与底层棱的纯三循环（UF、UR、DR）',
    group: '4.高频三循环 · 3-Style 棱 (4)',
    alg: "R' E' R U' R' E R U",
    remark: '结构 [R\' E\' R, U\']，中层 E-Slice 高频实战交换子'
  },

  // ===== 5. 3-Style Corner Commutators (UFR Buffer, 4) =====
  {
    presetKey: 'bld-3c-ufr-dfl-dfr',
    code: 'BLD-3C01',
    name: '3-Style 角三循环 · UFR → DFL → DFR',
    desc: '8 步纯交换子 [R U R\', D]：标准 UFR 缓冲基础角块三循环，将 UFR 插入底层并与 D 层交换',
    group: '5.高频三循环 · 3-Style 角 (4)',
    alg: "R U R' D R U' R' D'",
    remark: '结构 [R U R\', D]，8 步 RUD 纯正交换子，角块三循环基石'
  },
  {
    presetKey: 'bld-3c-ufr-ufl-dfr',
    code: 'BLD-3C02',
    name: '3-Style 角三循环 · UFR → UFL → DFR',
    desc: '8 步纯交换子 [R\' D\' R, U\']：通过 R\' D\' R 插入 DFR 到顶层并与 U 层交换，覆盖 UFR、UFL、DFR',
    group: '5.高频三循环 · 3-Style 角 (4)',
    alg: "R' D' R U' R' D R U",
    remark: '结构 [R\' D\' R, U\']，顶层交换 U 层、底层切入 R\' D\' R 的典范'
  },
  {
    presetKey: 'bld-3c-ufr-ubl-ubr',
    code: 'BLD-3C03',
    name: '3-Style 角三循环 · UFR → UBL → UBR (Aa-Perm)',
    desc: '9 步经典 Aa-Perm 纯角块三循环：原地三循环 UFR、UBL、UBR 三个顶层角块，棱块零干扰',
    group: '5.高频三循环 · 3-Style 角 (4)',
    alg: "R' F R' B2 R F' R' B2 R2",
    remark: '顶层同色向三角纯循环（A9 交换子），3BLD 超高频必背'
  },
  {
    presetKey: 'bld-3c-ufr-dfr-dbr',
    code: 'BLD-3C04',
    name: '3-Style 角三循环 · UFR → DFR → DBR',
    desc: '8 步纯交换子 [R U R\', D\']：UFR 与底层右侧两角 DFR、DBR 构成纯三循环，右手连拨零换手',
    group: '5.高频三循环 · 3-Style 角 (4)',
    alg: "R U R' D' R U' R' D",
    remark: '结构 [R U R\', D\']，与 BLD-3C01 互为方向对称，极易联动记忆'
  }
]

export const BLD_STATES: PresetStateSeed[] = RAW_BLD_CASES.map((c) => {
  const formulas: PresetStateSeed['formulas'] = [
    { content: c.alg, hand: 'middle', remark: c.remark }
  ]
  if (c.altAlg) {
    formulas.push({ content: c.altAlg, hand: 'middle', remark: c.altRemark ?? '' })
  }
  return {
    presetKey: c.presetKey,
    code: c.code,
    name: c.name,
    desc: c.desc,
    group: c.group,
    imageSvg: generateStagedIsoSvgFromAlg(c.alg, 'full'),
    formulas
  }
})
