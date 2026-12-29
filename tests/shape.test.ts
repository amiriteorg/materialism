// Which way the surfaces of a file face.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Vec3 } from '../src/core/types.ts'
import { boxOf, joinShapes, makeNormals, outward } from '../src/io/shape.ts'
import type { Shape } from '../src/io/shape.ts'

type Some = Omit<Shape, 'id'>
const OUT = [0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 4, 5, 0, 5, 1, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3]
const reversed = (indices: number[]): number[] => indices.map((_, i) => indices[i - (i % 3) + [0, 2, 1][i % 3]!]!)
const made = (corners: Vec3[], indices: number[]): Some => {
  const s = makeNormals(Float32Array.from(corners.flat()), Uint32Array.from(indices))
  return { ...s, box: boxOf(s.positions) }
}
/** A cube, far from the middle of the scene, as many parts of a product are. */
const cube = (size: number, indices = OUT, at: Vec3 = [900, 40, -300]): Some => made([0, 1, 2, 3, 4, 5, 6, 7].map((i): Vec3 => [at[0] + (i & 4 ? size : -size), at[1] + (i & 2 ? size : -size), at[2] + (i & 1 ? size : -size)]), indices)
const sheet = (): Some => made([[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], [0, 1, 2, 0, 2, 3])
const copy = (s: Some): Some => ({ ...s, normals: s.normals.slice(), indices: s.indices.slice() })
const against = (s: Some): Some => ({ ...copy(s), normals: s.normals.map((v) => -v) })

/** How often the faces and the normals of a cube point away from its middle. */
function outside(s: Some, m = s.box.min.map((v, i) => (v + s.box.max[i]!) / 2)): [number, number] {
  const p = (i: number): Vec3 => [0, 1, 2].map((k) => s.positions[i * 3 + k]! - m[k]!) as Vec3
  let [faces, normals] = [0, 0]
  for (let t = 0; t < s.indices.length; t += 3) {
    const [a, b, c] = [p(s.indices[t]!), p(s.indices[t + 1]!), p(s.indices[t + 2]!)]
    const [u, v] = [b.map((x, i) => x - a[i]!), c.map((x, i) => x - a[i]!)] as [Vec3, Vec3]
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    if (n[0]! * a[0] + n[1]! * a[1] + n[2]! * a[2] > 0) faces++
    const i = s.indices[t]! * 3
    if (s.normals[i]! * a[0] + s.normals[i + 1]! * a[1] + s.normals[i + 2]! * a[2] > 0) normals++
  }
  return [faces, normals]
}

/** The same, after its pieces went through `outward`. */
const after = (...pieces: Some[]): Some[] => {
  const out = pieces.map(copy)
  outward(out)
  return out
}
const INSIDE = reversed(OUT)

test('a closed part whose faces point inwards is turned outwards, and its normals with it', () => {
  const right = cube(10)
  assert.deepEqual(outside(right), [12, 12])
  assert.deepEqual(after(right), [right], 'nothing is wrong with this one')
  assert.deepEqual(outside(cube(10, INSIDE)), [0, 0])
  assert.deepEqual(outside(after(cube(10, INSIDE))[0]!), [12, 12])
  assert.deepEqual(outside(after(against(cube(10, INSIDE)))[0]!), [12, 12], 'only the faces were wrong')
  const small = cube(0.0004, INSIDE, [0.01, 0.02, 0.03])
  assert.deepEqual(outside(after(small)[0]!), [12, 12], 'a file that counts in metres')
})

test('a hollow goes with the part around it, and other bodies have their own way', () => {
  const [first, second] = [(s: Some): Some => ({ ...s, indices: s.indices.slice(0, 36) }), (s: Some): Some => ({ ...s, indices: s.indices.slice(36) })]
  const middle = [900, 40, -300]
  for (const hollow of [joinShapes([cube(10), cube(9, INSIDE)]), joinShapes([cube(10, INSIDE), cube(9)])]) {
    const [s] = after(hollow)
    assert.deepEqual([outside(first(s!), middle), outside(second(s!), middle)], [[12, 12], [0, 0]])
  }
  // A large one that is inside out, beside a small one that isn't, also when their corners touch
  for (const at of [[950, 40, -300], [913, 53, -287]] as Vec3[]) {
    const [s] = after(joinShapes([cube(10, INSIDE), cube(3, OUT, at)]))
    assert.deepEqual([outside(first(s!), middle), outside(second(s!), at)], [[12, 12], [12, 12]])
  }
})

test('a part that is cut up by material is looked at as a whole', () => {
  const [lid, rest] = [cube(10, INSIDE.slice(0, 6)), cube(10, INSIDE.slice(6))]
  const box = cube(10).box
  const [a, b] = after({ ...lid, box }, { ...rest, box })
  assert.deepEqual([outside(a!), outside(b!)], [[2, 2], [10, 10]])
})

test('what is open stays as it is: a sheet, the wall of a hole, both sides of a slot, a box without a lid', () => {
  const ring = (i: number, y: number): Vec3 => [20 * Math.cos((i / 32) * 2 * Math.PI), y, 20 * Math.sin((i / 32) * 2 * Math.PI)]
  const hole = made(Array.from({ length: 32 }, (_, i) => [ring(i, 0), ring(i + 1, 0), ring(i + 1, 40), ring(i, 40)]).flat(), Array.from({ length: 32 }, (_, i) => [0, 1, 2, 0, 2, 3].map((k) => i * 4 + k)).flat())
  assert.ok(hole.normals[0]! < -0.9, 'the wall faces into the hole')
  const slot = cube(10, INSIDE.slice(0, 12))
  for (const s of [sheet(), against(sheet()), hole, slot, cube(10, INSIDE.slice(6)), cube(10, INSIDE.slice(3))]) assert.deepEqual(after(s), [s])
})

test('a ball without normals is round, whatever its file counts in', () => {
  for (const size of [24, 0.005, 0.0002]) {
    const on = (i: number, j: number): Vec3 => {
      const [a, b] = [(i / 48) * 2 * Math.PI, (j / 24) * Math.PI]
      return [size * (3 + Math.sin(b) * Math.sin(a)), size * Math.cos(b), -size * Math.sin(b) * Math.cos(a)]
    }
    const squares = Array.from({ length: 48 * 24 }, (_, n) => [n % 48, Math.floor(n / 48)] as const)
    const s = made(squares.flatMap(([i, j]) => [on(i, j), on(i + 1, j), on(i + 1, j + 1), on(i, j + 1)]), squares.flatMap(([, j], n) => [...(j > 0 ? [0, 1, 2] : []), ...(j < 23 ? [0, 2, 3] : [])].map((k) => n * 4 + k)))
    let worst = 1
    for (let i = 0; i < s.normals.length; i += 3) {
      const r = [s.positions[i]! - 3 * size, s.positions[i + 1]!, s.positions[i + 2]!]
      const n = s.normals.subarray(i, i + 3)
      worst = Math.min(worst, (r[0]! * n[0]! + r[1]! * n[1]! + r[2]! * n[2]!) / Math.hypot(...r))
    }
    assert.ok(worst > Math.cos((2 * Math.PI) / 180), `${size}: up to ${((Math.acos(worst) * 180) / Math.PI).toFixed(1)}° off`)
  }
})

test('a number that is none does no harm to the rest of a file', () => {
  const [n, step] = [150, 0.001]
  const corners = Array.from({ length: n * n }, (_, i): Vec3 => [(i % n) * step, Math.floor(i / n) * step, 0])
  const squares = Array.from({ length: (n - 1) * (n - 1) }, (_, i) => i + Math.floor(i / (n - 1)))
  const indices = squares.flatMap((q) => [q, q + 1, q + n + 1, q, q + n + 1, q + n])
  for (const bad of [NaN, Infinity, -Infinity, 1e10]) {
    const t0 = performance.now()
    const { normals } = makeNormals(Float32Array.from([...corners.flat(), bad, 0, 0]), Uint32Array.from([...indices, 0, 1, n * n]))
    assert.ok(performance.now() - t0 < 2000, 'every corner was compared with every other')
    for (let i = 0; i < indices.length; i++) assert.ok(normals[i * 3 + 2]! > 0.999, `${bad}: a normal of ${normals.slice(i * 3, i * 3 + 3)}`)
  }
  // Beside an edge that leads to it, too
  const { normals } = makeNormals(Float32Array.from([0, 0, 0, 1, 1, 1, 1, 0, 0, Infinity, 0, 0]), Uint32Array.from([0, 1, 2, 0, 1, 3]))
  assert.ok(normals.slice(0, 9).every(Number.isFinite), `${normals.slice(0, 9)}`)
  for (const bad of [NaN, Infinity, -Infinity]) {
    const s = cube(10, INSIDE)
    s.normals[2] = bad
    assert.ok(outside(after(s)[0]!)[1] >= 11, `${bad} turned the others`)
  }
  outward([])
})
