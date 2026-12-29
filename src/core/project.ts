// Everything a person can do to a project. Each function takes a project and gives back a new one.
import { NEUTRAL } from './grade.ts'
import { PLAIN_GREY, guess } from './guess.ts'
import { newId } from './id.ts'
import { studio } from './light.ts'
import { clamp } from './math.ts'
import { cleanMaterial, fromColor, fromPreset, preset } from './materials.ts'
import type { Preset } from './materials.ts'
import type { Match } from './parts.ts'
import { stem, withoutNumber } from './parts.ts'
import { SCANNED } from './scanned.ts'
import { SCANS } from './scans.ts'
import type { ScanId } from './scans.ts'
import { hasGrain, hasSolidGrain } from './turn.ts'
import type { Camera, Film, Grade, Label, Lamp, Light, Look, Material, ModelFile, Node, Part, Picture, Project, Shot } from './types.ts'

export function newProject(name = 'Untitled'): Project {
  const look: Look = { id: newId('look'), name: 'First look', assign: {}, hidden: [] }
  const light = studio('softboxes').make()
  return {
    format: 1,
    name,
    files: [],
    parts: {},
    tree: [],
    materials: {},
    labels: [],
    looks: [look],
    look: look.id,
    lights: [light],
    light: light.id,
    camera: { position: [260, 180, 460], target: [0, 0, 0], lens: 85, fstop: 0, focus: null },
    shots: [],
    shot: null,
    picture: { width: 2400, height: 1600, dpi: 300, samples: 256, format: 'png', transparent: false },
    film: { seconds: 6, fps: 30, turns: 1, apart: 0, moves: [] },
    grade: NEUTRAL,
  }
}

export const lookOf = (p: Project, id = p.look): Look => p.looks.find((l) => l.id === id) ?? p.looks[0]!
export const lightOf = (p: Project, id = p.light): Light => p.lights.find((l) => l.id === id) ?? p.lights[0]!
export const materialOf = (p: Project, part: string, look = p.look): Material | undefined => p.materials[lookOf(p, look).assign[part] ?? '']
export const partsWith = (p: Project, material: string, look = p.look): string[] => Object.entries(lookOf(p, look).assign).flatMap(([part, m]) => (m === material ? [part] : []))

const editLook = (p: Project, id: string, change: (l: Look) => Look): Project => ({ ...p, looks: p.looks.map((l) => (l.id === id ? change(l) : l)) })

/** Drops materials that no part, in no look, has any more. */
export function sweep(p: Project): Project {
  const used = new Set(p.looks.flatMap((l) => Object.values(l.assign)))
  const all = Object.keys(p.materials)
  if (all.every((id) => used.has(id))) return p
  return { ...p, materials: Object.fromEntries(Object.entries(p.materials).filter(([id]) => used.has(id))) }
}

/** Puts one material on some parts. They share it from then on: changing it changes them all. */
export function assign(p: Project, parts: string[], material: string): Project {
  const known = parts.filter((id) => p.parts[id])
  if (!p.materials[material] || known.length === 0) return p
  const next = editLook(p, p.look, (l) => ({ ...l, assign: { ...l.assign, ...Object.fromEntries(known.map((id) => [id, material])) } }))
  return sweep(next)
}

/** Takes a material from the library. A project that already has it untouched uses that one again. */
export function assignPreset(p: Project, parts: string[], from: Preset): Project {
  const fresh = fromPreset(from)
  const same = Object.values(p.materials).find((m) => sameMaterial(m, fresh))
  if (same) return assign(p, parts, same.id)
  return assign({ ...p, materials: { ...p.materials, [fresh.id]: fresh } }, parts, fresh.id)
}

/** The pattern and the pictures of a file are lists of values themselves. */
export const sameValue = (a: unknown, b: unknown): boolean => a === b || (typeof a === 'object' && typeof b === 'object' && JSON.stringify(a) === JSON.stringify(b))

