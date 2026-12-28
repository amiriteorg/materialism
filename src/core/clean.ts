// A project file may be old, edited by hand, cut short, or made to do harm. Every value is read on its own here: what is
// missing or impossible gets its normal value, and what points nowhere goes.
import { newId } from './id.ts'
import { studio } from './light.ts'
import { cleanMaterial } from './materials.ts'
import { clamp, distance, identity, length } from './math.ts'
import { newProject } from './project.ts'
import { cleanOptics } from './optics.ts'
import type { Camera, Film, Flow, Grade, Label, Lamp, Light, Look, Material, Move, Node, Part, Picture, Project, Shot, Vec3 } from './types.ts'

type Raw = Record<string, unknown>
const has = (o: object, key: unknown): key is string => typeof key === 'string' && Object.hasOwn(o, key)
const raw = (v: unknown): Raw => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {})
const list = (v: unknown, most = 100000): Raw[] => (Array.isArray(v) ? v.slice(0, most).map(raw) : [])
const names = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [])
const num = (v: unknown, normal: number, lo = -1e7, hi = 1e7): number => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : normal)
const text = (v: unknown, normal: string): string => (typeof v === 'string' ? v.slice(0, 1000) : normal)
const color = (v: unknown, normal: string): string => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : normal)
const yes = (v: unknown, normal: boolean): boolean => (typeof v === 'boolean' ? v : normal)
const one = <T extends string>(v: unknown, all: readonly T[], normal: T): T => (all.includes(v as T) ? (v as T) : normal)
const numbers = (v: unknown, count: number): number[] | null => (Array.isArray(v) && v.length === count && v.every((x) => typeof x === 'number' && Math.abs(x) < 1e12) ? (v as number[]) : null)
const vec = <T>(v: unknown, normal: T): Vec3 | T => (numbers(v, 3) as Vec3 | null) ?? normal
const id = (v: unknown, kind: string): string => (typeof v === 'string' && /^[\w-]{1,80}$/.test(v) ? v : newId(kind))
/** Two things with the same name would be changed and deleted together. The first one keeps it. */
function apart<T extends { id: string }>(all: T[], kind: string): T[] {
  const seen = new Set<string>()
  return all.map((x) => {
    const own = seen.has(x.id) ? { ...x, id: newId(kind) } : x
    seen.add(own.id)
    return own
  })
}

function camera(v: unknown, plain: Camera): Camera {
  const r = raw(v)
  const position = vec(r.position, plain.position)
  const target = vec(r.target, plain.target)
  const optics = cleanOptics(r.optics)
  return {
    ...(distance(position, target) > 0 ? { position, target } : { position: plain.position, target: plain.target }),
    lens: num(r.lens, plain.lens, 5, 2000),
    fstop: num(r.fstop, plain.fstop, 0, 128),
    focus: vec(r.focus, null),
    ...(r.parallel === true ? { parallel: true } : {}),
    ...(r.upright === true ? { upright: true } : {}),
    ...(optics ? { optics } : {}),
  }
}

function lamp(r: Raw): Lamp {
  return {
    id: id(r.id, 'lamp'),
    name: text(r.name, 'Lamp'),
    shape: one(r.shape, ['box', 'round'], 'box'),
    turn: num(r.turn, 0, -3600, 3600),
    height: num(r.height, 30, -90, 90),
    width: num(r.width, 30, 0.1, 360),
    tall: num(r.tall, 30, 0.1, 180),
    roll: num(r.roll, 0, -360, 360),
    softness: num(r.softness, 0.2, 0, 1),
    falloff: num(r.falloff, 0, 0, 1),
    power: num(r.power, 5, 0, 10000),
    color: color(r.color, '#ffffff'),
    on: yes(r.on, true),
  }
}

