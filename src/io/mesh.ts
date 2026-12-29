// The readers for 3D files. They are only downloaded when somebody opens such a file.
import { Group, Loader, LoadingManager, Mesh, MeshStandardMaterial } from 'three'
import type { Material as Theirs, MeshPhysicalMaterial, Object3D, Texture } from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { PLAIN_GREY } from '../core/guess.ts'
import { newId } from '../core/id.ts'
import { cleanMaterial } from '../core/materials.ts'
import type { Material, Skin } from '../core/types.ts'
import type { Image } from './file.ts'

export interface Read {
  root: Object3D
  /** How many mm one unit of the file is. */
  unit: number
  up: 'y' | 'z'
  /** What the file says about its materials, by the uuid of three's material. Ones that only have a colour aren't here. */
  materials: Record<string, Material>
  images: Image[]
}

/** The file's own name in an address. "100%.png" is no proper address, but people have such files. */
function plainName(url: string): string {
  let text = url
  try {
    text = decodeURIComponent(url)
  } catch {
    // Taken as it is
  }
  return text.split(/[\\/]/).pop()!.toLowerCase()
}

const one = (geometry: import('three').BufferGeometry, name: string): Object3D => {
  const mesh = new Mesh(geometry, new MeshStandardMaterial({ color: PLAIN_GREY }))
  mesh.name = name.replace(/\.[^.]+$/, '')
  return mesh
}

export async function readScene(file: File, ending: string, beside: Map<string, File>): Promise<Read> {
  const urls = new Map<string, string>()
  try {
    const manager = new LoadingManager()
    let loading = false
    manager.onStart = () => void (loading = true)
    manager.onLoad = () => void (loading = false)
    const { gltf, said, ...read } = await readFile(file, ending, beside, urls, manager)
    // Most readers begin to load their pictures and don't wait for them
    for (let i = 0; i < 600 && loading; i++) await new Promise((done) => setTimeout(done, 50))
    // three.js makes a part white that has no material, or only colours at its points, which is what one looks like that somebody painted white
    const all = theirsIn(read.root)
    const named = said ? all.filter(said) : all
    for (const m of all) if (!named.includes(m)) (m as MeshPhysicalMaterial).color.set(PLAIN_GREY)
    return { ...read, ...(await materialsOf(named, gltf, beside)) }
  } finally {
    for (const url of urls.values()) URL.revokeObjectURL(url)
  }
}

/** The materials that three.js gave to the parts, each one once. */
function theirsIn(root: Object3D): Theirs[] {
  const all = new Set<Theirs>()
  root.traverse((o) => {
    const m = (o as Mesh).isMesh ? (o as Mesh).material : []
    for (const one of Array.isArray(m) ? m : [m]) if (one) all.add(one)
  })
  return [...all]
}

