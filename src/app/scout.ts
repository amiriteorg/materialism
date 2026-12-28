// Shows every light, every view and every camera on the person's own product, as small pictures.
import { effect, signal } from '@preact/signals'
import { frame } from '../core/camera.ts'
import { STUDIOS } from '../core/light.ts'
import { CAMERAS, gradeOf } from '../core/optics.ts'
import * as edit from '../core/project.ts'
import type { Project } from '../core/types.ts'
import { viewsOf } from '../core/views.ts'
import type { View } from '../core/views.ts'
import { own, trying } from './autolight.ts'
import { sidePicture } from './side.ts'
import * as s from './store.ts'

const WIDTH = 264
const HEIGHT = 176
const RATIO = WIDTH / HEIGHT

/** Addresses of the finished pictures, by "light", "view" or "lens" and the number of what they show. */
export const scouted = signal(new Map<string, string>())
export const views = signal<View[]>([])

type Kind = 'light' | 'view' | 'lens'
const kindNow = (): Kind | null => (s.mode.value === 'light' ? 'light' : s.mode.value !== 'camera' ? null : s.cameraRow.value === 'lenses' ? 'lens' : 'view')
/** What the pictures of each kind are made from. */
const made: Record<Kind, unknown[]> = { light: [], view: [], lens: [] }
/** What each finished picture was made from. */
const done = new Map<string, unknown[]>()
const same = (a: unknown[], b: unknown[]): boolean => a.length === b.length && a.every((x, i) => x === b[i])

function put(key: string, url: string): void {
  const old = scouted.value.get(key)
  scouted.value = new Map(scouted.value).set(key, url)
  if (old) setTimeout(() => URL.revokeObjectURL(old), 1000)
}

function forget(kind: Kind): void {
  const [gone, left] = [new Map<string, string>(), new Map<string, string>()]
  for (const [key, url] of scouted.peek()) (key.startsWith(kind) ? gone : left).set(key, url)
  scouted.value = left
  for (const [key, url] of gone) {
    done.delete(key)
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}

function begin(kind: Kind, from: unknown[]): void {
  made[kind] = from
  const p = s.project.value
  const now = (): boolean => made[kind] === from
  const ask = (key: string, what: () => Project): void => {
    if (scouted.peek().has(key) && same(done.get(key) ?? [], from)) return
    // A large picture has the graphics card to itself, and so has the trial of the lamps. Nobody waits for the lights any more who looks at the views
    void sidePicture(() => (now() && !s.saving.value && trying.value === null && kindNow() === kind ? what() : null), { width: WIDTH, height: HEIGHT, samples: 40, transparent: false })
      .catch(() => null)
      .then((picture) => {
        if (picture && now()) {
          put(key, URL.createObjectURL(picture))
          done.set(key, from)
        } else if (now()) made[kind] = []
      })
  }
  if (kind === 'light') {
    const camera = { ...frame(p.camera, s.bounds.value, RATIO, 1.2), fstop: 0 }
    for (const x of own.value ?? []) ask(`light own ${x.id}`, () => ({ ...edit.useLight(p, x.light), camera }))
    for (const x of STUDIOS) ask(`light ${x.id}`, () => ({ ...edit.useLight(p, x.make()), camera }))
  } else if (kind === 'lens') {
    for (const x of CAMERAS) ask(`lens ${x.id}`, () => ({ ...p, camera: s.withStyle(p.camera, x), grade: gradeOf(x) }))
  } else {
    views.value = viewsOf(p, s.boxes.value, s.bounds.value, RATIO)
    for (const v of views.value) ask(`view ${v.id}`, () => ({ ...p, camera: { ...v.camera, fstop: 0 } }))
  }
}

let timer: ReturnType<typeof setTimeout> | undefined
/** The product that each kind of pictures shows. */
const product: Record<Kind, unknown> = { light: null, view: null, lens: null }
effect(() => {
  const p = s.project.value
  const kind = kindNow()
  const quiet = s.ready.value && !s.saving.value && !s.busy.value && trying.value === null && Object.keys(p.parts).length > 0
  // The names of materials and what is chosen make no difference, and neither does the camera, except for what its lenses show
  const from = [p.parts, p.materials, p.labels, s.currentLook.value.assign, s.currentLook.value.hidden, kind === 'lens' ? null : p.grade, s.arrived.value, kind === 'light' ? own.value : null, ...(kind === 'view' ? [s.currentLight.value, p.camera.lens, s.howItSees(p.camera)] : []), ...(kind === 'lens' ? [s.currentLight.value, [p.camera.position, p.camera.target, p.camera.focus].join(), p.camera.lens, !!p.camera.upright] : [])]
  clearTimeout(timer)
  if (!kind) return
  // Another product: its pictures have nothing to do with the ones that are there
  if (product[kind] !== p.parts) {
    product[kind] = p.parts
    if (kind === 'view') views.value = []
    forget(kind)
  }
  if (!quiet || same(made[kind], from)) return
  timer = setTimeout(() => begin(kind, from), made[kind].length === 0 ? 50 : 900)
})
