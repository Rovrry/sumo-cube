import { db } from '@/db'
import { getPresetPackForMode } from '@/data/presets'
import { formatFormula } from '@/core/formulaValidator'
import { sanitizeSvg } from '@/core/svgSanitizer'
import type { CubeMode } from '@/types/domain'

function nowIso(): string {
  return new Date().toISOString()
}

function versionKeyForMode(mode: CubeMode): string {
  return mode === '3x3' ? 'preset_cfop3x3_version' : `preset_${mode}_version`
}

export async function initSeedData(cubeMode: CubeMode = '3x3'): Promise<void> {
  const pack = getPresetPackForMode(cubeMode)
  const vKey = versionKeyForMode(cubeMode)

  const existingModules = await db.modules.where('cubeMode').equals(cubeMode).count()
  if (existingModules > 0) {
    // Non-destructive upgrade: when a newer official preset version ships,
    // automatically append missing official modules/states while preserving all user edits.
    const versionRow = await db.settings.get(vKey)
    if (versionRow?.value !== pack.version) {
      await restoreMissingPresets(cubeMode)
    }
    return
  }

  await db.transaction(
    'rw',
    [db.modules, db.sets, db.states, db.stateSetRel, db.formulas, db.settings],
    async () => {
      // Double-check inside transaction for strict idempotency
      if ((await db.modules.where('cubeMode').equals(cubeMode).count()) > 0) return

      const ts = nowIso()

      for (let mIdx = 0; mIdx < pack.modules.length; mIdx++) {
        const modSeed = pack.modules[mIdx]
        const moduleId = await db.modules.add({
          name: modSeed.name,
          desc: modSeed.desc,
          type: 'builtIn',
          sort: mIdx,
          cubeMode,
          color: modSeed.color,
          folder: modSeed.folder,
          iconSvg: sanitizeSvg(modSeed.iconSvg),
          createTime: ts
        })

        const allSetId = await db.sets.add({
          moduleId,
          name: '全部状态',
          desc: `${modSeed.name} 模块下的全部状态`,
          type: 'builtIn',
          sort: 0,
          cubeMode,
          createTime: ts
        })

        const groupSetMap = new Map<string, number>()
        for (let gIdx = 0; gIdx < modSeed.groups.length; gIdx++) {
          const gName = modSeed.groups[gIdx]
          const gSetId = await db.sets.add({
            moduleId,
            name: gName,
            desc: `${modSeed.name} · ${gName}`,
            type: 'custom',
            sort: gIdx + 1,
            cubeMode,
            createTime: ts
          })
          groupSetMap.set(gName, gSetId)
        }

        const groupCounters = new Map<string, number>()

        for (let sIdx = 0; sIdx < modSeed.states.length; sIdx++) {
          const stSeed = modSeed.states[sIdx]
          const stateId = await db.states.add({
            code: stSeed.code,
            name: stSeed.name,
            desc: stSeed.desc,
            image: sanitizeSvg(stSeed.imageSvg),
            imageType: 'svg',
            cubeMode,
            presetKey: stSeed.presetKey,
            createTime: ts
          })

          await db.stateSetRel.add({
            stateId,
            setId: allSetId,
            sort: sIdx,
            cubeMode
          })

          const targetGroupSetId = groupSetMap.get(stSeed.group)
          if (targetGroupSetId !== undefined) {
            const gSort = groupCounters.get(stSeed.group) ?? 0
            groupCounters.set(stSeed.group, gSort + 1)
            await db.stateSetRel.add({
              stateId,
              setId: targetGroupSetId,
              sort: gSort,
              cubeMode
            })
          }

          for (let fIdx = 0; fIdx < stSeed.formulas.length; fIdx++) {
            const fSeed = stSeed.formulas[fIdx]
            const formatted = formatFormula(fSeed.content, cubeMode)
            await db.formulas.add({
              stateId,
              content: fSeed.content,
              formatted,
              hand: fSeed.hand ?? 'middle',
              remark: fSeed.remark ?? '',
              mastered: false,
              isScramble: Boolean(fSeed.isScramble),
              sort: fIdx,
              cubeMode,
              createTime: ts
            })
          }
        }
      }

      await db.settings.put({
        key: vKey,
        value: pack.version
      })
    }
  )
}

/**
 * Non-destructive preset re-importer:
 * Restores any missing preset states (by presetKey) and missing subgroup sets
 * without overwriting user edits to existing preset states.
 */
