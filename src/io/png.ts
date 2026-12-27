/** Writes the print size into a PNG or JPEG, so that a layout program places it at the right size. */
export function withDpi(file: Uint8Array, dpi: number): Uint8Array {
  if (file[0] === 0x89 && file[1] === 0x50) return pngWithDpi(file, dpi)
  if (file[0] === 0xff && file[1] === 0xd8) return jpegWithDpi(file, dpi)
  return file
}

const table = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (const b of bytes) c = table[(c ^ b) & 255]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function pngWithDpi(file: Uint8Array, dpi: number): Uint8Array {
  const chunk = new Uint8Array(21)
  const v = new DataView(chunk.buffer)
  const perMetre = Math.round(dpi / 0.0254)
  v.setUint32(0, 9)
  chunk.set([0x70, 0x48, 0x59, 0x73], 4) // pHYs
  v.setUint32(8, perMetre)
  v.setUint32(12, perMetre)
  chunk[16] = 1 // per metre
  v.setUint32(17, crc32(chunk.subarray(4, 17)))
  // It belongs after the header, which is always 25 bytes long and comes first. An existing one is left out
  const parts: Uint8Array[] = [file.subarray(0, 33), chunk]
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength)
  for (let at = 33; at + 12 <= file.length; ) {
    const size = view.getUint32(at) + 12
    const isDpi = file[at + 4] === 0x70 && file[at + 5] === 0x48 && file[at + 6] === 0x59 && file[at + 7] === 0x73
    if (!isDpi) parts.push(file.subarray(at, at + size))
    at += size
  }
  return join(parts)
}

function jpegWithDpi(file: Uint8Array, dpi: number): Uint8Array {
  const n = Math.round(dpi)
  const jfif = new Uint8Array([0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 1, n >> 8, n & 255, n >> 8, n & 255, 0, 0])
  const hasJfif = file[2] === 0xff && file[3] === 0xe0
  const rest = hasJfif ? 4 + ((file[4]! << 8) | file[5]!) : 2
  return join([file.subarray(0, 2), jfif, file.subarray(rest)])
}

export function join(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

export const pixelsFor = (mm: number, dpi: number): number => Math.round((mm / 25.4) * dpi)
export const mmFor = (pixels: number, dpi: number): number => (pixels / dpi) * 25.4
