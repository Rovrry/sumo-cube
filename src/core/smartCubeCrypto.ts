/**
 * Pure TypeScript FIPS-197 AES-128-ECB block cipher, MAC-salted overlapping packet codec,
 * and CRC-16/Modbus helper for multi-brand smart cube BLE interoperability.
 */

const SBOX = new Uint8Array([
  0x63, 0x7c, 0x77, 0x7b, 0xf2, 0x6b, 0x6f, 0xc5, 0x30, 0x01, 0x67, 0x2b, 0xfe, 0xd7, 0xab, 0x76,
  0xca, 0x82, 0xc9, 0x7d, 0xfa, 0x59, 0x47, 0xf0, 0xad, 0xd4, 0xa2, 0xaf, 0x9c, 0xa4, 0x72, 0xc0,
  0xb7, 0xfd, 0x93, 0x26, 0x36, 0x3f, 0xf7, 0xcc, 0x34, 0xa5, 0xe5, 0xf1, 0x71, 0xd8, 0x31, 0x15,
  0x04, 0xc7, 0x23, 0xc3, 0x18, 0x96, 0x05, 0x9a, 0x07, 0x12, 0x80, 0xe2, 0xeb, 0x27, 0xb2, 0x75,
  0x09, 0x83, 0x2c, 0x1a, 0x1b, 0x6e, 0x5a, 0xa0, 0x52, 0x3b, 0xd6, 0xb3, 0x29, 0xe3, 0x2f, 0x84,
  0x53, 0xd1, 0x00, 0xed, 0x20, 0xfc, 0xb1, 0x5b, 0x6a, 0xcb, 0xbe, 0x39, 0x4a, 0x4c, 0x58, 0xcf,
  0xd0, 0xef, 0xaa, 0xfb, 0x43, 0x4d, 0x33, 0x85, 0x45, 0xf9, 0x02, 0x7f, 0x50, 0x3c, 0x9f, 0xa8,
  0x51, 0xa3, 0x40, 0x8f, 0x92, 0x9d, 0x38, 0xf5, 0xbc, 0xb6, 0xda, 0x21, 0x10, 0xff, 0xf3, 0xd2,
  0xcd, 0x0c, 0x13, 0xec, 0x5f, 0x97, 0x44, 0x17, 0xc4, 0xa7, 0x7e, 0x3d, 0x64, 0x5d, 0x19, 0x73,
  0x60, 0x81, 0x4f, 0xdc, 0x22, 0x2a, 0x90, 0x88, 0x46, 0xee, 0xb8, 0x14, 0xde, 0x5e, 0x0b, 0xdb,
  0xe0, 0x32, 0x3a, 0x0a, 0x49, 0x06, 0x24, 0x5c, 0xc2, 0xd3, 0xac, 0x62, 0x91, 0x95, 0xe4, 0x79,
  0xe7, 0xc8, 0x37, 0x6d, 0x8d, 0xd5, 0x4e, 0xa9, 0x6c, 0x56, 0xf4, 0xea, 0x65, 0x7a, 0xae, 0x08,
  0xba, 0x78, 0x25, 0x2e, 0x1c, 0xa6, 0xb4, 0xc6, 0xe8, 0xdd, 0x74, 0x1f, 0x4b, 0xbd, 0x8b, 0x8a,
  0x70, 0x3e, 0xb5, 0x66, 0x48, 0x03, 0xf6, 0x0e, 0x61, 0x35, 0x57, 0xb9, 0x86, 0xc1, 0x1d, 0x9e,
  0xe1, 0xf8, 0x98, 0x11, 0x69, 0xd9, 0x8e, 0x94, 0x9b, 0x1e, 0x87, 0xe9, 0xce, 0x55, 0x28, 0xdf,
  0x8c, 0xa1, 0x89, 0x0d, 0xbf, 0xe6, 0x42, 0x68, 0x41, 0x99, 0x2d, 0x0f, 0xb0, 0x54, 0xbb, 0x16
])