function light(r: Raw, hasImage: (id: string) => boolean): Light {
  const plain = studio('daylight').make()
  const image = typeof r.image === 'string' && hasImage(r.image) ? r.image : null
  return {
    id: id(r.id, 'light'),
    name: text(r.name, 'Light'),
    lamps: Array.isArray(r.lamps) ? apart(list(r.lamps, 200).map(lamp), 'lamp') : plain.lamps,
    sky: color(r.sky, plain.sky),
    ground: color(r.ground, plain.ground),
    ambient: num(r.ambient, plain.ambient, 0, 1000),
    image,
    imageName: text(r.imageName, ''),
    brightness: num(r.brightness, 1, 0, 1000),
    turn: num(r.turn, 0, -3600, 3600),
    backdrop: one(r.backdrop, ['sweep', 'color', 'light', 'none'], plain.backdrop),
    ...(typeof r.near === 'number' && r.near > 0 ? { near: num(r.near, 2, 0.6, 50) } : {}),
    backdropColor: color(r.backdropColor, plain.backdropColor),
    ...(typeof r.gloss === 'number' ? { gloss: num(r.gloss, 0, 0, 1) } : {}),
    // Projects from before there was one had an even backdrop
    fade: num(r.fade, 0, 0, 1),
    shadow: num(r.shadow, plain.shadow, 0, 1),
    exposure: num(r.exposure, 0, -20, 20),
    tone: one(r.tone, ['film', 'true', 'soft'], plain.tone),
  }
}

function label(r: Raw): Label {
  return {
    id: id(r.id, 'l'),
    name: text(r.name, 'Label'),
    part: String(r.part),
    image: String(r.image),
    at: vec(r.at, [0, 0, 0]),
    normal: length(vec(r.normal, [0, 0, 0])) > 0 ? vec(r.normal, [0, 0, 1]) : [0, 0, 1],
    angle: num(r.angle, 0, -3600, 3600),
    width: num(r.width, 20, 0.01, 1e6),
    ratio: num(r.ratio, 1, 0.001, 1000),
    metal: num(r.metal, 0, 0, 1),
    rough: num(r.rough, 0.4, 0, 1),
    coat: num(r.coat, 0, 0, 1),
    tint: r.tint === null || r.tint === undefined ? null : color(r.tint, '#111111'),
    glow: num(r.glow, 0, 0, 1000),
  }
}

function picture(v: unknown, plain: Picture): Picture {
  const r = raw(v)
  return {
    width: Math.round(num(r.width, plain.width, 16, 16384)),
    height: Math.round(num(r.height, plain.height, 16, 16384)),
    dpi: num(r.dpi, plain.dpi, 1, 10000),
    samples: Math.round(num(r.samples, plain.samples, 1, 100000)),
    format: one(r.format, ['png', 'jpeg', 'webp'], plain.format),
    transparent: yes(r.transparent, plain.transparent),
  }
}

/** Names that this version doesn't know do nothing, so they may stay. */
function flow(v: unknown): Flow | undefined {
  const r = raw(v)
  const some = (x: unknown): string[] => [...new Set(names(x).filter((n) => /^[\w-]{1,40}$/.test(n)))].slice(0, 20)
  if (some(r.views).length === 0 || some(r.sizes).length === 0) return undefined
  return { views: some(r.views), lights: some(r.lights).length ? some(r.lights) : ['now'], looks: one(r.looks, ['now', 'all'], 'now'), sizes: some(r.sizes), clear: yes(r.clear, false), format: one(r.format, ['png', 'jpeg'], 'jpeg'), turning: yes(r.turning, false), film: yes(r.film, false) }
}

function film(v: unknown, plain: Film, parts: Record<string, Part>): Film {
  const r = raw(v)
  const seconds = num(r.seconds, plain.seconds, 0.1, 3600)
  const moves = list(r.moves, 1000).map((m): Move => {
    const from = num(m.from, 0, 0, seconds)
    const axis = vec(m.axis, [0, 1, 0] as Vec3)
    return {
      id: id(m.id, 'move'),
      name: text(m.name, 'Movement'),
      parts: names(m.parts).filter((x) => has(parts, x)),
      kind: one(m.kind, ['slide', 'spin'], 'slide'),
      axis: length(axis) > 0 ? axis : [0, 1, 0],
      amount: num(m.amount, 0),
      pivot: vec(m.pivot, null),
      from,
      to: num(m.to, seconds, from, seconds),
      back: yes(m.back, false),
    }
  })
  return { seconds, fps: Math.round(num(r.fps, plain.fps, 1, 240)), turns: num(r.turns, plain.turns, -100, 100), apart: num(r.apart, plain.apart, 0, 10), moves: apart(moves.filter((m) => m.parts.length > 0), 'move') }
}

function grade(v: unknown): Grade {
  const r = raw(v)
  const from = (x: unknown, least: number): number => num(x, 0, least, 1)
  return { contrast: from(r.contrast, -1), highlights: from(r.highlights, -1), shadows: from(r.shadows, -1), warmth: from(r.warmth, -1), saturation: from(r.saturation, -1), vignette: from(r.vignette, 0), bloom: from(r.bloom, 0) }
}

