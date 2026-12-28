// From a material of the project to one of the renderer.
import { MaterialGraph, OpenPBRMaterial, Texture } from '@meimu/mutracer'
import type { MaterialGraphNode, MaterialGraphTerminal } from '@meimu/mutracer'
import { linear } from '../core/color.ts'
import { makeTile } from '../core/finish.ts'
import { SKIN_PICTURES } from '../core/materials.ts'
import { patternNet } from '../core/pattern.ts'
import type { Net, Spot } from '../core/pattern.ts'
import type { Finish, Label, Material, Skin } from '../core/types.ts'
import { linesOf } from './lines.ts'

type Drawn = HTMLCanvasElement

interface Maps {
  color?: Texture | undefined
  normal?: Texture | undefined
  rough?: Texture | undefined
  metal?: Texture | undefined
  glow?: Texture | undefined
  holes?: boolean | undefined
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
}
const tiles = new Map<string, Drawing>()

export function tileFor(finish: Exclude<Finish, 'none' | 'image' | 'skin'>, across: boolean): Drawing {
  const key = `${finish} ${across}`
  let found = tiles.get(key)
  if (!found) {
    const t = makeTile(finish, across)
    found = { normal: canvasOf(t.normal, t.size), rough: canvasOf(t.rough, t.size), ...(t.color ? { color: canvasOf(t.color, t.size) } : {}), ...(t.holes ? { holes: true } : {}) }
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
  if (m.finish === 'none' || m.finish === 'skin') return {}
  const t = tileFor(m.finish, Math.abs(m.finishAngle % 180) === 90)
  return { normal: texture(t.normal, 'data'), rough: texture(t.rough, 'data'), ...(t.color ? { color: texture(t.color, 'color') } : {}), holes: t.holes }
}

function skinMaps(skin: Skin, imageOf: (id: string) => ImageBitmap | undefined): Maps {
  const get = (id: string | undefined, kind: 'color' | 'data'): Texture | undefined => {
    const image = id ? imageOf(id) : undefined
    return image && texture(image, kind, skin)
  }
  return { color: get(skin.color, 'color'), rough: get(skin.rough, 'data'), metal: get(skin.metal, 'data'), normal: get(skin.relief, 'data'), glow: get(skin.glow, 'color') }
}

export class Surface {
  readonly material = new OpenPBRMaterial()
  private key = ''
  private about = ''
  private net: Net | null = null

  /** `spot` is where a pattern lies in the part. `size` is how many mm one unit of the part's own space has. */
  set(m: Material, imageOf: (id: string) => ImageBitmap | undefined, spot?: Spot, size = 1): void {
    const image = m.finish === 'image' && m.image ? imageOf(m.image) : undefined
    const skin = m.finish === 'skin' ? m.skin : undefined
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
    const key = [m.finish, Math.abs(m.finishAngle % 180), has(m.finish === 'image' ? m.image : undefined), JSON.stringify(skin), ...SKIN_PICTURES.map((k) => has(skin?.[k]))].join()
    if (key !== this.key) {
      this.key = key
      const maps = skin ? skinMaps(skin, imageOf) : finishMaps(m, image)
      o.map = maps.color
      o.normalMap = maps.normal
      o.roughnessMap = maps.rough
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
    this.setPattern(m, spot)
    // Lines too fine to be seen spread the light to both sides of them. That is what makes metal look brushed or turned
    const lines = linesOf(m)
    o.specularRoughnessAnisotropy = lines ? 0.6 + 0.35 * (lines === 'around' ? m.pattern!.amount : m.finishDepth) : 0
    o.specularAnisotropyRotation = lines === 'along' && Math.abs(m.finishAngle % 180) !== 90 ? Math.PI / 2 : 0
    const k = m.finishDepth * (lines === 'along' ? 0.7 : 2)
    // A picture that begins at the top has its map upside down, and the relief leans the other way
    o.normalScale = [k, skin && !skin.bottomUp ? -k : k]
    const ownMap = Boolean(skin || (image && m.mapping === 'uv'))
    o.uvProjection = ownMap || m.mapping === 'flat' ? 'none' : 'triplanar'
    // The renderer lays a picture on in the part's own space
    const s = size / m.finishSize
    // The renderer counts the height of a picture upwards. The model's own map is multiplied with these numbers too
    o.uvProjectionScale = ownMap ? [1, 1] : [s, image ? (-s * image.width) / image.height : s]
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