/** `said` tells whether a material comes from the file. Without it nobody knows. */
async function readFile(file: File, ending: string, beside: Map<string, File>, urls: Map<string, string>, manager: LoadingManager): Promise<Omit<Read, 'materials' | 'images'> & { gltf?: GLTF; said?: (m: Theirs) => boolean }> {
  const buffer = await file.arrayBuffer()
  // Files that a model names are taken from the ones that were dropped with it, never from the network
  manager.setURLModifier((url) => {
    if (/^(data|blob):/.test(url)) return url
    const name = plainName(url)
    const found = beside.get(name)
    if (!found) return 'data:,'
    let made = urls.get(name)
    if (!made) {
      made = URL.createObjectURL(found)
      urls.set(name, made)
    }
    return made
  })
  switch (ending) {
    case 'glb':
    case 'gltf': {
      const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js')
      const { MeshoptDecoder } = await import('three/examples/jsm/libs/meshopt_decoder.module.js')
      const loader = new GLTFLoader(manager)
      loader.setMeshoptDecoder(MeshoptDecoder)
      const gltf = await loader.parseAsync(buffer, '')
      // The reader writes "Wall_plate_1" for "Wall plate". People look for the name that they gave
      const { nodes = [], meshes = [] } = gltf.parser.json as { nodes?: { name?: string }[]; meshes?: { name?: string }[] }
      gltf.scene.traverse((o) => {
        const at = gltf.parser.associations.get(o) as { nodes?: number; meshes?: number } | undefined
        const name = nodes[at?.nodes ?? -1]?.name ?? meshes[at?.meshes ?? -1]?.name
        if (name) o.name = name
      })
      return { root: gltf.scene, unit: 1000, up: 'y', gltf, said: (m) => gltf.parser.associations.get(m) !== undefined }
    }
    case 'obj': {
      const { OBJLoader } = await import('three/examples/jsm/loaders/OBJLoader.js')
      const loader = new OBJLoader(manager)
      const text = new TextDecoder().decode(buffer)
      // Its materials are in another file, which counts when it was dropped together with this one
      const name = /^\s*mtllib\s+(.+?)\s*$/m.exec(text)?.[1]?.split(/[\\/]/).pop()!.toLowerCase()
      const library = name ? beside.get(name) : undefined
      let described = new Set<string>()
      if (library) {
        const { MTLLoader } = await import('three/examples/jsm/loaders/MTLLoader.js')
        const materials = new MTLLoader(manager).parse(await library.text(), '')
        described = new Set(Object.keys(materials.materialsInfo))
        loader.setMaterials(materials)
      }
      const root = loader.parse(text)
      // Without normals in the file, three.js gives each triangle one of its own, and a ball looks like a cut stone
      if (!/^[ \t]*vn[ \t]/m.test(text)) root.traverse((o) => void (o as Mesh).geometry?.deleteAttribute('normal'))
      return { root, unit: 1, up: 'y', said: (m) => described.has(m.name) }
    }
    case 'stl': {
      const { STLLoader } = await import('three/examples/jsm/loaders/STLLoader.js')
      const g = new STLLoader(manager).parse(buffer)
      g.deleteAttribute('normal') // One normal per triangle: ours are smooth where the surface is
      return { root: one(g, file.name), unit: 1, up: 'z' }
    }
    case 'ply': {
      const { PLYLoader } = await import('three/examples/jsm/loaders/PLYLoader.js')
      return { root: one(new PLYLoader(manager).parse(buffer), file.name), unit: 1, up: 'z' }
    }
    case '3mf': {
      const { ThreeMFLoader } = await import('three/examples/jsm/loaders/3MFLoader.js')
      return { root: new ThreeMFLoader(manager).parse(buffer), unit: await unitOf3mf(buffer), up: 'z', said: (m) => m.name !== Loader.DEFAULT_MATERIAL_NAME && !m.vertexColors }
    }
    case 'fbx': {
      const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js')
      const root = new FBXLoader(manager).parse(buffer, '')
      // The file counts in cm times this
      const factor = Number(root.userData.unitScaleFactor)
      return { root, unit: 10 * (factor > 0 ? factor : 1), up: 'y' }
    }
    case 'usdz': {
      const { USDLoader } = await import('three/examples/jsm/loaders/USDLoader.js')
      // A file that doesn't say its unit counts in cm. three.js takes metres then, and doesn't tell
      type Composer = { prototype: { compose(data: { specsByPath?: Record<string, { fields?: Record<string, unknown> }> }, ...rest: unknown[]): unknown } }
      // @ts-expect-error There are no types for the inner files of three.js
      const { USDComposer } = (await import('three/examples/jsm/loaders/usd/USDComposer.js')) as { USDComposer: Composer }
      const { compose } = USDComposer.prototype
      let said: unknown[] | undefined
      USDComposer.prototype.compose = function (data, ...rest) {
        said ??= [data.specsByPath?.['/']?.fields?.['metersPerUnit']]
        return compose.call(this, data, ...rest)
      }
      try {
        const root = new USDLoader(manager).parse(buffer) as Object3D
        return { root, unit: said?.[0] === undefined ? 10 : 1000, up: 'y' }
      } finally {
        USDComposer.prototype.compose = compose
      }
    }
    case 'dae': {
      const { ColladaLoader } = await import('three/examples/jsm/loaders/ColladaLoader.js')
      const read = new ColladaLoader(manager).parse(new TextDecoder().decode(buffer), '')
      return { root: read?.scene ?? new Group(), unit: 1000, up: 'y' }
    }
    default:
      throw new Error(`There is no reader for .${ending}`)
  }
}

