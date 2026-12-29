import { hex } from './color.ts'
import { newId } from './id.ts'
import { cleanPattern, newPattern } from './pattern.ts'
import { SCANNED } from './scanned.ts'
import { isScan, SCANS } from './scans.ts'
import type { ScanId } from './scans.ts'
import { hasGrain, hasSolidGrain } from './turn.ts'
import type { Material, Pattern, Skin } from './types.ts'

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
  follows: false,
  raised: false,
  marks: 0,
  mapping: 'box',
}

type Values = Partial<typeof PLAIN>
export interface Preset extends Values {
  id: string
  name: string
  family: string
  pattern?: Pattern
  scan?: string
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

/** A photographed material, with the colour and the roughness that were measured. */
const scan = (id: string, family: string, which: ScanId, more: Values & { name?: string } = {}): Preset => ({ id, name: SCANS[which].name, family, color: SCANNED[which]?.color ?? '#808080', rough: SCANNED[which]?.rough ?? 0.6, finish: 'scan', scan: which, finishSize: SCANS[which].size, ...more })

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
  metal('aluminium-turned', 'Aluminium, turned', ALUMINIUM, 0.2, { pattern: newPattern('spun') }),
  metal('aluminium-knurled', 'Aluminium, knurled', ALUMINIUM, 0.26, { finish: 'knurl', finishSize: 12, finishDepth: 0.75 }),
  anodised('anodised-red', 'Anodised red', '#a8322f'),
  anodised('anodised-gold', 'Anodised gold', '#d2ae6d'),
  anodised('anodised-violet', 'Anodised violet', '#76629f'),
  metal('steel-turned', 'Steel, turned', STEEL, 0.16, { pattern: newPattern('spun', { size: 0.8, amount: 0.55 }) }),
  metal('steel-scratched', 'Steel, scratched', STEEL, 0.2, { finish: 'scratched', finishSize: 60, finishDepth: 0.6 }),
  metal('steel-handled', 'Steel, with smudges', STEEL, 0.1, { pattern: newPattern('handled') }),
  metal('steel-damascus', 'Damascus steel', '#b4b3ae', 0.24, { pattern: newPattern('damascus') }),
  metal('steel-galvanised', 'Steel, galvanised', '#c1c6c9', 0.4, { finish: 'grain', finishSize: 7, finishDepth: 0.12, pattern: newPattern('granite', { colors: ['#b8bec2', '#c7cbce', '#b5bbbf'], size: 9, amount: 0.16, detail: 0.35 }) }),
  metal('steel-tread', 'Steel, diamond plate', '#b3b5b5', 0.3, { finish: 'tread', finishSize: 34, finishDepth: 0.8 }),
  metal('steel-perforated', 'Steel, perforated', STEEL, 0.28, { finish: 'perforated', finishSize: 24, finishDepth: 0.5 }),
  metal('steel-mesh', 'Steel honeycomb', '#4a4c4f', 0.34, { finish: 'honeycomb', finishSize: 26, finishDepth: 0.5 }),
  metal('steel-rusty', 'Steel, rusty', STEEL, 0.32, { pattern: newPattern('rust', { amount: 0.55 }) }),
  metal('iron-cast', 'Cast iron', '#5a5958', 0.5, { finish: 'grain', finishSize: 11, finishDepth: 0.45 }),
  metal('iron-old', 'Old iron', '#6b655f', 0.5, { finish: 'grain', finishSize: 12, finishDepth: 0.4, pattern: newPattern('rust', { amount: 0.8, size: 26, seed: 7 }) }),
  metal('gunmetal', 'Gunmetal', '#53565c', 0.26),
  metal('nickel', 'Nickel, satin', hex([0.66, 0.609, 0.526]), 0.24),
  metal('titanium-flamed', 'Titanium, flamed', TITANIUM, 0.2, { pattern: newPattern('pearl', { colors: ['#8f7f9c', '#b39a86'], size: 70, amount: 0.7 }) }),
  metal('brass-turned', 'Brass, turned', BRASS, 0.14, { pattern: newPattern('spun') }),
  metal('brass-aged', 'Brass, aged', '#c2a05a', 0.3, { pattern: newPattern('rust', { colors: ['#7a5a2c', '#4b3a22'], amount: 0.4, size: 24, detail: 0.4 }) }),
  metal('bronze', 'Bronze', '#a5754b', 0.26),
  metal('copper-patina', 'Copper, green patina', COPPER, 0.28, { pattern: newPattern('rust', { colors: ['#5fa08d', '#3c6f66'], amount: 0.62, size: 34, seed: 3 }) }),
  metal('gold-rose', 'Rose gold', '#e9b6a2', 0.1),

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
  plastic('carbon-matt', 'Carbon fibre, matt', '#292b2e', 0.42, { finish: 'carbon', finishSize: 12 }),
  plastic('carbon-forged', 'Forged carbon', '#141517', 0.34, { coat: 1, coatRough: 0.02, pattern: newPattern('forged') }),
  plastic('plastic-navy', 'Navy, matt', '#26324a', 0.46, { finish: 'grain', finishSize: 5, finishDepth: 0.2 }),
  plastic('plastic-mint', 'Mint, satin', '#a9d3c0', 0.3),
  plastic('plastic-orange', 'Orange, satin', '#e8622a', 0.28),
  plastic('plastic-speckled', 'Speckled, light', '#e3dfd6', 0.42, { pattern: newPattern('speckle', { size: 3.4, amount: 0.3 }) }),
  plastic('plastic-recycled', 'Recycled flakes', '#e9e6de', 0.34, { pattern: newPattern('terrazzo', { colors: ['#2f6fa3', '#e0703a', '#2f7a57'], size: 7, amount: 0.62, detail: 0.7 }) }),
  plastic('plastic-recycled-dark', 'Recycled flakes, dark', '#2a2c2f', 0.36, { pattern: newPattern('terrazzo', { colors: ['#d9d6cf', '#7d8790', '#d7a33a'], size: 6, amount: 0.45, detail: 0.6, seed: 5 }) }),
  plastic('plastic-tortoise', 'Tortoiseshell', '#b0692a', 0.06, { pattern: newPattern('patches', { colors: ['#6d3512', '#d79a48', '#1d0f08'], size: 16, amount: 0.62, detail: 0.35, seed: 4 }) }),
  plastic('plastic-marbled', 'Marbled acetate', '#e9e2d4', 0.06, { pattern: newPattern('swirl', { colors: ['#39424c', '#b9a78a'], size: 24, amount: 0.42 }) }),
  plastic('plastic-checked', 'Checked, black and white', '#ecebe7', 0.2, { pattern: newPattern('checks') }),
  plastic('plastic-printed', '3D print, white', '#e8e6e1', 0.42, { pattern: newPattern('print') }),
  plastic('plastic-printed-orange', '3D print, orange', '#ea5f1d', 0.36, { pattern: newPattern('print') }),
  plastic('plastic-printed-black', '3D print, black', '#232427', 0.4, { pattern: newPattern('print') }),

