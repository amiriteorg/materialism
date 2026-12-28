import type { Mat4, Vec3 } from './types.ts'

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s]
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const length = (a: Vec3): number => Math.hypot(a[0], a[1], a[2])
export const distance = (a: Vec3, b: Vec3): number => length(sub(a, b))
export const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x))
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t
export const radians = (d: number): number => (d * Math.PI) / 180
export const degrees = (r: number): number => (r * 180) / Math.PI

export function normalize(a: Vec3): Vec3 {
  const l = length(a)
  return l > 0 ? scale(a, 1 / l) : [0, 0, 0]
}

/** Slow at both ends, fast in the middle. */
export function smooth(t: number): number {
  const x = clamp(t, 0, 1)
  return x * x * (3 - 2 * x)
}

export const identity = (): Mat4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

/** a times b: b happens first. */
export function multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Array<number>(16)
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      out[c * 4 + r] = a[r]! * b[c * 4]! + a[4 + r]! * b[c * 4 + 1]! + a[8 + r]! * b[c * 4 + 2]! + a[12 + r]! * b[c * 4 + 3]!
  return out
}

export function transform(m: Mat4, p: Vec3): Vec3 {
  return [
    m[0]! * p[0] + m[4]! * p[1] + m[8]! * p[2] + m[12]!,
    m[1]! * p[0] + m[5]! * p[1] + m[9]! * p[2] + m[13]!,
    m[2]! * p[0] + m[6]! * p[1] + m[10]! * p[2] + m[14]!,
  ]
}

/** Turns a direction. Right for turned and evenly scaled parts, which is all that CAD files have. */
export function transformDirection(m: Mat4, d: Vec3): Vec3 {
  return normalize([
    m[0]! * d[0] + m[4]! * d[1] + m[8]! * d[2],
    m[1]! * d[0] + m[5]! * d[1] + m[9]! * d[2],
    m[2]! * d[0] + m[6]! * d[1] + m[10]! * d[2],
  ])
}

/** A direction away from a surface, which follows the surface and not its corners. `inverse` is the inverse of the movement. */
export function transformNormal(inverse: Mat4, n: Vec3): Vec3 {
  return normalize([
    inverse[0]! * n[0] + inverse[1]! * n[1] + inverse[2]! * n[2],
    inverse[4]! * n[0] + inverse[5]! * n[1] + inverse[6]! * n[2],
    inverse[8]! * n[0] + inverse[9]! * n[1] + inverse[10]! * n[2],
  ])
}

export const translation = (t: Vec3): Mat4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, t[0], t[1], t[2], 1]

/** A turn of some degrees around an axis through a point. */
export function rotation(axis: Vec3, angle: number, pivot: Vec3 = [0, 0, 0]): Mat4 {
  const [x, y, z] = normalize(axis)
  const c = Math.cos(radians(angle))
  const s = Math.sin(radians(angle))
  const t = 1 - c
  const m = [t * x * x + c, t * x * y + s * z, t * x * z - s * y, 0, t * x * y - s * z, t * y * y + c, t * y * z + s * x, 0, t * x * z + s * y, t * y * z - s * x, t * z * z + c, 0, 0, 0, 0, 1]
  const moved = sub(pivot, transform(m, pivot))
  m[12] = moved[0]
  m[13] = moved[1]
  m[14] = moved[2]
  return m
}

export function invert(m: Mat4): Mat4 {
  const [a, b, c, , d, e, f, , g, h, i] = m as [number, number, number, number, number, number, number, number, number, number, number]
  const A = e * i - f * h
  const B = f * g - d * i
  const C = d * h - e * g
  const det = a * A + b * B + c * C
  if (det === 0) return identity()
  const k = 1 / det
  const out = [A * k, (c * h - b * i) * k, (b * f - c * e) * k, 0, B * k, (a * i - c * g) * k, (c * d - a * f) * k, 0, C * k, (b * g - a * h) * k, (a * e - b * d) * k, 0, 0, 0, 0, 1]
  const t = transform(out, [m[12]!, m[13]!, m[14]!])
  out[12] = -t[0]
  out[13] = -t[1]
  out[14] = -t[2]
  return out
}

export interface Box {
  min: Vec3
  max: Vec3
}

export const emptyBox = (): Box => ({ min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] })
export const isEmpty = (b: Box): boolean => b.min[0] > b.max[0]
export const middle = (b: Box): Vec3 => (isEmpty(b) ? [0, 0, 0] : scale(add(b.min, b.max), 0.5))
export const diagonal = (b: Box): number => (isEmpty(b) ? 0 : distance(b.min, b.max))

export function grow(b: Box, p: Vec3): void {
  for (let i = 0; i < 3; i++) {
    b.min[i] = Math.min(b.min[i]!, p[i]!)
    b.max[i] = Math.max(b.max[i]!, p[i]!)
  }
}

/** The box around a box that was moved or turned. */
export function transformBox(m: Mat4, b: Box): Box {
  const out = emptyBox()
  if (isEmpty(b)) return out
  for (let i = 0; i < 8; i++) grow(out, transform(m, [i & 1 ? b.max[0] : b.min[0], i & 2 ? b.max[1] : b.min[1], i & 4 ? b.max[2] : b.min[2]]))
  return out
}

export function union(a: Box, b: Box): Box {
  const out: Box = { min: [...a.min], max: [...a.max] }
  if (!isEmpty(b)) {
    grow(out, b.min)
    grow(out, b.max)
  }
  return out
}

/** How much a matrix enlarges each direction of what it moves. */
export const sizeOf = (m: Mat4): Vec3 => [0, 4, 8].map((i) => Math.hypot(m[i]!, m[i + 1]!, m[i + 2]!)) as Vec3
