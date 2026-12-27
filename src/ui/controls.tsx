import type { ComponentChildren } from 'preact'
import { useEffect, useId, useRef, useState } from 'preact/hooks'
import { parseColor } from '../core/color.ts'
import { clamp } from '../core/math.ts'
import { rest } from '../app/store.ts'
import { ENDING } from '../io/file.ts'
import { MODELS } from '../io/open.ts'

/** Everything that can be opened: models, projects, pictures for labels and pictures of light. */
export const ACCEPT = [...MODELS.map((m) => `.${m}`), ENDING, '.bin', '.mtl', '.png', '.jpg', '.jpeg', '.webp', '.svg', '.hdr', '.exr'].join(',')

export function Section({ title, children, aside }: { title: string; children: ComponentChildren; aside?: ComponentChildren }) {
  return (
    <section class="section">
      <header>
        <h3>{title}</h3>
        {aside}
      </header>
      {children}
    </section>
  )
}

interface SliderProps {
  label: string
  value: number
  min: number
  max: number
  step?: number
  unit?: string
  /** Shows and reads the number in another scale, for example 0.4 as 40 %. */
  times?: number
  /** Small values get more room. */
  curve?: number
  hint?: string
  /** What is at the two ends, when the number alone says little. */
  ends?: [string, string]
  onInput: (value: number) => void
  onStart?: () => void
  onEnd?: () => void
}

export function Slider({ label, value, min, max, step, unit = '', times = 1, curve = 1, hint, ends, onInput, onStart, onEnd }: SliderProps) {
  const id = useId()
  const [typed, setTyped] = useState<string | null>(null)
  const digits = step !== undefined ? Math.max(0, -Math.floor(Math.log10(step * times) + 1e-9)) : times === 100 ? 0 : max - min > 50 ? 0 : max - min > 5 ? 1 : 2
  const place = ((clamp(value, min, max) - min) / (max - min)) ** (1 / curve)
  const round = (v: number): number => (step ? Math.round(v / step) * step : v)
  const enter = (): void => {
    const n = typed === null ? NaN : Number(typed.replace(',', '.').replace(/[^\d.-]/g, ''))
    if (Number.isFinite(n)) onInput(clamp(n / times, min, max))
    setTyped(null)
    rest()
  }
  return (
    <div class="slider" title={hint}>
      <label for={id}>{label}</label>
      <span class="number">
        <input
          type="text"
          inputMode="decimal"
          aria-label={`${label}${unit ? `, ${unit}` : ''}`}
          value={typed ?? (value * times).toFixed(digits)}
          onFocus={(e) => {
            setTyped((value * times).toFixed(digits))
            e.currentTarget.select()
          }}
          onInput={(e) => setTyped(e.currentTarget.value)}
          onBlur={enter}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') setTyped(null)
          }}
        />
        {unit && <i>{unit}</i>}
      </span>
      <input
        id={id}
        type="range"
        min={0}
        max={1}
        step={0.001}
        value={place}
        style={{ '--at': `${place * 100}%` }}
        aria-valuetext={`${(value * times).toFixed(digits)} ${unit}`}
        onPointerDown={onStart}
        onInput={(e) => onInput(clamp(round(min + (max - min) * Number(e.currentTarget.value) ** curve), min, max))}
        onChange={() => {
          rest()
          onEnd?.()
        }}
      />
      {ends && (
        <span class="ends" aria-hidden="true">
          <i>{ends[0]}</i>
          <i>{ends[1]}</i>
        </span>
      )}
    </div>
  )
}

export function ColorField({ label, value, onInput }: { label: string; value: string; onInput: (value: string) => void }) {
  const [typed, setTyped] = useState<string | null>(null)
  const enter = (): void => {
    const c = typed === null ? null : parseColor(typed)
    if (c) onInput(c)
    setTyped(null)
    rest()
  }
  return (
    <div class="color">
      <span>{label}</span>
      <input
        type="text"
        spellcheck={false}
        aria-label={`${label}, as a hex number`}
        value={typed ?? value.toUpperCase()}
        onFocus={(e) => {
          setTyped(value.toUpperCase())
          e.currentTarget.select()
        }}
        onInput={(e) => setTyped(e.currentTarget.value)}
        onBlur={enter}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
      <label class="well" style={{ background: value }}>
        <input type="color" value={value} aria-label={label} onInput={(e) => onInput(e.currentTarget.value)} onChange={rest} />
      </label>
    </div>
  )
}

export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void }) {
  return (
    <div class="choice" role="radiogroup" aria-label={label}>
      {options.map(([v, name]) => (
        <button type="button" role="radio" aria-checked={v === value} key={v} onClick={() => onChange(v)}>
          {name}
        </button>
      ))}
    </div>
  )
}

export function Select<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void }) {
  return (
    <label class="select">
      <span>{label}</span>
      <select
        value={value}
        onChange={(e) => {
          const next = e.currentTarget.value as T
          // It shows what is true. A choice that comes to nothing, such as a file nobody chose, must not stay in it
          e.currentTarget.value = value
          onChange(next)
        }}
      >
        {options.map(([v, name]) => (
          <option value={v} key={v}>
            {name}
          </option>
        ))}
      </select>
    </label>
  )
}

export function Tick({ label, value, onChange, hint }: { label: string; value: boolean; onChange: (value: boolean) => void; hint?: string }) {
  return (
    <label class="tick" title={hint}>
      <span>{label}</span>
      <input type="checkbox" role="switch" checked={value} onChange={(e) => onChange(e.currentTarget.checked)} />
    </label>
  )
}

/** The text field for a new name. Enter keeps it, Escape doesn't. */
export function NameField({ value, label, onDone }: { value: string; label: string; onDone: (value: string | null) => void }) {
  const field = useRef<HTMLInputElement>(null)
  const over = useRef(false)
  useEffect(() => field.current?.select(), [])
  const close = (keep: boolean): void => {
    if (over.current) return
    over.current = true
    const text = field.current?.value.trim()
    onDone(keep && text && text !== value ? text : null)
  }
  return (
    <input
      class="name"
      ref={field}
      aria-label={label}
      defaultValue={value}
      onBlur={() => close(true)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') close(true)
        if (e.key === 'Escape') close(false)
      }}
    />
  )
}

/** A name that turns into a text field when you double-click it or press Enter on it. */
export function Name({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  const [open, setOpen] = useState(false)
  if (open)
    return (
      <NameField
        value={value}
        label={label}
        onDone={(text) => {
          if (text) onChange(text)
          setOpen(false)
        }}
      />
    )
  return (
    <span class="name" role="button" tabIndex={0} aria-label={`${label}: ${value}. Press Enter to change it.`} title={`${value} (double-click to rename)`} onDblClick={() => setOpen(true)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setOpen(true) } }}>
      {value}
    </span>
  )
}

export function pickFile(accept: string, use: (files: File[]) => void, many = false): void {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = accept
  input.multiple = many
  input.onchange = () => input.files?.length && use([...input.files])
  input.click()
}