  paint('paint-car-red', 'Car paint, red', '#9d1414', { metal: 0.55, rough: 0.34, coat: 1, coatRough: 0.01 }),
  paint('paint-car-silver', 'Car paint, silver', '#a9adb1', { metal: 0.8, rough: 0.36, coat: 1, coatRough: 0.01 }),
  paint('paint-car-green', 'Car paint, green', '#183d2f', { metal: 0.45, rough: 0.35, coat: 1, coatRough: 0.01 }),
  paint('paint-pearl', 'Pearl', '#ece6de', { metal: 0.2, rough: 0.3, coat: 1, coatRough: 0.02, film: 380 }),
  paint('paint-car-black', 'Car paint, black', '#0c0d0f', { metal: 0.3, rough: 0.3, coat: 1, coatRough: 0.01 }),
  paint('paint-car-blue', 'Car paint, blue flakes', '#12357d', { metal: 0.5, rough: 0.34, coat: 1, coatRough: 0.01, pattern: newPattern('flakes', { colors: ['#6fa8ff'] }) }),
  paint('paint-flake-orange', 'Metal flake, orange', '#b8390c', { metal: 0.6, rough: 0.32, coat: 1, coatRough: 0.01, pattern: newPattern('flakes', { colors: ['#ffc27a'], size: 0.5, amount: 0.75, detail: 0.6 }) }),
  paint('paint-flake-silver', 'Metal flake, silver', '#6d7277', { metal: 0.7, rough: 0.32, coat: 1, coatRough: 0.01, pattern: newPattern('flakes', { size: 0.5, amount: 0.7, detail: 0.6 }) }),
  paint('paint-fade', 'Fade, pink to orange', '#d5487b', { rough: 0.3, coat: 1, coatRough: 0.03, pattern: newPattern('gradient', { colors: ['#f39a3d'], size: 40 }) }),
  paint('paint-hammered', 'Hammered paint, grey', '#6e747a', { metal: 0.4, rough: 0.3, coat: 0.6, coatRough: 0.08, finish: 'ripple', finishSize: 34, finishDepth: 0.4 }),
  paint('paint-camouflage', 'Camouflage', '#8a8c70', { rough: 0.6, pattern: newPattern('patches', { size: 26 }) }),
  powder('powder-white', 'Powder coat, white', '#e6e5e1'),
  powder('powder-black', 'Powder coat, black', '#1e1f20'),
  powder('powder-clay', 'Powder coat, clay', '#b0644a'),
  powder('powder-blue', 'Powder coat, blue', '#3d5a78'),
  powder('powder-green', 'Powder coat, green', '#4d6653'),
  powder('powder-yellow', 'Powder coat, yellow', '#dfaa2f'),

