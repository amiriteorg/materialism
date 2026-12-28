// A whole set of pictures in one go: which sides, in which light, which looks, and in which sizes. The lamps go around the
// product together with the camera, so that every side is lit as well as the one they were hung for.
import { MOODS } from './autolight.ts'
import { frame, needed, cornersOf } from './camera.ts'
import { newId } from './id.ts'
import { distance } from './math.ts'
import type { Box } from './math.ts'
import * as edit from './project.ts'
import { sideOf } from './sweep.ts'
import type { Camera, Flow, Light, Project } from './types.ts'
import { viewsOf } from './views.ts'

/** 'own' stands for the size that the project's picture has. */
export const SIZES: { id: string; name: string; width: number; height: number }[] = [
  { id: 'square', name: 'Square', width: 2000, height: 2000 },
  { id: 'wide', name: 'Wide', width: 2400, height: 1600 },
  { id: 'banner', name: 'Banner', width: 2400, height: 1000 },
  { id: 'portrait', name: 'Portrait', width: 1080, height: 1350 },
  { id: 'story', name: 'Story', width: 1080, height: 1920 },
  { id: 'link', name: 'Link preview', width: 1200, height: 630 },
]
export const sizesOf = (p: Project): typeof SIZES => [{ id: 'own', name: 'As it is now', width: p.picture.width, height: p.picture.height }, ...SIZES]

/** What a set can show. The sides are those of the row of views. */
export const SIGHTS: [string, string][] = [
  ['now', 'As it is now'],
  ['quarter', 'Three-quarter'],
  ['front', 'Front'],
  ['left', 'Left'],
  ['right', 'Right'],
  ['back', 'Back'],
  ['top', 'Top'],
  ['close', 'Close-ups'],
  ['cameras', 'Kept cameras'],
]

export interface ReadySet {
  name: string
  hint: string
  flow: Flow
}
export const sameFlow = (a: Flow, b: Flow): boolean => {
  const all = (f: Flow): string => JSON.stringify([[...f.views].sort(), [...f.lights].sort(), f.looks, [...f.sizes].sort(), f.clear, f.clear || f.format, f.turning, f.film])
  return all(a) === all(b)
}
const plain: Flow = { views: ['now'], lights: ['now'], looks: 'now', sizes: ['wide'], clear: false, format: 'jpeg', turning: false, film: false }
export const READY: Record<string, ReadySet> = {
  shop: { name: 'Web shop', hint: 'Every side on white, and close-ups', flow: { ...plain, views: ['quarter', 'front', 'left', 'back', 'close'], lights: ['white'], looks: 'all', sizes: ['square'] } },
  site: { name: 'Website', hint: 'A large picture, a banner, and a page to turn', flow: { ...plain, views: ['now'], lights: ['clean'], sizes: ['wide', 'banner', 'link'], turning: true } },
  social: { name: 'Social media', hint: 'Three lights in every shape', flow: { ...plain, views: ['now'], lights: ['shape', 'color', 'dark'], sizes: ['square', 'portrait', 'story'] } },
  colors: { name: 'All looks', hint: 'Each look from the same place', flow: { ...plain, views: ['now'], looks: 'all', sizes: ['own'] } },
  cutout: { name: 'Cut out', hint: 'Without a backdrop, for a catalogue', flow: { ...plain, views: ['quarter', 'front', 'back'], looks: 'all', lights: ['clean'], sizes: ['square'], clear: true, format: 'png' } },
}

/** Turns the lamps around the product. */
export function turnLight(light: Light, by: number): Light {
  if (Math.abs(by) < 0.01) return light
  const within = (a: number): number => ((((a + 180) % 360) + 360) % 360) - 180
  return { ...light, turn: within(light.turn + by), lamps: light.lamps.map((l) => ({ ...l, turn: Number(within(l.turn + by).toFixed(2)) })) }
}

export interface Planned {
  name: string
  width: number
  height: number
  project: Project
}

/**
 * What the lights that belong to a set are called, how they shine, and from which side the camera looked when they were hung.
 * 'now' is the light that is on.
 */
export type Lights = Map<string, { name: string; light: Light; side?: number }>
/** Whether this version knows the light. A project from a newer one may ask for others. */
export const isLight = (id: string): boolean => id === 'now' || MOODS.some((m) => m.id === id)

const safe = (name: string): string => name.replace(/[\\/:*?"<>|]/g, '-').replace(/^[.\s]+/, '').trim() || 'Picture'

/** Every picture of a set, with those of the same size one after the other. */
export function plan(p: Project, flow: Flow, boxes: Map<string, Box>, whole: Box, lights: Lights): Planned[] {
  const looks = flow.looks === 'all' ? p.looks : [edit.lookOf(p)]
  const out: Planned[] = []
  const taken = new Set<string>()
  const aspect = p.picture.width / p.picture.height
  const wholeNow = needed(p.camera, cornersOf(whole), aspect) <= distance(p.camera.position, p.camera.target) * 1.001
  for (const size of sizesOf(p).filter((x) => flow.sizes.includes(x.id))) {
    const shape = size.width / size.height
    const all = viewsOf(p, boxes, whole, shape, 3)
    const sights: { name: string; camera: Camera; light?: Light }[] = flow.views.flatMap((v) => {
      // A picture that shows the whole product shows all of it in every other shape too
      if (v === 'now') return [{ name: 'View', camera: wholeNow && Math.abs(shape - aspect) > 1e-3 ? { ...frame(p.camera, whole, shape), focus: p.camera.focus } : p.camera }]
      if (v === 'close') return all.filter((x) => x.id.startsWith('part ')).map((x) => ({ name: x.name || 'Close-up', camera: { ...x.camera, fstop: 0 } }))
      if (v === 'cameras') return p.shots.map((x) => ({ name: x.name, camera: x.camera, light: p.lights.find((l) => l.id === x.light)! }))
      return all.filter((x) => x.id === v).map((x) => ({ name: x.name, camera: { ...x.camera, fstop: 0 } }))
    })
    for (const look of looks)
      for (const sight of sights)
        for (const key of flow.lights) {
          const found = lights.get(key)
          if (!found) continue
          // A camera that was kept has its own light, unless another one is asked for
          const light = key === 'now' && sight.light ? sight.light : turnLight(found.light, sideOf(sight.camera) - (found.side ?? sideOf(p.camera)))
          const parts = [looks.length > 1 && look.name, sight.name, flow.lights.filter(isLight).length > 1 && found.name, flow.sizes.length > 1 && size.name].filter((x): x is string => !!x)
          let name = safe(parts.join(' - '))
          // For most computers "Front" and "front" are the same name
          for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${safe(parts.join(' - '))} ${i}`
          taken.add(name.toLowerCase())
          out.push({ name, width: size.width, height: size.height, project: { ...edit.useLight(p, { ...light, id: newId('light') }), look: look.id, camera: sight.camera } })
        }
  }
  return out
}

/** How many pictures a set has, without working all of them out. When nothing can be seen, it has no sides either. */
export function countOf(p: Project, flow: Flow, closeUps: number, seen = true): number {
  const of = (v: string): number => (v === 'close' ? closeUps : v === 'cameras' ? p.shots.length : v === 'now' || (seen && SIGHTS.some(([id]) => id === v)) ? 1 : 0)
  const looks = flow.looks === 'all' ? p.looks.length : 1
  return sizesOf(p).filter((x) => flow.sizes.includes(x.id)).length * looks * flow.lights.filter(isLight).length * flow.views.reduce((n, v) => n + of(v), 0)
}
