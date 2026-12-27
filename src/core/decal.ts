// Lays a flat label on a curved part: takes the triangles under it, cuts them along the label's edges and gives them the
// label's picture.
import { add, cross, dot, normalize, rotation, scale, sub, transformDirection } from './math.ts'
import type { Vec3 } from './types.ts'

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
 * `lift` raises the label off the part by a hair, so that the two don't fight for the same place. `reach` is how far the
 * surface may bend away under it.
 */
export function makeDecal(shape: Surfaces, at: Vec3, frame: DecalFrame, width: number, height: number, lift: number, reach = Math.max(width, height) * 0.6): Decal {
  const { positions: P, normals: N, indices: I } = shape
  const out: Corner[][] = []
  const radius = Math.hypot(width, height, reach) + 1e-6
  const local = (p: Vec3): Vec3 => {
    const d = sub(p, at)
    return [dot(d, frame.right) / width, dot(d, frame.up) / height, dot(d, frame.normal)]
  }
  for (let t = 0; t < I.length; t += 3) {
    const corners: Corner[] = []
    let far = 0
    for (let k = 0; k < 3; k++) {
      const i = I[t + k]! * 3
      const p: Vec3 = [P[i]!, P[i + 1]!, P[i + 2]!]
      const d = sub(p, at)
      for (let a = 0; a < 3; a++) if (Math.abs(d[a]!) > radius) far |= d[a]! > 0 ? 1 << a : 8 << a
      corners.push({ p, n: [N[i]!, N[i + 1]!, N[i + 2]!], l: local(p) })
    }
    if (far) {
      // All three corners beyond the same side: this triangle can't touch the label
      const [a, b, c] = corners as [Corner, Corner, Corner]
      const beyond = [0, 1, 2].some((x) => [a, b, c].every((q) => q.p[x]! - at[x]! > radius) || [a, b, c].every((q) => q.p[x]! - at[x]! < -radius))
      if (beyond) continue
    }
    const [a, b, c] = corners as [Corner, Corner, Corner]
    const flat = normalize(cross(sub(b.p, a.p), sub(c.p, a.p)))
    const facing = dot(flat, frame.normal)
    const side = dot(flat, a.n) < 0 ? -facing : facing
    if (side < 0.05) continue
    let polygon = corners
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

/** The direction "up" of the world as a part sees it. */
export const uprightFor = (inverse: number[]): Vec3 => transformDirection(inverse, [0, 1, 0])
