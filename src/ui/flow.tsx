// A whole set of pictures: a ready one, or one that is put together here.
import { MOODS } from '../core/autolight.ts'
import { READY, SIGHTS, countOf, isLight, sameFlow, sizesOf } from '../core/flow.ts'
import type { Flow } from '../core/types.ts'
import { viewsOf } from '../core/views.ts'
import * as s from '../app/store.ts'
import { canFilm } from '../app/output.ts'
import { Tick } from './controls.tsx'

export const flowNow = (): Flow => s.project.value.flow ?? READY['shop']!.flow
const closeUps = (): number => viewsOf(s.project.value, s.boxes.value, s.bounds.value, 1, 3).filter((v) => v.id.startsWith('part ')).length
export const countNow = (): number => countOf(s.project.value, flowNow(), closeUps(), s.boxes.value.size > 0)

function Picks({ label, all, chosen, onChange }: { label: string; all: readonly (readonly [string, string, string?, string?])[]; chosen: string[]; onChange: (chosen: string[]) => void }) {
  return (
    <>
      <span id={`picks-${label}`}>{label}</span>
      <div role="group" aria-labelledby={`picks-${label}`}>
        {all.map(([id, name, hint, size]) => {
          const on = chosen.includes(id)
          return (
            <button type="button" key={id} aria-pressed={on} title={hint} onClick={() => (on ? all.some(([x]) => x !== id && chosen.includes(x)) && onChange(chosen.filter((x) => x !== id)) : onChange([...chosen, id]))}>
              {name}
              {size && <small>{size}</small>}
            </button>
          )
        })}
      </div>
    </>
  )
}

export function WholeSet() {
  const p = s.project.value
  const f = flowNow()
  const set = (change: Partial<Flow>): void => s.change({ ...p, flow: { ...f, ...change } }, 'whole set')
  const count = countNow()
  const close = closeUps()
  const more = [f.turning && 'a page that visitors turn', f.film && canFilm() && 'a film'].filter((x): x is string => !!x)
  const sights = SIGHTS.filter(([id]) => (id !== 'cameras' || p.shots.length > 0 || f.views.includes(id)) && (id !== 'close' || close > 0 || f.views.includes(id)))
  return (
    <>
      <div class="sets" role="group" aria-label="Ready sets">
        {Object.entries(READY).map(([id, x]) => (
          <button type="button" key={id} aria-pressed={sameFlow(x.flow, f)} onClick={() => set(x.flow)}>
            <strong>{x.name}</strong>
            <span>{x.hint}</span>
          </button>
        ))}
      </div>
      <div class="picks">
        <Picks label="From" all={sights} chosen={f.views} onChange={(views) => set({ views })} />
        <Picks label="Light" all={[['now', 'As it is now'], ...MOODS.map((m) => [m.id, m.name, m.hint] as const)]} chosen={f.lights} onChange={(lights) => set({ lights })} />
        <Picks label="Size" all={sizesOf(p).map((x) => [x.id, x.name, undefined, `${x.width} × ${x.height}`] as const)} chosen={f.sizes} onChange={(sizes) => set({ sizes })} />
      </div>
      <div>
        {p.looks.length > 1 && <Tick label={`All ${p.looks.length} looks`} value={f.looks === 'all'} onChange={(all) => set({ looks: all ? 'all' : 'now' })} />}
        <Tick label="Without a backdrop" value={f.clear} onChange={(clear) => set({ clear, format: clear ? 'png' : 'jpeg' })} hint="See-through PNG files. The shadow stays." />
        <Tick label="Also a page that visitors turn" value={f.turning} onChange={(turning) => set({ turning })} />
        {canFilm() && <Tick label="Also a film" value={f.film} onChange={(film) => set({ film })} hint="Yours, or one turn around the product when there is none" />}
      </div>
      <p class="quiet" aria-live="polite">
        {count} {count === 1 ? 'picture' : 'pictures'} in one zip file{more.length > 0 && `, and ${more.join(' and ')}`}.{f.lights.some((x) => x !== 'now' && isLight(x)) && ' The lamps are hung for your product, and go around it with the camera.'}
      </p>
    </>
  )
}
