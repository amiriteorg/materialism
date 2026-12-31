import { effect, useSignal } from '@preact/signals'
import { useEffect, useRef } from 'preact/hooks'
import { eyeFor, focusDistance, lookAt, orbit, pan, project as toScreen, rayAt, zoom } from '../core/camera.ts'
import { lampFor, nearLampFor, toDirection } from '../core/light.ts'
import { add, diagonal, distance, multiply, scale, transform } from '../core/math.ts'
import { MISSING, isMissing } from '../core/missing.ts'
import { pick } from '../core/pick.ts'
import type { Hit } from '../core/pick.ts'
import * as edit from '../core/project.ts'
import { paperHides } from '../core/sweep.ts'
import type { Vec3 } from '../core/types.ts'
import * as s from '../app/store.ts'
import type { Tool } from '../app/store.ts'
import { Outline } from '../view/outline.ts'
import type { Outlined } from '../view/outline.ts'
import { Stage } from '../view/stage.ts'
import { gradeColor } from '../core/grade.ts'
import { filterOf, vignetteOf } from './grade.tsx'
import { Arrow, Close, Closer, Frame, Hand, Ruler, Search, Turn } from './icons.tsx'

export const ACCENT = '#ff6a00'
/** After this many samples nobody sees a difference to a finished picture. */
const CLEAN = 64
/** More points than this only make a large window slow. */
const MOST = 3.2e6

const TOOLS: [Tool, string, () => preact.JSX.Element][] = [
  ['select', 'Choose parts, and drag to turn (V)', Arrow],
  ['move', 'Move the picture', Hand],
  ['turn', 'Turn around the product', Turn],
  ['zoom', 'Drag up to come closer', Search],
  ['measure', 'Measure from one point to another (M)', Ruler],
]

export function closer(by: number): void {
  if (!s.mayMove()) return
  const size = diagonal(s.bounds.value) || 100
  const p = s.project.value
  s.look({ ...p, camera: zoom(p.camera, by, size * 0.05, size * 60) })
}

/** What lies under a point of the window, or null. */
export let hitAt: (x: number, y: number) => Hit | null = () => null
/** Whether a point of the window is over the picture. */
export let overPicture: (x: number, y: number) => boolean = () => false