  rubber('rubber-black', 'Black rubber', '#1a1a1b', 0.62),
  rubber('soft-touch', 'Soft touch, black', '#222325', 0.72, { fuzz: 0.35, fuzzColor: '#6e7074' }),
  rubber('silicone-white', 'Silicone, white', '#e9e6e0', 0.5, { soft: 0.6, softDepth: 2.5 }),
  rubber('silicone-coral', 'Silicone, coral', '#e07a66', 0.5, { soft: 0.6, softDepth: 2 }),
  rubber('silicone-sage', 'Silicone, sage', '#96a68e', 0.5, { soft: 0.6, softDepth: 2 }),
  rubber('rubber-ribbed', 'Rubber, ribbed', '#1d1d1f', 0.6, { finish: 'ribs', finishSize: 24, finishDepth: 0.6 }),
  rubber('rubber-grip', 'Rubber grip', '#202022', 0.64, { finish: 'knurl', finishSize: 18, finishDepth: 0.6 }),
  rubber('rubber-floor', 'Rubber, speckled', '#2b2c2f', 0.7, { pattern: newPattern('speckle', { colors: ['#8f979e', '#c9763d'], size: 4, amount: 0.5 }) }),

  glass('glass-clear', 'Clear glass', hex([0.984, 0.995, 0.995])),
  glass('glass-frosted', 'Frosted glass', hex([0.97, 0.99, 0.985]), { rough: 0.42 }),
  glass('glass-smoke', 'Smoked glass', '#5e6063', { depth: 3 }),
  glass('glass-green', 'Bottle glass', '#4d8b62', { depth: 5 }),
  glass('glass-amber', 'Amber glass', hex([0.83, 0.288, 0.036]), { depth: 4, ior: 1.5 }),
  glass('glass-blue', 'Blue glass', '#6fa3c8', { depth: 4 }),
  glass('glass-rose', 'Rose glass', '#e3a7a2', { depth: 5 }),
  glass('glass-ribbed', 'Ribbed glass', hex([0.975, 0.992, 0.988]), { finish: 'ribs', finishSize: 30, finishDepth: 0.4 }),
  glass('glass-rippled', 'Rippled glass', hex([0.975, 0.992, 0.988]), { finish: 'ripple', finishSize: 40, finishDepth: 0.5 }),
  glass('glass-fade', 'Glass, fading to smoke', '#f4f7f7', { depth: 0, pattern: newPattern('gradient', { colors: ['#8a9299'], size: 40 }) }),
  glass('acrylic', 'Clear acrylic', '#fbfbfa', { ior: 1.4905, depth: 20 }),
  glass('acrylic-orange', 'Orange acrylic', '#ff7a2a', { ior: 1.4905, depth: 3 }),
  glass('crystal', 'Cut crystal', '#ffffff', { ior: 1.7, dispersion: 0.6 }),
  glass('water', 'Water', hex([0.969, 0.996, 0.997]), { ior: 1.3325, depth: 60 }),

