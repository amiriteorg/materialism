// Brushed and turned metal has lines that are too fine to be seen one by one. Together they spread the light to both
// sides of them, so a highlight becomes a long streak across them. Here is which way they run at each point of a shape.
import type { Material, Vec3 } from '../core/types.ts'
import type { Shape } from '../io/shape.ts'

/** 'along' for brushed metal, 'around' for turned metal. */
export const linesOf = (m: Material): '' | 'along' | 'around' => (m.metal < 0.5 ? '' : m.pattern?.kind === 'spun' ? 'around' : m.finish === 'brushed' ? 'along' : '')

/**
 * A direction in the surface for each corner. Without `turned` it is the sideways direction of the flat picture that is
 * laid on from that side, as the renderer chooses it: Y on the sides, X everywhere else. With it, the direction leads
 * away from the axis on the ends, and along the axis on the sides, straight across the lines of a lathe.
 */
export function linesAlong(s: Pick<Shape, 'positions' | 'normals'>, turned?: { along: Vec3; middle: Vec3 }): Float32Array {
  const count = s.positions.length / 3
  const out = new Float32Array(count * 4)
  for (let i = 0; i < count; i++) {
    const n: Vec3 = [s.normals[i * 3]!, s.normals[i * 3 + 1]!, s.normals[i * 3 + 2]!]
    let d: Vec3
    if (turned) {
      const { along: a, middle: m } = turned
      const p: Vec3 = [s.positions[i * 3]! - m[0], s.positions[i * 3 + 1]! - m[1], s.positions[i * 3 + 2]! - m[2]]
      const up = p[0] * a[0] + p[1] * a[1] + p[2] * a[2]
      const facing = n[0] * a[0] + n[1] * a[1] + n[2] * a[2]
      d = Math.abs(facing) > 0.7 ? [p[0] - up * a[0], p[1] - up * a[1], p[2] - up * a[2]] : a
    } else d = Math.abs(n[0]) > Math.abs(n[1]) && Math.abs(n[0]) > Math.abs(n[2]) ? [0, 1, 0] : [1, 0, 0]
    // Only the part of it that lies in the surface
    const off = d[0] * n[0] + d[1] * n[1] + d[2] * n[2]
    d = [d[0] - off * n[0], d[1] - off * n[1], d[2] - off * n[2]]
    const long = Math.hypot(...d)
    if (long > 1e-9) out.set([d[0] / long, d[1] / long, d[2] / long, 1], i * 4)
    else out.set(Math.abs(n[0]) < 0.9 ? [1, 0, 0, 1] : [0, 1, 0, 1], i * 4)
  }
  return out
}
