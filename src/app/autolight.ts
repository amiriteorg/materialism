// "Light it for me": tries the lamps on the person's own product, and keeps the best light for each mood.
import { computed, signal } from '@preact/signals'
import { MOODS, candidates, exposureFor, lightFor, mix, readPoints, survey, trials } from '../core/autolight.ts'
import type { Point } from '../core/autolight.ts'
import * as edit from '../core/project.ts'
import { sideOf } from '../core/sweep.ts'
import type { Place } from '../core/light.ts'
import type { Light, Project } from '../core/types.ts'
import { sideMeasure } from './side.ts'
import * as s from './store.ts'

const SAMPLES = 24
const LONG = 132

export interface Found {
  id: string
  hint: string
  light: Light
}
interface Trial {
  /** The best first. */
  lights: Found[]
  /** What they were found for, and from which side the camera looked at it. */
  from: unknown[]
  side: number
}
export const found = signal<Trial | null>(null)
/** How far it is, 0 to 1, while it tries. */
export const trying = signal<number | null>(null)
/** Which lights the row under the picture shows. */
export const OWN = 'For this product'
export const place = signal<'All' | Place | typeof OWN>('All')
/** While the brightness is measured. */
export const measuring = signal(false)

const same = (a: unknown[], b: unknown[]): boolean => a.length === b.length && a.every((x, i) => x === b[i])
/** What the light has to suit. */
const what = (p: Project): unknown[] => [p.parts, p.materials, edit.lookOf(p).assign, edit.lookOf(p).hidden]
/** Whether it still is the same product, even if something about it has changed. */
const isOf = (parts: Project['parts'], p: Project): boolean => parts === p.parts || Object.keys(parts).some((id) => Object.hasOwn(p.parts, id))
/** The lights that were found for the product that is open. */
export const own = computed(() => (found.value && isOf(found.value.from[0] as Project['parts'], s.project.value) ? found.value.lights : null))
/** Whether the lights suit a project as it is. A camera that moved a little needs no other light, but one that looks from another side does. */
export const suits = (p = s.project.value): boolean => !!found.value && same(found.value.from, what(p)) && Math.abs(((sideOf(p.camera) - found.value.side + 540) % 360) - 180) < 40

/** The product as the small pictures show it, and what the camera sees at each place. */
function small(p: Project): { width: number; height: number; points: Point[]; plain: Project } {
  const shape = p.picture.width / p.picture.height
  const width = Math.round(shape >= 1 ? LONG : LONG * shape)
  const height = Math.round(shape >= 1 ? LONG / shape : LONG)
  const { optics: _, ...camera } = p.camera
  const plain = { ...p, camera: { ...camera, fstop: 0 } }
  // As it stands when no film plays
  const points = survey(plain.camera, s.targets({ project: plain, passing: {} }), (part) => p.materials[edit.lookOf(p).assign[part] ?? ''], width, height)
  return { width, height, points, plain }
}

/** Only one trial at a time: a new one ends the one before. */
let running: AbortController | null = null

/** Tries the lamps on a project. `goesOn` is asked after each picture, and ends the trial with a no. */
export async function findLight(p = s.project.value, signal?: AbortSignal, goesOn = (): boolean => true): Promise<Trial> {
  const { width, height, points, plain } = small(p)
  if (!points.some((x) => x.material)) throw new Error('The camera sees nothing that could be lit.')
  running?.abort()
  const mine = (running = new AbortController())
  const stop = signal ? AbortSignal.any([signal, mine.signal]) : mine.signal
  const list = candidates(plain.camera, points)
  const tries = trials(list)
  const pictures: Float32Array[] = []
  trying.value = 0
  // The large picture would take most of the graphics card's time
  const large = s.theStage()?.loop
  large?.stop()
  try {
    await sideMeasure(tries.map((light) => edit.useLight(plain, light)), { width, height, samples: SAMPLES, signal: stop }, (light, i) => {
      if (!goesOn()) return mine.abort()
      pictures[i] = readPoints(light, points)
      trying.value = ((i + 1) / tries.length) * 0.94
    })
    const lights: Found[] = []
    for (const mood of MOODS) {
      // The sums take some hundredths of a second each, and the window has to stay alive
      await new Promise((r) => setTimeout(r, 0))
      if (!goesOn()) mine.abort()
      stop.throwIfAborted()
      lights.push({ id: mood.id, hint: mood.hint, light: lightFor(mood, mix(mood, points, list, pictures), list, points) })
      trying.value = 0.94 + (0.06 * lights.length) / MOODS.length
    }
    return (found.value = { lights, from: what(p), side: sideOf(p.camera) })
  } finally {
    // When another one took over, it still needs the graphics card
    if (running === mine) {
      running = null
      trying.value = null
      if (!s.saving.value) large?.start()
    }
  }
}

/** Finds the lights, and gives the product the first of them. Says whether it did. */
export async function lightIt(): Promise<boolean> {
  if (trying.value !== null || s.saving.value) return false
  for (;;) {
    const p = s.project.value
    const asItWas = (): boolean => same(what(p), what(s.project.value))
    try {
      const { lights } = suits() ? found.value! : await findLight(p, undefined, asItWas)
      s.takeLight(lights[0]!.light)
      return true
    } catch (e) {
      // Changed meanwhile: from the beginning, for the product as it is now. Another product has to be asked for
      if (!asItWas() && isOf(p.parts, s.project.value) && !s.saving.value) continue
      if (!(e instanceof DOMException && e.name === 'AbortError')) s.say((e as Error).message, true)
      return false
    }
  }
}

/** Sets the exposure so that the product looks as bright as its materials are. */
export async function exposeIt(): Promise<void> {
  if (measuring.value || trying.value !== null || s.saving.value) return
  const p = s.project.value
  measuring.value = true
  try {
    const { width, height, points, plain } = small(p)
    let exposure: number | null = null
    await sideMeasure([plain], { width, height, samples: SAMPLES }, (light) => (exposure = exposureFor(points, readPoints(light, points))))
    const now = s.project.value
    // Something else is there by now, and what was measured says nothing about it
    if (!same([...what(p), edit.lightOf(p)], [...what(now), edit.lightOf(now)])) return
    if (exposure === null) s.say(points.some((x) => x.material) ? 'Glass and things that glow have no brightness of their own. Set it by eye.' : 'The camera sees nothing that could be measured.', true)
    else {
      s.change(edit.changeLight(now, { exposure }))
      s.say(`The exposure is ${exposure > 0 ? '+' : ''}${(exposure as number).toFixed(2)} EV now`, false, { name: 'Undo', run: s.undo })
    }
  } catch (e) {
    s.say((e as Error).message, true)
  } finally {
    measuring.value = false
  }
}
