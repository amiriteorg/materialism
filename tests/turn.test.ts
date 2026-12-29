// The way that wood and brushed metal run on a part, whichever way it lies.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { identity, invert, multiply, rotation, transform, transformDirection } from '../src/core/math.ts'
import { PRESETS, cleanMaterial, fromColor, fromPreset, preset } from '../src/core/materials.ts'
import { assignPreset, changeMaterial, newProject } from '../src/core/project.ts'
import { newPattern } from '../src/core/pattern.ts'
import { hasGrain, turnOf, turned, turnsFor } from '../src/core/turn.ts'
import type { Mat4, Vec3 } from '../src/core/types.ts'
import { boxOf } from '../src/io/shape.ts'

/** A bar from corner to corner, turned by `m`. `cut` takes a mitre off its far end. */
function bar([x, y, z]: Vec3, m: Mat4 = identity(), cut = 0): { positions: Float32Array; indices: Uint32Array; box: ReturnType<typeof boxOf> } {
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((i): Vec3 => [i & 1 ? x - (i & 2 ? cut : 0) : 0, i & 2 ? y : 0, i & 4 ? z : 0])
  const positions = Float32Array.from(corners.flatMap((c) => transform(m, c)))
  const indices = Uint32Array.from([0, 2, 3, 0, 3, 1, 4, 5, 7, 4, 7, 6, 0, 1, 5, 0, 5, 4, 2, 6, 7, 2, 7, 3, 0, 4, 6, 0, 6, 2, 1, 3, 7, 1, 7, 5])
  return { positions, indices, box: boxOf(positions) }
}
/** The way that the grain runs, in the part's own space. */
const grain = (m: Mat4 | null): Vec3 => (m ? transformDirection(invert(m), [1, 0, 0]) : [1, 0, 0])
const runs = (m: Mat4 | null, way: Vec3, by = 1e-4): void => {
  const g = grain(m)
  const n = Math.hypot(...way)
  const same = Math.abs(g[0] * way[0] + g[1] * way[1] + g[2] * way[2]) / n
  assert.ok(Math.acos(Math.min(1, same)) <= by, `it runs along ${g.map((v) => v.toFixed(4))} instead of ${way}`)
}

test('the grain runs along the longest side of a part, whichever way it lies', () => {
  assert.equal(turnOf(bar([1000, 70, 30])), null, 'nothing has to be turned')
  runs(turnOf(bar([70, 1000, 30])), [0, 1, 0], 0)
  runs(turnOf(bar([70, 30, 1000])), [0, 0, 1], 0)
  // Without a longest side it stays as it is
  assert.equal(turnOf(bar([50, 50, 50])), null)
  assert.equal(turnOf(bar([600, 600, 18])), null)
  // A part of 1 by 1 by 1 can be long in the scene
  runs(turnOf(bar([1, 1, 1]), [20, 20, 900]), [0, 0, 1], 0)
})

test('a slanted leg has its grain along the leg, and a mitre does not tilt it', () => {
  for (const [angle, by] of [[12, [0, 0, 1]], [35, [0, 0, 1]], [80, [0, 1, 0]], [52, [1, 2, 3]]] as [number, Vec3][]) {
    const m = rotation(by, angle)
    runs(turnOf(bar([700, 40, 25], m)), transformDirection(m, [1, 0, 0]), 1e-3)
  }
  for (const long of [180, 400, 1500]) assert.equal(turnOf(bar([long, 70, 30], identity(), 70)), null, `a mitre on a rail of ${long} mm`)
  // Too short to say which way it runs, so its sides decide
  assert.equal(turnOf(bar([100, 60, 60], rotation([0, 0, 1], 20))), null)
})

test('a turned part stays where it is, and is not mirrored', () => {
  for (const s of [bar([70, 1000, 30]), bar([70, 30, 1000]), bar([700, 40, 25], rotation([1, 2, 3], 52))]) {
    const t = turnOf(s)!
    const there = multiply(rotation([0, 1, 0], 33, [5, 6, 7]), rotation([1, 0, 0], 20))
    const back = multiply(there, invert(t))
    const own = turned(t, s.positions)
    const b = boxOf(own)
    assert.ok(b.max[0] - b.min[0] > 5 * Math.max(b.max[1] - b.min[1], b.max[2] - b.min[2]), 'its longest side has to lie along x')
    for (let i = 0; i < own.length; i += 3) {
      const [is, was] = [transform(back, [own[i]!, own[i + 1]!, own[i + 2]!]), transform(there, [s.positions[i]!, s.positions[i + 1]!, s.positions[i + 2]!])]
      is.forEach((v, k) => assert.ok(Math.abs(v - was[k]!) < 1e-3, `${is} is not ${was}`))
    }
    const [x, y, z] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((d) => transformDirection(t, d as Vec3)) as [Vec3, Vec3, Vec3]
    const sign = x[0] * (y[1] * z[2] - y[2] * z[1]) - x[1] * (y[0] * z[2] - y[2] * z[0]) + x[2] * (y[0] * z[1] - y[1] * z[0])
    assert.ok(Math.abs(sign - 1) < 1e-6, `turned, not mirrored: ${sign}`)
  }
})

