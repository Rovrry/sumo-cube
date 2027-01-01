import type { AppLocale, CubeMode, ModuleRecord } from '@/types/domain'

export type AiAssistantSkillId = 'formula-add' | 'formula-delete' | 'formula-rename'

export interface AiSkillPromptContext {
  activeMode: CubeMode
  existingModules: readonly ModuleRecord[]
  libraryInventorySummary?: string
}

export interface AiAssistantSkillDefinition {
  id: AiAssistantSkillId
  nameZh: string
  nameEn: string
  descriptionZh: string
  descriptionEn: string
  /** Whether this skill needs the Dexie all-modes inventory summary injected on demand. */
  needsLibraryInventory: boolean
  buildPrompt: (locale: AppLocale, ctx: AiSkillPromptContext) => string
}

export interface RecentSkillHintMessage {
  role: 'user' | 'assistant'
  content: string
  loadedSkills?: AiAssistantSkillId[]
}

const ADD_ZH_RE =
  /(?:(?:添加|新增|加入|补充|录入|写入|写进|存进|存入|保存|收藏|创建|新建|塞进|放进|收录|入库)[^\n]{0,20}(?:公式|算法|图案|花式|状态|体系|模块|分组|合集|手法|OLL|PLL|F2L|CLL|Ortega|LBL|层先|桥式|Roux|ZB|四阶|三阶|二阶|库))|(?:(?:公式|算法|图案|花式|状态|体系|模块|分组|手法)[^\n]{0,16}(?:添加|新增|加入|加到|写进|存进|存入|录入|放进|补充|加进|入库|收藏|保存))|(?:帮我加|给我加|加一条|加个|补一条|补个|录入一条|写入公式库|加进公式库|添加到公式库|加入公式库|保存到公式库|存进公式库)/i

const ADD_EN_RE =
  /\b(?:add|insert|create|save|append|import|store|put)\b[^\n]{0,36}\b(?:formula|formulas|alg|algs|algorithm|algorithms|case|cases|state|module|pattern|oll|pll|f2l|cll|ortega|library)\b/i

const DELETE_ZH_RE =
  /(?:(?:删除|删掉|移除|清除|清空|干掉|去掉|删去|抹掉|清理)[^\n]{0,24}(?:公式|算法|状态|体系|模块|分组|合集|图案|公式库|库|2x2|3x3|4x4|2×2|3×3|4×4|二阶|三阶|四阶|OLL|PLL|F2L|CLL|Ortega|Yau|Parity|LBL|层先|桥式|Roux|ZB|内置|自定义))|(?:(?:公式|状态|体系|模块|分组|公式库|2x2|3x3|4x4|2×2|3×3|4×4|二阶|三阶|四阶)[^\n]{0,16}(?:删除|删掉|移除|清空|清除|去掉|不要了))|(?:帮我删|给我删|删一下|删了它|删掉它|清空库)/i

const DELETE_EN_RE =
  /\b(?:delete|remove|clear|drop|wipe|erase)\b[^\n]{0,36}\b(?:formula|formulas|alg|algs|algorithm|case|state|module|set|group|library|2x2|3x3|4x4|oll|pll|f2l|cll|ortega|yau|parity)\b/i

const RENAME_ZH_RE =
  /(?:重命名|改名|改个名|换个名|改名称|修改名称|修改名字|更改名称|更改名字|改叫|改成叫|重新命名|换名|改称)|(?:(?:把|将)[^\n]{1,28}(?:名字|名称|标题|体系|模块|分组|状态|公式库|库|OLL|PLL|F2L|CLL|Ortega|Yau|Parity|LBL|层先|桥式|Roux|ZB)[^\n]{0,18}(?:改成|改为|改名|重命名|叫作|叫做|换成|设为))|(?:(?:名称|名字|标题)[^\n]{0,10}(?:改成|改为|换成))/i

const RENAME_EN_RE =
  /\b(?:rename|retitle)\b|\b(?:change|update|edit)\b[^\n]{0,24}\b(?:name|title)\b[^\n]{0,28}\b(?:module|set|group|state|case|library|formula|oll|pll|f2l|cll|ortega|yau|parity)\b/i

const FOLLOWUP_CONFIRM_RE =
  /^(?:好[的吧呀]?|行|可以|确认|执行|继续|就这么办|就按这个|帮我执行|加上|加吧|写入|入库|加进去|删掉吧|删吧|确认删除|改吧|改名吧|确认改名|改一下|ok|yes|sure|confirm|apply|do it|go ahead)[\s!！。,.?？]*$/i