export function Viewport() {
  const frame = useRef<HTMLDivElement>(null)
  const picture = useRef<HTMLCanvasElement>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const lines = useRef<HTMLCanvasElement>(null)
  const size = useSignal({ width: 0, height: 0 })
  /** Why there is no picture at all. */
  const failed = useSignal<{ why: string; stopped: boolean; missing: boolean } | null>(null)
  /** Why only this project can't be shown. */
  const stumbled = useSignal<string | null>(null)
  const goal = useSignal({ samples: 400, note: '' })
  const label = useSignal<{ x: number; y: number; name: string } | null>(null)
  /** The point that a click would measure from or to. */
  const spot = useSignal<Vec3 | null>(null)

  useEffect(() => {
    const canvas = picture.current!
    const stage = new Stage(canvas, s.shelf)
    const outline = new Outline(lines.current!, ACCENT)
    s.useStage(stage)
    const off: (() => void)[] = []

    let fitted = ''
    let spread = { x: 1, y: 1 }
    const fit = (): void => {
      const box = frame.current!.getBoundingClientRect()
      const a = s.aspect.value
      const edge = box.width < 600 ? 10 : 26
      const room = { width: Math.max(80, box.width - 2 * edge), height: Math.max(80, box.height - 2 * edge) }
      const all = { width: Math.max(1, Math.round(box.width)), height: Math.max(1, Math.round(box.height)) }
      // As much room on one side as on the other, in whole points, or what lies on top is half a point beside the picture
      const middled = (v: number, of: number): number => Math.max(1, Math.round((of - v) / 2) * -2 + of)
      const width = middled(Math.min(room.width, room.height * a), all.width)
      const height = middled(width / a, all.height)
      const key = [width, height, all.width, all.height].join()
      if (key === fitted) return
      fitted = key
      size.value = { width, height }
      spread = { x: all.width / width, y: all.height / height }
      const ratio = Math.min(window.devicePixelRatio, 2, Math.sqrt(MOST / (all.width * all.height)))
      stage.setSize(Math.round(all.width * ratio), Math.round(all.height * ratio), spread)
      outline.setSize(all.width, all.height, Math.min(window.devicePixelRatio, 2))
      draw()
    }

    let waiting = 0
    const draw = (): void => {
      if (waiting) return
      waiting = requestAnimationFrame(() => {
        waiting = 0
        const { project, passing } = s.shown.value
        const list: Outlined[] = []
        const put = (id: string, chosen: boolean): void => {
          const part = project.parts[id]
          const shape = part && s.shapeOf(part.shape)
          if (!part || !shape || s.hiddenParts.value.has(id)) return
          const moved = passing.moved?.get(id)
          list.push({ shape, matrix: moved ? multiply(moved, part.matrix) : part.matrix, chosen })
        }
        const busy = s.trying.value || s.playing.value || s.saving.value
        if (!busy) {
          const move = s.picked.value?.kind === 'move' ? project.film.moves.find((m) => m.id === (s.picked.value as { id: string }).id) : undefined
          for (const id of move ? move.parts : s.chosenParts.value) put(id, true)
          const h = s.hovered.value
          if (h && !s.chosenParts.value.includes(h)) put(h, false)
        }
        outline.draw(list, project.camera, s.aspect.value, spread)
      })
    }

    /** The graphics card has stopped, and there has been no new picture here since. */
    let stopped = false
    /** The file that draws patterns: whether it has come, and for which change it was said that it hasn't. */
    let drawsPatterns: 'unknown' | 'asking' | 'yes' = 'unknown'
    let told = -1
    const patterns = async (): Promise<void> => {
      if (drawsPatterns !== 'unknown' || !stage.patterned) return
      drawsPatterns = 'asking'
      const { outcome, state } = await stage.engine.waitForMaterialGraphs()
      drawsPatterns = state.status === 'ready' ? 'yes' : 'unknown'
      // What it says can be about a product that isn't there any more
      if (outcome !== 'settled' || !stage.patterned || state.revision === told || !state.diagnostics.some((d) => isMissing(d.message))) return
      told = state.revision
      s.sayWhy(new Error(MISSING))
    }
    // A project that can't be shown is no reason not to show the next one
    off.push(
      effect(() => {
        const { project, passing } = s.shown.value
        try {
          stage.show(project, passing)
          stumbled.value = null
        } catch (e) {
          console.error(e)
          stumbled.value = String(e)
        }
      }),
      // Only the lines depend on where the mouse is. The picture would begin again each time
      effect(() => {
        void [s.shown.value, s.hovered.value, s.picked.value, s.playing.value, s.saving.value, s.hiddenParts.value]
        draw()
      }),
      effect(() => {
        void s.aspect.value
        requestAnimationFrame(fit)
      }),
    )
    const watch = new ResizeObserver(fit)
    watch.observe(frame.current!)
    off.push(() => watch.disconnect())
    /** The noise filter can fail later on. Then the picture needs more samples, or looks a bit different. */
    const newGoal = (): void => {
      const samples = stage.loop.final.maxSamples
      const note = stage.withoutFilter ? ', slower without WebGPU' : stage.filter === 'good' ? '' : stage.filter ? ', simpler noise filter' : ', no noise filter'
      if (goal.value.samples !== samples || goal.value.note !== note) goal.value = { samples, note }
    }
    off.push(
      stage.loop.on('status', ({ status }) => {
        newGoal()
        s.pointing.value = { samples: stage.loop.samples, status }
      }),
      stage.loop.on('sample', ({ samples }) => {
        // It draws again, so whatever went wrong before is over
        if (failed.value) failed.value = null
        stopped = false
        void patterns()
        newGoal()
        // Several can come at once, so the count may step over any particular number
        if (s.poster.value === 'on' && samples >= CLEAN * (stage.filter ? 1 : 6)) s.poster.value = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'off' : 'fading'
        const said = s.pointing.value.samples
        if (samples < said || samples < 8 || samples >= said + 8) s.pointing.value = { samples, status: stage.loop.status }
      }),
      stage.engine.on('devicelost', () => void (stopped = true)),
      stage.engine.on('error', (e) => {
        console.error(e)
        failed.value = { why: e.message, stopped, missing: isMissing(e) }
      }),
    )
    stage.start().then(
      newGoal,
      (e: unknown) => (failed.value = { why: e instanceof Error ? e.message : String(e), stopped, missing: isMissing(e) }),
    )

    // The pointer

    const at = (x: number, y: number): { x: number; y: number } => {
      const b = sheet.current!.getBoundingClientRect()
      return { x: (x - b.left) / b.width, y: (y - b.top) / b.height }
    }
    overPicture = (x, y) => {
      const b = canvas.getBoundingClientRect()
      return x >= b.left && x <= b.right && y >= b.top && y <= b.bottom
    }
    hitAt = (x, y) => {
      if (!overPicture(x, y)) return null
      const p = at(x, y)
      return pick(rayAt(s.shown.value.project.camera, p.x, p.y, s.aspect.value), s.targets())
    }
    /** The place under the pointer, or a corner of the shape when one is very near. */
    const placeAt = (x: number, y: number): Vec3 | null => {
      const hit = hitAt(x, y)
      const target = hit && s.targets().find((q) => q.id === hit.id)
      if (!hit || !target) return null
      const b = sheet.current!.getBoundingClientRect()
      const here = at(x, y)
      let best: Vec3 = hit.point
      let near = 9
      for (let k = 0; k < 3; k++) {
        const i = target.indices[hit.triangle * 3 + k]! * 3
        const corner = transform(target.matrix, [target.positions[i]!, target.positions[i + 1]!, target.positions[i + 2]!])
        const q = toScreen(s.shown.value.project.camera, corner, s.aspect.value)
        const far = q ? Math.hypot((q.x - here.x) * b.width, (q.y - here.y) * b.height) : Infinity
        if (far < near) [best, near] = [corner, far]
      }
      return best
    }

    let down: { x: number; y: number; moved: boolean; pan: boolean; id: number } | null = null
    const touches = new Map<number, { x: number; y: number }>()
    let last = { x: 0, y: 0 }

    const press = (e: PointerEvent): void => {
      if (s.playing.value) s.playing.value = false
      canvas.setPointerCapture(e.pointerId)
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
      last = { x: e.clientX, y: e.clientY }
      down = { x: e.clientX, y: e.clientY, moved: touches.size > 1, pan: e.button === 2 || e.button === 1 || e.shiftKey, id: e.pointerId }
    }
    /** Hangs the lamp where the spot shows it. With `tell` it says why, when it can't. */
    const lampDrag = (hit: Hit, tell = false): void => {
      const lamp = s.picked.value
      const p = s.project.value
      if (lamp?.kind !== 'lamp') return
      const eye = eyeFor(p.camera, hit.point)
      const room = s.currentLight.value.near ? s.theStage()?.room(p) : undefined
      const at = room ? nearLampFor(eye, hit.point, hit.normal, room) : lampFor(eye, hit.point, hit.normal)
      const paper = s.theStage()?.paperAt(p)
      const way = toDirection(at.turn, at.height)
      if (paper && paperHides(paper, hit.point, room ? add(room.middle, scale(way, room.away)) : way, !room)) {
        if (tell) s.say('That spot mirrors the paper, which hides a lamp there. Look from lower down, or do without paper.', false, { name: 'One colour as backdrop', run: () => s.change(edit.changeLamp(edit.changeLight(s.project.value, { backdrop: 'color' }), lamp.id, at)) })
        return
      }
      s.change(edit.changeLamp(p, lamp.id, at), 'lamp')
    }
    let lampMove = false
    const move = (e: PointerEvent): void => {
      if (!down) {
        if (e.pointerType === 'touch') return
        if (s.tool.value === 'measure') return void (spot.value = placeAt(e.clientX, e.clientY))
        if (s.tool.value !== 'select' && !s.aim.value) return
        const hit = hitAt(e.clientX, e.clientY)
        s.hovered.value = hit?.id ?? null
        const part = hit ? s.project.value.parts[hit.id] : undefined
        const b = frame.current!.getBoundingClientRect()
        label.value = part ? { x: e.clientX - b.left, y: e.clientY - b.top, name: part.name } : null
        return
      }
      const before = touches.get(e.pointerId)
      if (!before) return
      if (touches.size === 2) {
        if (s.locked.value) return
        const [a, b] = [...touches.entries()].map(([id, p]) => (id === e.pointerId ? { was: p, is: { x: e.clientX, y: e.clientY } } : { was: p, is: p })) as [{ was: { x: number; y: number }; is: { x: number; y: number } }, { was: { x: number; y: number }; is: { x: number; y: number } }]
        const span = (p: { x: number; y: number }, q: { x: number; y: number }): number => Math.hypot(p.x - q.x, p.y - q.y)
        const p = s.project.value
        const h = size.value.height
        let c = zoom(p.camera, span(a.was, b.was) / Math.max(1, span(a.is, b.is)), ...limits())
        c = pan(c, (a.is.x - a.was.x + b.is.x - b.was.x) / 2 / h, (a.is.y - a.was.y + b.is.y - b.was.y) / 2 / h, s.aspect.value)
        s.look({ ...p, camera: c })
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
        return
      }
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (!down.moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 4) return
      if (!down.moved) {
        down.moved = true
        lampMove = s.aim.value === 'lamp' && !!hitAt(down.x, down.y) && !down.pan
        label.value = null
        s.hovered.value = null
        if (!lampMove) s.mayMove()
      }
      if (lampMove) {
        s.quick.value = true
        const hit = hitAt(e.clientX, e.clientY)
        if (hit) lampDrag(hit)
        return
      }
      const dx = e.clientX - last.x
      const dy = e.clientY - last.y
      last = { x: e.clientX, y: e.clientY }
      if (s.locked.value) return
      const p = s.project.value
      const h = size.value.height
      const c = down.pan || s.tool.value === 'move' ? pan(p.camera, dx / h, dy / h, s.aspect.value) : s.tool.value === 'zoom' ? zoom(p.camera, Math.exp(dy * 0.006), ...limits()) : orbit(p.camera, -dx * 0.35, dy * 0.35)
      s.look({ ...p, camera: c })
    }
    const release = (e: PointerEvent): void => {
      touches.delete(e.pointerId)
      const was = down
      if (touches.size > 0) return
      down = null
      if (lampMove) {
        lampMove = false
        s.quick.value = false
        s.rest()
        return
      }
      if (!was || was.moved || e.type === 'pointercancel' || e.button !== 0) return
      if (s.tool.value === 'measure') {
        const to = placeAt(e.clientX, e.clientY)
        if (to) s.measured.value = s.measured.value.length === 1 ? [s.measured.value[0]!, to] : [to]
        return
      }
      if (s.tool.value === 'zoom' && !s.aim.value) return closer(e.altKey ? 1.3 : 1 / 1.3)
      const hit = hitAt(e.clientX, e.clientY)
      const p = s.project.value
      if (s.aim.value === 'lamp' && hit) {
        lampDrag(hit, true)
        s.rest()
        return
      }
      if (s.aim.value === 'focus') {
        if (hit) {
          s.change({ ...p, camera: { ...p.camera, focus: hit.point, fstop: p.camera.fstop || 4 } })
          s.aim.value = null
        }
        return
      }
      if (s.aim.value === 'label') {
        if (hit) s.placeLabel(hit.id, hit.localPoint, hit.localNormal)
        return
      }
      if (s.tool.value !== 'select') return
      if (!hit) return s.choose([])
      s.choose([hit.id], e.shiftKey || e.metaKey || e.ctrlKey)
    }
    const limits = (): [number, number] => {
      const size = diagonal(s.bounds.value) || 100
      return [size * 0.05, size * 60]
    }
    const wheel = (e: WheelEvent): void => {
      e.preventDefault()
      if (s.locked.value) return
      const p = s.project.value
      s.look({ ...p, camera: zoom(p.camera, Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0012)), ...limits()) })
    }
    const double = (e: MouseEvent): void => {
      if (s.locked.value || s.tool.value !== 'select') return
      const hit = hitAt(e.clientX, e.clientY)
      if (!hit) return s.frameAll()
      const p = s.project.value
      s.look({ ...p, camera: lookAt(p.camera, hit.point) })
    }
    const leave = (): void => {
      if (down) return
      s.hovered.value = null
      label.value = null
      spot.value = null
    }
    const noMenu = (e: Event): void => e.preventDefault()
    canvas.addEventListener('pointerdown', press)
    canvas.addEventListener('pointermove', move)
    canvas.addEventListener('pointerup', release)
    canvas.addEventListener('pointercancel', release)
    canvas.addEventListener('pointerleave', leave)
    canvas.addEventListener('wheel', wheel, { passive: false })
    canvas.addEventListener('dblclick', double)
    canvas.addEventListener('contextmenu', noMenu)
    return () => {
      for (const f of off) f()
      s.useStage(null)
      outline.dispose()
      stage.dispose()
    }
  }, [])

  // The curve and the styles need the picture as it is, small. Reading it back takes a moment, so not while it changes
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const off = effect(() => {
      const now = s.mode.value === 'film' && !s.saving.value && !s.playing.value && s.pointing.value.samples >= 24
      void [s.project.value.camera, s.project.value.materials, s.currentLight.value, s.currentLook.value]
      clearTimeout(timer)
      if (now) timer = setTimeout(() => void s.readPlain(), s.plain.value ? 350 : 0)
    })
    return () => { off(); clearTimeout(timer) }
  }, [])

  const light = s.currentLight.value
  const { camera, grade } = s.shown.value.project
  const on = (p: Vec3 | null | undefined) => (p ? toScreen(camera, p, s.aspect.value) : null)
  const focus = s.mode.value === 'camera' && !camera.parallel && camera.fstop > 0 && camera.focus ? on(camera.focus) : null
  const { samples, status } = s.pointing.value
  const waiting = status === 'preparing' || status === 'compiling'
  const filter = filterOf('now', grade)
  const measuring = s.tool.value === 'measure'
  const [from, to] = measuring ? [s.measured.value[0], s.measured.value[1] ?? spot.value] : []
  const ends = [on(from), on(to)]
  const long = from && to ? distance(from, to) : 0
  const outside = s.framed.value || grade.vignette > 0
  const back = light.backdrop === 'color' ? gradeColor(light.backdropColor, grade) : undefined
  return (
    <div class="viewport" ref={frame} data-aim={s.aim.value ?? undefined} data-tool={s.tool.value} data-waits={s.saving.value || undefined} data-clear={light.backdrop === 'none' || undefined} style={{ background: back }}>
      <canvas ref={picture} class="picture" style={{ filter }} aria-label="The picture. Drag to look around, scroll to come closer, click a part to choose it." tabIndex={0} />
      <div class="sheet" ref={sheet} style={{ width: `${size.value.width}px`, height: `${size.value.height}px` }} data-outside={outside || undefined}>
        {s.poster.value !== 'off' && <img class="poster" src="samples/radio.webp" alt="" style={{ filter }} fetchpriority="high" data-fading={s.poster.value === 'fading' || undefined} onTransitionEnd={() => (s.poster.value = 'off')} />}
        {grade.vignette > 0 && <i class="vignette" style={{ background: vignetteOf(grade.vignette) }} />}
        <i class="corners" aria-hidden="true" />
        {s.guides.value && <i class="guides" aria-hidden="true" />}
        {focus && <i class="focus-mark" style={{ left: `${focus.x * 100}%`, top: `${focus.y * 100}%` }} title={`Sharp at ${Math.round(focusDistance(camera))} mm`} />}
        {waiting && !failed.value && !stumbled.value && s.poster.value === 'off' && <p class="starting">Preparing the picture. The first time takes a few seconds.</p>}
      </div>
      <canvas ref={lines} class="lines" aria-hidden="true" />
      {measuring && (
        <div class="sheet measure" style={{ width: `${size.value.width}px`, height: `${size.value.height}px` }}>
          <svg aria-hidden="true">
            {ends[0] && ends[1] && <line x1={`${ends[0].x * 100}%`} y1={`${ends[0].y * 100}%`} x2={`${ends[1].x * 100}%`} y2={`${ends[1].y * 100}%`} />}
            {ends.map((p, i) => p && <circle key={i} cx={`${p.x * 100}%`} cy={`${p.y * 100}%`} r="4" />)}
          </svg>
          {ends[0] && ends[1] && <output style={{ left: `${50 * (ends[0].x + ends[1].x)}%`, top: `${50 * (ends[0].y + ends[1].y)}%` }}>{long < 10 ? long.toFixed(2) : long.toFixed(1)} mm</output>}
        </div>
      )}
      <div class="corner left">
        <label class="lens">
          <select aria-label="How the camera sees" value={s.howItSees(camera)} onChange={(e) => s.setSeeing(e.currentTarget.value as s.HowItSees)}>
            <option value="perspective">Perspective</option>
            <option value="upright">Upright lines</option>
            <option value="parallel">Parallel</option>
          </select>
        </label>
      </div>
      <div class="corner right">
        <button type="button" class="icon" aria-label="Show all of the product" title="Show all of the product (F)" onClick={s.frameAll}><Frame /></button>
        <button type="button" class="icon" aria-label="Come closer" title="Come closer. The mouse wheel does it too" onClick={() => closer(1 / 1.25)}><Closer /></button>
      </div>
      <div class="tools" role="toolbar" aria-label="What the mouse does">
        {TOOLS.map(([t, name, Icon]) => (
          <button type="button" key={t} class="icon" aria-pressed={s.tool.value === t} aria-label={name.replace(/ \(.\)$/, '')} title={name} onClick={() => s.useTool(t)}><Icon /></button>
        ))}
      </div>
      {label.value && !s.trying.value && <span class="part-name" style={{ left: `${label.value.x}px`, top: `${label.value.y}px` }}>{label.value.name}</span>}
      {s.aim.value && s.aim.value !== 'lamp' && (
        <p class="aim">
          {s.aim.value === 'focus' ? 'Click the spot that should be sharp' : 'Click the place for the label'}
          <button type="button" class="icon" aria-label="Cancel" onClick={() => { s.aim.value = null; s.waitingLabel.value = null }}>
            <Close />
          </button>
        </p>
      )}
      {measuring && s.measured.value.length === 0 && <p class="aim">Click two points of the product</p>}
      {s.aim.value === 'lamp' && <p class="aim">Click the product where this lamp should shine back at you</p>}
      {failed.value && !failed.value.stopped && failed.value.missing && (
        <div class="failed" role="alert">
          <h2>A part of the program didn't load</h2>
          <p>The connection may have broken off, or a new version has just been put online. Your project is still here.</p>
          <button type="button" class="button main" onClick={() => void s.loadAgain()}>Load the page again</button>
        </div>
      )}
      {failed.value && !failed.value.stopped && !failed.value.missing && (
        <div class="failed" role="alert">
          <h2>The picture can't be drawn here</h2>
          <p>Materialism needs a browser with WebGPU or WebGL 2 and a graphics card. A current Chrome, Edge, Safari or Firefox has it.</p>
          <p class="quiet">{failed.value.why}</p>
        </div>
      )}
      {stumbled.value && !failed.value && (
        <div class="failed" role="alert">
          <h2>This can't be shown</h2>
          <p>Undo the last step, or open another project.</p>
          <p class="quiet">{stumbled.value}</p>
        </div>
      )}
      {failed.value?.stopped && (
        <div class="failed" role="alert">
          <h2>The graphics card stopped</h2>
          <p>Your project is still here. Load the page again to go on with it.</p>
          {navigator.userAgent.includes('Windows') && (
            <p>If your laptop has two graphics cards, the browser may be using the weaker one. You can change that in Windows: Settings, System, Display, Graphics. Add this browser there and choose “High performance”.</p>
          )}
          <button type="button" class="button main" onClick={() => void s.loadAgain()}>Load the page again</button>
        </div>
      )}
      <p class="progress" aria-live="off" title="How often each point of the picture has been calculated. It gets cleaner by itself while you leave it alone.">
        {failed.value || stumbled.value ? '' : status === 'finished' ? 'Finished' : waiting ? '' : samples > 0 ? `${samples} of ${goal.value.samples}` : 'Moving'}
        {!failed.value && !stumbled.value && (status === 'finished' || !waiting) && goal.value.note}
      </p>
    </div>
  )
}
