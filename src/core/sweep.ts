// The sheet of paper that a product stands on in a studio: a floor that curves up into a wall, with no corner to be seen.
// Everything is in sizes of the product, with the product's foot at zero and the camera on the side of +Z.
import { multiply, rotation, scale, sub, translation } from './math.ts'
import type { Box } from './math.ts'
import { pick } from './pick.ts'
import type { Camera, Mat4, Vec3 } from './types.ts'

/** How far behind the middle the floor begins to rise, how far back the wall stands from there, and where the sheet ends. Lamps behind the product have to fit in front of it. */
const BEND = { from: 0.9, deep: 2.3 }
const ENDS = { front: 60, side: 60, up: 60 }
const STEPS = 96

export interface Sheet {
  positions: Float32Array
  normals: Float32Array
  indices: Uint32Array
}

export function sweepSheet(): Sheet {
  // From the front to the top, as a line that is pulled to both sides
  const line: [number, number, number, number][] = [[ENDS.front, 0, 0, 1]]
  // It bends slowly at first, most in the middle, and slowly again at the end, as paper does that hangs from a roll. A plain quarter
  // of a circle starts to bend all at once, and light from behind draws a line there: a horizon.
  const angle = (t: number): number => (t * t * t * (t * (t * 6 - 15) + 10) * Math.PI) / 2
  const back: number[] = [0]
  const up: number[] = [0]
  for (let i = 1; i <= STEPS; i++) {
    const a = angle((i - 0.5) / STEPS)
    back.push(back[i - 1]! + Math.cos(a))
    up.push(up[i - 1]! + Math.sin(a))
  }
  const size = BEND.deep / back[STEPS]!
  for (let i = 0; i <= STEPS; i++) {
    const a = angle(i / STEPS)
    line.push([-BEND.from - back[i]! * size, up[i]! * size, Math.sin(a), Math.cos(a)])
  }
  line.push([-BEND.from - BEND.deep, ENDS.up, 1, 0])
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

/** Where the sheet lies: `foot` is the place on the floor under the middle of the product. */
export const sheetMatrix = (foot: Vec3, size: number, side: number): Mat4 => multiply(translation(foot), multiply(rotation([0, 1, 0], side), [size, 0, 0, 0, 0, size, 0, 0, 0, 0, size, 0, 0, 0, 0, 1]))

let sheet: (Sheet & { box: Box }) | null = null
/** Whether the sheet stands between a spot and a lamp. A lamp that is only a direction is endlessly far away. */
export function paperHides(matrix: Mat4, spot: Vec3, lamp: Vec3, isDirection = false): boolean {
  sheet ??= { ...sweepSheet(), box: { min: [-ENDS.side, 0, -BEND.from - BEND.deep], max: [ENDS.side, ENDS.up, ENDS.front] } }
  const way = isDirection ? lamp : sub(lamp, spot)
  const far = Math.hypot(...way)
  const hit = pick({ from: spot, direction: scale(way, 1 / far) }, [{ id: 'paper', matrix, ...sheet }])
  return !!hit && (isDirection || hit.distance < far)
}

/** Whether the camera would only see the back of the sheet. */
export const isUnder = (c: Camera, floor: number): boolean => c.position[1] <= floor
