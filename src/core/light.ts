// The light picture: a full view around the product, as bright as the lamps in it. The renderer lights the product with
// it, and polished parts show it as their reflection. Its middle is in front of the product, where the camera usually is,
// and its right side is on the right of the camera's picture: as a polished ball would show it.
import { linear } from './color.ts'
import { newId } from './id.ts'
import { add, clamp, cross, degrees, dot, normalize, radians, scale, sub } from './math.ts'
import type { Lamp, Light, Mat4, Vec3 } from './types.ts'

/** The direction from the product to a lamp. */
export function toDirection(turn: number, height: number): Vec3 {
  const h = radians(height)
  const t = radians(turn)
  return [Math.cos(h) * Math.sin(t), Math.sin(h), Math.cos(h) * Math.cos(t)]
}

export function toAngles(d: Vec3): { turn: number; height: number } {
  const n = normalize(d)
  return { turn: degrees(Math.atan2(n[0], n[2])), height: degrees(Math.asin(clamp(n[1], -1, 1))) }
}

/**
 * Where a lamp has to hang so that its reflection appears on the clicked spot: the way the eye's ray would bounce off it.
 * `normal` may point to either side of the surface.
 */
export function lampFor(eye: Vec3, spot: Vec3, normal: Vec3): { turn: number; height: number } {
  const view = normalize(sub(spot, eye))
  let n = normalize(normal)
  if (dot(n, view) > 0) n = scale(n, -1)
  return toAngles(sub(view, scale(n, 2 * dot(view, n))))
}

/** How far away lamps in the room hang at first, in sizes of the product. The sheet of paper has room for that behind the product. */
export const NEAR = 1.8

/** Where the lamps hang: around the middle of the product, all as far away. */
export interface Room {
  middle: Vec3
  away: number
}

/** The same for lamps that are close by: their direction from the middle isn't the one from the spot. */
export function nearLampFor(eye: Vec3, spot: Vec3, normal: Vec3, { middle, away }: Room): { turn: number; height: number } {
  const far = lampFor(eye, spot, normal)
  const out = toDirection(far.turn, far.height)
  const from = sub(spot, middle)
  const along = dot(from, out)
  const t = -along + Math.sqrt(Math.max(0, along * along - dot(from, from) + away * away))
  return toAngles(add(from, scale(out, t)))
}

/** A lamp as a thing in the room: a lit field that looks at the middle. */
export interface Panel {
  /** Right, up, towards the outside, and where its middle is, as the columns of a matrix. */
  matrix: Mat4
  size: [number, number]
  color: Vec3
  /** How bright it is at each point of 64 x 64, from the upper left. */
  glow: Float32Array
}

const FIELD = 64
export function panelFor(lamp: Lamp, { middle, away }: Room): Panel {
  const l = ready(lamp)
  const at = add(middle, scale(l.forward, away))
  const glow = new Float32Array(FIELD * FIELD * 4)
  for (let y = 0, i = 0; y < FIELD; y++)
    for (let x = 0; x < FIELD; x++, i += 4) {
      const v = shape(l, ((x + 0.5) / FIELD) * 2 - 1, 1 - ((y + 0.5) / FIELD) * 2)
      glow.set([v, v, v, 1], i)
    }
  return { matrix: [...l.right, 0, ...l.up, 0, ...l.forward, 0, ...at, 1], size: [2 * away * l.halfW, 2 * away * l.halfH], color: l.color, glow }
}

/** Where a direction lies in the light picture, from 0 to 1 across and down. The front (+Z) is in the middle. */
export function toPicture(turn: number, height: number): { x: number; y: number } {
  return { x: (((turn / 360 + 0.5) % 1) + 1) % 1, y: (90 - height) / 180 }
}

export function fromPicture(x: number, y: number): { turn: number; height: number } {
  return { turn: (x - 0.5) * 360, height: 90 - y * 180 }
}

interface Ready {
  forward: Vec3
  right: Vec3
  up: Vec3
  halfW: number
  halfH: number
  round: boolean
  soft: number
  falloff: number
  color: Vec3
  minCos: number
}