export function sameMaterial(a: Material, b: Material): boolean {
  const { id: _a, ...x } = a
  const { id: _b, ...y } = b
  const keys = new Set([...Object.keys(x), ...Object.keys(y)])
  // Without a grain there is nothing that could follow, and materials of older projects don't
  if (!hasGrain(a) && !hasSolidGrain(a)) keys.delete('follows')
  return [...keys].every((k) => sameValue((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k]))
}

/** What makes a material the photographed one, in the colour that was measured. */
export function scanned(m: Material, scan: string): Partial<Material> {
  const last = m.finish === 'scan' && m.scan ? SCANNED[m.scan] : undefined
  const next = SCANNED[scan]!
  return { finish: 'scan', scan, finishSize: SCANS[scan as ScanId].size, finishDepth: 0.5, metal: 0, rough: next.rough, ...(!last || last.color === m.color ? { color: next.color } : {}) }
}

export function changeMaterial(p: Project, id: string, change: Partial<Material>): Project {
  const old = p.materials[id]
  if (!old) return p
  const next = { ...old, ...change, id }
  // A grain that is new has no look yet that has to stay
  const grained = (m: Material): boolean => hasGrain(m) || hasSolidGrain(m)
  if (!('follows' in change) && !grained(old) && grained(next)) next.follows = true
  return { ...p, materials: { ...p.materials, [id]: next } }
}

/** Gives some parts a copy of their material, so that they can change without the others. */
/**
 * The parts of the same file that are the same thing, such as all M3 screws: the same name, or names that only end in
 * another number and shapes with as many triangles ("Foot 1" and "Foot 2", but not "M3 x 5" and "M3 x 10").
 */
export function alike(p: Project, id: string, triangles: (shape: string) => number): string[] {
  const one = p.parts[id]
  if (!one) return []
  const size = triangles(one.shape)
  return Object.values(p.parts)
    .filter((x) => x.file === one.file && (withoutNumber(x.name) === withoutNumber(one.name) || (stem(x.name) === stem(one.name) && triangles(x.shape) === size)))
    .map((x) => x.id)
}

export function separate(p: Project, parts: string[]): Project {
  const from = materialOf(p, parts[0] ?? '')
  if (!from) return p
  const copy = { ...from, id: newId('m'), name: nextName(from.name, Object.values(p.materials).map((m) => m.name)) }
  return assign({ ...p, materials: { ...p.materials, [copy.id]: copy } }, parts, copy.id)
}

export function nextName(name: string, taken: string[]): string {
  if (!taken.includes(name)) return name
  const stem = name.replace(/ \d+$/, '')
  for (let i = 2; ; i++) if (!taken.includes(`${stem} ${i}`)) return `${stem} ${i}`
}

export function hideParts(p: Project, parts: string[], hidden: boolean): Project {
  return editLook(p, p.look, (l) => ({ ...l, hidden: hidden ? [...new Set([...l.hidden, ...parts])] : l.hidden.filter((id) => !parts.includes(id)) }))
}

export interface NewPart extends Omit<Part, 'id' | 'file'> {
  id?: string
  /** The material that the file has for it: a key of `materials`. */
  material?: string
}

/** Adds a file. `tree` names its parts by their place in `parts`. */
export function addFile(p: Project, file: ModelFile, parts: NewPart[], tree: Node[], own: Record<string, Material> = {}): Project {
  const made = parts.map(({ material: _, ...part }) => ({ ...part, id: part.id ?? newId('p'), file: file.id }))
  const materials = { ...p.materials }
  const first: Record<string, string> = {}
  // Parts with the same colour or the same kind of name share a material, as a person would do it
  const shared = new Map<string, string>()
  for (const [i, part] of made.entries()) {
    const brought = own[parts[i]!.material ?? '']
    const thought = brought ? null : guess(part.name, part.color)
    const key = brought ? `own ${parts[i]!.material}` : thought ? `${thought.preset} ${thought.tint?.color}` : `color ${part.color ?? PLAIN_GREY}`
    let id = shared.get(key)
    if (!id) {
      const m = brought ?? (thought ? { ...fromPreset(preset(thought.preset)), ...thought.tint } : fromColor(part.color ?? PLAIN_GREY))
      const known = Object.values(materials).find((x) => sameMaterial(x, m))
      id = known?.id ?? m.id
      if (!known) materials[m.id] = m
      shared.set(key, id)
    }
    first[part.id] = id
  }
  const label = (n: Node): Node => ({ ...n, part: n.part === undefined ? undefined : made[Number(n.part)]!.id, children: n.children.map(label) })
  return {
    ...p,
    name: p.files.length === 0 && p.name === 'Untitled' ? file.name.replace(/\.[^.]+$/, '') : p.name,
    files: [...p.files, file],
    parts: { ...p.parts, ...Object.fromEntries(made.map((part) => [part.id, part])) },
    tree: [...p.tree, ...tree.map(label)],
    materials,
    looks: p.looks.map((l) => ({ ...l, assign: { ...l.assign, ...first } })),
  }
}

