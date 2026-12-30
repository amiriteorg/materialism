import type { ComponentChildren } from 'preact'
import { useEffect, useId, useRef, useState } from 'preact/hooks'
import { parseColor } from '../core/color.ts'
import { clamp } from '../core/math.ts'
import { rest } from '../app/store.ts'
import { ENDING } from '../io/file.ts'
import { MODELS } from '../io/open.ts'
import { Fold } from './icons.tsx'

/** Everything that can be opened: models, projects, pictures for labels and pictures of light. */
export const ACCEPT = [...MODELS.map((m) => `.${m}`), ENDING, '.zip', '.bin', '.mtl', '.png', '.jpg', '.jpeg', '.webp', '.svg', '.hdr', '.exr'].join(',')

/** A group with a title. With `shut` it can be folded, and begins like that when it is true. */
export function Section({ title, children, aside, shut }: { title: string; children: ComponentChildren; aside?: ComponentChildren; shut?: boolean }) {
  const [open, setOpen] = useState(!shut)
  const folds = shut !== undefined
  return (
    <section class="section" data-shut={(folds && !open) || undefined}>
      <header>
        {folds ? (
          <h3>
            <button type="button" class="folder" aria-expanded={open} onClick={() => setOpen(!open)}>
              <Fold open={open} />
              {title}
            </button>
          </h3>
        ) : (
          <h3>{title}</h3>
        )}
        {aside}
      </header>
      {open && children}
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
  /** Small values get more room. */
  curve?: number
  hint?: string
  onInput: (value: number) => void
  onStart?: () => void
  onEnd?: () => void
}

export function Slider({ label, value, min, max, step, unit = '', curve = 1, hint, onInput, onStart, onEnd }: SliderProps) {
  const id = useId()
  const [typed, setTyped] = useState<string | null>(null)
  const digits = step !== undefined ? Math.max(0, -Math.floor(Math.log10(step) + 1e-9)) : max - min > 50 ? (curve > 1 && value < 10 ? (value < 1 ? 2 : 1) : 0) : max - min > 5 ? 1 : 2
  const place = (v: number): number => ((clamp(v, min, max) - min) / (max - min)) ** (1 / curve)
  const round = (v: number): number => (step ? Math.round(v / step) * step : v)
  const at = place(value)
  // A setting that goes both ways is filled from its middle
  const from = min < 0 && max > 0 ? place(0) : 0
  const enter = (): void => {
    const n = typed === null ? NaN : Number(typed.replace(',', '.').replace(/[^\d.-]/g, ''))
    // Who only comes by changes nothing
    if (Number.isFinite(n) && typed !== value.toFixed(digits)) onInput(clamp(n, min, max))
    setTyped(null)
    rest()
  }
  return (
    <div class="slider" title={hint}>
      <label for={id}>{label}</label>
      <input
        id={id}
        type="range"
        min={0}
        max={1}
        step={0.001}
        value={at}
        style={{ '--from': `${Math.min(from, at) * 100}%`, '--to': `${Math.max(from, at) * 100}%` }}
        aria-valuetext={`${value.toFixed(digits)} ${unit}`}
        onPointerDown={onStart}
        onPointerUp={onEnd}
        onPointerCancel={onEnd}
        onInput={(e) => onInput(clamp(round(min + (max - min) * Number(e.currentTarget.value) ** curve), min, max))}
        onDblClick={() => {
          if (from > 0) onInput(0)
          rest()
        }}
        onChange={rest}
      />
      <span class="number">
        <input
          type="text"
          inputMode="decimal"
          aria-label={`${label}${unit ? `, ${unit}` : ''}`}
          value={typed ?? value.toFixed(digits)}
          onFocus={(e) => {
            setTyped(value.toFixed(digits))
            e.currentTarget.select()
          }}
          onInput={(e) => setTyped(e.currentTarget.value)}
          onBlur={enter}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') setTyped(null)
            const by = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0
            if (!by) return
            e.preventDefault()
            const next = clamp(value + by * (e.shiftKey ? 10 : 1) * (step ?? 10 ** -digits), min, max)
            onInput(next)
            setTyped(next.toFixed(digits))
          }}
        />
        {unit && <i>{unit}</i>}
      </span>
    </div>
  )
}

export function ColorField({ label, value, onInput }: { label: string; value: string; onInput: (value: string) => void }) {
  const [typed, setTyped] = useState<string | null>(null)
  const enter = (): void => {
    const c = typed === null ? null : parseColor(typed)
    if (c && c.toUpperCase() !== value.toUpperCase()) onInput(c)
    setTyped(null)
    rest()
  }
  return (
    <div class="color">
      <span>{label}</span>
      <label class="well" style={{ background: value }}>
        <input type="color" value={value} aria-label={label} onInput={(e) => onInput(e.currentTarget.value)} onChange={rest} />
      </label>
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
    </div>
  )
}

export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void }) {
  // One of them has to be there for the keyboard, also when none is chosen
  const first = options.some(([v]) => v === value) ? value : options[0]![0]
  return (
    <div
      class="choice"
      role="radiogroup"
      aria-label={label}
      onKeyDown={(e) => {
        const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
        if (!by) return
        e.preventDefault()
        const next = (options.findIndex(([v]) => v === value) + by + options.length) % options.length
        onChange(options[next]![0])
        ;(e.currentTarget.children[next] as HTMLElement).focus()
      }}
    >
      {options.map(([v, name]) => (
        <button type="button" role="radio" aria-checked={v === value} tabIndex={v === first ? 0 : -1} key={v} onClick={() => onChange(v)}>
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

/** A switch. With `bare` its label is only read out, because a heading beside it says the same. */
export function Tick({ label, value, onChange, hint, icon, bare }: { label: string; value: boolean; onChange: (value: boolean) => void; hint?: string; icon?: ComponentChildren; bare?: boolean }) {
  return (
    <label class="tick" title={hint}>
      {icon}
      {!bare && <span>{label}</span>}
      <input type="checkbox" role="switch" aria-label={bare ? label : undefined} checked={value} onChange={(e) => onChange(e.currentTarget.checked)} />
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
export function Name({ value, onChange, label, onClick }: { value: string; onChange: (value: string) => void; label: string; onClick?: () => void }) {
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
    <span class="name" role="button" tabIndex={0} aria-label={`${label}: ${value}. Press Enter to change it.`} title={`${value} (double-click to rename)`} onClick={onClick} onDblClick={() => setOpen(true)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setOpen(true) } }}>
      {value}
    </span>
  )
}

let field: HTMLInputElement | undefined

export function pickFile(accept: string, use: (files: File[]) => void, many = false): void {
  field?.remove()
  const input = (field = document.createElement('input'))
  input.type = 'file'
  // iPhones and iPads don't let anybody choose a file with an ending they don't know, such as a STEP file or a project
  if (!(accept.includes('.') && /Apple/.test(navigator.vendor) && navigator.maxTouchPoints > 1)) input.accept = accept
  input.multiple = many
  input.onchange = () => input.files?.length && use([...input.files])
  // They also only give the file to a field that is in the page
  input.hidden = true
  document.body.append(input)
  input.click()
}
