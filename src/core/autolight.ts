// Hangs the lamps for a product by itself. Light adds up: a picture with two lamps is the sum of the pictures with one each. So
// the product is photographed once with every lamp that could hang there, very small, and what any mixture of them would
// look like is then only a sum. Thousands of mixtures are tried that way, and judged as a photographer would: does each
// material have the brightness it should have, can the sides be told apart, does the outline stand out, is nothing burnt out?
import { rayAt } from './camera.ts'
import { hex, linear } from './color.ts'
import { newId } from './id.ts'
import { NEAR, toAngles } from './light.ts'
import { add, clamp, degrees, dot, normalize, radians, scale } from './math.ts'
import { pick } from './pick.ts'
import type { Target } from './pick.ts'
import { sideOf } from './sweep.ts'
import { curve } from './tone.ts'
import type { Camera, Lamp, Light, Material, Vec3 } from './types.ts'

/** A place in the small picture, and what the camera sees there. */
export interface Point {
  /** Which point of the small picture it is, counted from the upper left. */
  at: number
  /** Nothing where only the paper is. */
  material: Material | null
  /** Where a mirror there would show what is. */
  bounce: Vec3
  /** The places beside it, as numbers in the same list. */
  beside: number[]
}

export interface Candidate {
  lamp: Lamp
  /** The light from everywhere isn't a lamp. */
  around?: boolean
}

export interface Mood {
  id: string
  name: string
  hint: string
  /** How bright the paper should look, 0 to 1. */
  paper: number
  /** How far apart the light and the dark sides are, in stops. */
  form: number
  /** How bright the product looks, where 1 shows every material as bright as it is. */
  level: number
  /** At most so many lamps. */
  lamps: number
  /** How much an outline counts that is lost in the backdrop. */
  outline: number
  /** The backdrop isn't paper but one colour, the same everywhere. */
  pure?: string
  tint?: 'warm' | 'other'
}

export const MOODS: Mood[] = [
  { id: 'clean', name: 'Clean', hint: 'Soft light on light grey paper, for most products', paper: 0.8, form: 0.55, level: 1, lamps: 4, outline: 1 },
  { id: 'white', name: 'White', hint: 'As shops want it: even light on pure white', paper: 0.96, form: 0.35, level: 1.03, lamps: 5, outline: 1.4, pure: '#ffffff' },
  { id: 'shape', name: 'Strong shape', hint: 'Light from one side, so that the shape is easy to read', paper: 0.5, form: 1.15, level: 0.95, lamps: 3, outline: 1 },
  { id: 'dark', name: 'Dark', hint: 'A dark room, with light along the edges', paper: 0.13, form: 1.3, level: 0.82, lamps: 4, outline: 2.2 },
  { id: 'warm', name: 'Warm', hint: 'As in the evening sun, on warm paper', paper: 0.66, form: 0.9, level: 0.95, lamps: 3, outline: 1, tint: 'warm' },
  { id: 'color', name: 'On a colour', hint: 'On paper in the colour that stands opposite to the product', paper: 0.6, form: 0.65, level: 1, lamps: 4, outline: 1.2, tint: 'other' },
]

/** The two greys that the paper has while the lamps are tried, as shares of the light that it gives back. */
export const PAPERS = [0.03, 0.75] as const

const brightness = (c: readonly number[]): number => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!
/** How clearly things are mirrored in it, 0 to 1. */
const shineOf = (m: Material): number => clamp(Math.max(m.metal * (1.15 - 1.5 * m.rough), m.coat * (0.7 - m.coatRough), m.clear * (0.8 - m.rough)), 0, 1)

/** How bright a material should look, 0 to 1. Mirrors have no brightness of their own, only that of what they show. */
function goalOf(m: Material): number {
  const own = brightness(linear(m.color)) ** 0.45
  return shineOf(m) > 0.5 && m.clear < 0.5 ? 0.3 + 0.35 * own : 0.1 + 0.78 * own
}