/** three.js reads the unit of a 3MF file, but doesn't say it. */
async function unitOf3mf(buffer: ArrayBuffer): Promise<number> {
  const { strFromU8, unzipSync } = await import('three/examples/jsm/libs/fflate.module.js')
  const [model] = Object.values(unzipSync(new Uint8Array(buffer), { filter: (f) => /^3D\/[^/]*\.model$/i.test(f.name) }))
  const unit = model ? /<model\b[^>]*\bunit\s*=\s*["'](\w+)["']/i.exec(strFromU8(model.subarray(0, 5000)))?.[1] : undefined
  return { micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 }[unit?.toLowerCase() ?? 'millimeter'] ?? 1
}

/** What a file knows about its materials: their values, and the pictures that are laid on. */
async function materialsOf(all: Theirs[], gltf: GLTF | undefined, beside: Map<string, File>): Promise<{ materials: Record<string, Material>; images: Image[] }> {
  const materials: Record<string, Material> = {}
  const images: Image[] = []
  const known = new Map<unknown, Promise<string | undefined>>()
  const idOf = (texture: Texture | null | undefined): Promise<string | undefined> => {
    if (!texture) return Promise.resolve(undefined)
    let id = known.get(texture.source)
    if (!id) {
      id = pictureOf(texture, gltf, beside).then((found) => {
        if (!found) return undefined
        const image = { ...found, id: newId('skin') }
        images.push(image)
        return image.id
      })
      known.set(texture.source, id)
    }
    return id
  }
  for (const m of all) {
    const t = m as MeshPhysicalMaterial
    const skin: Skin = { bottomUp: t.map?.flipY ?? t.normalMap?.flipY ?? t.roughnessMap?.flipY ?? false }
    const [color, rough, metal, relief, glow] = await Promise.all([t.map, t.roughnessMap, t.metalnessMap, t.normalMap, t.emissiveMap].map(idOf))
    Object.assign(skin, Object.fromEntries(Object.entries({ color, rough, metal, relief, glow }).filter(([, id]) => id)))
    const first = t.map ?? t.normalMap ?? t.roughnessMap ?? t.metalnessMap ?? t.emissiveMap
    if (first && (first.repeat.x !== 1 || first.repeat.y !== 1)) skin.scale = [first.repeat.x, first.repeat.y]
    if (first && (first.offset.x !== 0 || first.offset.y !== 0)) skin.offset = [first.offset.x, first.offset.y]
    if (color && (t.alphaTest > 0 || t.transparent)) skin.holes = true
    const dressed = Boolean(color || rough || metal || relief || glow)
    // Older formats say little more than a colour. That is better guessed from the part's name
    if (!dressed && !(gltf && t.isMeshStandardMaterial)) continue
    const shines = t.emissive && t.emissive.getHex() !== 0 && t.emissiveIntensity > 0
    materials[m.uuid] = cleanMaterial({
      id: newId('m'),
      name: m.name && m.name.length < 40 ? m.name : 'From the file',
      family: t.metalness > 0.5 && !metal ? 'Metal' : 'Plastic',
      color: `#${(shines && !glow ? t.emissive : t.color).getHexString()}`,
      metal: t.metalness ?? 0,
      rough: t.roughness ?? 0.5,
      ior: t.ior ?? 1.5,
      coat: t.clearcoat ?? 0,
      coatRough: t.clearcoatRoughness ?? 0,
      clear: t.transmission ?? 0,
      depth: t.transmission && Number.isFinite(t.attenuationDistance) ? t.attenuationDistance * 1000 : 0,
      fuzz: t.sheen ?? 0,
      ...(t.sheen ? { fuzzColor: `#${t.sheenColor.getHexString()}` } : {}),
      glow: shines ? t.emissiveIntensity : 0,
      ...(dressed ? { finish: 'skin', skin, mapping: 'uv' } : { edge: 0.15 }),
    })
  }
  return { materials, images }
}

type Found = Omit<Image, 'id'>

/** The bytes of a picture: as they are in the file when that is possible, and drawn again as a PNG when it isn't. */
async function pictureOf(texture: Texture, gltf: GLTF | undefined, beside: Map<string, File>): Promise<Found | undefined> {
  const at = gltf?.parser.associations.get(texture) as { textures?: number } | undefined
  if (gltf && at?.textures !== undefined) {
    const json = gltf.parser.json as { textures: { source?: number; extensions?: Record<string, { source?: number }> }[]; images: { uri?: string; bufferView?: number; mimeType?: string; name?: string }[] }
    const from = json.textures[at.textures]!
    const source = from.extensions?.EXT_texture_avif?.source ?? from.extensions?.EXT_texture_webp?.source ?? from.source
    const image = source === undefined ? undefined : json.images[source]
    const name = image?.name || `Picture ${(source ?? 0) + 1}`
    if (image?.bufferView !== undefined) return { name, type: image.mimeType ?? 'image/png', bytes: new Uint8Array((await gltf.parser.getDependency('bufferView', image.bufferView)) as ArrayBuffer).slice() }
    if (image?.uri?.startsWith('data:')) return { name, type: /^data:([^;,]+)/.exec(image.uri)?.[1] ?? 'image/png', bytes: new Uint8Array(await (await fetch(image.uri)).arrayBuffer()) }
    const file = image?.uri ? beside.get(plainName(image.uri)) : undefined
    if (file) return { name: file.name, type: file.type || 'image/png', bytes: new Uint8Array(await file.arrayBuffer()) }
  }
  const image = texture.image as (CanvasImageSource & { width: number; height: number }) | undefined
  if (!image || !ready(image)) return undefined
  const canvas = new OffscreenCanvas(image.width, image.height)
  canvas.getContext('2d')!.drawImage(image, 0, 0)
  return { name: texture.name || 'Picture', type: 'image/png', bytes: new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer()) }
}

const ready = (image: unknown): boolean => {
  if (!image) return false
  if (image instanceof HTMLImageElement) return image.complete && image.naturalWidth > 0
  return (image as { width?: number }).width! > 0
}
