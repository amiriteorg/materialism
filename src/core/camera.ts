import { add, clamp, cross, degrees, diagonal, distance, dot, isEmpty, length, middle, normalize, radians, rotation, scale, sub, transform } from './math.ts'
import type { Box } from './math.ts'
import { bent, sameOptics, unbent } from './optics.ts'
import type { Camera, Vec3 } from './types.ts'

/** Lenses are named as on a camera with a 36 x 24 mm picture. The long side of ours sees what 36 mm would. */
const LONG_SIDE = 36

/** How many mm of that picture the height covers. */
export function sensorHeight(aspect: number): number {
  return aspect >= 1 ? LONG_SIDE / aspect : LONG_SIDE
}

/** The angle from the top of the picture to its bottom, in degrees. */
export function fieldOfView(lens: number, aspect: number): number {
  return degrees(2 * Math.atan(sensorHeight(aspect) / 2 / lens))
}

/** How a camera sees: straight ahead, to the right and up in the picture, and how far its lens is pushed up or down. */
export interface Seeing {
  ahead: Vec3
  right: Vec3
  up: Vec3
  /** The target lies this far above the line straight ahead, for every mm of depth. 0 for a normal lens. */
  shift: number
}

/** A shift lens can't go further than this. Beyond it the camera has to tilt for the rest. */
const MOST_SHIFT = 40

/**
 * With upright lines the camera looks level and its lens is pushed up or down to the target, as photographers of houses do
 * it. What stands up straight then stays straight in the picture. The target is in the middle either way.
 */
export function seeing(c: Camera): Seeing {
  const to = normalize(sub(c.target, c.position))
  const right = levelOf(scale(to, -1))
  const tilt = degrees(Math.asin(clamp(to[1], -1, 1)))
  const pushed = c.upright && !c.parallel ? clamp(tilt, -MOST_SHIFT, MOST_SHIFT) : 0
  if (pushed === 0) return { ahead: to, right, up: cross(right, to), shift: 0 }
  const level = cross([0, 1, 0], right)
  const left = radians(tilt - pushed)
  const ahead = add(scale(level, Math.cos(left)), [0, Math.sin(left), 0])
  return { ahead, right, up: cross(right, ahead), shift: Math.tan(radians(pushed)) }
}

/** How far ahead of the lens the sharp plane lies. */
export function focusDistance(c: Camera): number {
  return Math.max(0.1, dot(sub(c.focus ?? c.target, c.position), seeing(c).ahead))
}

/** The nearest and the farthest distance that still look sharp in a picture you see whole. All in mm. */
export function sharpRange(c: Camera): { near: number; far: number } {
  if (c.fstop <= 0) return { near: 0, far: Infinity }
  const blur = 0.03 / (c.optics?.sensor ?? 1) // mm on the 36 x 24 mm picture. A larger sensor has a wider aperture at the same f-number
  const s = focusDistance(c)
  const h = (c.lens * c.lens) / (c.fstop * blur) + c.lens
  const near = (s * (h - c.lens)) / (h + s - 2 * c.lens)
  const far = s >= h ? Infinity : (s * (h - c.lens)) / (h - s)
  return { near, far }
}

/** Puts the sharp spot at a distance, straight ahead. */
export function focusAt(c: Camera, far: number): Camera {
  const to = normalize(sub(c.target, c.position))
  return { ...c, focus: add(c.position, scale(to, Math.max(0.1, far) / dot(to, seeing(c).ahead))) }
}

/** The line that points to the right of the picture, for a camera that looks from `back`. Straight from above there is none, so it is x. */
export function levelOf(back: Vec3): Vec3 {
  const side = cross([0, 1, 0], back)
  return length(side) > 1e-9 ? normalize(side) : [1, 0, 0]
}

/** How far the camera has to be from its target, along its own line, so that every point is in the picture with some room. */
export function needed(c: Camera, points: Vec3[], aspect: number, space = 1): number {
  const { ahead, right, up, shift } = seeing(c)
  const tanV = Math.tan(radians(fieldOfView(c.lens, aspect)) / 2)
  let depth = 0
  for (const point of points) {
    const p = sub(point, c.target)
    const near = -dot(p, ahead)
    // A pushed lens moves what is nearer than the target the other way
    const high = dot(p, up) + near * shift
    depth = Math.max(depth, (c.parallel ? 0 : near) + Math.max(Math.abs(dot(p, right)) / (tanV * aspect), Math.abs(high) / tanV) * space)
  }
  return depth * Math.hypot(1, shift)
}

export const cornersOf = (b: Box): Vec3[] => Array.from({ length: 8 }, (_, i): Vec3 => [i & 1 ? b.max[0] : b.min[0], i & 2 ? b.max[1] : b.min[1], i & 4 ? b.max[2] : b.min[2]])

/** Moves the camera back along its own line until the whole box is in the picture. */
export function frame(c: Camera, box: Box, aspect: number, space = 1.12): Camera {
  if (diagonal(box) === 0) return c
  const target = middle(box)
  let back = sub(c.position, c.target)
  back = length(back) > 0 ? normalize(back) : normalize([0.5, 0.35, 1])
  const away = needed({ ...c, target, position: add(target, back) }, cornersOf(box), aspect, space)
  return { ...c, target, position: add(target, scale(back, away)) }
}