/** What the camera sees at every third point across and down. */
export function survey(camera: Camera, targets: Target[], materialOf: (part: string) => Material | undefined, width: number, height: number, step = 3): Point[] {
  const [across, down] = [Math.floor(width / step), Math.floor(height / step)]
  const points: Point[] = []
  for (let y = 0; y < down; y++)
    for (let x = 0; x < across; x++) {
      const [px, py] = [x * step + (step >> 1), y * step + (step >> 1)]
      const ray = rayAt(camera, (px + 0.5) / width, (py + 0.5) / height, width / height)
      const hit = pick(ray, targets)
      const d = normalize(ray.direction)
      const n = hit && (dot(hit.normal, d) > 0 ? scale(hit.normal, -1) : hit.normal)
      const i = points.length
      const beside = [x > 0 ? i - 1 : -1, x < across - 1 ? i + 1 : -1, y > 0 ? i - across : -1, y < down - 1 ? i + across : -1].filter((k) => k >= 0)
      points.push({ at: py * width + px, material: (hit && materialOf(hit.id)) ?? null, bounce: n ? add(d, scale(n, -2 * dot(n, d))) : d, beside })
    }
  return points
}

/** How bright the product is that the camera sees, 0 to 1. Null when it doesn't see any. */
export function brightnessOf(points: Point[]): number | null {
  const seen = points.flatMap(({ material: m }) => (m && m.clear < 0.5 && m.glow === 0 ? [brightness(linear(m.color))] : []))
  return seen.length === 0 ? null : seen.reduce((a, b) => a + b, 0) / seen.length
}

/** How strong a lamp has to be to light white paper fully that faces it. */
function unit(width: number, tall: number): number {
  const solid = 4 * Math.asin(Math.sin(radians(width) / 2) * Math.sin(radians(tall) / 2))
  return Math.PI / Math.max(solid, 1e-4)
}

/** The lamps to try. They hang around the product as the camera sees it. */
export function candidates(camera: Camera, points: Point[]): Candidate[] {
  const side = sideOf(camera)
  const at = (name: string, turn: number, height: number, width: number, tall: number, more: Partial<Lamp> = {}): Candidate => ({
    lamp: { id: newId('lamp'), name, shape: 'box', turn: Math.round(((((turn + side + 180) % 360) + 360) % 360) - 180), height: Math.round(height), width, tall, roll: 0, softness: 0.4, falloff: 0, power: unit(width, tall), color: '#ffffff', on: true, ...more },
  })
  const both = (name: string, turn: number, height: number, width: number, tall: number, more: Partial<Lamp> = {}): Candidate[] => [at(`${name}, left`, -turn, height, width, tall, more), at(`${name}, right`, turn, height, width, tall, more)]
  const list = [
    ...both('Softbox', 42, 42, 52, 52, { falloff: 0.35 }),
    ...both('Softbox at the side', 78, 32, 46, 56, { falloff: 0.35 }),
    ...both('Large card', 60, 10, 80, 64, { softness: 0.9 }),
    ...both('Strip behind', 132, 34, 14, 56, { softness: 0.25 }),
    ...both('Small lamp', 52, 50, 16, 16, { shape: 'round' }),
    at('Overhead', 0, 84, 74, 50, { softness: 0.6 }),
    at('Overhead, behind', 180, 62, 80, 30, { softness: 0.5 }),
    at('Card at the camera', 0, 12, 90, 60, { softness: 0.9 }),
  ]
  // What shines shows the lamps. A card hangs where most of it looks, as large as what it looks at
  let left = points.flatMap(({ material: m, bounce }) => (m && shineOf(m) > 0.35 && toAngles(bounce).height > -8 ? [{ d: normalize(bounce), w: shineOf(m) }] : []))
  const enough = 0.12 * points.filter((x) => x.material).length
  for (let i = 0; i < 2 && left.length > Math.max(8, enough); i++) {
    const near = (d: Vec3): typeof left => left.filter((x) => dot(x.d, d) > 0.88)
    const some = left.filter((_, k) => k % Math.ceil(left.length / 40) === 0)
    const best = some.map((x) => near(x.d)).sort((a, b) => b.length - a.length)[0]!
    const mid = normalize(best.reduce<Vec3>((sum, x) => add(sum, scale(x.d, x.w)), [0, 0, 0]))
    const spread = best.map((x) => degrees(Math.acos(clamp(dot(x.d, mid), -1, 1)))).sort((a, b) => a - b)[Math.floor(best.length * 0.85)]!
    const where = toAngles(mid)
    const size = Math.round(clamp(spread * 2 + 16, 28, 96))
    list.push(at(i === 0 ? 'Card for the shine' : 'Second card for the shine', where.turn - side, clamp(where.height, 0, 85), size, Math.round(size * 0.8), { softness: 0.75, falloff: 0.7 }))
    left = left.filter((x) => !best.includes(x))
  }
  return [...list, { around: true, lamp: at('Light all around', 0, 0, 10, 10).lamp }]
}