  scan('leather-fine', 'Leather and cloth', 'leather', { name: 'Leather, fine grain, tan', color: '#a0683c', rough: 0.5 }),
  scan('leather-fine-black', 'Leather and cloth', 'leather', { name: 'Leather, fine grain, black', color: '#262322', rough: 0.46 }),
  scan('leather-fine-cream', 'Leather and cloth', 'leather', { name: 'Leather, fine grain, cream', color: '#d9cdb8' }),
  scan('leather-worn', 'Leather and cloth', 'leather-worn'),
  scan('leather-pebbled', 'Leather and cloth', 'leather-pebbled'),
  scan('linen-rough', 'Leather and cloth', 'linen', { name: 'Rough linen, natural', color: '#cdbfa6', fuzz: 0.25, fuzzColor: '#f1e8d8' }),
  scan('linen-rough-blue', 'Leather and cloth', 'linen', { name: 'Rough linen, blue', fuzz: 0.25, fuzzColor: '#cbd8e8' }),
  scan('tweed', 'Leather and cloth', 'tweed', { fuzz: 0.3, fuzzColor: '#e8e3da' }),
  scan('teddy', 'Leather and cloth', 'teddy', { fuzz: 0.5, fuzzColor: '#fbf0e2' }),
  scan('herringbone', 'Leather and cloth', 'herringbone', { fuzz: 0.35, fuzzColor: '#cfcac2' }),
  scan('melange', 'Leather and cloth', 'melange', { fuzz: 0.3, fuzzColor: '#e4e1dc' }),
  scan('velour', 'Leather and cloth', 'velvet', { fuzz: 0.7, fuzzColor: '#e58a9c' }),
  scan('corduroy-ribbed', 'Leather and cloth', 'corduroy', { fuzz: 0.4, fuzzColor: '#c9cfbd' }),
  scan('denim-dark', 'Leather and cloth', 'denim', { fuzz: 0.15, fuzzColor: '#8fa0bb' }),
  scan('jute', 'Leather and cloth', 'jute', { fuzz: 0.2, fuzzColor: '#e2cba8' }),
  soft('leather-tan', 'Leather, tan', '#9a5b30', { rough: 0.48, finish: 'leather', finishSize: 26, finishDepth: 0.55, coat: 0.15, coatRough: 0.4 }),
  soft('leather-brown', 'Leather, brown', '#4a2a1a', { rough: 0.45, finish: 'leather', finishSize: 26, finishDepth: 0.55, coat: 0.2, coatRough: 0.35 }),
  soft('leather-black', 'Leather, black', '#1d1b1a', { rough: 0.42, finish: 'leather', finishSize: 26, finishDepth: 0.55, coat: 0.2, coatRough: 0.35 }),
  soft('leather-white', 'Leather, white', '#e4dfd6', { rough: 0.45, finish: 'leather', finishSize: 26, finishDepth: 0.5, coat: 0.15, coatRough: 0.4 }),
  soft('leather-red', 'Leather, red', '#7c1f1c', { rough: 0.42, finish: 'leather', finishSize: 26, finishDepth: 0.55, coat: 0.2, coatRough: 0.35 }),
  soft('leather-quilted', 'Leather, quilted', '#c9b8a0', { rough: 0.46, finish: 'quilted', finishSize: 46, finishDepth: 0.6, coat: 0.15, coatRough: 0.4 }),
  soft('cloth-grey', 'Woven cloth, grey', '#75777a', { rough: 0.85, finish: 'weave', finishSize: 9, finishDepth: 0.8, fuzz: 0.5, fuzzColor: '#b8babd' }),
  soft('cloth-oat', 'Woven cloth, oat', '#c5b79f', { rough: 0.85, finish: 'weave', finishSize: 9, finishDepth: 0.8, fuzz: 0.5, fuzzColor: '#efe6d6' }),
  soft('knit-green', 'Knit, green', '#4d5f49', { rough: 0.9, finish: 'knit', finishSize: 14, finishDepth: 0.9, fuzz: 0.7, fuzzColor: '#9fb096' }),
  soft('velvet', 'Velvet, plum', '#3c1730', { rough: 0.9, fuzz: 1, fuzzColor: '#a5648f' }),
  soft('velvet-green', 'Velvet, green', '#12352a', { rough: 0.9, fuzz: 1, fuzzColor: '#6fae94' }),
  soft('linen', 'Linen', '#d9cdb6', { rough: 0.85, finish: 'linen', finishSize: 22, finishDepth: 0.75, fuzz: 0.35, fuzzColor: '#f3ebdc' }),
  soft('linen-blue', 'Linen, blue', '#5f7a93', { rough: 0.85, finish: 'linen', finishSize: 22, finishDepth: 0.75, fuzz: 0.35, fuzzColor: '#b4c6d6' }),
  soft('denim', 'Denim', '#3f5b86', { rough: 0.85, finish: 'twill', finishSize: 26, finishDepth: 0.7, fuzz: 0.3, fuzzColor: '#a9bbd4' }),
  soft('corduroy', 'Corduroy', '#8a5a33', { rough: 0.88, finish: 'corduroy', finishSize: 22, finishDepth: 0.75, fuzz: 0.7, fuzzColor: '#d0a27a' }),
  soft('felt-grey', 'Felt, grey', '#8c8e90', { rough: 0.95, finish: 'felt', finishSize: 34, finishDepth: 0.7, fuzz: 0.6, fuzzColor: '#c9cbcd' }),
  soft('felt-red', 'Felt, red', '#a3302b', { rough: 0.95, finish: 'felt', finishSize: 34, finishDepth: 0.7, fuzz: 0.6, fuzzColor: '#e08a83' }),
  soft('knit-cream', 'Knit, cream', '#d8cbb3', { rough: 0.9, finish: 'knit', finishSize: 14, finishDepth: 0.9, fuzz: 0.7, fuzzColor: '#f4ead6' }),