test('new materials follow each part, and those of older projects stay as they were', () => {
  for (const p of PRESETS) assert.equal(turnsFor(fromPreset(p)), hasGrain(fromPreset(p)) ? 'all' : p.pattern?.kind === 'wood' ? 'slanted' : null, p.name)
  // Wood is cut along its grain, but cloth lies the same way on every cushion, and leather has no direction
  const grained = PRESETS.filter((p) => hasGrain(fromPreset(p))).map((p) => p.id)
  for (const id of ['oak-natural', 'oak-veneer', 'cumaru', 'black-veneer', 'steel-brushed', 'brass']) assert.ok(grained.includes(id), id)
  for (const id of ['corduroy-ribbed', 'denim-dark', 'leather-fine', 'marble-real', 'carbon', 'steel-satin']) assert.ok(!grained.includes(id), id)
  assert.equal(fromColor('#808080').follows, true)
  const { follows, ...older } = fromPreset(preset('cumaru'))
  assert.equal(follows, true)
  assert.equal(turnsFor(cleanMaterial(older)), null, 'a project from before has no word about it')
  assert.equal(turnsFor(cleanMaterial({ ...older, follows: true })), 'all')
  // One that came with a map of its own is laid on from six sides, too, once it is wood
  assert.equal(turnsFor({ ...fromPreset(preset('cumaru')), mapping: 'uv' }), 'all')
  // A material that somebody kept before keeps its way, too
  assert.equal(fromPreset(cleanMaterial(older)).follows, false)
})

test('solid wood is only turned on a slanted part, as it finds the longest side of the others itself', () => {
  assert.equal(turnOf(bar([70, 1000, 30]), [1, 1, 1], 'slanted'), null)
  const m = rotation([0, 0, 1], 35)
  runs(turnOf(bar([700, 40, 25], m), [1, 1, 1], 'slanted'), transformDirection(m, [1, 0, 0]), 1e-3)
  const oak = fromPreset(preset('oak-solid'))
  assert.equal(turnsFor({ ...oak, pattern: { ...oak.pattern!, axis: 'y' } }), null, 'a direction that somebody chose stays')
})

test('an older project shares a material that is there already, and the switch only changes when somebody uses it', () => {
  const part = (id: string): Record<string, unknown> => ({ id, name: id, shape: 's', matrix: identity() })
  /** A project from before, with one material on the part A. */
  const older = (id: string): ReturnType<typeof newProject> => {
    const p = newProject()
    const { follows: _, ...m } = fromPreset(preset(id))
    const old = cleanMaterial(m)
    return { ...p, parts: { a: part('a'), b: part('b') } as never, materials: { [old.id]: old }, looks: p.looks.map((l) => ({ ...l, assign: { a: old.id, b: old.id } })) }
  }
  const count = (id: string): number => Object.keys(assignPreset(older(id), ['b'], preset(id)).materials).length
  for (const id of ['rubber-black', 'corduroy-ribbed', 'anodised-graphite', 'steel-polished']) assert.equal(count(id), 1, `${id} is there twice`)
  assert.equal(count('cumaru'), 2, 'one that follows is another material')

  // A grain that is new follows. What somebody has switched off stays off, whatever they try in between
  const change = (from: string, ...steps: Parameters<typeof changeMaterial>[2][]): boolean => {
    const p = older(from)
    const id = Object.keys(p.materials)[0]!
    return steps.reduce((q, step) => changeMaterial(q, id, step), p).materials[id]!.follows
  }
  assert.equal(change('rubber-black', { finish: 'brushed' }), true)
  assert.equal(change('rubber-black', { pattern: newPattern('wood') }), true)
  assert.equal(change('cumaru', { finish: 'none' }, { finish: 'wood' }), false)
  assert.equal(change('oak-solid', { pattern: newPattern('wood', { axis: 'y' }) }, { pattern: newPattern('wood') }), false)
  assert.equal(change('oak-solid', { pattern: newPattern('wood', { axis: 'y' }) }, { finish: 'brushed' }), false)
})
