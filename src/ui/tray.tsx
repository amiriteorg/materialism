import { useComputed, useSignal } from '@preact/signals'
import { useEffect, useRef } from 'preact/hooks'
import { frameCount } from '../core/film.ts'
import { STUDIOS, fromPicture, newLamp, paintLight, toPicture } from '../core/light.ts'
import { FAMILIES } from '../core/materials.ts'
import type { Preset } from '../core/materials.ts'
import { clamp } from '../core/math.ts'
import * as edit from '../core/project.ts'
import type { Lamp, Material } from '../core/types.ts'
import * as s from '../app/store.ts'
import { chipFor } from '../app/chips.ts'
import { ACCENT, hitAt } from './viewport.tsx'
import { Name, pickFile } from './controls.tsx'
import { Close, Pause, Play, Plus } from './icons.tsx'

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
    <li class="chip" data-on={(material && s.chosenMaterial.value?.id === material.id) || undefined}>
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
        <img src={image} alt="" draggable={false} loading="lazy" width={72} height={72} />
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
  const presets = all.filter((m) => (text ? `${m.name} ${m.family}`.toLowerCase().includes(text) : shown.value === 'All' || m.family === shown.value))
  return (
    <div class="tray materials">
      <nav class="tabs" aria-label="Kinds of material">
        {names.map((n) => (
          <button type="button" key={n} aria-pressed={!text && shown.value === n} onClick={() => { shown.value = family.value = n; find.value = ''; list.current?.scrollTo({ left: 0 }) }}>
            {n}
          </button>
        ))}
        <input type="search" placeholder="Find a material" aria-label="Find a material" value={find.value} onInput={(e) => (find.value = e.currentTarget.value)} />
      </nav>
      <ul class="chips" ref={list} onWheel={(e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) list.current!.scrollLeft += e.deltaY }}>
        {!text && shown.value === 'In use' ? used.map((m) => <Chip material={m} key={m.id} />) : presets.map((m) => <Chip preset={m} key={m.id} />)}
        {presets.length === 0 && shown.value !== 'In use' && <li class="empty">No material is called that.</li>}
      </ul>
    </div>
  )
}

// Light

