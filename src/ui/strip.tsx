// A flat piece of a material, so that its pattern can be seen while it is changed.
import { useEffect, useRef } from 'preact/hooks'
import { isDrawn } from '../core/finish.ts'
import type { Drawn } from '../core/finish.ts'
import type { Material } from '../core/types.ts'
import * as s from '../app/store.ts'
import { tileFor } from '../view/surface.ts'

/** So much of the product it shows, in mm. It stays the same, so another size of the pattern can be seen. */
const WIDE = 120
const [W, H] = [564, 92]

const reliefs = new Map<string, HTMLCanvasElement>()
/** The relief of a pattern as light and shade around a middle grey, with light from the top left. */
function reliefOf(finish: Drawn, across: boolean): HTMLCanvasElement {
  const key = `${finish} ${across}`
  let found = reliefs.get(key)
  if (!found) {
    const { normal } = tileFor(finish, across)
    found = document.createElement('canvas')
    found.width = found.height = normal.width
    const px = normal.getContext('2d')!.getImageData(0, 0, normal.width, normal.width)
    for (let i = 0; i < px.data.length; i += 4) {
      const shade = 128 + (0.5 * (128 - px.data[i]!) + 0.8 * (px.data[i + 1]! - 128)) * 2.4
      px.data.set([shade, shade, shade], i)
    }
    found.getContext('2d')!.putImageData(px, 0, 0)
    reliefs.set(key, found)
  }
  return found
}

function lay(g: CanvasRenderingContext2D, image: CanvasImageSource & { width: number; height: number }, size: number, turned = false): void {
  const w = Math.max(2, Math.round((size / WIDE) * W))
  const h = Math.max(2, Math.round((w * image.height) / image.width))
  // Made small first: a repeated picture isn't smoothed when it gets smaller
  const once = new OffscreenCanvas(Math.min(turned ? h : w, W), Math.min(turned ? w : h, H))
  const t = once.getContext('2d')!
  t.imageSmoothingQuality = 'high'
  if (turned) t.setTransform(0, 1, -1, 0, h, 0)
  t.drawImage(image, 0, 0, w, h)
  g.fillStyle = g.createPattern(once, 'repeat')!
  g.fillRect(0, 0, W, H)
}

export function Strip({ m }: { m: Material }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const image = s.arrived.value < 0 ? undefined : m.finish === 'image' && m.image ? s.shelf.image(m.image) : m.finish === 'scan' ? s.shelf.scan(`${m.scan}-color`) : undefined
  const shown = isDrawn(m.finish) || !!image
  const across = Math.abs(m.finishAngle % 180) === 90
  useEffect(() => {
    const g = canvas.current?.getContext('2d')
    if (!g || !shown) return
    g.globalAlpha = 1
    g.globalCompositeOperation = 'source-over'
    g.fillStyle = m.color
    g.fillRect(0, 0, W, H)
    if (!isDrawn(m.finish)) {
      g.globalCompositeOperation = 'multiply'
      if (image) lay(g, image, m.finishSize, across)
      return
    }
    const { color } = tileFor(m.finish, across)
    g.globalCompositeOperation = 'multiply'
    if (color) lay(g, color, m.finishSize)
    g.globalCompositeOperation = 'hard-light'
    g.globalAlpha = Math.min(1, m.finishDepth * 1.3)
    lay(g, reliefOf(m.finish, across), m.finishSize)
  }, [shown, m.color, m.finish, m.finishSize, m.finishDepth, across, image])
  if (!shown) return null
  return <canvas ref={canvas} class="strip" width={W} height={H} role="img" aria-label={`The pattern on ${WIDE} mm of the product`} title={`${WIDE} mm of the product`} />
}
