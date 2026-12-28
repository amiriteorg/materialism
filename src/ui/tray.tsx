import { signal, useComputed, useSignal } from '@preact/signals'
import { useEffect, useRef } from 'preact/hooks'
import { frameCount } from '../core/film.ts'
import { sameCamera } from '../core/camera.ts'
import { STYLES, sameGrade } from '../core/grade.ts'
import { STUDIOS, sameShine } from '../core/light.ts'
import { CAMERAS, styleOf } from '../core/optics.ts'
import type { Place } from '../core/light.ts'
import { FAMILIES, oftenFirst } from '../core/materials.ts'
import type { Preset } from '../core/materials.ts'
import { clamp } from '../core/math.ts'
import * as edit from '../core/project.ts'
import type { Light as LightOf, Material } from '../core/types.ts'
import { viewsOf } from '../core/views.ts'
import * as s from '../app/store.ts'
import { chipFor } from '../app/chips.ts'
import { lightIt, own, suits, trying } from '../app/autolight.ts'
import { scouted, views } from '../app/scout.ts'
import { ACCENT, hitAt } from './viewport.tsx'
import { filterOf, vignetteOf } from './grade.tsx'
import { Close, Light, Pause, Play, Search } from './icons.tsx'

// Materials

function Chip({ preset, material }: { preset?: Preset; material?: Material }) {
  const it = (material ?? preset)!
  const image = chipFor(it, !!material)
  const start = useRef<{ x: number; y: number } | null>(null)
  const dragging = useSignal<{ x: number; y: number } | null>(null)
  // The browser sends a click after a drag too. That one mustn't count
  const dragged = useRef(false)

  const put = (parts: string[]): void => {
    if (parts.length === 0) return
    const p = s.project.value
    if (material) s.change(edit.assign(p, parts, material.id))
    else if (preset) s.give_(preset, parts)
  }
  /** Over a chosen part the material goes to all that are chosen, otherwise to the one under the pointer. */
  const partsUnder = (x: number, y: number): string[] => {
    const hit = hitAt(x, y)
    if (!hit) return []
    return s.chosenParts.value.includes(hit.id) ? s.chosenParts.value : [hit.id]
  }
  const down = (e: PointerEvent): void => {
    if (e.button !== 0) return
    start.current = { x: e.clientX, y: e.clientY }
    dragged.current = false
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  const move = (e: PointerEvent): void => {
    if (!start.current) return
    if (!dragging.value) {
      const dx = Math.abs(e.clientX - start.current.x)
      const dy = Math.abs(e.clientY - start.current.y)
      if (Math.hypot(dx, dy) < 6) return
      // On a touch screen a sideways swipe moves the tray
      if (e.pointerType === 'touch' && dx > dy) return void (start.current = null)
    }
    dragged.current = true
    dragging.value = { x: e.clientX, y: e.clientY }
    const parts = partsUnder(e.clientX, e.clientY)
    const now = s.trying.value
    if (parts.join() !== (now?.parts.join() ?? '')) s.trying.value = parts.length > 0 ? { parts, material: material ?? { ...edit.cleanMaterial(preset), id: 'trying' } } : null
  }
  const up = (e: PointerEvent): void => {
    const was = dragging.value
    start.current = null
    dragging.value = null
    s.trying.value = null
    if (was && e.type !== 'pointercancel') put(partsUnder(e.clientX, e.clientY))
  }
  const own = preset?.family === 'Mine'
  return (
    <li class="chip" data-on={(material ? s.chosenMaterial.value?.id === material.id : s.chosenMaterial.value?.name === it.name) || undefined}>
      <button
        type="button"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onClick={() => {
          if (dragged.current) return void (dragged.current = false)
          if (s.chosenParts.value.length > 0) put(s.chosenParts.value)
          else if (material) s.choose(edit.partsWith(s.project.value, material.id))
          else s.say('Choose a part first, or drag the material onto it')
        }}
        title={it.name}
      >
        <img src={image} alt="" draggable={false} loading="lazy" width={84} height={84} />
        <span>{it.name}</span>
      </button>
      {own && (
        <button type="button" class="icon late" aria-label={`Remove ${it.name} from your library`} title="Remove from your library" onClick={() => s.forgetMaterial(preset!.id)}>
          <Close />
        </button>
      )}
      {dragging.value && <img class="ghost" src={image} alt="" style={{ left: `${dragging.value.x}px`, top: `${dragging.value.y}px` }} data-over={!!s.trying.value || undefined} />}
    </li>
  )
}

const family = { value: 'All' }

function Materials() {
  const p = s.project.value
  const shown = useSignal(family.value)
  const find = useSignal('')
  const list = useRef<HTMLUListElement>(null)
  const used = [...new Set(Object.values(s.currentLook.value.assign))].flatMap((id) => (p.materials[id] ? [p.materials[id]!] : []))
  const all = s.allPresets.value
  const text = find.value.trim().toLowerCase()
  const names = ['All', 'In use', ...(s.library.value.length > 0 ? ['Mine'] : []), ...FAMILIES]
  const presets = !text && shown.value === 'All' ? oftenFirst(all) : all.filter((m) => (text ? `${m.name} ${m.family}`.toLowerCase().includes(text) : m.family === shown.value))
  // The material of a chosen part comes into view, unless somebody has moved the tray to look for another one
  const left = useRef(0)
  const chosen = s.chosenMaterial.value?.name
  useEffect(() => {
    const ul = list.current
    const chip = ul?.querySelector<HTMLElement>('.chip[data-on]')
    if (!ul || !chip || Math.abs(ul.scrollLeft - left.current) > 2) return
    if (chip.offsetLeft >= ul.scrollLeft && chip.offsetLeft + chip.offsetWidth <= ul.scrollLeft + ul.clientWidth) return
    left.current = Math.min(ul.scrollWidth - ul.clientWidth, Math.max(0, chip.offsetLeft - ul.clientWidth / 2))
    ul.scrollTo({ left: left.current, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }, [chosen, s.chosenParts.value.join()])
  return (
    <div class="tray materials">
      <nav class="tabs" aria-label="Kinds of material">
        <h2>Materials</h2>
        {names.map((n) => (
          <button type="button" key={n} aria-pressed={!text && shown.value === n} onClick={() => { shown.value = family.value = n; find.value = ''; left.current = 0; list.current?.scrollTo({ left: 0 }) }}>
            {n}
          </button>
        ))}
        <label class="find">
          <Search />
          <input type="search" placeholder="Find a material" aria-label="Find a material" value={find.value} onInput={(e) => (find.value = e.currentTarget.value)} />
        </label>
      </nav>
      <ul class="chips" ref={list} onWheel={sideways}>
        {!text && shown.value === 'In use' ? used.map((m) => <Chip material={m} key={m.id} />) : presets.map((m) => <Chip preset={m} key={m.id} />)}
        {presets.length === 0 && shown.value !== 'In use' && <li class="empty">No material is called that.</li>}
      </ul>
    </div>
  )
}

// Presets: pictures of what a click will do, on the person's own product

function Tile({ name, hint, on, image, filter, dark, onClick }: { name: string; hint?: string; on: boolean; image: string | undefined; filter?: string; dark?: number; onClick: () => void }) {
  return (
    <li class="tile" data-on={on || undefined}>
      <button type="button" aria-pressed={on} onClick={onClick} title={hint ?? name}>
        <span class="shows" data-waits={!image || undefined}>
          {image && <img src={image} alt="" draggable={false} {...(filter ? { style: { filter } } : {})} />}
          {!!dark && <i style={{ background: vignetteOf(dark) }} />}
        </span>
        <span class="called">{name}</span>
      </button>
    </li>
  )
}

const sideways = (e: WheelEvent & { currentTarget: HTMLElement }): void => {
  if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY
}

/** Two found lights can have the names of studios, so what counts is how they shine. */
const sameLight = (a: LightOf, b: LightOf): boolean => sameShine(a, b) && a.backdropColor === b.backdropColor
const OWN = 'For this product'
const place = signal<'All' | Place | typeof OWN>('All')

function Lights() {
  const light = s.currentLight.value
  const mine = own.value
  const shown = place.value === OWN && !mine ? 'All' : place.value
  const list = STUDIOS.filter((x) => shown === 'All' || x.place === shown)
  const far = trying.value
  const start = async (): Promise<void> => {
    if (await lightIt()) place.value = OWN
  }
  return (
    <div class="tray">
      <nav class="tabs" aria-label="Kinds of light">
        <h2>Lighting</h2>
        {([...(mine ? [OWN] : []), 'All', 'Studio', 'Indoors', 'Outdoors'] as ('All' | Place | typeof OWN)[]).map((n) => (
          <button type="button" key={n} aria-pressed={shown === n} onClick={() => (place.value = n)}>{n}</button>
        ))}
        {/* It keeps the keyboard while it works, which a disabled button would lose */}
        <button type="button" class="own" disabled={s.saving.value} aria-disabled={far !== null} onClick={() => void start()} title="Tries lamps around your product, and keeps the lights that suit it">
          {far === null ? <Light /> : <progress value={far} aria-hidden="true" />}
          {far !== null ? 'Trying lamps' : mine && suits() ? 'Use the best one' : mine ? 'Light it again' : 'Light it for me'}
        </button>
        <span class="unseen" role="status">{far !== null ? 'Trying lamps around your product' : shown === OWN ? `${mine!.length} lights for this product` : ''}</span>
      </nav>
      <ul class="tiles" onWheel={sideways}>
        {shown === OWN && mine!.map((x) => <Tile key={x.id} name={x.light.name} hint={x.hint} on={sameLight(light, x.light)} image={scouted.value.get(`light own ${x.id}`)} onClick={() => s.takeLight(x.light)} />)}
        {shown !== OWN && list.map((x) => <Tile key={x.id} name={x.name} on={light.name === x.name} image={scouted.value.get(`light ${x.id}`)} onClick={() => s.useStudio(x.id)} />)}
      </ul>
    </div>
  )
}

function Views() {
  const p = s.project.value
  // The small pictures have a shape of their own, so the view is worked out again for the real one
  const real = useComputed(() => new Map(viewsOf(s.project.value, s.boxes.value, s.bounds.value, s.aspect.value).map((v) => [v.id, { ...v.camera, fstop: s.project.value.camera.fstop }])))
  return (
    <div class="tray">
      <nav class="tabs" aria-label="Views and cameras">
        <h2>Camera</h2>
        {([['views', 'Views'], ['lenses', 'Lenses and film']] as const).map(([id, n]) => (
          <button type="button" key={id} aria-pressed={s.cameraRow.value === id} onClick={() => (s.cameraRow.value = id)}>{n}</button>
        ))}
      </nav>
      <ul class="tiles" onWheel={sideways}>
        {s.cameraRow.value === 'lenses' && CAMERAS.map((x) => <Tile key={x.id} name={x.name} hint={x.hint} on={styleOf(p.camera)?.id === x.id} image={scouted.value.get(`lens ${x.id}`)} onClick={() => s.useCamera(x)} />)}
        {s.cameraRow.value === 'views' && views.value.map((v) => {
          const c = real.value.get(v.id)
          return <Tile key={v.id} name={v.name} on={!!c && sameCamera({ ...c, focus: p.camera.focus }, p.camera)} image={scouted.value.get(`view ${v.id}`)} onClick={() => c && s.mayMove() && s.look({ ...p, camera: { ...c, focus: p.camera.focus } })} />
        })}
      </ul>
    </div>
  )
}

function Styles() {
  const p = s.project.value
  return (
    <div class="tray">
      <nav class="tabs" aria-label="Styles"><h2>Styles</h2></nav>
      <ul class="tiles" onWheel={sideways}>
        {STYLES.map((x) => <Tile key={x.id} name={x.name} on={sameGrade(x.grade, p.grade)} image={s.plain.value?.url} filter={filterOf(x.id, x.grade)} dark={x.grade.vignette} onClick={() => s.change({ ...p, grade: x.grade })} />)}
      </ul>
    </div>
  )
}

// Film

function FilmStrip() {
  const p = s.project.value
  const film = p.film
  const t = s.time.value ?? 0
  const track = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: string; from: number; to: number; x: number; side: 'both' | 'from' | 'to' } | null>(null)
  const frames = useComputed(() => frameCount(s.project.value.film))
  useEffect(() => {
    if (!s.playing.value) return
    let last = performance.now()
    let stop = 0
    const tick = (now: number): void => {
      const seconds = s.project.value.film.seconds
      s.time.value = ((s.time.value ?? 0) + (now - last) / 1000) % seconds
      last = now
      stop = requestAnimationFrame(tick)
    }
    stop = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(stop)
  }, [s.playing.value])
  const secondsAt = (x: number): number => {
    const b = track.current!.getBoundingClientRect()
    return clamp((x - b.left) / b.width, 0, 1) * film.seconds
  }
  const scrub = (e: PointerEvent): void => {
    s.playing.value = false
    s.time.value = Math.min(secondsAt(e.clientX), film.seconds - 1 / film.fps)
  }
  const snap = (v: number): number => Math.round(v * film.fps) / film.fps
  const pc = (v: number): string => `${(v / film.seconds) * 100}%`
  return (
    <div class="tray film">
      <div class="transport">
        <button type="button" class="play" aria-label={s.playing.value ? 'Stop' : 'Play'} onClick={() => (s.playing.value = !s.playing.value)}>
          {s.playing.value ? <Pause /> : <Play />}
        </button>
        <span class="clock">
          {t.toFixed(2)} s
          <i>of {film.seconds} s, {frames.value} pictures</i>
        </span>
      </div>
      <div class="lanes">
        <div
          class="ruler"
          ref={track}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); scrub(e) }}
          onPointerMove={(e) => e.buttons && !drag.current && scrub(e)}
          role="slider"
          tabIndex={0}
          aria-label="Time"
          aria-valuemin={0}
          aria-valuemax={film.seconds}
          aria-valuenow={Number(t.toFixed(2))}
          onKeyDown={(e) => {
            const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
            if (by) s.time.value = clamp(t + by / film.fps, 0, film.seconds - 1 / film.fps)
          }}
        >
          {Array.from({ length: Math.floor(film.seconds) + 1 }, (_, i) => <i key={i} style={{ left: pc(i) }}>{i}</i>)}
        </div>
        <div class="lane" data-fixed>
          {film.turns !== 0 && <span class="bar" style={{ left: 0, width: '100%' }}>Turns around {Math.abs(film.turns) === 1 ? 'once' : `${Math.abs(film.turns)} times`}</span>}
          {film.turns === 0 && <span class="none">The camera stands still</span>}
        </div>
        {film.apart > 0 && (
          <div class="lane" data-fixed>
            <span class="bar" style={{ left: 0, width: '40%' }}>Comes apart</span>
            <span class="bar" style={{ left: '60%', width: '40%' }}>Goes together</span>
          </div>
        )}
        {film.moves.map((m) => (
          <div class="lane" key={m.id}>
            <button
              type="button"
              class="bar"
              data-on={(s.picked.value?.kind === 'move' && s.picked.value.id === m.id) || undefined}
              style={{ left: pc(m.from), width: pc(m.to - m.from) }}
              onPointerDown={(e) => {
                const b = e.currentTarget.getBoundingClientRect()
                const side = e.clientX - b.left < 8 ? 'from' : b.right - e.clientX < 8 ? 'to' : 'both'
                e.currentTarget.setPointerCapture(e.pointerId)
                drag.current = { id: m.id, from: m.from, to: m.to, x: e.clientX, side }
                s.picked.value = { kind: 'move', id: m.id }
              }}
              onPointerMove={(e) => {
                const d = drag.current
                if (!d) return
                const by = ((e.clientX - d.x) / track.current!.clientWidth) * film.seconds
                const least = 1 / film.fps
                let from = d.side === 'to' ? d.from : snap(d.from + by)
                let to = d.side === 'from' ? d.to : snap(d.to + by)
                if (d.side === 'both') {
                  const shift = from < 0 ? -from : to > film.seconds ? film.seconds - to : 0
                  from += shift
                  to += shift
                } else {
                  from = clamp(from, 0, to - least)
                  to = clamp(to, from + least, film.seconds)
                }
                s.change(edit.setFilm(s.project.value, { moves: s.project.value.film.moves.map((x) => (x.id === d.id ? { ...x, from, to } : x)) }), 'move')
              }}
              onPointerUp={() => { drag.current = null; s.rest() }}
              onPointerCancel={() => { drag.current = null; s.rest() }}
            >
              {m.name}
            </button>
          </div>
        ))}
        <i class="head" style={{ left: pc(t), background: ACCENT }} aria-hidden="true" />
      </div>
    </div>
  )
}

export function Tray() {
  if (s.mode.value === 'light') return <Lights />
  if (s.mode.value === 'camera') return <Views />
  if (s.mode.value === 'film') return s.output.value === 'still' ? <Styles /> : <FilmStrip />
  return <Materials />
}