export function cleanProject(v: unknown, hasShape: (id: string) => boolean, hasImage: (id: string) => boolean): Project {
  const r = raw(v)
  const plain = newProject()
  const parts: Record<string, Part> = {}
  for (const [key, value] of Object.entries(raw(r.parts))) {
    const p = raw(value)
    if (key === '__proto__' || typeof p.shape !== 'string' || !hasShape(p.shape)) continue
    const name = text(p.name, 'Part')
    parts[key] = {
      id: key,
      file: text(p.file, ''),
      name,
      path: Array.isArray(p.path) ? names(p.path).slice(0, 100) : [name],
      shape: p.shape,
      matrix: numbers(p.matrix, 16) ?? identity(),
      ...(typeof p.color === 'string' ? { color: color(p.color, '#b9babb') } : {}),
    }
  }

  const materials: Record<string, Material> = {}
  for (const [key, m] of Object.entries(raw(r.materials))) if (key !== '__proto__') materials[key] = { ...cleanMaterial(m), id: key }
  // A part without a material can't be seen, so it gets a grey one
  let grey: string | undefined
  const spare = (): string => {
    if (!grey) {
      const m = cleanMaterial({ name: 'Grey', color: '#b9babb', rough: 0.45 })
      materials[m.id] = m
      grey = m.id
    }
    return grey
  }
  const looks = apart((list(r.looks, 10000).length > 0 ? list(r.looks, 10000) : [{}]).map((l): Look => {
    const given = raw(l.assign)
    return {
      id: id(l.id, 'look'),
      name: text(l.name, 'Look'),
      assign: Object.fromEntries(Object.keys(parts).map((part) => [part, has(given, part) && has(materials, given[part]) ? (given[part] as string) : spare()])),
      hidden: names(l.hidden).filter((x) => has(parts, x)),
    }
  }), 'look')
  const lights = list(r.lights, 1000).length > 0 ? apart(list(r.lights, 1000).map((l) => light(l, hasImage)), 'light') : plain.lights
  const look = looks.find((l) => l.id === r.look)?.id ?? looks[0]!.id
  const lit = lights.find((l) => l.id === r.light)?.id ?? lights[0]!.id
  const shots = apart(list(r.shots, 1000).map(
    (x): Shot => ({
      id: id(x.id, 'shot'),
      name: text(x.name, 'Shot'),
      camera: camera(x.camera, plain.camera),
      look: looks.find((l) => l.id === x.look)?.id ?? look,
      light: lights.find((l) => l.id === x.light)?.id ?? lit,
      ...(typeof x.thumb === 'string' && /^data:image\/(jpeg|png|webp);base64,[\w+/=]*$/.test(x.thumb) && x.thumb.length < 1e6 ? { thumb: x.thumb } : {}),
    }),
  ), 'shot')

  // Every part is in the list exactly once, whatever the tree says
  const missing = new Set(Object.keys(parts))
  const branch = (v: unknown, deep: number): Node[] =>
    list(v).flatMap((n): Node[] => {
      const children = deep < 60 ? branch(n.children, deep + 1) : []
      const part = typeof n.part === 'string' ? n.part : undefined
      if (part !== undefined && !missing.delete(part)) return children
      if (part === undefined && children.length === 0) return []
      return [{ id: id(n.id, 'n'), name: text(n.name, 'Group'), ...(part === undefined ? {} : { part }), children }]
    })
  const tree = branch(r.tree, 0)
  for (const part of missing) tree.push({ id: newId('n'), name: parts[part]!.name, part, children: [] })

  return {
    format: 1,
    name: text(r.name, plain.name),
    files: list(r.files, 10000).map((f) => ({ id: id(f.id, 'f'), name: text(f.name, 'File'), up: one(f.up, ['y', 'z'], 'y'), scale: num(f.scale, 1, 1e-9, 1e9) })),
    parts,
    tree,
    materials,
    labels: apart(list(r.labels, 10000).filter((l) => has(parts, l.part) && typeof l.image === 'string' && hasImage(l.image)).map(label), 'l'),
    looks,
    look,
    lights,
    light: lit,
    camera: camera(r.camera, plain.camera),
    shots,
    shot: shots.find((x) => x.id === r.shot)?.id ?? null,
    picture: picture(r.picture, plain.picture),
    film: film(r.film, plain.film, parts),
    ...(flow(r.flow) ? { flow: flow(r.flow)! } : {}),
    grade: grade(r.grade),
  }
}
