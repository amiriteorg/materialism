// How a real lens and a real film draw. A perfect lens is what computers use: every blurred light is a round disk, straight
// lines stay straight and the corners are as bright as the middle. Photographs aren't like that, and that is part of why
// they look like photographs.
//
// Everything here is measured from the middle of the picture, where 1 is its corner.
import { NEUTRAL } from './grade.ts'
import { clamp } from './math.ts'
import type { Camera, Grade, Optics } from './types.ts'

/** A lens without faults, on a 36 x 24 mm sensor. */
export const PERFECT: Optics = { sensor: 1, blades: 0, round: 1, squeeze: 1, cat: 0, wide: 2.8, ring: 0, bend: 0, falloff: 0, fringe: 0, grain: 0 }

export interface CameraStyle {
  id: string
  name: string
  hint: string
  /** The focal length in mm and the f-number. Without them they stay as they are. */
  lens?: number
  fstop?: number
  optics: Partial<Optics>
  grade?: Partial<Grade>
}

export const CAMERAS: CameraStyle[] = [
  { id: 'perfect', name: 'Perfect lens', hint: 'No faults at all: everything is as sharp in the corners as in the middle', optics: {} },
  { id: 'studio', name: 'Studio', hint: 'An 85 mm lens closed to f/11, as products are photographed', lens: 85, fstop: 11, optics: { blades: 9, round: 0.8, falloff: 0.5, cat: 0.5, wide: 1.8, grain: 0.06 } },
  { id: 'medium', name: 'Large sensor', hint: 'A 90 mm lens on a sensor of 53 x 40 mm. Calm, with a soft change from sharp to blurred', lens: 72, fstop: 8, optics: { sensor: 1.55, blades: 5, round: 0.35, falloff: 0.6, cat: 0.35, wide: 3.5, grain: 0.04 }, grade: { contrast: 0.08, shadows: 0.08 } },
  { id: 'macro', name: 'Macro', hint: 'A 105 mm lens at f/5.6, close to small things', lens: 105, fstop: 5.6, optics: { blades: 9, round: 0.9, falloff: 0.35, cat: 0.4, wide: 2.8, ring: -0.35, grain: 0.05 } },
  { id: 'open', name: 'Wide open', hint: 'An 85 mm lens at f/2. Only a thin slice is sharp, and lights in the corners become ovals', lens: 85, fstop: 2, optics: { blades: 11, round: 1, falloff: 1, cat: 0.8, wide: 1.4, ring: -0.2, fringe: 0.15, grain: 0.08 } },
  { id: 'film', name: '35 mm film', hint: 'A 50 mm lens and colour film, with grain and a little warmth', lens: 50, fstop: 5.6, optics: { blades: 6, round: 0.3, falloff: 0.9, cat: 0.6, wide: 1.8, bend: 0.012, fringe: 0.35, grain: 0.36 }, grade: { warmth: 0.22, contrast: 0.12, shadows: 0.22, saturation: -0.08, bloom: 0.12 } },
  { id: 'cinema', name: 'Cinema', hint: 'A lens that squeezes the picture: tall oval lights and lines that bend', lens: 40, fstop: 2.8, optics: { blades: 14, round: 1, squeeze: 0.5, falloff: 1, cat: 0.7, wide: 2, bend: 0.045, fringe: 0.4, grain: 0.16 }, grade: { contrast: 0.15, warmth: -0.12, shadows: 0.12, bloom: 0.2 } },
  { id: 'old', name: 'Old lens', hint: 'A 58 mm lens from the sixties: blurred lights with bright rims that turn around the middle', lens: 58, fstop: 2.8, optics: { blades: 8, round: 0.55, falloff: 1, cat: 1, wide: 2, ring: 0.75, bend: 0.02, fringe: 0.6, grain: 0.22 }, grade: { contrast: -0.22, warmth: 0.32, saturation: -0.15, shadows: 0.3, bloom: 0.22 } },
  { id: 'phone', name: 'Phone', hint: 'A wide lens on a tiny sensor. Nearly everything is sharp', lens: 26, fstop: 1.8, optics: { sensor: 0.27, falloff: 0.15, wide: 1.8, grain: 0.04 }, grade: { contrast: 0.22, saturation: 0.16, highlights: 0.12 } },
  { id: 'mono', name: 'Black and white film', hint: 'A 50 mm lens and a black and white film with strong grain', lens: 50, fstop: 5.6, optics: { blades: 6, round: 0.3, falloff: 1, cat: 0.6, wide: 1.8, grain: 0.5 }, grade: { saturation: -1, contrast: 0.35, bloom: 0.08 } },
]

