import { emptyBox, grow, union } from '../core/math.ts'
import type { Box } from '../core/math.ts'
import type { Vec3 } from '../core/types.ts'

/** The triangles of one part, in mm. */
export interface Shape {
  id: string
  positions: Float32Array
  normals: Float32Array
  uvs?: Float32Array
  indices: Uint32Array
  box: Box
  /** Where each face of the CAD model starts in `indices`, counted in triangles. */
  faces?: Uint32Array
}

export function boxOf(positions: Float32Array): Box {
  const b = emptyBox()
  for (let i = 0; i < positions.length; i += 3) grow(b, [positions[i]!, positions[i + 1]!, positions[i + 2]!])
  return b
}

/**
 * A number for each corner, the same for corners at the same place. Two places are the same when they are about a
 * millionth of the size apart or less, whatever unit the file counts in.
 */
function weld(p: Float32Array): { place: Uint32Array; places: number } {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < p.length; i++) {
    const v = p[i]!
    // A file may have numbers that are none. One of them mustn't bring all the others to one place
    if (!Number.isFinite(v)) continue
    if (v < min[i % 3]!) min[i % 3] = v
    if (v > max[i % 3]!) max[i % 3] = v
  }
  const size = Math.max(0, ...max.map((v, i) => v - min[i]!))
  const far = Math.max(0, ...max, ...min.map((v) => -v))
  // Far from the middle of its scene, a number of a file is only exact to a ten-millionth of itself
  const step = Math.max(size * 1e-6, far * 2e-7) || 1
  const corners = p.length / 3
  const place = new Uint32Array(corners)
  const first = new Int32Array(corners * 3)
  const slots = new Int32Array(2 ** Math.ceil(Math.log2(corners * 2 + 2)))
  let places = 0
  for (let i = 0; i < corners; i++) {
    const x = Math.round(p[i * 3]! / step)
    const y = Math.round(p[i * 3 + 1]! / step)
    const z = Math.round(p[i * 3 + 2]! / step)
    if (!Number.isFinite(x + y + z)) {
      place[i] = places++
      continue
    }
    for (let at = mix(x, y, z); ; at++) {
      const slot = at & (slots.length - 1)
      let n = slots[slot]! - 1
      if (n < 0) {
        n = places++
        first[n * 3] = x
        first[n * 3 + 1] = y
        first[n * 3 + 2] = z
        slots[slot] = n + 1
      } else if (first[n * 3] !== x || first[n * 3 + 1] !== y || first[n * 3 + 2] !== z) continue
      place[i] = n
      break
    }
  }
  return { place, places }
}

/** Spreads three whole numbers over a table. */
function mix(x: number, y: number, z: number): number {
  const h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)
  const g = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
  return (g ^ (g >>> 13)) >>> 1
}

/** A body in a mesh: triangles that hang together along their edges. */
interface Body {
  /** Every edge is used as often in one direction as in the other, so there is no way out of it. */
  closed: boolean
  /** Six times what it encloses. Less than nothing when its faces point inwards. */
  volume: number
  /** Whether its normals point the same way as its faces. */
  same: number
  box: Box
  turn: boolean
}

/**
 * Turns the faces of closed bodies outwards when they point inwards, as they do in files that were mirrored on their way.
 * Light would enter glass where it leaves it, and a label would lie on the inside. What is open stays as it is: a sheet has
 * no inside, and the wall of a hole faces into the hole. The pieces are one mesh, cut up by material. They are changed.
 */
