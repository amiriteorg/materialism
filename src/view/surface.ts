// From a material of the project to one of the renderer.
import { MaterialGraph, OpenPBRMaterial, Texture } from '@meimu/mutracer'
import type { MaterialGraphNode, MaterialGraphTerminal } from '@meimu/mutracer'
import { linear } from '../core/color.ts'
import { isDrawn, makeTile } from '../core/finish.ts'
import type { Drawn as Calculated } from '../core/finish.ts'
import { SKIN_PICTURES } from '../core/materials.ts'
import { patternNet } from '../core/pattern.ts'
import type { Net, Spot } from '../core/pattern.ts'
import { SCANNED } from '../core/scanned.ts'
import { SCANS, SCAN_PICTURES, WEAR, hasHeights } from '../core/scans.ts'
import type { ScanId } from '../core/scans.ts'
import type { Label, Material, Skin } from '../core/types.ts'
import { linesOf } from './lines.ts'

type Drawn = HTMLCanvasElement

/** Where the pictures come from. Those of the scans are fetched when somebody uses them, and are undefined until then. */
export interface Pictures {
  image(id: string): ImageBitmap | undefined
  scan(file: string): ImageBitmap | undefined
}

interface Maps {
  color?: Texture | undefined
  normal?: Texture | undefined
  rough?: Texture | undefined
  metal?: Texture | undefined
  glow?: Texture | undefined
  holes?: boolean | undefined
  /** The heights, and how many times the width of one piece the highest point is. */
  height?: Texture | undefined
  relief?: number
}

function canvasOf(pixels: Uint8ClampedArray, size: number): Drawn {
  const c = document.createElement('canvas')
  c.width = c.height = size
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels), size, size), 0, 0)
  return c
}

interface Drawing {
  normal: Drawn
  rough: Drawn
  color?: Drawn
  holes?: boolean
  height: () => Drawn
  relief: number
}
const tiles = new Map<string, Drawing>()

export function tileFor(finish: Calculated, across: boolean): Drawing {
  const key = `${finish} ${across}`
  let found = tiles.get(key)
  if (!found) {
    const t = makeTile(finish, across)
    let height: Drawn | undefined
    found = { height: () => (height ??= canvasOf(t.height, t.size)), relief: t.relief, normal: canvasOf(t.normal, t.size), rough: canvasOf(t.rough, t.size), ...(t.color ? { color: canvasOf(t.color, t.size) } : {}), ...(t.holes ? { holes: true } : {}) }
    tiles.set(key, found)
  }
  return found
}

/** A texture of its own for every material, over one shared picture: the renderer keeps shared pictures only once. */
function texture(image: Drawn | ImageBitmap, kind: 'color' | 'data', skin?: Skin): Texture {
  const t = new Texture(image)
  t.colorSpace = kind === 'color' ? 'srgb' : 'linear'
  t.flipY = skin?.bottomUp ?? false
  if (skin?.scale) t.uvScale = skin.scale
  if (skin?.offset) t.uvOffset = skin.offset
  return t
}

function finishMaps(m: Material, image: ImageBitmap | undefined): Maps {
  if (m.finish === 'image') return image ? { color: texture(image, 'color') } : {}
  if (!isDrawn(m.finish)) return {}
  const t = tileFor(m.finish, Math.abs(m.finishAngle % 180) === 90)
  return { normal: texture(t.normal, 'data'), rough: texture(t.rough, 'data'), ...(t.color ? { color: texture(t.color, 'color') } : {}), holes: t.holes, ...(m.raised ? { height: texture(t.height(), 'data'), relief: t.relief } : {}) }
}

/** The photographs begin at the top, and their relief leans the way that glTF has it. */
const UPWARDS: Skin = { bottomUp: true }
function scanMaps(m: Material, from: Pictures): Maps {
  const across = Math.abs(m.finishAngle % 180) === 90
  const get = (what: string, kind: 'color' | 'data'): Texture | undefined => {
    const image = from.scan(`${m.scan}-${what}`)
    return image && texture(across ? turned(image, what === 'relief') : image, kind, UPWARDS)
  }
  const { deep } = SCANNED[m.scan!]!
  return { color: get('color', 'color'), normal: get('relief', 'data'), rough: get('rough', 'data'), ...(m.raised && hasHeights(m.scan) ? { height: get('height', 'data'), relief: deep / SCANS[m.scan as ScanId].size } : {}) }
}

const quarter = new WeakMap<ImageBitmap, Drawn>()
/** A photograph turned by a quarter, for wood that runs upwards. What leaned to the top of a relief then leans to the right. */
function turned(image: ImageBitmap, relief: boolean): Drawn {
  let found = quarter.get(image)
  if (!found) {
    found = document.createElement('canvas')
    found.width = image.height
    found.height = image.width
    const g = found.getContext('2d', { willReadFrequently: relief })!
    g.translate(image.height, 0)
    g.rotate(Math.PI / 2)
    g.drawImage(image, 0, 0)
    if (relief) {
      const px = g.getImageData(0, 0, found.width, found.height)
      const d = px.data
      for (let i = 0; i < d.length; i += 4) {
        const right = d[i]!
        d[i] = d[i + 1]!
        d[i + 1] = 255 - right
      }
      g.putImageData(px, 0, 0)
    }
    quarter.set(image, found)
  }
  return found
}

