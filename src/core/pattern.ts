// Patterns that go through the whole material, as the veins of marble and the rings of wood do. They are calculated at
// every point of the product by the graphics card, so they never repeat and have no seams, and a cut shows what is inside.
//
// A pattern is a network of small steps in the words of MaterialX (https://materialx.org): noise, mix, compare. This file
// only writes the network down. It knows nothing of the renderer, and the numbers in it can change without a new network.
import { linear } from './color.ts'
import { invert, middle as middleOf, normalize, sizeOf, sub, transformDirection } from './math.ts'
import type { Box } from './math.ts'
import type { Mat4, Material, Pattern, PatternKind, Vec3 } from './types.ts'

/** Where a value comes from: an earlier step, or one of its outputs. */
export interface Link {
  node: string
  output?: string
}
type Value = number | readonly number[] | string | Link
export interface Step {
  id: string
  category: string
  type: string
  inputs: Record<string, { value: number | readonly number[] | string; type?: string } | { connection: Link }>
}
export interface Net {
  steps: Step[]
  /** Which property of the material each result is for. */
  ends: Partial<Record<'baseColor' | 'baseMetalness' | 'specularRoughness' | 'transmissionColor' | 'thinFilmThickness' | 'normal', Link>>
  /** One colour for the whole, for a graphics card that can't calculate patterns. */
  mean: Vec3
}

class Writer {
  steps: Step[] = []
  put(category: string, type: string, inputs: Record<string, Value>): Link {
    const id = `s${this.steps.length}`
    const all: Step['inputs'] = {}
    for (const [k, v] of Object.entries(inputs))
      all[k] = typeof v === 'object' && 'node' in v ? { connection: v } : { value: v, ...(Array.isArray(v) ? { type: type === 'color3' ? 'color3' : v.length === 2 ? 'vector2' : 'vector3' } : {}) }
    this.steps.push({ id, category, type, inputs: all })
    return { node: id }
  }
  // Points and directions
  v(category: string, inputs: Record<string, Value>): Link {
    return this.put(category, 'vector3', inputs)
  }
  /** Moves and stretches a point. */
  at(p: Link, by: number | Vec3, move: Vec3 = [0, 0, 0]): Link {
    return this.v('add', { in1: this.v('multiply', { in1: p, in2: by }), in2: move })
  }
  // Numbers
  f(category: string, inputs: Record<string, Value>): Link {
    return this.put(category, 'float', inputs)
  }
  add = (a: Value, b: Value): Link => this.f('add', { in1: a, in2: b })
  sub = (a: Value, b: Value): Link => this.f('subtract', { in1: a, in2: b })
  mul = (a: Value, b: Value): Link => this.f('multiply', { in1: a, in2: b })
  abs = (a: Value): Link => this.f('abs', { in: a })
  not = (a: Value): Link => this.sub(1, a)
  clamp = (a: Value): Link => this.f('clamp', { in: a, low: 0, high: 1 })
  part = (v: Link, index: number): Link => this.f('extract', { in: v, index })
  /** 0 below `low`, 1 above `high`, and soft between them. */
  rise = (a: Value, low: Value, high: Value): Link => this.f('smoothstep', { in: a, low, high })
  fract = (a: Link): Link => this.sub(a, this.f('floor', { in: a }))
  /** Soft noise, mostly from -0.5 to 0.5. */
  noise = (p: Link): Link => this.f('noise3d', { position: p, amplitude: 1, pivot: 0 })
  /** Noise with finer noise on it. */
  cloud = (p: Link, octaves: number, diminish: Value = 0.5): Link => this.f('fractal3d', { position: p, amplitude: 1, octaves, lacunarity: 2, diminish })
  /** Pushes a point aside, by another amount everywhere. */
  bend(p: Link, by: number, how: number, octaves = 1): Link {
    const push = octaves > 1 ? this.v('fractal3d', { position: this.at(p, how, [3.1, 7.7, 1.3]), amplitude: by, octaves, lacunarity: 2, diminish: 0.5 }) : this.v('noise3d', { position: this.at(p, how, [3.1, 7.7, 1.3]), amplitude: by, pivot: 0 })
    return this.v('add', { in1: p, in2: push })
  }
  /** Space in grains. How far the nearest and the second nearest middle are, and three random numbers for each grain. */
  near = (p: Link): Link => this.put('worleynoise3d', 'vector2', { position: p, jitter: 1, style: 0 })
  grain = (p: Link): Link => this.v('worleynoise3d', { position: p, jitter: 1, style: 1 })
  // Colours
  mix = (a: Value, b: Value, t: Value): Link => this.put('mix', 'color3', { bg: a, fg: b, mix: t })
  shade = (c: Value, by: Value): Link => this.put('multiply', 'color3', { in1: c, in2: by })
  between = (a: Value, b: Value, t: Value): Link => this.f('mix', { bg: a, fg: b, mix: t })
}

