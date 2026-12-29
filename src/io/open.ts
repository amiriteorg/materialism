// Opens the files that people have: CAD files through a worker, 3D files through three.js.
import { newId } from '../core/id.ts'
import { emptyBox, identity, transformBox, union } from '../core/math.ts'
import { MISSING } from '../core/missing.ts'
import type { NewPart } from '../core/project.ts'
import type { Mat4, Material, ModelFile, Node } from '../core/types.ts'
import type { CadAnswer, CadNode, CadRequest } from './cad.ts'
import type { Image } from './file.ts'
import type { Shape } from './shape.ts'
import { boxOf, joinShapes, makeNormals, outward } from './shape.ts'

export interface Opened {
  file: ModelFile
  parts: NewPart[]
  tree: Node[]
  shapes: Shape[]
  /** The materials and pictures that the file has itself. */
  materials?: Record<string, Material>
  images?: Image[]
  triangles: number
}

export const CAD = ['step', 'stp', 'iges', 'igs', 'brep', 'brp']
export const MESH = ['glb', 'gltf', 'obj', 'stl', 'ply', '3mf', 'fbx', 'usdz', 'dae']
export const MODELS = [...CAD, ...MESH]

export const endingOf = (name: string): string => /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? ''

export interface OpenOptions {
  /** The largest step between two triangles on a curve, in degrees. */
  angle?: number
  /** For files that don't say how large a unit is. */
  unit?: number
  up?: 'y' | 'z'
  /** Files that belong to it, such as the pictures beside a .gltf. */
  beside?: Map<string, File>
}

export async function openModel(file: File, options: OpenOptions = {}): Promise<Opened> {
  const ending = endingOf(file.name)
  if (CAD.includes(ending)) return openCad(file, ending, options)
  if (MESH.includes(ending)) return openMesh(file, ending, options)
  throw new Error(`Materialism can't open .${ending} files. It opens ${MODELS.map((m) => `.${m}`).join(', ')}.`)
}

async function openCad(file: File, ending: string, options: OpenOptions): Promise<Opened> {
  const kind = ending.startsWith('st') ? 'step' : ending.startsWith('ig') ? 'iges' : 'brep'
  const bytes = new Uint8Array(await file.arrayBuffer())
  const worker = new Worker(new URL('./cad.worker.ts', import.meta.url), { type: 'module' })
  try {
    const answer = await new Promise<CadAnswer>((done, failed) => {
      worker.onmessage = (e: MessageEvent<CadAnswer>) => done(e.data)
      // It has no message at all when the reader itself didn't come
      worker.onerror = (e) => failed(new Error(e.message === undefined ? MISSING : e.message || 'The CAD reader stopped. The file may be too large for the memory of a browser tab.'))
      worker.postMessage({ bytes, kind, name: file.name.replace(/\.[^.]+$/, ''), angle: options.angle ?? 15, base: document.baseURI } satisfies CadRequest, [bytes.buffer])
    })
    if (!answer.ok) throw new Error(answer.error)
    const shapes = answer.parts.map((p) => ({ ...p.shape, id: newId('s') }))
    const label = (n: CadNode): Node => ({ id: newId('n'), name: n.name, ...(n.part === undefined ? {} : { part: String(n.part) }), children: n.children.map(label) })
    return {
      file: { id: newId('f'), name: file.name, up: 'z', scale: 1 },
      parts: answer.parts.map((p, i) => ({ name: p.name, path: p.path, shape: shapes[i]!.id, matrix: identity(), ...(p.color ? { color: p.color } : {}) })),
      tree: answer.tree.map(label),
      shapes,
      triangles: shapes.reduce((n, s) => n + s.indices.length / 3, 0),
    }
  } finally {
    worker.terminate()
  }
}

