// Views to start from: the sides of the product, and the parts that are worth a picture of their own.
import { frame } from './camera.ts'
import { diagonal, distance, middle, scale, sub, add } from './math.ts'
import type { Box } from './math.ts'
import type { Camera, Project, Vec3 } from './types.ts'

export interface View {
  id: string
  name: string
  camera: Camera
}

const SIDES: [string, string, Vec3][] = [
  ['quarter', 'Three-quarter', [0.52, 0.34, 1]],
  ['front', 'Front', [0, 0, 1]],
  ['left', 'Left', [-1, 0, 0]],
  ['right', 'Right', [1, 0, 0]],
  ['back', 'Back', [0, 0, -1]],
  ['top', 'Top', [0, 1, 0.0001]],
]

const facing = (c: Camera, box: Box, from: Vec3, aspect: number, space?: number): Camera => {
  const target = middle(box)
  return { ...frame({ ...c, target, position: add(target, scale(from, 100)) }, box, aspect, space), focus: null }
}

/** `boxes` holds the parts that can be seen. */
export function viewsOf(p: Project, boxes: Map<string, Box>, whole: Box, aspect: number, close = 4): View[] {
  const c = p.camera
  if (boxes.size === 0) return []
  // From exactly the front the floor is a line and the product seems to float. Drawings want it exact, though
  const sides = SIDES.map(([id, name, from]) => ({ id, name, camera: facing(c, whole, c.parallel || from[1] !== 0 ? from : [from[0], 0.05, from[2]], aspect) }))
  const size = diagonal(whole)
  const span = sub(whole.max, whole.min)
  const found: { id: string; box: Box; from: Vec3 }[] = []
  const parts = [...boxes].map(([id, box]) => ({ id, box, share: diagonal(box) / size })).filter((x) => x.share > 0.08 && x.share < 0.62)
  for (const { id, box } of parts.sort((a, b) => b.share - a.share)) {
    if (found.length === close) break
    const front = (box.max[2] - whole.min[2]) / span[2] > 0.85
    const top = (box.max[1] - whole.min[1]) / span[1] > 0.9
    if (!front && !top) continue
    // Parts that sit in each other, such as a knob on its dial, give one picture
    if (found.some((x) => distance(middle(x.box), middle(box)) < 0.35 * Math.max(diagonal(x.box), diagonal(box)))) continue
    found.push({ id, box, from: front ? [0.3, 0.2, 1] : [0.55, 0.55, 1] })
  }
  return [...sides, ...found.map((x) => ({ id: `part ${x.id}`, name: p.parts[x.id]?.name ?? '', camera: facing(c, x.box, x.from, aspect, 1.18) }))]
}