interface Given {
  w: Writer
  /** The point, measured in the size of the pattern, with its direction along y. */
  p: Link
  /** The point in mm, from the middle of the part, with the direction along y. */
  mm: Link
  c: Vec3[]
  amount: number
  detail: number
  size: number
  /** Which piece it is. */
  seed: number
  m: Pick<Material, 'rough' | 'metal'>
  /** Turns a direction of the pattern into one of the scene. */
  toScene: (v: Link) => Link
}
interface Made {
  color?: Link
  rough?: Link
  metal?: Link
  normal?: Link
  film?: Link
}

export interface PatternInfo {
  name: string
  /** The material of the library whose picture stands for it. */
  picture: string
  /** What the colours after the material's own are for, and what they are to begin with. */
  colors: [string, string][]
  /** In mm. */
  size: number
  sizeOf: string
  amount?: [string, number]
  detail?: [string, number]
  /** Runs along a direction. Which one is best when nobody has chosen: up in the scene, along the part, or around it. */
  runs?: 'up' | 'along' | 'around'
  /** Begins at the middle of the part. */
  centred?: boolean
  /** How much of each colour there is, the material's own first. */
  share: (amount: number) => number[]
  make: (g: Given) => Made
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t

export const PATTERNS: Record<PatternKind, PatternInfo> = {
  marble: {
    name: 'Marble',
    picture: 'marble-white',
    colors: [['Veins', '#5d6066'], ['Stains', '#c9b28d']],
    size: 45,
    sizeOf: 'How far apart the veins are',
    amount: ['Veins', 0.45],
    detail: ['Waviness', 0.5],
    share: (a) => [0.86 - 0.2 * a, 0.1 + 0.15 * a, 0.05],
    make: ({ w, p, c, amount, detail, m }) => {
      const q = w.bend(p, lerp(0.25, 1.5, detail), 0.9, 4)
      const wide = lerp(0.012, 0.075, amount)
      const strong = w.rise(w.noise(w.at(p, 0.9, [31, 5, 2])), -0.35, 0.25)
      const vein = w.mul(w.not(w.rise(w.abs(w.noise(q)), 0, wide)), strong)
      const hair = (how: number, move: Vec3, dark: number): Link => w.mul(w.not(w.rise(w.abs(w.noise(w.at(q, how, move))), 0, wide)), dark)
      const fine = w.add(hair(1.9, [11, 3, 8], 0.55), hair(3.7, [2, 14, 6], 0.3))
      const haze = w.mul(w.rise(w.cloud(w.at(q, 0.9, [5, 9, 4]), 4), -0.3, 0.6), 0.08 + 0.36 * amount)
      const all = w.clamp(w.add(w.add(vein, w.mul(fine, w.add(w.mul(w.not(strong), 0.6), 0.4))), haze))
      const stain = w.mul(w.rise(w.noise(w.at(p, 1.1, [2, 17, 6])), 0.05, 0.5), w.add(w.mul(vein, 0.7), 0.12))
      return { color: w.mix(w.mix(c[0]!, c[1]!, all), c[2]!, stain), rough: w.add(w.mul(vein, 0.08), m.rough) }
    },
  },
  granite: {
    name: 'Granite',
    picture: 'granite-grey',
    colors: [['Second grain', '#8d8984'], ['Third grain', '#b79a86'], ['Specks', '#1d1d1f']],
    size: 3.5,
    sizeOf: 'The size of the grains',
    amount: ['Dark specks', 0.45],
    detail: ['Mixed', 0.5],
    share: (a) => [0.42 - 0.12 * a, 0.25, 0.18, 0.12 + 0.2 * a],
    make: ({ w, p, c, amount, detail, m }) => {
      const q = w.bend(p, 0.35, 1.6)
      const g = w.grain(q)
      const h = w.grain(w.at(q, 2.3, [7, 1, 4]))
      const pick = (v: Link, i: number, from: number): Link => w.rise(w.part(v, i), from - 0.01, from + 0.01)
      let color = w.mix(c[0]!, c[1]!, pick(g, 0, lerp(0.75, 0.45, detail)))
      color = w.mix(color, c[2]!, pick(g, 1, lerp(0.9, 0.68, detail)))
      color = w.shade(color, w.add(w.mul(w.part(g, 2), 0.3), 0.82))
      // Mica lies in small dark plates between the large grains, and they gather in clouds
      const dark = w.mul(pick(h, 0, lerp(0.95, 0.52, amount)), w.rise(w.noise(w.at(p, 0.4, [3, 8, 1])), -0.55, 0.1))
      return { color: w.mix(color, c[3]!, dark), rough: w.add(w.mul(dark, 0.06), m.rough) }
    },
  },
  terrazzo: {
    name: 'Terrazzo',
    picture: 'terrazzo-white',
    colors: [['First chips', '#4c4a48'], ['Second chips', '#b5654a'], ['Third chips', '#d9b98a']],
    size: 14,
    sizeOf: 'The size of the chips',
    amount: ['Chips', 0.6],
    detail: ['Small chips', 0.5],
    share: (a) => [0.85 - 0.5 * a, 0.05 + 0.17 * a, 0.05 + 0.17 * a, 0.05 + 0.16 * a],
    make: ({ w, p, c, amount, detail, m }) => {
      const chips = (q: Link, many: number): [Link, Link] => {
        const n = w.near(q)
        const g = w.grain(q)
        const gap = w.sub(w.part(n, 1), w.part(n, 0))
        // Some grains are nearly all cement, some fill all their room
        const least = w.add(w.mul(w.part(g, 2), lerp(1.1, 0.35, many)), 0.05)
        const kind = w.part(g, 0)
        return [w.rise(gap, least, w.add(least, 0.025)), w.shade(w.mix(w.mix(c[1]!, c[2]!, w.rise(kind, 0.36, 0.37)), c[3]!, w.rise(kind, 0.68, 0.69)), w.add(w.mul(w.part(g, 1), 0.3), 0.85))]
      }
      const q = w.bend(p, 0.22, 2.2)
      const [large, colour] = chips(q, amount)
      const [small, second] = chips(w.at(q, 2.9, [5, 2, 9]), detail)
      const cement = w.shade(c[0]!, w.add(w.mul(w.cloud(w.at(p, 1.5), 3), 0.12), 1))
      return { color: w.mix(w.mix(cement, second, w.mul(small, detail > 0 ? 1 : 0)), colour, large), rough: w.add(w.mul(large, -0.04), m.rough + 0.04) }
    },
  },
  concrete: {
    name: 'Concrete',
    picture: 'concrete-cast',
    colors: [['Pores', '#4d4c49']],
    size: 60,
    sizeOf: 'The size of the clouds',
    amount: ['Clouds', 0.5],
    detail: ['Pores', 0.45],
    share: (a) => [0.94 - 0.03 * a, 0.05],
    make: ({ w, p, c, amount, detail, m }) => {
      const cloud = w.cloud(p, 5, 0.55)
      const sand = w.noise(w.at(p, 90))
      const pores = (q: Link, large: number): Link => {
        const wide = w.part(w.grain(q), 0)
        const r = w.mul(w.mul(wide, w.mul(wide, wide)), large)
        return w.not(w.rise(w.part(w.near(q), 0), w.mul(r, 0.7), w.add(r, 0.002)))
      }
      const hole = w.clamp(w.add(pores(w.at(p, 13, [2, 5, 1]), 0.06 + 0.5 * detail), pores(w.at(p, 34, [6, 1, 8]), 0.7 * detail)))
      const tone = w.shade(c[0]!, w.add(w.add(w.mul(cloud, 0.95 * amount), w.mul(sand, 0.14)), 1))
      return { color: w.mix(tone, c[1]!, w.mul(hole, 0.85)), rough: w.add(w.mul(cloud, 0.12), m.rough) }
    },
  },
  crackle: {
    name: 'Crackle glaze',
    picture: 'crackle-celadon',
    colors: [['Cracks', '#6d5a48']],
    size: 14,
    sizeOf: 'How far apart the cracks are',
    amount: ['Cracks', 0.5],
    detail: ['Fine cracks', 0.4],
    share: (a) => [0.95 - 0.06 * a, 0.05 + 0.06 * a],
    make: ({ w, p, c, amount, detail }) => {
      const lines = (q: Link, wide: number): Link => {
        const n = w.near(q)
        return w.not(w.rise(w.sub(w.part(n, 1), w.part(n, 0)), wide * 0.35, wide))
      }
      const q = w.bend(p, 0.25, 1.4)
      const cracks = w.add(lines(q, lerp(0.02, 0.09, amount)), w.mul(lines(w.at(q, 2.6, [4, 1, 7]), 0.07), detail * 0.7))
      const glaze = w.shade(c[0]!, w.add(w.mul(w.cloud(w.at(p, 0.6), 3), 0.14), 1))
      return { color: w.mix(glaze, c[1]!, w.clamp(w.mul(cracks, 0.9))) }
    },
  },
  speckle: {
    name: 'Speckles',
    picture: 'stoneware',
    colors: [['Speckles', '#3a332d'], ['Second speckles', '#8a5f3f']],
    size: 3.2,
    sizeOf: 'How far apart the speckles are',
    amount: ['How large', 0.4],
    detail: ['Fine dust', 0.4],
    share: (a) => [0.95 - 0.12 * a, 0.03 + 0.07 * a, 0.02 + 0.05 * a],
    make: ({ w, p, c, amount, detail }) => {
      const spots = (q: Link, large: number): [Link, Link] => {
        const g = w.grain(q)
        const r = w.mul(w.part(g, 0), large)
        return [w.not(w.rise(w.part(w.near(q), 0), w.mul(r, 0.7), w.add(r, 0.01))), w.rise(w.part(g, 1), 0.62, 0.63)]
      }
      const q = w.bend(p, 0.16, 3)
      const [spot, other] = spots(q, 0.1 + 0.42 * amount)
      const [dust] = spots(w.at(q, 3.1, [8, 3, 5]), 0.36 * detail)
      const glaze = w.mix(w.shade(c[0]!, w.add(w.mul(w.cloud(w.at(p, 0.12), 3), 0.16), 1)), c[2]!, w.mul(dust, 0.6))
      return { color: w.mix(glaze, w.mix(c[1]!, c[2]!, other), spot) }
    },
  },
  wood: {
    name: 'Wood',
    picture: 'oak-solid',
    colors: [['Dark rings', '#8a5f38']],
    size: 34,
    sizeOf: 'The width of ten rings',
    amount: ['Grain', 0.55],
    detail: ['Waviness', 0.4],
    runs: 'along',
    share: (a) => [0.75 - 0.2 * a, 0.25 + 0.2 * a],
    make: ({ w, p, mm, size, seed, c, amount, detail, m }) => {
      // Sawn from a trunk whose middle lies beside most parts, at another side of each piece. It isn't sawn quite straight, and
      // that gives the long arches on a board
      const side = seed * 2.39996
      const far = 1.6 + ((seed * 0.618) % 1) * 3.2
      const wobble = w.v('noise3d', { position: w.at(p, [0.7, 0.13, 0.7], [4, 1, 9]), amplitude: 0.12 + 0.55 * detail, pivot: 0 })
      const lean = w.v('multiply', { in1: w.v('combine3', { in1: w.part(mm, 1), in2: 0, in3: w.part(mm, 1) }), in2: [(0.05 * Math.cos(side * 1.7)) / size, 0, (0.05 * Math.sin(side * 1.7)) / size] })
      const trunk = w.v('add', { in1: w.at(mm, 1 / size, [far * Math.cos(side), 0, far * Math.sin(side)]), in2: lean })
      const q = w.v('multiply', { in1: w.v('add', { in1: trunk, in2: wobble }), in2: [1, 0, 1] })
      const ring = w.add(w.mul(w.f('sqrt', { in: w.f('dotproduct', { in1: q, in2: q }) }), 10), w.mul(w.noise(w.at(p, [2.2, 0.3, 2.2])), 0.5))
      const year = w.f('cellnoise3d', { position: w.v('combine3', { in1: ring, in2: 0.5, in3: 0.5 }) })
      const t = w.fract(ring)
      const late = w.mul(w.mul(w.rise(t, 0.2, 0.88), w.not(w.rise(t, 0.93, 1))), w.add(w.mul(year, 0.6), 0.4))
      const fibre = w.noise(w.at(p, [70, 2.2, 70]))
      const pore = w.mul(w.rise(w.noise(w.at(p, [130, 5, 130], [1, 6, 2])), 0.16, 0.4), w.sub(1, w.mul(late, 0.7)))
      const broad = w.noise(w.at(p, [1.1, 0.16, 1.1], [7, 2, 5]))
      const dark = w.add(w.add(w.mul(late, 0.35 + 0.6 * amount), w.mul(fibre, 0.3)), w.add(w.mul(pore, 0.18 + 0.3 * amount), w.mul(broad, 0.25)))
      return { color: w.mix(c[0]!, c[1]!, w.clamp(dark)), rough: w.add(w.mul(pore, 0.15), w.add(w.mul(fibre, 0.08), m.rough)) }
    },
  },
  cork: {
    name: 'Cork',
    picture: 'cork',
    colors: [['Second grain', '#a87a4c'], ['Dark grain', '#4a3222']],
    size: 4,
    sizeOf: 'The size of the grains',
    amount: ['Contrast', 0.5],
    detail: ['Dark grain', 0.4],
    share: (a) => [0.55 - 0.1 * a, 0.35, 0.1 + 0.1 * a],
    make: ({ w, p, c, amount, detail }) => {
      const q = w.bend(p, 0.3, 2)
      const g = w.grain(q)
      const n = w.near(q)
      const joint = w.not(w.rise(w.sub(w.part(n, 1), w.part(n, 0)), 0.01, 0.14))
      const body = w.mix(c[0]!, c[1]!, w.mul(w.part(g, 0), 0.3 + 0.7 * amount))
      const dark = w.rise(w.part(g, 1), 1 - 0.35 * detail - 0.01, 1 - 0.35 * detail)
      return { color: w.mix(w.mix(body, c[2]!, w.mul(joint, 0.55 * amount)), c[2]!, w.mul(dark, w.add(w.mul(w.cloud(w.at(p, 3), 2), 0.6), 0.7))) }
    },
  },
  rust: {
    name: 'Rust, patina',
    picture: 'steel-rusty',
    colors: [['Light rust', '#a4532a'], ['Dark rust', '#4a2a1c']],
    size: 30,
    sizeOf: 'The size of the patches',
    amount: ['How much', 0.5],
    detail: ['Ragged', 0.6],
    share: (a) => [1 - a, a * 0.6, a * 0.4],
    make: ({ w, p, c, amount, detail, m }) => {
      const f = w.cloud(p, 6, 0.4 + 0.3 * detail)
      const from = lerp(0.62, -0.75, amount)
      const patch = w.rise(f, from, from + 0.1)
      const near = w.rise(f, from - 0.3, from)
      const kind = w.rise(w.cloud(w.at(p, 2.6, [9, 4, 1]), 4, 0.6), -0.4, 0.45)
      return {
        color: w.mix(w.mix(c[0]!, c[1]!, w.mul(near, 0.3)), w.mix(c[1]!, c[2]!, kind), patch),
        rough: w.between(w.add(w.mul(near, 0.15), m.rough), 0.9, patch),
        metal: w.mul(w.not(patch), m.metal),
      }
    },
  },
  damascus: {
    name: 'Layers',
    picture: 'steel-damascus',
    colors: [['Second steel', '#5c5f63']],
    size: 26,
    sizeOf: 'The size of the waves',
    amount: ['Layers', 0.5],
    detail: ['Waves', 0.5],
    runs: 'up',
    share: () => [0.55, 0.45],
    make: ({ w, p, c, amount, detail, m }) => {
      const layer = w.add(w.mul(w.part(p, 1), lerp(5, 26, amount)), w.mul(w.cloud(w.at(p, 1.2), 3), lerp(1, 13, detail)))
      const t = w.mul(w.abs(w.sub(w.fract(layer), 0.5)), 2)
      const other = w.rise(t, 0.32, 0.6)
      return { color: w.mix(c[0]!, c[1]!, other), rough: w.add(w.mul(other, 0.16), m.rough) }
    },
  },
  spun: {
    name: 'Turned',
    picture: 'aluminium-turned',
    colors: [],
    size: 0.5,
    sizeOf: 'How far apart the lines are',
    amount: ['How deep', 0.4],
    runs: 'around',
    centred: true,
    share: () => [1],
    make: ({ w, mm, size, amount, toScene, m }) => {
      const flat = w.v('multiply', { in1: mm, in2: [1, 0, 1] })
      const far = w.f('sqrt', { in: w.add(w.f('dotproduct', { in1: flat, in2: flat }), 1e-6) })
      // The slope of regular grooves. Noise has slow waves in it, and from far away those look like the rings of wood.
      // Three waves that never fall together spread the light evenly, and the grooves are not all as deep
      const grooves = (x: Link, more: number): Link => {
        const wave = (how: number, strong: number): Link => w.mul(w.f('sin', { in: w.mul(x, (how * 2 * Math.PI) / size) }), strong)
        const each = w.noise(w.v('combine3', { in1: w.mul(x, 0.37 / size), in2: more, in3: 0.5 }))
        return w.mul(w.add(w.add(wave(1, 0.5), wave(1.618, 0.35)), wave(2.71, 0.25)), w.add(w.mul(each, 0.5), 1))
      }
      const n = w.v('normal', { space: 'world' })
      const up = toScene(w.v('constant', { value: [0, 1, 0] }))
      // In the very middle there is no way out, and nothing can't be made one long
      const out = toScene(w.v('divide', { in1: w.v('add', { in1: flat, in2: [1e-6, 0, 0] }), in2: far }))
      // Rings on the ends, and lines around the sides
      const end = w.rise(w.abs(w.f('dotproduct', { in1: n, in2: up })), 0.6, 0.9)
      const deep = 0.04 + 0.5 * amount
      const ends = w.v('multiply', { in1: out, in2: w.mul(w.mul(grooves(far, 0.5), end), deep) })
      const sides = w.v('multiply', { in1: up, in2: w.mul(w.mul(grooves(w.part(mm, 1), 3.5), w.not(end)), deep) })
      return { normal: w.v('normalize', { in: w.v('add', { in1: n, in2: w.v('add', { in1: ends, in2: sides }) }) }), rough: w.f('constant', { value: m.rough }) }
    },
  },
  flakes: {
    name: 'Flakes',
    picture: 'paint-flake-orange',
    colors: [['Flakes', '#d8dde2']],
    size: 0.35,
    sizeOf: 'The size of the flakes',
    amount: ['Sparkle', 0.5],
    detail: ['How many', 0.5],
    share: (a) => [0.75 - 0.2 * a, 0.25 + 0.2 * a],
    make: ({ w, p, c, amount, detail, m }) => {
      const q = w.v('rotate3d', { in: p, amount: 33, axis: [0.4, 0.8, 0.45] })
      const cell = (move: Vec3): Link => w.f('cellnoise3d', { position: w.v('add', { in1: q, in2: move }) })
      const lean = w.v('subtract', { in1: w.v('combine3', { in1: cell([0, 0, 0]), in2: cell([31, 0, 0]), in3: cell([0, 57, 0]) }), in2: [0.5, 0.5, 0.5] })
      const here = w.rise(cell([0, 0, 83]), 1 - detail, 1.0001 - detail)
      const n = w.v('normal', { space: 'world' })
      return {
        color: w.mix(c[0]!, c[1]!, w.mul(here, 0.25 + 0.6 * amount)),
        metal: w.between(m.metal, 1, here),
        rough: w.between(m.rough, 0.22, here),
        normal: w.v('normalize', { in: w.v('add', { in1: n, in2: w.v('multiply', { in1: lean, in2: w.mul(here, 0.15 + 0.75 * amount) }) }) }),
      }
    },
  },
  forged: {
    name: 'Forged carbon',
    picture: 'carbon-forged',
    colors: [['Light flakes', '#a4abb2']],
    size: 5,
    sizeOf: 'The size of the flakes',
    amount: ['Contrast', 0.55],
    detail: ['Fibres', 0.5],
    share: (a) => [0.75 - 0.1 * a, 0.25 + 0.1 * a],
    make: ({ w, p, c, amount, detail, m }) => {
      const q = w.bend(p, 0.25, 1.3)
      const layer = (turn: number, axis: Vec3, long: Vec3, move: Vec3): [Link, Link] => {
        const r = w.at(w.v('rotate3d', { in: q, amount: turn, axis }), long, move)
        return [w.grain(r), w.noise(w.at(r, [22, 22, 22]))]
      }
      const [a, fa] = layer(35, [0.7, 0.7, 0.14], [1, 0.3, 1], [0, 0, 0])
      const [b, fb] = layer(-52, [0.1, 0.7, 0.7], [0.32, 1, 1.2], [9, 4, 2])
      const top = w.rise(w.part(a, 2), 0.5, 0.505)
      const shade = w.between(w.part(a, 0), w.part(b, 0), top)
      const fibre = w.between(fa, fb, top)
      const light = w.clamp(w.add(w.mul(w.mul(shade, shade), 0.12 + 0.75 * amount), w.mul(w.mul(fibre, w.add(shade, 0.2)), 0.7 * detail)))
      return { color: w.mix(c[0]!, c[1]!, light), rough: w.add(w.mul(shade, 0.2), m.rough) }
    },
  },
  swirl: {
    name: 'Swirls',
    picture: 'plastic-marbled',
    colors: [['Second colour', '#2f6f8f'], ['Third colour', '#e9dfcf']],
    size: 45,
    sizeOf: 'The size of the swirls',
    amount: ['Second colour', 0.5],
    detail: ['How many', 0.4],
    share: (a) => [0.8 - 0.6 * a, 0.1 + 0.6 * a, 0.1],
    make: ({ w, p, c, amount, detail }) => {
      const q = w.bend(w.bend(p, 1.1, 1.1), 0.8, 1.8)
      const wave = w.add(w.mul(w.f('sin', { in: w.mul(w.noise(q), lerp(5, 26, detail)) }), 0.5), 0.5)
      const from = 1 - amount
      const second = w.rise(wave, from - 0.05, from + 0.05)
      const line = w.not(w.rise(w.abs(w.sub(wave, from)), 0.05, 0.11))
      return { color: w.mix(w.mix(c[0]!, c[1]!, second), c[2]!, line) }
    },
  },
  patches: {
    name: 'Patches',
    picture: 'plastic-tortoise',
    colors: [['Second colour', '#4f5a3a'], ['Third colour', '#7a6a49'], ['Fourth colour', '#23251f']],
    size: 40,
    sizeOf: 'The size of the patches',
    amount: ['Hard edges', 0.9],
    detail: ['Ragged', 0.4],
    share: () => [0.3, 0.28, 0.24, 0.18],
    make: ({ w, p, c, amount, detail }) => {
      const soft = lerp(0.45, 0.004, amount)
      const patch = (move: Vec3, from: number): Link => w.rise(w.cloud(w.at(p, 1, move), 4, 0.25 + 0.35 * detail), from - soft, from + soft)
      return { color: w.mix(w.mix(w.mix(c[0]!, c[1]!, patch([3, 1, 4], 0.02)), c[2]!, patch([15, 9, 2], 0.12)), c[3]!, patch([6, 23, 5], 0.2)) }
    },
  },
  gradient: {
    name: 'Fade',
    picture: 'paint-fade',
    colors: [['Second colour', '#e0703a']],
    size: 100,
    sizeOf: 'How long the change is',
    amount: ['Softness', 1],
    detail: ['Place', 0.5],
    runs: 'up',
    centred: true,
    share: () => [0.5, 0.5],
    make: ({ w, mm, size, c, amount, detail }) => {
      const t = w.add(w.mul(w.part(mm, 1), 1 / size), detail)
      return { color: w.mix(c[0]!, c[1]!, w.rise(t, 0.5 - 0.5 * amount, 0.5005 + 0.5 * amount)) }
    },
  },
  stripes: {
    name: 'Stripes',
    picture: 'plywood',
    colors: [['Stripes', '#1c1d1f']],
    size: 10,
    sizeOf: 'From one stripe to the next',
    amount: ['How wide', 0.5],
    runs: 'up',
    share: (a) => [1 - a, a],
    make: ({ w, p, c, amount }) => {
      const t = w.fract(w.part(p, 1))
      return { color: w.mix(c[0]!, c[1]!, w.mul(w.rise(t, 0, 0.012), w.not(w.rise(t, amount, amount + 0.012)))) }
    },
  },
  checks: {
    name: 'Checks',
    picture: 'plastic-checked',
    colors: [['Second colour', '#1c1d1f']],
    size: 12,
    sizeOf: 'The width of one square',
    share: () => [0.5, 0.5],
    make: ({ w, p, c }) => {
      const cell = w.v('floor', { in: p })
      const sum = w.f('dotproduct', { in1: cell, in2: [1, 1, 1] })
      return { color: w.mix(c[0]!, c[1]!, w.f('modulo', { in1: sum, in2: 2 })) }
    },
  },
  print: {
    name: '3D print',
    picture: 'plastic-printed',
    colors: [],
    size: 0.4,
    sizeOf: 'The height of one layer',
    amount: ['How deep', 0.5],
    detail: ['Uneven', 0.3],
    runs: 'up',
    share: () => [1],
    make: ({ w, p, c, amount, detail, toScene, m }) => {
      const wander = w.mul(w.noise(w.at(p, [0.05, 0.9, 0.05])), 0.7 * detail)
      const turn = w.mul(w.add(w.part(p, 1), wander), 2 * Math.PI)
      const n = w.v('normal', { space: 'world' })
      const up = toScene(w.v('constant', { value: [0, 1, 0] }))
      const steep = w.f('dotproduct', { in1: n, in2: up })
      const side = w.not(w.mul(steep, steep))
      const lean = w.mul(w.mul(w.f('cos', { in: turn }), side), 0.2 + 0.9 * amount)
      const groove = w.mul(w.rise(w.f('sin', { in: turn }), -1, -0.3), 0.3 * amount)
      return {
        color: w.shade(c[0]!, w.add(groove, 1 - 0.3 * amount)),
        normal: w.v('normalize', { in: w.v('add', { in1: n, in2: w.v('multiply', { in1: up, in2: lean }) }) }),
        rough: w.add(w.mul(w.noise(w.at(p, [0.2, 1, 0.2])), 0.1 * detail), m.rough),
      }
    },
  },
  pearl: {
    name: 'Pearl',
    picture: 'mother-of-pearl',
    colors: [['Second colour', '#c6dcd6'], ['Third colour', '#ead0d6']],
    size: 20,
    sizeOf: 'The size of the waves',
    amount: ['Colours', 0.5],
    detail: ['Waviness', 0.5],
    share: () => [0.5, 0.25, 0.25],
    make: ({ w, p, c, amount, detail, m }) => {
      const q = w.bend(p, lerp(0.2, 1.3, detail), 1.1, 3)
      const wave = w.noise(w.at(q, 1.6))
      const line = w.f('sin', { in: w.mul(w.noise(q), 34) })
      const other = w.noise(w.at(q, 1.9, [8, 2, 14]))
      return { color: w.shade(w.mix(w.mix(c[0]!, c[1]!, w.rise(wave, -0.1, 0.4)), c[2]!, w.rise(other, -0.05, 0.4)), w.add(w.mul(line, 0.05), 0.97)), film: w.add(w.add(w.mul(wave, 0.65 * amount), w.mul(line, 0.02)), 0.42), rough: w.add(w.mul(line, 0.03), m.rough + 0.03) }
    },
  },
  handled: {
    name: 'Smudges',
    picture: 'steel-handled',
    colors: [],
    size: 25,
    sizeOf: 'The size of the smudges',
    amount: ['How much', 0.5],
    detail: ['Wiped', 0.4],
    share: () => [1],
    make: ({ w, p, amount, detail, m }) => {
      const q = w.bend(p, 0.6, 1.3)
      const spot = w.rise(w.cloud(q, 4, 0.55), -0.05, 0.5)
      const wipe = w.rise(w.noise(w.at(q, [1.2, 22, 3], [5, 2, 8])), 0, 0.6)
      return { rough: w.add(w.mul(w.add(spot, w.mul(wipe, detail)), 0.05 + 0.4 * amount), m.rough) }
    },
  },
}

export const PATTERN_KINDS = Object.keys(PATTERNS) as PatternKind[]

/** A pattern as it is when somebody chooses it. */
export function newPattern(kind: PatternKind, more: Partial<Pattern> = {}): Pattern {
  const x = PATTERNS[kind]
  return { kind, colors: x.colors.map(([, c]) => c), size: x.size, amount: x.amount?.[1] ?? 0.5, detail: x.detail?.[1] ?? 0.5, seed: 1, axis: 'auto', ...more }
}

/** Far apart for every number, and never so far that the noise gets coarse. */
const place = (seed: number): Vec3 => [((seed * 37.17) % 61) + 0.37, ((seed * 53.71) % 67) + 0.61, ((seed * 71.93) % 59) + 0.23]

/** Where the pattern lies in a part. */
export interface Spot {
  /** The mm of one unit in the part's own space, for each direction. A GLB file counts in metres. */
  size: Vec3
  /** In mm from there, too. */
  middle: Vec3
  /** The direction that it runs along. */
  along: Vec3
  /** Two boards of a floor are never the same piece of wood. This is a number of the part's own. */
  piece: number
}
export const NOWHERE: Spot = { size: [1, 1, 1], middle: [0, 0, 0], along: [0, 1, 0], piece: 0 }

/** Whether every part needs a place of its own for this pattern. */
export const isPlaced = (x: Pattern): boolean => !!PATTERNS[x.kind].runs || !!PATTERNS[x.kind].centred

/** Whether every part is cut from another place of the material, as the boards of a floor are. */
export const isOwnPiece = (x: Pattern): boolean => PATTERNS[x.kind].runs === 'along'

const times = (a: Vec3, b: Vec3): Vec3 => [a[0] * b[0], a[1] * b[1], a[2] * b[2]]

/** Always the same number for the same part. */
const numberOf = (id: string): number => [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 7)

/** Finds the place in one part, from its box and from how it stands in the scene. */
export function spotIn(x: Pattern, box: Box, matrix: Mat4, part = ''): Spot {
  const { runs } = PATTERNS[x.kind]
  // Only whole thousandths, or two parts that were made the same way would not count as equal
  const size = sizeOf(matrix).map((s) => Number(s.toPrecision(5))) as Vec3
  if (!isPlaced(x)) return { ...NOWHERE, size }
  const piece = isOwnPiece(x) && part ? numberOf(part) : 0
  const middle = times(middleOf(box), size)
  const long = times(sub(box.max, box.min), size)
  if (x.axis === 'auto' && (runs === 'along' || runs === 'around')) {
    // Along the longest side. Or around the axis that has two sides of the same length beside it
    const other = (i: number): number => Math.abs(Math.log((long[(i + 1) % 3]! + 1e-6) / (long[(i + 2) % 3]! + 1e-6)))
    const best = [0, 1, 2].reduce((a, i) => ((runs === 'along' ? long[i]! > long[a]! * 1.001 : other(i) < other(a) - 0.01) ? i : a), 1)
    return { size, middle, along: [best === 0 ? 1 : 0, best === 1 ? 1 : 0, best === 2 ? 1 : 0], piece }
  }
  const scene: Vec3 = x.axis === 'x' ? [1, 0, 0] : x.axis === 'z' ? [0, 0, 1] : [0, 1, 0]
  return { size, middle, along: normalize(times(transformDirection(invert(matrix), scene), size)), piece }
}

/** Writes down how a material with a pattern is calculated. */
export function patternNet(m: Pick<Material, 'color' | 'rough' | 'metal' | 'clear'>, x: Pattern, { size, middle, along, piece }: Spot = NOWHERE): Net {
  const info = PATTERNS[x.kind]
  const w = new Writer()
  const c = [m.color, ...info.colors.map(([, first], i) => x.colors[i] ?? first)].map(linear) as Vec3[]
  // The direction becomes y. It is turned with numbers, so that another direction needs no other network. MaterialX turns
  // the other way round than the right hand does
  const amount = (Math.acos(Math.min(1, Math.max(-1, along[1]))) * 180) / Math.PI
  const across: Vec3 = [-along[2], 0, along[0]]
  const axis: Vec3 = Math.hypot(...across) > 1e-6 ? normalize(across) : [1, 0, 0]
  const here = w.v('multiply', { in1: w.v('position', {}), in2: size })
  const from = info.centred || info.runs ? w.v('subtract', { in1: here, in2: middle }) : here
  const mm = info.runs ? w.v('rotate3d', { in: from, amount: -amount, axis }) : from
  const seed = x.seed + piece
  const p = w.at(mm, 1 / x.size, place(seed))
  // A direction in mm. The renderer wants it in the part's own space, and stretches it as the part is stretched
  const mms = size.map((s) => s || 1) as Vec3
  const toScene = (v: Link): Link => w.v('normalize', { in: w.v('transformvector', { in: w.v('divide', { in1: w.v('rotate3d', { in: v, amount, axis }), in2: mms }), fromspace: 'object', tospace: 'world' }) })
  const made = info.make({ w, p, mm, c, amount: x.amount, detail: x.detail, size: x.size, seed, m, toScene })
  const share = info.share(x.amount)
  const all = share.reduce((a, b) => a + b, 0)
  const mean = [0, 1, 2].map((k) => c.reduce((sum, v, i) => sum + v[k]! * (share[i] ?? 0), 0) / all) as Vec3
  const ends: Net['ends'] = {}
  if (made.color) ends[m.clear > 0 ? 'transmissionColor' : 'baseColor'] = made.color
  if (made.metal) ends.baseMetalness = w.clamp(made.metal)
  if (made.rough) ends.specularRoughness = w.f('clamp', { in: made.rough, low: 0.01, high: 1 })
  if (made.film) ends.thinFilmThickness = made.film
  if (made.normal) ends.normal = made.normal
  return { steps: w.steps, ends, mean }
}

/** Makes sure that a pattern from a file has every value, and only values that make sense. */
export function cleanPattern(raw: unknown): Pattern | undefined {
  const r = (raw ?? {}) as Record<string, unknown>
  if (!PATTERN_KINDS.includes(r.kind as PatternKind)) return undefined
  const out = newPattern(r.kind as PatternKind)
  if (Array.isArray(r.colors)) out.colors = out.colors.map((c, i) => (/^#[0-9a-f]{6}$/i.test(String((r.colors as unknown[])[i])) ? String((r.colors as unknown[])[i]).toLowerCase() : c))
  const number = (v: unknown, low: number, high: number, normal: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : normal)
  out.size = number(r.size, 0.05, 5000, out.size)
  out.amount = number(r.amount, 0, 1, out.amount)
  out.detail = number(r.detail, 0, 1, out.detail)
  out.seed = Math.round(number(r.seed, 0, 9999, out.seed))
  if (r.axis === 'x' || r.axis === 'y' || r.axis === 'z') out.axis = r.axis
  return out
}