export function outward(pieces: Omit<Shape, 'id'>[]): void {
  const corners = pieces.reduce((n, s) => n + s.positions.length, 0)
  const positions = new Float32Array(pieces.length === 1 ? 0 : corners)
  const starts: number[] = []
  pieces.reduce((n, s) => (starts.push(n / 3), pieces.length === 1 || positions.set(s.positions, n), n + s.positions.length), 0)
  const p = pieces.length === 1 ? pieces[0]!.positions : positions
  const box = pieces.map((s) => s.box).reduce(union, emptyBox())
  const [mx, my, mz] = box.min.map((v, i) => (v + box.max[i]!) / 2) as Vec3
  /** Calls `f` for each triangle with its corners, twice its area as an arrow, and six times what it encloses. */
  const all = (f: (a: number, b: number, c: number, x: number, y: number, z: number, volume: number, s: number, t: number) => void): void => {
    for (let s = 0; s < pieces.length; s++) {
      const { indices } = pieces[s]!
      const start = starts[s]!
      for (let t = 0; t < indices.length; t += 3) {
        const a = indices[t]! + start
        const b = indices[t + 1]! + start
        const c = indices[t + 2]! + start
        const ax = p[a * 3]!
        const ay = p[a * 3 + 1]!
        const az = p[a * 3 + 2]!
        const ux = p[b * 3]! - ax
        const uy = p[b * 3 + 1]! - ay
        const uz = p[b * 3 + 2]! - az
        const vx = p[c * 3]! - ax
        const vy = p[c * 3 + 1]! - ay
        const vz = p[c * 3 + 2]! - az
        const x = uy * vz - uz * vy
        const y = uz * vx - ux * vz
        const z = ux * vy - uy * vx
        f(a, b, c, x, y, z, (ax - mx) * x + (ay - my) * y + (az - mz) * z, s, t)
      }
    }
  }
  // Nearly every file is right, and this is all that is done with it
  let total = 0
  all((_a, _b, _c, _x, _y, _z, volume) => void (total += volume))
  if (!(total < 0)) return

  const { place } = weld(p)
  const triangles = pieces.reduce((n, s) => n + s.indices.length / 3, 0)
  const root = new Uint32Array(triangles)
  for (let i = 0; i < triangles; i++) root[i] = i
  const rootOf = (i: number): number => {
    while (root[i] !== i) i = root[i] = root[root[i]!]!
    return i
  }
  // How often an edge is used from its lower to its higher end, minus the other way round, and by which triangle first
  const size = 2 ** Math.ceil(Math.log2(triangles * 6 + 2))
  const low = new Uint32Array(size)
  const high = new Uint32Array(size)
  const uses = new Int32Array(size)
  const by = new Uint32Array(size)
  const edge = (from: number, to: number, n: number): void => {
    if (from === to) return
    const a = Math.min(from, to)
    const b = Math.max(from, to)
    let at = mix(a, b, 1) & (size - 1)
    while (high[at] !== 0 && (low[at] !== a || high[at] !== b)) at = (at + 1) & (size - 1)
    if (high[at] === 0) {
      low[at] = a
      high[at] = b
      by[at] = n
    } else root[rootOf(n)] = rootOf(by[at]!)
    uses[at]! += from < to ? 1 : -1
  }
  let n = 0
  all((a, b, c) => {
    edge(place[a]!, place[b]!, n)
    edge(place[b]!, place[c]!, n)
    edge(place[c]!, place[a]!, n++)
  })
  const bodies = new Map<number, Body>()
  n = 0
  all((a, b, c, x, y, z, volume, s) => {
    const at = rootOf(n++)
    let body = bodies.get(at)
    if (!body) bodies.set(at, (body = { closed: true, volume: 0, same: 0, box: emptyBox(), turn: false }))
    body.volume += volume
    const { normals } = pieces[s]!
    for (const i of [a, b, c]) {
      const k = (i - starts[s]!) * 3
      const same = x * normals[k]! + y * normals[k + 1]! + z * normals[k + 2]!
      if (Number.isFinite(same)) body.same += same
      grow(body.box, [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!])
    }
  })
  for (let i = 0; i < size; i++) if (uses[i] !== 0) bodies.get(rootOf(by[i]!))!.closed = false

  // The largest first. What lies in another body is a hollow of it, and goes with it
  const long = ({ min, max }: Box): number => Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2])
  const holds = (o: Box, i: Box): boolean => [0, 1, 2].every((k) => o.min[k]! < i.min[k]! && o.max[k]! > i.max[k]!)
  const sorted = [...bodies.values()].filter((b) => b.closed).sort((a, b) => long(b.box) - long(a.box))
  sorted.forEach((body, i) => {
    // With very many bodies, looking for the one around each would take minutes
    let o = sorted.length < 20000 ? i - 1 : -1
    while (o >= 0 && !holds(sorted[o]!.box, body.box)) o--
    body.turn = o < 0 ? body.volume < 0 : sorted[o]!.turn
  })
  const seen = new Uint8Array(p.length / 3)
  n = 0
  all((a, b, c, _x, _y, _z, _volume, s, t) => {
    const body = bodies.get(rootOf(n++))!
    if (!body.turn) return
    const { indices, normals } = pieces[s]!
    indices[t + 1] = c - starts[s]!
    indices[t + 2] = b - starts[s]!
    for (const i of [a, b, c])
      if (body.same > 0 && !seen[i]) {
        seen[i] = 1
        for (let k = (i - starts[s]!) * 3, end = k + 3; k < end; k++) normals[k] = -normals[k]!
      }
  })
}

