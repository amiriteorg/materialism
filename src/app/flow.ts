// Makes a whole set of pictures without anybody at the computer: it hangs the lamps, goes around the product, and saves it all.
import { MOODS } from '../core/autolight.ts'
import { isLight, plan, turnLight } from '../core/flow.ts'
import type { Lights } from '../core/flow.ts'
import { emptyBox, union } from '../core/math.ts'
import * as edit from '../core/project.ts'
import { sideOf } from '../core/sweep.ts'
import type { Flow } from '../core/types.ts'
import { findLight, found, suits } from './autolight.ts'
import { ENDINGS, QUALITY, canFilm, dressed, filmHeight, jobFor, more, run, saveFilm, saveTurning, zipped } from './output.ts'
import type { Files, Quality } from './output.ts'
import * as s from './store.ts'

export async function saveSet(flow: Flow, quality: Quality): Promise<void> {
  const p = s.project.value
  // What changes while the pictures are made comes after them
  const boxes = s.boxesOf(p)
  const bounds = [...boxes.values()].reduce(union, emptyBox())
  const lights: Lights = new Map([['now', { name: 'Light', light: edit.lightOf(p) }]])
  let count = 0
  let began = false
  const ready = await run('Making the pictures', async (signal, onProgress, preview, name) => {
    began = true
    if (flow.lights.some((x) => x !== 'now' && isLight(x))) {
      if (!suits(p)) name('Trying lamps')
      const own = suits(p) ? found.value! : await findLight(p, signal)
      for (const x of own.lights) lights.set(x.id, { name: MOODS.find((m) => m.id === x.id)?.name ?? x.light.name, light: x.light, side: own.side })
    }
    const list = plan(p, flow, boxes, bounds, lights)
    if (list.length === 0) throw new Error('This set has no pictures.')
    count = list.length
    name(`Making ${count} ${count === 1 ? 'picture' : 'pictures'}`)
    const area = (x: { width: number; height: number }): number => x.width * x.height
    const all = list.reduce((sum, x) => sum + area(x), 0)
    const files: Files = {}
    let done = 0
    // The renderer makes those of one size in one go
    for (let i = 0; i < list.length; ) {
      const some = list.slice(i).findIndex((x) => x.width !== list[i]!.width || x.height !== list[i]!.height)
      const group = some < 0 ? list.slice(i) : list.slice(i, i + some)
      const share = group.reduce((sum, x) => sum + area(x), 0) / all
      const picture = { ...p.picture, width: group[0]!.width, height: group[0]!.height, dpi: 72, format: flow.clear ? ('png' as const) : flow.format, transparent: flow.clear }
      const before = done
      await s.theStage()!.takeMany(
        { ...jobFor(picture, QUALITY[quality].samples), ...more(quality), gathers: quality === 'best', signal, onProgress: (x) => onProgress(before + share * x) },
        group.length,
        (k) => ({ project: group[k]!.project, passing: {} }),
        async (blob, k) => {
          preview(blob)
          files[`${group[k]!.name}.${ENDINGS[picture.format]}`] = [new Uint8Array(await (await dressed(blob, picture)).arrayBuffer()), { level: 0 }]
        },
      )
      done += share
      i += group.length
    }
    s.give(await zipped(files), `${p.name} - pictures.zip`)
    s.say(count === 1 ? 'The picture is in your downloads' : `${count} pictures are in your downloads`)
  })
  // The trial of the lamps had stopped it. When something else is being made, that has the graphics card
  if (began) s.theStage()?.loop.start()
  if (!ready) return
  const first = lights.get(flow.lights.find((x) => lights.has(x)) ?? 'now')!
  const lit = edit.setPicture(edit.useLight(p, turnLight(first.light, first.side === undefined ? 0 : sideOf(p.camera) - first.side)), { transparent: flow.clear })
  const looks = flow.looks === 'all' ? p.looks.map((l) => l.id) : [p.look]
  if (flow.turning && !(await saveTurning(quality, looks, 1200, { steps: 36, rows: 1 }, lit))) return
  if (flow.film && canFilm()) {
    const still = p.film.turns === 0 && p.film.apart === 0 && p.film.moves.length === 0
    if (!(await saveFilm(quality, filmHeight.value, false, still ? edit.setFilm(lit, { turns: 1 }) : lit))) return
  }
  if (flow.turning || flow.film) s.say('The whole set is in your downloads')
}
