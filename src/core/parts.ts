// Which part in a newer version of a file is which part of the old one. This is what keeps the materials when the CAD
// file changes.
import type { Box } from './math.ts'
import type { Node } from './types.ts'

/** A part as it comes out of a file. */
export interface Incoming {
  name: string
  path: string[]
  box: Box
  triangles: number
}

export interface Known extends Incoming {
  id: string
}

export interface Match {
  /** The old id for each incoming part, or null for a new one. */
  ids: (string | null)[]
  gone: string[]
  /** Parts that were recognised by their place and size, because their name had changed. */
  renamed: { id: string; from: string; to: string }[]
}

/** An underline counts as a space: some programs write it for one, and so did this one before it kept the names of a GLB file. */
const tidy = (name: string): string => name.trim().toLowerCase().replace(/[\s_]+/g, ' ')
/** After these a number is a norm or a length, and not a count: "DIN_912", "M3_x_10". An accent can be a letter of its own. */
const NORM = /(?:(?:^|[^\p{L}\p{M}])(?:din|iso|en|ansi)|\d[\s_-]?x)$/iu
/** The same for a number that a person wrote: "Bolt M4", "M3x10", "DIN 912". */
const SIZE = /(?:(?:^|[^\p{L}\p{M}])(?:din|iso|en|ansi|\p{L})|\dx)$/iu

/** Without the number that a CAD program gives to copies and versions: "Screw.001", "Screw:2", "Screw (3)", "Screw v4". */
function first(name: string): string {
  const all = name.trim()
  const words = all.replace(/(?:[.:]\d+|\(\d+\)|\sv\d+)$/i, '')
  if (words !== all) return words.trim()
  const rest = all.replace(/[_-]\d+$/, '')
  return NORM.test(rest) ? all : rest
}
/** Also without the number that people write: "Foot 1" and "Foot 2" are both a foot. A name as long as a story stays as it is. */
function bare(name: string): string {
  if (name.length > 200) return name
  const one = first(name)
  const words = one.replace(/[\s.:_-]?\d+$/, '')
  return SIZE.test(words) ? one : words
}
export const withoutNumber = (name: string): string => tidy(first(name))
export const stem = (name: string): string => tidy(bare(name))

function likeness(a: Incoming, b: Incoming): number {
  let apart = 0
  let size = 0
  for (let i = 0; i < 3; i++) {
    apart += Math.abs(a.box.min[i]! - b.box.min[i]!) + Math.abs(a.box.max[i]! - b.box.max[i]!)
    size += a.box.max[i]! - a.box.min[i]! + (b.box.max[i]! - b.box.min[i]!)
  }
  return size === 0 ? 0 : 1 - apart / size
}

export function matchParts(old: Known[], incoming: Incoming[]): Match {
  const ids: (string | null)[] = incoming.map(() => null)
  const left = new Map(old.map((o) => [o.id, o]))
  const renamed: Match['renamed'] = []
  const open = (): number[] => ids.flatMap((id, i) => (id === null ? [i] : []))

  // Of several parts with the same key, the ones that lie closest to where they were belong together
  const byKey = (key: (p: Incoming) => string): void => {
    const groups = new Map<string, { old: Known[]; now: number[] }>()
    for (const o of left.values()) {
      const k = key(o)
      groups.set(k, groups.get(k) ?? { old: [], now: [] })
      groups.get(k)!.old.push(o)
    }
    for (const i of open()) groups.get(key(incoming[i]!))?.now.push(i)
    for (const g of groups.values()) {
      const pairs = g.old.flatMap((o) => g.now.map((i) => ({ o, i, like: likeness(o, incoming[i]!) }))).sort((a, b) => b.like - a.like)
      for (const { o, i } of pairs) {
        if (ids[i] !== null || !left.has(o.id)) continue
        ids[i] = o.id
        left.delete(o.id)
      }
    }
  }
  byKey((p) => p.path.map(tidy).join('/'))
  byKey((p) => tidy(p.name))
  byKey((p) => withoutNumber(p.name))

  // A part with another name in the same place, of the same size
  const pairs = [...left.values()].flatMap((o) => open().map((i) => ({ o, i, like: likeness(o, incoming[i]!) }))).filter((p) => p.like > 0.9)
  pairs.sort((a, b) => b.like - a.like)
  for (const { o, i } of pairs) {
    if (ids[i] !== null || !left.has(o.id)) continue
    ids[i] = o.id
    left.delete(o.id)
    renamed.push({ id: o.id, from: o.name, to: incoming[i]!.name })
  }
  return { ids, gone: [...left.keys()], renamed }
}

/** From this many on, copies share a row. Fewer are quicker to read one by one. */
const MANY = 5

/** Names that a program gives when nobody else did. Things that are called that can be anything. */
const SAYS_NOTHING = /^(?:(?:default|unnamed|untitled|new|import(?:ed)?) ?)*(?:|solid|body|bodies|part|mesh|object|obj|node|component|shape|cube|box|cylinder|sphere|cone|torus|plane|circle|curve|surface|group|assembly|asm|compound|extru(?:de|sion)|revolve|pad|pocket|sweep|loft|fillet|chamfer|boss|cut|fusion|feature|geometry|primitive|element|item|layer|product|instance|default|unnamed|untitled|teil|körper|volumenkörper|baugruppe|del|legeme)$/

/** A row that stands for several rows: copies of one thing, such as the balusters of a railing. */
export interface Row extends Node {
  copies?: true
  children: Row[]
}

/**
 * The list of parts with one row for all copies of a thing. Copies lie in the same group and have names that only differ in
 * their number. When the name says nothing, `kind` has to be the same too: a list of different things that are all called
 * "Solid" stays a list. Only what is shown changes, not the project.
 */
export function withCopies(nodes: Node[], kind: (part: string) => string | number): Row[] {
  const kinds = new Map<Node, string>()
  const kindOf = (n: Node): string => {
    let k = kinds.get(n)
    if (k === undefined) kinds.set(n, (k = `${n.part === undefined ? '' : kind(n.part)}${n.children.length ? `(${n.children.map(kindOf).join()})` : ''}`))
    return k
  }
  const alike = new Map<string, Node[]>()
  const keyOf = (n: Node): string => {
    const name = stem(n.name)
    return SAYS_NOTHING.test(name) ? `${name} ${kindOf(n)}` : name
  }
  for (const n of nodes) alike.set(keyOf(n), [...(alike.get(keyOf(n)) ?? []), n])
  const row = (n: Node): Row => ({ ...n, children: withCopies(n.children, kind) })
  return nodes.flatMap((n): Row[] => {
    const all = alike.get(keyOf(n))!
    if (all.length < MANY || stem(n.name) === '') return [row(n)]
    if (all[0] !== n) return []
    // "Shelf 2 (1)" to "Shelf 2 (5)" are the second shelf
    const same = all.every((x) => withoutNumber(x.name) === withoutNumber(n.name))
    const name = all.every((x) => x.name === n.name) ? n.name : same ? first(n.name) : bare(n.name)
    return [{ id: `copies of ${keyOf(n)}`, name, copies: true, children: all.map(row) }]
  })
}
