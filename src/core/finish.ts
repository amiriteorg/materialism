// The small patterns on a surface: brushed metal, leather, cloth. Each is a square tile that repeats without a seam.
// They are calculated here, so there are no pictures to download and none with a licence of their own.
import { clamp, mix, smooth } from './math.ts'
import type { Finish } from './types.ts'

/** The finishes that are calculated here. */
export type Drawn = Exclude<Finish, 'none' | 'image' | 'skin' | 'scan'>
export const isDrawn = (f: Finish): f is Drawn => f !== 'none' && f !== 'image' && f !== 'skin' && f !== 'scan'

export interface Tile {
  size: number
  /** RGBA, one byte each. */
  normal: Uint8ClampedArray
  rough: Uint8ClampedArray
  color?: Uint8ClampedArray
  /** The colour has holes in it. */
  holes?: boolean
  /** How high each point is, and the height of white as a share of the tile's width. */
  height: Uint8ClampedArray
  relief: number
}

const wrap = (n: number, period: number): number => ((n % period) + period) % period

function random(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 2147483647 - 8191)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** Soft noise from 0 to 1 that repeats after `px` and `py` steps. */
function noise(x: number, y: number, px: number, py: number, seed: number): number {
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const u = smooth(x - x0)
  const v = smooth(y - y0)
  const at = (i: number, j: number): number => random(wrap(x0 + i, px), wrap(y0 + j, py), seed)
  return mix(mix(at(0, 0), at(1, 0), u), mix(at(0, 1), at(1, 1), u), v)
}

/** Long lines along u, `rows` of them across v and each with a start of its own, from 0 to 1. */
function lines(u: number, v: number, rows: number, bits: number, seed: number): number {
  const y = v * rows - 0.5
  const row = Math.floor(y)
  const at = (i: number): number => {
    const own = wrap(row + i, rows)
    const x = u * bits + random(own, 1, seed) * bits
    const x0 = Math.floor(x)
    return mix(random(wrap(x0, bits), own, seed + 100), random(wrap(x0 + 1, bits), own, seed + 100), smooth(x - x0))
  }
  return mix(at(0), at(1), smooth(y - row))
}

/** Distances to the nearest and second nearest of points strewn over a grid of `n` cells. */
function cells(x: number, y: number, n: number, seed: number): [number, number, number] {
  const cx = Math.floor(x)
  const cy = Math.floor(y)
  let first = 9
  let second = 9
  let id = 0
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) {
      const gx = wrap(cx + i, n)
      const gy = wrap(cy + j, n)
      const dx = cx + i + random(gx, gy, seed) - x
      const dy = cy + j + random(gx, gy, seed + 1) - y
      const d = Math.hypot(dx, dy)
      if (d < first) {
        second = first
        first = d
        id = random(gx, gy, seed + 2)
      } else if (d < second) second = d
    }
  return [first, second, id]
}

interface Point {
  /** Height from 0 to 1, where 1 is as high as `relief` of the tile's width. */
  h: number
  /** Multiplies the roughness. */
  r?: number
  /** Multiplies the colour. */
  c?: [number, number, number]
  /** 0 is a hole. */
  a?: number
}

interface Pattern {
  size: number
  relief: number
  at: (u: number, v: number) => Point
}

/** How deep the scratches are everywhere. Each is drawn for itself, which is a hundred times quicker than to ask every point. */
let scratches: Float32Array | null = null
function scratched(size: number): Float32Array {
  if (scratches) return scratches
  const out = new Float32Array(size * size)
  for (let k = 0; k < 150; k++) {
    const own = (i: number): number => random(k, i, 70)
    const turn = own(0) * Math.PI
    const long = (0.03 + 0.11 * own(1)) * size
    const wide = 0.7 + 1.5 * own(2) ** 3
    const bow = ((own(3) - 0.5) * 0.3) / long
    for (let s = -long; s <= long; s += 0.5)
      for (let w = -Math.ceil(wide); w <= Math.ceil(wide); w += 0.5) {
        const off = w + bow * s * s
        const x = wrap(Math.round(own(4) * size + Math.cos(turn) * s - Math.sin(turn) * off), size)
        const y = wrap(Math.round(own(5) * size + Math.sin(turn) * s + Math.cos(turn) * off), size)
        const deep = (1 - smooth(clamp(Math.abs(w) / wide, 0, 1))) * (1 - (s / long) ** 2) * (0.3 + 0.7 * own(6))
        out[y * size + x] = Math.max(out[y * size + x]!, deep)
      }
  }
  return (scratches = out)
}

