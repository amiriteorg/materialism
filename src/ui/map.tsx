// The light around the product, as a map: what a polished ball in its place would show. Lamps are moved on it.
import { useEffect, useRef } from 'preact/hooks'
import { fromPicture, paintedLight, toPicture } from '../core/light.ts'
import { clamp } from '../core/math.ts'
import * as edit from '../core/project.ts'
import type { Lamp } from '../core/types.ts'
import * as s from '../app/store.ts'
import { addLamp } from './left.tsx'

/** The brightness on the screen for that of the light, on the same curve as the picture. The steps are finer where it is dark. */
const STEPS = 4096
const MOST = 12
const SEEN = Uint8ClampedArray.from({ length: STEPS }, (_, i) => {
  const v = (i / (STEPS - 1)) ** 2 * MOST * 0.55
  return 255 * clamp((v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14), 0, 1) ** (1 / 2.2)
})

export function LightMap() {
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
    const { data } = paintedLight(light, w, h, under)
    const px = new ImageData(w, h)
    for (let i = 0; i < data.length; i += 4) {
      for (let k = 0; k < 3; k++) px.data[i + k] = SEEN[Math.min(STEPS - 1, Math.round(Math.sqrt(Math.max(0, data[i + k]!) / MOST) * (STEPS - 1)))]!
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
        addLamp(fromPicture(m.x, m.y))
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
            s.change(edit.changeLamp(p, l.id, { turn: l.turn + by[0]!, height: clamp(l.height + by[1]!, -90, 90) }), `${l.id} place`)
          }}
          onKeyUp={s.rest}
          onClick={() => { s.picked.value = { kind: 'lamp', id: l.id }; s.aim.value = 'lamp' }}
        >
          <span>{l.name}</span>
        </button>
      ))}
      <span class="where" aria-hidden="true"><i>Behind</i><i>Left</i><i>In front</i><i>Right</i><i>Behind</i></span>
    </div>
  )
}
