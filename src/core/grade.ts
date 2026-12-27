// The last touch on a finished picture, as in a photo program: contrast, warmth and styles. It works on the colours that
// are seen, after the renderer, so the light and the materials stay what they are and an even backdrop stays even.
import { clamp } from './math.ts'
import type { Grade } from './types.ts'

export const NEUTRAL: Grade = { contrast: 0, highlights: 0, shadows: 0, warmth: 0, saturation: 0, vignette: 0, bloom: 0 }

export interface Style {
  id: string
  name: string
  grade: Grade
}

const style = (id: string, name: string, change: Partial<Grade> = {}): Style => ({ id, name, grade: { ...NEUTRAL, ...change } })

export const STYLES: Style[] = [
  style('neutral', 'Neutral'),
  style('warm', 'Warm', { warmth: 0.45, contrast: 0.1, saturation: 0.08 }),
  style('cool', 'Cool', { warmth: -0.5, contrast: 0.1 }),
  style('crisp', 'Crisp', { contrast: 0.5, highlights: 0.4, saturation: -0.12 }),
  style('matte', 'Matte', { contrast: -0.45, shadows: 0.7, saturation: -0.25 }),
  style('vivid', 'Vivid', { contrast: 0.35, saturation: 0.45 }),
  style('vintage', 'Vintage', { warmth: 0.6, contrast: -0.25, shadows: 0.35, saturation: -0.35, vignette: 0.45 }),
  style('mono', 'Black and white', { saturation: -1, contrast: 0.25 }),
]

export const isNeutral = (g: Grade): boolean => g.contrast === 0 && g.highlights === 0 && g.shadows === 0 && g.warmth === 0 && g.saturation === 0
export const sameGrade = (a: Grade, b: Grade): boolean => (Object.keys(NEUTRAL) as (keyof Grade)[]).every((k) => a[k] === b[k])

/** Warmth and saturation as one 3x3 matrix, row by row. A grey stays as bright as it is. */
export function mixing(g: Grade): number[] {
  const [lr, lg, lb] = [0.2126, 0.7152, 0.0722]
  const s = 1 + g.saturation
  const warm = [1 + 0.16 * g.warmth, 1 + 0.02 * g.warmth, 1 - 0.2 * g.warmth]
  const level = 1 / (lr * warm[0]! + lg * warm[1]! + lb * warm[2]!)
  return [0, 1, 2].flatMap((row) => [lr, lg, lb].map((l, column) => (l * (1 - s) + (row === column ? s : 0)) * warm[column]! * level))
}

/** The brightness that a channel gets, both from 0 to 1. It never turns around: what was brighter stays brighter. */
export function curveAt(g: Grade, x: number): number {
  const s = x * x * (3 - 2 * x)
  const steep = g.contrast >= 0 ? x + g.contrast * (s - x) : x + g.contrast * 0.4 * (x - 0.5)
  // On a flat curve the ends can move less before it turns around
  const most = 0.9 * (1 + 0.4 * Math.min(0, g.contrast))
  return clamp(steep + most * g.highlights * x ** 3 * (1 - x) + most * g.shadows * x * (1 - x) ** 3, 0, 1)
}

const STEPS = 128
/** The same curve as a table, for the filter on the screen. */
export const curveTable = (g: Grade): number[] => Array.from({ length: STEPS + 1 }, (_, i) => curveAt(g, i / STEPS))

/** How much darker a place gets towards the corners. x and y go from 0 to 1. */
export function shade(vignette: number, x: number, y: number): number {
  const t = clamp((Math.hypot(x - 0.5, y - 0.5) - 0.2) / 0.52, 0, 1)
  return 1 - vignette * 0.8 * t * t * (3 - 2 * t)
}

/** Grades some rows of a picture in place. `from` says which row of the whole picture the first one is. */
export function applyGrade(px: Uint8ClampedArray, width: number, height: number, g: Grade, from = 0): void {
  const m = mixing(g)
  const table = new Float32Array(1024).map((_, i) => curveAt(g, i / 1023) * 255)
  const plain = isNeutral(g)
  if (plain && g.vignette === 0) return
  const rows = px.length / 4 / width
  const through = (v: number): number => table[v <= 0 ? 0 : v >= 255 ? 1023 : Math.round((v * 1023) / 255)]!
  for (let y = 0, i = 0; y < rows; y++)
    for (let x = 0; x < width; x++, i += 4) {
      let [r, gr, b] = [px[i]!, px[i + 1]!, px[i + 2]!]
      if (!plain) {
        const [r0, g0, b0] = [r, gr, b]
        r = through(m[0]! * r0 + m[1]! * g0 + m[2]! * b0)
        gr = through(m[3]! * r0 + m[4]! * g0 + m[5]! * b0)
        b = through(m[6]! * r0 + m[7]! * g0 + m[8]! * b0)
      }
      const k = g.vignette > 0 ? shade(g.vignette, (x + 0.5) / width, (from + y + 0.5) / height) : 1
      px[i] = r * k
      px[i + 1] = gr * k
      px[i + 2] = b * k
    }
}

/** A colour of the form #rrggbb as it looks afterwards, without the darker corners. */
export function gradeColor(color: string, g: Grade): string {
  if (isNeutral(g)) return color
  const n = parseInt(color.slice(1), 16)
  const px = new Uint8ClampedArray([(n >> 16) & 255, (n >> 8) & 255, n & 255, 255])
  applyGrade(px, 1, 1, { ...g, vignette: 0 })
  return `#${[px[0]!, px[1]!, px[2]!].map((v) => v.toString(16).padStart(2, '0')).join('')}`
}

/** How often each brightness comes up, for red, green and blue, from 0 to 1. A few very full columns don't flatten the rest. */
export function histogram(px: Uint8ClampedArray, columns = 64): [number[], number[], number[]] {
  const out = [0, 1, 2].map(() => new Array<number>(columns).fill(0)) as [number[], number[], number[]]
  for (let i = 0; i < px.length; i += 4) if (px[i + 3]! > 0) for (let k = 0; k < 3; k++) out[k]![Math.min(columns - 1, Math.floor((px[i + k]! / 256) * columns))]!++
  const sorted = out.flat().sort((a, b) => b - a)
  const top = Math.max(1, sorted[Math.floor(columns * 0.08)] ?? 1)
  return out.map((c) => c.map((v) => Math.min(1, Math.sqrt(v / top)))) as [number[], number[], number[]]
}