async function openMesh(file: File, ending: string, options: OpenOptions): Promise<Opened> {
  const { readScene } = await import('./mesh.ts')
  const { root, unit, up, materials, images } = await readScene(file, ending, options.beside ?? new Map())
  const { Matrix4, Color } = await import('three')
  root.updateMatrixWorld(true)
  const scale = options.unit ?? unit
  const turn = (options.up ?? up) === 'z' ? new Matrix4().set(scale, 0, 0, 0, 0, 0, scale, 0, 0, -scale, 0, 0, 0, 0, 0, 1) : new Matrix4().makeScale(scale, scale, scale)
  const shapes: Shape[] = []
  const parts: NewPart[] = []
  const known = new Map<string, string>()

  const visit = (o: import('three').Object3D, path: string[]): Node[] => {
    if (!o.visible) return []
    const mesh = o as import('three').Mesh
    // Collada files may have things without a name
    const name = ((o.name as string | null) ?? '').trim()
    const own: Node[] = []
    if (mesh.isMesh && mesh.geometry.getAttribute('position')) {
      const theirs = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      const groups = mesh.geometry.groups.length > 0 && Array.isArray(mesh.material) ? mesh.geometry.groups : [{ start: 0, count: Infinity, materialIndex: 0 }]
      const fresh: Shape[] = []
      for (const group of groups) {
        const material = theirs[group.materialIndex ?? 0]
        const key = `${mesh.geometry.uuid} ${group.start} ${group.count}`
        let shape = known.get(key)
        if (!shape) {
          const s = shapeFrom(mesh.geometry, group.start, group.count)
          if (!s) continue
          shape = newId('s')
          fresh.push({ ...s, id: shape })
          known.set(key, shape)
        }
        const partName = groups.length > 1 && material?.name ? `${name || 'Part'}, ${material.name}` : name || material?.name || 'Part'
        const color = (material as { color?: import('three').Color } | undefined)?.color
        const matrix = new Matrix4().multiplyMatrices(turn, mesh.matrixWorld)
        parts.push({ name: partName, path: [...path, partName], shape, matrix: [...matrix.elements] as Mat4, ...(material && materials[material.uuid] ? { material: material.uuid } : {}), ...(color instanceof Color ? { color: `#${color.getHexString()}` } : {}) })
        own.push({ id: newId('n'), name: partName, part: String(parts.length - 1), children: [] })
      }
      if (fresh.length > 0) outward(fresh)
      shapes.push(...fresh)
    }
    const below = o.children.flatMap((c) => visit(c, name ? [...path, name] : path))
    if (below.length === 0) return own
    if (!name && own.length === 0) return below
    if (own.length === 0 && below.length === 1) return below
    return [{ id: newId('n'), name: name || 'Group', children: [...own, ...below] }]
  }
  const tree = visit(root, [])
  if (parts.length === 0) throw new Error('There are no surfaces in this file.')
  settle(parts, shapes)
  return { file: { id: newId('f'), name: file.name, up: options.up ?? up, scale }, parts, tree, shapes, materials, images, triangles: parts.reduce((n, p) => n + shapes.find((s) => s.id === p.shape)!.indices.length / 3, 0) }
}

/** Mesh files are often in metres or in no unit at all. A product smaller than 5 mm or larger than 50 m gets a sensible size. */
function settle(parts: NewPart[], shapes: Shape[]): void {
  const byId = new Map(shapes.map((s) => [s.id, s]))
  const whole = parts.map((p) => transformBox(p.matrix, byId.get(p.shape)!.box)).reduce(union, emptyBox())
  const size = Math.max(...whole.max.map((x, i) => x - whole.min[i]!))
  if (!Number.isFinite(size) || size <= 0) throw new Error('The surfaces in this file have no size.')
  if (size >= 5 && size <= 50000) return
  const k = 200 / size
  for (const p of parts) p.matrix = p.matrix.map((x, i) => (i % 4 === 3 ? x : x * k))
}

function shapeFrom(g: import('three').BufferGeometry, start: number, count: number): Omit<Shape, 'id'> | null {
  const position = g.getAttribute('position')
  const normal = g.getAttribute('normal')
  const uv = g.getAttribute('uv')
  const total = g.index ? g.index.count : position.count
  const end = Math.min(total, start + count)
  if (end - start < 3) return null
  const map = new Map<number, number>()
  const indices = new Uint32Array(Math.floor((end - start) / 3) * 3)
  for (let i = 0; i < indices.length; i++) {
    const from = g.index ? g.index.getX(start + i) : start + i
    let to = map.get(from)
    if (to === undefined) {
      to = map.size
      map.set(from, to)
    }
    indices[i] = to
  }
  const read = (a: import('three').BufferAttribute | import('three').InterleavedBufferAttribute, size: number): Float32Array => {
    const out = new Float32Array(map.size * size)
    for (const [from, to] of map) for (let k = 0; k < size; k++) out[to * size + k] = a.getComponent(from, k)
    return out
  }
  const positions = read(position, 3)
  if (!normal) {
    // Each triangle gets corners of its own here, so the map has to follow
    const made = makeNormals(positions, indices)
    const own = uv ? read(uv, 2) : undefined
    const uvs = own && new Float32Array(indices.length * 2).map((_, i) => own[indices[i >> 1]! * 2 + (i & 1)]!)
    return { ...made, box: boxOf(made.positions), ...(uvs ? { uvs } : {}) }
  }
  return joinShapes([{ positions, normals: read(normal, 3), indices, ...(uv ? { uvs: read(uv, 2) } : {}) }])
}
