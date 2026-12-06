/**
 * Clean-room MIT pure TypeScript ISO/IEC 18004 QR Code generator (Byte mode, ECC Level L, Versions 1–6)
 * for 100% offline local URL QR code rendering without external libraries or network access.
 */

interface QrVersionSpec {
  version: number
  size: number
  dataCodewords: number
  eccCodewords: number
  alignCenters: number[]
}

// ISO/IEC 18004 Table 9 (ECC Level L, single block for Versions 1–5, 2 blocks for Version 6 -> we use V1–V5 single-block + V6)
const QR_VERSIONS_L: readonly QrVersionSpec[] = [
  { version: 1, size: 21, dataCodewords: 19, eccCodewords: 7, alignCenters: [] },
  { version: 2, size: 25, dataCodewords: 34, eccCodewords: 10, alignCenters: [6, 18] },
  { version: 3, size: 29, dataCodewords: 55, eccCodewords: 15, alignCenters: [6, 22] },
  { version: 4, size: 33, dataCodewords: 80, eccCodewords: 20, alignCenters: [6, 26] },
  { version: 5, size: 37, dataCodewords: 108, eccCodewords: 26, alignCenters: [6, 30] }
]

// GF(256) with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11D)
const GF_EXP = new Uint8Array(512)
const GF_LOG = new Uint8Array(256)
;(function initGaloisTables() {
  let x = 1
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x
    GF_LOG[x] = i
    x <<= 1
    if (x & 0x100) x ^= 0x11d
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255]
  }
})()

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0
  return GF_EXP[GF_LOG[a] + GF_LOG[b]]
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1])
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1)
    const root = GF_EXP[i]
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j]
      next[j + 1] ^= gfMul(poly[j], root)
    }
    poly = next
  }
  return poly
}

function rsComputeEcc(data: Uint8Array, eccLen: number): Uint8Array {
  const gen = rsGeneratorPoly(eccLen)
  const rem = new Uint8Array(eccLen)
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0]
    for (let j = 0; j < eccLen - 1; j++) {
      rem[j] = rem[j + 1] ^ gfMul(gen[j + 1], factor)
    }
    rem[eccLen - 1] = gfMul(gen[eccLen], factor)
  }
  return rem
}

/**
 * Computes 15-bit BCH format string for ECC Level L (bits 01) + mask pattern (0..7),
 * XORed with ISO/IEC 18004 mask 0x5412.
 */
function computeFormatBitsL(mask: number): number {
  const data = (0b01 << 3) | (mask & 7)
  let rem = data << 10
  for (let bit = 14; bit >= 10; bit--) {
    if ((rem >> bit) & 1) {
      rem ^= 0x537 << (bit - 10)
    }
  }
  return ((data << 10) | rem) ^ 0x5412
}

export interface QrMatrixResult {
  version: number
  size: number
  modules: boolean[][]
}

