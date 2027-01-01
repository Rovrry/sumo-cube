import { defineStore } from 'pinia'
import { ref } from 'vue'
import { db } from '@/db'
import { initSeedData } from '@/db/seed'
import { generateAutoLegendSvg } from '@/core/cfopSvgGenerator'
import { formatFormula, validateFormula } from '@/core/formulaValidator'
import { sanitizeSvg } from '@/core/svgSanitizer'
import type {
  CubeMode,
  FormulaRecord,
  GripHand,
  ModuleRecord,
  SetRecord,
  StateRecord,
  StateSetRelRecord
} from '@/types/domain'

export const useLibraryStore = defineStore('library', () => {
  const activeMode = ref<CubeMode>('3x3')
  const modules = ref<ModuleRecord[]>([])
  const sets = ref<SetRecord[]>([])
  const states = ref<StateRecord[]>([])
  const relations = ref<StateSetRelRecord[]>([])
  const formulas = ref<FormulaRecord[]>([])
  const loading = ref(false)

  const selectedModuleId = ref<number | null>(null)
  const selectedSetId = ref<number | null>(null)
  const selectedStateId = ref<number | null>(null)

  async function loadMode(mode: CubeMode) {
    loading.value = true
    try {
      activeMode.value = mode
      await initSeedData(mode)
      const [mods, stSets, stList, rels, forms] = await Promise.all([
        db.modules.where('cubeMode').equals(mode).sortBy('sort'),
        db.sets.where('cubeMode').equals(mode).sortBy('sort'),
        db.states.where('cubeMode').equals(mode).toArray(),
        db.stateSetRel.where('cubeMode').equals(mode).sortBy('sort'),
        db.formulas.where('cubeMode').equals(mode).sortBy('sort')
      ])
      // Auto-backfill missing cube SVG legends for existing custom/AI states that have at least one formula
      const formsByState = new Map<number, FormulaRecord[]>()
      for (const f of forms) {
        const list = formsByState.get(f.stateId)
        if (list) list.push(f)
        else formsByState.set(f.stateId, [f])
      }
      const modBySetId = new Map<number, ModuleRecord>()
      const modById = new Map<number, ModuleRecord>(mods.filter((m) => m.id !== undefined).map((m) => [m.id!, m]))
      for (const s of stSets) {
        if (s.id !== undefined) {
          const m = modById.get(s.moduleId)
          if (m) modBySetId.set(s.id, m)
        }
      }
      const modNameByStateId = new Map<number, string>()
      for (const r of rels) {
        if (!modNameByStateId.has(r.stateId)) {
          const m = modBySetId.get(r.setId)
          if (m) modNameByStateId.set(r.stateId, m.name)
        }
      }
      for (const st of stList) {
        if (st.id === undefined || (st.image && st.image.trim().length > 0)) continue
        const stForms = formsByState.get(st.id) ?? []
        const primary = stForms.find((f) => !f.isScramble) ?? stForms[0]
        if (!primary) continue
        const autoSvg = sanitizeSvg(
          generateAutoLegendSvg(mode, primary.formatted || primary.content, {
            moduleName: modNameByStateId.get(st.id),
            code: st.code,
            stateName: st.name
          })
        )
        if (autoSvg) {
          st.image = autoSvg
          st.imageType = 'svg'
          await db.states.update(st.id, { image: autoSvg, imageType: 'svg' })
        }
      }

      modules.value = mods
      sets.value = stSets
      states.value = stList
      relations.value = rels
      formulas.value = forms

      // Keep selection valid
      if (!mods.some((m) => m.id === selectedModuleId.value)) {
        selectedModuleId.value = mods[0]?.id ?? null
      }
      const modSets = sets.value.filter((s) => s.moduleId === selectedModuleId.value)
      if (!modSets.some((s) => s.id === selectedSetId.value)) {
        selectedSetId.value = modSets.find((s) => s.type === 'builtIn')?.id ?? modSets[0]?.id ?? null
      }
      if (!stList.some((s) => s.id === selectedStateId.value)) {
        const firstInSet = selectedSetId.value ? getStatesBySet(selectedSetId.value)[0] : undefined
        selectedStateId.value = firstInSet?.id ?? null
      }
    } finally {
      loading.value = false
    }
  }

  function getSetsByModule(moduleId: number): SetRecord[] {
    return sets.value.filter((s) => s.moduleId === moduleId).sort((a, b) => a.sort - b.sort)
  }

  function getStatesBySet(setId: number): StateRecord[] {
    const setRels = relations.value
      .filter((r) => r.setId === setId)
      .sort((a, b) => a.sort - b.sort)
    const stateMap = new Map(states.value.map((s) => [s.id, s]))
    const result: StateRecord[] = []
    for (const rel of setRels) {
      const st = stateMap.get(rel.stateId)
      if (st) result.push(st)
    }
    return result
  }

  function getSetsForState(stateId: number): SetRecord[] {
    const setIds = new Set(relations.value.filter((r) => r.stateId === stateId).map((r) => r.setId))
    return sets.value.filter((s) => s.id !== undefined && setIds.has(s.id))
  }

  function getFormulasByState(stateId: number): FormulaRecord[] {
    return formulas.value.filter((f) => f.stateId === stateId).sort((a, b) => a.sort - b.sort)
  }

  /**
   * Mastery rollup: a state is mastered iff at least one NON-SCRAMBLE formula is mastered.
   */
  function isStateMastered(stateId: number): boolean {
    return formulas.value.some((f) => f.stateId === stateId && !f.isScramble && f.mastered)
  }

  function getModuleProgress(moduleId: number): { mastered: number; total: number; percent: number } {
    const allSet = sets.value.find((s) => s.moduleId === moduleId && s.type === 'builtIn')
    if (!allSet?.id) return { mastered: 0, total: 0, percent: 0 }
    const modStates = getStatesBySet(allSet.id)
    const total = modStates.length
    const mastered = modStates.filter((s) => s.id !== undefined && isStateMastered(s.id)).length
    return {
      mastered,
      total,
      percent: total === 0 ? 0 : Math.round((mastered / total) * 100)
    }
  }

  async function addModule(name: string, desc: string, color = '#0EA5E9'): Promise<number> {
    const trimmed = name.trim()
    if (!trimmed) throw new Error('模块名称不能为空')
    if (modules.value.some((m) => m.name === trimmed)) {
      throw new Error('同阶数下已存在同名模块')
    }
    const ts = new Date().toISOString()
    const modId = await db.transaction('rw', [db.modules, db.sets], async () => {
      const id = await db.modules.add({
        name: trimmed,
        desc: desc.trim(),
        type: 'custom',
        sort: modules.value.length,
        cubeMode: activeMode.value,
        color,
        iconSvg: '',
        createTime: ts
      })
      await db.sets.add({
        moduleId: id,
        name: '全部状态',
        desc: `${trimmed} 模块下的全部状态`,
        type: 'builtIn',
        sort: 0,
        cubeMode: activeMode.value,
        createTime: ts
      })
      return id
    })
    await loadMode(activeMode.value)
    selectedModuleId.value = modId
    const allSet = getSetsByModule(modId).find((s) => s.type === 'builtIn')
    selectedSetId.value = allSet?.id ?? null
    return modId
  }

  async function updateModule(moduleId: number, patch: { name?: string; desc?: string; color?: string }) {
    const mod = modules.value.find((m) => m.id === moduleId)
    if (!mod) throw new Error('模块不存在')
    const nextName = patch.name !== undefined ? patch.name.trim() : mod.name
    if (!nextName) throw new Error('模块名称不能为空')
    if (modules.value.some((m) => m.id !== moduleId && m.name === nextName)) {
      throw new Error('同阶数下已存在同名模块')
    }
    await db.modules.update(moduleId, {
      name: nextName,
      desc: patch.desc !== undefined ? patch.desc.trim() : mod.desc,
      color: patch.color ?? mod.color
    })
    await loadMode(activeMode.value)
  }

  async function deleteModuleCascade(moduleId: number) {
    const mod = modules.value.find((m) => m.id === moduleId)
    if (!mod) return

    await db.transaction(
      'rw',
      [db.modules, db.sets, db.states, db.stateSetRel, db.formulas],
      async () => {
        const modSets = await db.sets.where('moduleId').equals(moduleId).toArray()
        const setIds = modSets.map((s) => s.id!).filter(Boolean)
        const rels = await db.stateSetRel.where('setId').anyOf(setIds).toArray()
        const stateIds = [...new Set(rels.map((r) => r.stateId))]

        await db.stateSetRel.where('setId').anyOf(setIds).delete()
        if (stateIds.length > 0) {
          await db.formulas.where('stateId').anyOf(stateIds).delete()
          await db.states.bulkDelete(stateIds)
        }
        await db.sets.bulkDelete(setIds)
        await db.modules.delete(moduleId)
      }
    )
    await loadMode(activeMode.value)
  }

  async function addSet(moduleId: number, name: string, desc = ''): Promise<number> {
    const trimmed = name.trim()
    if (!trimmed) throw new Error('状态集名称不能为空')
    const siblings = getSetsByModule(moduleId)
    if (siblings.some((s) => s.name === trimmed)) {
      throw new Error('当前模块下已存在同名状态集')
    }
    const id = await db.sets.add({
      moduleId,
      name: trimmed,
      desc: desc.trim(),
      type: 'custom',
      sort: siblings.length,
      cubeMode: activeMode.value,
      createTime: new Date().toISOString()
    })
    await loadMode(activeMode.value)
    selectedSetId.value = id
    return id
  }

  async function updateSet(setId: number, patch: { name?: string; desc?: string }) {
    const target = sets.value.find((s) => s.id === setId)
    if (!target) throw new Error('状态集不存在')
    const nextName = patch.name !== undefined ? patch.name.trim() : target.name
    if (!nextName) throw new Error('状态集名称不能为空')
    const siblings = getSetsByModule(target.moduleId)
    if (siblings.some((s) => s.id !== setId && s.name === nextName)) {
      throw new Error('当前模块下已存在同名状态集')
    }
    await db.sets.update(setId, {
      name: nextName,
      desc: patch.desc !== undefined ? patch.desc.trim() : target.desc
    })
    await loadMode(activeMode.value)
  }

  async function deleteSetOnly(setId: number) {
    const target = sets.value.find((s) => s.id === setId)
    if (!target) return
    if (target.type === 'builtIn') throw new Error('内置“全部状态”集不可删除')
    await db.transaction('rw', [db.sets, db.stateSetRel], async () => {
      await db.stateSetRel.where('setId').equals(setId).delete()
      await db.sets.delete(setId)
    })
    await loadMode(activeMode.value)
  }

  async function addState(
    moduleId: number,
    targetSetId: number,
    payload: { code?: string; name: string; desc?: string; image?: string; imageType?: StateRecord['imageType'] }
  ): Promise<number> {
    const name = payload.name.trim()
    if (!name) throw new Error('状态名称不能为空')

    const allSet = getSetsByModule(moduleId).find((s) => s.type === 'builtIn')
    if (!allSet?.id) throw new Error('找不到模块内置全部状态集')

    const moduleStates = getStatesBySet(allSet.id)
    if (moduleStates.some((s) => s.name === name)) {
      throw new Error('当前模块下已存在同名状态')
    }

    const cleanImage =
      payload.imageType === 'svg' && payload.image ? sanitizeSvg(payload.image) : (payload.image ?? '')

    const stateId = await db.transaction('rw', [db.states, db.stateSetRel], async () => {
      const id = await db.states.add({
        code: (payload.code ?? name).trim(),
        name,
        desc: (payload.desc ?? '').trim(),
        image: cleanImage,
        imageType: cleanImage ? (payload.imageType ?? 'svg') : '',
        cubeMode: activeMode.value,
        createTime: new Date().toISOString()
      })

      const allCount = await db.stateSetRel.where('setId').equals(allSet.id!).count()
      await db.stateSetRel.add({
        stateId: id,
        setId: allSet.id!,
        sort: allCount,
        cubeMode: activeMode.value
      })

      if (targetSetId !== allSet.id) {
        const targetCount = await db.stateSetRel.where('setId').equals(targetSetId).count()
        await db.stateSetRel.add({
          stateId: id,
          setId: targetSetId,
          sort: targetCount,
          cubeMode: activeMode.value
        })
      }

      return id
    })

    await loadMode(activeMode.value)
    selectedStateId.value = stateId
    return stateId
  }

  async function updateState(
    stateId: number,
    patch: Partial<Pick<StateRecord, 'code' | 'name' | 'desc' | 'image' | 'imageType'>>
  ) {
    const existing = states.value.find((s) => s.id === stateId)
    if (!existing) throw new Error('状态不存在')
    const nextPatch: Partial<StateRecord> = {}
    if (patch.name !== undefined) {
      const trimmed = patch.name.trim()
      if (!trimmed) throw new Error('状态名称不能为空')
      nextPatch.name = trimmed
    }
    if (patch.code !== undefined) nextPatch.code = patch.code.trim() || existing.code
    if (patch.desc !== undefined) nextPatch.desc = patch.desc.trim()
    if (patch.image !== undefined) {
      const nextType = patch.imageType ?? existing.imageType
      nextPatch.image = nextType === 'svg' ? sanitizeSvg(patch.image) : patch.image
      nextPatch.imageType = nextPatch.image ? nextType : ''
    }
    await db.states.update(stateId, nextPatch)
    await loadMode(activeMode.value)
  }

  async function addStatesToSet(stateIds: number[], targetSetId: number): Promise<{ added: number; skipped: number }> {
    let added = 0
    let skipped = 0
    await db.transaction('rw', [db.stateSetRel], async () => {
      const existing = await db.stateSetRel.where('setId').equals(targetSetId).toArray()
      const existingIds = new Set(existing.map((r) => r.stateId))
      let sort = existing.length
      for (const stateId of stateIds) {
        if (existingIds.has(stateId)) {
          skipped++
          continue
        }
        await db.stateSetRel.add({
          stateId,
          setId: targetSetId,
          sort: sort++,
          cubeMode: activeMode.value
        })
        existingIds.add(stateId)
        added++
      }
    })
    await loadMode(activeMode.value)
    return { added, skipped }
  }

  async function removeStateFromSet(stateId: number, setId: number) {
    const targetSet = sets.value.find((s) => s.id === setId)
    if (targetSet?.type === 'builtIn') {
      throw new Error('“全部状态”集中不支持移除，请使用彻底删除')
    }
    await db.stateSetRel.where('[setId+stateId]').equals([setId, stateId]).delete()
    await loadMode(activeMode.value)
  }

  async function deleteStatePermanently(stateId: number) {
    await db.transaction('rw', [db.states, db.stateSetRel, db.formulas], async () => {
      await db.stateSetRel.where('stateId').equals(stateId).delete()
      await db.formulas.where('stateId').equals(stateId).delete()
      await db.states.delete(stateId)
    })
    await loadMode(activeMode.value)
  }

  async function reorderStatesInSet(setId: number, orderedStateIds: number[]) {
    await db.transaction('rw', [db.stateSetRel], async () => {
      const rels = await db.stateSetRel.where('setId').equals(setId).toArray()
      const relByState = new Map(rels.map((r) => [r.stateId, r]))
      for (let i = 0; i < orderedStateIds.length; i++) {
        const rel = relByState.get(orderedStateIds[i])
        if (rel?.id !== undefined) {
          await db.stateSetRel.update(rel.id, { sort: i })
        }
      }
    })
    await loadMode(activeMode.value)
  }

  async function addFormula(
    stateId: number,
    payload: { content: string; hand?: GripHand; remark?: string; isScramble?: boolean }
  ): Promise<number> {
    const check = validateFormula(payload.content, activeMode.value)
    if (!check.valid || !check.formatted) {
      throw new Error(check.error ?? '公式不合法')
    }
    const existing = getFormulasByState(stateId)
    const id = await db.formulas.add({
      stateId,
      content: payload.content.trim(),
      formatted: check.formatted,
      hand: payload.hand ?? 'middle',
      remark: (payload.remark ?? '').trim(),
      mastered: false,
      isScramble: Boolean(payload.isScramble),
      sort: existing.length,
      cubeMode: activeMode.value,
      createTime: new Date().toISOString()
    })
    // If parent state has no legend icon yet, automatically generate one from this formula
    const parentState = states.value.find((s) => s.id === stateId)
    if (parentState && (!parentState.image || !parentState.image.trim()) && !payload.isScramble) {
      const parentSetIds = relations.value.filter((r) => r.stateId === stateId).map((r) => r.setId)
      const parentSet = sets.value.find((s) => s.id !== undefined && parentSetIds.includes(s.id))
      const parentMod = parentSet ? modules.value.find((m) => m.id === parentSet.moduleId) : undefined
      const autoSvg = sanitizeSvg(
        generateAutoLegendSvg(activeMode.value, check.formatted, {
          moduleName: parentMod?.name,
          code: parentState.code,
          stateName: parentState.name
        })
      )
      if (autoSvg) {
        await db.states.update(stateId, { image: autoSvg, imageType: 'svg' })
      }
    }
    await loadMode(activeMode.value)
    return id
  }

  async function updateFormula(
    formulaId: number,
    payload: { content: string; hand?: GripHand; remark?: string; isScramble?: boolean }
  ) {
    const check = validateFormula(payload.content, activeMode.value)
    if (!check.valid || !check.formatted) {
      throw new Error(check.error ?? '公式不合法')
    }
    await db.formulas.update(formulaId, {
      content: payload.content.trim(),
      formatted: formatFormula(payload.content, activeMode.value),
      hand: payload.hand ?? '',
      remark: (payload.remark ?? '').trim(),
      isScramble: Boolean(payload.isScramble)
    })
    await loadMode(activeMode.value)
  }

  async function toggleFormulaMastered(formulaId: number) {
    const target = formulas.value.find((f) => f.id === formulaId)
    if (!target) return
    await db.formulas.update(formulaId, { mastered: !target.mastered })
    await loadMode(activeMode.value)
  }

  async function deleteFormula(formulaId: number) {
    await db.formulas.delete(formulaId)
    await loadMode(activeMode.value)
  }

  async function reorderFormulas(stateId: number, orderedIds: number[]) {
    await db.transaction('rw', [db.formulas], async () => {
      for (let i = 0; i < orderedIds.length; i++) {
        await db.formulas.update(orderedIds[i], { sort: i })
      }
    })
    await loadMode(activeMode.value)
    selectedStateId.value = stateId
  }

  return {
    activeMode,
    modules,
    sets,
    states,
    relations,
    formulas,
    loading,
    selectedModuleId,
    selectedSetId,
    selectedStateId,
    loadMode,
    getSetsByModule,
    getStatesBySet,
    getSetsForState,
    getFormulasByState,
    isStateMastered,
    getModuleProgress,
    addModule,
    updateModule,
    deleteModuleCascade,
    addSet,
    updateSet,
    deleteSetOnly,
    addState,
    updateState,
    addStatesToSet,
    removeStateFromSet,
    deleteStatePermanently,
    reorderStatesInSet,
    addFormula,
    updateFormula,
    toggleFormulaMastered,
    deleteFormula,
    reorderFormulas
  }
})
