// Finds what lies under the pointer.
import type { Ray } from './camera.ts'
import { invert, normalize, sub, transform, transformNormal } from './math.ts'
import type { Box } from './math.ts'
import type { Mat4, Vec3 } from './types.ts'

export interface Target {
  id: string
  matrix: Mat4
  box: Box
  positions: Float32Array
  normals: Float32Array
  indices: Uint32Array
}

export interface Hit {
  id: string
  distance: number
  /** In the scene. */
  point: Vec3
  normal: Vec3
  /** In the part's own space. */
  localPoint: Vec3
  localNormal: Vec3
  triangle: number
}

function hitsBox(o: Vec3, d: Vec3, b: Box): number {
  let near = 0
  let far = Infinity
  for (let i = 0; i < 3; i++) {
    const inv = 1 / d[i]!
    const a = (b.min[i]! - o[i]!) * inv
    const c = (b.max[i]! - o[i]!) * inv
    // A ray inside the plane of a flat box gives NaN, which counts as a hit
    if (a > c) {
      near = Math.max(near, Number.isNaN(c) ? near : c)
      far = Math.min(far, Number.isNaN(a) ? far : a)
    } else {
      near = Math.max(near, Number.isNaN(a) ? near : a)
      far = Math.min(far, Number.isNaN(c) ? far : c)
    }
  }
  return near <= far ? near : Infinity
}

export function pick(ray: Ray, targets: Iterable<Target>): Hit | null {
  let best: Hit | null = null
  for (const t of targets) {
    const inverse = invert(t.matrix)
    const o = transform(inverse, ray.from)
    const ahead = transform(inverse, [ray.from[0] + ray.direction[0], ray.from[1] + ray.direction[1], ray.from[2] + ray.direction[2]])
    // Not normalised: distances stay those of the scene, whatever the part's scale
    const d = sub(ahead, o)
    if (hitsBox(o, d, t.box) >= (best?.distance ?? Infinity)) continue
    const { positions: P, indices: I } = t
    let near: number = best?.distance ?? Infinity
    let found = -1
    let bu = 0
    let bv = 0
    for (let k = 0; k < I.length; k += 3) {
      const a = I[k]! * 3
      const b = I[k + 1]! * 3
      const c = I[k + 2]! * 3
      const ax = P[a]!
      const ay = P[a + 1]!
      const az = P[a + 2]!
      const e1x = P[b]! - ax
      const e1y = P[b + 1]! - ay
      const e1z = P[b + 2]! - az
      const e2x = P[c]! - ax
      const e2y = P[c + 1]! - ay
      const e2z = P[c + 2]! - az
      const px = d[1] * e2z - d[2] * e2y
      const py = d[2] * e2x - d[0] * e2z
      const pz = d[0] * e2y - d[1] * e2x
      const det = e1x * px + e1y * py + e1z * pz
      if (det === 0) continue
      const inv = 1 / det
      const tx = o[0] - ax
      const ty = o[1] - ay
      const tz = o[2] - az
      const u = (tx * px + ty * py + tz * pz) * inv
      if (u < 0 || u > 1) continue
      const qx = ty * e1z - tz * e1y
      const qy = tz * e1x - tx * e1z
      const qz = tx * e1y - ty * e1x
      const v = (d[0] * qx + d[1] * qy + d[2] * qz) * inv
      if (v < 0 || u + v > 1) continue
      const far = (e2x * qx + e2y * qy + e2z * qz) * inv
      if (far > 1e-6 && far < near) {
        near = far
        found = k
        bu = u
        bv = v
      }
    }
    if (found < 0) continue
    const [a, b, c] = [I[found]! * 3, I[found + 1]! * 3, I[found + 2]! * 3]
    const N = t.normals
    const localNormal = normalize([0, 1, 2].map((i) => N[a + i]! * (1 - bu - bv) + N[b + i]! * bu + N[c + i]! * bv) as Vec3)
    const localPoint: Vec3 = [o[0] + d[0] * near, o[1] + d[1] * near, o[2] + d[2] * near]
    best = {
      id: t.id,
      distance: near,
      point: transform(t.matrix, localPoint),
      normal: transformNormal(invert(t.matrix), localNormal),
      localPoint,
      localNormal,
      triangle: found / 3,
    }
  }
  return best
}
