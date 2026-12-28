// The small pictures of materials. The library's own were made beforehand; a changed material is photographed in
// the same scene, by the same renderer, in a quiet moment.
import { signal } from '@preact/signals'
import { PRESETS } from '../core/materials.ts'
import type { Preset } from '../core/materials.ts'
import { sameValue } from '../core/project.ts'
import type { Material } from '../core/types.ts'

const made = signal(new Map<string, string>())
const known = new Map(PRESETS.map((p) => [p.name, p]))

const keyOf = (m: Material | Preset): string => {
  const { id: _id, name: _name, family: _family, ...rest } = m
  return JSON.stringify(Object.entries(rest).sort(([a], [b]) => (a < b ? -1 : 1)))
}

/** Whether a material still looks as it does in the library. */
export function untouched(m: Material | Preset): Preset | undefined {
  const p = known.get(m.name)
  if (!p) return undefined
  const { id: _id, name: _name, family: _family, ...values } = p
  return sameValue(m.pattern, p.pattern) && Object.entries(values).every(([k, v]) => sameValue((m as unknown as Record<string, unknown>)[k], v)) ? p : undefined
}

export function chipFor(m: Material | Preset, _inProject = false): string {
  const p = 'family' in m && m.family !== 'Mine' ? (PRESETS.find((x) => x.id === m.id) ?? untouched(m)) : untouched(m)
  if (p) return `chips/${p.id}.webp`
  const own = made.value.get(keyOf(m))
  if (own) return own
  want(m)
  return stand(m.color ?? '#c8c8c8')
}

/** Until the photograph is there: a plain ball in the right colour. */
function stand(color: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72"><radialGradient id="g" cx=".36" cy=".3" r=".75"><stop stop-color="#fff" stop-opacity=".35"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-opacity=".5"/></radialGradient><circle cx="36" cy="36" r="33.5" fill="${color}"/><circle cx="36" cy="36" r="33.5" fill="url(#g)"/></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

const waiting = new Map<string, Material | Preset>()
let photographer: ((m: Material | Preset) => Promise<string>) | null = null
let working = false
let resting: ReturnType<typeof setTimeout> | undefined
let quietAt = 0

/** The window hands over the renderer when it is ready. */
export function setPhotographer(f: typeof photographer): void {
  photographer = f
}

function want(m: Material | Preset): void {
  // Only the newest version of a material is worth a picture
  for (const [k, old] of waiting) if (old.id === m.id) waiting.delete(k)
  waiting.set(keyOf(m), m)
  // Not in the middle of a drag: the slider would stutter
  quietAt = Date.now() + 900
  later()
}

function later(): void {
  clearTimeout(resting)
  resting = setTimeout(work, Math.max(200, quietAt - Date.now()))
}

async function work(): Promise<void> {
  if (working || !photographer) return
  const next = [...waiting][0]
  if (!next) return
  working = true
  waiting.delete(next[0])
  try {
    const url = await photographer(next[1])
    const all = [...made.value, [next[0], url]] as [string, string][]
    made.value = new Map(all.slice(-300))
    for (const [, old] of all.slice(0, -300)) URL.revokeObjectURL(old)
  } catch {
    // The plain chip stays
  } finally {
    working = false
    if (waiting.size > 0) later()
  }
}
