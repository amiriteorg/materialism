// A second, small renderer for the little pictures: materials, lights and views. The large picture isn't disturbed by it.
import type { Project } from '../core/types.ts'
import { chipShapes } from '../view/chip.ts'
import { Stage } from '../view/stage.ts'
import type { PictureJob } from '../view/stage.ts'
import { fetched, shelf } from './store.ts'

let stage: Promise<Stage> | null = null
let last: Promise<unknown> = Promise.resolve()

async function open(): Promise<Stage> {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  // It doesn't wait for the pictures of the project, because another one can be open before they are there
  const s = new Stage(canvas, { ...shelf, ready: fetched, shape: (id) => chipShapes.get(id) ?? shelf.shape(id) })
  s.keepsGoing = false
  await s.engine.init()
  return s
}

/** One after the other. The project is asked for when its turn comes, or null when nobody wants the picture any more. */
export function sidePicture(what: () => Project | null, job: Omit<PictureJob, 'type'>): Promise<Blob | null> {
  const mine = last.then(async () => {
    const project = what()
    if (!project) return null
    stage ??= open()
    // What fails once, for example because the graphics card is full, may work the next time
    stage.catch(() => (stage = null))
    const s = await stage
    return s.take(project, { ...job, type: 'image/webp' })
  })
  last = mine.catch(() => undefined)
  return mine
}

/** How bright each point of a few small pictures is. */
export function sideMeasure(projects: Project[], job: { width: number; height: number; samples: number; signal?: AbortSignal }, use: (light: Float32Array, index: number) => void): Promise<void> {
  const mine = last.then(async () => {
    stage ??= open()
    stage.catch(() => (stage = null))
    await (await stage).measure(job, projects, use)
  })
  last = mine.catch(() => undefined)
  return mine
}
