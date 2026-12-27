import { hex } from './color.ts'
import { newId } from './id.ts'
import type { Material, Skin } from './types.ts'

export const PLAIN: Omit<Material, 'id' | 'name' | 'family'> = {
  color: '#c8c8c8',
  metal: 0,
  rough: 0.4,
  ior: 1.5,
  coat: 0,
  coatRough: 0.03,
  clear: 0,
  depth: 0,
  dispersion: 0,
  soft: 0,
  softDepth: 1,
  fuzz: 0,
  fuzzColor: '#ffffff',
  film: 0,
  glow: 0,
  edge: 0,
  finish: 'none',
  finishSize: 20,
  finishDepth: 0.5,
  finishAngle: 0,
  mapping: 'box',
}

type Values = Partial<typeof PLAIN>
export interface Preset extends Values {
  id: string
  name: string
  family: string
}

/** What people reach for most, as different as can be. They come right after one's own when all materials are shown. */
const OFTEN = ['oak-natural', 'walnut', 'ash', 'aluminium-brushed', 'steel-satin', 'chrome', 'anodised-graphite', 'rubber-black', 'anodised-orange', 'copper', 'glass-clear', 'ceramic-matt', 'leather-tan', 'plastic-white', 'plastic-black']
export const oftenFirst = (list: Preset[]): Preset[] => {
  const place = (m: Preset): number => (m.family === 'Mine' ? -1 : OFTEN.includes(m.id) ? OFTEN.indexOf(m.id) : OFTEN.length)
  return [...list].sort((a, b) => place(a) - place(b))
}

export const FAMILIES = ['Metal', 'Plastic', 'Paint', 'Rubber', 'Glass', 'Leather and cloth', 'Wood and paper', 'Stone and ceramic', 'Light'] as const

// The reflections of bare metals, the colours of clear plastics and the refraction of glass, amber and plastics are
// measured values from the Physically Based Database (https://physicallybased.info), which is in the public domain (CC0).
// Finishes, paints and cloth are ours, made by eye.
const ALUMINIUM = hex([0.916, 0.923, 0.924])
const STEEL = hex([0.669, 0.639, 0.598])
const BRASS = hex([0.91, 0.778, 0.423])
const COPPER = hex([0.932, 0.623, 0.522])
const TITANIUM = hex([0.441, 0.4, 0.361])
const CHROMIUM = hex([0.654, 0.685, 0.701])
const GOLD = hex([1, 0.773, 0.307])
const SILVER = hex([0.991, 0.985, 0.974])

const metal = (id: string, name: string, color: string, rough: number, more: Values = {}): Preset => ({ id, name, family: 'Metal', color, metal: 1, rough, edge: 0.15, ...more })
const anodised = (id: string, name: string, color: string): Preset => metal(id, name, color, 0.32, { finish: 'blasted', finishSize: 6, finishDepth: 0.35 })
const plastic = (id: string, name: string, color: string, rough: number, more: Values = {}): Preset => ({ id, name, family: 'Plastic', color, rough, edge: 0.2, ...more })
const paint = (id: string, name: string, color: string, more: Values = {}): Preset => ({ id, name, family: 'Paint', color, rough: 0.35, edge: 0.25, ...more })
const powder = (id: string, name: string, color: string): Preset => paint(id, name, color, { rough: 0.5, finish: 'grain', finishSize: 9, finishDepth: 0.4 })
const rubber = (id: string, name: string, color: string, rough: number, more: Values = {}): Preset => ({ id, name, family: 'Rubber', color, rough, edge: 0.3, fuzz: 0.12, ...more })
const glass = (id: string, name: string, color: string, more: Values = {}): Preset => ({ id, name, family: 'Glass', color, rough: 0, ior: 1.52, clear: 1, depth: 4, ...more })
const soft = (id: string, name: string, color: string, more: Values = {}): Preset => ({ id, name, family: 'Leather and cloth', color, rough: 0.6, ...more })
const wood = (id: string, name: string, color: string, more: Values = {}): Preset => ({ id, name, family: 'Wood and paper', color, rough: 0.45, finish: 'wood', finishSize: 90, finishDepth: 0.5, edge: 0.3, ...more })
const stone = (id: string, name: string, color: string, rough: number, more: Values = {}): Preset => ({ id, name, family: 'Stone and ceramic', color, rough, edge: 0.3, ...more })

