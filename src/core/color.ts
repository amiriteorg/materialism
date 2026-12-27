import { clamp } from './math.ts'
import type { Vec3 } from './types.ts'

const toLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const toCurve = (c: number): number => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)

/** #rrggbb to the amounts of light a renderer calculates with. */
export function linear(hex: string): Vec3 {
  const n = parseInt(hex.slice(1), 16)
  return [toLinear(((n >> 16) & 255) / 255), toLinear(((n >> 8) & 255) / 255), toLinear((n & 255) / 255)]
}

export function hex(rgb: readonly number[]): string {
  return '#' + [0, 1, 2].map((i) => Math.round(clamp(toCurve(clamp(rgb[i] ?? 0, 0, 1)), 0, 1) * 255).toString(16).padStart(2, '0')).join('')
}

/** Reads what a person types: f80, #ff8800, or 255 136 0. Null when it isn't a colour. */
export function parseColor(text: string): string | null {
  const t = text.trim().toLowerCase().replace(/^#/, '')
  if (/^[0-9a-f]{6}$/.test(t)) return `#${t}`
  if (/^[0-9a-f]{3}$/.test(t)) return `#${[...t].map((c) => c + c).join('')}`
  const parts = t.replace(/^rgb\(|\)$/g, '').split(/[\s,]+/).filter(Boolean)
  if (parts.length === 3 && parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255)) return '#' + parts.map((p) => Number(p).toString(16).padStart(2, '0')).join('')
  return null
}

/** The colour of a lamp from its temperature in kelvin, by Tanner Helland's fit to the black-body curve. */
export function kelvin(k: number): string {
  const t = clamp(k, 1500, 15000) / 100
  const r = t <= 66 ? 255 : 329.698727446 * (t - 60) ** -0.1332047592
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * (t - 60) ** -0.0755148492
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307
  return '#' + [r, g, b].map((c) => Math.round(clamp(c, 0, 255)).toString(16).padStart(2, '0')).join('')
}