  scan('oak-veneer', 'Wood and paper', 'oak', { name: 'Oak veneer, oiled', color: '#b08a5e', rough: 0.45, edge: 0.3 }),
  scan('walnut-veneer', 'Wood and paper', 'walnut', { name: 'Walnut veneer, oiled', color: '#7a5740', rough: 0.42, edge: 0.3 }),
  scan('walnut-veneer-raw', 'Wood and paper', 'walnut', { name: 'Walnut veneer, raw', edge: 0.3 }),
  scan('walnut-smoked', 'Wood and paper', 'walnut-smoked', { edge: 0.3 }),
  scan('teak-veneer', 'Wood and paper', 'teak', { rough: 0.45, edge: 0.3 }),
  scan('maple-veneer', 'Wood and paper', 'maple', { edge: 0.3 }),
  scan('cherry-veneer', 'Wood and paper', 'cherry', { edge: 0.3 }),
  scan('sapele-veneer', 'Wood and paper', 'sapele', { rough: 0.45, edge: 0.3 }),
  scan('cumaru', 'Wood and paper', 'cumaru', { name: 'Cumaru, oiled', rough: 0.4, edge: 0.3 }),
  scan('rosewood-veneer', 'Wood and paper', 'rosewood', { color: '#8c5238', rough: 0.35, edge: 0.3 }),
  scan('black-veneer', 'Wood and paper', 'black-wood', { color: '#322d2b', rough: 0.4, edge: 0.3 }),
  wood('oak-natural', 'Oak, natural', '#d3a976'),
  wood('oak', 'Oak, oiled', '#b98d5b'),
  wood('walnut', 'Walnut, oiled', '#6a4530'),
  wood('ash', 'Ash', '#dcc09a'),
  wood('beech', 'Beech, lacquered', '#cfa577', { coat: 0.8, coatRough: 0.08, rough: 0.35 }),
  wood('ebony', 'Black ash', '#2b2624', { finishDepth: 0.8 }),
  wood('oak-solid', 'Oak, solid', '#d2ab7b', { finish: 'none', pattern: newPattern('wood', { colors: ['#94683f'] }) }),
  wood('walnut-solid', 'Walnut, solid', '#7d573b', { finish: 'none', pattern: newPattern('wood', { colors: ['#38231a'], size: 40, detail: 0.6, seed: 5 }) }),
  wood('cherry-solid', 'Cherry, solid', '#b87549', { finish: 'none', pattern: newPattern('wood', { colors: ['#7f4527'], size: 38, amount: 0.4, seed: 9 }) }),
  wood('pine-solid', 'Pine, solid', '#e0be8a', { finish: 'none', pattern: newPattern('wood', { colors: ['#b27a3e'], size: 46, amount: 0.65, seed: 12 }) }),
  wood('teak-solid', 'Teak, solid', '#a8743f', { finish: 'none', pattern: newPattern('wood', { colors: ['#5d3a1e'], size: 30, amount: 0.6, seed: 15 }) }),
  wood('zebrano-solid', 'Zebrano, solid', '#c9a26b', { finish: 'none', pattern: newPattern('wood', { colors: ['#3e281a'], size: 34, amount: 0.95, detail: 0.25, seed: 21 }) }),
  wood('plywood', 'Plywood edge', '#dcbd8f', { finish: 'none', pattern: newPattern('stripes', { colors: ['#a97a4b'], size: 3.6, amount: 0.46 }) }),
  wood('cork', 'Cork', '#c39662', { finish: 'none', rough: 0.85, pattern: newPattern('cork') }),
  wood('cork-dark', 'Cork, dark', '#7a5637', { finish: 'none', rough: 0.85, pattern: newPattern('cork', { colors: ['#573b25', '#22160f'], size: 5, seed: 6 }) }),
  wood('paper-white', 'White paper', hex([0.794, 0.82, 0.84]), { finish: 'none', rough: 0.85, edge: 0 }),
  wood('card-kraft', 'Brown card', hex([0.351, 0.208, 0.11]), { finish: 'grain', finishSize: 12, finishDepth: 0.25, rough: 0.85, edge: 0 }),