const PATTERNS: Record<Drawn, Pattern> = {
  brushed: {
    size: 1024,
    relief: 0.0015,
    at: (u, v) => {
      // Every line starts at a place of its own, or the ends of them would stand in columns
      const fine = lines(u, v, 1024, 5, 1)
      const wide = lines(u, v, 256, 3, 2)
      const broad = lines(u, v, 44, 2, 3)
      const scratch = lines(u, v, 512, 9, 4)
      return { h: fine * 0.45 + wide * 0.4 + broad * 0.15 - (scratch > 0.86 ? (scratch - 0.86) * 1.3 : 0), r: 0.74 + 0.14 * wide + 0.12 * broad }
    },
  },
  blasted: {
    size: 512,
    relief: 0.006,
    at: (u, v) => ({ h: noise(u * 84, v * 84, 84, 84, 4) * 0.6 + noise(u * 150, v * 150, 150, 150, 5) * 0.4, r: 1 }),
  },
  grain: {
    size: 512,
    relief: 0.014,
    at: (u, v) => {
      const [a] = cells(u * 26, v * 26, 26, 6)
      const n = noise(u * 60, v * 60, 60, 60, 9)
      return { h: smooth(1 - a) * 0.75 + n * 0.25, r: 0.9 + 0.1 * n }
    },
  },
  leather: {
    size: 1024,
    relief: 0.02,
    at: (u, v) => {
      const bend = (noise(u * 9, v * 9, 9, 9, 10) - 0.5) * 0.9
      const [a, b, id] = cells(u * 22 + bend, v * 22 - bend, 22, 11)
      const crease = smooth((b - a) * 3.2)
      const [c, d] = cells(u * 64, v * 64, 64, 14)
      const pore = random(Math.floor(u * 90), Math.floor(v * 90), 17) > 0.985 ? 0.4 : 0
      const h = crease * (0.75 + 0.15 * id) + smooth((d - c) * 2) * 0.12 - pore
      const shade = 0.8 + 0.2 * crease
      return { h, r: mix(1, 0.82, crease), c: [shade, shade, shade] }
    },
  },
  weave: {
    size: 512,
    relief: 0.035,
    at: (u, v) => {
      const n = 10
      const x = u * n
      const y = v * n
      const over = (Math.floor(x) + Math.floor(y)) % 2 === 0
      const fx = x - Math.floor(x) - 0.5
      const fy = y - Math.floor(y) - 0.5
      const across = over ? fy : fx
      const along = over ? fx : fy
      const round = Math.sqrt(Math.max(0, 1 - (across * 2.05) ** 2))
      const arch = Math.cos(along * Math.PI) * 0.6 + 0.4
      const twist = Math.sin((along * 5 + across * 4) * Math.PI) * 0.06
      const fibre = noise(u * 160, v * 160, 160, 160, 20) * 0.14
      const h = clamp(round * arch + twist + fibre - 0.07, 0, 1)
      const own = 0.88 + 0.12 * random(over ? Math.floor(y) : Math.floor(x), over ? 1 : 2, 21)
      const shade = mix(0.45, 1, smooth(h * 1.4)) * own
      return { h, c: [shade, shade, shade] }
    },
  },
  knit: {
    size: 512,
    relief: 0.05,
    at: (u, v) => {
      const n = 9
      const x = u * n
      const fx = x - Math.floor(x) - 0.5
      const side = Math.sign(fx) || 1
      const lean = v * n * 1.0 + Math.abs(fx) * 1.5
      const fy = lean - Math.floor(lean) - 0.5
      const strand = Math.sqrt(Math.max(0, 1 - (fy * 2.1) ** 2))
      const edge = Math.sqrt(Math.max(0, 1 - ((Math.abs(fx) - 0.25) * 3.9) ** 2))
      const fibre = noise((u + side * v) * 130, v * 130, 130, 130, 23) * 0.18
      const h = clamp(strand * edge + fibre - 0.09, 0, 1)
      const shade = mix(0.4, 1, smooth(h * 1.3))
      return { h, c: [shade, shade, shade] }
    },
  },
  carbon: {
    size: 512,
    relief: 0.006,
    at: (u, v) => {
      // Twill: each bundle goes over two and under two, one step further in each row
      const n = 8
      const x = u * n
      const y = v * n
      const step = wrap(Math.floor(x) - Math.floor(y), 4)
      const over = step < 2
      const across = (over ? y - Math.floor(y) : x - Math.floor(x)) - 0.5
      const fibre = noise(over ? u * 8 : u * 200, over ? v * 200 : v * 8, over ? 8 : 200, over ? 200 : 8, 25)
      const round = Math.sqrt(Math.max(0, 1 - (across * 1.8) ** 2))
      const shade = (over ? 1 : 0.42) * (0.8 + 0.35 * fibre) * (0.7 + 0.3 * round)
      const s = clamp(shade, 0, 1)
      return { h: round * 0.7 + fibre * 0.3, r: over ? 0.85 : 1, c: [s, s, s] }
    },
  },
  scratched: {
    size: 1024,
    relief: 0.0012,
    at: (u, v) => {
      const deep = scratched(1024)[Math.floor(v * 1024) * 1024 + Math.floor(u * 1024)]!
      return { h: 1 - deep, r: clamp(0.72 + 0.12 * noise(u * 5, v * 5, 5, 5, 77) + 0.28 * deep, 0, 1) }
    },
  },
  ripple: {
    size: 512,
    relief: 0.075,
    at: (u, v) => {
      const bend = (noise(u * 3, v * 3, 3, 3, 80) - 0.5) * 0.7
      return { h: noise(u * 5 + bend, v * 7 - bend, 5, 7, 81) * 0.75 + noise(u * 11, v * 13, 11, 13, 82) * 0.25, r: 1 }
    },
  },
  knurl: {
    size: 512,
    relief: 0.055,
    at: (u, v) => {
      const ridge = (x: number): number => Math.min(1, (1 - Math.abs(2 * (x - Math.floor(x)) - 1)) * 1.25)
      const h = Math.min(ridge((u + v) * 8), ridge((u - v) * 8))
      return { h, r: 0.85 + 0.15 * h }
    },
  },
  ribs: {
    size: 512,
    relief: 0.07,
    at: (_u, v) => {
      const t = v * 6 - Math.floor(v * 6) - 0.5
      return { h: Math.sqrt(Math.max(0, 1 - (t * 1.9) ** 2)), r: 1 }
    },
  },
  tread: {
    size: 512,
    relief: 0.028,
    at: (u, v) => {
      const n = 4
      const [x, y] = [u * n, v * n]
      const lean = (Math.floor(x) + Math.floor(y)) % 2 === 0 ? 1 : -1
      const [px, py] = [x - Math.floor(x) - 0.5, (y - Math.floor(y) - 0.5) * lean]
      const d = Math.abs((px + py) * 1.35) ** 1.7 + Math.abs((px - py) * 4.6) ** 1.7
      const bump = smooth(clamp((1 - d) * 2.2, 0, 1))
      return { h: bump * 0.95 + noise(u * 70, v * 70, 70, 70, 85) * 0.05, r: mix(1, 0.8, bump) }
    },
  },
  perforated: {
    size: 512,
    relief: 0.02,
    at: (u, v) => {
      const [d] = rows(u, v, 7, 8)
      return { h: smooth(clamp((d - 0.31) / 0.05, 0, 1)), c: [1, 1, 1], a: d < 0.31 ? 0 : 1 }
    },
  },
  honeycomb: {
    size: 512,
    relief: 0.03,
    at: (u, v) => {
      const [first, second] = rows(u, v, 7, 8)
      const wall = second - first
      return { h: 1 - smooth(clamp(wall / 0.17, 0, 1)), c: [1, 1, 1], a: wall > 0.17 ? 0 : 1 }
    },
  },
  quilted: {
    size: 512,
    relief: 0.11,
    at: (u, v) => {
      const [a, b] = [(u + v) * 3, (u - v) * 3]
      const seam = Math.min(Math.abs(a - Math.round(a)), Math.abs(b - Math.round(b)))
      const h = Math.sqrt(Math.abs(Math.sin(a * Math.PI) * Math.sin(b * Math.PI)))
      const [c, d] = cells(u * 46, v * 46, 46, 87)
      const stitch = seam < 0.014 && Math.abs(((a + b) * 9) % 1) < 0.62 ? 0.06 : 0
      const shade = 0.82 + 0.18 * smooth(clamp(seam * 9, 0, 1))
      return { h: clamp(h * 0.92 + smooth((d - c) * 2) * 0.02 + stitch, 0, 1), c: [shade, shade, shade] }
    },
  },
  linen: {
    size: 1024,
    relief: 0.014,
    at: (u, v) => {
      const n = 34
      // Linen thread is thick here and thin there
      const [slubX, slubY] = [lines(v, u, n, 5, 90), lines(u, v, n, 5, 91)]
      const t = threads(u, v, n, (x, y) => (x + y) % 2 === 0, 2.05)
      const thick = t.warp ? slubX : slubY
      const h = clamp(t.h * (0.62 + 0.5 * thick) * (0.55 + 0.45 * Math.cos(t.along * Math.PI)) + noise(u * 260, v * 260, 260, 260, 92) * 0.14 - 0.05, 0, 1)
      const shade = mix(0.5, 1, smooth(clamp(h * 1.5, 0, 1))) * (0.84 + 0.16 * thick)
      return { h, c: [shade, shade, shade] }
    },
  },
  twill: {
    size: 1024,
    relief: 0.012,
    at: (u, v) => {
      // Denim: the coloured thread goes over three and under one, one step further in each row. The other is white
      const n = 48
      const t = threads(u, v, n, (x, y) => wrap(x - y, 4) !== 0, 2)
      const fibre = noise(u * 320, v * 320, 320, 320, 94)
      const h = clamp(t.h * (t.warp ? 0.9 : 0.5) + fibre * 0.14 - 0.05, 0, 1)
      const worn = 0.75 + 0.25 * lines(v, u, 96, 6, 95)
      const s = t.warp ? 0.62 * worn * mix(0.6, 1, smooth(h)) + 0.08 * fibre : 0.96 * mix(0.55, 1, smooth(clamp(h * 2, 0, 1)))
      return { h, c: [s, s, s] }
    },
  },
  corduroy: {
    size: 512,
    relief: 0.06,
    at: (u, v) => {
      const t = v * 7 - Math.floor(v * 7) - 0.5
      const nap = noise(u * 40, v * 190, 40, 190, 97)
      const h = clamp(Math.sqrt(Math.max(0, 1 - (t * 2.15) ** 2)) * 0.9 + nap * 0.12 - 0.04, 0, 1)
      const shade = mix(0.42, 1, smooth(clamp(h * 1.2, 0, 1))) * (0.92 + 0.08 * nap)
      return { h, c: [shade, shade, shade] }
    },
  },
  felt: {
    size: 1024,
    relief: 0.006,
    at: (u, v) => {
      const bend = (noise(u * 14, v * 14, 14, 14, 100) - 0.5) * 0.05
      const hair = Math.max(lines(u + bend, v + bend, 230, 26, 101), lines(v - bend, u + bend, 230, 26, 102), lines(u - bend, v - bend * 2, 170, 19, 103))
      const cloud = noise(u * 5, v * 5, 5, 5, 104) * 0.5 + noise(u * 17, v * 17, 17, 17, 105) * 0.5
      const s = clamp(0.62 + 0.3 * hair + 0.14 * (cloud - 0.5), 0, 1)
      return { h: hair * 0.8 + cloud * 0.2, c: [s, s, s] }
    },
  },
  hammered: {
    size: 512,
    relief: 0.05,
    at: (u, v) => {
      const bend = (noise(u * 6, v * 6, 6, 6, 30) - 0.5) * 0.5
      const [a] = cells(u * 6 + bend, v * 6 - bend, 6, 31)
      return { h: clamp(a * a * 0.9, 0, 1), r: 1 }
    },
  },
  pores: {
    size: 1024,
    relief: 0.006,
    at: (u, v) => {
      // Cement or clay: cloudy, a little rough, and here and there a small hole where a bubble was
      const cloud = noise(u * 3, v * 3, 3, 3, 60) * 0.5 + noise(u * 8, v * 8, 8, 8, 61) * 0.3 + noise(u * 24, v * 24, 24, 24, 62) * 0.2
      const [far, , id] = cells(u * 22, v * 22, 22, 63)
      const wide = id > 0.72 ? 0.05 + (id - 0.72) * 0.75 : 0
      const hole = wide > 0 ? 1 - smooth(clamp(far / wide, 0, 1)) : 0
      const sand = noise(u * 180, v * 180, 180, 180, 64)
      const c = (0.8 + 0.34 * cloud) * (1 - 0.45 * hole) * (0.97 + 0.06 * sand)
      return { h: clamp(0.9 - hole * 0.9 + sand * 0.1, 0, 1), c: [c, c, c] }
    },
  },
  wood: {
    size: 1024,
    relief: 0.003,
    at: (u, v) => {
      // The grain runs along u. The rings are long lines, wide and narrow ones, that wander a little
      const wander = (noise(u * 2, v * 4, 2, 4, 40) - 0.5) * 1.9 + (noise(u * 5, v * 9, 5, 9, 41) - 0.5) * 0.3 + (noise(0, v * 13, 1, 13, 45) - 0.5) * 1.1
      const ring = v * 17 + wander
      const t = ring - Math.floor(ring)
      const year = random(wrap(Math.floor(ring), 17), 0, 46)
      const late = smooth((t - 0.2) / 0.72) * (1 - smooth((t - 0.93) / 0.07)) * (0.35 + 0.65 * year)
      const fibre = lines(u, v, 1024, 4, 42)
      const band = lines(u, v, 120, 2, 47)
      // The pores of a year stand in its first half, as short dark dashes
      const dash = lines(u, v, 512, 34, 43)
      const pore = clamp((dash - 0.8 + 0.1 * (1 - late)) * 5, 0, 1) * (t < 0.55 ? 1 : 0.35)
      const cloud = noise(u * 3, v * 3, 3, 3, 44)
      const s = clamp(1.04 - late * 0.25 - (fibre - 0.5) * 0.12 - (band - 0.5) * 0.12 - pore * 0.2 - (cloud - 0.5) * 0.14, 0, 1)
      // What is darker is browner too
      const dark = 1 - s
      return { h: 0.6 - pore * 0.32 + fibre * 0.2 + late * 0.1, r: 0.88 + 0.12 * fibre, c: [clamp(s + dark * 0.12, 0, 1), s, clamp(s - dark * 0.22, 0, 1)] }
    },
  },
}

