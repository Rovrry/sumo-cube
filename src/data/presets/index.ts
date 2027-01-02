import type { CubeMode, PresetPackDefinition } from '@/types/domain'
import { generateModuleIconSvg } from '@/core/cfopSvgGenerator'
import { CFOP_LBL_STATES, LBL_GROUPS } from '@/data/presets/cfop3x3/lbl'
import { CFOP_F2L_STATES, F2L_GROUPS } from '@/data/presets/cfop3x3/f2l'
import { CFOP_OLL_STATES, OLL_GROUPS } from '@/data/presets/cfop3x3/oll'
import { CFOP_PLL_STATES, PLL_GROUPS } from '@/data/presets/cfop3x3/pll'
import { ROUX_STATES, ROUX_GROUPS } from '@/data/presets/cfop3x3/roux'
import { ZBLS_STATES, ZBLS_GROUPS } from '@/data/presets/cfop3x3/zbls'
import { ZBLL_STATES, ZBLL_GROUPS } from '@/data/presets/cfop3x3/zbll'
import { COLL_STATES, COLL_GROUPS } from '@/data/presets/cfop3x3/coll'
import { WV_STATES, WV_GROUPS } from '@/data/presets/cfop3x3/wv'
import { BLD_STATES, BLD_GROUPS } from '@/data/presets/cfop3x3/bld'
import { CUBE_2X2_PRESET, CUBE_2X2_PRESET_VERSION } from '@/data/presets/cube2x2'
import { CUBE_4X4_PRESET, CUBE_4X4_PRESET_VERSION } from '@/data/presets/cube4x4'

export { CUBE_2X2_PRESET, CUBE_2X2_PRESET_VERSION, CUBE_4X4_PRESET, CUBE_4X4_PRESET_VERSION }

export const CFOP_3X3_PRESET_VERSION = '1.7.0'

export const CFOP_3X3_PRESET: PresetPackDefinition = {
  id: 'cfop-3x3-community',
  version: CFOP_3X3_PRESET_VERSION,
  cubeMode: '3x3',
  modules: [
    {
      key: 'LBL',
      name: '层先法',
      desc: '通用新手七步层先法（Layer-by-Layer，29 态：底色朝上拼十字+小花法、完整 7 态小鱼翻角与免转体归角收尾）',
      color: '#0D9488',
      iconSvg: generateModuleIconSvg('LBL'),
      groups: [...LBL_GROUPS],
      states: CFOP_LBL_STATES
    },
    {
      key: 'F2L',
      name: 'F2L',
      desc: '前两层（First Two Layers，41 态标准速拧公式）',
      color: '#2563EB',
      folder: 'CFOP',
      iconSvg: generateModuleIconSvg('F2L'),
      groups: F2L_GROUPS,
      states: CFOP_F2L_STATES
    },
    {
      key: 'OLL',
      name: 'OLL',
      desc: '顶层朝向（Orientation of Last Layer，57 态完整公式）',
      color: '#4F46E5',
      folder: 'CFOP',
      iconSvg: generateModuleIconSvg('OLL'),
      groups: OLL_GROUPS,
      states: CFOP_OLL_STATES
    },
    {
      key: 'PLL',
      name: 'PLL',
      desc: '顶层归位（Permutation of Last Layer，21 态完整公式）',
      color: '#9333EA',
      folder: 'CFOP',
      iconSvg: generateModuleIconSvg('PLL'),
      groups: PLL_GROUPS,
      states: CFOP_PLL_STATES
    },
    {
      key: 'ROUX',
      name: '桥式 (Roux)',
      desc: '四大主流速拧体系之一：左右建桥 → CMLL 顶角 → LSE 最后六棱（36 态完整速拧公式）',
      color: '#EA580C',
      iconSvg: generateModuleIconSvg('ROUX'),
      groups: [...ROUX_GROUPS],
      states: ROUX_STATES
    },
    {
      key: 'ZBLS',
      name: 'ZBLS',
      desc: 'ZB 体系最后一组 F2L 控棱（24 态精选：入槽同时翻正顶层全部四棱，直通 ZBLL / COLL）',
      color: '#0284C7',
      folder: 'ZB',
      iconSvg: generateModuleIconSvg('ZBLS'),
      groups: [...ZBLS_GROUPS],
      states: ZBLS_STATES
    },
    {
      key: 'ZBLL',
      name: 'ZBLL',
      desc: 'ZB 体系顶层一步复原（42 态高频实战：覆盖 T / U / L / H / Pi / Sune / AS 七大形态）',
      color: '#DB2777',
      folder: 'ZB',
      iconSvg: generateModuleIconSvg('ZBLL'),
      groups: [...ZBLL_GROUPS],
      states: ZBLL_STATES
    },
    {
      key: 'COLL',
      name: 'COLL',
      desc: '顶层十字已好一步归正四角（40 态全覆盖，ZBLL 识别基石与 EPLL 提速利器）',
      color: '#059669',
      iconSvg: generateModuleIconSvg('COLL'),
      groups: [...COLL_GROUPS],
      states: COLL_STATES
    },
    {
      key: 'WV',
      name: 'WV (冬季变体)',
      desc: 'Winter Variation 最后连体对入槽直接跳 OLL（12 态核心实战公式）',
      color: '#D97706',
      iconSvg: generateModuleIconSvg('WV'),
      groups: [...WV_GROUPS],
      states: WV_STATES
    },
    {
      key: 'BLD',
      name: '盲拧 (3BLD)',
      desc: 'WCA 三阶盲拧核心公式（25 态：OP / M2 逐块法、奇偶校验、原地翻棱翻角与 UF/UFR 3-Style 交换子）',
      color: '#0891B2',
      iconSvg: generateModuleIconSvg('BLD'),
      groups: [...BLD_GROUPS],
      states: BLD_STATES
    }
  ]
}

export function getPresetPackForMode(mode: CubeMode): PresetPackDefinition {
  if (mode === '2x2') return CUBE_2X2_PRESET
  if (mode === '4x4') return CUBE_4X4_PRESET
  return CFOP_3X3_PRESET
}