/** Smooth normals, for files that have none. Corners at the same place count as one where they turn less than 40°. */
export function makeNormals(positions: Float32Array, indices: Uint32Array): { positions: Float32Array; normals: Float32Array; indices: Uint32Array } {
  const p = positions
  const count = indices.length
  const { place, places } = weld(p)
  // The triangles at each place: in `around`, from `starts[place]` to `starts[place + 1]`
  const starts = new Uint32Array(places + 2)
  for (let i = 0; i < count; i++) starts[place[indices[i]!]! + 2]!++
  for (let i = 2; i < starts.length; i++) starts[i]! += starts[i - 1]!
  const around = new Uint32Array(count)
  // Of each triangle an arrow that is as long as twice its area, so that large ones count for more, and its length
  const flat = new Float32Array(count)
  const long = new Float32Array(count / 3)
  for (let t = 0; t < count; t += 3) {
    const a = indices[t]! * 3
    const b = indices[t + 1]! * 3
    const c = indices[t + 2]! * 3
    const ux = p[b]! - p[a]!
    const uy = p[b + 1]! - p[a + 1]!
    const uz = p[b + 2]! - p[a + 2]!
    const vx = p[c]! - p[a]!
    const vy = p[c + 1]! - p[a + 1]!
    const vz = p[c + 2]! - p[a + 2]!
    const x = uy * vz - uz * vy
    const y = uz * vx - ux * vz
    const z = ux * vy - uy * vx
    flat[t] = x
    flat[t + 1] = y
    flat[t + 2] = z
    long[t / 3] = Math.sqrt(x * x + y * y + z * z)
    for (let k = 0; k < 3; k++) around[starts[place[indices[t + k]!]! + 1]!++] = t
  }
  const outP = new Float32Array(count * 3)
  const outN = new Float32Array(count * 3)
  const limit = Math.cos((40 * Math.PI) / 180)
  for (let i = 0; i < count; i++) {
    const t = i - (i % 3)
    const corner = indices[i]!
    const at = place[corner]!
    const least = limit * long[t / 3]!
    // Where more than a thousand triangles meet, comparing each with all others takes too long
    const crowded = starts[at + 1]! - starts[at]! > 1000
    let x = crowded ? flat[t]! : 0
    let y = crowded ? flat[t + 1]! : 0
    let z = crowded ? flat[t + 2]! : 0
    for (let n = starts[at]!, end = crowded ? n : starts[at + 1]!; n < end; n++) {
      const o = around[n]!
      const l = long[o / 3]!
      if (l > 0 && l < Infinity && flat[t]! * flat[o]! + flat[t + 1]! * flat[o + 1]! + flat[t + 2]! * flat[o + 2]! >= least * l) {
        x += flat[o]!
        y += flat[o + 1]!
        z += flat[o + 2]!
      }
    }
    const l = Math.sqrt(x * x + y * y + z * z) || 1
    for (let k = 0; k < 3; k++) outP[i * 3 + k] = p[corner * 3 + k]!
    outN[i * 3] = x / l
    outN[i * 3 + 1] = y / l
    outN[i * 3 + 2] = z / l
  }
  return { positions: outP, normals: outN, indices: Uint32Array.from({ length: count }, (_, i) => i) }
}

export function joinShapes(shapes: Omit<Shape, 'id' | 'box'>[]): Omit<Shape, 'id'> {
  const vertices = shapes.reduce((n, s) => n + s.positions.length / 3, 0)
  const count = shapes.reduce((n, s) => n + s.indices.length, 0)
  const positions = new Float32Array(vertices * 3)
  const normals = new Float32Array(vertices * 3)
  const withUv = shapes.every((s) => s.uvs)
  const uvs = withUv ? new Float32Array(vertices * 2) : undefined
  const indices = new Uint32Array(count)
  const faces: number[] = []
  let v = 0
  let i = 0
  for (const s of shapes) {
    positions.set(s.positions, v * 3)
    normals.set(s.normals, v * 3)
    if (uvs) uvs.set(s.uvs!, v * 2)
    for (let k = 0; k < s.indices.length; k++) indices[i + k] = s.indices[k]! + v
    for (const f of s.faces ?? [0]) faces.push(f + i / 3)
    v += s.positions.length / 3
    i += s.indices.length
  }
  return { positions, normals, indices, box: boxOf(positions), faces: Uint32Array.from(faces), ...(uvs ? { uvs } : {}) }
}

/** Only some triangles of a shape, with the corners they need. */
export function pick(shape: Omit<Shape, 'id' | 'box'>, triangles: number[]): Omit<Shape, 'id'> {
  const map = new Map<number, number>()
  const indices = new Uint32Array(triangles.length * 3)
  let n = 0
  for (const t of triangles)
    for (let k = 0; k < 3; k++) {
      const from = shape.indices[t * 3 + k]!
      let to = map.get(from)
      if (to === undefined) {
        to = map.size
        map.set(from, to)
      }
      indices[n++] = to
    }
  const positions = new Float32Array(map.size * 3)
  const normals = new Float32Array(map.size * 3)
  const uvs = shape.uvs ? new Float32Array(map.size * 2) : undefined
  for (const [from, to] of map) {
    positions.set(shape.positions.subarray(from * 3, from * 3 + 3), to * 3)
    normals.set(shape.normals.subarray(from * 3, from * 3 + 3), to * 3)
    uvs?.set(shape.uvs!.subarray(from * 2, from * 2 + 2), to * 2)
  }
  return { positions, normals, indices, box: boxOf(positions), ...(uvs ? { uvs } : {}) }
}
