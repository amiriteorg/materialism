// The sheet of paper that a product stands on in a studio: a floor that curves up into a wall, with no corner to be seen.
// Everything is in sizes of the product, with the product's foot at zero and the camera on the side of +Z.
import { sub } from './math.ts'
import type { Camera } from './types.ts'

/** How far behind the middle the floor begins to rise, how wide the curve is, and where the sheet ends. Lamps behind the product have to fit in front of it. */
const BEND = { from: 1.5, radius: 1.7 }
const ENDS = { front: 60, side: 60, up: 60 }
const STEPS = 48

export interface Sheet {
  positions: Float32Array
  normals: Float32Array
  indices: Uint32Array
}

export function sweepSheet(): Sheet {
  // From the front to the top, as a line that is pulled to both sides
  const line: [number, number, number, number][] = [[ENDS.front, 0, 0, 1]]
  for (let i = 0; i <= STEPS; i++) {
    const a = ((i / STEPS) * Math.PI) / 2
    line.push([-BEND.from - Math.sin(a) * BEND.radius, BEND.radius * (1 - Math.cos(a)), Math.sin(a), Math.cos(a)])
  }
  line.push([-BEND.from - BEND.radius, ENDS.up, 1, 0])
  const positions = new Float32Array(line.length * 6)
  const normals = new Float32Array(line.length * 6)
  const indices: number[] = []
  line.forEach(([z, y, nz, ny], i) => {
    positions.set([-ENDS.side, y, z, ENDS.side, y, z], i * 6)
    normals.set([0, ny, nz, 0, ny, nz], i * 6)
    if (i > 0) indices.push(i * 2 - 2, i * 2 - 1, i * 2 + 1, i * 2 - 2, i * 2 + 1, i * 2)
  })
  return { positions, normals, indices: new Uint32Array(indices) }
}

/** From which side the camera looks, as an angle around the upright axis. The wall stands on the other side. */
export function sideOf(c: Camera): number {
  const d = sub(c.position, c.target)
  return Math.hypot(d[0], d[2]) < 1e-6 * Math.hypot(...d) ? 0 : (Math.atan2(d[0], d[2]) * 180) / Math.PI
}

/** Whether the camera would only see the back of the sheet. */
export const isUnder = (c: Camera, floor: number): boolean => c.position[1] <= floor