export const PRESETS: Preset[] = [
  metal('aluminium-blasted', 'Aluminium, blasted', ALUMINIUM, 0.36, { finish: 'blasted', finishSize: 6, finishDepth: 0.4 }),
  metal('aluminium-brushed', 'Aluminium, brushed', ALUMINIUM, 0.28, { finish: 'brushed', finishSize: 40 }),
  metal('aluminium-polished', 'Aluminium, polished', ALUMINIUM, 0.05),
  anodised('anodised-graphite', 'Anodised graphite', '#4b4d50'),
  anodised('anodised-black', 'Anodised black', '#2a2b2d'),
  anodised('anodised-blue', 'Anodised blue', '#4d86bd'),
  anodised('anodised-green', 'Anodised green', '#7c9a80'),
  anodised('anodised-orange', 'Anodised orange', '#e0703a'),
  anodised('anodised-rose', 'Anodised rose', '#d9a7a0'),
  metal('steel-brushed', 'Steel, brushed', STEEL, 0.3, { finish: 'brushed', finishSize: 36, finishDepth: 0.65 }),
  metal('steel-satin', 'Steel, satin', STEEL, 0.3),
  metal('steel-polished', 'Steel, polished', STEEL, 0.06),
  metal('steel-blued', 'Steel, heat-blued', '#8d8f98', 0.14, { film: 230 }),
  metal('chrome', 'Chrome', CHROMIUM, 0.01),
  metal('titanium', 'Titanium', TITANIUM, 0.34, { finish: 'blasted', finishSize: 5, finishDepth: 0.3 }),
  metal('brass', 'Brass, satin', BRASS, 0.22, { finish: 'brushed', finishSize: 34, finishDepth: 0.35 }),
  metal('brass-polished', 'Brass, polished', BRASS, 0.05),
  metal('copper', 'Copper', COPPER, 0.18),
  metal('gold', 'Gold', GOLD, 0.08),
  metal('silver', 'Silver', SILVER, 0.08),
  metal('metal-hammered', 'Copper, hammered', COPPER, 0.16, { finish: 'hammered', finishSize: 16, finishDepth: 0.6 }),

  // Light that goes into white plastic is hardly seen at the size of a product, and the picture took four times as long with it
  plastic('plastic-white', 'White, matt', '#eceae6', 0.42, { finish: 'grain', finishSize: 5, finishDepth: 0.18 }),
  plastic('plastic-grey', 'Grey, matt', '#8b8d8f', 0.45, { finish: 'grain', finishSize: 5, finishDepth: 0.22 }),
  plastic('plastic-black', 'Black, matt', '#1c1d1f', 0.45, { finish: 'grain', finishSize: 5, finishDepth: 0.25 }),
  plastic('plastic-black-gloss', 'Black, gloss', '#121315', 0.04),
  plastic('plastic-white-gloss', 'White, gloss', '#f1f0ed', 0.05),
  plastic('plastic-red', 'Red, gloss', '#b3201d', 0.08),
  plastic('plastic-yellow', 'Yellow, satin', '#e5b11c', 0.26),
  plastic('plastic-sage', 'Sage, matt', '#9aa68f', 0.48, { finish: 'grain', finishSize: 5, finishDepth: 0.2 }),
  plastic('plastic-textured', 'Black, moulded texture', '#232427', 0.5, { finish: 'grain', finishSize: 14, finishDepth: 0.7 }),
  plastic('carbon', 'Carbon fibre', '#26282b', 0.32, { finish: 'carbon', finishSize: 12, coat: 1, coatRough: 0.02 }),

  paint('paint-car-red', 'Car paint, red', '#9d1414', { metal: 0.55, rough: 0.34, coat: 1, coatRough: 0.01 }),
  paint('paint-car-silver', 'Car paint, silver', '#a9adb1', { metal: 0.8, rough: 0.36, coat: 1, coatRough: 0.01 }),
  paint('paint-car-green', 'Car paint, green', '#183d2f', { metal: 0.45, rough: 0.35, coat: 1, coatRough: 0.01 }),
  paint('paint-pearl', 'Pearl', '#ece6de', { metal: 0.2, rough: 0.3, coat: 1, coatRough: 0.02, film: 380 }),
  powder('powder-white', 'Powder coat, white', '#e6e5e1'),
  powder('powder-black', 'Powder coat, black', '#1e1f20'),
  powder('powder-clay', 'Powder coat, clay', '#b0644a'),
  powder('powder-blue', 'Powder coat, blue', '#3d5a78'),

  rubber('rubber-black', 'Black rubber', '#1a1a1b', 0.62),
  rubber('soft-touch', 'Soft touch, black', '#222325', 0.72, { fuzz: 0.35, fuzzColor: '#6e7074' }),
  rubber('silicone-white', 'Silicone, white', '#e9e6e0', 0.5, { soft: 0.6, softDepth: 2.5 }),
  rubber('silicone-coral', 'Silicone, coral', '#e07a66', 0.5, { soft: 0.6, softDepth: 2 }),

  glass('glass-clear', 'Clear glass', hex([0.984, 0.995, 0.995])),
  glass('glass-frosted', 'Frosted glass', hex([0.97, 0.99, 0.985]), { rough: 0.42 }),
  glass('glass-smoke', 'Smoked glass', '#5e6063', { depth: 3 }),
  glass('glass-green', 'Bottle glass', '#4d8b62', { depth: 5 }),
  glass('glass-amber', 'Amber glass', hex([0.83, 0.288, 0.036]), { depth: 4, ior: 1.5 }),
  glass('acrylic', 'Clear acrylic', '#fbfbfa', { ior: 1.4905, depth: 20 }),
  glass('acrylic-orange', 'Orange acrylic', '#ff7a2a', { ior: 1.4905, depth: 3 }),
  glass('crystal', 'Cut crystal', '#ffffff', { ior: 1.7, dispersion: 0.6 }),
  glass('water', 'Water', hex([0.969, 0.996, 0.997]), { ior: 1.3325, depth: 60 }),

  soft('leather-tan', 'Leather, tan', '#9a5b30', { rough: 0.48, finish: 'leather', finishSize: 26, finishDepth: 0.55, coat: 0.15, coatRough: 0.4 }),
  soft('leather-brown', 'Leather, brown', '#4a2a1a', { rough: 0.45, finish: 'leather', finishSize: 26, finishDepth: 0.55, coat: 0.2, coatRough: 0.35 }),
  soft('leather-black', 'Leather, black', '#1d1b1a', { rough: 0.42, finish: 'leather', finishSize: 26, finishDepth: 0.55, coat: 0.2, coatRough: 0.35 }),
  soft('cloth-grey', 'Woven cloth, grey', '#75777a', { rough: 0.85, finish: 'weave', finishSize: 9, finishDepth: 0.8, fuzz: 0.5, fuzzColor: '#b8babd' }),
  soft('cloth-oat', 'Woven cloth, oat', '#c5b79f', { rough: 0.85, finish: 'weave', finishSize: 9, finishDepth: 0.8, fuzz: 0.5, fuzzColor: '#efe6d6' }),
  soft('knit-green', 'Knit, green', '#4d5f49', { rough: 0.9, finish: 'knit', finishSize: 14, finishDepth: 0.9, fuzz: 0.7, fuzzColor: '#9fb096' }),
  soft('velvet', 'Velvet, plum', '#3c1730', { rough: 0.9, fuzz: 1, fuzzColor: '#a5648f' }),

  wood('oak-natural', 'Oak, natural', '#d3a976'),
  wood('oak', 'Oak, oiled', '#b98d5b'),
  wood('walnut', 'Walnut, oiled', '#6a4530'),
  wood('ash', 'Ash', '#dcc09a'),
  wood('beech', 'Beech, lacquered', '#cfa577', { coat: 0.8, coatRough: 0.08, rough: 0.35 }),
  wood('ebony', 'Black ash', '#2b2624', { finishDepth: 0.8 }),
  wood('paper-white', 'White paper', hex([0.794, 0.82, 0.84]), { finish: 'none', rough: 0.85, edge: 0 }),
  wood('card-kraft', 'Brown card', hex([0.351, 0.208, 0.11]), { finish: 'grain', finishSize: 12, finishDepth: 0.25, rough: 0.85, edge: 0 }),

  stone('porcelain', 'Porcelain', hex([0.745, 0.745, 0.723]), 0.06, { soft: 0.3, softDepth: 1.5 }),
  stone('ceramic-matt', 'Matt glaze', '#d8cfc0', 0.42, { coat: 0.25, coatRough: 0.3, finish: 'grain', finishSize: 60, finishDepth: 0.06 }),
  stone('terracotta', 'Terracotta', hex([0.555, 0.212, 0.11]), 0.95, { finish: 'pores', finishSize: 60, finishDepth: 0.3 }),
  stone('concrete', 'Concrete', '#a3a29e', 0.85, { finish: 'pores', finishSize: 110, finishDepth: 0.5 }),
  stone('black-stone', 'Black stone, polished', '#141416', 0.08),

  { id: 'glow-white', name: 'White light', family: 'Light', color: '#ffffff', rough: 0.5, glow: 6 },
  { id: 'glow-warm', name: 'Warm light', family: 'Light', color: '#ffc98a', rough: 0.5, glow: 6 },
  { id: 'glow-red', name: 'Red light', family: 'Light', color: '#ff3a24', rough: 0.5, glow: 6 },
  { id: 'glow-green', name: 'Green light', family: 'Light', color: '#58ff7c', rough: 0.5, glow: 5 },
]

