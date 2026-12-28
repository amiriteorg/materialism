import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cleanProject } from '../src/core/clean.ts'
import { READY, countOf, plan, sameFlow, turnLight } from '../src/core/flow.ts'
import type { Lights } from '../src/core/flow.ts'
import { studio } from '../src/core/light.ts'
import type { Box } from '../src/core/math.ts'
import { addLook, lightOf, newProject } from '../src/core/project.ts'
import { sideOf } from '../src/core/sweep.ts'
import type { Flow, Project } from '../src/core/types.ts'

const clean = (raw: unknown): Project => cleanProject(raw, () => true, () => true)
const whole: Box = { min: [-100, 0, -40], max: [100, 120, 40] }
const boxes = new Map<string, Box>([['case', whole], ['knob', { min: [40, 60, 40], max: [70, 90, 52] }]])
const project = (): Project => {
  const p = newProject()
  return { ...p, camera: { ...p.camera, position: [300, 200, 700], target: [0, 60, 0] }, parts: { case: { id: 'case', file: 'f', name: 'Case', path: [], shape: 'x', matrix: [] }, knob: { id: 'knob', file: 'f', name: 'Knob', path: [], shape: 'y', matrix: [] } } }
}
const lights = (p: Project): Lights => new Map(['now', 'white', 'clean', 'shape', 'color', 'dark'].map((id) => [id, { name: id, light: id === 'now' ? lightOf(p) : studio('soft').make() }]))

test('a set has every side in every light and every size, once, and as many as it says', () => {
  const p = project()
  for (const [id, { flow }] of Object.entries(READY)) {
    const list = plan(p, flow, boxes, whole, lights(p))
    assert.ok(list.length > 0, id)
    assert.equal(list.length, countOf(p, flow, 1), id)
    assert.equal(new Set(list.map((x) => x.name)).size, list.length, `${id} has two files with one name`)
    // Those of one size come one after the other, because the renderer makes them in one go
    const sizes = list.map((x) => `${x.width} ${x.height}`)
    assert.equal(sizes.filter((x, i) => x !== sizes[i - 1]).length, new Set(sizes).size)
  }
})

test('the lamps go around the product with the camera', () => {
  const p = project()
  const flow: Flow = { ...READY['shop']!.flow, views: ['now', 'back'], looks: 'now' }
  const [now, back] = plan(p, flow, boxes, whole, lights(p)) as [ReturnType<typeof plan>[number], ReturnType<typeof plan>[number]]
  const from = (x: typeof now): number => ((lightOf(x.project).lamps[0]!.turn - sideOf(x.project.camera)) % 360 + 360) % 360
  assert.ok(Math.abs(from(now) - from(back)) < 0.1, `the first lamp is at ${from(now)} from the front and at ${from(back)} from the back`)
  assert.notEqual(lightOf(now.project).lamps[0]!.turn, lightOf(back.project).lamps[0]!.turn)
  assert.ok(turnLight(lightOf(p), 350).lamps.every((l) => l.turn >= -180 && l.turn <= 180))
})

test('names that no computer allows are changed, and two alike get a number', () => {
  const p = addLook({ ...project(), name: 'x' }, 'Red/blue: 50 %')
  const list = plan({ ...p, looks: p.looks.map((l) => ({ ...l, name: 'Red/blue: 50 %' })) }, READY['colors']!.flow, boxes, whole, lights(p))
  assert.equal(list.length, 2)
  assert.ok(list.every((x) => !/[\\/:*?"<>|]/.test(x.name)))
  assert.notEqual(list[0]!.name, list[1]!.name)
})

test('a set is kept in the project, and a broken one does no harm', () => {
  const p = project()
  const flow = { ...READY['social']!.flow, film: true }
  assert.deepEqual(clean(JSON.parse(JSON.stringify({ ...p, flow }))).flow, flow)
  assert.equal(clean({ ...p, flow: { views: 7, sizes: null } }).flow, undefined)
  const odd = clean({ ...p, flow: { views: ['now', '<b>', 'now', 'from the moon'], sizes: ['own', 'huge'], lights: [], looks: 'some', format: 'exe', turning: 'yes' } }).flow!
  assert.deepEqual(odd, { views: ['now'], lights: ['now'], looks: 'now', sizes: ['own', 'huge'], clear: false, format: 'jpeg', turning: false, film: false })
  // Sizes that nobody knows give no pictures
  assert.equal(plan(p, odd, boxes, whole, lights(p)).length, 1)
  assert.equal(countOf(p, odd, 1), 1)
})

test('a ready set is recognised whatever the order of what is in it', () => {
  const { flow } = READY['shop']!
  assert.ok(sameFlow(flow, { ...flow, views: [...flow.views].reverse() }))
  assert.ok(!sameFlow(flow, { ...flow, film: true }))
})
