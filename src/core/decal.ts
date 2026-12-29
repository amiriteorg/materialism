// Lays a flat label on a curved part: takes the triangles under it, cuts them along the label's edges and gives them the
// label's picture.
import { add, cross, distance, dot, invert, normalize, rotation, scale, sub, transform, transformBox, transformDirection, transformNormal } from './math.ts'
import type { Mat4, Vec3 } from './types.ts'

export interface DecalFrame {
  right: Vec3
  up: Vec3
  normal: Vec3
}

/** Upright where that is possible, then turned by `angle`. */
export function decalFrame(normal: Vec3, angle: number, upright: Vec3 = [0, 1, 0]): DecalFrame {
  const n = normalize(normal)
  const start: Vec3 = Math.abs(dot(n, upright)) > 0.95 ? (Math.abs(n[2]) > 0.9 ? [0, 1, 0] : [0, 0, -1]) : upright
  const level = normalize(cross(start, n))
  const m = rotation(n, angle)
  const right = transformDirection(m, level)
  return { right, up: cross(n, right), normal: n }
}

/** How far a surface has to face a label for it to stick there: the cosine of the angle between the two. */
const FACING = 0.05

/** How far the surface may bend away under a label. */
const reachOf = (width: number, height: number): number => Math.max(width, height) * 0.6

export interface Place {
  at: Vec3
  normal: Vec3
  width: number
  height: number
}

/**
 * Whether two labels could cover the same spot of a part. It may say yes for two that don't, but never no for two that
 * do, not even by rounding. On a round bottle that can be so for labels that face away from each other: both have to face
 * the spot, not one another.
 */
export function canTouch(a: Place, b: Place): boolean {
  const size = (p: Place): number => Math.hypot(p.width / 2, p.height / 2, reachOf(p.width, p.height))
  return dot(normalize(a.normal), normalize(b.normal)) >= 2 * FACING ** 2 - 1 - 1e-6 && distance(a.at, b.at) <= size(a) + size(b) + 1e-6
}

interface Corner {
  p: Vec3
  n: Vec3
  /** Place on the label from -0.5 to 0.5, and the height above it in mm. */
  l: Vec3
}

export interface Decal {
  positions: Float32Array
  normals: Float32Array
  uvs: Float32Array
  indices: Uint32Array
}

export interface Surfaces {
  positions: Float32Array
  normals: Float32Array
  indices: Uint32Array
}

/**
 * `matrix` is where the shape stands. Everything else, and the finished label, is in mm in the scene, whatever unit the
 * shape itself is in. `lift` raises the label off the part by a hair, so that the two don't fight for the same place.
 * `reach` is how far the surface may bend away under it.
 */
export function makeDecal(shape: Surfaces, matrix: Mat4, at: Vec3, frame: DecalFrame, width: number, height: number, lift: number, reach = reachOf(width, height)): Decal {
  const { positions: P, normals: N, indices: I } = shape
  const out: Corner[][] = []
  const radius = Math.hypot(width, height, reach) + 1e-6
  const local = (p: Vec3): Vec3 => {
    const d = sub(p, at)
    return [dot(d, frame.right) / width, dot(d, frame.up) / height, dot(d, frame.normal)]
  }
  const inverse = invert(matrix)
  const near = transformBox(inverse, { min: [at[0] - radius, at[1] - radius, at[2] - radius], max: [at[0] + radius, at[1] + radius, at[2] + radius] })
  next: for (let t = 0; t < I.length; t += 3) {
    // All three corners beyond the same side: this triangle can't touch the label. Most of them go here
    const [i, j, k] = [I[t]! * 3, I[t + 1]! * 3, I[t + 2]! * 3]
    for (let x = 0; x < 3; x++) {
      const [a, b, c] = [P[i + x]!, P[j + x]!, P[k + x]!]
      if ((a > near.max[x]! && b > near.max[x]! && c > near.max[x]!) || (a < near.min[x]! && b < near.min[x]! && c < near.min[x]!)) continue next
    }
    const corners = [i, j, k].map((v): Corner => {
      const p = transform(matrix, [P[v]!, P[v + 1]!, P[v + 2]!])
      return { p, n: transformNormal(inverse, [N[v]!, N[v + 1]!, N[v + 2]!]), l: local(p) }
    })
    const [a, b, c] = corners as [Corner, Corner, Corner]
    const flat = normalize(cross(sub(b.p, a.p), sub(c.p, a.p)))
    const facing = dot(flat, frame.normal)
    // In a mirrored part the corners go around the other way
    const mirrored = dot(flat, a.n) < 0
    if ((mirrored ? -facing : facing) < FACING) continue
    let polygon = mirrored ? corners.reverse() : corners
    for (const [axis, limit] of [[0, 0.5], [1, 0.5], [2, reach]] as const)
      for (const sign of [1, -1]) polygon = clip(polygon, (q) => limit - sign * q.l[axis]!)
    if (polygon.length >= 3) out.push(polygon)
  }
  const count = out.reduce((n, p) => n + p.length, 0)
  const positions = new Float32Array(count * 3)
  const normals = new Float32Array(count * 3)
  const uvs = new Float32Array(count * 2)
  const indices: number[] = []
  let v = 0
  for (const polygon of out) {
    for (let k = 1; k + 1 < polygon.length; k++) indices.push(v, v + k, v + k + 1)
    for (const q of polygon) {
      const n = normalize(q.n)
      positions.set(add(q.p, scale(n, lift)), v * 3)
      normals.set(n, v * 3)
      uvs.set([q.l[0] + 0.5, q.l[1] + 0.5], v * 2)
      v++
    }
  }
  return { positions, normals, uvs, indices: Uint32Array.from(indices) }
}

function clip(polygon: Corner[], inside: (c: Corner) => number): Corner[] {
  const out: Corner[] = []
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]!
    const b = polygon[(i + 1) % polygon.length]!
    const da = inside(a)
    const db = inside(b)
    if (da >= 0) out.push(a)
    if (da >= 0 !== db >= 0) {
      const t = da / (da - db)
      const between = (x: Vec3, y: Vec3): Vec3 => add(x, scale(sub(y, x), t))
      out.push({ p: between(a.p, b.p), n: between(a.n, b.n), l: between(a.l, b.l) })
    }
  }
  return out
}
