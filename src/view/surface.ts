// From a material of the project to one of the renderer.
import { OpenPBRMaterial, Texture } from '@meimu/mutracer'
import { linear } from '../core/color.ts'
import { makeTile } from '../core/finish.ts'
import { SKIN_PICTURES } from '../core/materials.ts'
import type { Finish, Label, Material, Skin } from '../core/types.ts'

type Drawn = HTMLCanvasElement

interface Maps {
  color?: Texture | undefined
  normal?: Texture | undefined
  rough?: Texture | undefined
  metal?: Texture | undefined
  glow?: Texture | undefined
}

function canvasOf(pixels: Uint8ClampedArray, size: number): Drawn {
  const c = document.createElement('canvas')
  c.width = c.height = size
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels), size, size), 0, 0)
  return c
}

const tiles = new Map<string, { normal: Drawn; rough: Drawn; color?: Drawn }>()

export function tileFor(finish: Exclude<Finish, 'none' | 'image' | 'skin'>, across: boolean): { normal: Drawn; rough: Drawn; color?: Drawn } {
  const key = `${finish} ${across}`
  let found = tiles.get(key)
  if (!found) {
    const t = makeTile(finish, across)
    found = { normal: canvasOf(t.normal, t.size), rough: canvasOf(t.rough, t.size), ...(t.color ? { color: canvasOf(t.color, t.size) } : {}) }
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
  return { normal: texture(t.normal, 'data'), rough: texture(t.rough, 'data'), ...(t.color ? { color: texture(t.color, 'color') } : {}) }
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

  set(m: Material, imageOf: (id: string) => ImageBitmap | undefined): void {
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
      o.mapAlphaUsage = skin?.holes ? 'alpha' : 'opaque'
      o.alphaMode = skin?.holes ? 'mask' : 'opaque'
    }
    if (skin?.glow) {
      o.baseColor = color
      o.emissionColor = [1, 1, 1]
    }
    const k = m.finishDepth * 2
    // A picture that begins at the top has its map upside down, and the relief leans the other way
    o.normalScale = [k, skin && !skin.bottomUp ? -k : k]
    const ownMap = Boolean(skin || (image && m.mapping === 'uv'))
    o.uvProjection = ownMap || m.mapping === 'flat' ? 'none' : 'triplanar'
    const s = 1 / m.finishSize
    // The renderer counts the height of a picture upwards. The model's own map is multiplied with these numbers too
    o.uvProjectionScale = ownMap ? [1, 1] : [s, image ? (-s * image.width) / image.height : s]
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