function ready(lamp: Lamp): Ready {
  const forward = toDirection(lamp.turn, lamp.height)
  const level: Vec3 = Math.abs(forward[1]) > 0.999 ? [Math.cos(radians(lamp.turn)), 0, -Math.sin(radians(lamp.turn))] : normalize(cross([0, 1, 0], forward))
  const straight = cross(forward, level)
  const c = Math.cos(radians(lamp.roll))
  const s = Math.sin(radians(lamp.roll))
  const right = add(scale(level, c), scale(straight, s))
  const up = add(scale(straight, c), scale(level, -s))
  const halfW = Math.tan(radians(clamp(lamp.width, 0.5, 170) / 2))
  const halfH = Math.tan(radians(clamp(lamp.tall, 0.5, 170) / 2))
  const corner = lamp.shape === 'round' ? Math.max(halfW, halfH) : Math.hypot(halfW, halfH)
  return {
    forward,
    right,
    up,
    halfW,
    halfH,
    round: lamp.shape === 'round',
    soft: clamp(lamp.softness, 0, 1),
    falloff: clamp(lamp.falloff, 0, 1),
    color: scale(linear(lamp.color), Math.max(0, lamp.power)),
    minCos: 1 / Math.hypot(1, corner),
  }
}

/** How much of a lamp is seen in one direction, 0 to 1. Outside the lamp it is 0. */
function strength(l: Ready, facing: number, d0: number, d1: number, d2: number): number {
  const x = (d0 * l.right[0] + d1 * l.right[1] + d2 * l.right[2]) / facing / l.halfW
  const y = (d0 * l.up[0] + d1 * l.up[1] + d2 * l.up[2]) / facing / l.halfH
  return shape(l, x, y)
}

/** The same for a point on the lamp, with -1 to 1 from one side to the other. */
function shape(l: Ready, x: number, y: number): number {
  const out = l.round ? Math.hypot(x, y) : Math.max(Math.abs(x), Math.abs(y))
  if (out >= 1) return 0
  // A softbox has a thin edge even when it is hard, so that it doesn't look cut out with scissors
  const edge = clamp((1 - out) / (0.02 + 0.98 * l.soft), 0, 1)
  const fade = edge * edge * (3 - 2 * edge)
  return fade * (1 - l.falloff * clamp(0.5 - y / 2, 0, 1))
}

export interface LightPicture {
  width: number
  height: number
  /** Red, green, blue and 1 for each point, from the top row down. */
  data: Float32Array
}

/** Paints the light picture. `under` is a picture from a file of any size, as somebody inside it sees it. */
export function paintLight(light: Light, width: number, height: number, under?: LightPicture | null): LightPicture {
  const data = new Float32Array(width * height * 4)
  const lamps = light.lamps.filter((l) => l.on && l.power > 0).map(ready)
  const sky = scale(linear(light.sky), light.ambient)
  const ground = scale(linear(light.ground), light.ambient)
  const sines = new Float32Array(width)
  const cosines = new Float32Array(width)
  for (let x = 0; x < width; x++) {
    const t = ((x + 0.5) / width - 0.5) * 2 * Math.PI
    sines[x] = Math.sin(t)
    cosines[x] = Math.cos(t)
  }
  const shift = under ? (light.turn / 360) * under.width : 0
  for (let y = 0; y < height; y++) {
    const h = Math.PI / 2 - ((y + 0.5) / height) * Math.PI
    const d1 = Math.sin(h)
    const flat = Math.cos(h)
    // From the ground's colour to the sky's, quickly at the horizon
    const t = clamp(0.5 + d1 * 1.6, 0, 1)
    const s = t * t * (3 - 2 * t)
    const r0 = ground[0] + (sky[0] - ground[0]) * s
    const g0 = ground[1] + (sky[1] - ground[1]) * s
    const b0 = ground[2] + (sky[2] - ground[2]) * s
    const row = under ? Math.min(under.height - 1, Math.floor(((y + 0.5) / height) * under.height)) * under.width : 0
    for (let x = 0; x < width; x++) {
      let r = r0
      let g = g0
      let b = b0
      if (under) {
        // Somebody inside has the camera's right side on the left
        const across = under.width - 1 - Math.floor(((x + 0.5) / width) * under.width - shift)
        const from = (((across % under.width) + under.width) % under.width) + row
        r += under.data[from * 4]! * light.brightness
        g += under.data[from * 4 + 1]! * light.brightness
        b += under.data[from * 4 + 2]! * light.brightness
      }
      const d0 = flat * sines[x]!
      const d2 = flat * cosines[x]!
      for (const l of lamps) {
        const facing = d0 * l.forward[0] + d1 * l.forward[1] + d2 * l.forward[2]
        if (facing < l.minCos) continue
        const a = strength(l, facing, d0, d1, d2)
        if (a <= 0) continue
        // A lamp hangs in front of what is behind it
        const keep = 1 - Math.min(1, a * 1.5)
        r = r * keep + l.color[0] * a
        g = g * keep + l.color[1] * a
        b = b * keep + l.color[2] * a
      }
      const i = (y * width + x) * 4
      data[i] = r
      data[i + 1] = g
      data[i + 2] = b
      data[i + 3] = 1
    }
  }
  return { width, height, data }
}