const worn = new Map<string, Drawn>()
/** Materials that are about equally shiny share a picture, or a few of them would fill the graphics card. */
const STEPS = 8
/** Fingerprints and scratches as a roughness, for a surface that is this much duller where they are. */
function wearTile(wear: ImageBitmap, clean: number): Drawn {
  const key = `${clean}`
  let found = worn.get(key)
  if (!found) {
    found = document.createElement('canvas')
    found.width = found.height = wear.width
    const g = found.getContext('2d')!
    // clean + (1 - clean) * wear, for every point
    g.fillStyle = '#ffffff'
    g.fillRect(0, 0, wear.width, wear.width)
    g.globalAlpha = 1 - clean / STEPS
    g.drawImage(wear, 0, 0)
    worn.set(key, found)
  }
  return found
}

function skinMaps(skin: Skin, imageOf: (id: string) => ImageBitmap | undefined): Maps {
  const get = (id: string | undefined, kind: 'color' | 'data'): Texture | undefined => {
    const image = id ? imageOf(id) : undefined
    return image && texture(image, kind, skin)
  }
  return { color: get(skin.color, 'color'), rough: get(skin.rough, 'data'), metal: get(skin.metal, 'data'), normal: get(skin.relief, 'data'), glow: get(skin.glow, 'color') }
}

interface Worn {
  clean: number
  dull: number
  map: Texture
}

export class Surface {
  readonly material = new OpenPBRMaterial()
  private key = ''
  private about = ''
  private net: Net | null = null
  private rough: Texture | undefined
  private relief = 0
  private worn: Worn | null = null
  private wornCoat: Worn | null = null

  /** `spot` is where a pattern lies in the part. `size` is how many mm one unit of the part's own space has. */
  set(m: Material, from: Pictures, spot?: Spot, size = 1): void {
    const imageOf = (id: string): ImageBitmap | undefined => from.image(id)
    const image = m.finish === 'image' && m.image ? imageOf(m.image) : undefined
    const skin = m.finish === 'skin' ? m.skin : undefined
    const scan = m.finish === 'scan' && m.scan ? SCANNED[m.scan] : undefined
    // The photographs of a material have its own wear in them already
    const wear = m.marks > 0 && !skin && !scan ? from.scan(WEAR.file) : undefined
    const o = this.material
    const color = linear(m.color)
    o.baseColor = m.glow > 0 ? [0, 0, 0] : color
    o.baseMetalness = m.metal
    o.specularRoughness = m.rough
    o.specularIor = m.ior
    o.coatWeight = m.coat
    o.coatRoughness = m.coatRough
    o.coatIor = 1.5
    o.transmissionWeight = m.clear
    // Only the surface is coloured when there is no depth. With a depth, light loses colour on its way through
    o.transmissionColor = color
    o.transmissionDepth = m.depth
    if (m.clear > 0) o.baseColor = m.depth > 0 ? [1, 1, 1] : color
    o.transmissionDispersionScale = m.dispersion
    o.subsurfaceWeight = m.soft
    o.subsurfaceColor = color
    o.subsurfaceRadius = m.softDepth
    o.fuzzWeight = m.fuzz
    o.fuzzColor = linear(m.fuzzColor)
    o.thinFilmWeight = m.film > 0 ? 1 : 0
    o.thinFilmThickness = m.film / 1000
    o.emissionColor = color
    o.emissionLuminance = m.glow
    o.bevelSize = m.edge
    o.doubleSided = true

    // Pictures are read after the project is there, so whether one has come is part of what the surface is made from
    const has = (id: string | undefined): string => (id && imageOf(id) ? id : '')
    const key = [m.finish, Math.abs(m.finishAngle % 180), has(m.finish === 'image' ? m.image : undefined), JSON.stringify(skin), ...SKIN_PICTURES.map((k) => has(skin?.[k])), ...(scan ? SCAN_PICTURES.filter((k) => k !== 'height' || (m.raised && hasHeights(m.scan))).map((k) => !!from.scan(`${m.scan}-${k}`)) : []), scan && m.scan, m.raised].join()
    if (key !== this.key) {
      this.key = key
      const maps = skin ? skinMaps(skin, imageOf) : scan ? scanMaps(m, from) : finishMaps(m, image)
      o.map = maps.color
      o.normalMap = maps.normal
      this.rough = maps.rough
      this.relief = maps.height ? maps.relief! : 0
      o.displacementMap = maps.height
      o.metalnessMap = maps.metal
      o.emissiveMap = maps.glow
      const holes = skin ? skin.holes : maps.holes
      o.mapAlphaUsage = holes ? 'alpha' : 'opaque'
      o.alphaMode = holes ? 'mask' : 'opaque'
    }
    if (skin?.glow) {
      o.baseColor = color
      o.emissionColor = [1, 1, 1]
    }
    // The colours of a photograph are how much lighter or darker they are than the mean
    if (scan && o.map) o.baseColor = color.map((c) => Math.min(1, c / scan.level)) as [number, number, number]
    if (scan && this.rough) o.specularRoughness = Math.min(1, (m.rough * scan.top) / scan.rough)
    this.setWear(m, wear)
    this.setPattern(m, spot)
    // Lines too fine to be seen spread the light to both sides of them. That is what makes metal look brushed or turned
    const lines = linesOf(m)
    o.specularRoughnessAnisotropy = lines ? 0.6 + 0.35 * (lines === 'around' ? m.pattern!.amount : m.finishDepth) : 0
    o.specularAnisotropyRotation = lines === 'along' && Math.abs(m.finishAngle % 180) !== 90 ? Math.PI / 2 : 0
    const k = m.finishDepth * (lines === 'along' ? 0.7 : 2)
    // A picture that begins at the top has its map upside down, and the relief leans the other way
    o.normalScale = [k, skin && !skin.bottomUp ? -k : k]
    const high = (this.relief * m.finishSize * 2 * m.finishDepth) / size
    o.displacementScale = high
    // As much goes in as comes out, so that the part keeps its size
    o.displacementBias = -high / 2
    const ownMap = Boolean(skin || (image && m.mapping === 'uv'))
    o.uvProjection = ownMap || m.mapping === 'flat' ? 'none' : 'triplanar'
    // The renderer lays a picture on in the part's own space
    const s = size / m.finishSize
    // The renderer counts the height of a picture upwards. The model's own map is multiplied with these numbers too
    o.uvProjectionScale = ownMap ? [1, 1] : [s, image ? (-s * image.width) / image.height : s]
    o.displacementUvProjection = o.uvProjection
    o.displacementUvProjectionScale = s
  }

