// Zero-dependency ISO/IEC 18004 QR Code encoder (Byte mode, ECC Level L, Versions 1..6)
// Renders scannable UTF-8 half-block terminal QR codes and crisp inline SVGs for mobile LAN pairing.

// Capacity of Byte mode at ECC Level L for versions 1..6:
// V1: 17B (21x21), V2: 32B (25x25), V3: 53B (29x29), V4: 78B (33x33), V5: 106B (37x37), V6: 134B (41x41)
const VERSION_SPECS = [
  null,
  { totalCodewords: 26, ecCodewords: 7, blocks: 1, align: [] },
  { totalCodewords: 44, ecCodewords: 10, blocks: 1, align: [6, 18] },
  { totalCodewords: 70, ecCodewords: 15, blocks: 1, align: [6, 22] },
  { totalCodewords: 100, ecCodewords: 20, blocks: 1, align: [6, 26] },
  { totalCodewords: 134, ecCodewords: 26, blocks: 1, align: [6, 30] },
  { totalCodewords: 172, ecCodewords: 18, blocks: 2, align: [6, 34] }
]

const GF_EXP = new Uint8Array(512)
const GF_LOG = new Uint8Array(256)
;(() => {
  let x = 1
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x
    GF_LOG[x] = i
    x <<= 1
    if (x & 0x100) x ^= 0x11d
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255]
})()

function gfMul(a, b) {
  return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]]
}

function rsGeneratorPoly(degree) {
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

function rsEncode(data, ecLen) {
  const gen = rsGeneratorPoly(ecLen)
  const rem = new Uint8Array(ecLen)
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0]
    rem.copyWithin(0, 1)
    rem[ecLen - 1] = 0
    for (let j = 0; j < ecLen; j++) {
      rem[j] ^= gfMul(gen[j + 1], factor)
    }
  }
  return rem
}

function pickVersion(byteLen) {
  for (let v = 1; v <= 6; v++) {
    const spec = VERSION_SPECS[v]
    const dataCap = spec.totalCodewords - spec.ecCodewords * spec.blocks - 2
    if (byteLen <= dataCap) return v
  }
  throw new Error('QR payload exceeds 134 bytes')
}

function buildCodewords(bytes, version) {
  const spec = VERSION_SPECS[version]
  const dataCodewordsLen = spec.totalCodewords - spec.ecCodewords * spec.blocks
  const bits = []
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1)
  }
  pushBits(0b0100, 4) // Byte mode
  pushBits(bytes.length, 8)
  for (const b of bytes) pushBits(b, 8)

  const maxBits = dataCodewordsLen * 8
  const term = Math.min(4, maxBits - bits.length)
  pushBits(0, term)
  while (bits.length % 8 !== 0) bits.push(0)

  const data = new Uint8Array(dataCodewordsLen)
  for (let i = 0; i < bits.length / 8; i++) {
    let byte = 0
    for (let b = 0; b < 8; b++) byte = (byte << 1) | bits[i * 8 + b]
    data[i] = byte
  }
  const pads = [0xec, 0x11]
  for (let i = bits.length / 8, p = 0; i < dataCodewordsLen; i++, p ^= 1) {
    data[i] = pads[p]
  }

  if (spec.blocks === 1) {
    const ec = rsEncode(data, spec.ecCodewords)
    const out = new Uint8Array(spec.totalCodewords)
    out.set(data, 0)
    out.set(ec, data.length)
    return out
  }

  const blockDataLen = dataCodewordsLen / spec.blocks
  const dataBlocks = []
  const ecBlocks = []
  for (let b = 0; b < spec.blocks; b++) {
    const slice = data.subarray(b * blockDataLen, (b + 1) * blockDataLen)
    dataBlocks.push(slice)
    ecBlocks.push(rsEncode(slice, spec.ecCodewords))
  }
  const out = new Uint8Array(spec.totalCodewords)
  let ptr = 0
  for (let i = 0; i < blockDataLen; i++) {
    for (let b = 0; b < spec.blocks; b++) out[ptr++] = dataBlocks[b][i]
  }
  for (let i = 0; i < spec.ecCodewords; i++) {
    for (let b = 0; b < spec.blocks; b++) out[ptr++] = ecBlocks[b][i]
  }
  return out
}

function formatBitsForMask(mask) {
  // ECC Level L = 01
  const data = (0b01 << 3) | mask
  let rem = data << 10
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10)
  }
  return ((data << 10) | rem) ^ 0x5412
}

