// The small patterns on a surface: brushed metal, leather, cloth. Each is a square tile that repeats without a seam.
// They are calculated here, so there are no pictures to download and none with a licence of their own.
import { clamp, mix, smooth } from './math.ts'
import type { Finish } from './types.ts'

export interface Tile {
  size: number
  /** RGBA, one byte each. */
  normal: Uint8ClampedArray
  rough: Uint8ClampedArray
  color?: Uint8ClampedArray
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
}

interface Pattern {
  size: number
  relief: number
  at: (u: number, v: number) => Point
}

const PATTERNS: Record<Exclude<Finish, 'none' | 'image' | 'skin'>, Pattern> = {
  brushed: {
    size: 512,
    relief: 0.0045,
    at: (u, v) => {
      const fine = noise(u * 5, v * 256, 5, 256, 1)
      const wide = noise(u * 3, v * 70, 3, 70, 2)
      const scratch = noise(u * 7, v * 170, 7, 170, 3)
      return { h: fine * 0.5 + wide * 0.3 + (scratch > 0.82 ? -(scratch - 0.82) * 2.5 : 0), r: 0.78 + 0.22 * wide }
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
  hammered: {
    size: 512,
    relief: 0.05,
    at: (u, v) => {
      const bend = (noise(u * 6, v * 6, 6, 6, 30) - 0.5) * 0.5
      const [a] = cells(u * 6 + bend, v * 6 - bend, 6, 31)
      return { h: clamp(a * a * 0.9, 0, 1), r: 1 }
    },
  },
  wood: {
    size: 1024,
    relief: 0.0035,
    at: (u, v) => {
      // The grain runs along u. The rings are lines across v that wander a little
      const wander = (noise(u * 3, v * 5, 3, 5, 40) - 0.5) * 1.5 + (noise(u * 7, v * 12, 7, 12, 41) - 0.5) * 0.35
      const ring = v * 15 + wander
      const t = ring - Math.floor(ring)
      const late = smooth((t - 0.45) / 0.5) * (1 - smooth((t - 0.95) / 0.05))
      const streak = noise(u * 6, v * 300, 6, 300, 42)
      const pores = noise(u * 26, v * 380, 26, 380, 43)
      const pore = pores > 0.74 ? (pores - 0.74) * 3 * (1 - late * 0.6) : 0
      const cloud = noise(u * 4, v * 3, 4, 3, 44)
      const s = clamp(1 - late * 0.3 - (streak - 0.5) * 0.14 - pore * 0.55 - (cloud - 0.5) * 0.12, 0, 1)
      return { h: 0.6 - pore + streak * 0.2 + late * 0.15, r: 0.9 + 0.1 * streak, c: [s, clamp(s * 0.985, 0, 1), clamp(s * 0.96, 0, 1)] }
    },
  },
}

/** Calculates a tile. `across` turns the pattern by a quarter. */
export function makeTile(finish: Exclude<Finish, 'none' | 'image' | 'skin'>, across = false): Tile {
  const { size, relief, at } = PATTERNS[finish]
  const heights = new Float32Array(size * size)
  const rough = new Uint8ClampedArray(size * size * 4)
  let color: Uint8ClampedArray | undefined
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
        color.set([p.c[0] * 255, p.c[1] * 255, p.c[2] * 255, 255], i * 4)
      }
    }
  const normal = new Uint8ClampedArray(size * size * 4)
  const k = (relief * size) / 2
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const dx = (heights[y * size + wrap(x + 1, size)]! - heights[y * size + wrap(x - 1, size)]!) * k
      const dy = (heights[wrap(y + 1, size) * size + x]! - heights[wrap(y - 1, size) * size + x]!) * k
      const l = 1 / Math.hypot(dx, dy, 1)
      normal.set([(-dx * l * 0.5 + 0.5) * 255, (-dy * l * 0.5 + 0.5) * 255, (l * 0.5 + 0.5) * 255, 255], (y * size + x) * 4)
    }
  return { size, normal, rough, ...(color ? { color } : {}) }
}