  scan('marble-real', 'Stone and ceramic', 'marble', { rough: 0.12, finishDepth: 0.1, edge: 0.3 }),
  scan('marble-real-black', 'Stone and ceramic', 'marble-black', { name: 'Marble, black with white veins', rough: 0.12, finishDepth: 0.1, edge: 0.3 }),
  scan('travertine', 'Stone and ceramic', 'travertine', { rough: 0.35, edge: 0.3 }),
  stone('porcelain', 'Porcelain', hex([0.745, 0.745, 0.723]), 0.06, { soft: 0.3, softDepth: 1.5 }),
  stone('ceramic-matt', 'Matt glaze', '#d8cfc0', 0.42, { coat: 0.25, coatRough: 0.3, finish: 'grain', finishSize: 60, finishDepth: 0.06 }),
  stone('terracotta', 'Terracotta', hex([0.555, 0.212, 0.11]), 0.95, { finish: 'pores', finishSize: 60, finishDepth: 0.3 }),
  stone('concrete', 'Concrete', '#a3a29e', 0.85, { finish: 'pores', finishSize: 110, finishDepth: 0.5 }),
  stone('black-stone', 'Black stone, polished', '#141416', 0.08),
  stone('marble-white', 'Marble, white', '#e9e7e3', 0.1, { pattern: newPattern('marble') }),
  stone('marble-black', 'Marble, black', '#17181a', 0.08, { pattern: newPattern('marble', { colors: ['#d8d4cb', '#8b7a5c'], amount: 0.4, seed: 14 }) }),
  stone('marble-green', 'Marble, green', '#23483c', 0.08, { pattern: newPattern('marble', { colors: ['#b9cbb9', '#0f2620'], size: 46, amount: 0.55, detail: 0.7, seed: 8 }) }),
  stone('marble-gold', 'Marble, golden veins', '#efebe3', 0.1, { pattern: newPattern('marble', { colors: ['#a08d72', '#c98f2e'], size: 50, amount: 0.75, detail: 0.6, seed: 11 }) }),
  stone('onyx', 'Onyx, honey', '#d8a15a', 0.06, { soft: 0.5, softDepth: 3, pattern: newPattern('damascus', { colors: ['#8b4a1d'], size: 60, amount: 0.05, detail: 0.35 }) }),
  stone('granite-grey', 'Granite, grey', '#c4c0ba', 0.16, { pattern: newPattern('granite') }),
  stone('granite-black', 'Granite, black', '#3a3b3e', 0.12, { pattern: newPattern('granite', { colors: ['#1c1d1f', '#6c6f73', '#0c0c0d'], size: 2.6, amount: 0.6 }) }),
  stone('granite-pink', 'Granite, pink', '#c69a8a', 0.16, { pattern: newPattern('granite', { colors: ['#b9b2aa', '#8d5f52', '#201d1d'], size: 4.4 }) }),
  stone('terrazzo-white', 'Terrazzo, white', '#e6e2da', 0.2, { pattern: newPattern('terrazzo') }),
  stone('terrazzo-dark', 'Terrazzo, dark', '#33363a', 0.2, { pattern: newPattern('terrazzo', { colors: ['#e2ddd2', '#a7b0b5', '#c08a5a'], seed: 3 }) }),
  stone('terrazzo-rose', 'Terrazzo, rose', '#dcb7a8', 0.22, { pattern: newPattern('terrazzo', { colors: ['#8c3f35', '#f0e6da', '#5d6b62'], size: 18, amount: 0.7, seed: 8 }) }),
  stone('concrete-cast', 'Concrete, cast', '#aaa8a2', 0.8, { pattern: newPattern('concrete') }),
  stone('concrete-dark', 'Concrete, dark', '#5f6062', 0.8, { pattern: newPattern('concrete', { colors: ['#2c2c2d'], seed: 6 }) }),
  stone('sandstone', 'Sandstone', '#d3b48a', 0.92, { finish: 'grain', finishSize: 8, finishDepth: 0.35, pattern: newPattern('damascus', { colors: ['#c49c6c'], size: 50, amount: 0.35, detail: 0.14 }) }),
  stone('slate', 'Slate', '#4a4f55', 0.7, { finish: 'pores', finishSize: 120, finishDepth: 0.35, pattern: newPattern('concrete', { colors: ['#30343a'], size: 45, amount: 0.8, detail: 0.05 }) }),
  stone('stoneware', 'Stoneware, speckled', '#d9cfbd', 0.4, { coat: 0.3, coatRough: 0.25, pattern: newPattern('speckle') }),
  stone('stoneware-blue', 'Stoneware, blue', '#57707f', 0.36, { coat: 0.4, coatRough: 0.2, pattern: newPattern('speckle', { colors: ['#1f2b33', '#c7b8a0'], seed: 5 }) }),
  stone('crackle-celadon', 'Crackle glaze, celadon', '#a9c2ad', 0.12, { coat: 1, coatRough: 0.03, pattern: newPattern('crackle') }),
  stone('mother-of-pearl', 'Mother of pearl', '#ece4dc', 0.12, { coat: 0.6, coatRough: 0.04, pattern: newPattern('pearl') }),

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
  return { ...PLAIN, follows: true, ...p, id: newId('m') }
}

