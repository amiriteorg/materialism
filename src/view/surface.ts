// From a material of the project to one of the renderer.
import { OpenPBRMaterial, Texture } from '@meimu/mutracer'
import { linear } from '../core/color.ts'
import { makeTile } from '../core/finish.ts'
import type { Finish, Label, Material } from '../core/types.ts'

type Drawn = HTMLCanvasElement

interface Maps {
  normal: Texture
  rough: Texture
  color?: Texture
}

function canvasOf(pixels: Uint8ClampedArray, size: number): Drawn {
  const c = document.createElement('canvas')
  c.width = c.height = size
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels), size, size), 0, 0)
  return c
}

const tiles = new Map<string, { normal: Drawn; rough: Drawn; color?: Drawn }>()

function tileFor(finish: Exclude<Finish, 'none' | 'image'>, across: boolean): { normal: Drawn; rough: Drawn; color?: Drawn } {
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
function texture(image: Drawn | ImageBitmap, kind: 'color' | 'data', m: Material): Texture {
  const t = new Texture(image)
  t.colorSpace = kind === 'color' ? 'srgb' : 'linear'
  t.flipY = false
  if (m.mapping === 'uv') t.uvScale = [1, 1]
  return t
}

export class Surface {
  readonly material = new OpenPBRMaterial()
  private maps: Maps | null = null
  private picture: Texture | null = null
  private from: Material | null = null

  set(m: Material, image: ImageBitmap | undefined): void {
    const old = this.from
    this.from = m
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

    if (old?.finish !== m.finish || old.finishAngle !== m.finishAngle || old.mapping !== m.mapping || old.image !== m.image || (m.finish === 'image' && !this.picture && image)) {
      this.maps = null
      this.picture = null
      if (m.finish === 'image') {
        if (image) this.picture = texture(image, 'color', m)
      } else if (m.finish !== 'none') {
        const t = tileFor(m.finish, Math.abs(m.finishAngle % 180) === 90)
        this.maps = { normal: texture(t.normal, 'data', m), rough: texture(t.rough, 'data', m), ...(t.color ? { color: texture(t.color, 'color', m) } : {}) }
      }
      o.normalMap = this.maps?.normal
      o.roughnessMap = this.maps?.rough
      o.map = this.picture ?? this.maps?.color
    }
    const k = m.finishDepth * 2
    o.normalScale = [k, k]
    o.uvProjection = m.mapping === 'uv' ? 'none' : 'triplanar'
    const s = 1 / m.finishSize
    // The renderer counts the height of a picture upwards
    o.uvProjectionScale = [s, m.finish === 'image' && image ? (-s * image.width) / image.height : s]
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

