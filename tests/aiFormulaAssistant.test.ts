import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { db } from '@/db'
import { applySingleFormulaProposal, parseAiAssistantReply } from '@/core/aiFormulaAssistant'
import { useAiAssistantStore } from '@/stores/aiAssistantStore'
import { useLibraryStore } from '@/stores/libraryStore'
import { useSmartCubeStore } from '@/stores/smartCubeStore'
import {
  inferSttModelForBaseUrl,
  resetLocalAiGatewayForTests,
  resolveVoiceSttTarget,
  saveLocalAiConfig,
  saveVoiceSttConfig
} from '@/utils/mobileAiGateway'
import { platformBridge } from '@/utils/platformBridge'

describe('AI Formula Assistant & SmartCube Android Completions', () => {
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

  it('autonomously adds validated AI formulas into Dexie library and deduplicates repeats', async () => {
    const library = useLibraryStore()
    await library.loadMode('3x3')

    const parsed = parseAiAssistantReply(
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

    const firstResult = await applySingleFormulaProposal(parsed.proposals[0], library)
    expect(firstResult.status).toBe('added')
    expect(firstResult.targetModuleId).toBeDefined()
    expect(firstResult.targetStateId).toBeDefined()

    // Verify actually persisted into Dexie-backed store
    const createdMod = library.modules.find((m) => m.name === 'AI 花式图案')
    expect(createdMod).toBeDefined()
    const createdFormulas = library.getFormulasByState(firstResult.targetStateId!)
    expect(createdFormulas.some((f) => f.formatted === 'M2 E2 S2')).toBe(true)

    // Re-applying the exact same formula detects duplicate cleanly without double-inserting
    const secondResult = await applySingleFormulaProposal(parsed.proposals[0], library)
    expect(secondResult.status).toBe('duplicate')
    expect(library.getFormulasByState(firstResult.targetStateId!)).toHaveLength(1)
  })

  it('supports voice capture + multi-turn AI chat with automatic formula addition', async () => {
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
      apiKey: 'sk-test-assistant-1234'
    })

    const bridge = platformBridge as Required<typeof platformBridge>
    const voiceSpy = vi.spyOn(bridge, 'startVoiceInput').mockResolvedValue({
      ok: true,
      transcript: '帮我加一个左手小鱼替代公式到 OLL'
    })
    const llmSpy = vi.spyOn(bridge, 'runAiCompletion').mockResolvedValue({
      ok: true,
      model: 'deepseek-chat',
      protocol: 'openai-compat',
      latencyMs: 320,
      content: [
        '好的，已为你补充左手小鱼公式到 OLL 体系！',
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

    const assistant = useAiAssistantStore()
    const spoken = await assistant.captureVoiceInput()
    expect(spoken).toBe('帮我加一个左手小鱼替代公式到 OLL')
    expect(voiceSpy).toHaveBeenCalledTimes(1)

    const reply = await assistant.sendMessage(spoken!, 'voice')
    expect(reply).not.toBeNull()
    expect(reply?.proposals).toHaveLength(1)
    expect(reply?.proposals?.[0].status).toBe('added')
    expect(assistant.messages).toHaveLength(2)
    expect(assistant.messages[0].inputSource).toBe('voice')

    const ollMod = library.modules.find((m) => m.name === 'OLL')
    expect(ollMod).toBeDefined()
    const addedState = library.states.find((s) => s.code === 'OLL-Sune-Left')
    expect(addedState).toBeDefined()

    voiceSpy.mockRestore()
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

  it('infers cloud STT support accurately and resolves custom SenseVoice/Whisper STT endpoints', async () => {
    expect(inferSttModelForBaseUrl('https://api.deepseek.com/v1').supported).toBe(false)
    expect(inferSttModelForBaseUrl('https://api.siliconflow.cn/v1')).toEqual({
      supported: true,
      model: 'FunAudioLLM/SenseVoiceSmall'
    })
    expect(inferSttModelForBaseUrl('https://api.groq.com/openai/v1')).toEqual({
      supported: true,
      model: 'whisper-large-v3-turbo'
    })

    // DeepSeek-only auto mode reports not-ready instead of blindly 404ing
    saveLocalAiConfig({
      enabled: true,
      presetId: 'deepseek',
      protocol: 'openai-compat',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
      thinkingDepth: 'off',
      pauseThresholdMode: 'auto',
      customPauseThresholdMs: 400,
      apiKey: 'sk-deepseek-only-key'
    })
    const autoTarget = await resolveVoiceSttTarget()
    expect(autoTarget.ready).toBe(false)

    // Saving a custom SiliconFlow SenseVoice STT config immediately unlocks in-app audio transcription
    await saveVoiceSttConfig({
      mode: 'custom',
      baseUrl: 'https://api.siliconflow.cn/v1',
      model: 'FunAudioLLM/SenseVoiceSmall',
      apiKey: 'sk-sf-voice-test'
    })
    const customTarget = await resolveVoiceSttTarget()
    expect(customTarget.ready).toBe(true)
    expect(customTarget.endpoint).toBe('https://api.siliconflow.cn/v1/audio/transcriptions')
    expect(customTarget.model).toBe('FunAudioLLM/SenseVoiceSmall')
  })
})
