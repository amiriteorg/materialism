// What comes out of a CAD file, sorted into parts with names. The reading itself happens in cad.worker.ts.
import { hex } from '../core/color.ts'
import type { Shape } from './shape.ts'
import { joinShapes, makeNormals, pick } from './shape.ts'

interface Face {
  first: number
  last: number
  color: number[] | null
}
interface OcctMesh {
  name: string
  color?: number[]
  brep_faces: Face[]
  attributes: { position: { array: number[] }; normal?: { array: number[] } }
  index: { array: number[] }
}
interface OcctNode {
  name: string
  meshes: number[]
  children: OcctNode[]
}
export interface OcctResult {
  success: boolean
  root: OcctNode
  meshes: OcctMesh[]
}
export interface Occt {
  ReadStepFile(file: Uint8Array, options: object): OcctResult
  ReadIgesFile(file: Uint8Array, options: object): OcctResult
  ReadBrepFile(file: Uint8Array, options: object): OcctResult
}

export interface CadPart {
  name: string
  path: string[]
  color?: string
  shape: Omit<Shape, 'id'>
}
export interface CadNode {
  name: string
  part?: number
  children: CadNode[]
}
export interface CadRequest {
  bytes: Uint8Array
  kind: 'step' | 'iges' | 'brep'
  /** What a part is called when the file has no name for it. */
  name: string
  /** The largest step between two triangles, in degrees. */
  angle: number
  base: string
}
export type CadAnswer = { ok: true; parts: CadPart[]; tree: CadNode[] } | { ok: false; error: string }

/** STEP breaks long lines inside of names. And these words are what the library writes when a thing has no name. */
const nameOf = (raw: string): string => {
  const name = raw.replace(/[\r\n]+/g, '').trim()
  return /^(solid|compound|compsolid|shell|face|wire|edge)$/i.test(name) ? '' : name
}

export function arrange(result: OcctResult, file = 'Part'): { parts: CadPart[]; tree: CadNode[] } {
  const parts: CadPart[] = []
  const colorOf = (c: number[] | null | undefined): string | undefined => (c ? hex(c) : undefined)

  const add = (name: string, path: string[], shape: Omit<Shape, 'id'>, color: string | undefined): number => {
    parts.push({ name, path: [...path, name], shape, ...(color ? { color } : {}) })
    return parts.length - 1
  }

  const visit = (node: OcctNode, path: string[]): CadNode[] => {
    const name = nameOf(node.name)
    const meshes = node.meshes.map((i) => result.meshes[i]!).filter((m) => m.index.array.length > 0)
    const below = node.children.flatMap((c) => visit(c, name ? [...path, name] : path))
    const own: CadNode[] = []
    // Every solid with a name is a part, also when ten screws have the same name. The ones without a name belong together
    const nameless = meshes.filter((m) => !nameOf(m.name))
    const groups: [string, OcctMesh[]][] = meshes.filter((m) => nameOf(m.name)).map((m) => [nameOf(m.name), [m]])
    if (nameless.length > 0) groups.push([name || file, nameless])
    const inside = groups.length > 1 && name ? [...path, name] : path
    for (const [label, group] of groups) {
      const shape = joinShapes(group.map(toShape))
      const whole = colorOf(group[0]!.color)
      // Faces that were given a colour of their own become a part of their own
      const byColor = new Map<string, number[]>()
      let offset = 0
      for (const m of group) {
        for (const f of m.brep_faces) {
          const c = colorOf(f.color) ?? colorOf(m.color) ?? whole ?? ''
          const list = byColor.get(c) ?? []
          for (let t = f.first; t <= f.last; t++) list.push(offset + t)
          byColor.set(c, list)
        }
        offset += m.index.array.length / 3
      }
      if (byColor.size < 2) {
        own.push({ name: label, part: add(label, inside, shape, [...byColor.keys()][0] || whole), children: [] })
        continue
      }
      const sorted = [...byColor].sort((a, b) => b[1].length - a[1].length)
      sorted.forEach(([c, triangles], i) => {
        const partName = i === 0 ? label : `${label}, colour ${i + 1}`
        own.push({ name: partName, part: add(partName, inside, pick(shape, triangles), c || whole), children: [] })
      })
    }
    if (below.length === 0 && groups.length < 2) return own
    if (!name && own.length === 0) return below
    return [{ name: name || 'Group', children: [...own, ...below] }]
  }
  const tree = visit(result.root, [])
  return { parts, tree }
}

function toShape(m: OcctMesh): Omit<Shape, 'id' | 'box'> {
  const positions = turn(m.attributes.position.array)
  const indices = Uint32Array.from(m.index.array)
  const faces = Uint32Array.from(m.brep_faces, (f) => f.first)
  if (!m.attributes.normal) return { ...makeNormals(positions, indices), faces }
  return { positions, normals: turn(m.attributes.normal.array), indices, faces }
}

/** CAD files have Z upwards. Here Y points up, and the front (-Y there) looks towards the viewer. */
function turn(xyz: number[]): Float32Array {
  const out = new Float32Array(xyz.length)
  for (let i = 0; i < xyz.length; i += 3) {
    out[i] = xyz[i]!
    out[i + 1] = xyz[i + 2]!
    out[i + 2] = -xyz[i + 1]!
  }
  return out
}
