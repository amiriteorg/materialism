// A camera whose lens can be pushed up or down, for upright lines. MuTracer makes every ray from this one matrix. What else
// a real lens does is in our patch for it, see build-patches.ts.
import { Camera } from '@meimu/mutracer'

export class ShiftCamera extends Camera {
  /** How far the middle of the picture lies above the line straight ahead, for every unit of depth. */
  shift = 0
  /** What a real lens does to the rays, see glassOf(). Always the same list for the same lens. */
  glass: number[] | undefined

  override getProjectionMatrix(targetAspect = 1): ReturnType<Camera['getProjectionMatrix']> {
    const m = super.getProjectionMatrix(targetAspect)
    if (this.projection === 'perspective') m[9] = this.shift * m[5]!
    return m
  }

  override copy(source: Camera): this {
    super.copy(source)
    this.shift = source instanceof ShiftCamera ? source.shift : 0
    this.glass = source instanceof ShiftCamera ? source.glass : undefined
    return this
  }

  override clone(): ShiftCamera {
    return new ShiftCamera({ projection: this.projection as 'perspective' }).copy(this)
  }
}