/** Another lens from another distance, so that the product stays the same size and only the perspective changes. */
export function withLens(c: Camera, lens: number, keepSize: boolean): Camera {
  if (!keepSize) return { ...c, lens }
  const back = sub(c.position, c.target)
  return { ...c, lens, position: add(c.target, scale(back, lens / c.lens)) }
}

export function orbit(c: Camera, turn: number, tilt: number): Camera {
  const back = sub(c.position, c.target)
  const far = length(back)
  const height = degrees(Math.asin(clamp(back[1] / far, -1, 1)))
  const around = degrees(Math.atan2(back[0], back[2])) + turn
  const h = radians(clamp(height + tilt, -89.5, 89.5))
  const t = radians(around)
  return { ...c, position: add(c.target, scale([Math.cos(h) * Math.sin(t), Math.sin(h), Math.cos(h) * Math.cos(t)], far)) }
}

/** Slides the camera sideways. dx and dy are parts of the picture's height. */
export function pan(c: Camera, dx: number, dy: number, aspect: number): Camera {
  const { right, up, shift } = seeing(c)
  const visible = (2 * distance(c.position, c.target) * Math.tan(radians(fieldOfView(c.lens, aspect)) / 2)) / Math.hypot(1, shift)
  const by = add(scale(right, -dx * visible), scale(up, dy * visible))
  return { ...c, position: add(c.position, by), target: add(c.target, by) }
}

export function zoom(c: Camera, factor: number, smallest: number, largest: number): Camera {
  const back = sub(c.position, c.target)
  const far = clamp(length(back) * factor, smallest, largest)
  return { ...c, position: add(c.target, scale(normalize(back), far)) }
}

/** Carries the camera around the product. */
export function turnAround(c: Camera, angle: number, middleOf: Vec3 = c.target): Camera {
  const m = rotation([0, 1, 0], angle, middleOf)
  return { ...c, position: transform(m, c.position), target: transform(m, c.target), focus: c.focus ? transform(m, c.focus) : null }
}

/**
 * Where a camera with parallel lines stands so that nothing of the box is behind it, however close it seems and wherever
 * it looks. Not further away: a ray that comes from far meets thin parts less exactly. `room` is what it has before the box.
 */
export function standBack(c: Camera, box: Box): { position: Vec3; room: number } {
  const back = normalize(sub(c.position, c.target))
  if (isEmpty(box)) return { position: c.position, room: distance(c.position, c.target) }
  const room = 1.5 * diagonal(box)
  const nearest = back.reduce((sum, d, i) => sum + Math.max(d * (box.min[i]! - c.target[i]!), d * (box.max[i]! - c.target[i]!)), 0)
  return { position: add(c.target, scale(back, nearest + room)), room }
}

/** From where the camera sees a point. Parallel lines all come from the same direction. */
export const eyeFor = (c: Camera, spot: Vec3): Vec3 => (c.parallel ? add(spot, sub(c.position, c.target)) : c.position)

/** Looks at a point of the product. The camera goes half of the way along, and with parallel lines all of it, or it would look from another side. */
export function lookAt(c: Camera, spot: Vec3): Camera {
  return { ...c, target: spot, position: add(c.position, scale(sub(spot, c.target), c.parallel ? 1 : 0.5)) }
}

export interface Ray {
  from: Vec3
  direction: Vec3
}

/** The ray through a point of the picture. x and y go from 0 to 1, from the top left. */
export function rayAt(c: Camera, x: number, y: number, aspect: number): Ray {
  if (c.optics && !c.parallel) [x, y] = unbent(c.optics.bend, aspect, x, y)
  const { ahead, right, up, shift } = seeing(c)
  const t = Math.tan(radians(fieldOfView(c.lens, aspect)) / 2)
  const aside = add(scale(right, (2 * x - 1) * t * aspect), scale(up, (1 - 2 * y) * t + shift))
  if (!c.parallel) return { from: c.position, direction: normalize(add(ahead, aside)) }
  // Parallel lines see everything, also what is beside or behind the place where the camera would stand
  const far = distance(c.position, c.target)
  return { from: add(c.target, add(scale(aside, far), scale(ahead, -1000 * far))), direction: ahead }
}

/** Where a point of the scene lands in the picture, or null when it is behind the camera. */
export function project(c: Camera, p: Vec3, aspect: number): { x: number; y: number } | null {
  const { ahead, right, up, shift } = seeing(c)
  const d = sub(p, c.position)
  const depth = c.parallel ? distance(c.position, c.target) : dot(d, ahead)
  if (depth <= 0) return null
  const t = Math.tan(radians(fieldOfView(c.lens, aspect)) / 2) * depth
  const [x, y] = bent(c.parallel ? 0 : (c.optics?.bend ?? 0), aspect, 0.5 + dot(d, right) / (2 * t * aspect), 0.5 - (dot(d, up) - shift * depth) / (2 * t))
  return { x, y }
}

export const sameCamera = (a: Camera, b: Camera): boolean =>
  distance(a.position, b.position) < 1e-6 && distance(a.target, b.target) < 1e-6 && a.lens === b.lens && a.fstop === b.fstop && !!a.parallel === !!b.parallel && !!a.upright === !!b.upright && sameOptics(a.optics, b.optics) && (a.focus === b.focus || (!!a.focus && !!b.focus && distance(a.focus, b.focus) < 1e-6))
