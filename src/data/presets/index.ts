import type { CubeMode, PresetPackDefinition } from '@/types/domain'
import { generateModuleIconSvg } from '@/core/cfopSvgGenerator'
import { CFOP_LBL_STATES, LBL_GROUPS } from '@/data/presets/cfop3x3/lbl'
import { CFOP_F2L_STATES, F2L_GROUPS } from '@/data/presets/cfop3x3/f2l'
import { CFOP_OLL_STATES, OLL_GROUPS } from '@/data/presets/cfop3x3/oll'
import { CFOP_PLL_STATES, PLL_GROUPS } from '@/data/presets/cfop3x3/pll'
import { ROUX_STATES, ROUX_GROUPS } from '@/data/presets/cfop3x3/roux'
import { CUBE_2X2_PRESET, CUBE_2X2_PRESET_VERSION } from '@/data/presets/cube2x2'
import { CUBE_4X4_PRESET, CUBE_4X4_PRESET_VERSION } from '@/data/presets/cube4x4'

export { CUBE_2X2_PRESET, CUBE_2X2_PRESET_VERSION, CUBE_4X4_PRESET, CUBE_4X4_PRESET_VERSION }

export const CFOP_3X3_PRESET_VERSION = '1.3.0'

export const CFOP_3X3_PRESET: PresetPackDefinition = {
  id: 'cfop-3x3-community',
  version: CFOP_3X3_PRESET_VERSION,
  cubeMode: '3x3',
  modules: [
    {
      key: 'LBL',
      name: '层先法',
      desc: '官方新手七步层先法（Layer-by-Layer，21 个核心入门公式）',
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
    }
  ]
}

export function getPresetPackForMode(mode: CubeMode): PresetPackDefinition {
  if (mode === '2x2') return CUBE_2X2_PRESET
  if (mode === '4x4') return CUBE_4X4_PRESET
  return CFOP_3X3_PRESET
}