export const AI_ASSISTANT_SKILLS: Record<AiAssistantSkillId, AiAssistantSkillDefinition> = {
  'formula-add': {
    id: 'formula-add',
    nameZh: '添加公式',
    nameEn: 'Add Formula',
    descriptionZh: '向 2×2 / 3×3 / 4×4 公式库自动新增体系、分组、状态与校验通过的公式',
    descriptionEn: 'Add validated 2x2 / 3x3 / 4x4 algorithms, cases, and modules to the library',
    needsLibraryInventory: true,
    buildPrompt: (locale, ctx) => {
      const modList =
        ctx.existingModules.map((m) => `${m.name}${m.type === 'custom' ? '(自定义)' : ''}`).join(', ') ||
        'LBL, F2L, OLL, PLL'
      if (locale === 'en-US') {
        return [
          '[Skill Loaded: formula-add]',
          `Current mode (${ctx.activeMode}) modules: ${modList}.`,
          'To ADD formulas/cases/modules, append ONE fenced JSON block with language tag `sumo-formulas`:',
          '```sumo-formulas',
          '{',
          '  "autoAdd": true,',
          '  "items": [',
          '    {',
          '      "cubeMode": "3x3",',
          '      "moduleName": "OLL",',
          '      "setName": "Lefty Mirror",',
          '      "code": "OLL-27L",',
          '      "stateName": "Left Sune",',
          '      "desc": "Smooth left-hand Sune alternative",',
          '      "formula": "L\' U\' L U\' L\' U2 L",',
          '      "hand": "middle",',
          '      "remark": "Lefty mirror execution"',
          '    }',
          '  ]',
          '}',
          '```',
          'Naming rules:',
          '- `moduleName`: reuse an existing module name whenever possible; never prefix with "AI".',
          '- `setName`: use a concise semantic group name (or leave empty if not needed); never use filler like "AI Custom".',
          '- `code`: short standardized `PREFIX-TAG` (<= 12 chars, e.g. `PAT-01`, `OLL-27L`, `PLL-T`, `ALG-01`); never long CamelCase like `Pattern-CubeInCube`.',
          '- `stateName`: clean concise case title without repeating `code`.',
          'Notation rules: strictly use space-separated WCA notation valid for target cubeMode (2x2: U R F D L B x y z; 3x3: + M E S Rw/r; 4x4: + 2R 2U etc.).'
        ].join('\n')
      }
      return [
        '【已按需加载技能：添加公式（formula-add）】',
        `当前阶数（${ctx.activeMode}）已有公式体系：${modList}。`,
        '请在回复末尾附带唯一一个语言标记为 `sumo-formulas` 的 JSON 代码块以写入公式库：',
        '```sumo-formulas',
        '{',
        '  "autoAdd": true,',
        '  "items": [',
        '    {',
        '      "cubeMode": "3x3",',
        '      "moduleName": "OLL",',
        '      "setName": "左手镜像",',
        '      "code": "OLL-27L",',
        '      "stateName": "左手小鱼",',
        '      "desc": "适合左手顺手执行的小鱼手法",',
        '      "formula": "L\' U\' L U\' L\' U2 L",',
        '      "hand": "middle",',
        '      "remark": "左手镜像起手"',
        '    }',
        '  ]',
        '}',
        '```',
        '命名规范（保持与内置公式库风格一致）：',
        '- `moduleName`：优先精确复用已有体系名（如 OLL、PLL、F2L、层先法、花式图案、Ortega、CLL、四阶特殊情况）；仅新建全新体系时使用简短名称，严禁带「AI」前缀；',
        '- `setName`：优先复用已有分组或按形态/手法起简短语义名（如「经典图案」「左手镜像」），不要使用「AI 推荐公式」「AI 自定义」等泛称；无需细分可留空；',
        '- `code`：使用简短规范编号 `体系缩写-序号或简码`（不超过 12 字符，如 `PAT-01`、`OLL-27L`、`PLL-T`、`F2L-15`、`ALG-01`），严禁使用冗长英文驼峰拼接（如 `Pattern-CubeInCube`）；',
        '- `stateName`：简洁直观的中文名称（不超过 16 字，如「六面回字」「左手小鱼」），不要重复拼接编号或冗余英文括号翻译。',
        '符号规范（每步用空格分隔，确保通过校验与 3D 演示）：',
        '- 2x2：仅使用 U R F D L B（含 \'、2）及整体转动 x y z；',
        '- 3x3：使用 U R F D L B、中层 M E S、双层 Rw Lw Uw Dw Fw Bw（或 r l u d f b）、x y z；',
        '- 4x4：支持三阶符号及 Rw Lw Uw Dw Fw Bw、2R 2L 2U 2D 2F 2B。'
      ].join('\n')
    }
  },

  'formula-delete': {
    id: 'formula-delete',
    nameZh: '删除公式',
    nameEn: 'Delete Formula',
    descriptionZh: '自由删除内置或自定义的公式、状态、体系或清空整阶公式库',
    descriptionEn: 'Delete built-in or custom formulas, cases, modules, or clear a cube mode library',
    needsLibraryInventory: true,
    buildPrompt: (locale) => {
      if (locale === 'en-US') {
        return [
          '[Skill Loaded: formula-delete]',
          'To DELETE formulas, cases, modules, or an entire puzzle mode library (both built-in and custom are allowed), append ONE fenced JSON block with language tag `sumo-delete`:',
          '```sumo-delete',
          '{',
          '  "autoDelete": true,',
          '  "items": [',
          '    {',
          '      "cubeMode": "3x3",',
          '      "targetType": "state",',
          '      "moduleName": "OLL",',
          '      "code": "OLL-21",',
          '      "stateName": "OLL 21",',
          '      "formula": "",',
          '      "reason": "Delete requested case"',
          '    }',
          '  ]',
          '}',
          '```',
          '`targetType` can be `"formula"` (one algorithm), `"state"` (case + its algorithms), `"module"` (one module/system), or `"mode"` (clear ALL modules in target `cubeMode`, e.g. deleting the entire 4x4 library).'
        ].join('\n')
      }
      return [
        '【已按需加载技能：删除公式（formula-delete）】',
        '请在回复末尾附带唯一一个语言标记为 `sumo-delete` 的 JSON 代码块以删除目标（内置与自定义均支持自由删除）：',
        '```sumo-delete',
        '{',
        '  "autoDelete": true,',
        '  "items": [',
        '    {',
        '      "cubeMode": "3x3",',
        '      "targetType": "state",',
        '      "moduleName": "OLL",',
        '      "code": "OLL-21",',
        '      "stateName": "OLL 21",',
        '      "formula": "",',
        '      "reason": "按用户要求删除该公式状态"',
        '    }',
        '  ]',
        '}',
        '```',
        '其中 `targetType` 可选：`"formula"`（单条公式）、`"state"`（状态及其公式）、`"module"`（某个公式体系）、`"mode"`（清空整个阶数的全部公式库，例如删除 4x4 公式库直接使用 `{"cubeMode":"4x4","targetType":"mode"}`）。'
      ].join('\n')
    }
  },

  'formula-rename': {
    id: 'formula-rename',
    nameZh: '重命名公式库',
    nameEn: 'Rename Library',
    descriptionZh: '重命名公式库中的体系（模块）、状态分组或具体公式状态名称（内置与自定义均支持）',
    descriptionEn: 'Rename built-in or custom modules, case groups (sets), and case states in the library',
    needsLibraryInventory: true,
    buildPrompt: (locale) => {
      if (locale === 'en-US') {
        return [
          '[Skill Loaded: formula-rename]',
          'You have full permission to RENAME built-in or custom modules (systems), case groups (sets), and states in the formula library. Append ONE fenced JSON block with language tag `sumo-rename`:',
          '```sumo-rename',
          '{',
          '  "autoRename": true,',
          '  "items": [',
          '    {',
          '      "cubeMode": "3x3",',
          '      "targetType": "module",',
          '      "moduleName": "OLL",',
          '      "newName": "OLL Top Orientation",',
          '      "newDesc": "",',
          '      "reason": "Rename module as requested"',
          '    }',
          '  ]',
          '}',
          '```',
          '`targetType` can be `"module"` (rename a module/system via `moduleName` -> `newName`), `"set"` (rename a group via `moduleName` + `setName` -> `newName`), or `"state"` (rename a case via `moduleName` + `code`/`stateName` -> `newName`, optional `newCode` / `newDesc`).'
        ].join('\n')
      }
      return [
        '【已按需加载技能：重命名公式库（formula-rename）】',
        '你已获得公式库重命名权限（内置与自定义体系、分组、状态均支持重命名）。请在回复末尾附带唯一一个语言标记为 `sumo-rename` 的 JSON 代码块：',
        '```sumo-rename',
        '{',
        '  "autoRename": true,',
        '  "items": [',
        '    {',
        '      "cubeMode": "3x3",',
        '      "targetType": "module",',
        '      "moduleName": "OLL",',
        '      "newName": "顶层翻色 OLL",',
        '      "newDesc": "",',
        '      "reason": "按用户要求重命名公式体系"',
        '    }',
        '  ]',
        '}',
        '```',
        '其中 `targetType` 可选：',
        '- `"module"`：重命名公式体系（必填 `moduleName` 与 `newName`，可选 `newDesc`）；',
        '- `"set"`：重命名状态分组（必填 `setName` 与 `newName`，建议附带所属 `moduleName`）；',
        '- `"state"`：重命名公式状态（必填 `stateName` 或 `code` 以及 `newName`，可选 `newCode`、`newDesc`）。'
      ].join('\n')
    }
  }
}