export function generateQrMatrix(text: string): QrMatrixResult {
  const payload = new TextEncoder().encode(text)
  // Byte mode header: 4 bits mode (0100) + 8 bits length + payload + 4 bits terminator
  const spec = QR_VERSIONS_L.find((v) => payload.length + 2 <= v.dataCodewords)
  if (!spec) {
    throw new Error(`QR payload too long (${payload.length} bytes, max 106 bytes)`)
  }

  // 1. Build bit stream
  const bits: number[] = []
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1)
  }
  pushBits(0b0100, 4) // Byte mode indicator
  pushBits(payload.length, 8) // Character count (8-bit for V1–V9)
  for (const b of payload) pushBits(b, 8)

  const maxBits = spec.dataCodewords * 8
  pushBits(0, Math.min(4, maxBits - bits.length)) // Terminator
  while (bits.length % 8 !== 0) bits.push(0) // Byte alignment

  const dataBytes = new Uint8Array(spec.dataCodewords)
  const filledBytes = bits.length / 8
  for (let i = 0; i < filledBytes; i++) {
    let byte = 0
    for (let b = 0; b < 8; b++) byte = (byte << 1) | bits[i * 8 + b]
    dataBytes[i] = byte
  }
  const padCycle = [0xec, 0x11]
  for (let i = filledBytes; i < spec.dataCodewords; i++) {
    dataBytes[i] = padCycle[(i - filledBytes) % 2]
  }

  // 2. Append Reed-Solomon ECC codewords
  const eccBytes = rsComputeEcc(dataBytes, spec.eccCodewords)
  const codewords = new Uint8Array(dataBytes.length + eccBytes.length)
  codewords.set(dataBytes, 0)
  codewords.set(eccBytes, dataBytes.length)

  // 3. Place fixed function patterns on matrix
  const size = spec.size
  const isFunc: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false))
  const grid: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false))

  const setFunc = (r: number, c: number, dark: boolean) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return
    isFunc[r][c] = true
    grid[r][c] = dark
  }

  // Finder patterns + separators (top-left, top-right, bottom-left)
  const drawFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr
        const c = left + dc
        if (r < 0 || r >= size || c < 0 || c >= size) continue
        const inBorder = dr === -1 || dr === 7 || dc === -1 || dc === 7
        const dark =
          !inBorder &&
          (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4))
        setFunc(r, c, dark)
      }
    }
  }
  drawFinder(0, 0)
  drawFinder(0, size - 7)
  drawFinder(size - 7, 0)

  // Alignment patterns
  for (const rCenter of spec.alignCenters) {
    for (const cCenter of spec.alignCenters) {
      // Skip corners overlapping finders
      if (isFunc[rCenter][cCenter]) continue
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc))
          setFunc(rCenter + dr, cCenter + dc, dist !== 1)
        }
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0)
    setFunc(i, 6, i % 2 === 0)
  }

  // Reserve format info areas + mandatory dark module
  for (let i = 0; i <= 8; i++) {
    if (!isFunc[8][i]) setFunc(8, i, false)
    if (!isFunc[i][8]) setFunc(i, 8, false)
  }
  for (let i = 0; i < 8; i++) {
    setFunc(8, size - 1 - i, false)
    setFunc(size - 1 - i, 8, false)
  }
  setFunc(size - 8, 8, true)

  // 4. Zigzag data placement
  let bitIdx = 0
  const totalBits = codewords.length * 8
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5 // Skip vertical timing column
    const upward = ((right + 1) & 2) === 0
    for (let vert = 0; vert < size; vert++) {
      const r = upward ? size - 1 - vert : vert
      for (let j = 0; j < 2; j++) {
        const c = right - j
        if (isFunc[r][c]) continue
        let bit = false
        if (bitIdx < totalBits) {
          bit = ((codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1) === 1
          bitIdx++
        }
        grid[r][c] = bit
      }
    }
  }

  // 5. Choose best mask pattern (0..7) by simplified balance + run-length penalty
  const maskPred = (mask: number, r: number, c: number): boolean => {
    switch (mask) {
      case 0: return (r + c) % 2 === 0
      case 1: return r % 2 === 0
      case 2: return c % 3 === 0
      case 3: return (r + c) % 3 === 0
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0
      default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
    }
  }

  let bestMask = 0
  let bestPenalty = Infinity
  let bestModules: boolean[][] = grid

  for (let mask = 0; mask < 8; mask++) {
    const candidate = grid.map((row, r) =>
      row.map((cell, c) => (isFunc[r][c] ? cell : maskPred(mask, r, c) ? !cell : cell))
    )

    // Write 15-bit format info around finders
    const fmt = computeFormatBitsL(mask)
    for (let i = 0; i <= 5; i++) candidate[8][i] = ((fmt >> (14 - i)) & 1) === 1
    candidate[8][7] = ((fmt >> 8) & 1) === 1
    candidate[8][8] = ((fmt >> 7) & 1) === 1
    candidate[7][8] = ((fmt >> 6) & 1) === 1
    for (let i = 0; i <= 5; i++) candidate[5 - i][8] = ((fmt >> (5 - i)) & 1) === 1

    for (let i = 0; i <= 7; i++) candidate[8][size - 1 - i] = ((fmt >> i) & 1) === 1
    for (let i = 0; i <= 6; i++) candidate[size - 1 - i][8] = ((fmt >> (14 - i)) & 1) === 1
    candidate[size - 8][8] = true

    // Evaluate penalty (runs + 2x2 blocks + balance)
    let penalty = 0
    let darkCount = 0
    for (let r = 0; r < size; r++) {
      let runLen = 1
      for (let c = 0; c < size; c++) {
        if (candidate[r][c]) darkCount++
        if (c > 0) {
          if (candidate[r][c] === candidate[r][c - 1]) runLen++
          else {
            if (runLen >= 5) penalty += 3 + (runLen - 5)
            runLen = 1
          }
        }
        if (
          r < size - 1 &&
          c < size - 1 &&
          candidate[r][c] === candidate[r][c + 1] &&
          candidate[r][c] === candidate[r + 1][c] &&
          candidate[r][c] === candidate[r + 1][c + 1]
        ) {
          penalty += 3
        }
      }
      if (runLen >= 5) penalty += 3 + (runLen - 5)
    }
    const ratioDiff = Math.abs((darkCount * 100) / (size * size) - 50)
    penalty += Math.floor(ratioDiff / 5) * 10

    if (penalty < bestPenalty) {
      bestPenalty = penalty
      bestMask = mask
      bestModules = candidate
    }
  }

  void bestMask
  return { version: spec.version, size, modules: bestModules }
}

/**
 * Generates a crisp standalone SVG string (with standard 4-module quiet zone)
 * suitable for rendering via `<img :src="qrToDataUri(url)" />`.
 */
export function generateQrSvg(text: string, darkColor = '#0F172A', lightColor = '#FFFFFF'): string {
  const { size, modules } = generateQrMatrix(text)
  const quiet = 4
  const total = size + quiet * 2
  const parts: string[] = []
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r][c]) {
        parts.push(`M${c + quiet},${r + quiet}h1v1h-1z`)
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="${lightColor}"/><path d="${parts.join('')}" fill="${darkColor}"/></svg>`
}

export function generateQrDataUri(text: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(generateQrSvg(text))}`
}