/** How far the nearest and the second nearest hole are, for holes in rows that stand between each other. */
function rows(u: number, v: number, across: number, down: number): [number, number] {
  let first = 9
  let second = 9
  const row = Math.floor(v * down)
  for (let j = -2; j <= 2; j++) {
    const shift = wrap(row + j, 2) / 2
    const x = u * across - shift
    for (let i = -1; i <= 1; i++) {
      const d = Math.hypot(Math.floor(x) + i + 0.5 - x, ((row + j + 0.5 - v * down) * across) / down)
      if (d < first) [second, first] = [first, d]
      else if (d < second) second = d
    }
  }
  return [first, second]
}

/** Threads that go over and under each other. `over` says which of the two is on top. */
function threads(u: number, v: number, n: number, over: (x: number, y: number) => boolean, round: number): { h: number; warp: boolean; across: number; along: number } {
  const [x, y] = [u * n, v * n]
  const warp = over(Math.floor(x), Math.floor(y))
  const across = (warp ? x - Math.floor(x) : y - Math.floor(y)) - 0.5
  const along = (warp ? y - Math.floor(y) : x - Math.floor(x)) - 0.5
  return { h: Math.sqrt(Math.max(0, 1 - (across * round) ** 2)), warp, across, along }
}

/** Calculates a tile. `across` turns the pattern by a quarter. */
export function makeTile(finish: Drawn, across = false): Tile {
  const { size, relief, at } = PATTERNS[finish]
  const heights = new Float32Array(size * size)
  const rough = new Uint8ClampedArray(size * size * 4)
  let color: Uint8ClampedArray | undefined
  let holes = false
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size
      const v = (y + 0.5) / size
      const p = across ? at(v, u) : at(u, v)
      const i = y * size + x
      heights[i] = p.h
      const r = Math.round((p.r ?? 1) * 255)
      rough.set([r, r, r, 255], i * 4)
      if (p.c) {
        color ??= new Uint8ClampedArray(size * size * 4)
        color.set([p.c[0] * 255, p.c[1] * 255, p.c[2] * 255, (p.a ?? 1) * 255], i * 4)
        holes ||= p.a === 0
      }
    }
  const height = new Uint8ClampedArray(size * size * 4)
  heights.forEach((h, i) => height.set([h * 255, h * 255, h * 255, 255], i * 4))
  const normal = new Uint8ClampedArray(size * size * 4)
  const k = (relief * size) / 2
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const dx = (heights[y * size + wrap(x + 1, size)]! - heights[y * size + wrap(x - 1, size)]!) * k
      const dy = (heights[wrap(y + 1, size) * size + x]! - heights[wrap(y - 1, size) * size + x]!) * k
      const l = 1 / Math.hypot(dx, dy, 1)
      normal.set([(-dx * l * 0.5 + 0.5) * 255, (-dy * l * 0.5 + 0.5) * 255, (l * 0.5 + 0.5) * 255, 255], (y * size + x) * 4)
    }
  return { size, normal, rough, height, relief, ...(color ? { color } : {}), ...(holes ? { holes } : {}) }
}
