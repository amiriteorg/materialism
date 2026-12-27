import { useSignal } from '@preact/signals'
import { useEffect, useRef } from 'preact/hooks'
import { tilts } from '../core/around.ts'
import { frameCount } from '../core/film.ts'
import * as edit from '../core/project.ts'
import type { Picture } from '../core/types.ts'
import { canFilm, filmSize, job, QUALITY, saveAll, saveFilm, savePicture, saveTurning, turningName, turningSize } from '../app/output.ts'
import type { Quality } from '../app/output.ts'
import * as s from '../app/store.ts'
import { mmFor, pixelsFor } from '../io/png.ts'
import { frameCode } from '../io/turning.ts'
import { Choice, Tick } from './controls.tsx'
import { Close } from './icons.tsx'

const LARGEST = 8192

function Pixels({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  return (
    <label class="field">
      <span>{label}</span>
      <input
        type="number"
        min={64}
        max={LARGEST}
        value={value}
        onChange={(e) => {
          const n = Math.round(Number(e.currentTarget.value))
          if (n >= 64 && n <= LARGEST) onChange(n)
          else e.currentTarget.value = String(value)
        }}
      />
    </label>
  )
}

export function SaveDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const what = useSignal<'picture' | 'all' | 'film' | 'web'>('picture')
  const quality = useSignal<Quality>('good')
  const filmHeight = useSignal(1080)
  const asPictures = useSignal(!canFilm())
  const offLooks = useSignal<string[]>([])
  const long = useSignal(1200)
  const steps = useSignal(36)
  const higher = useSignal(false)
  const copied = useSignal<string | null>(null)
  const p = s.project.value
  const pic = p.picture
  const set = (change: Partial<Picture>): void => s.change(edit.setPicture(p, change), 'picture')
  const looks = p.looks.filter((l) => !offLooks.value.includes(l.id))
  const rows = higher.value ? tilts(p.camera, 3).length : 1
  const count = what.value === 'web' ? looks.length * steps.value * rows : looks.length * p.shots.length
  useEffect(() => {
    if (open) {
      if (s.mode.value === 'film') what.value = 'film'
      else if (what.value === 'film') what.value = 'picture'
      dialog.current?.showModal()
    } else dialog.current?.close()
  }, [open])
  const ratio = pic.width / pic.height
  const mm = (px: number): string => (mmFor(px, pic.dpi) / 10).toFixed(1)
  const go = (): void => {
    onClose()
    if (what.value === 'picture') void savePicture(quality.value)
    else if (what.value === 'all') void saveAll(quality.value, looks.map((l) => l.id), p.shots.map((x) => x.id))
    else if (what.value === 'web') void saveTurning(quality.value, looks.map((l) => l.id), long.value, { steps: steps.value, rows: higher.value ? 3 : 1 })
    else void saveFilm(quality.value, filmHeight.value, asPictures.value)
  }
  const size = filmSize(p, filmHeight.value)
  const web = turningSize(p, long.value)
  const lookTicks = p.looks.map((l) => <Tick key={l.id} label={l.name} value={!offLooks.value.includes(l.id)} onChange={(on) => (offLooks.value = on ? offLooks.value.filter((x) => x !== l.id) : [...offLooks.value, l.id])} />)
  const code = frameCode(turningName(p), p.name, web.width, web.height)
  const copy = (): void => {
    navigator.clipboard.writeText(code).then(() => (copied.value = code), () => (copied.value = ''))
  }
  return (
    <dialog ref={dialog} class="save" onClose={onClose} onClick={(e) => e.target === dialog.current && onClose()} aria-labelledby="save-title">
      <header>
        <h2 id="save-title">Save</h2>
        <button type="button" class="icon" aria-label="Close" onClick={onClose}><Close /></button>
      </header>
      <Choice label="What to save" value={what.value} options={[['picture', 'This picture'], ['all', 'All looks and shots'], ['film', 'The film'], ['web', 'For a website']]} onChange={(v) => (what.value = v)} />
      {(what.value === 'picture' || what.value === 'all') && (
        <>
          <div class="fields">
            <Pixels label="Width in pixels" value={pic.width} onChange={(width) => set({ width, height: Math.min(LARGEST, Math.round(width / ratio)) })} />
            <Pixels label="Height in pixels" value={pic.height} onChange={(height) => set({ height, width: Math.min(LARGEST, Math.round(height * ratio)) })} />
            <label class="field">
              <span>Points per inch</span>
              <select value={String(pic.dpi)} onChange={(e) => set({ dpi: Number(e.currentTarget.value) })}>
                {[72, 150, 300, 600].map((d) => <option value={d} key={d}>{d}</option>)}
              </select>
            </label>
          </div>
          <p class="quiet">In print: {mm(pic.width)} × {mm(pic.height)} cm{pic.format === 'webp' && '. A WebP file doesn\'t say so itself, PNG and JPEG do'}</p>
          <div class="sizes">
            {([['Web', 1600, 72], ['A5', pixelsFor(210, 300), 300], ['A4', pixelsFor(297, 300), 300], ['A3', pixelsFor(420, 300), 300]] as const).map(([name, long, dpi]) => (
              <button type="button" class="text" key={name} onClick={() => set(ratio >= 1 ? { width: long, height: Math.round(long / ratio), dpi } : { height: long, width: Math.round(long * ratio), dpi })}>{name}</button>
            ))}
          </div>
          <Choice label="Kind of file" value={pic.format} options={[['png', 'PNG'], ['jpeg', 'JPEG'], ['webp', 'WebP']]} onChange={(format) => set({ format })} />
          {pic.format !== 'jpeg' && <Tick label="See-through background" value={pic.transparent} onChange={(transparent) => set({ transparent })} hint="Without the backdrop. The shadow stays." />}
        </>
      )}
      {what.value === 'all' && (
        <div class="all">
          {p.shots.length === 0 ? (
            <p>There are no shots yet. Open Camera and choose “Keep this view” for each view that you want.</p>
          ) : (
            <>
              {lookTicks}
              <p class="quiet">{count} pictures: each look in {p.shots.length === 1 ? 'the one shot' : `all ${p.shots.length} shots`}, in one zip file</p>
            </>
          )}
        </div>
      )}
      {what.value === 'film' && (
        <>
          <Choice label="Size" value={String(filmHeight.value)} options={[['720', '720p'], ['1080', '1080p'], ['2160', '4K']]} onChange={(v) => (filmHeight.value = Number(v))} />
          <p class="quiet">{size.width} × {size.height}, {p.film.seconds} seconds, {frameCount(p.film)} pictures</p>
          <Choice label="Kind of file" value={asPictures.value ? 'png' : 'mp4'} options={[['mp4', 'MP4'], ['png', 'Single PNGs']]} onChange={(v) => (asPictures.value = v === 'png')} />
          {!canFilm() && <p class="quiet">This browser can't write films, only single pictures.</p>}
        </>
      )}
      {what.value === 'web' && (
        <>
          <p>One page with the product, which visitors turn with a finger or the mouse. It starts from where the camera is now.</p>
          {p.looks.length > 1 && <div class="all">{lookTicks}</div>}
          <div class="fields two">
            <label class="field">
              <span>Pictures in one turn</span>
              <select value={String(steps.value)} onChange={(e) => (steps.value = Number(e.currentTarget.value))}>
                {[24, 36, 72].map((n) => <option value={n} key={n}>{n}</option>)}
              </select>
            </label>
            <label class="field">
              <span>{web.width >= web.height ? 'Width' : 'Height'} in pixels</span>
              <select value={String(long.value)} onChange={(e) => (long.value = Number(e.currentTarget.value))}>
                {[800, 1200, 1600].map((n) => <option value={n} key={n}>{n}</option>)}
              </select>
            </label>
          </div>
          <div>
            <Tick label="Also from higher up" value={higher.value} onChange={(v) => (higher.value = v)} hint="Three times as many pictures. Visitors can tip the product towards them." />
            <Tick label="See-through background" value={pic.transparent} onChange={(transparent) => set({ transparent })} hint="The colour of your website shows behind the product. The shadow stays." />
          </div>
          <p class="quiet">{count} pictures of {web.width} × {web.height}, in one HTML file. Put it on your website beside the page that shows it.</p>
          {copied.value === '' ? <p class="quiet">This browser doesn't let us copy. Here is the line: <code>{code}</code></p> : <p><button type="button" class="text" onClick={copy}>{copied.value === code ? 'Copied. Paste it into your page' : 'Copy the line that shows it in your page'}</button></p>}
        </>
      )}
      <Choice label="Quality" value={quality.value} options={(Object.keys(QUALITY) as Quality[]).map((q) => [q, QUALITY[q].name] as const)} onChange={(v) => (quality.value = v)} />
      <footer>
        <button type="button" class="button main" onClick={go} disabled={(what.value !== 'picture' && what.value !== 'film' && count === 0) || Object.keys(p.parts).length === 0}>
          {what.value === 'picture' ? 'Save the picture' : what.value === 'all' ? 'Save all pictures' : what.value === 'web' ? 'Save the page' : 'Save the film'}
        </button>
      </footer>
    </dialog>
  )
}

const several = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`
const duration = (x: number): string => (x < 59.5 ? several(Math.max(1, Math.round(x)), 'second') : x < 5400 ? several(Math.round(x / 60), 'minute') : `${(x / 3600).toFixed(1)} hours`)

export function Working() {
  const j = job.value
  if (!j) return null
  return (
    <div class="working" role="status">
      {j.preview && <img src={j.preview} alt="" />}
      <div>
        <h2>{j.title}</h2>
        <progress max={1} value={j.done} aria-label={j.title} />
        <p class="quiet">{Math.floor(j.done * 100)} %{j.left !== null ? `, about ${duration(j.left)} left` : ''}</p>
      </div>
      <button type="button" class="button" onClick={j.cancel}>Stop</button>
    </div>
  )
}
