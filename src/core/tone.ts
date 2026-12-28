// The curves from light to picture, along the greys. The renderer has the full ones; these find the light that a backdrop
// colour stands for, so that glass in front of it shows it right.
import { clamp } from './math.ts'
import type { Tone } from './types.ts'

/** How bright a grey of that light becomes, 0 to 1, before the sRGB curve. */
export function curve(tone: Tone, light: number): number {
  if (tone === 'true') return clamp(light, 0, 1)
  if (tone === 'film') {
    const v = light / 0.6
    return clamp((v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081), 0, 1)
  }
  const x = clamp((Math.log2(Math.max(light, 1e-10)) + 12.47393) / 16.5, 0, 1)
  const x2 = x * x
  const x4 = x2 * x2
  const s = 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232
  return clamp(Math.max(0, s) ** 2.2, 0, 1)
}

/** The light behind a colour. Whites stop short of the brightest light, or tinted glass before them would lose its colour. */
export function lightBehind(tone: Tone, color: readonly number[], exposure: number): [number, number, number] {
  const find = (c: number): number => {
    // A hair more for a brighter one, because equal light would mean that nothing has changed
    const goal = Math.min(c, 0.8) + Math.max(0, c - 0.8) * 1e-3
    let lo = 0
    let hi = 16
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2
      if (curve(tone, mid) < goal) lo = mid
      else hi = mid
    }
    return lo / exposure
  }
  return [find(color[0]!), find(color[1]!), find(color[2]!)]
}