export function getSkillDisplayName(id: AiAssistantSkillId, locale: AppLocale): string {
  const def = AI_ASSISTANT_SKILLS[id]
  return locale === 'en-US' ? def.nameEn : def.nameZh
}

function matchDirectSkills(text: string): AiAssistantSkillId[] {
  const trimmed = text.trim()
  if (!trimmed) return []
  const matched: AiAssistantSkillId[] = []
  if (ADD_ZH_RE.test(trimmed) || ADD_EN_RE.test(trimmed)) {
    matched.push('formula-add')
  }
  if (DELETE_ZH_RE.test(trimmed) || DELETE_EN_RE.test(trimmed)) {
    matched.push('formula-delete')
  }
  if (RENAME_ZH_RE.test(trimmed) || RENAME_EN_RE.test(trimmed)) {
    matched.push('formula-rename')
  }
  return matched
}

/**
 * Dynamically determines which formula-library skills are needed for the current user turn.
 * Returns an empty array for normal cubing Q&A / casual chat so ZERO skill prompt instructions pollute the model.
 */
export function resolveTriggeredAiSkills(
  userText: string,
  recentMessages: readonly RecentSkillHintMessage[] = []
): AiAssistantSkillId[] {
  const direct = matchDirectSkills(userText)
  if (direct.length > 0) return direct

  // Short confirmation follow-up (e.g. "加上吧" / "确认删除" / "改吧") inherits only the relevant skill from recent turns
  const trimmed = userText.trim()
  if (trimmed.length <= 28 && FOLLOWUP_CONFIRM_RE.test(trimmed)) {
    const inherited = new Set<AiAssistantSkillId>()
    if (/加|写|入库/.test(trimmed)) inherited.add('formula-add')
    if (/删/.test(trimmed)) inherited.add('formula-delete')
    if (/改|重命名/.test(trimmed)) inherited.add('formula-rename')
    if (inherited.size > 0) return Array.from(inherited)

    for (let i = recentMessages.length - 1; i >= Math.max(0, recentMessages.length - 3); i--) {
      const m = recentMessages[i]
      if (m.loadedSkills && m.loadedSkills.length > 0) {
        return [...m.loadedSkills]
      }
      const fromPrev = matchDirectSkills(m.content)
      if (fromPrev.length > 0) return fromPrev
    }
  }

  return []
}

