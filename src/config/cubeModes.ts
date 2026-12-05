import type { CubeMode } from '@/types/domain'

export const ALL_MODES: readonly CubeMode[] = ['2x2', '3x3', '4x4']

export const MODE_LABELS: Record<CubeMode, string> = {
  '2x2': '二阶 2×2',
  '3x3': '三阶 3×3',
  '4x4': '四阶 4×4'
}

export const MODE_SHORT_LABELS: Record<CubeMode, string> = {
  '2x2': '2×2',
  '3x3': '3×3',
  '4x4': '4×4'
}

export const MODE_LETTERS: Record<CubeMode, readonly string[]> = {
  '2x2': [
    'R', "R'", 'R2', "R2'", 'L', "L'", 'L2', "L2'",
    'U', "U'", 'U2', "U2'", 'D', "D'", 'D2', "D2'",
    'F', "F'", 'F2', "F2'", 'B', "B'", 'B2', "B2'",
    'x', "x'", 'x2', "x2'", 'y', "y'", 'y2', "y2'",
    'z', "z'", 'z2', "z2'"
  ],
  '3x3': [
    'R', "R'", 'R2', "R2'", 'L', "L'", 'L2', "L2'",
    'U', "U'", 'U2', "U2'", 'D', "D'", 'D2', "D2'",
    'F', "F'", 'F2', "F2'", 'B', "B'", 'B2', "B2'",
    'r', "r'", 'r2', "r2'", 'l', "l'", 'l2', "l2'",
    'u', "u'", 'u2', "u2'", 'd', "d'", 'd2', "d2'",
    'f', "f'", 'f2', "f2'", 'b', "b'", 'b2', "b2'",
    'M', "M'", 'M2', "M2'", 'E', "E'", 'E2', "E2'",
    'S', "S'", 'S2', "S2'",
    'x', "x'", 'x2', "x2'", 'y', "y'", 'y2', "y2'",
    'z', "z'", 'z2', "z2'"
  ],
  '4x4': [
    'R', "R'", 'R2', "R2'", 'L', "L'", 'L2', "L2'",
    'U', "U'", 'U2', "U2'", 'D', "D'", 'D2', "D2'",
    'F', "F'", 'F2', "F2'", 'B', "B'", 'B2', "B2'",
    'Rw', "Rw'", 'Rw2', "Rw2'", 'Lw', "Lw'", 'Lw2', "Lw2'",
    'Uw', "Uw'", 'Uw2', "Uw2'", 'Dw', "Dw'", 'Dw2', "Dw2'",
    'Fw', "Fw'", 'Fw2', "Fw2'", 'Bw', "Bw'", 'Bw2', "Bw2'",
    'MR', "MR'", 'MR2', "MR2'", 'ML', "ML'", 'ML2', "ML2'",
    'MU', "MU'", 'MU2', "MU2'", 'MD', "MD'", 'MD2', "MD2'",
    'MF', "MF'", 'MF2', "MF2'", 'MB', "MB'", 'MB2', "MB2'",
    'M', "M'", 'M2', "M2'", 'E', "E'", 'E2', "E2'", 'S', "S'", 'S2', "S2'",
    '3Rw', "3Rw'", '3Rw2', "3Rw2'", '3Lw', "3Lw'", '3Lw2', "3Lw2'",
    '3Uw', "3Uw'", '3Uw2', "3Uw2'", '3Dw', "3Dw'", '3Dw2', "3Dw2'",
    '3Fw', "3Fw'", '3Fw2', "3Fw2'", '3Bw', "3Bw'", '3Bw2', "3Bw2'",
    'x', "x'", 'x2', "x2'", 'y', "y'", 'y2', "y2'",
    'z', "z'", 'z2', "z2'"
  ]
}

export const KEYBOARD_COMMON_ROWS: readonly (readonly string[])[] = [
  ['(', ')', '2', '3', '退格'],
  ['R', 'L', 'U', 'D', 'F', 'B'],
  ["R'", "L'", "U'", "D'", "F'", "B'"]
]

export const MODE_KEYBOARD_ROWS: Record<CubeMode, readonly (readonly string[])[]> = {
  '2x2': [
    ['x', 'y', 'z', "x'", "y'", "z'"]
  ],
  '3x3': [
    ['r', 'l', 'u', 'd', 'f', 'b'],
    ["r'", "l'", "u'", "d'", "f'", "b'"],
    ['M', 'E', 'S', 'x', 'y', 'z'],
    ["M'", "E'", "S'", "x'", "y'", "z'"]
  ],
  '4x4': [
    ['Rw', 'Lw', 'Uw', 'Dw', 'Fw', 'Bw'],
    ["Rw'", "Lw'", "Uw'", "Dw'", "Fw'", "Bw'"],
    ['MR', 'ML', 'MU', 'MD', 'MF', 'MB'],
    ["MR'", "ML'", "MU'", "MD'", "MF'", "MB'"],
    ['x', 'y', 'z', "x'", "y'", "z'"]
  ]
}

export const MODE_NORMALIZE_LETTERS: Record<CubeMode, Record<string, string>> = {
  '2x2': {},
  '3x3': { m: 'M', e: 'E', s: 'S' },
  '4x4': { m: 'M', e: 'E', s: 'S' }
}

export const MODE_LETTER_ALIASES: Record<CubeMode, Record<string, string>> = {
  '2x2': {},
  '3x3': {},
  '4x4': {
    '2R': 'MR', "2R'": "MR'", '2R2': 'MR2', "2R2'": "MR2'",
    '2L': 'ML', "2L'": "ML'", '2L2': 'ML2', "2L2'": "ML2'",
    '2U': 'MU', "2U'": "MU'", '2U2': 'MU2', "2U2'": "MU2'",
    '2D': 'MD', "2D'": "MD'", '2D2': 'MD2', "2D2'": "MD2'",
    '2F': 'MF', "2F'": "MF'", '2F2': 'MF2', "2F2'": "MF2'",
    '2B': 'MB', "2B'": "MB'", '2B2': 'MB2', "2B2'": "MB2'"
  }
}

export function getModeLetters(mode: CubeMode): readonly string[] {
  return MODE_LETTERS[mode] ?? MODE_LETTERS['3x3']
}

export function getModeKeyboardRows(mode: CubeMode): readonly (readonly string[])[] {
  return MODE_KEYBOARD_ROWS[mode] ?? MODE_KEYBOARD_ROWS['3x3']
}

export function resolveCanonicalMove(token: string, mode: CubeMode): string {
  const aliases = MODE_LETTER_ALIASES[mode]
  return aliases[token] ?? token
}