/** What each part got as a guess. A part never changes, so it is worked out once. */
const thoughts = new WeakMap<Part, Material | null>()
function thoughtOf(part: Part): Material | null {
  let m = thoughts.get(part)
  if (m === undefined) {
    const thought = guess(part.name, part.color)
    thoughts.set(part, (m = thought && { ...fromPreset(preset(thought.preset)), ...thought.tint }))
  }
  return m
}

/** The parts whose material was a guess: it isn't in the file, and nobody has changed it since. */
export function guessed(p: Project): string[] {
  const { assign } = lookOf(p)
  return Object.values(p.parts).flatMap((part) => {
    const [m, thought] = [p.materials[assign[part.id] ?? ''], thoughtOf(part)]
    return m && thought && sameMaterial(m, thought) ? [part.id] : []
  })
}

/** Gives parts the plain colour that they have in the file. */
export function asInFile(p: Project, parts: string[]): Project {
  const byColor = new Map<string, string[]>()
  for (const id of parts) {
    const color = p.parts[id]?.color ?? PLAIN_GREY
    byColor.set(color, [...(byColor.get(color) ?? []), id])
  }
  for (const [color, ids] of byColor) {
    const m = fromColor(color)
    const known = Object.values(p.materials).find((x) => sameMaterial(x, m))
    p = assign(known ? p : { ...p, materials: { ...p.materials, [m.id]: m } }, ids, known?.id ?? m.id)
  }
  return p
}

/** Swaps a file for a newer version of it. Known parts keep their material, labels, moves and visibility in every look. */
export function updateFile(p: Project, file: string, parts: NewPart[], tree: Node[], match: Match, own: Record<string, Material> = {}): Project {
  const old = p.files.find((f) => f.id === file)
  if (!old) return p
  const kept = parts.map((part, i) => ({ ...part, id: match.ids[i] ?? newId('p') }))
  const gone = new Set(match.gone)
  const rest = Object.fromEntries(Object.entries(p.parts).filter(([, part]) => part.file !== file))
  const without: Project = {
    ...p,
    files: p.files.filter((f) => f.id !== file),
    parts: rest,
    tree: p.tree.filter((n) => !holds(n, (id) => p.parts[id]?.file === file)),
  }
  const added = addFile({ ...without, materials: p.materials }, old, kept, tree, own)
  // A material with the pictures of the old file gets the ones of the new file. Its other values stay
  for (const part of kept) {
    const fresh = own[part.material ?? '']?.skin
    if (!fresh) continue
    for (const l of p.looks) {
      const m = added.materials[l.assign[part.id] ?? '']
      if (m?.skin) added.materials[m.id] = { ...m, skin: fresh }
    }
  }
  const known = new Set(kept.flatMap((k, i) => (match.ids[i] ? [k.id] : [])))
  const looks = added.looks.map((l, n) => ({
    ...l,
    assign: Object.fromEntries(
      Object.entries(l.assign).flatMap(([id, m]) => (gone.has(id) ? [] : [[id, known.has(id) ? (p.looks[n]!.assign[id] ?? m) : m] as const])),
    ),
    hidden: l.hidden.filter((id) => !gone.has(id)),
  }))
  return sweep({
    ...added,
    looks,
    labels: p.labels.filter((l) => !gone.has(l.part)),
    film: { ...p.film, moves: p.film.moves.map((m) => ({ ...m, parts: m.parts.filter((id) => !gone.has(id)) })).filter((m) => m.parts.length > 0) },
  })
}

