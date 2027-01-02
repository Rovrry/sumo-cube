import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { db } from '@/db'
import { initSeedData, resetCubeModesData, restoreMissingPresets } from '@/db/seed'
import { exportAllDataJson, importDataJsonWithSnapshot } from '@/utils/backupCodec'
import { useLibraryStore } from '@/stores/libraryStore'

describe('Dexie DB, CFOP seeding, libraryStore, and safe backup codec', () => {
  beforeEach(async () => {
    setActivePinia(createPinia())
    await db.delete()
    await db.open()
  })

  it('seeds 10 built-in 3x3 modules (LBL + CFOP + Roux + ZB + COLL + WV + 3BLD), sets, and all 327 preset states idempotently', async () => {
    await initSeedData('3x3')
    await initSeedData('3x3') // second call must be idempotent

    expect(await db.modules.where('cubeMode').equals('3x3').count()).toBe(10)
    expect(await db.states.where('cubeMode').equals('3x3').count()).toBe(327)
    expect(await db.formulas.where('cubeMode').equals('3x3').count()).toBeGreaterThanOrEqual(380)

    const store = useLibraryStore()
    await store.loadMode('3x3')
    expect(store.modules.length).toBe(10)
    expect(store.states.length).toBe(327)
  })

  it('distinguishes remove from custom set vs permanent delete from all-states set', async () => {
    await initSeedData('3x3')
    const store = useLibraryStore()
    await store.loadMode('3x3')

    const ollMod = store.modules.find((m) => m.name === 'OLL')!
    const allSet = store.sets.find((s) => s.moduleId === ollMod.id && s.type === 'builtIn')!
    const customSet = store.sets.find((s) => s.moduleId === ollMod.id && s.type === 'custom')!

    const statesInCustom = store.getStatesBySet(customSet.id!)
    expect(statesInCustom.length).toBeGreaterThan(0)
    const target = statesInCustom[0]

    // Remove from custom set: state & formulas remain in "全部状态"
    await store.removeStateFromSet(target.id!, customSet.id!)
    expect(store.getStatesBySet(customSet.id!).some((s) => s.id === target.id)).toBe(false)
    expect(store.getStatesBySet(allSet.id!).some((s) => s.id === target.id)).toBe(true)
    expect(store.getFormulasByState(target.id!).length).toBeGreaterThan(0)

    // Delete permanently: state, all relations, and all formulas are removed
    await store.deleteStatePermanently(target.id!)
    expect(store.getStatesBySet(allSet.id!).some((s) => s.id === target.id)).toBe(false)
    expect(store.getFormulasByState(target.id!).length).toBe(0)
  })

  it('rolls up mastery strictly from non-scramble formulas only', async () => {
    await initSeedData('3x3')
    const store = useLibraryStore()
    await store.loadMode('3x3')

    const pllMod = store.modules.find((m) => m.name === 'PLL')!
    const allSet = store.sets.find((s) => s.moduleId === pllMod.id && s.type === 'builtIn')!
    const tPerm = store.getStatesBySet(allSet.id!).find((s) => s.code === 'PLL-T')!

    // Add a scramble formula and mark it mastered -> state must NOT become mastered
    const scrambleId = await store.addFormula(tPerm.id!, {
      content: "R U R' U'",
      hand: 'middle',
      remark: 'setup',
      isScramble: true
    })
    await store.toggleFormulaMastered(scrambleId)
    expect(store.isStateMastered(tPerm.id!)).toBe(false)
    expect(store.getModuleProgress(pllMod.id!).mastered).toBe(0)

    // Mark a real non-scramble formula mastered -> state & module progress update
    const realFormula = store.getFormulasByState(tPerm.id!).find((f) => !f.isScramble)!
    await store.toggleFormulaMastered(realFormula.id!)
    expect(store.isStateMastered(tPerm.id!)).toBe(true)
    expect(store.getModuleProgress(pllMod.id!).mastered).toBe(1)
    expect(store.getModuleProgress(pllMod.id!).total).toBe(21)
  })

  it('restores missing presets without overwriting user edits to existing preset states', async () => {
    await initSeedData('3x3')
    const store = useLibraryStore()
    await store.loadMode('3x3')

    const tPerm = store.states.find((s) => s.code === 'PLL-T')!
    const uaPerm = store.states.find((s) => s.code === 'PLL-Ua')!

    await store.updateState(tPerm.id!, { name: 'My Custom T-Perm' })
    await store.deleteStatePermanently(uaPerm.id!)
    expect(store.states.length).toBe(326)

    const result = await restoreMissingPresets('3x3')
    expect(result.addedStates).toBe(1)

    await store.loadMode('3x3')
    expect(store.states.length).toBe(327)
    expect(store.states.find((s) => s.code === 'PLL-T')?.name).toBe('My Custom T-Perm')
    expect(store.states.find((s) => s.code === 'PLL-Ua')).toBeTruthy()
  })

  it('seeds official 2x2 (24 states) and 4x4 (18 states) presets idempotently and restores all 369 presets across modes', async () => {
    await initSeedData('2x2')
    await initSeedData('2x2')
    expect(await db.modules.where('cubeMode').equals('2x2').count()).toBe(2)
    expect(await db.states.where('cubeMode').equals('2x2').count()).toBe(24)

    await initSeedData('4x4')
    await initSeedData('4x4')
    expect(await db.modules.where('cubeMode').equals('4x4').count()).toBe(2)
    expect(await db.states.where('cubeMode').equals('4x4').count()).toBe(18)

    // Calling restoreMissingPresets() with no args fills remaining 3x3 presets too (total 369)
    const allRes = await restoreMissingPresets()
    expect(allRes.addedStates).toBe(327)
    expect(await db.states.count()).toBe(369)
  })

  it('auto-adds newly shipped LBL module on upgrade from v1.0.0 DB without overwriting user edits', async () => {
    await initSeedData('3x3')
    // Simulate a v1.0.0 database where LBL didn't exist yet and user edited PLL-T
    const lblMod = await db.modules.where('name').equals('层先法').first()
    expect(lblMod?.id).toBeTruthy()
    const lblSets = await db.sets.where('moduleId').equals(lblMod!.id!).toArray()
    const lblSetIds = lblSets.map((s) => s.id!).filter(Boolean)
    const lblRels = await db.stateSetRel.where('setId').anyOf(lblSetIds).toArray()
    const lblStateIds = [...new Set(lblRels.map((r) => r.stateId))]
    await db.stateSetRel.where('setId').anyOf(lblSetIds).delete()
    await db.formulas.where('stateId').anyOf(lblStateIds).delete()
    await db.states.bulkDelete(lblStateIds)
    await db.sets.bulkDelete(lblSetIds)
    await db.modules.delete(lblMod!.id!)
    await db.settings.put({ key: 'preset_cfop3x3_version', value: '1.0.0' })

    const tPerm = await db.states.where('code').equals('PLL-T').first()
    await db.states.update(tPerm!.id!, { name: 'Keep My Edit' })

    // Re-running initSeedData simulates opening upgraded app
    await initSeedData('3x3')

    expect(await db.modules.where('cubeMode').equals('3x3').count()).toBe(10)
    expect(await db.states.where('cubeMode').equals('3x3').count()).toBe(327)
    expect((await db.states.get(tPerm!.id!))?.name).toBe('Keep My Edit')

    const mods = await db.modules.where('cubeMode').equals('3x3').sortBy('sort')
    expect(mods[0].name).toBe('层先法')
    expect(mods[0].folder).toBeUndefined()
    expect(mods.filter((m) => m.folder === 'CFOP').map((m) => m.name)).toEqual(['F2L', 'OLL', 'PLL'])
    expect(mods.filter((m) => m.folder === 'ZB').map((m) => m.name)).toEqual(['ZBLS', 'ZBLL'])
  })

  it('migrates legacy v1.4.0 LBL groups and formulas non-destructively while preserving mastery and custom formulas', async () => {
    await initSeedData('3x3')
    const lblMod = (await db.modules.where('name').equals('层先法').first())!
    const lblSets = await db.sets.where('moduleId').equals(lblMod.id!).toArray()

    // Simulate legacy v1.4.0 DB state: old group names, old LBL-101 formula, mastered flag + user custom formula, missing LBL-105 & LBL-503
    const set1 = lblSets.find((s) => s.name === '1.底面十字')!
    const set5 = lblSets.find((s) => s.name === '5.顶层角翻色')!
    await db.sets.update(set1.id!, { name: '1.底层十字' })
    await db.sets.update(set5.id!, { name: '5.顶面翻黄' })

    const st101 = (await db.states.where('code').equals('LBL-101').first())!
    await db.formulas.where('stateId').equals(st101.id!).delete()
    await db.formulas.add({
      stateId: st101.id!,
      content: "F R' D' R F2",
      formatted: "F R' D' R F2",
      hand: 'middle',
      remark: 'old legacy',
      mastered: true,
      isScramble: false,
      sort: 0,
      cubeMode: '3x3',
      createTime: new Date().toISOString()
    })
    await db.formulas.add({
      stateId: st101.id!,
      content: "R U R' U'",
      formatted: "R U R' U'",
      hand: 'middle',
      remark: 'my custom note',
      mastered: false,
      isScramble: false,
      sort: 1,
      cubeMode: '3x3',
      createTime: new Date().toISOString()
    })

    for (const delCode of ['LBL-105', 'LBL-503']) {
      const target = await db.states.where('code').equals(delCode).first()
      if (target?.id) {
        await db.stateSetRel.where('stateId').equals(target.id).delete()
        await db.formulas.where('stateId').equals(target.id).delete()
        await db.states.delete(target.id)
      }
    }
    await db.settings.put({ key: 'preset_cfop3x3_version', value: '1.4.0' })

    // Run upgrade via initSeedData
    await initSeedData('3x3')

    const upgradedSets = await db.sets.where('moduleId').equals(lblMod.id!).toArray()
    expect(upgradedSets.some((s) => s.name === '1.底面十字')).toBe(true)
    expect(upgradedSets.some((s) => s.name === '5.顶层角翻色')).toBe(true)
    expect(upgradedSets.some((s) => s.name === '1.底层十字')).toBe(false)
    expect(upgradedSets.some((s) => s.name === '5.顶面翻黄')).toBe(false)

    // LBL-101 formula updated to U' R U, mastered flag preserved, custom formula preserved!
    const migrated101Formulas = await db.formulas.where('stateId').equals(st101.id!).sortBy('sort')
    expect(migrated101Formulas[0].formatted).toBe("U' R U")
    expect(migrated101Formulas[0].mastered).toBe(true)
    expect(migrated101Formulas.some((f) => f.remark === 'my custom note')).toBe(true)

    // Newly added LBL-105 & LBL-503 restored
    expect(await db.states.where('code').equals('LBL-105').first()).toBeTruthy()
    expect(await db.states.where('code').equals('LBL-503').first()).toBeTruthy()
    expect(await db.states.where('cubeMode').equals('3x3').count()).toBe(327)
  })

  it('creates automatic pre-import snapshot, sanitizes malicious SVG payloads, and adapts legacy backups', async () => {
    await initSeedData('3x3')
    const exported = await exportAllDataJson()
    const parsed = JSON.parse(exported)
    expect(parsed.schemaVersion).toBe(1)

    // Inject malicious SVG into a legacy-style payload (no schemaVersion)
    const legacyPayload = {
      modules: [
        {
          id: 10,
          name: 'CustomMod',
          desc: 'Legacy',
          type: 'custom',
          sort: 0,
          iconSvg: '<svg xmlns="http://www.w3.org/2000/svg" onload="evil()"><script>alert(1)</script><rect width="10" height="10"/></svg>'
        }
      ],
      sets: [{ id: 20, moduleId: 10, name: '全部状态', desc: '', type: 'builtIn', sort: 0 }],
      states: [
        {
          id: 30,
          name: 'Legacy State',
          desc: 'from android',
          image: '<svg xmlns="http://www.w3.org/2000/svg" onclick="pwn()"><script>bad()</script><circle cx="5" cy="5" r="4"/></svg>',
          imageType: 'svg'
        }
      ],
      stateSetRel: [{ id: 40, stateId: 30, setId: 20, sort: 0 }],
      formulas: [{ id: 50, stateId: 30, content: "R U R' U'", formatted: "R U R' U'", hand: 'middle', remark: '', mastered: true, sort: 0 }],
      letterImages: []
    }

    const res = await importDataJsonWithSnapshot(JSON.stringify(legacyPayload))
    expect(res.legacyAdapted).toBe(true)
    expect(res.importedStates).toBe(1)
    expect(res.snapshotId).toBeGreaterThan(0)

    const backups = await db.backups.toArray()
    expect(backups.length).toBe(1)

    const importedState = (await db.states.toArray())[0]
    expect(importedState.image.toLowerCase()).not.toContain('<script')
    expect(importedState.image.toLowerCase()).not.toContain('onclick')
    expect(importedState.image).toContain('<circle')
  })

  it('preserves all 119 SVG legends across export -> import round-trip and tolerates malformed SVG data URIs', async () => {
    await initSeedData('3x3')
    const exported = await exportAllDataJson()
    await importDataJsonWithSnapshot(exported)
    const afterRoundTrip = await db.states.where('cubeMode').equals('3x3').toArray()
    expect(afterRoundTrip.length).toBe(327)
    expect(afterRoundTrip.every((s) => s.image.includes('<svg'))).toBe(true)

    const badUriPayload = {
      schemaVersion: 1,
      data: {
        modules: [{ id: 1, name: 'M', desc: '', type: 'custom', sort: 0, cubeMode: '3x3', color: '#2563EB', createTime: '' }],
        sets: [{ id: 1, moduleId: 1, name: '全部状态', desc: '', type: 'builtIn', sort: 0, cubeMode: '3x3', createTime: '' }],
        states: [{ id: 1, code: 'S1', name: 'BadURI', desc: '', image: 'data:image/svg+xml;charset=utf-8,%ZZ', imageType: 'svg', cubeMode: '3x3', createTime: '' }],
        stateSetRel: [{ id: 1, stateId: 1, setId: 1, sort: 0, cubeMode: '3x3' }],
        formulas: [],
        letterImages: []
      }
    }
    const res = await importDataJsonWithSnapshot(JSON.stringify(badUriPayload))
    expect(res.importedStates).toBe(1)
    expect((await db.states.toArray())[0].image).toBe('')
  })

  it('resetCubeModesData resets only selected specific cube modes or all modes cleanly without cross-mode interference', async () => {
    await initSeedData('2x2')
    await initSeedData('3x3')
    await initSeedData('4x4')

    // Mutate one custom module in each mode
    const ts = new Date().toISOString()
    await db.modules.add({ name: 'Custom-2x2', desc: '', type: 'custom', sort: 99, cubeMode: '2x2', color: '#111', createTime: ts })
    await db.modules.add({ name: 'Custom-3x3', desc: '', type: 'custom', sort: 99, cubeMode: '3x3', color: '#222', createTime: ts })
    await db.modules.add({ name: 'Custom-4x4', desc: '', type: 'custom', sort: 99, cubeMode: '4x4', color: '#333', createTime: ts })

    // Reset only 2x2 -> 2x2 custom module cleared, 3x3 & 4x4 untouched
    await resetCubeModesData(['2x2'])
    expect(await db.modules.where('name').equals('Custom-2x2').count()).toBe(0)
    expect(await db.modules.where('name').equals('Custom-3x3').count()).toBe(1)
    expect(await db.modules.where('name').equals('Custom-4x4').count()).toBe(1)

    // Reset all modes -> all custom modules cleared and official preset counts intact
    await resetCubeModesData(['2x2', '3x3', '4x4'])
    expect(await db.modules.where('name').equals('Custom-3x3').count()).toBe(0)
    expect(await db.modules.where('name').equals('Custom-4x4').count()).toBe(0)
    expect(await db.states.where('cubeMode').equals('2x2').count()).toBe(24)
    expect(await db.states.where('cubeMode').equals('3x3').count()).toBe(327)
    expect(await db.states.where('cubeMode').equals('4x4').count()).toBe(18)
  })
})
