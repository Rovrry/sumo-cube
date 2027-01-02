import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { createPinia, setActivePinia } from 'pinia'
import AiAssistantModal from '@/components/ai/AiAssistantModal.vue'
import { db } from '@/db'
import { restoreMissingPresets } from '@/db/seed'
import {
  buildAiAssistantPromptWithSkills,
  resolveTriggeredAiSkills
} from '@/core/aiAssistantSkills'
import {
  applySingleDeleteProposal,
  applySingleFormulaProposal,
  applySingleRenameProposal,
  parseAiAssistantReply
} from '@/core/aiFormulaAssistant'
import {
  DEFAULT_CONTEXT_WINDOW_TOKENS,
  inferModelContextWindow,
  useAiAssistantStore
} from '@/stores/aiAssistantStore'
import { useLibraryStore } from '@/stores/libraryStore'
import { useSmartCubeStore } from '@/stores/smartCubeStore'
import { cleanReasoningText, renderAiMarkdownToHtml } from '@/utils/aiMarkdown'
import {
  resetLocalAiGatewayForTests,
  runLocalAiCompletion,
  saveLocalAiConfig
} from '@/utils/mobileAiGateway'
import { platformBridge } from '@/utils/platformBridge'

describe('AI Formula Assistant (Add / Delete / Model & Depth Switcher) & SmartCube Guards', () => {
  beforeEach(async () => {
    localStorage.clear()
    resetLocalAiGatewayForTests()
    setActivePinia(createPinia())
    await db.delete()
    await db.open()
  })

  it('parses sumo-formulas JSON blocks and validates WCA notation per cube mode', () => {
    const raw = [
      '给你整理了一条三阶六面回字花式公式和一条非法测试公式：',
      '```sumo-formulas',
      JSON.stringify({
        autoAdd: true,
        items: [
          {
            cubeMode: '3x3',
            moduleName: '花式图案',
            setName: 'AI 推荐公式',
            code: 'PAT-CUBE',
            stateName: '六面回字',
            desc: '经典魔方中魔方花式',
            formula: "F L F U' R U F2 L2 U' L' B D' B' L2 U",
            hand: 'middle',
            remark: '三阶经典图案'
          },
          {
            cubeMode: '2x2',
            moduleName: 'Ortega',
            code: 'BAD-1',
            stateName: '无效符号',
            formula: 'M2 E2 S2'
          }
        ]
      }),
      '```'
    ].join('\n')

    const parsed = parseAiAssistantReply(raw, '3x3')
    expect(parsed.displayText).toContain('六面回字')
    expect(parsed.displayText).not.toContain('sumo-formulas')
    expect(parsed.autoAddRequested).toBe(true)
    expect(parsed.proposals).toHaveLength(2)
    expect(parsed.proposals[0].valid).toBe(true)
    expect(parsed.proposals[0].formattedFormula).toContain('F2')
    expect(parsed.proposals[1].valid).toBe(false)
    expect(parsed.proposals[1].status).toBe('error')
  })

  it('autonomously adds, deduplicates, and deletes both custom and built-in formulas/states/modules without auto-resurrecting', async () => {
    const library = useLibraryStore()
    await library.loadMode('3x3')

    const parsedAdd = parseAiAssistantReply(
      [
        '已添加花式公式：',
        '```sumo-formulas',
        JSON.stringify({
          autoAdd: true,
          items: [
            {
              cubeMode: '3x3',
              moduleName: 'AI 花式图案',
              setName: 'AI 推荐公式',
              code: 'PAT-CHECKER',
              stateName: '六面棋盘',
              desc: '经典六面棋盘图案',
              formula: 'M2 E2 S2',
              hand: 'middle',
              remark: '三步完成棋盘格'
            }
          ]
        }),
        '```'
      ].join('\n'),
      '3x3'
    )

    const firstResult = await applySingleFormulaProposal(parsedAdd.proposals[0], library)
    expect(firstResult.status).toBe('added')
    expect(firstResult.targetModuleId).toBeDefined()
    expect(firstResult.targetStateId).toBeDefined()

    // Verify AI-added state automatically received a valid colored cube SVG legend icon (no blank Box fallback!)
    const createdState = library.states.find((s) => s.id === firstResult.targetStateId)
    expect(createdState?.imageType).toBe('svg')
    expect(createdState?.image).toContain('<svg')
    expect(createdState?.image).toContain('<polygon')

    // Duplicate detection
    const dupResult = await applySingleFormulaProposal(parsedAdd.proposals[0], library)
    expect(dupResult.status).toBe('duplicate')

    // Delete specific formula
    const parsedDelFormula = parseAiAssistantReply(
      [
        '正在删除该公式：',
        '```sumo-delete',
        JSON.stringify({
          autoDelete: true,
          items: [
            {
              cubeMode: '3x3',
              targetType: 'formula',
              moduleName: 'AI 花式图案',
              code: 'PAT-CHECKER',
              stateName: '六面棋盘',
              formula: 'M2 E2 S2',
              reason: '按用户要求移除'
            }
          ]
        }),
        '```'
      ].join('\n'),
      '3x3'
    )
    expect(parsedDelFormula.deleteProposals).toHaveLength(1)
    const delFormulaRes = await applySingleDeleteProposal(parsedDelFormula.deleteProposals[0], library)
    expect(delFormulaRes.status).toBe('deleted')
    expect(library.getFormulasByState(firstResult.targetStateId!)).toHaveLength(0)

    // Delete custom module
    const parsedDelMod = parseAiAssistantReply(
      [
        '正在删除自定义体系：',
        '```sumo-delete',
        JSON.stringify({
          autoDelete: true,
          items: [
            {
              cubeMode: '3x3',
              targetType: 'module',
              moduleName: 'AI 花式图案',
              reason: '清理自定义体系'
            }
          ]
        }),
        '```'
      ].join('\n'),
      '3x3'
    )
    const delModRes = await applySingleDeleteProposal(parsedDelMod.deleteProposals[0], library)
    expect(delModRes.status).toBe('deleted')
    expect(library.modules.some((m) => m.name === 'AI 花式图案')).toBe(false)

    // Delete built-in state (e.g. PLL-T) and built-in official module (OLL) freely
    const parsedDelBuiltInState = parseAiAssistantReply(
      [
        '```sumo-delete',
        JSON.stringify({
          autoDelete: true,
          items: [{ cubeMode: '3x3', targetType: 'state', moduleName: 'PLL', code: 'PLL-T', stateName: 'T-Perm' }]
        }),
        '```'
      ].join('\n'),
      '3x3'
    )
    const delBuiltInStateRes = await applySingleDeleteProposal(parsedDelBuiltInState.deleteProposals[0], library)
    expect(delBuiltInStateRes.status).toBe('deleted')
    expect(library.states.some((s) => s.code === 'PLL-T')).toBe(false)

    const parsedDelBuiltIn = parseAiAssistantReply(
      [
        '```sumo-delete',
        JSON.stringify({
          autoDelete: true,
          items: [{ cubeMode: '3x3', targetType: 'module', moduleName: 'OLL' }]
        }),
        '```'
      ].join('\n'),
      '3x3'
    )
    const delBuiltInModRes = await applySingleDeleteProposal(parsedDelBuiltIn.deleteProposals[0], library)
    expect(delBuiltInModRes.status).toBe('deleted')
    expect(delBuiltInModRes.statusMessage).toContain('内置')
    expect(library.modules.some((m) => m.name === 'OLL')).toBe(false)

    // Deleting ALL modules in 2x2 must NOT auto-resurrect them on loadMode(), while restoreMissingPresets can bring them back
    await library.loadMode('2x2')
    const all2x2Ids = library.modules.map((m) => m.id!).filter(Boolean)
    expect(all2x2Ids.length).toBeGreaterThan(0)
    for (const id of all2x2Ids) {
      await library.deleteModuleCascade(id)
    }
    expect(library.modules).toHaveLength(0)
    await library.loadMode('2x2')
    expect(library.modules).toHaveLength(0)

    await restoreMissingPresets('2x2')
    await library.loadMode('2x2')
    expect(library.modules.length).toBeGreaterThan(0)
  })

  it('supports switching channels, models, and thinking depth inside AI chat and executes AI add/delete replies', async () => {
    const library = useLibraryStore()
    await library.loadMode('3x3')

    saveLocalAiConfig({
      enabled: true,
      presetId: 'deepseek',
      protocol: 'openai-compat',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
      thinkingDepth: 'off',
      pauseThresholdMode: 'auto',
      customPauseThresholdMs: 400,
      activeChannelId: 'ch-ds',
      channels: [
        {
          id: 'ch-ds',
          name: 'DeepSeek',
          presetId: 'deepseek',
          protocol: 'openai-compat',
          baseUrl: 'https://api.deepseek.com/v1',
          model: 'deepseek-chat',
          thinkingDepth: 'off',
          apiKey: 'sk-test-ds-1234'
        },
        {
          id: 'ch-custom',
          name: 'Custom Relay',
          presetId: 'custom',
          protocol: 'openai-compat',
          baseUrl: 'https://api.example.com/v1',
          model: 'o3-mini',
          thinkingDepth: 'medium',
          supportedThinkingLevels: ['off', 'low', 'medium', 'high'],
          apiKey: 'sk-test-relay-5678'
        }
      ]
    })

    const smartStore = useSmartCubeStore()
    await smartStore.loadAiConfig()
    const assistant = useAiAssistantStore()

    // Switch channel -> automatically reflects gateway thinking levels & channel model
    await assistant.switchChannel('ch-custom')
    expect(smartStore.aiConfig.activeChannelId).toBe('ch-custom')
    expect(smartStore.aiConfig.model).toBe('o3-mini')
    expect(assistant.isGatewayProvidedDepth).toBe(true)
    expect(assistant.availableThinkingOptions.map((o) => o.id)).toEqual(['off', 'low', 'medium', 'high'])

    // Switch thinking depth & model inside chat
    await assistant.setThinkingDepth('high')
    expect(assistant.effectiveThinkingDepth).toBe('high')
    expect(smartStore.aiConfig.thinkingDepth).toBe('high')

    await assistant.switchModel('gpt-5-thinking', ['off', 'low', 'high'])
    expect(smartStore.aiConfig.model).toBe('gpt-5-thinking')
    expect(assistant.availableThinkingOptions.map((o) => o.id)).toEqual(['off', 'low', 'high'])

    // Send chat message -> passes selected thinkingDepthOverride & records model + depth on reply
    const bridge = platformBridge as Required<typeof platformBridge>
    const llmSpy = vi.spyOn(bridge, 'runAiCompletion').mockResolvedValue({
      ok: true,
      model: 'gpt-5-thinking',
      protocol: 'openai-compat',
      thinkingDepth: 'high',
      latencyMs: 410,
      content: [
        '已为你补充左手小鱼到 OLL！',
        '```sumo-formulas',
        JSON.stringify({
          autoAdd: true,
          items: [
            {
              cubeMode: '3x3',
              moduleName: 'OLL',
              setName: 'AI 推荐公式',
              code: 'OLL-Sune-Left',
              stateName: '左手小鱼替代',
              desc: '顺手左手镜像小鱼',
              formula: "L' U' L U' L' U2 L",
              hand: 'middle',
              remark: '左手执行'
            }
          ]
        }),
        '```'
      ].join('\n')
    })

    const reply = await assistant.sendMessage('帮我加一个左手小鱼替代公式到 OLL')
    expect(llmSpy).toHaveBeenCalledWith(
      expect.any(String),
      '帮我加一个左手小鱼替代公式到 OLL',
      expect.objectContaining({ thinkingDepthOverride: 'high' })
    )
    expect(reply?.model).toBe('gpt-5-thinking')
    expect(reply?.thinkingDepth).toBe('high')
    expect(reply?.proposals?.[0].status).toBe('added')
    expect(library.states.some((s) => s.code === 'OLL-Sune-Left')).toBe(true)

    // Now ask AI to delete that custom state
    llmSpy.mockResolvedValueOnce({
      ok: true,
      model: 'gpt-5-thinking',
      protocol: 'openai-compat',
      thinkingDepth: 'high',
      latencyMs: 280,
      content: [
        '已按要求帮你删除左手小鱼替代！',
        '```sumo-delete',
        JSON.stringify({
          autoDelete: true,
          items: [
            {
              cubeMode: '3x3',
              targetType: 'state',
              moduleName: 'OLL',
              code: 'OLL-Sune-Left',
              stateName: '左手小鱼替代',
              reason: '按用户要求移除'
            }
          ]
        }),
        '```'
      ].join('\n')
    })

    const delReply = await assistant.sendMessage('帮我删掉左手小鱼替代')
    expect(delReply?.deleteProposals?.[0].status).toBe('deleted')
    expect(library.states.some((s) => s.code === 'OLL-Sune-Left')).toBe(false)

    llmSpy.mockRestore()
  })

  it('blocks SmartCube AI solve analysis cleanly when draftSolution is empty', async () => {
    saveLocalAiConfig({
      enabled: true,
      presetId: 'deepseek',
      protocol: 'openai-compat',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
      thinkingDepth: 'off',
      pauseThresholdMode: 'auto',
      customPauseThresholdMs: 400,
      apiKey: 'sk-test-empty-guard-1234'
    })

    const smartStore = useSmartCubeStore()
    await smartStore.loadAiConfig()
    smartStore.draftSolution = ''

    const bridge = platformBridge as Required<typeof platformBridge>
    const llmSpy = vi.spyOn(bridge, 'runAiCompletion')
    const report = await smartStore.runAiSolveAnalysis()
    expect(report).toBeNull()
    expect(smartStore.aiError).toContain('复原步骤为空')
    expect(llmSpy).not.toHaveBeenCalled()
    llmSpy.mockRestore()
  })

  it('deletes entire 4x4 library cleanly via AI even from 3x3 mode and handles 4×4 unicode + Yau aliases', async () => {
    const library = useLibraryStore()
    await library.loadMode('3x3')

    // Case A: Delete single 4x4 module using "4×4" unicode multiply sign & alias "Yau"
    const parsedYau = parseAiAssistantReply(
      [
        '```sumo-delete',
        JSON.stringify({
          autoDelete: true,
          items: [{ cubeMode: '4×4', targetType: 'module', moduleName: 'Yau' }]
        }),
        '```'
      ].join('\n'),
      '3x3'
    )
    expect(parsedYau.deleteProposals[0].cubeMode).toBe('4x4')
    const yauRes = await applySingleDeleteProposal(parsedYau.deleteProposals[0], library)
    expect(yauRes.status).toBe('deleted')

    // Case B: Delete entire remaining 4x4 formula library using targetType "mode" or generic "4x4公式库"
    const parsedAll4x4 = parseAiAssistantReply(
      [
        '```sumo-delete',
        JSON.stringify({
          autoDelete: true,
          items: [{ cubeMode: '四阶', targetType: 'module', moduleName: '4x4公式库' }]
        }),
        '```'
      ].join('\n'),
      '3x3'
    )
    expect(parsedAll4x4.deleteProposals[0].cubeMode).toBe('4x4')
    expect(parsedAll4x4.deleteProposals[0].targetType).toBe('mode')
    const all4x4Res = await applySingleDeleteProposal(parsedAll4x4.deleteProposals[0], library)
    expect(all4x4Res.status).toBe('deleted')

    // Verify 4x4 is completely empty and does NOT auto-resurrect when switched to
    await library.loadMode('4x4')
    expect(library.modules).toHaveLength(0)
  })

  it('persists multi-session chat history and computes real prompt cache hit telemetry', async () => {
    const library = useLibraryStore()
    await library.loadMode('3x3')

    saveLocalAiConfig({
      enabled: true,
      presetId: 'deepseek',
      protocol: 'openai-compat',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
      thinkingDepth: 'off',
      pauseThresholdMode: 'auto',
      customPauseThresholdMs: 400,
      apiKey: 'sk-cache-test-key'
    })

    const bridge = platformBridge as Required<typeof platformBridge>
    const llmSpy = vi.spyOn(bridge, 'runAiCompletion').mockResolvedValue({
      ok: true,
      model: 'deepseek-chat',
      protocol: 'openai-compat',
      thinkingDepth: 'off',
      latencyMs: 1000,
      content: '这是第一轮回复',
      usage: {
        promptTokens: 2000,
        completionTokens: 200,
        totalTokens: 2200,
        cachedTokens: 1800
      }
    })

    const assistant = useAiAssistantStore()
    const reply1 = await assistant.sendMessage('测试缓存与历史记录')
    expect(reply1).not.toBeNull()
    expect(assistant.sessions).toHaveLength(1)
    expect(assistant.contextTelemetry.lastCachedTokens).toBe(1800)
    expect(assistant.contextTelemetry.lastFreshInputTokens).toBe(200)
    expect(assistant.contextTelemetry.lastCacheHitRate).toBeCloseTo(90, 1)
    expect(reply1?.tokPerSec).toBe(200)

    const firstSessionId = assistant.activeSessionId
    assistant.createNewSession()
    expect(assistant.messages).toHaveLength(0)

    await assistant.sendMessage('第二个历史会话')
    expect(assistant.sessions).toHaveLength(2)

    assistant.selectSession(firstSessionId)
    expect(assistant.messages[0].content).toBe('测试缓存与历史记录')

    assistant.deleteSession(firstSessionId)
    expect(assistant.sessions).toHaveLength(1)

    llmSpy.mockRestore()
  })

  it('defaults context window to 512k tokens and auto-compresses older messages when exceeding 512k', async () => {
    expect(DEFAULT_CONTEXT_WINDOW_TOKENS).toBe(512_000)
    expect(inferModelContextWindow('deepseek-chat')).toBe(512_000)
    expect(inferModelContextWindow('deepseek-reasoner')).toBe(512_000)
    expect(inferModelContextWindow('')).toBe(512_000)

    const library = useLibraryStore()
    await library.loadMode('3x3')

    saveLocalAiConfig({
      enabled: true,
      presetId: 'deepseek',
      protocol: 'openai-compat',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-reasoner',
      thinkingDepth: 'max',
      pauseThresholdMode: 'auto',
      customPauseThresholdMs: 400,
      apiKey: 'sk-compress-test-key'
    })

    const bridge = platformBridge as Required<typeof platformBridge>
    const llmSpy = vi.spyOn(bridge, 'runAiCompletion').mockResolvedValue({
      ok: true,
      model: 'deepseek-reasoner',
      protocol: 'openai-compat',
      thinkingDepth: 'max',
      latencyMs: 320,
      content: '压缩测试回复完成'
    })

    const assistant = useAiAssistantStore()
    expect(assistant.contextTelemetry.limitTokens).toBe(512_000)
    expect(assistant.compressionCount).toBe(0)

    // Seed 6 large historical messages totaling > 512k estimated tokens (~110k tokens each)
    const bigBlock = '魔'.repeat(160_000)
    for (let i = 0; i < 6; i++) {
      assistant.messages.push({
        id: `seed-${i}`,
        role: i % 2 === 0 ? 'user' : 'assistant',
        content: `第${i + 1}轮超大记录：${bigBlock}`,
        createdAt: '00:01'
      })
    }

    const reply = await assistant.sendMessage('请继续分析当前公式')
    expect(reply).not.toBeNull()
    expect(assistant.compressionCount).toBeGreaterThanOrEqual(1)
    expect(assistant.compressedSummary).toContain('第1轮超大记录')
    expect(assistant.contextTelemetry.compressedSummaryTokens).toBeGreaterThan(0)
    expect(assistant.contextTelemetry.usedTokens).toBeLessThanOrEqual(512_000)

    // Verify system prompt sent to model includes compressed history digest
    const sentSystemPrompt = llmSpy.mock.calls[0]?.[0] ?? ''
    expect(sentSystemPrompt).toContain('[已压缩历史对话摘要]')

    // Verify manual compression works cleanly as well
    const beforeManual = assistant.compressionCount
    const compacted = assistant.compressContextNow()
    expect(compacted).toBe(true)
    expect(assistant.compressionCount).toBe(beforeManual + 1)

    llmSpy.mockRestore()
  })

  it('loads formula skills strictly on demand with zero prompt interference during regular chat, and supports renaming library modules, sets, and states', async () => {
    // 1. Pure chat triggers ZERO skills and emits ZERO JSON schemas / inventory prompts
    expect(resolveTriggeredAiSkills('三阶 F2L 观察慢怎么练习？')).toEqual([])
    expect(resolveTriggeredAiSkills('Explain how CFOP lookahead works')).toEqual([])
    expect(resolveTriggeredAiSkills('帮我添加一条 3x3 六面回字公式到公式库')).toEqual(['formula-add'])
    expect(resolveTriggeredAiSkills('帮我删除 4x4 公式库')).toEqual(['formula-delete'])
    expect(resolveTriggeredAiSkills('把 OLL 重命名为 顶层翻色 OLL')).toEqual(['formula-rename'])
    expect(resolveTriggeredAiSkills('把花式图案改名为精选花式，并加一条棋盘公式')).toEqual([
      'formula-add',
      'formula-rename'
    ])

    const purePrompt = buildAiAssistantPromptWithSkills({
      locale: 'zh-CN',
      activeMode: '3x3',
      existingModules: [],
      triggeredSkills: []
    })
    expect(purePrompt.loadedSkills).toEqual([])
    expect(purePrompt.skillPrompt).toBe('')
    expect(purePrompt.systemPrompt).not.toContain('sumo-formulas')
    expect(purePrompt.systemPrompt).not.toContain('sumo-delete')
    expect(purePrompt.systemPrompt).not.toContain('sumo-rename')

    // 2. End-to-end store test: pure chat sends clean prompt; rename request loads ONLY formula-rename and executes rename
    const library = useLibraryStore()
    await library.loadMode('3x3')

    saveLocalAiConfig({
      enabled: true,
      presetId: 'deepseek',
      protocol: 'openai-compat',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
      thinkingDepth: 'off',
      pauseThresholdMode: 'auto',
      customPauseThresholdMs: 400,
      apiKey: 'sk-skill-test-key'
    })

    const bridge = platformBridge as Required<typeof platformBridge>
    const llmSpy = vi.spyOn(bridge, 'runAiCompletion')
    const assistant = useAiAssistantStore()

    // Turn 1: Regular cubing question -> 0 skills loaded, 0 skill tokens, clean systemPrompt
    llmSpy.mockResolvedValueOnce({
      ok: true,
      model: 'deepseek-chat',
      protocol: 'openai-compat',
      thinkingDepth: 'off',
      latencyMs: 180,
      content: '建议先放慢手速做无停顿练习。'
    })
    const chatReply = await assistant.sendMessage('三阶 F2L 怎么练观察？')
    const chatSysPrompt = llmSpy.mock.calls[0]?.[0] ?? ''
    expect(chatSysPrompt).not.toContain('sumo-formulas')
    expect(chatSysPrompt).not.toContain('sumo-delete')
    expect(chatSysPrompt).not.toContain('sumo-rename')
    expect(chatSysPrompt).not.toContain('全阶公式库体系清单')
    expect(chatReply?.loadedSkills).toBeUndefined()
    expect(assistant.contextTelemetry.skillTokens).toBe(0)
    expect(assistant.contextTelemetry.loadedSkills).toEqual([])

    // Turn 2: Rename built-in module OLL -> loads ONLY formula-rename skill and renames in Dexie
    llmSpy.mockResolvedValueOnce({
      ok: true,
      model: 'deepseek-chat',
      protocol: 'openai-compat',
      thinkingDepth: 'off',
      latencyMs: 210,
      content: [
        '已帮你把 OLL 体系重命名为「顶层翻色 OLL」！',
        '```sumo-rename',
        JSON.stringify({
          autoRename: true,
          items: [
            {
              cubeMode: '3x3',
              targetType: 'module',
              moduleName: 'OLL',
              newName: '顶层翻色 OLL',
              reason: '按用户要求重命名'
            }
          ]
        }),
        '```'
      ].join('\n')
    })
    const renameReply = await assistant.sendMessage('把三阶 OLL 重命名为 顶层翻色 OLL')
    const renameSysPrompt = llmSpy.mock.calls[1]?.[0] ?? ''
    expect(renameSysPrompt).toContain('sumo-rename')
    expect(renameSysPrompt).not.toContain('sumo-formulas')
    expect(renameSysPrompt).not.toContain('sumo-delete')
    expect(renameReply?.loadedSkills).toEqual(['formula-rename'])
    expect(assistant.contextTelemetry.skillTokens).toBeGreaterThan(0)
    expect(renameReply?.renameProposals?.[0].status).toBe('renamed')
    expect(renameReply?.renameProposals?.[0].oldName).toBe('OLL')
    expect(library.modules.some((m) => m.name === '顶层翻色 OLL')).toBe(true)
    expect(library.modules.some((m) => m.name === 'OLL')).toBe(false)

    // Reloading 3x3 preserves the renamed module
    await library.loadMode('3x3')
    expect(library.modules.some((m) => m.name === '顶层翻色 OLL')).toBe(true)

    // 3. Direct unit check for renaming a set (group) and a state (case)
    const parsedRenameSetState = parseAiAssistantReply(
      [
        '```sumo-rename',
        JSON.stringify({
          autoRename: true,
          items: [
            { cubeMode: '3x3', targetType: 'set', moduleName: '层先法', setName: '1.底面十字', newName: '底层白十字' },
            { cubeMode: '3x3', targetType: 'state', moduleName: 'PLL', code: 'PLL-T', newName: 'T 字换角棱' }
          ]
        }),
        '```'
      ].join('\n'),
      '3x3'
    )
    expect(parsedRenameSetState.renameProposals).toHaveLength(2)
    const setRes = await applySingleRenameProposal(parsedRenameSetState.renameProposals[0], library)
    expect(setRes.status).toBe('renamed')
    expect(library.sets.some((s) => s.name === '底层白十字')).toBe(true)

    const stateRes = await applySingleRenameProposal(parsedRenameSetState.renameProposals[1], library)
    expect(stateRes.status).toBe('renamed')
    expect(library.states.some((s) => s.code === 'PLL-T' && s.name === 'T 字换角棱')).toBe(true)

    llmSpy.mockRestore()
  })

  it('renders spotlight command capsule UI, expands upward on drawers/run, and records live step execution trace', async () => {
    const library = useLibraryStore()
    await library.loadMode('3x3')

    saveLocalAiConfig({
      enabled: true,
      presetId: 'deepseek',
      protocol: 'openai-compat',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
      thinkingDepth: 'max',
      pauseThresholdMode: 'auto',
      customPauseThresholdMs: 400,
      apiKey: 'sk-capsule-ui-test-key'
    })

    const smartStore = useSmartCubeStore()
    await smartStore.loadAiConfig()

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: { template: '<div />' } },
        { path: '/settings', component: { template: '<div />' } }
      ]
    })
    await router.push('/')
    await router.isReady()

    const assistant = useAiAssistantStore()
    assistant.openModal()

    const wrapper = mount(AiAssistantModal, {
      attachTo: document.body,
      global: { plugins: [router] }
    })
    await flushPromises()

    // Idle state: command capsule rendered cleanly, upper tray closed (no live steps yet)
    expect(document.body.querySelector('[data-testid="ai-command-capsule"]')).not.toBeNull()
    expect(document.body.querySelector('[data-testid="ai-live-steps-panel"]')).toBeNull()

    // Clicking Depth pill opens the 7-tier thinking strip drawer (including Max)
    document.body.querySelector<HTMLButtonElement>('[data-testid="ai-assistant-depth-btn"]')?.click()
    await flushPromises()
    expect(document.body.querySelector('[data-testid="ai-assistant-thinking-strip"]')).not.toBeNull()
    expect(document.body.querySelector('[data-testid="ai-chat-depth-max"]')).not.toBeNull()

    // Sending a message triggers live step trace (route -> think -> stream) with real elapsed durations
    const bridge = platformBridge as Required<typeof platformBridge>
    const llmSpy = vi.spyOn(bridge, 'runAiCompletion').mockResolvedValueOnce({
      ok: true,
      model: 'deepseek-chat',
      protocol: 'openai-compat',
      thinkingDepth: 'max',
      latencyMs: 240,
      content: '保持匀速转动以减少停顿。'
    })

    const inputEl = document.body.querySelector<HTMLTextAreaElement>('[data-testid="ai-assistant-input"]')!
    inputEl.value = 'F2L 怎么减少停顿？'
    inputEl.dispatchEvent(new Event('input'))
    await flushPromises()
    document.body.querySelector<HTMLButtonElement>('[data-testid="ai-assistant-send-btn"]')?.click()
    await flushPromises()

    expect(assistant.activeRun).not.toBeNull()
    expect(assistant.activeRun?.steps.map((s) => s.id)).toEqual(['route', 'think', 'stream'])
    expect(assistant.activeRun?.steps.every((s) => s.status === 'done')).toBe(true)
    expect(document.body.querySelector('[data-testid="ai-live-steps-panel"]')).not.toBeNull()
    expect(document.body.querySelector('[data-testid="ai-run-elapsed"]')?.textContent).toMatch(/s$/)

    llmSpy.mockRestore()
    wrapper.unmount()
  })

  it('renders AI Markdown replies cleanly with zero raw asterisks and escapes XSS payloads safely', () => {
    const html = renderAiMarkdownToHtml(
      [
        '### 能力说明',
        '- 我**不能查看摄像头、魔方传感器**',
        '* 支持 `R U R\' U\'` 演示',
        '- 未闭合流式**加粗不会露出星号',
        '<script>alert(1)</script>'
      ].join('\n')
    )
    expect(html).toContain('<strong class="ai-md-strong">不能查看摄像头、魔方传感器</strong>')
    expect(html).toContain('<code class="ai-md-code">R U R&#39; U&#39;</code>')
    expect(html).toContain('<ul class="ai-md-ul">')
    expect(html).not.toContain('*')
    expect(html).not.toContain('###')
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;script&gt;')

    // Digit multiplication stays intact while stray asterisks are removed
    expect(renderAiMarkdownToHtml('支持 3*3 和 **加粗**')).toContain('3*3')
    expect(cleanReasoningText('### 思考\n* 检查 **F2L** 停顿')).toBe('思考\n• 检查 F2L 停顿')
  })

  it('normalizes verbose AI formula codes, redundant bilingual titles, and generic AI module/set fillers cleanly', async () => {
    const library = useLibraryStore()
    await library.loadMode('3x3')

    const parsed = parseAiAssistantReply(
      [
        '已整理两条花式图案公式：',
        '```sumo-formulas',
        JSON.stringify({
          autoAdd: true,
          items: [
            {
              cubeMode: '3x3',
              moduleName: 'AI 花式图案',
              setName: 'AI 推荐公式',
              code: 'Pattern-CubeInCube',
              stateName: '六面回字 (Cube in a Cube)',
              formula: "F L F U' R U F2 L2 U' L' B D' B' L2 U"
            },
            {
              cubeMode: '3x3',
              moduleName: 'Pattern',
              setName: 'AI Custom',
              code: 'Pattern-SixSpotsLongName',
              stateName: 'AI推荐：六面点心 (Six Spots Pattern)',
              formula: "U D' R L' F B' U D'"
            }
          ]
        }),
        '```'
      ].join('\n'),
      '3x3'
    )

    expect(parsed.proposals).toHaveLength(2)
    expect(parsed.proposals[0].moduleName).toBe('花式图案')
    expect(parsed.proposals[0].setName).toBeUndefined()
    expect(parsed.proposals[0].code).toBe('PAT-01')
    expect(parsed.proposals[0].stateName).toBe('六面回字')

    expect(parsed.proposals[1].setName).toBeUndefined()
    expect(parsed.proposals[1].stateName).toBe('六面点心')

    const res1 = await applySingleFormulaProposal(parsed.proposals[0], library)
    expect(res1.status).toBe('added')
    expect(res1.moduleName).toBe('花式图案')
    expect(res1.code).toBe('PAT-01')

    // Second pattern lands in the SAME 花式图案 module with auto-incremented sequential code PAT-02
    const res2 = await applySingleFormulaProposal(parsed.proposals[1], library)
    expect(res2.status).toBe('added')
    expect(res2.moduleName).toBe('花式图案')
    expect(res2.targetModuleId).toBe(res1.targetModuleId)
    expect(res2.code).toBe('PAT-02')
    expect(res2.stateName).toBe('六面点心')

    // No noisy "AI 推荐公式" or "AI Custom" sets created
    const sets = library.getSetsByModule(res1.targetModuleId!)
    expect(sets.some((s) => /AI 推荐公式|AI Custom/i.test(s.name))).toBe(false)
  })

  it('auto-recovers from reasoning-exhausted empty content and HTTP 400 max_tokens caps without returning empty-content errors', async () => {
    saveLocalAiConfig({
      enabled: true,
      presetId: 'deepseek',
      protocol: 'openai-compat',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-flash',
      thinkingDepth: 'high',
      pauseThresholdMode: 'auto',
      customPauseThresholdMs: 400,
      apiKey: 'sk-recovery-test-key'
    })

    const fetchSpy = vi.spyOn(globalThis, 'fetch')

    // Case 1: High-depth reasoning exhausts max_tokens -> content is empty, finish_reason is 'length' -> auto-retries at 'low' and succeeds
    fetchSpy
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                finish_reason: 'length',
                message: {
                  role: 'assistant',
                  content: '',
                  reasoning_content: '长时间深度思考占满了输出上限...'
                }
              }
            ]
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                finish_reason: 'stop',
                message: {
                  role: 'assistant',
                  content: '已为你整理好三阶盲拧基础公式。',
                  reasoning_content: '简要思考'
                }
              }
            ]
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )

    const res1 = await runLocalAiCompletion('sys', '没看到啊，你确定添加了吗？', {
      thinkingDepthOverride: 'high',
      maxTokens: 4096
    })
    expect(res1.ok).toBe(true)
    expect(res1.content).toBe('已为你整理好三阶盲拧基础公式。')
    expect(res1.thinkingDepth).toBe('low')
    expect(fetchSpy).toHaveBeenCalledTimes(2)
    const firstReqBody = JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body ?? '{}'))
    const secondReqBody = JSON.parse(String(fetchSpy.mock.calls[1]?.[1]?.body ?? '{}'))
    expect(firstReqBody.max_tokens).toBe(16384)
    expect(firstReqBody.reasoning_effort).toBe('high')
    expect(secondReqBody.reasoning_effort).toBe('low')

    // Case 2: Relay rejects max_tokens=16384 with HTTP 400 cap -> automatically clamps to 8192 and succeeds
    fetchSpy.mockClear()
    fetchSpy
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: { message: 'Invalid max_tokens: maximum allowed is 8192' } }),
          { status: 400, headers: { 'content-type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: '降档限流后成功返回' } }]
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )

    const res2 = await runLocalAiCompletion('sys', '继续讲解三循环', {
      thinkingDepthOverride: 'high',
      maxTokens: 4096
    })
    expect(res2.ok).toBe(true)
    expect(res2.content).toBe('降档限流后成功返回')
    const clampedReqBody = JSON.parse(String(fetchSpy.mock.calls[1]?.[1]?.body ?? '{}'))
    expect(clampedReqBody.max_tokens).toBe(8192)

    fetchSpy.mockRestore()
  })
})
