import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { db } from '@/db'
import {
  applySingleDeleteProposal,
  applySingleFormulaProposal,
  parseAiAssistantReply
} from '@/core/aiFormulaAssistant'
import { useAiAssistantStore } from '@/stores/aiAssistantStore'
import { useLibraryStore } from '@/stores/libraryStore'
import { useSmartCubeStore } from '@/stores/smartCubeStore'
import { resetLocalAiGatewayForTests, saveLocalAiConfig } from '@/utils/mobileAiGateway'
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

  it('autonomously adds, deduplicates, and deletes formulas/states/custom modules while protecting built-in modules', async () => {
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

    // Protect built-in official module (OLL) from cascade deletion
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
    const protectedRes = await applySingleDeleteProposal(parsedDelBuiltIn.deleteProposals[0], library)
    expect(protectedRes.status).toBe('error')
    expect(protectedRes.statusMessage).toContain('内置')
    expect(library.modules.some((m) => m.name === 'OLL')).toBe(true)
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
})
