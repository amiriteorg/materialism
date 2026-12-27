// What moves in the film. Everything is worked out from the time alone, so any frame can be made on its own, in any order.
import { add, clamp, diagonal, distance, dot, identity, isEmpty, length, middle, multiply, normalize, rotation, scale, smooth, sub, transformBox, translation, union, emptyBox } from './math.ts'
import type { Box } from './math.ts'
import { frame, turnAround } from './camera.ts'
import type { Camera, Film, Mat4, Move, Vec3 } from './types.ts'

export const frameCount = (film: Film): number => Math.max(1, Math.round(film.seconds * film.fps))

/** How far the turntable has turned, in degrees. A full turn ends one frame before its beginning, so the film can repeat. */
export const turnedAt = (film: Film, time: number): number => (360 * film.turns * time) / film.seconds

export function cameraAt(camera: Camera, film: Film, time: number, around: Vec3): Camera {
  if (film.turns === 0) return camera
  return turnAround(camera, turnedAt(film, time), around)
}

/**
 * Everything that is different at one time of the film. On a turntable the product turns, and the camera and the lamps
 * stand still. Here it is the other way round, which looks the same: the camera goes around, and the light goes with it.
 */
export function filmAt(camera: Camera, film: Film, time: number, boxes: Map<string, Box>, aspect: number): { camera: Camera; passing: { moved: Map<string, Mat4>; turned: number } } {
  return { camera: filmCamera(camera, film, time, boxes, aspect), passing: { moved: partsAt(film, time, boxes), turned: turnedAt(film, time) } }
}

/** The film's camera. When the product comes apart it goes back far enough that every part stays in the picture. */
export function filmCamera(camera: Camera, film: Film, time: number, boxes: Map<string, Box>, aspect: number, directions = apartDirections(boxes)): Camera {
  let whole = emptyBox()
  for (const b of boxes.values()) whole = union(whole, b)
  const c = cameraAt(camera, film, time, middle(whole))
  const share = film.apart > 0 ? apartAt(film, time) / film.apart : 0
  if (share === 0 || isEmpty(whole)) return c
  let wide = emptyBox()
  for (const [id, b] of boxes) wide = union(wide, transformBox(translation(scale(directions.get(id) ?? [0, 0, 0], film.apart)), b))
  const far = (box: Box): number => {
    const f = frame(c, box, aspect)
    return length(sub(f.position, f.target))
  }
  const back = 1 + (Math.max(1, far(wide) / far(whole)) - 1) * share
  const shift = scale(sub(middle(wide), middle(whole)), share)
  const target = add(c.target, shift)
  return { ...c, target, position: add(target, scale(sub(c.position, c.target), back)) }
}

/** How far a move has got, 0 to 1. */
export function progress(move: Move, time: number): number {
  const lasts = move.to - move.from
  if (lasts <= 0) return time >= move.to ? 1 : 0
  const done = clamp((time - move.from) / lasts, 0, 1)
  if (!move.back) return smooth(done)
  return done < 0.5 ? smooth(done * 2) : 1 - smooth(done * 2 - 1)
}

/** Out by the middle of the film, a short stay, and back at the end. */
export function apartAt(film: Film, time: number): number {
  if (film.apart === 0) return 0
  const t = clamp(time / film.seconds, 0, 1)
  return film.apart * (t < 0.5 ? smooth(t / 0.4) : 1 - smooth((t - 0.6) / 0.4))
}

/**
 * Which way each part goes when the product comes apart, and how far. The largest part stays. Every other one takes the
 * shortest way out of it, and parts that lie behind one another keep their order, with even steps between them. Parts side
 * by side, such as a row of buttons, stay side by side.
 */
export function apartDirections(boxes: Map<string, Box>): Map<string, Vec3> {
  let whole = emptyBox()
  for (const b of boxes.values()) whole = union(whole, b)
  const out = new Map<string, Vec3>()
  if (isEmpty(whole)) return out
  const centre = middle(whole)
  const size = diagonal(whole)
  const volume = (b: Box): number => b.max.reduce((v, x, i) => v * (x - b.min[i]! + size * 0.001), 1)
  const largest = Math.max(...[...boxes.values()].map(volume))
  const [bodyId, body] = [...boxes].filter(([, b]) => volume(b) >= largest * 0.8).sort((a, b) => distance(middle(a[1]), centre) - distance(middle(b[1]), centre))[0]!
  const sides = new Map<string, { id: string; way: number; at: number }[]>()
  for (const [id, b] of boxes) {
    if (id === bodyId) {
      out.set(id, [0, 0, 0])
      continue
    }
    let way = Infinity
    let side = ''
    let at = 0
    for (let i = 0; i < 3; i++)
      for (const sign of [1, -1]) {
        const w = sign > 0 ? body.max[i]! - b.min[i]! : b.max[i]! - body.min[i]!
        if (w < way - size * 1e-4) {
          way = w
          side = `${i} ${sign}`
          at = (sign * (b.min[i]! + b.max[i]!)) / 2
        }
      }
    sides.set(side, [...(sides.get(side) ?? []), { id, way, at }])
  }
  for (const [side, list] of sides) {
    const [axis, sign] = side.split(' ').map(Number) as [number, number]
    list.sort((a, b) => a.at - b.at)
    const step = size * 0.09
    // The innermost part has to come out far enough to be seen
    const start = Math.max(0, list[0]!.way * 0.8 - step * 0.5)
    let level = 0
    let first = -Infinity
    for (const p of list) {
      if (p.at - first > size * 0.006) {
        level++
        first = p.at
      }
      const d: Vec3 = [0, 0, 0]
      d[axis] = sign * (start + step * level)
      out.set(p.id, d)
    }
  }
  return out
}

/** The extra movement of each part at a time, on top of where it stands. Parts that stay put are left out. */
export function partsAt(film: Film, time: number, boxes: Map<string, Box>, directions = apartDirections(boxes)): Map<string, Mat4> {
  const out = new Map<string, Mat4>()
  const put = (id: string, m: Mat4): void => {
    out.set(id, multiply(m, out.get(id) ?? identity()))
  }
  for (const move of film.moves) {
    const p = progress(move, time)
    if (p === 0 || length(move.axis) === 0) continue
    const axis = normalize(move.axis)
    let pivot = move.pivot
    if (!pivot) {
      let b = emptyBox()
      for (const id of move.parts) {
        const own = boxes.get(id)
        if (own) b = union(b, own)
      }
      pivot = middle(b)
    }
    const m = move.kind === 'slide' ? translation(scale(axis, move.amount * p)) : rotation(axis, move.amount * p, pivot)
    for (const id of move.parts) if (boxes.has(id)) put(id, m)
  }
  const apart = apartAt(film, time)
  if (apart > 0) for (const [id, d] of directions) if (dot(d, d) > 0) put(id, translation(scale(d, apart)))
  return out
}

export const nearestAxis = (d: Vec3): Vec3 => {
  const a = d.map(Math.abs)
  const i = a.indexOf(Math.max(...a))
  const out: Vec3 = [0, 0, 0]
  out[i] = Math.sign(d[i]!) || 1
  return out
}