const sameLamps = (a: Lamp[], b: Lamp[]): boolean => a === b || (a.length === b.length && a.every((l, i) => l === b[i] || JSON.stringify({ ...l, name: '' }) === JSON.stringify({ ...b[i], name: '' })))
/** Whether two lights give the same light picture. Names, the backdrop and the exposure make no difference to it. */
export const sameShine = (a: Light, b: Light): boolean =>
  a === b || (sameLamps(a.lamps, b.lamps) && a.near === b.near && a.sky === b.sky && a.ground === b.ground && a.ambient === b.ambient && a.brightness === b.brightness && a.turn === b.turn)

let last: { light: Light; under: LightPicture | null | undefined; made: LightPicture } | null = null
/** The same, but painted only once for the picture and the map while a lamp is dragged. Nobody may change what it returns. */
export function paintedLight(light: Light, width: number, height: number, under?: LightPicture | null): LightPicture {
  if (last && last.made.width === width && last.made.height === height && (last.under ?? null) === (under ?? null) && sameShine(last.light, light)) return last.made
  const made = paintLight(light, width, height, under)
  // Those for saved pictures are 32 MB each, and are used once
  if (width <= 1024) last = { light, under, made }
  return made
}

/** Puts the columns of a light picture in the order that the renderer has: it begins at -X and goes on over -Z, +X and +Z. */
export function forRenderer({ width, height, data }: LightPicture): LightPicture {
  const out = new Float32Array(data.length)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const from = (y * width + ((width * 1.25 - 1 - x) % width)) * 4
      const to = (y * width + x) * 4
      for (let k = 0; k < 4; k++) out[to + k] = data[from + k]!
    }
  return { width, height, data: out }
}

const lamp = (name: string, turn: number, height: number, width: number, tall: number, power: number, more: Partial<Lamp> = {}): Lamp => ({
  id: newId('lamp'),
  name,
  shape: 'box',
  turn,
  height,
  width,
  tall,
  roll: 0,
  softness: 0.25,
  falloff: 0,
  power,
  color: '#ffffff',
  on: true,
  ...more,
})

export const newLamp = (at: { turn: number; height: number }, name = 'Lamp'): Lamp => lamp(name, at.turn, at.height, 24, 24, 12, { shape: 'round', softness: 0.6 })

const base = (name: string, lamps: Lamp[], more: Partial<Light> = {}): Light => ({
  id: newId('light'),
  name,
  lamps,
  sky: '#dfe5ea',
  ground: '#8f8d8a',
  ambient: 0.35,
  image: null,
  imageName: '',
  brightness: 1,
  turn: 0,
  backdrop: 'color',
  backdropColor: '#c9c8c5',
  fade: 0.3,
  shadow: 0.8,
  exposure: 0,
  tone: 'film',
  ...more,
})

export type Place = 'Studio' | 'Indoors' | 'Outdoors'
export interface Studio {
  id: string
  name: string
  place: Place
  make: () => Light
}

const studioOf = (id: string, name: string, place: Place, lamps: () => Lamp[], more: Partial<Light> = {}): Studio => ({ id, name, place, make: () => base(name, lamps(), more) })

