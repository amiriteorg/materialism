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

/** How often the faces and the normals point away from the middle of a cube. */
function outside(s: Some): [number, number] {
  const m = s.box.min.map((v, i) => (v + s.box.max[i]!) / 2)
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

test('a closed part whose faces point inwards is turned outwards, and its normals with it', () => {
  const right = cube(10)
  assert.deepEqual(outside(right), [12, 12])
  assert.deepEqual(outward(copy(right)), right, 'nothing is wrong with this one')
  assert.deepEqual(outside(cube(10, reversed(OUT))), [0, 0])
  assert.deepEqual(outside(outward(cube(10, reversed(OUT)))), [12, 12])
  assert.deepEqual(outside(outward(against(right))), [12, 12], 'only the normals were wrong')
  assert.deepEqual(outside(outward(against(cube(10, reversed(OUT))))), [12, 12], 'only the faces were wrong')
})

test('the inside of a hollow part keeps pointing into the hollow', () => {
  const hollow = joinShapes([cube(10), cube(9, reversed(OUT))])
  assert.deepEqual(outward(copy(hollow)), hollow)
  const wrong = joinShapes([cube(10, reversed(OUT)), cube(9)])
  const [faces] = outside(outward(wrong))
  assert.equal(faces, 12, 'the outer cube points outwards, the inner one inwards')
})

test('a sheet has no inside: its faces follow its normals', () => {
  assert.deepEqual(outward(copy(sheet())), sheet())
  const s = outward(against(sheet()))
  assert.deepEqual([...s.indices], reversed([...sheet().indices]))
  assert.deepEqual(s.normals, against(sheet()).normals)
})