const INV_SBOX = new Uint8Array(256)
for (let i = 0; i < 256; i++) INV_SBOX[SBOX[i]] = i

const RCON = new Uint8Array([0x00, 0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1b, 0x36])

function xtime(a: number): number {
  return ((a << 1) ^ (a & 0x80 ? 0x1b : 0)) & 0xff
}

function gmul(a: number, b: number): number {
  let res = 0
  let aa = a
  let bb = b
  for (let i = 0; i < 8; i++) {
    if (bb & 1) res ^= aa
    aa = xtime(aa)
    bb >>= 1
  }
  return res
}

function expandAes128Key(key: Uint8Array): Uint8Array {
  const rk = new Uint8Array(176)
  rk.set(key.subarray(0, 16), 0)
  for (let i = 4; i < 44; i++) {
    const prev = (i - 1) * 4
    let t0 = rk[prev]
    let t1 = rk[prev + 1]
    let t2 = rk[prev + 2]
    let t3 = rk[prev + 3]
    if (i % 4 === 0) {
      const tmp = t0
      t0 = SBOX[t1] ^ RCON[i / 4]
      t1 = SBOX[t2]
      t2 = SBOX[t3]
      t3 = SBOX[tmp]
    }
    const base = (i - 4) * 4
    const dst = i * 4
    rk[dst] = rk[base] ^ t0
    rk[dst + 1] = rk[base + 1] ^ t1
    rk[dst + 2] = rk[base + 2] ^ t2
    rk[dst + 3] = rk[base + 3] ^ t3
  }
  return rk
}

function addRoundKey(s: Uint8Array, rk: Uint8Array, round: number): void {
  const off = round * 16
  for (let i = 0; i < 16; i++) s[i] ^= rk[off + i]
}

export function aes128EncryptBlock(input: Uint8Array, key: Uint8Array): Uint8Array {
  const rk = expandAes128Key(key)
  const s = new Uint8Array(16)
  s.set(input.subarray(0, 16))
  addRoundKey(s, rk, 0)

  for (let round = 1; round <= 10; round++) {
    // SubBytes
    for (let i = 0; i < 16; i++) s[i] = SBOX[s[i]]
    // ShiftRows
    let t = s[1]
    s[1] = s[5]; s[5] = s[9]; s[9] = s[13]; s[13] = t
    t = s[2]; s[2] = s[10]; s[10] = t
    t = s[6]; s[6] = s[14]; s[14] = t
    t = s[15]; s[15] = s[11]; s[11] = s[7]; s[7] = s[3]; s[3] = t
    // MixColumns (rounds 1..9)
    if (round < 10) {
      for (let c = 0; c < 4; c++) {
        const i = c * 4
        const a0 = s[i], a1 = s[i + 1], a2 = s[i + 2], a3 = s[i + 3]
        s[i] = gmul(a0, 2) ^ gmul(a1, 3) ^ a2 ^ a3
        s[i + 1] = a0 ^ gmul(a1, 2) ^ gmul(a2, 3) ^ a3
        s[i + 2] = a0 ^ a1 ^ gmul(a2, 2) ^ gmul(a3, 3)
        s[i + 3] = gmul(a0, 3) ^ a1 ^ a2 ^ gmul(a3, 2)
      }
    }
    addRoundKey(s, rk, round)
  }
  return s
}

