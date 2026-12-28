import assert from 'node:assert/strict'
import { test } from 'node:test'
import { focusAt, focusDistance, frame, project, rayAt, sameCamera } from '../src/core/camera.ts'
import { cleanProject } from '../src/core/clean.ts'
import { NEUTRAL, STYLES, applyGrade, curveAt, curveTable, gradeColor, histogram, mixing, shade } from '../src/core/grade.ts'
import { identity } from '../src/core/math.ts'
import type { Box } from '../src/core/math.ts'
import * as edit from '../src/core/project.ts'
import type { Camera, Grade, Vec3 } from '../src/core/types.ts'
import { viewsOf } from '../src/core/views.ts'

const near = (a: number, b: number, by = 1e-6, what = ''): void => assert.ok(Math.abs(a - b) <= by, `${what} ${a} is not ${b}`)
const camera: Camera = { position: [100, 80, 400], target: [10, 5, 0], lens: 85, fstop: 0, focus: null }
const corners = (b: Box): Vec3[] => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i & 1 ? b.max[0] : b.min[0], i & 2 ? b.max[1] : b.min[1], i & 4 ? b.max[2] : b.min[2]])
/** Every style, and settings that pull as far as they can in all directions. */
const extremes: Grade[] = [
  ...STYLES.map((x) => x.grade),
  ...[-1, 1].flatMap((contrast) => [-1, 1].flatMap((highlights) => [-1, 1].map((shadows) => ({ ...NEUTRAL, contrast, highlights, shadows })))),
]

test('what was brighter in a picture stays brighter, whatever is set', () => {
  for (const g of extremes) {
    let last = -1
    for (let i = 0; i <= 255; i++) {
      const v = curveAt(g, i / 255)
      assert.ok(v >= last - 1e-9 && v >= 0 && v <= 1, `${JSON.stringify(g)}: ${v} after ${last} at ${i}`)
      last = v
    }
  }
})

test('the filter on the screen and the saved picture use the same curve', () => {
  for (const g of extremes) {
    const table = curveTable(g)
    for (let i = 0; i <= 255; i++) {
      // The browser draws straight lines from one number of the table to the next
      const at = (i / 255) * (table.length - 1)
      const from = Math.min(table.length - 2, Math.floor(at))
      const shown = table[from]! + (at - from) * (table[from + 1]! - table[from]!)
      near(shown * 255, curveAt(g, i / 255) * 255, 0.5, `${JSON.stringify(g)} at ${i}:`)
    }
  }
})

test('nothing changes with neutral settings, and black and white has no colour', () => {
  const px = Uint8ClampedArray.from([12, 130, 250, 255, 0, 0, 0, 255, 255, 255, 255, 255, 90, 20, 70, 0])
  const same = px.slice()
  applyGrade(same, 2, 2, NEUTRAL)
  assert.deepEqual(same, px)
  const grey = px.slice()
  applyGrade(grey, 2, 2, STYLES.find((x) => x.id === 'mono')!.grade)
  for (let i = 0; i < grey.length; i += 4) assert.ok(Math.abs(grey[i]! - grey[i + 1]!) <= 1 && Math.abs(grey[i]! - grey[i + 2]!) <= 1)
  assert.equal(grey[15], 0, 'what is see-through stays so')
})

test('warmth makes a grey warmer or cooler, but not brighter or darker', () => {
  for (const warmth of [-1, -0.4, 0.5, 1]) {
    const m = mixing({ ...NEUTRAL, warmth })
    const [r, g, b] = [0, 3, 6].map((i) => m[i]! + m[i + 1]! + m[i + 2]!) as [number, number, number]
    near(0.2126 * r + 0.7152 * g + 0.0722 * b, 1, 1e-9)
    assert.ok(warmth > 0 ? r > b : r < b)
  }
})

test('a picture that is graded in strips is the same as one graded whole', () => {
  const g = { ...NEUTRAL, contrast: 0.4, warmth: 0.3, vignette: 0.8 }
  const [w, h] = [16, 12]
  const px = new Uint8ClampedArray(w * h * 4).map((_, i) => (i % 4 === 3 ? 255 : (i * 37) % 256))
  const whole = px.slice()
  applyGrade(whole, w, h, g)
  const strips: number[] = []
  for (let y = 0; y < h; y += 5) {
    const part = px.slice(y * w * 4, Math.min(h, y + 5) * w * 4)
    applyGrade(part, w, h, g, y)
    strips.push(...part)
  }
  assert.deepEqual(strips, [...whole])
  assert.equal(shade(0.8, 0.5, 0.5), 1)
  assert.ok(shade(0.8, 0, 0) < 0.4 && shade(0.8, 0, 0) < shade(0.8, 0, 0.5))
  // The colour around the picture on the screen is the one that its backdrop gets
  const [r, gr, b] = [0xc9, 0xc1, 0xba]
  const one = new Uint8ClampedArray([r, gr, b, 255])
  applyGrade(one, 1, 1, { ...g, vignette: 0 })
  assert.equal(gradeColor('#c9c1ba', g), `#${[...one.slice(0, 3)].map((v) => v.toString(16).padStart(2, '0')).join('')}`)
})