export function encodeQrMatrix(text) {
  const bytes = Buffer.from(String(text), 'utf8')
  const version = pickVersion(bytes.length)
  const size = version * 4 + 17
  const grid = Array.from({ length: size }, () => new Uint8Array(size))
  const reserved = Array.from({ length: size }, () => new Uint8Array(size))

  const setModule = (r, c, dark, isReserved = true) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return
    grid[r][c] = dark ? 1 : 0
    if (isReserved) reserved[r][c] = 1
  }

  const drawFinder = (top, left) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6
        const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6
        const inInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4
        setModule(top + dr, left + dc, inOuter && (onBorder || inInner), true)
      }
    }
  }

  drawFinder(0, 0)
  drawFinder(0, size - 7)
  drawFinder(size - 7, 0)

  for (let i = 8; i < size - 8; i++) {
    setModule(6, i, i % 2 === 0, true)
    setModule(i, 6, i % 2 === 0, true)
  }

  const align = VERSION_SPECS[version].align
  for (const r of align) {
    for (const c of align) {
      if (reserved[r][c]) continue
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1
          setModule(r + dr, c + dc, dark, true)
        }
      }
    }
  }

  // Dark module & reserve format info slots
  setModule(size - 8, 8, true, true)
  for (let i = 0; i < 9; i++) {
    if (!reserved[8][i]) reserved[8][i] = 1
    if (!reserved[i][8]) reserved[i][8] = 1
  }
  for (let i = 0; i < 8; i++) {
    reserved[8][size - 1 - i] = 1
    reserved[size - 1 - i][8] = 1
  }

  const codewords = buildCodewords(bytes, version)
  let bitIdx = 0
  const totalBits = codewords.length * 8
  let upward = true

  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col = 5
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step
      for (let dx = 0; dx < 2; dx++) {
        const c = col - dx
        if (reserved[r][c]) continue
        let dark = false
        if (bitIdx < totalBits) {
          dark = Boolean((codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1)
          bitIdx++
        }
        // Apply mask 0: (r + c) % 2 === 0
        if ((r + c) % 2 === 0) dark = !dark
        grid[r][c] = dark ? 1 : 0
      }
    }
    upward = !upward
  }

  // Write format info for mask 0
  const fmt = formatBitsForMask(0)
  const fmtBit = (i) => Boolean((fmt >>> i) & 1)
  const posA = [
    [8, 0],
    [8, 1],
    [8, 2],
    [8, 3],
    [8, 4],
    [8, 5],
    [8, 7],
    [8, 8],
    [7, 8],
    [5, 8],
    [4, 8],
    [3, 8],
    [2, 8],
    [1, 8],
    [0, 8]
  ]
  for (let i = 0; i < 15; i++) {
    const [r, c] = posA[i]
    grid[r][c] = fmtBit(14 - i) ? 1 : 0
  }
  for (let i = 0; i < 7; i++) {
    grid[size - 1 - i][8] = fmtBit(14 - i) ? 1 : 0
  }
  for (let i = 7; i < 15; i++) {
    grid[8][size - 15 + i] = fmtBit(14 - i) ? 1 : 0
  }

  return grid
}

export function renderQrTerminal(text, indent = '  ') {
  const m = encodeQrMatrix(text)
  const n = m.length
  const pad = 2
  const total = n + pad * 2
  const isDark = (r, c) => {
    const mr = r - pad
    const mc = c - pad
    if (mr < 0 || mc < 0 || mr >= n || mc >= n) return false
    return m[mr][mc] === 1
  }
  const lines = []
  // Invert on dark terminals: light quiet zone = full block, dark module = space,
  // using UTF-8 half blocks so aspect ratio is a perfect square in every terminal!
  for (let r = 0; r < total; r += 2) {
    let row = indent
    for (let c = 0; c < total; c++) {
      const topLight = !isDark(r, c)
      const botLight = r + 1 < total ? !isDark(r + 1, c) : false
      if (topLight && botLight) row += '█'
      else if (topLight && !botLight) row += '▀'
      else if (!topLight && botLight) row += '▄'
      else row += ' '
    }
    lines.push(row)
  }
  return lines.join('\n')
}

export function renderQrSvg(text, sizePx = 176) {
  const m = encodeQrMatrix(text)
  const n = m.length
  const pad = 2
  const view = n + pad * 2
  let d = ''
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (m[r][c]) d += `M${c + pad},${r + pad}h1v1h-1z`
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${sizePx}" height="${sizePx}" viewBox="0 0 ${view} ${view}" shape-rendering="crispEdges"><rect width="${view}" height="${view}" rx="1.5" fill="#ffffff"/><path d="${d}" fill="#0f172a"/></svg>`
}