function holds(n: Node, test: (part: string) => boolean): boolean {
  return (n.part !== undefined && test(n.part)) || n.children.some((c) => holds(c, test))
}

export const partsIn = (n: Node): string[] => [...(n.part === undefined ? [] : [n.part]), ...n.children.flatMap(partsIn)]

export function removeParts(p: Project, parts: string[]): Project {
  const gone = new Set(parts)
  const prune = (nodes: Node[]): Node[] => nodes.filter((n) => n.part === undefined || !gone.has(n.part)).map((n) => ({ ...n, children: prune(n.children) })).filter((n) => n.part !== undefined || n.children.length > 0)
  const left = Object.fromEntries(Object.entries(p.parts).filter(([id]) => !gone.has(id)))
  const files = new Set(Object.values(left).map((part) => part.file))
  return sweep({
    ...p,
    parts: left,
    files: p.files.filter((f) => files.has(f.id)),
    tree: prune(p.tree),
    labels: p.labels.filter((l) => !gone.has(l.part)),
    looks: p.looks.map((l) => ({ ...l, assign: Object.fromEntries(Object.entries(l.assign).filter(([id]) => !gone.has(id))), hidden: l.hidden.filter((id) => !gone.has(id)) })),
    film: { ...p.film, moves: p.film.moves.map((m) => ({ ...m, parts: m.parts.filter((id) => !gone.has(id)) })).filter((m) => m.parts.length > 0) },
  })
}

// Looks

export function addLook(p: Project, name = 'Look'): Project {
  const from = lookOf(p)
  const look: Look = { ...from, id: newId('look'), name: nextName(name, p.looks.map((l) => l.name)) }
  return { ...p, looks: [...p.looks, look], look: look.id }
}

export function removeLook(p: Project, id: string): Project {
  if (p.looks.length < 2) return p
  const looks = p.looks.filter((l) => l.id !== id)
  const instead = p.look === id ? looks[0]!.id : p.look
  return sweep({ ...p, looks, look: instead, shots: p.shots.map((s) => (s.look === id ? { ...s, look: instead } : s)) })
}

export const renameLook = (p: Project, id: string, name: string): Project => editLook(p, id, (l) => ({ ...l, name }))

// Light

export const changeLight = (p: Project, change: Partial<Light>, id = p.light): Project => ({ ...p, lights: p.lights.map((l) => (l.id === id ? { ...l, ...change, id } : l)) })

export const changeLamp = (p: Project, lamp: string, change: Partial<Lamp>): Project =>
  changeLight(p, { lamps: lightOf(p).lamps.map((l) => (l.id === lamp ? { ...l, ...change, id: lamp } : l)) })

export const addLamp = (p: Project, lamp: Lamp): Project => changeLight(p, { lamps: [...lightOf(p).lamps, lamp] })
export const removeLamp = (p: Project, lamp: string): Project => changeLight(p, { lamps: lightOf(p).lamps.filter((l) => l.id !== lamp) })

export function useLight(p: Project, light: Light): Project {
  const kept = new Set(p.shots.map((s) => s.light))
  return { ...p, lights: [...p.lights.filter((l) => kept.has(l.id)), light], light: light.id }
}

// Labels

export const addLabel = (p: Project, label: Label): Project => ({ ...p, labels: [...p.labels, label] })
export const changeLabel = (p: Project, id: string, change: Partial<Label>): Project => ({ ...p, labels: p.labels.map((l) => (l.id === id ? { ...l, ...change, id } : l)) })
export const removeLabel = (p: Project, id: string): Project => ({ ...p, labels: p.labels.filter((l) => l.id !== id) })

// Camera and shots