/** A plain material in the colour that the CAD program gave a part. */
export function fromColor(color: string): Material {
  return { ...PLAIN, follows: true, id: newId('m'), name: 'From the file', family: 'Plastic', color, edge: 0.15 }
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
  marks: [0, 1],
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
    } else out[key] = typeof value === 'string' ? value.slice(0, 1000) : value
  }
  if (typeof r.image === 'string') out.image = r.image
  if (r.skin && typeof r.skin === 'object') out.skin = cleanSkin(r.skin as Record<string, unknown>)
  else if (out.finish === 'skin') out.finish = 'none'
  if (isScan(r.scan)) out.scan = r.scan
  else if (out.finish === 'scan') out.finish = 'none'
  const pattern = cleanPattern(r.pattern)
  if (pattern) out.pattern = pattern
  if (!FINISHES.includes(out.finish as (typeof FINISHES)[number])) out.finish = 'none'
  if (out.mapping !== 'uv') out.mapping = 'box'
  if (!out.id) out.id = newId('m')
  const made = out as unknown as Material
  // Files from before say nothing about it. Their wood and brushed metal keep their look. The others have no grain that could change
  if (typeof r.follows !== 'boolean') made.follows = !hasGrain(made) && !hasSolidGrain(made)
  return made
}

export const FINISHES = ['none', 'brushed', 'blasted', 'grain', 'scratched', 'hammered', 'ripple', 'knurl', 'ribs', 'tread', 'perforated', 'honeycomb', 'leather', 'quilted', 'weave', 'linen', 'twill', 'corduroy', 'knit', 'felt', 'carbon', 'pores', 'wood', 'image', 'skin', 'scan'] as const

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
