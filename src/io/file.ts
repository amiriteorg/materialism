// The project file: a zip with project.json, the shapes of the parts and the pictures. Anything can unpack it, and
// project.json can be read by eye.
import { strFromU8, strToU8, unzip, zip } from 'three/examples/jsm/libs/fflate.module.js'
import { newId } from '../core/id.ts'
import { SKIN_PICTURES, cleanMaterial } from '../core/materials.ts'
import { newProject } from '../core/project.ts'
import type { Project } from '../core/types.ts'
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

export function usedShapes(p: Project): Set<string> {
  return new Set(Object.values(p.parts).map((part) => part.shape))
}

export function usedImages(p: Project): Set<string> {
  return new Set([
    ...p.labels.map((l) => l.image),
    ...Object.values(p.materials).flatMap((m) => [m.image, ...SKIN_PICTURES.map((k) => m.skin?.[k])].filter((id) => id !== undefined)),
    ...p.lights.flatMap((l) => (l.image ? [l.image] : [])),
  ])
}

const MAGIC = 0x4d54524c // MTRL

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
  const own = bytes.slice().buffer
  const head = new Uint32Array(own, 0, 6)
  const [magic, version, vertices, corners, hasUv, faceCount] = head as unknown as [number, number, number, number, number, number]
  if (magic !== MAGIC || version !== 1) throw new Error('A shape in this file is damaged.')
  const size = 24 + vertices * 24 + (hasUv ? vertices * 8 : 0) + corners * 4 + faceCount * 4
  if (size !== own.byteLength) throw new Error('A shape in this file is damaged.')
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
  for (const i of indices) if (i >= vertices) throw new Error('A shape in this file is damaged.')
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
  const files = await new Promise<Record<string, Uint8Array>>((done, failed) => unzip(bytes, (error, data) => (error ? failed(new Error('This is not a Materialism project, or it is damaged.')) : done(data))))
  const text = files['project.json']
  if (!text) throw new Error('This is not a Materialism project: it has no project.json.')
  let raw: Record<string, unknown>
  try {
    raw = JSON.parse(strFromU8(text)) as Record<string, unknown>
  } catch {
    throw new Error('The project.json in this file is damaged.')
  }
  if (raw.format !== 1) throw new Error('This project was saved by a newer version of Materialism. Update to open it.')
  const assets = noAssets()
  for (const [path, data] of Object.entries(files)) {
    const shape = /^shapes\/([\w-]+)\.bin$/.exec(path)?.[1]
    if (shape) assets.shapes.set(shape, readShape(shape, data))
  }
  const listed = (raw.images ?? {}) as Record<string, { name: string; type: string }>
  for (const [id, info] of Object.entries(listed)) {
    const data = files[`images/${id}`]
    if (data) assets.images.set(id, { id, name: String(info.name), type: String(info.type), bytes: data })
  }
  return { project: repair(raw, assets), assets }
}

/** A file may be old, edited by hand or cut short. What is missing gets its normal value, and what points nowhere goes. */
export function repair(raw: Record<string, unknown>, assets: Assets): Project {
  const plain = newProject()
  const { images: _images, ...rest } = raw
  const p = { ...plain, ...rest } as Project
  const parts = Object.fromEntries(Object.entries(p.parts).filter(([, part]) => assets.shapes.has(part.shape)))
  const materials = Object.fromEntries(Object.entries(p.materials).map(([id, m]) => [id, { ...cleanMaterial(m), id }]))
  const looks = (p.looks.length > 0 ? p.looks : plain.looks).map((l) => ({
    ...l,
    id: l.id ?? newId('look'),
    assign: Object.fromEntries(Object.entries(l.assign ?? {}).filter(([part, m]) => parts[part] && materials[m])),
    hidden: (l.hidden ?? []).filter((id) => parts[id]),
  }))
  const lights = p.lights.length > 0 ? p.lights.map((l) => ({ ...plain.lights[0]!, ...l })) : plain.lights
  const prune = (nodes: Project['tree']): Project['tree'] => nodes.filter((n) => n.part === undefined || parts[n.part]).map((n) => ({ ...n, children: prune(n.children ?? []) }))
  return {
    ...p,
    parts,
    materials,
    looks,
    look: looks.some((l) => l.id === p.look) ? p.look : looks[0]!.id,
    lights,
    light: lights.some((l) => l.id === p.light) ? p.light : lights[0]!.id,
    tree: prune(p.tree),
    labels: p.labels.filter((l) => parts[l.part] && assets.images.has(l.image)),
    camera: { ...plain.camera, ...p.camera },
    picture: { ...plain.picture, ...p.picture },
    film: { ...plain.film, ...p.film },
  }
}
