import { effect, useSignal } from '@preact/signals'
import { useEffect, useRef } from 'preact/hooks'
import { focusDistance, orbit, pan, project as toScreen, rayAt, zoom } from '../core/camera.ts'
import { lampFor } from '../core/light.ts'
import { diagonal, multiply } from '../core/math.ts'
import { pick } from '../core/pick.ts'
import type { Hit } from '../core/pick.ts'
import * as edit from '../core/project.ts'
import * as s from '../app/store.ts'
import { Outline } from '../view/outline.ts'
import type { Outlined } from '../view/outline.ts'
import { Stage } from '../view/stage.ts'
import { Close } from './icons.tsx'

export const ACCENT = '#f2c230'
/** After this many samples nobody sees a difference to a finished picture. */
const CLEAN = 64

/** What lies under a point of the window, or null. */
export let hitAt: (x: number, y: number) => Hit | null = () => null
/** Whether a point of the window is over the picture. */
export let overPicture: (x: number, y: number) => boolean = () => false

export function Viewport() {
  const frame = useRef<HTMLDivElement>(null)
  const picture = useRef<HTMLCanvasElement>(null)
  const lines = useRef<HTMLCanvasElement>(null)
  const size = useSignal({ width: 0, height: 0 })
  const failed = useSignal<string | null>(null)
  const goal = useSignal({ samples: 400, slow: false })
  const label = useSignal<{ x: number; y: number; name: string } | null>(null)

  useEffect(() => {
    const canvas = picture.current!
    const stage = new Stage(canvas, s.shelf)
    const outline = new Outline(lines.current!, ACCENT)
    s.useStage(stage)
    const off: (() => void)[] = []

    const fit = (): void => {
      const box = frame.current!.getBoundingClientRect()
      const a = s.aspect.value
      const room = { width: Math.max(80, box.width - 32), height: Math.max(80, box.height - 32) }
      const width = Math.max(1, Math.round(Math.min(room.width, room.height * a)))
      const height = Math.max(1, Math.round(width / a))
      if (width === size.value.width && height === size.value.height) return
      size.value = { width, height }
      const ratio = Math.min(window.devicePixelRatio, 2)
      stage.setSize(Math.round(width * ratio), Math.round(height * ratio))
      outline.setSize(width, height, ratio)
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
        outline.draw(list, project.camera, s.aspect.value)
      })
    }

    // A project that can't be shown is no reason not to show the next one
    let stumbled = false
    off.push(
      effect(() => {
        const { project, passing } = s.shown.value
        try {
          stage.show(project, passing)
          if (stumbled) failed.value = null
          stumbled = false
        } catch (e) {
          console.error(e)
          failed.value = String(e)
          stumbled = true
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
    off.push(
      stage.loop.on('status', ({ status }) => (s.pointing.value = { samples: stage.loop.samples, status })),
      stage.loop.on('sample', ({ samples }) => {
        // It draws again, so whatever went wrong before is over
        if (failed.value && !stumbled) failed.value = null
        // Several can come at once, so the count may step over any particular number
        if (s.poster.value === 'on' && samples >= CLEAN * (stage.withoutFilter ? 6 : 1)) s.poster.value = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'off' : 'fading'
        const said = s.pointing.value.samples
        if (samples < said || samples < 8 || samples >= said + 8) s.pointing.value = { samples, status: stage.loop.status }
      }),
      stage.engine.on('error', (e) => {
        console.error(e)
        failed.value = e.message
      }),
    )
    stage.start().then(
      () => (goal.value = { samples: stage.loop.final.maxSamples, slow: stage.withoutFilter }),
      (e: unknown) => (failed.value = e instanceof Error ? e.message : String(e)),
    )

    // The pointer

    const at = (x: number, y: number): { x: number; y: number } => {
      const b = canvas.getBoundingClientRect()
      return { x: (x - b.left) / b.width, y: (y - b.top) / b.height }
    }
    overPicture = (x, y) => {
      const p = at(x, y)
      return p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1
    }
    hitAt = (x, y) => {
      if (!overPicture(x, y)) return null
      const p = at(x, y)
      return pick(rayAt(s.shown.value.project.camera, p.x, p.y, s.aspect.value), s.targets())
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
    const lampDrag = (hit: Hit): void => {
      const lamp = s.picked.value
      const camera = s.project.value.camera
      if (lamp?.kind === 'lamp') s.change(edit.changeLamp(s.project.value, lamp.id, lampFor(camera.position, hit.point, hit.normal)), 'lamp')
    }
    let lampMove = false
    const move = (e: PointerEvent): void => {
      if (!down) {
        if (e.pointerType === 'touch') return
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
        const [a, b] = [...touches.entries()].map(([id, p]) => (id === e.pointerId ? { was: p, is: { x: e.clientX, y: e.clientY } } : { was: p, is: p })) as [{ was: { x: number; y: number }; is: { x: number; y: number } }, { was: { x: number; y: number }; is: { x: number; y: number } }]
        const span = (p: { x: number; y: number }, q: { x: number; y: number }): number => Math.hypot(p.x - q.x, p.y - q.y)
        const p = s.project.value
        const h = canvas.clientHeight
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
      const p = s.project.value
      const c = down.pan ? pan(p.camera, dx / canvas.clientHeight, dy / canvas.clientHeight, s.aspect.value) : orbit(p.camera, -dx * 0.35, dy * 0.35)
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
      const hit = hitAt(e.clientX, e.clientY)
      const p = s.project.value
      if (s.aim.value === 'lamp' && hit) {
        lampDrag(hit)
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
      if (!hit) return s.choose([])
      s.choose([hit.id], e.shiftKey || e.metaKey || e.ctrlKey)
    }
    const limits = (): [number, number] => {
      const size = diagonal(s.bounds.value) || 100
      return [size * 0.05, size * 60]
    }
    const wheel = (e: WheelEvent): void => {
      e.preventDefault()
      const p = s.project.value
      s.look({ ...p, camera: zoom(p.camera, Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0012)), ...limits()) })
    }
    const double = (e: MouseEvent): void => {
      const hit = hitAt(e.clientX, e.clientY)
      if (!hit) return s.frameAll()
      const p = s.project.value
      const by = hit.point.map((x, i) => x - p.camera.target[i]!) as [number, number, number]
      s.look({ ...p, camera: { ...p.camera, target: hit.point, position: p.camera.position.map((x, i) => x + by[i]! * 0.5) as [number, number, number] } })
    }
    const leave = (): void => {
      if (down) return
      s.hovered.value = null
      label.value = null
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

  const light = s.currentLight.value
  const camera = s.shown.value.project.camera
  const focus = s.mode.value === 'camera' && camera.fstop > 0 && camera.focus ? toScreen(camera, camera.focus, s.aspect.value) : null
  const { samples, status } = s.pointing.value
  const waiting = status === 'preparing' || status === 'compiling'
  return (
    <div class="viewport" ref={frame} data-aim={s.aim.value ?? undefined} data-waits={s.saving.value || undefined}>
      <div class="sheet" style={{ width: `${size.value.width}px`, height: `${size.value.height}px`, background: light.backdrop === 'color' ? light.backdropColor : undefined }} data-clear={light.backdrop === 'none' || undefined}>
        <canvas ref={picture} class="picture" aria-label="The picture. Drag to look around, scroll to come closer, click a part to choose it." tabIndex={0} />
        {s.poster.value !== 'off' && <img class="poster" src="samples/radio.webp" alt="" fetchpriority="high" data-fading={s.poster.value === 'fading' || undefined} onTransitionEnd={() => (s.poster.value = 'off')} />}
        <canvas ref={lines} class="lines" aria-hidden="true" />
        {focus && <i class="focus-mark" style={{ left: `${focus.x * 100}%`, top: `${focus.y * 100}%` }} title={`Sharp at ${Math.round(focusDistance(camera))} mm`} />}
        {waiting && !failed.value && s.poster.value === 'off' && <p class="starting">Preparing the picture. The first time takes a few seconds.</p>}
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
      {s.aim.value === 'lamp' && <p class="aim">Click the product where this lamp should shine back at you</p>}
      {failed.value && (
        <div class="failed" role="alert">
          <h2>The picture can't be drawn here</h2>
          <p>Materialism needs a browser with WebGPU or WebGL 2 and a graphics card. A current Chrome, Edge, Safari or Firefox has it.</p>
          <p class="quiet">{failed.value}</p>
        </div>
      )}
      <p class="progress" aria-live="off" title="How often each point of the picture has been calculated. It gets cleaner by itself while you leave it alone.">
        {status === 'finished' ? 'Finished' : waiting ? '' : samples > 0 ? `${samples} of ${goal.value.samples}` : 'Moving'}
        {goal.value.slow && ', slower without WebGPU'}
      </p>
    </div>
  )
}