function Lights() {
  const light = s.currentLight.value
  const canvas = useRef<HTMLCanvasElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: string; dx: number; dy: number; x: number; y: number } | null>(null)
  const chosen = s.picked.value?.kind === 'lamp' ? s.picked.value.id : null
  useEffect(() => {
    // Painted small and drawn with the same curve as the picture
    const w = 512
    const h = 256
    const under = light.image ? s.shelf.lightPicture(light.image) : null
    const { data } = paintLight(light, w, h, under)
    const px = new ImageData(w, h)
    for (let i = 0; i < data.length; i += 4) {
      for (let k = 0; k < 3; k++) {
        const v = data[i + k]! * 0.55
        px.data[i + k] = 255 * clamp((v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14), 0, 1) ** (1 / 2.2)
      }
      px.data[i + 3] = 255
    }
    canvas.current!.getContext('2d')!.putImageData(px, 0, 0)
  }, [light.lamps, light.sky, light.ground, light.ambient, light.brightness, light.turn, light.image, s.arrived.value])

  const at = (e: PointerEvent | MouseEvent): { x: number; y: number } => {
    const b = box.current!.getBoundingClientRect()
    return { x: (e.clientX - b.left) / b.width, y: (e.clientY - b.top) / b.height }
  }
  const outline = (l: Lamp) => {
    const { x, y } = toPicture(l.turn, l.height)
    const wide = clamp(l.width / Math.max(0.2, Math.cos((l.height * Math.PI) / 180)), 6, 360) / 360
    return { left: `${x * 100}%`, top: `${clamp(y, 0, 1) * 100}%`, width: `${wide * 100}%`, height: `${(l.tall / 180) * 100}%` }
  }
  const p = s.project.value
  return (
    <div class="tray lights">
      <div class="starts">
        <h2>Start from</h2>
        {STUDIOS.map((x) => (
          <button type="button" key={x.id} aria-pressed={light.name === x.name} onClick={() => s.useStudio(x.id)}>
            {x.name}
          </button>
        ))}
        <button type="button" onClick={() => pickFile('.hdr,.exr,image/*', ([f]) => void s.openLight(f!))}>Light picture from a file</button>
      </div>
      <div
        class="sky"
        ref={box}
        onPointerMove={(e) => {
          if (!drag.current) return
          // A click with an unsteady hand moves nothing
          if (!s.quick.value && Math.hypot(e.clientX - drag.current.x, e.clientY - drag.current.y) < 3) return
          s.quick.value = true
          const m = at(e)
          s.change(edit.changeLamp(s.project.value, drag.current.id, fromPicture((((m.x + drag.current.dx) % 1) + 1) % 1, clamp(m.y + drag.current.dy, 0, 1))), 'lamp')
        }}
        onPointerUp={() => { drag.current = null; s.quick.value = false; s.rest() }}
        onPointerCancel={() => { drag.current = null; s.quick.value = false; s.rest() }}
        onDblClick={(e) => {
          const m = at(e)
          const l = newLamp(fromPicture(m.x, m.y), edit.nextName('Lamp', light.lamps.map((x) => x.name)))
          s.change(edit.addLamp(p, l))
          s.picked.value = { kind: 'lamp', id: l.id }
          s.aim.value = 'lamp'
        }}
      >
        <canvas ref={canvas} width={512} height={256} aria-label="The light around the product, as a polished ball in its place would show it. Double-click to add a lamp." />
        {light.lamps.map((l) => (
          <button
            type="button"
            key={l.id}
            class="lamp"
            data-on={chosen === l.id || undefined}
            data-off={!l.on || undefined}
            data-round={l.shape === 'round' || undefined}
            style={outline(l)}
            aria-label={`${l.name}. Drag to move it.`}
            onPointerDown={(e) => {
              e.preventDefault()
              box.current!.setPointerCapture(e.pointerId)
              const m = at(e)
              const c = toPicture(l.turn, l.height)
              drag.current = { id: l.id, dx: c.x - m.x, dy: c.y - m.y, x: e.clientX, y: e.clientY }
              s.picked.value = { kind: 'lamp', id: l.id }
              s.aim.value = 'lamp'
            }}
            onKeyDown={(e) => {
              const by = { ArrowLeft: [-3, 0], ArrowRight: [3, 0], ArrowUp: [0, 3], ArrowDown: [0, -3] }[e.key]
              if (!by) return
              e.preventDefault()
              s.change(edit.changeLamp(p, l.id, { turn: l.turn + by[0]!, height: clamp(l.height + by[1]!, -90, 90) }), 'lamp')
            }}
            onClick={() => { s.picked.value = { kind: 'lamp', id: l.id }; s.aim.value = 'lamp' }}
          >
            <span>{l.name}</span>
          </button>
        ))}
        <span class="where" aria-hidden="true"><i>Behind</i><i>Left</i><i>In front</i><i>Right</i><i>Behind</i></span>
      </div>
      <div class="side">
        <button
          type="button"
          class="button"
          onClick={() => {
            const l = newLamp({ turn: -30, height: 35 }, edit.nextName('Lamp', light.lamps.map((x) => x.name)))
            s.change(edit.addLamp(p, l))
            s.picked.value = { kind: 'lamp', id: l.id }
            s.aim.value = 'lamp'
          }}
        >
          <Plus /> Add a lamp
        </button>
        <p class="quiet">Then click the product where it should shine. The lamp moves to the right place by itself.</p>
      </div>
    </div>
  )
}

// Camera

function Shots() {
  const p = s.project.value
  return (
    <div class="tray shots">
      <ul>
        {p.shots.map((x) => {
          const on = p.shot === x.id
          return (
            <li key={x.id} data-on={on || undefined}>
              <button type="button" class="frame" onClick={() => s.openShot(x.id)} aria-pressed={on} title={`Open ${x.name}`}>
                {x.thumb ? <img src={x.thumb} alt="" /> : <span class="blank" />}
              </button>
              <div class="under">
                <Name value={x.name} label="Name of the shot" onChange={(name) => s.change(edit.renameShot(p, x.id, name))} />
                {on && !edit.shotIsNow(p, x.id) && (
                  <button type="button" class="text" title="Keep the camera, look and light as they are now" onClick={() => s.updateShot(x.id)}>
                    Update
                  </button>
                )}
                <button type="button" class="icon late" aria-label={`Delete ${x.name}`} onClick={() => { s.change(edit.removeShot(p, x.id)); s.say(`${x.name} deleted`, false, { name: 'Undo', run: s.undo }) }}>
                  <Close />
                </button>
              </div>
            </li>
          )
        })}
        <li>
          <button type="button" class="frame add" onClick={s.addShot}>
            <Plus />
            Keep this view
          </button>
          <div class="under"><span class="quiet">{p.shots.length === 0 ? 'A shot remembers the camera, the look and the light' : ''}</span></div>
        </li>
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
  if (s.mode.value === 'camera') return <Shots />
  if (s.mode.value === 'film') return <FilmStrip />
  return <Materials />
}