export interface BuiltAiSkillPrompt {
  systemPrompt: string
  corePrompt: string
  skillPrompt: string
  loadedSkills: AiAssistantSkillId[]
}

/**
 * Builds the minimal core coaching prompt and appends ONLY the triggered on-demand skills.
 * When `triggeredSkills` is empty, ZERO formula JSON schemas or library inventory dumps are injected.
 */
export function buildAiAssistantPromptWithSkills(params: {
  locale: AppLocale
  activeMode: CubeMode
  existingModules: readonly ModuleRecord[]
  libraryInventorySummary?: string
  triggeredSkills?: readonly AiAssistantSkillId[]
}): BuiltAiSkillPrompt {
  const corePrompt =
    params.locale === 'en-US'
      ? [
          "You are SuMo AI Cubing Coach inside the SuMo Rubik's Cube app.",
          `Current active cube mode: ${params.activeMode}.`,
          'Answer user questions about speedcubing, fingertricks, lookahead, CFOP/Roux/Ortega/4x4 parity, and cube patterns concisely and accurately.'
        ].join('\n')
      : [
          '你是「素魔 SuMo」魔方应用内置的 AI 魔方教练助手。',
          `用户当前所在魔方阶数：${params.activeMode}。`,
          '请用简洁、专业、易懂的中文回答用户的魔方手法、观察、CFOP/桥式/层先/二阶/四阶特殊情况或花式图案问题。'
        ].join('\n')

  const loadedSkills = Array.from(new Set(params.triggeredSkills ?? []))
  if (loadedSkills.length === 0) {
    return {
      systemPrompt: corePrompt,
      corePrompt,
      skillPrompt: '',
      loadedSkills: []
    }
  }

  const skillCtx: AiSkillPromptContext = {
    activeMode: params.activeMode,
    existingModules: params.existingModules,
    libraryInventorySummary: params.libraryInventorySummary
  }

  const skillBlocks: string[] = []
  if (params.libraryInventorySummary?.trim()) {
    skillBlocks.push(params.libraryInventorySummary.trim())
  }
  for (const skillId of loadedSkills) {
    const def = AI_ASSISTANT_SKILLS[skillId]
    if (def) {
      skillBlocks.push(def.buildPrompt(params.locale, skillCtx))
    }
  }

  const skillPrompt = skillBlocks.join('\n\n')
  return {
    systemPrompt: `${corePrompt}\n\n${skillPrompt}`,
    corePrompt,
    skillPrompt,
    loadedSkills
  }
}