const LIMITS: Record<keyof Optics, [number, number]> = { sensor: [0.05, 5], blades: [0, 20], round: [0, 1], squeeze: [0.25, 4], cat: [0, 1], wide: [0.7, 32], ring: [-1, 1], bend: [-0.2, 0.2], falloff: [0, 1], fringe: [0, 1], grain: [0, 1] }

/** Reads a lens from a file. Nothing when there is none, or when it has no faults. */
export function cleanOptics(raw: unknown): Optics | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const r = raw as Record<string, unknown>
  const out = { ...PERFECT }
  for (const k of Object.keys(LIMITS) as (keyof Optics)[]) {
    const v = r[k]
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = clamp(k === 'blades' ? Math.round(v) : v, ...LIMITS[k])
  }
  return sameOptics(out, PERFECT) ? undefined : out
}

export const sameOptics = (a: Optics | undefined, b: Optics | undefined): boolean => (Object.keys(PERFECT) as (keyof Optics)[]).every((k) => (a ?? PERFECT)[k] === (b ?? PERFECT)[k])

/** Which camera these are the settings of. A changed one is none of them. */
export const styleOf = (c: Camera): CameraStyle | undefined => CAMERAS.find((x) => sameOptics({ ...PERFECT, ...x.optics }, c.optics))
export const gradeOf = (x: CameraStyle): Grade => ({ ...NEUTRAL, ...x.grade })

let bends = true
/** Without WebGPU the renderer knows no lens that bends lines. What is clicked has to be where it is drawn, so then nothing bends. */
export const bendNothing = (): void => void (bends = false)
export const bendOf = (c: Camera): number => (bends && !c.parallel ? (c.optics?.bend ?? 0) : 0)

/** Half the width and half the height of the picture, when the way from the middle to a corner is 1. */
export const halves = (aspect: number): [number, number] => [aspect / Math.hypot(aspect, 1), 1 / Math.hypot(aspect, 1)]

/** Where a perfect lens would have drawn what this one draws at a place. x and y go from 0 to 1. */
export function unbent(bend: number, aspect: number, x: number, y: number): [number, number] {
  if (bend === 0) return [x, y]
  const [a, b] = halves(aspect)
  const [p, q] = [(2 * x - 1) * a, (2 * y - 1) * b]
  const k = 1 + bend * (p * p + q * q)
  return [0.5 + (x - 0.5) * k, 0.5 + (y - 0.5) * k]
}

/** Where this lens draws what a perfect one would have drawn at a place: the other way around. */
export function bent(bend: number, aspect: number, x: number, y: number): [number, number] {
  if (bend === 0) return [x, y]
  const [a, b] = halves(aspect)
  const far = Math.hypot((2 * x - 1) * a, (2 * y - 1) * b)
  let r = far
  // Bent inwards, the picture ends at a rim. What a perfect lens draws beyond that isn't in it at all, and stays outside
  const rim = bend < 0 ? 1 / Math.sqrt(-3 * bend) : Infinity
  if (far >= (2 / 3) * rim) r = Math.max(rim, far)
  else for (let i = 0; i < 12; i++) r -= (r * (1 + bend * r * r) - far) / Math.max(0.2, 1 + 3 * bend * r * r)
  const k = far > 1e-9 ? r / far : 1
  return [0.5 + (x - 0.5) * k, 0.5 + (y - 0.5) * k]
}

/** The numbers that the renderer's camera needs, see build-patches.ts. `spread` is how much more than the picture it draws. */
export function glassOf(c: Camera, aspect: number, spread: { x: number; y: number }, darkens: boolean): number[] {
  const o = c.optics
  if (!o || c.parallel) return []
  const [a, b] = halves(aspect)
  // A closed aperture is smaller than the tube of the lens, which then hides nothing of it any more
  const tube = Math.max(1, c.fstop / o.wide)
  return [o.bend, o.blades, o.round, o.squeeze, 2 * a * spread.x, 2 * b * spread.y, o.cat, tube, o.ring, darkens ? o.falloff : 0, darkens ? 1 : 0, 0]
}