test('the curve of a picture counts what can be seen', () => {
  const px = Uint8ClampedArray.from(Array.from({ length: 400 }, (_, i) => (i < 200 ? [0, 128, 255, 255] : [77, 77, 77, 0])).flat())
  const [r, g, b] = histogram(px)
  assert.deepEqual([r, g, b].map((c) => c.findIndex((v) => v > 0)), [0, 32, 63])
  assert.ok([r, g, b].every((c) => c.filter((v) => v > 0).length === 1))
})

test('with parallel lines a click still meets the point that is shown there', () => {
  const c = { ...camera, parallel: true }
  for (const at of [[60, 40, 30], [-40, 90, -70], [10, -60, 5], [0, 0, 900]] as Vec3[]) {
    const p = project(c, at, 1.5)!
    const { from, direction } = rayAt(c, p.x, p.y, 1.5)
    const along = at.reduce((n, x, i) => n + (x - from[i]!) * direction[i]!, 0)
    assert.ok(along > 0, 'the ray has to begin before the product')
    at.forEach((x, i) => near(from[i]! + along * direction[i]!, x, 1e-6))
  }
  // What the camera looks at has the same size in both ways of seeing
  const beside: Vec3 = [camera.target[0], camera.target[1] + 20, camera.target[2]]
  near(project({ ...c, position: [10, 5, 400] }, beside, 1.5)!.y, project({ ...camera, position: [10, 5, 400] }, beside, 1.5)!.y)
})

test('a new distance moves the sharp spot straight ahead', () => {
  const c = focusAt(camera, 250)
  near(focusDistance(c), 250)
  const p = project(c, c.focus!, 1.5)!
  near(p.x, 0.5)
  near(p.y, 0.5)
})

test('each view shows its side, with all of the product in the picture', () => {
  const names = ['Case', 'Knob', 'Glass']
  const file = { id: 'f1', name: 'radio.step', up: 'z' as const, scale: 1 }
  const p = edit.addFile(edit.newProject(), file, names.map((name) => ({ name, path: [name], shape: 's1', matrix: identity() })), names.map((name, i) => ({ id: `n${i}`, name, part: String(i), children: [] })))
  const id = (name: string): string => Object.values(p.parts).find((x) => x.name === name)!.id
  const whole: Box = { min: [-100, 0, -30], max: [100, 120, 34] }
  // The glass lies on the knob, so one picture is enough for both
  const boxes = new Map<string, Box>([[id('Case'), { min: [-100, 0, -30], max: [100, 120, 30] }], [id('Knob'), { min: [40, 60, 30], max: [80, 100, 34] }], [id('Glass'), { min: [42, 62, 30], max: [78, 98, 33] }]])
  for (const parallel of [false, true])
    for (const aspect of [1.5, 0.6]) {
      const views = viewsOf({ ...p, camera: { ...p.camera, parallel } }, boxes, whole, aspect)
      assert.deepEqual(views.map((v) => v.name), ['Three-quarter', 'Front', 'Left', 'Right', 'Back', 'Top', 'Knob'])
      for (const v of views) {
        const spots = corners(v.name === 'Knob' ? boxes.get(id('Knob'))! : whole).map((x) => project(v.camera, x, aspect)!)
        for (const s of spots) assert.ok(s.x > 0 && s.x < 1 && s.y > 0 && s.y < 1, `${v.name}: a corner is at ${s.x}, ${s.y}`)
        const far = Math.max(...spots.map((s) => Math.max(Math.abs(s.x - 0.5), Math.abs(s.y - 0.5))))
        assert.ok(far > 0.33, `${v.name} is small: ${far}`)
      }
      // The right side of the product is to the right in front, and to the left behind
      const right = (name: string): number => project(views.find((v) => v.name === name)!.camera, [100, 60, 0], aspect)!.x
      assert.ok(right('Front') > 0.6 && right('Back') < 0.4)
      assert.equal(new Set(views.map((v) => v.camera.position.join())).size, views.length)
      assert.ok(views.every((v, i) => views.every((w, k) => sameCamera(v.camera, w.camera) === (i === k))))
    }
  assert.deepEqual(viewsOf(p, new Map(), whole, 1.5), [])
  assert.ok(frame(camera, whole, 1.5))
})

test('a project from before colours, fading backdrops and parallel lines looks as it did', () => {
  const p = JSON.parse(JSON.stringify(edit.newProject())) as Record<string, unknown> & { lights: Record<string, unknown>[]; camera: Record<string, unknown> }
  delete p.grade
  for (const l of p.lights) delete l.fade
  delete p.camera.parallel
  const clean = (x: unknown) => cleanProject(x, () => false, () => false)
  const q = clean(p)
  assert.deepEqual(q.grade, NEUTRAL)
  assert.ok(q.lights.length > 0 && q.lights.every((l) => l.fade === 0), 'the backdrop was even')
  assert.ok(!q.camera.parallel)
  // Numbers that no slider gives come back into their range
  const odd = clean({ ...p, grade: { contrast: 9, warmth: -9, vignette: -1, bloom: 'much' }, lights: p.lights.map((l) => ({ ...l, fade: 7 })) })
  assert.deepEqual(odd.grade, { ...NEUTRAL, contrast: 1, warmth: -1 })
  assert.ok(odd.lights.every((l) => l.fade === 1))
})