const plain = (paper: number): Omit<Light, 'id' | 'name' | 'lamps' | 'ambient'> => ({ sky: '#ffffff', ground: '#ffffff', image: null, imageName: '', brightness: 1, turn: 0, near: NEAR, backdrop: 'sweep', backdropColor: hex([paper, paper, paper]), fade: 0, gloss: 0, shadow: 0.8, exposure: 0, tone: 'film' })

/** No paper at all: one colour behind the product, and nothing that throws light back at it. */
const pure = (color: string): ReturnType<typeof plain> => ({ ...plain(1), backdrop: 'color', backdropColor: color, shadow: 0.7 })

/**
 * The lights to photograph: nothing at all, and every lamp alone, each over dark paper, over light paper and without paper. The others hang there too, a
 * million times weaker: a lamp that comes or goes takes the renderer most of a second, and one that only changes takes nothing.
 */
export const trials = (list: Candidate[]): Light[] =>
  [...PAPERS, null].flatMap((paper) =>
    [null, ...list].map((c) => ({ ...(paper === null ? pure('#ffffff') : plain(paper)), id: newId('light'), name: 'Trial', lamps: list.filter((x) => !x.around).map(({ lamp }) => (lamp === c?.lamp ? lamp : { ...lamp, power: lamp.power * 1e-6 })), ambient: c?.around ? 1 : 0 })),
  )

/** How a point looks on the screen, 0 to 1, for so much light. From a table, because it is asked for a hundred million times. */
const TABLE = Float32Array.from({ length: 2048 }, (_, i) => curve('film', 2 ** ((i / 2047) * 20 - 14) * 0.8) ** (1 / 2.2))
const shown = (light: number): number => (light <= 0 ? 0 : TABLE[clamp(Math.round(((Math.log2(light) + 14) / 20) * 2047), 0, 2047)]!)

export interface Mixture {
  /** How strong each lamp is, in the order of the list. */
  powers: number[]
  paper: number
  score: number
}

