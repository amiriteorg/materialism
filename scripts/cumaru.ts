// Cumaru, a hard red-brown wood from South America that decks and handrails are made of. Nobody has given away a good scan of
// it, so this one starts from sapele: that has the same short, fine pores, but it is paler and pinker. The pores and the fine
// grain stay as they were photographed. The colour is ours: it wanders between a reddish and a golden brown along the board.
type Plane = Float32Array

/** A soft blur that keeps the edges repeating: three running means one after the other. Both lengths in points. */
const soft = (x: Plane, n: number, along: number, across: number): Plane => {
  let a = x
  for (const [size, step, line] of [[along, 1, n], [across, n, 1]] as const) {
    const half = Math.min(n / 2 - 1, Math.round((Math.sqrt(4 * size * size + 1) - 1) / 2))
    if (half < 1) continue
    for (let pass = 0; pass < 3; pass++) {
      const b = new Float32Array(n * n)
      for (let k = 0; k < n; k++) {
        const at = (i: number): number => a[k * line + ((i + n) % n) * step]!
        let sum = 0
        for (let i = -half; i <= half; i++) sum += at(i)
        for (let i = 0; i < n; i++) {
          b[k * line + i * step] = sum / (2 * half + 1)
          sum += at(i + half + 1) - at(i - half)
        }
      }
      a = b
    }
  }
  return a
}

/** Always the same random numbers for the same seed. */
const random = (seed: number) => (): number => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

const clip = (x: number, low: number, high: number): number => Math.min(high, Math.max(low, x))

/** Three linear colours for each point in, and the same out. The grain runs sideways; `mm` is how much the picture shows. */
export const cumaru = (color: Float32Array, n: number, mm: number): Float32Array => {
  const per = n / mm
  const blur = (x: Plane, along: number, across: number): Plane => soft(x, n, along * per, across * per)
  const noise = (seed: number, along: number, across: number): Plane => {
    const next = random(seed)
    const x = blur(new Float32Array(n * n).map(() => next() + next() + next() - 1.5), along, across)
    const mean = x.reduce((s, v) => s + v, 0) / x.length
    const wide = Math.sqrt(x.reduce((s, v) => s + (v - mean) ** 2, 0) / x.length)
    return x.map((v) => (v - mean) / wide)
  }
  const light = new Float32Array(n * n).map((_, i) => color[i * 3]! * 0.2126 + color[i * 3 + 1]! * 0.7152 + color[i * 3 + 2]! * 0.0722)
  const wide = blur(light, 30, 9)
  const mean = wide.reduce((s, v) => s + v, 0) / wide.length
  const fine = light.map((v, i) => v / Math.max(1e-4, wide[i]!))
  const around = blur(fine, 1.2, 1.2)
  const [broad, middle, thin, lines] = [noise(3, 130, 9), noise(4, 60, 2.2), noise(5, 25, 0.7), noise(7, 60, 0.45)]
  const red = [0.222, 0.09, 0.045]
  const gold = [0.312, 0.156, 0.077]
  const deep = [0.4, 0.53, 0.58]
  const done = new Float32Array(color.length)
  for (let i = 0; i < n * n; i++) {
    const pore = clip((1 - fine[i]! / around[i]! - 0.03) / 0.17, 0, 1)
    const t = clip(0.5 + 0.24 * broad[i]! + 0.17 * middle[i]! + 0.08 * thin[i]!, 0, 1)
    const shade = Math.sqrt(clip(wide[i]! / mean, 0.7, 1.4)) * (1 - 0.34 * clip(lines[i]! - 1, 0, 1)) * clip(fine[i]!, 0.45, 1.45) ** 1.7
    for (let k = 0; k < 3; k++) done[i * 3 + k] = (red[k]! + (gold[k]! - red[k]!) * t) * shade * (1 - pore * deep[k]!)
  }
  return done
}
