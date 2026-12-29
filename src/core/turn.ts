// Wood is cut and metal is brushed along the length of a part. The renderer lays their pictures on along x of a part's own
// space, whichever way the part is long. So a part that is longest in another direction gets its own space turned until
// that side lies along x. The part itself stays where it is. Cloth isn't turned: it lies the same way on every cushion.
import { cross, normalize } from './math.ts'
import type { Box } from './math.ts'
import { isOwnPiece } from './pattern.ts'
import { SCANS, isScan } from './scans.ts'
import type { Scan } from './scans.ts'
import type { Mat4, Material, Vec3 } from './types.ts'

type Grained = Pick<Material, 'finish' | 'scan' | 'pattern'>
/** Whether the surface has a grain that can follow a part. */
export const hasGrain = (m: Grained): boolean => m.finish === 'brushed' || m.finish === 'wood' || (m.finish === 'scan' && isScan(m.scan) && !!(SCANS[m.scan] as Scan).wood)
/** Solid wood finds the longest of a part's own three directions by itself. Only for a slanted part does it need help. */
export const hasSolidGrain = (m: Grained): boolean => !!m.pattern && isOwnPiece(m.pattern) && m.pattern.axis === 'auto'

/** Which parts are turned for a material, if any. The ball that materials are shown on has a map of its own. */
export const turnsFor = (m: Material): 'all' | 'slanted' | null => (!m.follows || m.mapping === 'flat' ? null : hasGrain(m) ? 'all' : hasSolidGrain(m) ? 'slanted' : null)

interface Solid {
  positions: Float32Array
  indices: Uint32Array
  box: Box
}

const axis = (i: number): Vec3 => [i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0]
const rows = (a: Vec3, b: Vec3, c: Vec3): Mat4 => [a[0], b[0], c[0], 0, a[1], b[1], c[1], 0, a[2], b[2], c[2], 0, 0, 0, 0, 1]

/** How to turn a part's own space, or null if it lies right. `size` is how many mm one unit of it has in each direction. */
export function turnOf(s: Solid, size: Vec3 = [1, 1, 1], which: 'all' | 'slanted' = 'all'): Mat4 | null {
  const even = Math.max(...size) < Math.min(...size) * 1.001
  const slanted = even ? slantOf(s) : null
  if (slanted || which === 'slanted') return slanted
  const long = [0, 1, 2].map((i) => (s.box.max[i]! - s.box.min[i]!) * size[i]!)
  const best = [1, 2].reduce((a, i) => (long[i]! > long[a]! * 1.001 ? i : a), 0)
  return best === 0 ? null : rows(axis(best), axis((best + 1) % 3), axis((best + 2) % 3))
}

/** For a long part that lies along none of the three axes, such as the leg of a chair. */
function slantOf({ positions, indices }: Solid): Mat4 | null {
  const { values, axes } = spread(positions, indices)
  const [long, wide] = [values[0]!, values[1]!]
  // Less than about two and a half times as long as it is wide, and nobody can say which way it runs
  if (!(long > wide * 6)) return null
  const a = axes[0]!
  const off = Math.acos(Math.min(1, Math.max(...a.map(Math.abs))))
  // A mitre at one end moves the middle line a little, and the more so the shorter the part is
  if (off < 0.01 + (1.5 * wide) / long) return null
  const way = a.reduce((sum, x) => (Math.abs(x) > Math.abs(sum) ? x : sum), 0) < 0 ? -1 : 1
  const x = a.map((v) => v * way) as Vec3
  const z = normalize(cross(x, axes[1]!))
  return rows(x, cross(z, x), z)
}

/** The three axes of a surface, the longest one first, and how far it reaches along each, squared. */
function spread(p: Float32Array, indices: Uint32Array): { values: number[]; axes: Vec3[] } {
  let area = 0
  const sum = [0, 0, 0]
  const m = [0, 0, 0, 0, 0, 0, 0, 0, 0]
  const o = [p[0] ?? 0, p[1] ?? 0, p[2] ?? 0]
  const [a, b, c, mid] = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]] as [number[], number[], number[], number[]]
  for (let t = 0; t < indices.length; t += 3) {
    for (let i = 0; i < 3; i++) {
      a[i] = p[indices[t]! * 3 + i]! - o[i]!
      b[i] = p[indices[t + 1]! * 3 + i]! - o[i]!
      c[i] = p[indices[t + 2]! * 3 + i]! - o[i]!
      mid[i] = a[i]! + b[i]! + c[i]!
    }
    const [ux, uy, uz, vx, vy, vz] = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!, c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!]
    const w = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 12
    area += w * 12
    for (let i = 0; i < 3; i++) {
      sum[i]! += w * 4 * mid[i]!
      for (let j = i; j < 3; j++) m[i * 3 + j]! += w * (a[i]! * a[j]! + b[i]! * b[j]! + c[i]! * c[j]! + mid[i]! * mid[j]!)
    }
  }
  if (!(area > 0)) return { values: [0, 0, 0], axes: [axis(0), axis(1), axis(2)] }
  for (let i = 0; i < 3; i++) for (let j = i; j < 3; j++) m[i * 3 + j] = m[j * 3 + i] = m[i * 3 + j]! / area - (sum[i]! / area) * (sum[j]! / area)
  return own(m)
}

/** Turns a symmetric table of 3 by 3 numbers until only its diagonal is left (Jacobi). */
function own(m: number[]): { values: number[]; axes: Vec3[] } {
  const v = [1, 0, 0, 0, 1, 0, 0, 0, 1]
  for (let round = 0; round < 24; round++) {
    const [i, j] = ([[0, 1], [0, 2], [1, 2]] as [number, number][]).reduce((x, y) => (Math.abs(m[y[0] * 3 + y[1]]!) > Math.abs(m[x[0] * 3 + x[1]]!) ? y : x))
    const off = m[i * 3 + j]!
    if (Math.abs(off) < 1e-12 * (Math.abs(m[0]!) + Math.abs(m[4]!) + Math.abs(m[8]!))) break
    const angle = 0.5 * Math.atan2(2 * off, m[j * 3 + j]! - m[i * 3 + i]!)
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
    const mix = (t: number[], x: number, y: number): void => {
      const [was, is] = [t[x]!, t[y]!]
      t[x] = cos * was - sin * is
      t[y] = sin * was + cos * is
    }
    for (let k = 0; k < 3; k++) mix(m, k * 3 + i, k * 3 + j)
    for (let k = 0; k < 3; k++) mix(m, i * 3 + k, j * 3 + k)
    for (let k = 0; k < 3; k++) mix(v, k * 3 + i, k * 3 + j)
  }
  const order = [0, 1, 2].sort((x, y) => m[y * 4]! - m[x * 4]!)
  return { values: order.map((i) => m[i * 4]!), axes: order.map((i) => [v[i]!, v[3 + i]!, v[6 + i]!] as Vec3) }
}

/** Points or directions in the turned space. */
export function turned(m: Mat4, xyz: Float32Array): Float32Array {
  const out = new Float32Array(xyz.length)
  for (let i = 0; i < xyz.length; i += 3) for (let k = 0; k < 3; k++) out[i + k] = m[k]! * xyz[i]! + m[4 + k]! * xyz[i + 1]! + m[8 + k]! * xyz[i + 2]!
  return out
}