export function aes128DecryptBlock(input: Uint8Array, key: Uint8Array): Uint8Array {
  const rk = expandAes128Key(key)
  const s = new Uint8Array(16)
  s.set(input.subarray(0, 16))
  addRoundKey(s, rk, 10)

  for (let round = 9; round >= 0; round--) {
    // InvShiftRows
    let t = s[13]
    s[13] = s[9]; s[9] = s[5]; s[5] = s[1]; s[1] = t
    t = s[2]; s[2] = s[10]; s[10] = t
    t = s[6]; s[6] = s[14]; s[14] = t
    t = s[3]; s[3] = s[7]; s[7] = s[11]; s[11] = s[15]; s[15] = t
    // InvSubBytes
    for (let i = 0; i < 16; i++) s[i] = INV_SBOX[s[i]]
    addRoundKey(s, rk, round)
    // InvMixColumns (rounds 9..1)
    if (round > 0) {
      for (let c = 0; c < 4; c++) {
        const i = c * 4
        const a0 = s[i], a1 = s[i + 1], a2 = s[i + 2], a3 = s[i + 3]
        s[i] = gmul(a0, 0x0e) ^ gmul(a1, 0x0b) ^ gmul(a2, 0x0d) ^ gmul(a3, 0x09)
        s[i + 1] = gmul(a0, 0x09) ^ gmul(a1, 0x0e) ^ gmul(a2, 0x0b) ^ gmul(a3, 0x0d)
        s[i + 2] = gmul(a0, 0x0d) ^ gmul(a1, 0x09) ^ gmul(a2, 0x0e) ^ gmul(a3, 0x0b)
        s[i + 3] = gmul(a0, 0x0b) ^ gmul(a1, 0x0d) ^ gmul(a2, 0x09) ^ gmul(a3, 0x0e)
      }
    }
  }
  return s
}

/**
 * Derives per-cube 16-byte key & IV from protocol root constants + 6-byte display-order MAC.
 */
export function deriveMacSaltedKeyIv(
  keyBase: Uint8Array,
  ivBase: Uint8Array,
  mac: Uint8Array
): { key: Uint8Array; iv: Uint8Array } {
  const key = new Uint8Array(keyBase)
  const iv = new Uint8Array(ivBase)
  for (let i = 0; i < 6; i++) {
    const salt = mac[5 - i] ?? 0
    key[i] = (key[i] + salt) % 255
    iv[i] = (iv[i] + salt) % 255
  }
  return { key, iv }
}

/**
 * Encodes a 16- or 20-byte GAN/MoYu-MY3 BLE packet (front block XOR IV -> AES, then tail block if len > 16).
 */
export function encodeCubePacket(data: Uint8Array, key: Uint8Array, iv: Uint8Array): Uint8Array {
  const out = new Uint8Array(data)
  if (out.length < 16) return out

  const first = new Uint8Array(16)
  for (let i = 0; i < 16; i++) first[i] = out[i] ^ iv[i]
  out.set(aes128EncryptBlock(first, key), 0)

  if (out.length > 16) {
    const off = out.length - 16
    const tail = new Uint8Array(16)
    for (let i = 0; i < 16; i++) tail[i] = out[off + i] ^ iv[i]
    out.set(aes128EncryptBlock(tail, key), off)
  }
  return out
}

/**
 * Decodes a 16- or 20-byte GAN/MoYu-MY3 BLE packet (tail block first if len > 16, then front block).
 */
export function decodeCubePacket(data: Uint8Array, key: Uint8Array, iv: Uint8Array): Uint8Array {
  const out = new Uint8Array(data)
  if (out.length < 16) return out

  if (out.length > 16) {
    const off = out.length - 16
    const decTail = aes128DecryptBlock(out.subarray(off, off + 16), key)
    for (let i = 0; i < 16; i++) out[off + i] = decTail[i] ^ iv[i]
  }

  const decFirst = aes128DecryptBlock(out.subarray(0, 16), key)
  for (let i = 0; i < 16; i++) out[i] = decFirst[i] ^ iv[i]
  return out
}

/**
 * Standard CRC-16/Modbus (poly 0xA001, init 0xFFFF).
 */
export function crc16Modbus(bytes: Uint8Array): number {
  let crc = 0xffff
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i]
    for (let b = 0; b < 8; b++) {
      crc = (crc & 1) ? ((crc >>> 1) ^ 0xa001) : (crc >>> 1)
    }
  }
  return crc & 0xffff
}
