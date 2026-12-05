import { db } from '@/db'
import { sanitizeSvg } from '@/core/svgSanitizer'
import { formatFormula } from '@/core/formulaValidator'
import type {
  CubeMode,
  ExportPayloadV1,
  FormulaRecord,
  GripHand,
  LetterImageRecord,
  ModuleRecord,
  SetRecord,
  StateRecord,
  StateSetRelRecord
} from '@/types/domain'

function normalizeCubeMode(raw: unknown): CubeMode {
  if (raw === '2x2' || raw === '3x3' || raw === '4x4') return raw
  return '3x3'
}

function normalizeGripHand(raw: unknown): GripHand {
  if (raw === 'top' || raw === 'middle' || raw === 'bottom' || raw === '') return raw
  if (raw === '上起手') return 'top'
  if (raw === '中起手') return 'middle'
  if (raw === '下起手') return 'bottom'
  return ''
}

function sanitizeImagePayload(image: unknown, imageType: unknown): { image: string; imageType: StateRecord['imageType'] } {
  if (typeof image !== 'string' || !image.trim()) return { image: '', imageType: '' }
  const trimmed = image.trim()

  // Raw SVG or SVG data URI
  if (imageType === 'svg' || trimmed.startsWith('<svg') || trimmed.startsWith('data:image/svg+xml')) {
    let rawSvg = trimmed
    if (trimmed.startsWith('data:image/svg+xml;base64,')) {
      try {
        rawSvg = atob(trimmed.slice('data:image/svg+xml;base64,'.length))
      } catch {
        return { image: '', imageType: '' }
      }
    } else if (trimmed.startsWith('data:image/svg+xml,')) {
      try {
        rawSvg = decodeURIComponent(trimmed.slice('data:image/svg+xml,'.length))
      } catch {
        return { image: '', imageType: '' }
      }
    } else if (trimmed.startsWith('data:image/svg+xml;charset=utf-8,')) {
      try {
        rawSvg = decodeURIComponent(trimmed.slice('data:image/svg+xml;charset=utf-8,'.length))
      } catch {
        return { image: '', imageType: '' }
      }
    }
    const clean = sanitizeSvg(rawSvg)
    return clean ? { image: clean, imageType: 'svg' } : { image: '', imageType: '' }
  }

  // Safe raster data URIs only
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    const ext = imageType === 'png' || imageType === 'jpeg' || imageType === 'webp' ? imageType : 'png'
    return { image: trimmed, imageType: ext }
  }

  return { image: '', imageType: '' }
}

export async function exportAllDataJson(): Promise<string> {
  const [modules, sets, states, stateSetRel, formulas, letterImages] = await Promise.all([
    db.modules.toArray(),
    db.sets.toArray(),
    db.states.toArray(),
    db.stateSetRel.toArray(),
    db.formulas.toArray(),
    db.letterImages.toArray()
  ])

  const payload: ExportPayloadV1 = {
    schemaVersion: 1,
    app: 'cubebase-linux',
    exportedAt: new Date().toISOString(),
    data: {
      modules,
      sets,
      states,
      stateSetRel,
      formulas,
      letterImages
    }
  }

  return JSON.stringify(payload, null, 2)
}

export async function createLocalSnapshot(name: string, note = ''): Promise<number> {
  const dataJson = await exportAllDataJson()
  return db.backups.add({
    name,
    note,
    dataJson,
    createdAt: new Date().toISOString()
  })
}

