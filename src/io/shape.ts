import { emptyBox, grow } from '../core/math.ts'
import type { Box } from '../core/math.ts'
import type { Vec3 } from '../core/types.ts'

/** The triangles of one part, in mm. */
export interface Shape {
  id: string
  positions: Float32Array
  normals: Float32Array
  uvs?: Float32Array
  indices: Uint32Array
  box: Box
  /** Where each face of the CAD model starts in `indices`, counted in triangles. */
  faces?: Uint32Array
}

export function boxOf(positions: Float32Array): Box {
  const b = emptyBox()
  for (let i = 0; i < positions.length; i += 3) grow(b, [positions[i]!, positions[i + 1]!, positions[i + 2]!])
  return b
}

/** Smooth normals, for files that have none. Corners at the same place count as one where they turn less than 40°. */
export function makeNormals(positions: Float32Array, indices: Uint32Array): { positions: Float32Array; normals: Float32Array; indices: Uint32Array } {
  const triangles = indices.length / 3
  const flat = new Float32Array(triangles * 3)
  const at = new Map<string, number[]>()
  const key = (i: number): string => `${positions[i * 3]!.toFixed(4)},${positions[i * 3 + 1]!.toFixed(4)},${positions[i * 3 + 2]!.toFixed(4)}`
  for (let t = 0; t < triangles; t++) {
    const [a, b, c] = [indices[t * 3]!, indices[t * 3 + 1]!, indices[t * 3 + 2]!]
    const e = [0, 1, 2].map((k) => positions[b * 3 + k]! - positions[a * 3 + k]!) as Vec3
    const f = [0, 1, 2].map((k) => positions[c * 3 + k]! - positions[a * 3 + k]!) as Vec3
    // Its length is twice the area, so large triangles count for more
    flat.set([e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], t * 3)
    for (const i of [a, b, c]) {
      const k = key(i)
      const list = at.get(k)
      if (list) list.push(t)
      else at.set(k, [t])
    }
  }
  const outP = new Float32Array(triangles * 9)
  const outN = new Float32Array(triangles * 9)
  const limit = Math.cos((40 * Math.PI) / 180)
  for (let t = 0; t < triangles; t++) {
    const own: Vec3 = [flat[t * 3]!, flat[t * 3 + 1]!, flat[t * 3 + 2]!]
    const size = Math.hypot(...own) || 1
    for (let k = 0; k < 3; k++) {
      const i = indices[t * 3 + k]!
      let [x, y, z] = [0, 0, 0]
      for (const other of at.get(key(i))!) {
        const o: Vec3 = [flat[other * 3]!, flat[other * 3 + 1]!, flat[other * 3 + 2]!]
        const l = Math.hypot(...o)
        if (l === 0 || (own[0] * o[0] + own[1] * o[1] + own[2] * o[2]) / (l * size) < limit) continue
        x += o[0]
        y += o[1]
        z += o[2]
      }
      const l = Math.hypot(x, y, z) || 1
      outP.set(positions.subarray(i * 3, i * 3 + 3), (t * 3 + k) * 3)
      outN.set([x / l, y / l, z / l], (t * 3 + k) * 3)
    }
  }
  return { positions: outP, normals: outN, indices: Uint32Array.from({ length: triangles * 3 }, (_, i) => i) }
}

export function joinShapes(shapes: Omit<Shape, 'id' | 'box'>[]): Omit<Shape, 'id'> {
  const vertices = shapes.reduce((n, s) => n + s.positions.length / 3, 0)
  const count = shapes.reduce((n, s) => n + s.indices.length, 0)
  const positions = new Float32Array(vertices * 3)
  const normals = new Float32Array(vertices * 3)
  const withUv = shapes.every((s) => s.uvs)
  const uvs = withUv ? new Float32Array(vertices * 2) : undefined
  const indices = new Uint32Array(count)
  const faces: number[] = []
  let v = 0
  let i = 0
  for (const s of shapes) {
    positions.set(s.positions, v * 3)
    normals.set(s.normals, v * 3)
    if (uvs) uvs.set(s.uvs!, v * 2)
    for (let k = 0; k < s.indices.length; k++) indices[i + k] = s.indices[k]! + v
    for (const f of s.faces ?? [0]) faces.push(f + i / 3)
    v += s.positions.length / 3
    i += s.indices.length
  }
  return { positions, normals, indices, box: boxOf(positions), faces: Uint32Array.from(faces), ...(uvs ? { uvs } : {}) }
}

/** Only some triangles of a shape, with the corners they need. */
export function pick(shape: Omit<Shape, 'id' | 'box'>, triangles: number[]): Omit<Shape, 'id'> {
  const map = new Map<number, number>()
  const indices = new Uint32Array(triangles.length * 3)
  let n = 0
  for (const t of triangles)
    for (let k = 0; k < 3; k++) {
      const from = shape.indices[t * 3 + k]!
      let to = map.get(from)
      if (to === undefined) {
        to = map.size
        map.set(from, to)
      }
      indices[n++] = to
    }
  const positions = new Float32Array(map.size * 3)
  const normals = new Float32Array(map.size * 3)
  const uvs = shape.uvs ? new Float32Array(map.size * 2) : undefined
  for (const [from, to] of map) {
    positions.set(shape.positions.subarray(from * 3, from * 3 + 3), to * 3)
    normals.set(shape.normals.subarray(from * 3, from * 3 + 3), to * 3)
    uvs?.set(shape.uvs!.subarray(from * 2, from * 2 + 2), to * 2)
  }
  return { positions, normals, indices, box: boxOf(positions), ...(uvs ? { uvs } : {}) }
}
