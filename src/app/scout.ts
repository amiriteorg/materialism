// Shows every light and every view on the person's own product, as small pictures.
import { effect, signal } from '@preact/signals'
import { frame } from '../core/camera.ts'
import { STUDIOS } from '../core/light.ts'
import * as edit from '../core/project.ts'
import type { Project } from '../core/types.ts'
import { viewsOf } from '../core/views.ts'
import type { View } from '../core/views.ts'
import { sidePicture } from './side.ts'
import * as s from './store.ts'

const WIDTH = 264
const HEIGHT = 176
const RATIO = WIDTH / HEIGHT

/** Addresses of the finished pictures, by "light" or "view" and the number of what they show. */
export const scouted = signal(new Map<string, string>())
export const views = signal<View[]>([])

type Kind = 'light' | 'view'
/** What the pictures of each kind were made from. */
const made: Record<Kind, unknown[]> = { light: [], view: [] }
const same = (a: unknown[], b: unknown[]): boolean => a.length === b.length && a.every((x, i) => x === b[i])

function put(key: string, url: string): void {
  const old = scouted.value.get(key)
  scouted.value = new Map(scouted.value).set(key, url)
  if (old) setTimeout(() => URL.revokeObjectURL(old), 1000)
}

function begin(kind: Kind, from: unknown[]): void {
  made[kind] = from
  const p = s.project.value
  const now = (): boolean => made[kind] === from
  const ask = (key: string, what: () => Project): void => {
    // A large picture has the graphics card to itself
    void sidePicture(() => (now() && !s.saving.value ? what() : null), { width: WIDTH, height: HEIGHT, samples: 40, transparent: false }).then(
      (picture) => {
        if (picture && now()) put(key, URL.createObjectURL(picture))
        else if (now()) made[kind] = []
      },
      () => undefined,
    )
  }
  if (kind === 'light') {
    const camera = { ...frame(p.camera, s.bounds.value, RATIO, 1.2), fstop: 0 }
    for (const x of STUDIOS) ask(`light ${x.id}`, () => ({ ...edit.useLight(p, x.make()), camera }))
  } else {
    views.value = viewsOf(p, s.boxes.value, s.bounds.value, RATIO)
    for (const v of views.value) ask(`view ${v.id}`, () => ({ ...p, camera: { ...v.camera, fstop: 0 } }))
  }
}

let timer: ReturnType<typeof setTimeout> | undefined
effect(() => {
  const p = s.project.value
  const kind: Kind | null = s.mode.value === 'light' ? 'light' : s.mode.value === 'camera' ? 'view' : null
  const quiet = s.ready.value && !s.saving.value && !s.busy.value && Object.keys(p.parts).length > 0
  // The names of materials and what is chosen make no difference, and neither does the camera
  const from = [p.parts, p.materials, p.labels, s.currentLook.value.assign, s.currentLook.value.hidden, p.grade, s.arrived.value, ...(kind === 'view' ? [s.currentLight.value, p.camera.lens, !!p.camera.parallel] : [])]
  clearTimeout(timer)
  if (!kind || !quiet || same(made[kind], from)) return
  // Another product: its pictures have nothing to do with the ones that are there
  if (made[kind][0] !== p.parts) {
    if (kind === 'view') views.value = []
    scouted.value = new Map([...scouted.peek()].filter(([key]) => !key.startsWith(kind)))
  }
  timer = setTimeout(() => begin(kind, from), made[kind].length === 0 ? 50 : 900)
})
