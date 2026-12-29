// The pattern that goes through a material: which one, its colours and its few settings.
import { useEffect, useRef } from 'preact/hooks'
import { PATTERNS, PATTERN_KINDS, newPattern } from '../core/pattern.ts'
import { hasGrain, hasSolidGrain } from '../core/turn.ts'
import type { Material, Pattern, PatternKind } from '../core/types.ts'
import { ColorField, Section, Select, Slider, Tick } from './controls.tsx'
import { Dice } from './icons.tsx'

const DIRECTIONS: [Pattern['axis'], string][] = [
  ['auto', 'The one that suits the part'],
  ['x', 'From left to right'],
  ['y', 'Upwards'],
  ['z', 'From front to back'],
]

export function PatternSettings({ m, set }: { m: Material; set: (change: Partial<Material>, key?: string) => void }) {
  const x = m.pattern
  const info = x && PATTERNS[x.kind]
  const put = (change: Partial<Pattern>): void => set({ pattern: { ...x!, ...change } }, `${m.id} pattern ${Object.keys(change).join()}`)
  return (
    <Section title="Pattern" shut={!x}>
      <Kinds now={x?.kind} onChange={(kind) => (kind ? kind !== x?.kind && set({ pattern: newPattern(kind) }) : x && set({ pattern: undefined }))} />
      {x && info && (
        <>
          {info.colors.map(([name], i) => (
            <ColorField key={name} label={name} value={x.colors[i]!} onInput={(c) => put({ colors: x.colors.map((old, k) => (k === i ? c : old)) })} />
          ))}
          <Slider label="Pattern size" value={x.size} min={0.1} max={500} curve={4} unit="mm" hint={`${info.sizeOf}, on the real product`} onInput={(size) => put({ size })} />
          {info.amount && <Slider label={info.amount[0]} value={x.amount} min={0} max={1} onInput={(amount) => put({ amount })} />}
          {info.detail && <Slider label={info.detail[0]} value={x.detail} min={0} max={1} onInput={(detail) => put({ detail })} />}
          {info.runs && <Select label="Direction" value={x.axis} options={DIRECTIONS} onChange={(axis) => put({ axis })} />}
          {hasSolidGrain(m) && !hasGrain(m) && <Tick label="Follow slanted parts" value={m.follows} hint="The grain runs along a part that lies at an angle too, such as the leg of a chair" onChange={(follows) => set({ follows })} />}
          {x.kind !== 'gradient' && x.kind !== 'stripes' && x.kind !== 'checks' && (
            <button type="button" class="text dice" title="The same material, cut from another place" onClick={() => set({ pattern: { ...x, seed: (x.seed + 1) % 10000 } })}>
              <Dice /> Another piece of it
            </button>
          )}
        </>
      )}
    </Section>
  )
}

function Kinds({ now, onChange }: { now: PatternKind | undefined; onChange: (kind: PatternKind | null) => void }) {
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => {
    const on = list.current?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (on && list.current) list.current.scrollLeft = on.offsetLeft - list.current.clientWidth / 2 + on.offsetWidth / 2
  }, [])
  return (
    <ul class="kinds" ref={list} aria-label="Kinds of pattern">
      <li>
        <button type="button" aria-pressed={!now} onClick={() => onChange(null)}>
          <i class="plain" />
          <span>None</span>
        </button>
      </li>
      {PATTERN_KINDS.map((k) => (
        <li key={k}>
          <button type="button" aria-pressed={now === k} title={PATTERNS[k].name} onClick={() => onChange(k)}>
            <img src={`chips/${PATTERNS[k].picture}.webp`} alt="" width={52} height={52} loading="lazy" draggable={false} />
            <span>{PATTERNS[k].name}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}