/** Lamps that hang around the product, over a sheet of paper. */
const ROOM: Partial<Light> = { near: NEAR, backdrop: 'sweep', gloss: 0, fade: 0, shadow: 0.8 }

/** Lights to start from. */
export const STUDIOS: Studio[] = [
  studioOf(
    'clean',
    'Clean studio',
    'Studio',
    () => [
      lamp('Softbox, left', -13, 42, 52, 52, 4.4, { softness: 0.4, falloff: 0.35 }),
      lamp('Softbox at the side, right', 107, 32, 46, 56, 2.2, { softness: 0.4, falloff: 0.35 }),
      lamp('Strip behind', 168, 34, 14, 56, 5, { softness: 0.25 }),
    ],
    { ...ROOM, ambient: 0.5, sky: '#ffffff', ground: '#ffffff', backdropColor: '#efefee', exposure: 0 },
  ),
  studioOf(
    'soft',
    'Soft studio',
    'Studio',
    () => [
      lamp('Key softbox', -52, 40, 62, 54, 7.2, { falloff: 0.55, softness: 0.35, color: '#fffaf3' }),
      lamp('Fill', 62, 16, 46, 70, 1.5, { softness: 0.8, falloff: 0.4 }),
      lamp('Overhead', 0, 84, 74, 46, 4.2, { softness: 0.6 }),
      lamp('Edge', 142, 40, 22, 50, 10, { softness: 0.4 }),
    ],
    { ...ROOM, ambient: 0.16, sky: '#f4efe9', ground: '#b9aea3', backdropColor: '#d3ccc4', exposure: -0.75 },
  ),
  studioOf(
    'softboxes',
    'Two softboxes',
    'Studio',
    () => [
      lamp('Key', -48, 36, 34, 56, 15, { falloff: 0.5, softness: 0.15 }),
      lamp('Strip', 84, 30, 10, 58, 18, { softness: 0.15 }),
      lamp('Overhead', 5, 80, 70, 24, 6, { softness: 0.35 }),
      lamp('Edge', 146, 40, 16, 50, 15, { softness: 0.3 }),
      // Metal that faces the camera shows what is behind the camera. Without this it is black
      lamp('White card', 26, -4, 80, 56, 0.8, { softness: 0.9, falloff: 0.6 }),
    ],
    { ...ROOM, ambient: 0.05, backdropColor: '#a9aaac', exposure: -0.9 },
  ),
  studioOf(
    'gallery',
    'White acrylic',
    'Studio',
    () => [
      lamp('Key softbox', -40, 52, 70, 50, 7, { falloff: 0.4, softness: 0.3 }),
      lamp('Right card', 72, 14, 40, 76, 2.2, { softness: 0.7, falloff: 0.3 }),
      lamp('Overhead', 180, 72, 90, 34, 8, { softness: 0.8 }),
    ],
    { ...ROOM, ambient: 0.3, sky: '#ffffff', ground: '#dedede', backdropColor: '#f1f1f0', gloss: 0.72, exposure: -0.85 },
  ),
  studioOf(
    'black',
    'Black glass',
    'Studio',
    () => [
      lamp('Key', -44, 40, 40, 52, 15, { falloff: 0.55, softness: 0.2 }),
      lamp('Strip', 92, 30, 9, 58, 22, { softness: 0.15 }),
      lamp('Overhead', 0, 82, 78, 22, 7, { softness: 0.4 }),
      lamp('Edge', -146, 36, 12, 56, 20, { softness: 0.3 }),
      lamp('White card', 28, -2, 70, 50, 0.5, { softness: 1, falloff: 0.7 }),
    ],
    { ...ROOM, ambient: 0.02, backdropColor: '#141517', gloss: 0.8, exposure: -0.6 },
  ),
  studioOf(
    'tent',
    'Light tent',
    'Studio',
    () => [lamp('Above', 0, 80, 120, 110, 2.4, { softness: 0.8 }), lamp('Left', -80, 12, 70, 90, 1.8, { softness: 0.7 }), lamp('Right', 80, 12, 70, 90, 1.5, { softness: 0.7 })],
    { ambient: 0.75, sky: '#ffffff', ground: '#e9e8e5', backdropColor: '#ffffff', fade: 0, shadow: 0.55 },
  ),
  studioOf(
    'rim',
    'Rim light',
    'Studio',
    () => [
      lamp('Left edge', -118, 34, 14, 56, 26, { softness: 0.2 }),
      lamp('Right edge', 118, 34, 14, 56, 26, { softness: 0.2 }),
      lamp('Top', 0, 86, 90, 16, 12, { softness: 0.3 }),
      lamp('Front', 30, 6, 50, 34, 0.6, { softness: 1, falloff: 0.8 }),
    ],
    { ...ROOM, ambient: 0.02, backdropColor: '#3b3d41', gloss: 0.25 },
  ),
  studioOf(
    'noir',
    'Noir',
    'Studio',
    () => [lamp('Spot', -62, 50, 22, 22, 60, { shape: 'round', softness: 0.35 }), lamp('Edge', 126, 36, 10, 52, 22, { softness: 0.2 })],
    { ...ROOM, ambient: 0.015, backdropColor: '#2a2a2c' },
  ),
  studioOf(
    'daylight',
    'Big window',
    'Indoors',
    () => [
      lamp('Window', -58, 34, 78, 62, 5.5, { color: '#f4f8ff', falloff: 0.35, softness: 0.15 }),
      lamp('Ceiling', 20, 82, 70, 60, 2.6, { softness: 0.6 }),
      lamp('White card', 40, 0, 100, 70, 1.1, { softness: 0.9, falloff: 0.4, color: '#fff6ea' }),
    ],
  ),
  studioOf(
    'evening',
    'Warm evening',
    'Indoors',
    () => [
      lamp('Floor lamp', -52, 36, 34, 34, 15, { shape: 'round', softness: 0.7, color: '#ffc98f' }),
      lamp('Ceiling', 24, 76, 80, 50, 2.6, { softness: 0.8, color: '#ffdcb5' }),
      lamp('Wall', 74, 6, 80, 70, 1.1, { softness: 0.9, falloff: 0.4, color: '#ffcf9d' }),
    ],
    { ambient: 0.2, sky: '#ffdfbd', ground: '#7d5c3f', backdropColor: '#b98f68', fade: 0.55, shadow: 0.8 },
  ),
  studioOf(
    'sun',
    'Daylight',
    'Outdoors',
    () => [lamp('Sun', -38, 44, 5, 5, 420, { shape: 'round', softness: 0.3, color: '#fff2dc' }), lamp('Bright cloud', 48, 34, 80, 50, 1.6, { softness: 1, color: '#f3f8ff' })],
    { ambient: 1, sky: '#a9c8ee', ground: '#b8b2a6', backdropColor: '#b9cbdc', fade: 0.2, shadow: 0.85 },
  ),
  studioOf('overcast', 'Overcast', 'Outdoors', () => [lamp('Clouds', 0, 74, 150, 110, 2.1, { softness: 1, color: '#eef3f8' })], { ambient: 0.9, sky: '#dfe6ec', ground: '#8c8b88', backdropColor: '#a9adb1', fade: 0.3, shadow: 0.6 }),
  studioOf(
    'sunset',
    'Sunset',
    'Outdoors',
    () => [lamp('Low sun', -64, 11, 9, 9, 130, { shape: 'round', softness: 0.4, color: '#ff9d4f' }), lamp('Glow', -70, 8, 120, 34, 2.4, { softness: 1, color: '#ffab73' }), lamp('Evening sky', 60, 50, 110, 80, 0.9, { softness: 1, color: '#b9c4ef' })],
    { ambient: 0.45, sky: '#c7a6b8', ground: '#8a5f4a', backdropColor: '#d99a70', fade: 0.45, shadow: 0.85 },
  ),
]

/** The light that a product gets when it is opened, before anybody chose one. Light things stand out from a darker paper. */
export function firstLight(product: number): Light {
  const light = studio('clean').make()
  return product > 0.4 ? { ...light, backdropColor: '#868685' } : light
}
export const studio = (id: string): Studio => STUDIOS.find((x) => x.id === id) ?? STUDIOS[0]!