export async function importDataJsonWithSnapshot(
  rawJson: string
): Promise<{ snapshotId: number; importedStates: number; legacyAdapted: boolean }> {
  let parsed: Record<string, unknown>
  try {
    parsed = JSON.parse(rawJson)
  } catch {
    throw new Error('导入文件不是合法的 JSON 格式')
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('导入数据结构无效')
  }

  const isV1 = parsed.schemaVersion === 1 && parsed.data && typeof parsed.data === 'object'
  const legacyAdapted = !isV1
  const source = (isV1 ? parsed.data : parsed) as Record<string, unknown>

  const rawModules = Array.isArray(source.modules) ? source.modules : []
  const rawSets = Array.isArray(source.sets) ? source.sets : []
  const rawStates = Array.isArray(source.states) ? source.states : []
  const rawRels = Array.isArray(source.stateSetRel) ? source.stateSetRel : []
  const rawFormulas = Array.isArray(source.formulas) ? source.formulas : []
  const rawLetters = Array.isArray(source.letterImages) ? source.letterImages : []

  if (rawModules.length === 0 && rawStates.length === 0) {
    throw new Error('备份文件中未检测到有效的模块或状态数据')
  }

  // Always capture a local safety snapshot before destructive overwrite
  const snapshotId = await createLocalSnapshot(
    `导入前自动快照 ${new Date().toLocaleString('zh-CN')}`,
    legacyAdapted ? '导入兼容备份前自动保存' : '导入备份前自动保存'
  )

  const ts = new Date().toISOString()

  const cleanModules: ModuleRecord[] = rawModules.map((m: Record<string, unknown>, idx) => ({
    id: typeof m.id === 'number' ? m.id : idx + 1,
    name: String(m.name ?? `模块 ${idx + 1}`).trim() || `模块 ${idx + 1}`,
    desc: String(m.desc ?? ''),
    type: m.type === 'builtIn' ? 'builtIn' : 'custom',
    sort: typeof m.sort === 'number' ? m.sort : idx,
    cubeMode: normalizeCubeMode(m.cubeMode),
    color: typeof m.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(m.color) ? m.color : '#2563EB',
    folder: typeof m.folder === 'string' && m.folder.trim() ? m.folder.trim() : undefined,
    iconSvg: typeof m.iconSvg === 'string' ? sanitizeSvg(m.iconSvg) : '',
    createTime: typeof m.createTime === 'string' ? m.createTime : ts
  }))

  const cleanSets: SetRecord[] = rawSets.map((s: Record<string, unknown>, idx) => ({
    id: typeof s.id === 'number' ? s.id : idx + 1,
    moduleId: Number(s.moduleId ?? 0),
    name: String(s.name ?? `状态集 ${idx + 1}`).trim() || `状态集 ${idx + 1}`,
    desc: String(s.desc ?? ''),
    type: s.type === 'builtIn' ? 'builtIn' : 'custom',
    sort: typeof s.sort === 'number' ? s.sort : idx,
    cubeMode: normalizeCubeMode(s.cubeMode),
    createTime: typeof s.createTime === 'string' ? s.createTime : ts
  }))

  const cleanStates: StateRecord[] = rawStates.map((st: Record<string, unknown>, idx) => {
    const { image, imageType } = sanitizeImagePayload(st.image, st.imageType)
    const name = String(st.name ?? `状态 ${idx + 1}`).trim() || `状态 ${idx + 1}`
    return {
      id: typeof st.id === 'number' ? st.id : idx + 1,
      code: typeof st.code === 'string' && st.code.trim() ? st.code.trim() : name,
      name,
      desc: String(st.desc ?? ''),
      image,
      imageType,
      cubeMode: normalizeCubeMode(st.cubeMode),
      presetKey: typeof st.presetKey === 'string' ? st.presetKey : undefined,
      createTime: typeof st.createTime === 'string' ? st.createTime : ts
    }
  })

  const cleanRels: StateSetRelRecord[] = rawRels.map((r: Record<string, unknown>, idx) => ({
    id: typeof r.id === 'number' ? r.id : idx + 1,
    stateId: Number(r.stateId ?? 0),
    setId: Number(r.setId ?? 0),
    sort: typeof r.sort === 'number' ? r.sort : idx,
    cubeMode: normalizeCubeMode(r.cubeMode)
  }))

  const cleanFormulas: FormulaRecord[] = rawFormulas.map((f: Record<string, unknown>, idx) => {
    const mode = normalizeCubeMode(f.cubeMode)
    const content = String(f.content ?? '').trim()
    return {
      id: typeof f.id === 'number' ? f.id : idx + 1,
      stateId: Number(f.stateId ?? 0),
      content,
      formatted: typeof f.formatted === 'string' && f.formatted.trim() ? f.formatted.trim() : formatFormula(content, mode),
      hand: normalizeGripHand(f.hand),
      remark: String(f.remark ?? ''),
      mastered: Boolean(f.mastered),
      isScramble: Boolean(f.isScramble),
      sort: typeof f.sort === 'number' ? f.sort : idx,
      cubeMode: mode,
      createTime: typeof f.createTime === 'string' ? f.createTime : ts
    }
  })

  const cleanLetters: LetterImageRecord[] = []
  for (const li of rawLetters as Record<string, unknown>[]) {
    const { image, imageType } = sanitizeImagePayload(li.image, li.imageType)
    if (!image || !imageType) continue
    const rawKey = String(li.key ?? li.letter ?? '')
    const parts = rawKey.match(/^(2x2|3x3|4x4)_(.+)$/)
    const mode = parts ? (parts[1] as CubeMode) : normalizeCubeMode(li.mode)
    const letter = parts ? parts[2] : String(li.letter ?? '')
    if (!letter) continue
    cleanLetters.push({
      key: `${mode}_${letter}`,
      mode,
      letter,
      image,
      imageType,
      updateTime: typeof li.updateTime === 'string' ? li.updateTime : ts
    })
  }

  await db.transaction(
    'rw',
    [db.modules, db.sets, db.states, db.stateSetRel, db.formulas, db.letterImages],
    async () => {
      await db.modules.clear()
      await db.sets.clear()
      await db.states.clear()
      await db.stateSetRel.clear()
      await db.formulas.clear()
      await db.letterImages.clear()

      if (cleanModules.length > 0) await db.modules.bulkPut(cleanModules)
      if (cleanSets.length > 0) await db.sets.bulkPut(cleanSets)
      if (cleanStates.length > 0) await db.states.bulkPut(cleanStates)
      if (cleanRels.length > 0) await db.stateSetRel.bulkPut(cleanRels)
      if (cleanFormulas.length > 0) await db.formulas.bulkPut(cleanFormulas)
      if (cleanLetters.length > 0) await db.letterImages.bulkPut(cleanLetters)
    }
  )

  return {
    snapshotId,
    importedStates: cleanStates.length,
    legacyAdapted
  }
}
