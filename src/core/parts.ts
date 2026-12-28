// Which part in a newer version of a file is which part of the old one. This is what keeps the materials when the CAD
// file changes.
import type { Box } from './math.ts'
import type { Part } from './types.ts'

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
/** CAD programs number copies and versions: "Screw.001", "Screw:2", "Screw (3)". */
export const withoutNumber = (name: string): string => tidy(name.trim().replace(/(?:[.:_-]\d+|\s*\(\d+\)|\s+v\d+)$/i, ''))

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

// Words in part names, and the material that fits. It gives a new model a first look; people change it.
const HINTS: [RegExp, string][] = [
  [/\b(glass|lens|window|scheibe|glas|linse)\b/i, 'glass-clear'],
  [/\b(led|lamp|light|indicator|leuchte)\b/i, 'glow-red'],
  [/\b(screw|bolt|nut|washer|rivet|schraube|mutter)\b/i, 'steel-satin'],
  [/\b(foot|feet|gasket|o-?ring|seal|tyre|tire|rubber|dichtung|gummi)\b/i, 'rubber-black'],
  [/\b(mount|clip|buckle|hinge)\b/i, 'steel-satin'],
  [/\b(strap|leather|leder)\b/i, 'leather-tan'],
  [/\b(grille|mesh|grill)\b/i, 'steel-brushed'],
  [/\b(knob|axle|shaft|bracket|frame|chassis|welle|rahmen)\b/i, 'aluminium-blasted'],
  [/\b(pcb|board|circuit|socket|connector|cone)\b/i, 'plastic-black'],
]

export function hintFor(part: Pick<Part, 'name'>): string | null {
  const name = part.name.replace(/[_.]/g, ' ')
  return HINTS.find(([word]) => word.test(name))?.[1] ?? null
}
