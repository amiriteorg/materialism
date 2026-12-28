// Notices when something in the picture moves, and keeps the quick picture for it as large as this computer can make it.
import { Sync } from '@meimu/mutracer'
import type { Engine, RenderLoop } from '@meimu/mutracer'
import { AREA, nextArea } from '../core/pace.ts'

/**
 * The loop shows its quick picture while the scene changes in two steps running. A pointer gives fewer changes than the
 * screen has steps, so half of the time it would begin the slow picture and show a grainy one. Here two changes close
 * together are a movement, whatever makes them: a drag, the wheel or a camera on its way.
 */
export class Moves extends Sync {
  private readonly loop: RenderLoop
  private last = -Infinity
  private begun: number | null = null
  private times: number[] = []
  private area = AREA.first

  constructor(engine: Engine, loop: RenderLoop) {
    super(engine)
    this.loop = loop
    const update = engine.update.bind(engine)
    engine.update = () => {
      const changed = update()
      if (changed) this.changed()
      return changed
    }
    loop.addSync(this)
  }

  private changed(): void {
    const now = performance.now()
    if (now - this.last < 100) this.activateFor(150)
    this.last = now
    this.begun = this.active ? now : null
  }

  override update(): void {
    const quick = this.loop.preview
    if (!quick) return
    const now = performance.now()
    const ready = quick.samples > 0 && !quick.denoising
    // The loop takes no changes until the quick picture is there. On a slow graphics card that alone is longer than two
    // changes may be apart, so that time doesn't count.
    if (!ready && this.loop.status === 'previewing') this.last = now
    // Without the noise filter the renderer chooses the size itself
    if (!quick.denoiser) return
    if (this.begun !== null && ready) {
      this.times.push(now - this.begun)
      this.begun = null
    }
    if (this.times.length >= 5) {
      const next = nextArea(this.area, this.times)
      // You can see the size change, so in the middle of a movement it only gets smaller
      if (next < this.area || !this.active) {
        this.area = next
        this.times = []
      } else if (this.times.length > 30) this.times.shift()
    }
    const { canvas } = this.engine.display
    const all = canvas.width * canvas.height
    // Not larger than half as wide: more would only wait for the next picture
    this.area = Math.min(this.area, Math.max(AREA.first, all / 4))
    const scale = Math.min(0.5, Math.sqrt(this.area / all))
    if (quick.adaptiveResolution) quick.adaptiveResolution = false
    if (Math.abs(quick.resolutionScale - scale) > 0.004) quick.resolutionScale = scale
  }
}
