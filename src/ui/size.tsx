// The size and the kind of the saved picture. It is set in Film and once more when one saves.
import * as edit from '../core/project.ts'
import type { Picture } from '../core/types.ts'
import * as s from '../app/store.ts'
import { mmFor, pixelsFor } from '../io/png.ts'
import { Select, Tick } from './controls.tsx'

export const PICTURES = 'image/png,image/jpeg,image/webp,image/svg+xml,image/avif'

const LARGEST = 8192
const SHAPES: [string, number, number][] = [
  ['3:2', 3, 2],
  ['4:3', 4, 3],
  ['1:1', 1, 1],
  ['4:5', 4, 5],
  ['16:9', 16, 9],
  ['9:16', 9, 16],
]

function Pixels({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  return (
    <input
      type="number"
      min={64}
      max={LARGEST}
      aria-label={label}
      value={value}
      onChange={(e) => {
        const n = Math.round(Number(e.currentTarget.value))
        if (n >= 64 && n <= LARGEST) onChange(n)
        else e.currentTarget.value = String(value)
      }}
    />
  )
}

export function PictureSize() {
  const p = s.project.value
  const pic = p.picture
  const set = (change: Partial<Picture>): void => s.change(edit.setPicture(p, change), 'picture')
  const ratio = pic.width / pic.height
  const shape = SHAPES.find(([, w, h]) => Math.abs(w / h - ratio) < 0.004)?.[0] ?? 'own'
  const cm = (px: number): string => (mmFor(px, pic.dpi) / 10).toFixed(1)
  const papers = [['Web', 1600, 72], ['A5', pixelsFor(210, 300), 300], ['A4', pixelsFor(297, 300), 300], ['A3', pixelsFor(420, 300), 300]] as const
  return (
    <div class="size">
      <div class="pixels">
        <Pixels label="Width in pixels" value={pic.width} onChange={(width) => set({ width, height: Math.min(LARGEST, Math.round(width / ratio)) })} />
        <span aria-hidden="true">×</span>
        <Pixels label="Height in pixels" value={pic.height} onChange={(height) => set({ height, width: Math.min(LARGEST, Math.round(height * ratio)) })} />
        <span>px</span>
      </div>
      <div class="papers">
        {papers.map(([name, long, dpi]) => (
          <button type="button" key={name} onClick={() => set(ratio >= 1 ? { width: long, height: Math.round(long / ratio), dpi } : { height: long, width: Math.round(long * ratio), dpi })}>
            {name}
          </button>
        ))}
      </div>
      <Select
        label="Shape"
        value={shape}
        options={[...SHAPES.map(([name]) => [name, name] as const), ...(shape === 'own' ? [['own', 'Own shape'] as const] : [])]}
        onChange={(name) => {
          const it = SHAPES.find((x) => x[0] === name)
          if (!it) return
          const width = Math.round(Math.sqrt((pic.width * pic.height * it[1]) / it[2]) / 2) * 2
          set({ width, height: Math.round((width * it[2]) / it[1] / 2) * 2 })
        }}
      />
      <Select label="File" value={pic.format} options={[['png', 'PNG'], ['jpeg', 'JPEG'], ['webp', 'WebP']]} onChange={(format) => set({ format })} />
      <Select label="Print" value={String(pic.dpi)} options={[72, 150, 300, 600].map((d) => [String(d), `${d} dpi`] as const)} onChange={(d) => set({ dpi: Number(d) })} />
      <p class="quiet">
        In print {cm(pic.width)} × {cm(pic.height)} cm{pic.format === 'webp' && ". A WebP file doesn't say so itself"}
      </p>
      {pic.format !== 'jpeg' && <Tick label="See-through background" value={pic.transparent} hint="Without the backdrop. The shadow stays." onChange={(transparent) => set({ transparent })} />}
    </div>
  )
}
