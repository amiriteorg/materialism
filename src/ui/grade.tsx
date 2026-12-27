// Contrast, warmth and the rest on the screen, as filters of the browser. Saved pictures get the same from core/grade.ts.
import { STYLES, curveTable, isNeutral, mixing, shade } from '../core/grade.ts'
import type { Grade } from '../core/types.ts'
import * as s from '../app/store.ts'

export const filterOf = (id: string, g: Grade): string | undefined => (isNeutral(g) ? undefined : `url(#grade-${id})`)

/** Darker corners as a picture that lies on top. */
export function vignetteOf(strength: number): string {
  const stops = Array.from({ length: 15 }, (_, i) => {
    const r = 0.2 + (0.51 * i) / 14
    return `rgb(0 0 0 / ${(1 - shade(strength, 0.5 + r, 0.5)).toFixed(3)}) ${(r * 200).toFixed(1)}%`
  })
  return `radial-gradient(50% 50% at 50% 50%, ${stops.join(', ')})`
}

function Filter({ id, grade }: { id: string; grade: Grade }) {
  const m = mixing(grade)
  const table = curveTable(grade).map((v) => v.toFixed(4)).join(' ')
  const row = (i: number): string => `${m.slice(i, i + 3).map((v) => v.toFixed(5)).join(' ')} 0 0`
  return (
    <filter id={`grade-${id}`} color-interpolation-filters="sRGB" x="0" y="0" width="1" height="1">
      <feColorMatrix type="matrix" values={`${row(0)} ${row(3)} ${row(6)} 0 0 0 1 0`} />
      <feComponentTransfer>
        <feFuncR type="table" tableValues={table} />
        <feFuncG type="table" tableValues={table} />
        <feFuncB type="table" tableValues={table} />
      </feComponentTransfer>
    </filter>
  )
}

export function Filters() {
  return (
    <svg class="filters" aria-hidden="true" width="0" height="0">
      <Filter id="now" grade={s.project.value.grade} />
      {STYLES.map((x) => <Filter key={x.id} id={x.id} grade={x.grade} />)}
    </svg>
  )
}