export async function restoreMissingPresets(
  targetMode?: CubeMode
): Promise<{ addedStates: number; addedSets: number }> {
  const modes: CubeMode[] = targetMode ? [targetMode] : ['2x2', '3x3', '4x4']
  let addedStates = 0
  let addedSets = 0

  await db.transaction(
    'rw',
    [db.modules, db.sets, db.states, db.stateSetRel, db.formulas, db.settings],
    async () => {
      const ts = nowIso()

      for (const cubeMode of modes) {
        const pack = getPresetPackForMode(cubeMode)
        const existingModules = await db.modules.where('cubeMode').equals(cubeMode).toArray()
        const existingSets = await db.sets.where('cubeMode').equals(cubeMode).toArray()
        const existingStates = await db.states.where('cubeMode').equals(cubeMode).toArray()

        const existingPresetKeys = new Set(
          existingStates.map((s) => s.presetKey).filter((k): k is string => Boolean(k))
        )

        for (let mIdx = 0; mIdx < pack.modules.length; mIdx++) {
          const modSeed = pack.modules[mIdx]
          const mod = existingModules.find((m) => m.name === modSeed.name && m.type === 'builtIn')
          let moduleId: number
          if (!mod?.id) {
            moduleId = await db.modules.add({
              name: modSeed.name,
              desc: modSeed.desc,
              type: 'builtIn',
              sort: mIdx,
              cubeMode,
              color: modSeed.color,
              folder: modSeed.folder,
              iconSvg: sanitizeSvg(modSeed.iconSvg),
              createTime: ts
            })
          } else {
            moduleId = mod.id
            // Keep built-in folder grouping and canonical sort synced across upgrades
            if (mod.folder !== modSeed.folder || mod.sort !== mIdx) {
              await db.modules.update(moduleId, { folder: modSeed.folder, sort: mIdx })
            }
          }

          const modSets = existingSets.filter((s) => s.moduleId === moduleId)
          const allSet = modSets.find((s) => s.type === 'builtIn')
          let allSetId: number
          if (!allSet?.id) {
            allSetId = await db.sets.add({
              moduleId,
              name: '全部状态',
              desc: `${modSeed.name} 模块下的全部状态`,
              type: 'builtIn',
              sort: 0,
              cubeMode,
              createTime: ts
            })
            addedSets++
          } else {
            allSetId = allSet.id
          }

          const groupSetMap = new Map<string, number>()
          for (let gIdx = 0; gIdx < modSeed.groups.length; gIdx++) {
            const gName = modSeed.groups[gIdx]
            const found = modSets.find((s) => s.name === gName)
            if (found?.id) {
              groupSetMap.set(gName, found.id)
            } else {
              const newSetId = await db.sets.add({
                moduleId,
                name: gName,
                desc: `${modSeed.name} · ${gName}`,
                type: 'custom',
                sort: modSets.length + gIdx + 1,
                cubeMode,
                createTime: ts
              })
              groupSetMap.set(gName, newSetId)
              addedSets++
            }
          }

          const currentAllCount = await db.stateSetRel.where('setId').equals(allSetId).count()
          let nextSort = currentAllCount

          for (const stSeed of modSeed.states) {
            if (existingPresetKeys.has(stSeed.presetKey)) continue

            const stateId = await db.states.add({
              code: stSeed.code,
              name: stSeed.name,
              desc: stSeed.desc,
              image: sanitizeSvg(stSeed.imageSvg),
              imageType: 'svg',
              cubeMode,
              presetKey: stSeed.presetKey,
              createTime: ts
            })
            existingPresetKeys.add(stSeed.presetKey)
            addedStates++

            await db.stateSetRel.add({
              stateId,
              setId: allSetId,
              sort: nextSort++,
              cubeMode
            })

            const groupSetId = groupSetMap.get(stSeed.group)
            if (groupSetId !== undefined) {
              const gCount = await db.stateSetRel.where('setId').equals(groupSetId).count()
              await db.stateSetRel.add({
                stateId,
                setId: groupSetId,
                sort: gCount,
                cubeMode
              })
            }

            for (let fIdx = 0; fIdx < stSeed.formulas.length; fIdx++) {
              const fSeed = stSeed.formulas[fIdx]
              await db.formulas.add({
                stateId,
                content: fSeed.content,
                formatted: formatFormula(fSeed.content, cubeMode),
                hand: fSeed.hand ?? 'middle',
                remark: fSeed.remark ?? '',
                mastered: false,
                isScramble: Boolean(fSeed.isScramble),
                sort: fIdx,
                cubeMode,
                createTime: ts
              })
            }
          }
        }

        await db.settings.put({
          key: versionKeyForMode(cubeMode),
          value: pack.version
        })
      }
    }
  )

  return { addedStates, addedSets }
}

export async function resetCubeModeData(cubeMode: CubeMode): Promise<void> {
  await db.transaction(
    'rw',
    [db.modules, db.sets, db.states, db.stateSetRel, db.formulas, db.letterImages],
    async () => {
      await db.modules.where('cubeMode').equals(cubeMode).delete()
      await db.sets.where('cubeMode').equals(cubeMode).delete()
      await db.states.where('cubeMode').equals(cubeMode).delete()
      await db.stateSetRel.where('cubeMode').equals(cubeMode).delete()
      await db.formulas.where('cubeMode').equals(cubeMode).delete()
      await db.letterImages.where('mode').equals(cubeMode).delete()
    }
  )
  await initSeedData(cubeMode)
}
