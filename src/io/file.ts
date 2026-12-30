// The project file: a zip with project.json, the shapes of the parts and the pictures. Anything can unpack it, and
// project.json can be read by eye.
import { strFromU8, strToU8, unzip, zip } from 'three/examples/jsm/libs/fflate.module.js'
import { cleanProject } from '../core/clean.ts'
import { SKIN_PICTURES } from '../core/materials.ts'
import type { Material, Project } from '../core/types.ts'
import { boxOf } from './shape.ts'
import type { Shape } from './shape.ts'

export interface Image {
  id: string
  name: string
  type: string
  bytes: Uint8Array
}

export interface Assets {
  shapes: Map<string, Shape>
  images: Map<string, Image>
}

export const noAssets = (): Assets => ({ shapes: new Map(), images: new Map() })
export const ENDING = '.materialism'
/** Phones add .zip to it, and a number when there is already one with that name. */
export const isProject = (name: string): boolean => /\.materialism([ -]?\(?\d+\)?)?(\.zip)?$/i.test(name)

export function usedShapes(p: Project): Set<string> {
  return new Set(Object.values(p.parts).map((part) => part.shape))
}

export const imagesOf = (m: Material): string[] => [m.image, ...SKIN_PICTURES.map((k) => m.skin?.[k])].filter((id) => id !== undefined)

export function usedImages(p: Project): Set<string> {
  return new Set([
    ...p.labels.map((l) => l.image),
    ...Object.values(p.materials).flatMap(imagesOf),
    ...p.lights.flatMap((l) => (l.image ? [l.image] : [])),
  ])
}

const MAGIC = 0x4d54524c // MTRL
/** More than this doesn't fit into a tab. */
const MOST = 4e9

/** Corners, normals, map and triangles, one after the other. */
export function writeShape(s: Shape): Uint8Array {
  const vertices = s.positions.length / 3
  const head = new Uint32Array([MAGIC, 1, vertices, s.indices.length, s.uvs ? 1 : 0, s.faces?.length ?? 0])
  const parts = [head, s.positions, s.normals, ...(s.uvs ? [s.uvs] : []), s.indices, ...(s.faces ? [s.faces] : [])]
  const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0))
  let at = 0
  for (const p of parts) {
    out.set(new Uint8Array(p.buffer, p.byteOffset, p.byteLength), at)
    at += p.byteLength
  }
  return out
}

export function readShape(id: string, bytes: Uint8Array): Shape {
  const damaged = new Error('A shape in this file is damaged.')
  const own = bytes.slice().buffer
  if (own.byteLength < 24) throw damaged
  const head = new Uint32Array(own, 0, 6)
  const [magic, version, vertices, corners, hasUv, faceCount] = head as unknown as [number, number, number, number, number, number]
  if (magic !== MAGIC || version !== 1 || vertices === 0 || corners === 0 || corners % 3 !== 0) throw damaged
  const size = 24 + vertices * 24 + (hasUv ? vertices * 8 : 0) + corners * 4 + faceCount * 4
  if (size !== own.byteLength) throw damaged
  let at = 24
  const floats = (n: number): Float32Array => {
    const out = new Float32Array(own, at, n)
    at += n * 4
    return out
  }
  const ints = (n: number): Uint32Array => {
    const out = new Uint32Array(own, at, n)
    at += n * 4
    return out
  }
  const positions = floats(vertices * 3)
  const normals = floats(vertices * 3)
  const uvs = hasUv ? floats(vertices * 2) : undefined
  const indices = ints(corners)
  for (const i of indices) if (i >= vertices) throw damaged
  for (const numbers of [positions, normals, uvs ?? []]) for (const x of numbers) if (!Number.isFinite(x)) throw damaged
  const faces = faceCount ? ints(faceCount) : undefined
  return { id, positions, normals, indices, box: boxOf(positions), ...(uvs ? { uvs } : {}), ...(faces ? { faces } : {}) }
}

export function saveProject(p: Project, assets: Assets): Promise<Uint8Array> {
  const files: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = {}
  const images: Record<string, { name: string; type: string }> = {}
  for (const id of usedShapes(p)) {
    const s = assets.shapes.get(id)
    if (s) files[`shapes/${id}.bin`] = writeShape(s)
  }
  for (const id of usedImages(p)) {
    const i = assets.images.get(id)
    if (!i) continue
    files[`images/${id}`] = [i.bytes, { level: 0 }]
    images[id] = { name: i.name, type: i.type }
  }
  files['project.json'] = strToU8(JSON.stringify({ ...p, images }, null, 1))
  return new Promise((done, failed) => zip(files, { level: 6 }, (error, data) => (error ? failed(error) : done(data))))
}

export async function openProject(bytes: Uint8Array): Promise<{ project: Project; assets: Assets }> {
  let total = 0
  let reason = 'This is not a Materialism project, or it is damaged.'
  const files = await new Promise<Record<string, Uint8Array>>((done, failed) =>
    unzip(
      bytes,
      {
        // The size is known before anything is unpacked. A small file that would fill the memory isn't a project
        filter: (f) => {
          if (!/^(project\.json|shapes\/[\w-]+\.bin|images\/[\w-]+)$/.test(f.name)) return false
          total += f.originalSize
          if (total > MOST || (total > 1e8 && total > bytes.length * 200)) throw new Error((reason = 'This project would need more memory than a browser tab has.'))
          return true
        },
      },
      (error, data) => (error ? failed(new Error(reason)) : done(data)),
    ),
  )
  const text = files['project.json']
  if (!text) throw new Error('This is not a Materialism project: it has no project.json.')
  let raw: Record<string, unknown>
  try {
    raw = Object(JSON.parse(strFromU8(text))) as Record<string, unknown>
  } catch {
    throw new Error('The project.json in this file is damaged.')
  }
  if (raw.format !== 1) throw new Error('This project was saved by a newer version of Materialism. Update to open it.')
  const assets = noAssets()
  for (const [path, data] of Object.entries(files)) {
    const shape = /^shapes\/([\w-]+)\.bin$/.exec(path)?.[1]
    if (shape) assets.shapes.set(shape, readShape(shape, data))
  }
  for (const [id, info] of Object.entries(Object(raw.images) as Record<string, { name?: unknown; type?: unknown } | null>)) {
    const data = files[`images/${id}`]
    if (data) assets.images.set(id, { id, name: String(info?.name), type: String(info?.type), bytes: data })
  }
  return { project: cleanProject(raw, (id) => assets.shapes.has(id), (id) => assets.images.has(id)), assets }
}
