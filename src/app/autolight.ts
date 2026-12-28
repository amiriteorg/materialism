// "Light it for me": tries the lamps on the person's own product, and keeps the best light for each mood.
import { signal } from '@preact/signals'
import { MOODS, candidates, exposureFor, lightFor, mix, readPoints, survey, trials } from '../core/autolight.ts'
import type { Point } from '../core/autolight.ts'
import * as edit from '../core/project.ts'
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
/** The lights that were found, the best first, and what they were found for. */
export const found = signal<{ lights: Found[]; from: unknown[] } | null>(null)
/** How far it is, 0 to 1, while it tries. */
export const trying = signal<number | null>(null)

const same = (a: unknown[], b: unknown[]): boolean => a.length === b.length && a.every((x, i) => x === b[i])
/** What the light has to suit. A camera that was moved a little needs no other light. */
const what = (p: Project): unknown[] => [p.parts, p.materials, edit.lookOf(p).assign, edit.lookOf(p).hidden]
/** Whether the product still is the one that the lights were found for. */
export const suits = (): boolean => !!found.value && same(found.value.from, what(s.project.value))

/** The product as the small pictures show it, and what the camera sees at each place. */
function small(p: Project): { width: number; height: number; points: Point[]; plain: Project } {
  const wide = s.aspect.value >= 1
  const width = Math.round(wide ? LONG : LONG * s.aspect.value)
  const height = Math.round(wide ? LONG / s.aspect.value : LONG)
  const { optics: _, ...camera } = p.camera
  const plain = { ...p, camera: { ...camera, fstop: 0 } }
  const points = survey(plain.camera, s.targets(), (part) => p.materials[edit.lookOf(p).assign[part] ?? ''], width, height)
  return { width, height, points, plain }
}

export async function findLight(signal?: AbortSignal): Promise<Found[]> {
  const p = s.project.value
  const { width, height, points, plain } = small(p)
  if (!points.some((x) => x.material)) throw new Error('The camera sees nothing that could be lit.')
  const list = candidates(plain.camera, points)
  const tries = trials(list)
  const pictures: Float32Array[] = []
  trying.value = 0
  // The large picture would take most of the graphics card's time
  const large = s.theStage()?.loop
  large?.stop()
  try {
    await sideMeasure(tries.map((light) => edit.useLight(plain, light)), { width, height, samples: SAMPLES, ...(signal ? { signal } : {}) }, (light, i) => {
      pictures[i] = readPoints(light, points)
      trying.value = ((i + 1) / tries.length) * 0.94
    })
    const lights: Found[] = []
    for (const mood of MOODS) {
      // The sums take some hundredths of a second each, and the window has to stay alive
      await new Promise((r) => setTimeout(r, 0))
      lights.push({ id: mood.id, hint: mood.hint, light: lightFor(mood, mix(mood, points, list, pictures), list, points) })
      trying.value = 0.94 + (0.06 * lights.length) / MOODS.length
    }
    found.value = { lights, from: what(p) }
    return lights
  } finally {
    trying.value = null
    if (!s.saving.value) large?.start()
  }
}

/** Finds the lights, and gives the product the first of them. */
export async function lightIt(): Promise<void> {
  if (trying.value !== null) return
  try {
    const [first] = suits() ? found.value!.lights : await findLight()
    if (first) s.takeLight(first.light)
  } catch (e) {
    s.say((e as Error).message, true)
  }
}

/** Sets the exposure so that the product looks as bright as its materials are. */
export async function exposeIt(): Promise<void> {
  const p = s.project.value
  const { width, height, points, plain } = small(p)
  let exposure = 0
  await sideMeasure([plain], { width, height, samples: SAMPLES }, (light) => (exposure = exposureFor(points, readPoints(light, points))))
  s.change(edit.changeLight(s.project.value, { exposure }))
}