const byId = new Map(PRESETS.map((p) => [p.id, p]))

export function preset(id: string): Preset {
  const found = byId.get(id)
  if (!found) throw new Error(`There is no material called ${id}`)
  return found
}

/** A material of the project's own, made from a preset. */
export function fromPreset(p: Preset): Material {
  return { ...PLAIN, ...p, id: newId('m') }
}

/** A plain material in the colour that the CAD program gave a part. */
export function fromColor(color: string): Material {
  return { ...PLAIN, id: newId('m'), name: 'From the file', family: 'Plastic', color, edge: 0.15 }
}

const LIMITS: Partial<Record<keyof Material, [number, number]>> = {
  metal: [0, 1],
  rough: [0, 1],
  ior: [1, 3],
  coat: [0, 1],
  coatRough: [0, 1],
  clear: [0, 1],
  depth: [0, 1000],
  dispersion: [0, 1],
  soft: [0, 1],
  softDepth: [0.01, 100],
  fuzz: [0, 1],
  film: [0, 2000],
  glow: [0, 1000],
  edge: [0, 20],
  finishSize: [0.1, 5000],
  finishDepth: [0, 1],
  finishAngle: [-360, 360],
}

/** Makes sure that a material from a file has every value, and only values that make sense. */
export function cleanMaterial(raw: unknown): Material {
  const r = (raw ?? {}) as Record<string, unknown>
  const out: Record<string, unknown> = { ...PLAIN, id: '', name: 'Material', family: 'Plastic' }
  for (const [key, normal] of Object.entries(out)) {
    const value = r[key]
    if (typeof value !== typeof normal) continue
    if (typeof value === 'number') {
      const [lo, hi] = LIMITS[key as keyof Material] ?? [-Infinity, Infinity]
      if (Number.isFinite(value)) out[key] = Math.min(hi, Math.max(lo, value))
    } else if (key === 'color' || key === 'fuzzColor') {
      if (/^#[0-9a-f]{6}$/i.test(value as string)) out[key] = (value as string).toLowerCase()
    } else out[key] = value
  }
  if (typeof r.image === 'string') out.image = r.image
  if (r.skin && typeof r.skin === 'object') out.skin = cleanSkin(r.skin as Record<string, unknown>)
  else if (out.finish === 'skin') out.finish = 'none'
  if (!FINISHES.includes(out.finish as (typeof FINISHES)[number])) out.finish = 'none'
  if (out.mapping !== 'uv') out.mapping = 'box'
  if (!out.id) out.id = newId('m')
  return out as unknown as Material
}

export const FINISHES = ['none', 'brushed', 'blasted', 'grain', 'leather', 'weave', 'knit', 'carbon', 'hammered', 'pores', 'wood', 'image', 'skin'] as const

export const SKIN_PICTURES = ['color', 'rough', 'metal', 'relief', 'glow'] as const

function cleanSkin(r: Record<string, unknown>): Skin {
  const out: Skin = { bottomUp: r.bottomUp === true }
  for (const k of SKIN_PICTURES) if (typeof r[k] === 'string') out[k] = r[k]
  if (r.holes === true) out.holes = true
  for (const k of ['scale', 'offset'] as const) {
    const v = r[k]
    if (Array.isArray(v) && v.length === 2 && v.every((x) => Number.isFinite(x))) out[k] = v as [number, number]
  }
  return out
}
