import { tokenizeFormula } from '@/core/formulaValidator'

export type FaceColor = 'U' | 'R' | 'F' | 'D' | 'L' | 'B'

// Standard Western (WCA) color scheme in CFOP orientation (Yellow top, White bottom, Green front):
// U=Yellow, D=White, F=Green, B=Blue, R=Orange (right of Green), L=Red (left of Green)
export const FACE_HEX: Record<FaceColor, string> = {
  U: '#FACC15',
  D: '#F8FAFC',
  F: '#22C55E',
  B: '#3B82F6',
  R: '#F97316',
  L: '#EF4444'
}

export function createSolvedCube(): FaceColor[] {
  const faces: FaceColor[] = ['U', 'R', 'F', 'D', 'L', 'B']
  const state: FaceColor[] = []
  for (const f of faces) {
    for (let i = 0; i < 9; i++) state.push(f)
  }
  return state
}

function cycle4(s: FaceColor[], a: number, b: number, c: number, d: number): void {
  const tmp = s[d]
  s[d] = s[c]
  s[c] = s[b]
  s[b] = s[a]
  s[a] = tmp
}

function rotateFaceCW(s: FaceColor[], offset: number): void {
  cycle4(s, offset + 0, offset + 2, offset + 8, offset + 6)
  cycle4(s, offset + 1, offset + 5, offset + 7, offset + 3)
}

function moveU(s: FaceColor[]): void {
  rotateFaceCW(s, 0)
  // F(18,19,20) -> L(36,37,38) -> B(45,46,47) -> R(9,10,11) -> F
  cycle4(s, 18, 36, 45, 9)
  cycle4(s, 19, 37, 46, 10)
  cycle4(s, 20, 38, 47, 11)
}

function moveD(s: FaceColor[]): void {
  rotateFaceCW(s, 27)
  // F(24,25,26) -> R(15,16,17) -> B(51,52,53) -> L(42,43,44) -> F
  cycle4(s, 24, 15, 51, 42)
  cycle4(s, 25, 16, 52, 43)
  cycle4(s, 26, 17, 53, 44)
}

function moveR(s: FaceColor[]): void {
  rotateFaceCW(s, 9)
  // U(2,5,8) -> B(51,48,45) -> D(29,32,35) -> F(20,23,26) -> U
  cycle4(s, 2, 51, 29, 20)
  cycle4(s, 5, 48, 32, 23)
  cycle4(s, 8, 45, 35, 26)
}

function moveL(s: FaceColor[]): void {
  rotateFaceCW(s, 36)
  // U(0,3,6) -> F(18,21,24) -> D(27,30,33) -> B(53,50,47) -> U
  cycle4(s, 0, 18, 27, 53)
  cycle4(s, 3, 21, 30, 50)
  cycle4(s, 6, 24, 33, 47)
}

function moveF(s: FaceColor[]): void {
  rotateFaceCW(s, 18)
  // U(6,7,8) -> R(9,12,15) -> D(29,28,27) -> L(44,41,38) -> U
  cycle4(s, 6, 9, 29, 44)
  cycle4(s, 7, 12, 28, 41)
  cycle4(s, 8, 15, 27, 38)
}

function moveB(s: FaceColor[]): void {
  rotateFaceCW(s, 45)
  // U(2,1,0) -> L(36,39,42) -> D(33,34,35) -> R(17,14,11) -> U
  cycle4(s, 2, 36, 33, 17)
  cycle4(s, 1, 39, 34, 14)
  cycle4(s, 0, 42, 35, 11)
}

// M follows L direction
function moveM(s: FaceColor[]): void {
  cycle4(s, 1, 19, 28, 52)
  cycle4(s, 4, 22, 31, 49)
  cycle4(s, 7, 25, 34, 46)
}

// E follows D direction
function moveE(s: FaceColor[]): void {
  cycle4(s, 21, 12, 48, 39)
  cycle4(s, 22, 13, 49, 40)
  cycle4(s, 23, 14, 50, 41)
}

// S follows F direction
function moveS(s: FaceColor[]): void {
  cycle4(s, 3, 10, 32, 43)
  cycle4(s, 4, 13, 31, 40)
  cycle4(s, 5, 16, 30, 37)
}

function repeat(fn: (s: FaceColor[]) => void, s: FaceColor[], times: number): void {
  for (let i = 0; i < times; i++) fn(s)
}