  /** Every shiny thing that somebody has held has fingerprints on it. They only show where a lamp is mirrored. */
  private setWear(m: Material, wear: ImageBitmap | undefined): void {
    const o = this.material
    const more = 0.42 * m.marks
    const slot = (rough: number, last: Worn | null): Worn | null => {
      if (!wear) return null
      const clean = Math.min(STEPS - 1, Math.round((rough / Math.min(1, rough + more)) * STEPS))
      // Where nothing is on it, it is exactly as rough as the material says
      const dull = clean > 0 ? Math.min(1, (rough * STEPS) / clean) : more
      const next = last?.clean === clean && last.dull === dull ? last : { clean, dull, map: last?.clean === clean ? last.map : texture(wearTile(wear, clean), 'data') }
      // It has a size of its own, whatever finish is under it
      next.map.uvScale = [m.finishSize / WEAR.size, m.finishSize / WEAR.size]
      return next
    }
    this.worn = slot(m.rough, this.worn)
    this.wornCoat = m.coat > 0 ? slot(m.coatRough, this.wornCoat) : null
    o.roughnessMap = this.worn?.map ?? this.rough
    if (this.worn) o.specularRoughness = this.worn.dull
    o.coatRoughnessMap = this.wornCoat?.map
    if (this.wornCoat) o.coatRoughness = this.wornCoat.dull
  }

  private setPattern(m: Material, spot: Spot | undefined): void {
    const o = this.material
    if (!m.pattern) {
      if (o.graph) o.graph = undefined
      this.about = ''
      return
    }
    const about = JSON.stringify([m.color, m.rough, m.metal, m.clear > 0, m.pattern, spot])
    if (about !== this.about) {
      this.about = about
      this.net = patternNet(m, m.pattern, spot)
      o.graph = new MaterialGraph({ nodes: this.net.steps as unknown as MaterialGraphNode[], terminal: this.net.ends as MaterialGraphTerminal })
    }
    const net = this.net!
    // What is shown until the graphics card can calculate the pattern, and always without WebGPU
    o.baseColor = net.mean
    if (m.clear > 0) {
      o.transmissionColor = net.mean
      o.transmissionDepth = 0
    }
    if (net.ends.thinFilmThickness) o.thinFilmWeight = 1
  }
}

/** A label: the picture's own shape, with what is behind it left as it is. */
export function labelSurface(o: OpenPBRMaterial, label: Label, image: ImageBitmap, last: { image?: ImageBitmap; tint?: string | null }): void {
  if (last.image !== image || last.tint !== label.tint) {
    const c = document.createElement('canvas')
    c.width = image.width
    c.height = image.height
    const g = c.getContext('2d')!
    g.drawImage(image, 0, 0)
    if (label.tint) {
      g.globalCompositeOperation = 'source-in'
      g.fillStyle = label.tint
      g.fillRect(0, 0, c.width, c.height)
    }
    const t = new Texture(c)
    t.colorSpace = 'srgb'
    t.flipY = true
    t.wrapS = 'clamp-to-edge'
    t.wrapT = 'clamp-to-edge'
    o.map = t
    last.image = image
    last.tint = label.tint
  }
  o.mapAlphaUsage = 'alpha'
  o.alphaMode = 'blend'
  o.baseColor = [1, 1, 1]
  o.baseMetalness = label.metal
  o.specularRoughness = label.rough
  o.coatWeight = label.coat
  o.emissionLuminance = 0
  o.doubleSided = false
}