/** `pictures` has the brightness of each point for each of the trials. */
export function mix(mood: Mood, points: Point[], list: Candidate[], pictures: Float32Array[]): Mixture {
  const n = points.length
  const block = list.length + 1
  const [dark, light] = mood.pure ? [2 * block, 2 * block] : [0, block]
  const [noneDark, noneLight] = [pictures[dark]!, pictures[light]!]
  const alone = list.map((_, k) => [pictures[dark + k + 1]!, pictures[light + k + 1]!] as const)
  // The points of each material, the paper, and the places where the two meet
  const groups = new Map<Material, number[]>()
  const paperAt: number[] = []
  const outline: [number, number][] = []
  points.forEach((x, i) => {
    if (!x.material) return void paperAt.push(i)
    groups.set(x.material, [...(groups.get(x.material) ?? []), i])
    for (const k of x.beside) if (!points[k]!.material) outline.push([i, k])
  })
  const whole = Math.max(1, n - paperAt.length)
  const kinds = [...groups].map(([m, at]) => ({ at, share: at.length / whole, shine: shineOf(m), own: brightness(linear(m.color)), goal: mood.level * goalOf(m), clear: m.clear, glows: m.glow > 0 }))
  // A white product would drown in light grey paper. Except where white or black is what is asked for, the paper gets out of its way
  const mean = kinds.reduce((sum, k) => sum + k.share * k.goal, 0)
  const away = [mean - 0.24, mean + 0.24].filter((x) => x >= 0.28 && x <= 0.82).sort((a, b) => Math.abs(a - mood.paper) - Math.abs(b - mood.paper))[0]
  const goalOfPaper = mood.paper < 0.9 && mood.paper > 0.3 && Math.abs(mood.paper - mean) < 0.2 ? (away ?? mood.paper) : mood.paper
  const total = new Float32Array(n)
  const see = new Float32Array(n)
  const sum = (powers: number[], paper: number): void => {
    const t = (paper - PAPERS[0]) / (PAPERS[1] - PAPERS[0])
    for (let i = 0; i < n; i++) total[i] = noneDark[i]! + (noneLight[i]! - noneDark[i]!) * t
    powers.forEach((w, k) => {
      if (w === 0) return
      const [a, b] = alone[k]!
      for (let i = 0; i < n; i++) total[i]! += w * Math.max(0, a[i]! - noneDark[i]! + (b[i]! - noneLight[i]! - a[i]! + noneDark[i]!) * t)
    })
    for (let i = 0; i < n; i++) see[i] = mood.pure && !points[i]!.material ? 1 : shown(total[i]!)
  }
  const judge = (powers: number[], paper: number): number => {
    sum(powers, paper)
    let bad = 0
    for (const { at, share, shine, own, goal, clear, glows } of kinds) {
      if (glows) continue
      let [mean, square, stops, stops2, burnt, black] = [0, 0, 0, 0, 0, 0]
      for (const i of at) {
        const v = see[i]!
        const s = Math.log2(Math.max(total[i]!, 1e-4))
        mean += v
        square += v * v
        stops += s
        stops2 += s * s
        if (v > 0.95) burnt++
        if (v < 0.05) black++
      }
      const c = at.length
      mean /= c
      const spread = Math.sqrt(Math.max(0, square / c - mean * mean))
      const form = Math.sqrt(Math.max(0, stops2 / c - (stops / c) ** 2))
      bad += share * (clear > 0.5 ? 2 : 14) * (mean - goal) ** 2
      bad += share * 5 * Math.max(0, burnt / c - (shine > 0.35 ? 0.1 : 0.005))
      if (own > 0.03) bad += share * 3 * (black / c)
      // Shine has to show something: all the same is dull, whether it is bright or dark
      if (shine > 0.35) bad += share * 8 * Math.max(0, 0.14 - spread) ** 2
      else bad += share * 0.9 * (form - mood.form) ** 2
    }
    let lost = 0
    for (const [a, b] of outline) lost += Math.max(0, 1 - Math.abs(see[a]! - see[b]!) / 0.13) ** 2
    bad += (mood.outline * 0.7 * lost) / Math.max(1, outline.length)
    let [mean, square] = [0, 0]
    for (const i of paperAt) {
      mean += see[i]!
      square += see[i]! ** 2
    }
    if (paperAt.length > 0 && !mood.pure) {
      mean /= paperAt.length
      bad += 12 * (mean - goalOfPaper) ** 2 + 0.6 * Math.sqrt(Math.max(0, square / paperAt.length - mean * mean))
    }
    const on = powers.filter((w) => w > 0).length
    return bad + 0.008 * on + 0.08 * Math.max(0, on - mood.lamps)
  }
  // Light from everywhere draws no shape, so it only helps out. Without paper it is all that metal can mirror below the lamps
  const most = list.map((x) => (x.around ? (mood.pure ? 1 : 0.5) : 6))
  let best: Mixture = { powers: list.map(() => 0), paper: 0.5, score: Infinity }
  // Downhill from the light on the left, and from the one on the right. The better end wins
  for (const first of [0, 1]) {
    let powers: number[] = list.map((_, k) => (k === first ? 0.8 : k === 10 ? 0.25 : 0))
    let paper = clamp(goalOfPaper ** 2.2, 0.03, 0.85)
    let score = judge(powers, paper)
    for (let round = 0, before = Infinity; round < 14 && before - score > 1e-4; round++) {
      before = score
      const fine = round < 4 ? 1 : 0.45
      const attempt = (now: number[], sheet: number): void => {
        const s = judge(now, sheet)
        if (s < score - 1e-6) [powers, paper, score] = [now, sheet, s]
      }
      for (let k = 0; k < list.length; k++) {
        const now = powers[k]!
        for (const next of now === 0 ? [0.08, 0.3, 0.9] : [0, now * 2 ** -fine, now * 2 ** (-fine / 3), now * 2 ** (fine / 3), now * 2 ** fine]) attempt(powers.map((w, i) => (i === k ? Math.min(most[k]!, next) : w)), paper)
        // Another lamp in its place
        if (now > 0) for (let i = 0; i < list.length; i++) if (powers[i] === 0 && powers[k] === now) attempt(powers.map((w, j) => (j === k ? 0 : j === i ? Math.min(most[i]!, now) : w)), paper)
      }
      for (const f of [2 ** -fine, 2 ** (-fine / 4), 2 ** (fine / 4), 2 ** fine]) attempt(powers, clamp(paper * f, 0.015, 0.88))
      for (const f of [2 ** -fine, 2 ** (-fine / 4), 2 ** (fine / 4), 2 ** fine]) attempt(powers.map((w, k) => Math.min(most[k]!, w * f)), paper)
    }
    if (score < best.score) best = { powers, paper, score }
  }
  return best
}