function applyBaseMove(s: FaceColor[], base: string): void {
  switch (base) {
    case 'U': moveU(s); break
    case 'D': moveD(s); break
    case 'R': moveR(s); break
    case 'L': moveL(s); break
    case 'F': moveF(s); break
    case 'B': moveB(s); break
    case 'M': moveM(s); break
    case 'E': moveE(s); break
    case 'S': moveS(s); break
    case 'r': moveR(s); repeat(moveM, s, 3); break
    case 'l': moveL(s); moveM(s); break
    case 'u': moveU(s); repeat(moveE, s, 3); break
    case 'd': moveD(s); moveE(s); break
    case 'f': moveF(s); moveS(s); break
    case 'b': moveB(s); repeat(moveS, s, 3); break
    case 'x': moveR(s); repeat(moveM, s, 3); repeat(moveL, s, 3); break
    case 'y': moveU(s); repeat(moveE, s, 3); repeat(moveD, s, 3); break
    case 'z': moveF(s); moveS(s); repeat(moveB, s, 3); break
  }
}

export function expandFormulaMoves(formula: string): string[] {
  const tokens = tokenizeFormula(formula, '3x3')
  const stack: string[][] = [[]]

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (t === '(') {
      stack.push([])
    } else if (t === ')') {
      const group = stack.pop() ?? []
      let mult = 1
      if (i + 1 < tokens.length && /^[0-9]+$/.test(tokens[i + 1])) {
        mult = Number(tokens[i + 1])
        i++
      }
      const target = stack[stack.length - 1]
      for (let m = 0; m < mult; m++) target.push(...group)
    } else if (/^[0-9]+$/.test(t)) {
      const target = stack[stack.length - 1]
      const prev = target[target.length - 1]
      if (prev) {
        const mult = Number(t)
        for (let m = 1; m < mult; m++) target.push(prev)
      }
    } else {
      stack[stack.length - 1].push(t)
    }
  }
  return stack[0]
}

export function applyMoveToken(s: FaceColor[], token: string): void {
  const base = token[0]
  const suffix = token.slice(1)
  if (suffix === '') applyBaseMove(s, base)
  else if (suffix === "'") repeat((c) => applyBaseMove(c, base), s, 3)
  else if (suffix === '2' || suffix === "2'") repeat((c) => applyBaseMove(c, base), s, 2)
}

export function invertMoveToken(token: string): string {
  const base = token[0]
  const suffix = token.slice(1)
  if (suffix === '') return `${base}'`
  if (suffix === "'") return base
  return `${base}2`
}

export function applyMoves(s: FaceColor[], moves: string[]): FaceColor[] {
  const copy = [...s]
  for (const m of moves) applyMoveToken(copy, m)
  return copy
}

/**
 * Normalize whole-cube rotation so that D center is 'D' (White) and F center is 'F' (Green),
 * used when an algorithm contains x/y/z or wide/slice moves.
 */
export function normalizeCubeOrientation(state: FaceColor[]): FaceColor[] {
  const s = [...state]
  // Put D center ('D') on index 31
  if (s[4] === 'D') repeat((c) => applyBaseMove(c, 'x'), s, 2)
  else if (s[22] === 'D') repeat((c) => applyBaseMove(c, 'x'), s, 3)
  else if (s[49] === 'D') applyBaseMove(s, 'x')
  else if (s[13] === 'D') applyBaseMove(s, 'z')
  else if (s[40] === 'D') repeat((c) => applyBaseMove(c, 'z'), s, 3)

  // Put F center ('F') on index 22 by y rotations
  for (let i = 0; i < 4; i++) {
    if (s[22] === 'F') break
    applyBaseMove(s, 'y')
  }
  return s
}

/**
 * Given a solving algorithm, return the pre-algorithm case state
 * (solved cube with inverse(algorithm) applied, normalized to White D / Green F).
 */
export function getCaseStateFromAlgorithm(formula: string): FaceColor[] {
  const moves = expandFormulaMoves(formula)
  const inverted = moves.slice().reverse().map(invertMoveToken)
  const raw = applyMoves(createSolvedCube(), inverted)
  return normalizeCubeOrientation(raw)
}

export function isSolvedCube(state: FaceColor[]): boolean {
  const solved = createSolvedCube()
  for (let i = 0; i < 54; i++) {
    if (state[i] !== solved[i]) return false
  }
  return true
}
