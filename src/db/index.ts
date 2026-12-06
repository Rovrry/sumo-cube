import Dexie, { type Table } from 'dexie'
import type {
  BackupRecord,
  FormulaRecord,
  LetterImageRecord,
  ModuleRecord,
  SetRecord,
  SettingRecord,
  SolveRecord,
  StateRecord,
  StateSetRelRecord
} from '@/types/domain'

export class CubeBaseDatabase extends Dexie {
  modules!: Table<ModuleRecord, number>
  sets!: Table<SetRecord, number>
  states!: Table<StateRecord, number>
  stateSetRel!: Table<StateSetRelRecord, number>
  formulas!: Table<FormulaRecord, number>
  letterImages!: Table<LetterImageRecord, string>
  backups!: Table<BackupRecord, number>
  settings!: Table<SettingRecord, string>
  timerSolves!: Table<SolveRecord, number>

  constructor() {
    super('CubeBaseLinuxDB')
    this.version(1).stores({
      modules: '++id, name, type, sort, cubeMode, createTime',
      sets: '++id, moduleId, name, type, sort, cubeMode, [moduleId+name], createTime',
      states: '++id, code, name, cubeMode, presetKey, createTime',
      stateSetRel: '++id, stateId, setId, sort, cubeMode, [setId+stateId]',
      formulas: '++id, stateId, mastered, isScramble, sort, cubeMode, createTime',
      letterImages: 'key, mode, letter, updateTime',
      backups: '++id, name, createdAt',
      settings: 'key'
    })
    this.version(2).stores({
      modules: '++id, name, type, sort, cubeMode, createTime',
      sets: '++id, moduleId, name, type, sort, cubeMode, [moduleId+name], createTime',
      states: '++id, code, name, cubeMode, presetKey, createTime',
      stateSetRel: '++id, stateId, setId, sort, cubeMode, [setId+stateId]',
      formulas: '++id, stateId, mastered, isScramble, sort, cubeMode, createTime',
      letterImages: 'key, mode, letter, updateTime',
      backups: '++id, name, createdAt',
      settings: 'key',
      timerSolves: '++id, cubeMode, createdAt'
    })
  }
}

export const db = new CubeBaseDatabase()
