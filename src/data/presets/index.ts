import type { PresetPackDefinition } from '@/types/domain'
import { generateModuleIconSvg } from '@/core/cfopSvgGenerator'
import { CFOP_F2L_STATES, F2L_GROUPS } from '@/data/presets/cfop3x3/f2l'
import { CFOP_OLL_STATES, OLL_GROUPS } from '@/data/presets/cfop3x3/oll'
import { CFOP_PLL_STATES, PLL_GROUPS } from '@/data/presets/cfop3x3/pll'

export const CFOP_3X3_PRESET_VERSION = '1.0.0'

export const CFOP_3X3_PRESET: PresetPackDefinition = {
  id: 'cfop-3x3-community',
  version: CFOP_3X3_PRESET_VERSION,
  cubeMode: '3x3',
  modules: [
    {
      key: 'F2L',
      name: 'F2L',
      desc: '前两层（First Two Layers，41 态标准速拧公式）',
      color: '#2563EB',
      iconSvg: generateModuleIconSvg('F2L'),
      groups: F2L_GROUPS,
      states: CFOP_F2L_STATES
    },
    {
      key: 'OLL',
      name: 'OLL',
      desc: '顶层朝向（Orientation of Last Layer，57 态完整公式）',
      color: '#4F46E5',
      iconSvg: generateModuleIconSvg('OLL'),
      groups: OLL_GROUPS,
      states: CFOP_OLL_STATES
    },
    {
      key: 'PLL',
      name: 'PLL',
      desc: '顶层归位（Permutation of Last Layer，21 态完整公式）',
      color: '#9333EA',
      iconSvg: generateModuleIconSvg('PLL'),
      groups: PLL_GROUPS,
      states: CFOP_PLL_STATES
    }
  ]
}
