import { db } from '@/db'
import { getPresetPackForMode } from '@/data/presets'
import { CFOP_LBL_STATES, LBL_LEGACY_BUILT_IN_FORMULAS, LBL_LEGACY_GROUP_RENAMES } from '@/data/presets/cfop3x3/lbl'
import { formatFormula } from '@/core/formulaValidator'
import { sanitizeSvg } from '@/core/svgSanitizer'
import type { CubeMode } from '@/types/domain'

function nowIso(): string {
  return new Date().toISOString()
}

function versionKeyForMode(mode: CubeMode): string {
  return mode === '3x3' ? 'preset_cfop3x3_version' : `preset_${mode}_version`
}

function isPresetVersionOlder(current: string | undefined, target: string): boolean {
  if (!current) return true
  const a = current.split('.').map((x) => Number(x) || 0)
  const b = target.split('.').map((x) => Number(x) || 0)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const va = a[i] ?? 0
    const vb = b[i] ?? 0
    if (va < vb) return true
    if (va > vb) return false
  }
  return false
}

/**
 * One-time non-destructive migration for existing 3x3 DBs upgrading from preset version < 1.5.0:
 * - Renames the 7 LBL step sets to color-neutral intuitive 7-step names
 * - Refreshes built-in LBL states & legacy formulas to the corrected cross-on-top / beginner-first curriculum
 * - Strictly preserves user mastery flags and any custom formulas added by the user
 */
async function migrateLblPresetsToV15(): Promise<void> {
  await db.transaction(
    'rw',
    [db.modules, db.sets, db.states, db.stateSetRel, db.formulas],
    async () => {
      const lblMod = (await db.modules.where('cubeMode').equals('3x3').toArray()).find(
        (m) => m.name === '层先法' && m.type === 'builtIn'
      )
      if (!lblMod?.id) return

      const pack = getPresetPackForMode('3x3')
      const lblModSeed = pack.modules.find((m) => m.key === 'LBL')
      if (lblModSeed) {
        await db.modules.update(lblMod.id, { desc: lblModSeed.desc })
      }

      // 1. Rename legacy LBL group sets in-place so existing state-set relations stay intact
      const lblSets = await db.sets.where('moduleId').equals(lblMod.id).toArray()
      for (const s of lblSets) {
        if (!s.id) continue
        const renamed = LBL_LEGACY_GROUP_RENAMES[s.name]
        if (renamed && !lblSets.some((other) => other.name === renamed)) {
          await db.sets.update(s.id, { name: renamed, desc: `层先法 · ${renamed}` })
        }
      }

      // 2. Refresh existing built-in LBL states while preserving mastery & custom user formulas
      const seedByPresetKey = new Map(CFOP_LBL_STATES.map((st) => [st.presetKey, st]))
      const existingStates = await db.states.where('cubeMode').equals('3x3').toArray()
      const ts = nowIso()

      for (const st of existingStates) {
        if (!st.id || !st.presetKey?.startsWith('cfop3x3:LBL-')) continue
        const seed = seedByPresetKey.get(st.presetKey)
        if (!seed) continue

        await db.states.update(st.id, {
          name: seed.name,
          desc: seed.desc,
          image: sanitizeSvg(seed.imageSvg),
          imageType: 'svg'
        })

        // Refresh legacy formulas on states whose primary formula changed (Step 1, Step 4, Step 6)
        const existingFormulas = await db.formulas.where('stateId').equals(st.id).sortBy('sort')
        const hadMastered = existingFormulas.some((f) => f.mastered && !f.isScramble)
        const seedFormattedSet = new Set(seed.formulas.map((f) => formatFormula(f.content, '3x3')))
        const hasLegacyChangedFormula = existingFormulas.some((f) => LBL_LEGACY_BUILT_IN_FORMULAS.has(f.formatted))

        if (hasLegacyChangedFormula) {
          // Keep any custom user formulas that were neither legacy built-in nor duplicates of new seeds
          const customFormulas = existingFormulas.filter(
            (f) => !LBL_LEGACY_BUILT_IN_FORMULAS.has(f.formatted) && !seedFormattedSet.has(f.formatted)
          )
          await db.formulas.where('stateId').equals(st.id).delete()

          let sortIdx = 0
          for (let i = 0; i < seed.formulas.length; i++) {
            const fSeed = seed.formulas[i]
            await db.formulas.add({
              stateId: st.id,
              content: fSeed.content,
              formatted: formatFormula(fSeed.content, '3x3'),
              hand: fSeed.hand ?? 'middle',
              remark: fSeed.remark ?? '',
              mastered: i === 0 && hadMastered,
              isScramble: Boolean(fSeed.isScramble),
              sort: sortIdx++,
              cubeMode: '3x3',
              createTime: ts
            })
          }
          for (const cf of customFormulas) {
            await db.formulas.add({
              stateId: st.id,
              content: cf.content,
              formatted: cf.formatted,
              hand: cf.hand,
              remark: cf.remark,
              mastered: cf.mastered,
              isScramble: cf.isScramble,
              sort: sortIdx++,
              cubeMode: '3x3',
              createTime: cf.createTime || ts
            })
          }
        }
      }
    }
  )
}

