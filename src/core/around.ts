// The pictures of a product that visitors of a website can turn: all the way round, and from higher up if one wants.
import { cornersOf, levelOf, needed, turnAround } from './camera.ts'
import { add, clamp, degrees, distance, emptyBox, isEmpty, length, middle, normalize, rotation, scale, sub, transform, union } from './math.ts'
import type { Box } from './math.ts'
import type { Camera, Vec3 } from './types.ts'

export interface Around {
  /** How many pictures one full turn has. */
  steps: number
  /** From how many heights. 1 is the height of the camera only. */
  rows: number
}

/** The highest view, in degrees. Straight from above a turn would look like a wheel. */
const TOP = 80
const STEP_UP = 22
/** A little air beside the widest side. */
const ROOM = 1.03

/** How far up the camera goes for each row, in degrees. The first is where it stands. There are fewer when it is near the top already. */
export function tilts(c: Camera, rows: number): number[] {
  const back = sub(c.position, c.target)
  const height = degrees(Math.asin(clamp(back[1] / (length(back) || 1), -1, 1)))
  const step = rows > 1 ? clamp((TOP - height) / (rows - 1), 0, STEP_UP) : 0
  return Array.from({ length: step < 2 ? 1 : rows }, (_, i) => step * i)
}

/** Carries the camera up and over the product, by an angle around its middle. */
export function tiltAround(c: Camera, angle: number, centre: Vec3): Camera {
  if (angle === 0) return c
  const back = normalize(sub(c.position, c.target))
  // Up turns the camera around the line that points to its right, backwards
  const m = rotation(levelOf(back), -angle, centre)
  return { ...c, position: transform(m, c.position), target: transform(m, c.target), focus: c.focus ? transform(m, c.focus) : null }
}

/**
 * The camera of every picture, row by row from the bottom, and how far each has turned. The lamps go with it, so the
 * product seems to stand on a turntable. A product that is whole in the first picture is whole in all of them: the
 * camera goes back as far as the widest side needs. One that is cut off on purpose stays as close as it is.
 * `now` holds only the parts that are in the picture now, when other looks show more of them.
 */
export function around(c: Camera, boxes: Iterable<Box>, aspect: number, { steps, rows }: Around, now?: Iterable<Box>): { camera: Camera; turned: number }[] {
  const list = [...boxes].filter((b) => !isEmpty(b))
  const whole = list.reduce(union, emptyBox())
  const centre = isEmpty(whole) ? c.target : middle(whole)
  const views = tilts(c, rows).flatMap((up) => {
    const row = tiltAround(c, up, centre)
    return Array.from({ length: steps }, (_, i) => ({ camera: turnAround(row, (360 * i) / steps, centre), turned: (360 * i) / steps }))
  })
  const corners = (all: Iterable<Box>): Vec3[] => [...all].filter((b) => !isEmpty(b)).flatMap(cornersOf)
  const near = distance(c.position, c.target)
  if (near === 0 || needed(c, corners(now ?? list), aspect) > near * 1.0001) return views
  const all = corners(list)
  const far = views.reduce((most, v) => Math.max(most, needed(v.camera, all, aspect) * ROOM), near)
  return views.map(({ camera, turned }) => ({ camera: { ...camera, position: add(camera.target, scale(sub(camera.position, camera.target), far / near)) }, turned }))
}
