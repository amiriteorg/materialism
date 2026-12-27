import { add, clamp, cross, degrees, diagonal, distance, dot, isEmpty, length, middle, normalize, radians, rotation, scale, sub, transform } from './math.ts'
import type { Box } from './math.ts'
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

/** How far ahead of the lens the sharp plane lies. */
export function focusDistance(c: Camera): number {
  const ahead = normalize(sub(c.target, c.position))
  return Math.max(0.1, dot(sub(c.focus ?? c.target, c.position), ahead))
}

/** The nearest and the farthest distance that still look sharp in a picture you see whole. All in mm. */
export function sharpRange(c: Camera): { near: number; far: number } {
  if (c.fstop <= 0) return { near: 0, far: Infinity }
  const blur = 0.03 // mm on the 36 x 24 mm picture
  const s = focusDistance(c)
  const h = (c.lens * c.lens) / (c.fstop * blur) + c.lens
  const near = (s * (h - c.lens)) / (h + s - 2 * c.lens)
  const far = s >= h ? Infinity : (s * (h - c.lens)) / (h - s)
  return { near, far }
}

/** Puts the sharp spot at a distance, straight ahead. */
export function focusAt(c: Camera, far: number): Camera {
  return { ...c, focus: add(c.position, scale(normalize(sub(c.target, c.position)), Math.max(0.1, far))) }
}

/** The line that points to the right of the picture, for a camera that looks from `back`. Straight from above there is none, so it is x. */
export function levelOf(back: Vec3): Vec3 {
  const side = cross([0, 1, 0], back)
  return length(side) > 1e-9 ? normalize(side) : [1, 0, 0]
}

/** Moves the camera back along its own line until the whole box is in the picture. */
export function frame(c: Camera, box: Box, aspect: number, space = 1.12): Camera {
  const target = middle(box)
  const size = diagonal(box)
  if (size === 0) return c
  let back = sub(c.position, c.target)
  back = length(back) > 0 ? normalize(back) : normalize([0.5, 0.35, 1])
  const level = levelOf(back)
  const up = cross(back, level)
  const tanV = Math.tan(radians(fieldOfView(c.lens, aspect)) / 2)
  const tanH = tanV * aspect
  let away = 0
  for (let i = 0; i < 8; i++) {
    const p = sub([i & 1 ? box.max[0] : box.min[0], i & 2 ? box.max[1] : box.min[1], i & 4 ? box.max[2] : box.min[2]], target)
    const near = dot(p, back)
    const ahead = c.parallel ? 0 : near
    away = Math.max(away, ahead + (Math.abs(dot(p, level)) * space) / tanH, ahead + (Math.abs(dot(p, up)) * space) / tanV)
  }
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
  const back = sub(c.position, c.target)
  const forward = normalize(scale(back, -1))
  const right = levelOf(back)
  const up = cross(right, forward)
  const visible = 2 * length(back) * Math.tan(radians(fieldOfView(c.lens, aspect)) / 2)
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
  const forward = normalize(sub(c.target, c.position))
  const right = levelOf(scale(forward, -1))
  const up = cross(right, forward)
  const t = Math.tan(radians(fieldOfView(c.lens, aspect)) / 2)
  const aside = add(scale(right, (2 * x - 1) * t * aspect), scale(up, (1 - 2 * y) * t))
  if (!c.parallel) return { from: c.position, direction: normalize(add(forward, aside)) }
  // Parallel lines see everything, also what is beside or behind the place where the camera would stand
  const far = distance(c.position, c.target)
  return { from: add(c.target, add(scale(aside, far), scale(forward, -1000 * far))), direction: forward }
}

/** Where a point of the scene lands in the picture, or null when it is behind the camera. */
export function project(c: Camera, p: Vec3, aspect: number): { x: number; y: number } | null {
  const forward = normalize(sub(c.target, c.position))
  const right = levelOf(scale(forward, -1))
  const up = cross(right, forward)
  const d = sub(p, c.position)
  const ahead = c.parallel ? distance(c.position, c.target) : dot(d, forward)
  if (ahead <= 0) return null
  const t = Math.tan(radians(fieldOfView(c.lens, aspect)) / 2) * ahead
  return { x: 0.5 + dot(d, right) / (2 * t * aspect), y: 0.5 - dot(d, up) / (2 * t) }
}

export const sameCamera = (a: Camera, b: Camera): boolean =>
  distance(a.position, b.position) < 1e-6 && distance(a.target, b.target) < 1e-6 && a.lens === b.lens && a.fstop === b.fstop && !!a.parallel === !!b.parallel && (a.focus === b.focus || (!!a.focus && !!b.focus && distance(a.focus, b.focus) < 1e-6))