/**
 * One-time non-destructive SVG legend refresh when upgrading to stage-masked v1.6.0 legends:
 * updates built-in SVG thumbnails only (never touches user-edited names, descriptions, mastery,
 * custom formulas, or user-uploaded raster images).
 */
async function refreshBuiltInSvgLegends(cubeMode: CubeMode): Promise<void> {
  const pack = getPresetPackForMode(cubeMode)
  const svgByPresetKey = new Map<string, string>()
  for (const mod of pack.modules) {
    for (const st of mod.states) {
      svgByPresetKey.set(st.presetKey, sanitizeSvg(st.imageSvg))
    }
  }
  await db.transaction('rw', [db.states], async () => {
    const existingStates = await db.states.where('cubeMode').equals(cubeMode).toArray()
    for (const st of existingStates) {
      if (!st.id || !st.presetKey || st.imageType !== 'svg') continue
      const nextSvg = svgByPresetKey.get(st.presetKey)
      if (nextSvg && st.image !== nextSvg) {
        await db.states.update(st.id, { image: nextSvg })
      }
    }
  })
}

export async function initSeedData(cubeMode: CubeMode = '3x3'): Promise<void> {
  const pack = getPresetPackForMode(cubeMode)
  const vKey = versionKeyForMode(cubeMode)

  const existingModules = await db.modules.where('cubeMode').equals(cubeMode).count()
  const versionRow = await db.settings.get(vKey)
  if (existingModules > 0) {
    // Non-destructive upgrade: when a newer official preset version ships,
    // automatically migrate updated built-in LBL curriculum & stage-masked SVGs (preserving mastery & custom edits)
    // and append missing official modules/states.
    if (versionRow?.value !== pack.version) {
      if (cubeMode === '3x3' && isPresetVersionOlder(versionRow?.value, '1.5.0')) {
        await migrateLblPresetsToV15()
      }
      if (cubeMode === '3x3' && isPresetVersionOlder(versionRow?.value, '1.6.0')) {
        await refreshBuiltInSvgLegends('3x3')
      }
      await restoreMissingPresets(cubeMode)
    }
    return
  }

  // If this cubeMode was already seeded at the current version and now has 0 modules,
  // the user intentionally deleted all modules (including built-ins) — do NOT resurrect them automatically.
  if (versionRow?.value === pack.version) {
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
    [db.modules, db.sets, db.states, db.stateSetRel, db.formulas, db.letterImages, db.settings],
    async () => {
      await db.modules.where('cubeMode').equals(cubeMode).delete()
      await db.sets.where('cubeMode').equals(cubeMode).delete()
      await db.states.where('cubeMode').equals(cubeMode).delete()
      await db.stateSetRel.where('cubeMode').equals(cubeMode).delete()
      await db.formulas.where('cubeMode').equals(cubeMode).delete()
      await db.letterImages.where('mode').equals(cubeMode).delete()
      await db.settings.delete(versionKeyForMode(cubeMode))
    }
  )
  await initSeedData(cubeMode)
}

export async function resetCubeModesData(modes: readonly CubeMode[]): Promise<CubeMode[]> {
  const uniqueModes = Array.from(new Set(modes))
  for (const mode of uniqueModes) {
    await resetCubeModeData(mode)
  }
  return uniqueModes
}