export const setCamera = (p: Project, camera: Camera): Project => ({ ...p, camera })
export const setGrade = (p: Project, change: Partial<Grade>): Project => ({ ...p, grade: { ...p.grade, ...change } })
export const setPicture = (p: Project, change: Partial<Picture>): Project => ({ ...p, picture: { ...p.picture, ...change } })
/** The smallest and the largest side of a picture, in points. Graphics cards promise no more. */
export const SIDES = { least: 64, most: 8192 }
/** A size with this shape, as near to the wanted width as the largest and the smallest side allow. */
export function sizeWith(ratio: number, width: number): { width: number; height: number } {
  const w = clamp(width, SIDES.least * Math.max(1, ratio), SIDES.most * Math.min(1, ratio))
  return { width: clamp(Math.round(w), SIDES.least, SIDES.most), height: clamp(Math.round(w / ratio), SIDES.least, SIDES.most) }
}
export const setFilm = (p: Project, change: Partial<Film>): Project => ({ ...p, film: { ...p.film, ...change } })

export function addShot(p: Project, name = 'Camera 1'): Project {
  // The shot keeps the light as it is now, so that later changes for another shot don't touch it
  const light = { ...lightOf(p), id: newId('light') }
  const shot: Shot = { id: newId('shot'), name: nextName(name, p.shots.map((s) => s.name)), camera: p.camera, look: p.look, light: p.light }
  return { ...p, lights: [...p.lights, light], light: light.id, shots: [...p.shots, shot], shot: shot.id }
}

export function openShot(p: Project, id: string): Project {
  const shot = p.shots.find((s) => s.id === id)
  if (!shot) return p
  const light = { ...lightOf(p, shot.light), id: newId('light') }
  const kept = new Set(p.shots.map((s) => s.light))
  return { ...p, camera: shot.camera, look: lookOf(p, shot.look).id, lights: [...p.lights.filter((l) => kept.has(l.id)), light], light: light.id, shot: id }
}

/** Whether a shot is what the picture shows now. The light has another number, because an open shot works on a copy of it. */
export function shotIsNow(p: Project, id: string): boolean {
  const shot = p.shots.find((s) => s.id === id)
  if (!shot) return false
  const told = (camera: Camera, look: string, light: string): string => JSON.stringify([camera, look, { ...lightOf(p, light), id: '' }])
  return told(shot.camera, shot.look, shot.light) === told(p.camera, p.look, p.light)
}

/** Puts the present camera, look and light into a shot. */
export function updateShot(p: Project, id: string): Project {
  const light = { ...lightOf(p), id: newId('light') }
  const shots = p.shots.map((s) => (s.id === id ? { ...s, camera: p.camera, look: p.look, light: p.light } : s))
  const kept = new Set(shots.map((s) => s.light))
  return { ...p, shots, lights: [...p.lights.filter((l) => kept.has(l.id)), light], light: light.id, shot: id }
}

export const renameShot = (p: Project, id: string, name: string): Project => ({ ...p, shots: p.shots.map((s) => (s.id === id ? { ...s, name } : s)) })

export function removeShot(p: Project, id: string): Project {
  const shots = p.shots.filter((s) => s.id !== id)
  const kept = new Set([p.light, ...shots.map((s) => s.light)])
  return { ...p, shots, lights: p.lights.filter((l) => kept.has(l.id)), shot: p.shot === id ? null : p.shot }
}

/** Every look in every shot, for a run of pictures. */
export function sheet(p: Project, looks: string[], shots: string[]): { name: string; look: string; shot: Shot }[] {
  return shots.flatMap((s) => {
    const shot = p.shots.find((x) => x.id === s)
    return shot ? looks.map((l) => ({ name: `${p.name} - ${shot.name} - ${lookOf(p, l).name}`, look: l, shot })) : []
  })
}

export { cleanMaterial }

/**
 * For undo and redo. Looking around is no step of its own, so where the camera stands now stays, unless the step moved the
 * camera itself. The lens, the blur and the sharp spot are steps.
 */
export function whereverTheCameraIs(to: Project, now: Project, step: { before: Project; after: Project }): Project {
  const [a, b] = [step.before.camera, step.after.camera]
  if (a === b) return { ...to, camera: now.camera }
  if (a.position === b.position && a.target === b.target) return { ...to, camera: { ...to.camera, position: now.camera.position, target: now.camera.target } }
  return to
}