/** The hue that the product has the most of, 0 to 360, or null when it has no colour. */
export function hueOf(points: Point[]): number | null {
  let [x, y, much] = [0, 0, 0]
  for (const { material: m } of points) {
    if (!m || m.clear > 0.5) continue
    const c = linear(m.color).map((v) => v ** (1 / 2.2)) as Vec3
    const chroma = Math.max(...c) - Math.min(...c)
    if (chroma < 0.06) continue
    const h = Math.atan2(Math.sqrt(3) * (c[1] - c[2]), 2 * c[0] - c[1] - c[2])
    x += Math.cos(h) * chroma
    y += Math.sin(h) * chroma
    much += chroma
  }
  return much < 0.02 * points.length ? null : (degrees(Math.atan2(y, x)) + 360) % 360
}

/** A colour of this hue that gives back as much light as a grey. */
function tinted(hue: number, strength: number, paper: number): string {
  const f = (k: number): number => {
    const t = (k + hue / 60) % 6
    return 1 - strength * Math.max(0, Math.min(t, 4 - t, 1))
  }
  const c = [f(5), f(3), f(1)].map((v) => v ** 2.2)
  return hex(scale(c as Vec3, paper / brightness(c)))
}

/** The light for a mixture, with lamps that can be moved like any other. */
export function lightFor(mood: Mood, { powers, paper }: Mixture, list: Candidate[], points: Point[]): Light {
  const warm = '#ffe3c4'
  const lamps = list.flatMap(({ lamp, around }, k) => {
    const w = powers[k]!
    if (w === 0 || around) return []
    const color = mood.tint === 'warm' ? warm : lamp.color
    return [{ ...lamp, id: newId('lamp'), color, power: Number(((lamp.power * w) / brightness(linear(color))).toPrecision(3)) }]
  })
  const hue = mood.tint === 'other' ? ((hueOf(points) ?? 30) + 180) % 360 : 32
  return {
    ...(mood.pure ? pure(mood.pure) : plain(paper)),
    id: newId('light'),
    name: mood.name,
    lamps: lamps.sort((a, b) => b.power / unit(b.width, b.tall) - a.power / unit(a.width, a.tall)),
    ambient: Number((powers[list.findIndex((c) => c.around)] ?? 0).toPrecision(3)),
    backdropColor: mood.pure ? mood.pure : mood.tint ? tinted(hue, mood.tint === 'warm' ? 0.2 : 0.27, paper) : hex([paper, paper * 0.995, paper * 0.985]),
  }
}

/**
 * So many stops brighter or darker the picture has to be, for the product to look as bright as its materials are. Null when
 * nothing in it can say so: glass shows what is behind it, and what glows is as bright as it likes.
 */
export function exposureFor(points: Point[], picture: Float32Array, level = 1): number | null {
  const solid = (m: Material | null): m is Material => !!m && m.glow === 0 && m.clear < 0.5
  // What mirrors only counts when there is nothing else
  const matt = points.some(({ material: m }) => solid(m) && shineOf(m) <= 0.5)
  const goals = points.map(({ material: m }) => (solid(m) && (!matt || shineOf(m) <= 0.5) ? goalOf(m) : -1))
  if (!goals.some((x) => x >= 0)) return null
  const off = (stops: number): number => {
    let bad = 0
    points.forEach((x, i) => {
      if (!x.material) return
      const v = shown(picture[i]! * 2 ** stops)
      if (goals[i]! >= 0) bad += (v - goals[i]! * level) ** 2
      if (v > 0.95) bad += 0.05
    })
    return bad
  }
  let best = 0
  for (let s = -4; s <= 4; s += 0.05) if (off(s) < off(best) - 1e-9) best = s
  return Number(best.toFixed(2))
}

/** The brightness of the points, out of a small picture. */
export const readPoints = (picture: Float32Array, points: Point[]): Float32Array => Float32Array.from(points, ({ at }) => 0.2126 * picture[at * 3]! + 0.7152 * picture[at * 3 + 1]! + 0.0722 * picture[at * 3 + 2]!)
