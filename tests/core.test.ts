import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { around, tilts } from '../src/core/around.ts'
import { eyeFor, fieldOfView, focusAt, focusDistance, frame, lookAt, orbit, pan, project, rayAt, sharpRange, standBack, withLens, zoom } from '../src/core/camera.ts'
import { hex, linear, parseColor } from '../src/core/color.ts'
import { canTouch, decalFrame, makeDecal } from '../src/core/decal.ts'
import type { Place, Surfaces } from '../src/core/decal.ts'
import { apartDirections, cameraAt, filmCamera, frameCount, partsAt, progress } from '../src/core/film.ts'
import { FINISHES, PRESETS, cleanMaterial, preset } from '../src/core/materials.ts'
import { isDrawn, makeTile } from '../src/core/finish.ts'
import { History } from '../src/core/history.ts'
import { studio, forRenderer, fromPicture, lampFor, newLamp, paintLight, paintedLight, toDirection, toPicture } from '../src/core/light.ts'
import { add, cross, distance, dot, identity, invert, length, middle, multiply, normalize, rotation, scale, sub, transform, transformBox, translation } from '../src/core/math.ts'
import type { Box } from '../src/core/math.ts'
import { pick } from '../src/core/pick.ts'
import { CAMERAS, PERFECT, bent, cleanOptics, glassOf, sameOptics, styleOf, unbent } from '../src/core/optics.ts'
import { SIDES, newProject, sizeWith, whereverTheCameraIs } from '../src/core/project.ts'
import { SCANNED } from '../src/core/scanned.ts'
import { SCANS, SCAN_PICTURES, WEAR, hasHeights } from '../src/core/scans.ts'
import { lightBehind } from '../src/core/tone.ts'
import type { Camera, Film, Mat4, Move, Vec3 } from '../src/core/types.ts'

const near = (a: number, b: number, by = 1e-6, what = ''): void => assert.ok(Math.abs(a - b) <= by, `${what} ${a} is not ${b}`)
const same = (a: Vec3, b: Vec3, by = 1e-6): void => a.forEach((x, i) => near(x, b[i]!, by, `[${a}] and [${b}]:`))
const camera: Camera = { position: [100, 80, 400], target: [10, 5, 0], lens: 85, fstop: 0, focus: null }

/** A flat square of size 2s that faces +Z, cut into n x n fields. */
function square(s: number, n = 1, bend = (_x: number, _y: number): number => 0) {
  const positions: number[] = []
  const normals: number[] = []
  const indices: number[] = []
  for (let y = 0; y <= n; y++)
    for (let x = 0; x <= n; x++) {
      const px = -s + (2 * s * x) / n
      const py = -s + (2 * s * y) / n
      positions.push(px, py, bend(px, py))
      normals.push(0, 0, 1)
      if (x < n && y < n) {
        const a = y * (n + 1) + x
        indices.push(a, a + 1, a + n + 2, a, a + n + 2, a + n + 1)
      }
    }
  return { positions: Float32Array.from(positions), normals: Float32Array.from(normals), indices: Uint32Array.from(indices) }
}

test('a matrix and its inverse cancel out', () => {
  const m = multiply(translation([5, -3, 2]), rotation([1, 2, 3], 40, [7, 0, 1]))
  same(transform(multiply(invert(m), m), [3, 4, 5]), [3, 4, 5], 1e-9)
})

test('a spin leaves its pivot where it is', () => {
  same(transform(rotation([0, 1, 0], 77, [4, 5, 6]), [4, 5, 6]), [4, 5, 6], 1e-9)
  same(transform(rotation([0, 1, 0], 90), [0, 0, 1]), [1, 0, 0], 1e-9)
})

test('the middle of the picture is the point the camera looks at', () => {
  const p = project(camera, camera.target, 1.5)!
  near(p.x, 0.5)
  near(p.y, 0.5)
})

test('a ray through a point of the picture meets the point that is shown there', () => {
  for (const at of [[60, 40, 30], [-40, 90, -70], [10, -60, 5]] as Vec3[]) {
    const p = project(camera, at, 1.5)!
    const r = rayAt(camera, p.x, p.y, 1.5)
    const along = dot(sub(at, r.from), r.direction)
    near(distance(add(r.from, scale(r.direction, along)), at), 0, 1e-6)
  }
})

test('with upright lines a wall stays vertical, the target stays in the middle, and a click meets what is shown', () => {
  for (const height of [900, 250, -20, -350]) {
    const c: Camera = { ...camera, position: [250, height, 600], upright: true }
    const middleOf = project(c, c.target, 1.5)!
    near(middleOf.x, 0.5)
    near(middleOf.y, 0.5)
    for (const [x, z] of [[60, 40], [-80, -30]] as const) near(project(c, [x, -50, z], 1.5)!.x, project(c, [x, 120, z], 1.5)!.x, height > 700 ? 1 : 1e-9)
    for (const at of [[60, 40, 30], [-40, 90, -70]] as Vec3[]) {
      const p = project(c, at, 1.5)!
      const r = rayAt(c, p.x, p.y, 1.5)
      near(distance(add(r.from, scale(r.direction, dot(sub(at, r.from), r.direction))), at), 0, 1e-6)
    }
    // Sliding, framing and focusing know of it
    near(project(pan(c, 0, 0.5, 1.5), c.target, 1.5)!.y, 1, 1e-6)
    near(focusDistance(focusAt(c, 432)), 432, 1e-6)
    const box: Box = { min: [-100, 0, -40], max: [100, 150, 40] }
    const f = frame(c, box, 1.5, 1)
    const seen = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => project(f, [i & 1 ? 100 : -100, i & 2 ? 150 : 0, i & 4 ? 40 : -40], 1.5)!)
    near(Math.max(...seen.flatMap((p) => [Math.abs(p.x - 0.5), Math.abs(p.y - 0.5)])), 0.5, 1e-6, `from ${height}:`)
  }
  // Without the word nothing changes, and parallel lines are upright by themselves
  assert.deepEqual(rayAt({ ...camera, parallel: true, upright: true }, 0.2, 0.7, 1.5), rayAt({ ...camera, parallel: true }, 0.2, 0.7, 1.5))
})

test('nothing behind the camera is in the picture', () => assert.equal(project(camera, [190, 155, 800], 1.5), null))

test('a framed product is whole in the picture and fills most of it', () => {
  const box: Box = { min: [-100, 0, -40], max: [100, 150, 40] }
  for (const aspect of [1.5, 1, 0.5625]) {
    const c = frame(camera, box, aspect)
    let most = 0
    for (let i = 0; i < 8; i++) {
      const p = project(c, [i & 1 ? 100 : -100, i & 2 ? 150 : 0, i & 4 ? 40 : -40], aspect)!
      for (const v of [p.x, p.y]) {
        assert.ok(v > 0 && v < 1, `${aspect}: ${v}`)
        most = Math.max(most, Math.abs(v - 0.5) * 2)
      }
    }
    assert.ok(most > 0.8, `${aspect}: only ${most} filled`)
  }
})

test('another lens keeps the product as large, from further away', () => {
  const c = withLens(camera, 170, true)
  near(length(sub(c.position, c.target)) / length(sub(camera.position, camera.target)), 2)
  const size = (x: Camera): number => project(x, add(x.target, [0, 10, 0]), 1.5)!.y - 0.5
  near(size(c) / size(camera), 1, 0.02)
})

test('the angle of a 50 mm lens on a 36 x 24 mm picture', () => near(fieldOfView(50, 1.5), 26.99, 0.01))

test('moving around keeps the distance, and never goes over the top', () => {
  const c = orbit(camera, 50, 400)
  near(length(sub(c.position, c.target)), length(sub(camera.position, camera.target)), 1e-6)
  assert.ok(c.position[1] > c.target[1])
  const z = zoom(camera, 1e-9, 20, 5000)
  near(length(sub(z.position, z.target)), 20, 1e-6)
})

test('sliding the camera by half a picture moves the target to its edge', () => {
  const c = pan(camera, 0, 0.5, 1.5)
  near(project(c, camera.target, 1.5)!.y, 1, 1e-6)
})

test('what is sharp lies around the focus, and a small opening keeps more of it sharp', () => {
  const at: Vec3 = [30, 20, 60]
  const open = { ...camera, fstop: 2.8, focus: at }
  const r = sharpRange(open)
  const d = focusDistance(open)
  assert.ok(r.near < d && r.far > d)
  const small = sharpRange({ ...open, fstop: 16 })
  assert.ok(small.far - small.near > 4 * (r.far - r.near))
  assert.deepEqual(sharpRange(camera), { near: 0, far: Infinity })
})

test('colours survive the way to linear light and back', () => {
  for (const c of ['#000000', '#ffffff', '#c9c8c5', '#4d86bd', '#010203']) assert.equal(hex(linear(c)), c)
  assert.equal(parseColor('F2C230'), '#f2c230')
  assert.equal(parseColor('#fc3'), '#ffcc33')
  assert.equal(parseColor('nice'), null)
})

test('a lamp hangs where its reflection meets the eye', () => {
  const eye: Vec3 = [120, 200, 500]
  const spot: Vec3 = [10, 30, 5]
  const normal = normalize([0.3, 0.5, 1])
  const a = lampFor(eye, spot, normal)
  const lamp = toDirection(a.turn, a.height)
  const back = normalize(sub(eye, spot))
  // The surface's direction lies halfway between the eye and the lamp
  same(normalize(add(back, lamp)), normal, 1e-9)
  // The side the normal points to doesn't matter
  const b = lampFor(eye, spot, scale(normal, -1))
  near(a.turn, b.turn)
  near(a.height, b.height)
})

test('the light on the screen is remembered, and not the large one of a saved picture', () => {
  const light = studio('daylight').make()
  const small = paintedLight(light, 64, 32)
  assert.equal(paintedLight({ ...light, exposure: 2 }, 64, 32), small)
  const large = paintedLight(light, 2048, 1024)
  assert.equal(large.width, 2048)
  assert.equal(paintedLight(light, 64, 32), small)
})

test('the light picture is brightest where a lamp hangs', () => {
  const light = { ...studio('daylight').make(), lamps: [{ ...newLamp({ turn: 60, height: 25 }), width: 10, tall: 10 }], ambient: 0.1 }
  const p = paintLight(light, 360, 180)
  const most = p.data.reduce((a, b) => Math.max(a, b))
  const bright = [...Array(p.width * p.height).keys()].filter((i) => p.data[i * 4]! > most * 0.9)
  const mean = (f: (i: number) => number): number => bright.reduce((n, i) => n + f(i), 0) / bright.length
  const at = toPicture(60, 25)
  near(mean((i) => (i % p.width) + 0.5) / p.width, at.x, 0.004)
  near(mean((i) => Math.floor(i / p.width) + 0.5) / p.height, at.y, 0.004)
  const back = fromPicture(at.x, at.y)
  near(back.turn, 60)
  near(back.height, 25)
})

test('the renderer finds a lamp in the direction where it hangs', () => {
  for (const [turn, height] of [[0, 0], [90, 10], [-90, 40], [180, -20], [37, 60]] as const) {
    const light = { ...studio('daylight').make(), lamps: [{ ...newLamp({ turn, height }), width: 8, tall: 8 }], ambient: 0.01 }
    const p = forRenderer(paintLight(light, 360, 180))
    const [x, y, z] = toDirection(turn, height)
    // How the renderer finds the place of a direction, in envMapSampling of its shaders
    const u = Math.atan2(z, x) / (2 * Math.PI) + 0.5
    const v = Math.acos(y) / Math.PI
    const i = (Math.min(179, Math.floor(v * 180)) * 360 + (Math.floor(u * 360) % 360)) * 4
    assert.ok(p.data[i]! > 1, `a lamp at ${turn}, ${height}`)
  }
})

test('a light picture from a file keeps its size and turns with the slider', () => {
  const under = { width: 8, height: 4, data: new Float32Array(8 * 4 * 4) }
  for (let y = 0; y < 4; y++) under.data[(y * 8 + 2) * 4] = 1
  const light = { ...studio('daylight').make(), lamps: [], ambient: 0 }
  const column = (turn: number): number => {
    const p = paintLight({ ...light, turn }, 8, 4, under)
    return [...Array(8).keys()].find((x) => p.data[(8 + x) * 4]! > 0.5)!
  }
  // Who stands in the light and looks at the camera has on the left what the camera has on the right
  assert.equal(column(0), 5)
  assert.equal(column(90), 7)
  assert.equal(column(-90), 3)
})

test('undo goes back one step, and one dragged slider is one step', () => {
  const h = new History(0)
  h.push(1)
  h.push(2, 'slider')
  h.push(3, 'slider')
  h.push(4, 'slider')
  h.rest()
  h.push(5, 'slider')
  assert.equal(h.undo(), 4)
  assert.equal(h.undo(), 1)
  assert.equal(h.redo(), 4)
  h.push(9)
  assert.equal(h.canRedo, false)
  assert.equal(h.undo(), 4)
  assert.equal(h.undo(), 1)
  assert.equal(h.undo(), 0)
  assert.equal(h.canUndo, false)
  assert.equal(h.undo(), 0)
})

test('undo leaves the camera where it is, unless the step moved it', () => {
  const h = new History(newProject(), 200, whereverTheCameraIs)
  const place = (): Vec3 => h.current.camera.position
  const walk = (x: number): void => h.replace({ ...h.current, camera: { ...h.current.camera, position: [x, 100, 400] } })
  h.push({ ...h.current, name: 'Radio' })
  walk(1)
  assert.notEqual(h.undo().name, 'Radio')
  assert.equal(place()[0], 1)
  assert.equal(h.redo().name, 'Radio')
  assert.equal(place()[0], 1)
  // The lens, the blur and the sharp spot are steps, and going around the product afterwards is kept
  for (const change of [{ lens: 135 }, { fstop: 1.4 }, { focus: [1, 2, 3] as Vec3 }]) {
    const before = h.current.camera
    h.push({ ...h.current, camera: { ...before, ...change } })
    walk(place()[0] + 10)
    const [x] = place()
    assert.deepEqual({ ...h.undo().camera, position: 0 }, { ...before, position: 0 })
    assert.equal(place()[0], x)
    assert.deepEqual({ ...h.redo().camera, position: 0 }, { ...before, ...change, position: 0 })
    assert.equal(place()[0], x)
  }
  // Another view is a step that moves the camera, and undo goes back to where it was
  const [x] = place()
  h.push({ ...h.current, camera: { ...h.current.camera, position: [0, 900, 0] } })
  walk(77)
  assert.equal(h.undo().camera.position[0], x)
  // One dragged slider is one step, and it goes back to where the slider was
  h.push({ ...h.current, name: 'A' }, 'slider')
  h.push({ ...h.current, name: 'B' }, 'slider')
  assert.equal(h.undo().name, 'Radio')
  assert.equal(h.redo().name, 'B')
})

test('history forgets the oldest steps first', () => {
  const h = new History(0, 3)
  for (let i = 1; i < 10; i++) h.push(i)
  while (h.canUndo) h.undo()
  assert.equal(h.current, 6)
})

const film: Film = { seconds: 4, fps: 30, turns: 1, apart: 0, moves: [] }

test('a turntable comes back to where it began, one frame after its end', () => {
  assert.equal(frameCount(film), 120)
  const c = cameraAt(camera, film, 4, [0, 0, 0])
  same(c.position, camera.position, 1e-9)
  const half = cameraAt(camera, film, 2, [0, 0, 0])
  same(half.position, [-100, 80, -400], 1e-9)
  assert.equal(cameraAt(camera, { ...film, turns: 0 }, 1, [0, 0, 0]), camera)
})

test('a move begins and ends when it should, and can go back', () => {
  const m: Move = { id: 'm', name: '', parts: ['a'], kind: 'slide', axis: [0, 1, 0], amount: 50, pivot: null, from: 1, to: 2, back: false }
  assert.equal(progress(m, 0.5), 0)
  near(progress(m, 1.5), 0.5)
  assert.equal(progress(m, 3), 1)
  // There and back again takes the same time as the way there alone
  near(progress({ ...m, back: true }, 1.25), 0.5)
  assert.equal(progress({ ...m, back: true }, 1.5), 1)
  near(progress({ ...m, back: true }, 1.75), 0.5)
  assert.equal(progress({ ...m, back: true }, 3), 0)
  const boxes = new Map([['a', { min: [0, 0, 0], max: [1, 1, 1] } as Box]])
  same(transform(partsAt({ ...film, moves: [m] }, 3, boxes).get('a')!, [0, 0, 0]), [0, 50, 0])
  const spin: Move = { ...m, kind: 'spin', amount: 180 }
  same(transform(partsAt({ ...film, moves: [spin] }, 3, boxes).get('a')!, [0, 0, 0]), [1, 0, 1], 1e-9)
})

test('a product without any thickness can come apart too', () => {
  const flat = new Map([['a', { min: [0, 0, 0], max: [0, 0, 0] } as Box]])
  assert.deepEqual(apartDirections(flat).get('a'), [0, 0, 0])
  const sheets = new Map([['a', { min: [0, 0, 0], max: [9, 9, 0] } as Box], ['b', { min: [0, 0, 0], max: [9, 9, 0] } as Box]])
  for (const way of apartDirections(sheets).values()) for (const x of way) assert.ok(Number.isFinite(x))
})

test('a product comes apart along its own stack and closes again', () => {
  const layer = (z: number): Box => ({ min: [-50, -50, z], max: [50, 50, z + 4] })
  const boxes = new Map([['back', layer(-20)], ['middle', layer(-2)], ['front', layer(16)]])
  const d = apartDirections(boxes)
  assert.ok(d.get('front')![2] > 0 && d.get('back')![2] < 0)
  assert.deepEqual(d.get('middle'), [0, 0, 0])
  const f = { ...film, turns: 0, apart: 1 }
  assert.equal(partsAt(f, 0, boxes).size, 0)
  assert.ok(partsAt(f, 2, boxes).get('front')![14]! > 10)
  assert.ok(Math.abs(partsAt(f, 3.9999, boxes).get('front')?.[14] ?? 0) < 0.01)
})

test('parts that lie behind one another keep their order, and parts side by side stay together', () => {
  const at = (x: number, z: number): Box => ({ min: [x, 0, z], max: [x + 5, 5, z + 1] })
  const boxes = new Map([['base', { min: [-60, -30, -20], max: [60, 30, 20] } as Box], ['plate', at(0, 21)], ['ring', at(0, 25)], ['button 1', at(10, 30)], ['button 2', at(20, 30.2)], ['screw', at(0, -22)]])
  const d = apartDirections(boxes)
  const z = (id: string): number => d.get(id)![2]
  assert.ok(0 < z('plate') && z('plate') < z('ring') && z('ring') < z('button 1'))
  assert.equal(z('button 1'), z('button 2'))
  assert.ok(z('screw') < 0)
})

test('the camera goes back when the product comes apart, and everything stays in the picture', () => {
  const boxes = new Map([['base', { min: [-60, 0, -20], max: [60, 60, 20] } as Box], ['lid', { min: [-60, 60, -20], max: [60, 64, 20] } as Box], ['foot', { min: [-50, -4, -10], max: [-40, 0, 10] } as Box]])
  const f = { ...film, apart: 1.5 }
  const c = frame({ ...camera, position: [200, 100, 400], target: [0, 0, 0] }, { min: [-60, -4, -20], max: [60, 64, 20] }, 1.5)
  assert.deepEqual(filmCamera(c, f, 0, boxes, 1.5), cameraAt(c, f, 0, [0, 30, 0]))
  for (const time of [1, 2, 3]) {
    const now = filmCamera(c, f, time, boxes, 1.5)
    const moved = partsAt(f, time, boxes)
    for (const [id, b] of boxes) {
      const w = transformBox(moved.get(id) ?? identity(), b)
      for (let i = 0; i < 8; i++) {
        const p = project(now, [i & 1 ? w.max[0] : w.min[0], i & 2 ? w.max[1] : w.min[1], i & 4 ? w.max[2] : w.min[2]], 1.5)!
        assert.ok(p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1, `${id} at ${time} s: ${p.x}, ${p.y}`)
      }
    }
  }
})

test('every material of the library is complete and has its own name', () => {
  assert.equal(new Set(PRESETS.map((p) => p.id)).size, PRESETS.length)
  assert.equal(new Set(PRESETS.map((p) => p.name)).size, PRESETS.length)
  for (const p of PRESETS) {
    const m = cleanMaterial(p)
    for (const [key, value] of Object.entries(p)) assert.deepEqual((m as unknown as Record<string, unknown>)[key], value, `${p.id} ${key}`)
  }
})

test('a broken material from a file becomes a sound one', () => {
  const m = cleanMaterial({ name: 'X', rough: 7, metal: -1, color: 'red', ior: NaN, finish: 'fur', clear: '1', coat: 0.5 })
  assert.equal(m.rough, 1)
  assert.equal(m.metal, 0)
  assert.equal(m.color, '#c8c8c8')
  assert.equal(m.ior, 1.5)
  assert.equal(m.finish, 'none')
  assert.equal(m.clear, 0)
  assert.equal(m.coat, 0.5)
  assert.ok(cleanMaterial(null).id)
  assert.throws(() => preset('nothing'))
})

test('each pattern repeats without a seam, sideways and upwards', () => {
  for (const finish of FINISHES) {
    if (!isDrawn(finish)) continue
    const t = makeTile(finish)
    // The step across the edge of the tile is no larger than the steps inside it
    const at = (x: number, y: number, k: number): number => t.normal[(y * t.size + x) * 4 + k]!
    const step = (a: number, b: number): number => {
      let sum = 0
      for (let i = 0; i < t.size; i++) for (let k = 0; k < 2; k++) sum += Math.abs(at(a, i, k) - at(b, i, k))
      return sum / t.size
    }
    const upwards = (a: number, b: number): number => {
      let sum = 0
      for (let i = 0; i < t.size; i++) for (let k = 0; k < 2; k++) sum += Math.abs(at(i, a, k) - at(i, b, k))
      return sum / t.size
    }
    const inside = [...Array(t.size - 1).keys()].map((x) => step(x, x + 1))
    assert.ok(step(t.size - 1, 0) <= Math.max(...inside) * 1.1, `${finish}: ${step(t.size - 1, 0)} at the edge, at most ${Math.max(...inside)} inside`)
    const above = [...Array(t.size - 1).keys()].map((y) => upwards(y, y + 1))
    assert.ok(upwards(t.size - 1, 0) <= Math.max(...above) * 1.1, `${finish}: ${upwards(t.size - 1, 0)} at the top edge, at most ${Math.max(...above)} inside`)
  }
})

test('a label on a flat part has its own size and the whole picture', () => {
  const f = decalFrame([0, 0, 1], 0)
  same(f.right, [1, 0, 0])
  same(f.up, [0, 1, 0])
  const d = makeDecal(square(50, 7), identity(), [5, -3, 0], f, 30, 12, 0.02)
  const xs = [...d.positions].filter((_, i) => i % 3 === 0)
  const ys = [...d.positions].filter((_, i) => i % 3 === 1)
  near(Math.min(...xs), -10, 1e-4)
  near(Math.max(...xs), 20, 1e-4)
  near(Math.min(...ys), -9, 1e-4)
  near(Math.max(...ys), 3, 1e-4)
  near(Math.max(...d.uvs), 1, 1e-5)
  near(Math.min(...d.uvs), 0, 1e-5)
  near(d.positions[2]!, 0.02, 1e-6)
  // Nothing is missing and nothing is there twice
  let area = 0
  for (let t = 0; t < d.indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => [...d.positions.subarray(d.indices[t + k]! * 3, d.indices[t + k]! * 3 + 3)] as Vec3) as [Vec3, Vec3, Vec3]
    area += length(cross(sub(b, a), sub(c, a))) / 2
  }
  near(area, 360, 0.01)
})

test('a label turns with its angle, and keeps off the back of a part', () => {
  const f = decalFrame([0, 0, 1], 90)
  same(f.right, [0, 1, 0], 1e-9)
  const back = square(50)
  back.indices.reverse()
  back.normals.forEach((_, i) => (back.normals[i] = i % 3 === 2 ? -1 : 0))
  assert.equal(makeDecal(back, identity(), [0, 0, 0], decalFrame([0, 0, 1], 0), 30, 12, 0.02).indices.length, 0)
})

test('labels that cover the same spot of a bottle are known to touch, also when they face away from each other', () => {
  // A bottle of 60 mm across. Every point of it is where an angle and a height say
  const around = (angle: number): Vec3 => [Math.sin((angle * Math.PI) / 180), 0, Math.cos((angle * Math.PI) / 180)]
  const bottle = square(1, 72)
  for (let v = 0; v < bottle.positions.length; v += 3) {
    const n = around(bottle.positions[v]! * 180)
    bottle.positions.set([n[0] * 30, bottle.positions[v + 1]! * 100, n[2] * 30], v)
    bottle.normals.set(n, v)
  }
  const put = (angle: number, y: number, [width, height]: readonly [number, number]): Place => ({ at: add(scale(around(angle), 30), [0, y, 0]), normal: around(angle), width, height })
  const cut = (shape: Surfaces, p: Place): Surfaces => makeDecal(shape, identity(), p.at, decalFrame(p.normal, 0), p.width, p.height, 0)
  let [met, apart] = [0, 0]
  for (const size of [[60, 20], [40, 60], [20, 10], [90, 90]] as const) {
    const first = put(0, -70, size)
    const label = cut(bottle, first)
    for (const other of [[60, 20], [15, 40], [90, 30]] as const)
      for (let angle = 0; angle <= 180; angle += 10)
        for (const y of [0, 25, 60, 150]) {
          const second = put(angle, y - 70, other)
          // What is left of the first label within the second one is what both of them cover
          const both = cut(label, second).indices.length > 0
          if (both) met++
          else if (!canTouch(first, second)) apart++
          if (both) assert.ok(canTouch(first, second) && canTouch(second, first), `${size} and ${other} at ${angle}°, ${y} mm higher`)
        }
  }
  assert.ok(met > 100 && apart > 100, `${met} pairs met, and ${apart} were known not to`)
  // The two that were found to fight for the same place, and one on the front with one on the back
  assert.ok(cut(cut(bottle, put(0, 0, [60, 20])), put(100, 0, [60, 20])).indices.length > 0)
  assert.ok(canTouch(put(0, 0, [60, 20]), put(100, 0, [60, 20])))
  assert.ok(!canTouch(put(0, 0, [60, 20]), put(180, 0, [60, 20])))
  // A surface that both only just hold on to
  const [left, right] = [-1, 1].map((x): Place => ({ at: [0, 0, 0], normal: [x * Math.sqrt(0.9975), 0, 0.05], width: 30, height: 12 })) as [Place, Place]
  assert.ok(cut(cut(square(50), left), right).indices.length > 0)
  assert.ok(canTouch(left, right))
})

test('a label is as large in a file that counts in metres, turns and stretches its parts', () => {
  const small = square(0.05, 7)
  const place = multiply(translation([200, 0, 0]), multiply(rotation([0, 1, 0], 90), [1000, 0, 0, 0, 0, 1000, 0, 0, 0, 0, 1000, 0, 0, 0, 0, 1]))
  const at = transform(place, [0, 0, 0])
  same(at, [200, 0, 0], 1e-9)
  const d = makeDecal(small, place, at, decalFrame([1, 0, 0], 0), 30, 12, 0.02)
  const reach = (axis: number): number[] => {
    const all = [...d.positions].filter((_, i) => i % 3 === axis)
    return [Math.min(...all), Math.max(...all)]
  }
  for (const [axis, lo, hi] of [[0, 200.02, 200.02], [1, -6, 6], [2, -15, 15]] as const) {
    near(reach(axis)[0]!, lo, 1e-3, `axis ${axis}`)
    near(reach(axis)[1]!, hi, 1e-3, `axis ${axis}`)
  }
  same([...d.normals.subarray(0, 3)] as Vec3, [1, 0, 0], 1e-6)
})

test('a label on a mirrored part faces the same way as its surface', () => {
  const mirror: Mat4 = [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  for (const matrix of [identity(), mirror]) {
    const d = makeDecal(square(50, 7), matrix, [5, -3, 0], decalFrame([0, 0, 1], 0), 30, 12, 0.02)
    assert.ok(d.indices.length > 0)
    for (let t = 0; t < d.indices.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => [...d.positions.subarray(d.indices[t + k]! * 3, d.indices[t + k]! * 3 + 3)] as Vec3) as [Vec3, Vec3, Vec3]
      assert.ok(cross(sub(b, a), sub(c, a))[2] >= 0, 'a triangle shows its back')
      assert.ok(d.normals[d.indices[t]! * 3 + 2]! > 0.99)
    }
  }
})

test('a click on a stretched part finds the direction that the surface really faces', () => {
  // A slope of 45 degrees that is stretched to three times its width gets flatter
  const s = square(50, 1, (x) => -x)
  s.normals.forEach((_, i) => (s.normals[i] = i % 3 === 1 ? 0 : Math.SQRT1_2))
  const wide = [3, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] as Parameters<typeof transform>[0]
  const hit = pick({ from: [10, 5, 300], direction: [0, 0, -1] }, [{ id: 'slope', matrix: wide, box: { min: [-50, -50, -50], max: [50, 50, 50] }, ...s }])!
  same(hit.normal, normalize([1, 0, 3]), 1e-6)
})

test('a click meets the nearest part and says where', () => {
  const s = square(50, 4)
  const box: Box = { min: [-50, -50, 0], max: [50, 50, 0] }
  const targets = [
    { id: 'far', matrix: translation([0, 0, -30]), box, ...s },
    { id: 'near', matrix: multiply(translation([0, 0, 10]), rotation([0, 1, 0], 0)), box, ...s },
  ]
  const hit = pick({ from: [7, 8, 200], direction: [0, 0, -1] }, targets)!
  assert.equal(hit.id, 'near')
  same(hit.point, [7, 8, 10], 1e-4)
  same(hit.localPoint, [7, 8, 0], 1e-4)
  assert.equal(pick({ from: [70, 8, 200], direction: [0, 0, -1] }, targets), null)
  assert.equal(pick({ from: [7, 8, 200], direction: [0, 0, 1] }, targets), null)
  assert.deepEqual(transformBox(identity(), box), box)
  same(middle(box), [0, 0, 0])
})

test('a brighter backdrop colour needs brighter light behind it, in every tone', () => {
  for (const tone of ['film', 'true', 'soft'] as const) {
    const [r, g, b] = lightBehind(tone, linear('#d08040'), 1)
    assert.ok(r > g && g > b && b > 0, tone)
    const half = lightBehind(tone, linear('#d08040'), 2)
    near(half[0], r / 2, 1e-6)
  }
})

const corners = (b: Box): Vec3[] => Array.from({ length: 8 }, (_, i) => [i & 1 ? b.max[0] : b.min[0], i & 2 ? b.max[1] : b.min[1], i & 4 ? b.max[2] : b.min[2]])

test('a product that visitors turn is whole in every picture, as large as it can be', () => {
  // Long and flat, so from the side it needs much more room than from the front
  const long: Box = { min: [-20, 0, -150], max: [20, 40, 150] }
  const c = frame({ ...camera, position: [0, 60, 900], target: [0, 20, 0] }, long, 1.5)
  const views = around(c, [long], 1.5, { steps: 24, rows: 3 })
  assert.equal(views.length, 72)
  let widest = 0
  for (const { camera: v } of views)
    for (const at of corners(long)) {
      const p = project(v, at, 1.5)!
      assert.ok(p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1, `${p.x}, ${p.y}`)
      widest = Math.max(widest, Math.abs(p.x - 0.5), Math.abs(p.y - 0.5))
    }
  assert.ok(widest > 0.45, `the product is small: ${widest}`)
  // All from the same distance, or the product would grow and shrink while it turns
  const far = views.map((v) => distance(v.camera.position, v.camera.target))
  for (const d of far) near(d, far[0]!, 1e-6)
})

test('a product that is cut off on purpose stays as close as it is', () => {
  const b: Box = { min: [-100, -100, -100], max: [100, 100, 100] }
  const c: Camera = { ...camera, position: [0, 0, 250], target: [0, 0, 0] }
  for (const v of around(c, [b], 1.5, { steps: 8, rows: 1 })) near(distance(v.camera.position, v.camera.target), 250, 1e-6)
})

test('a product seen from above is whole in every picture', () => {
  const long: Box = { min: [-150, 0, -20], max: [150, 40, 20] }
  const c = frame({ ...camera, position: [0, 900, 0.09], target: [0, 20, 0] }, long, 1.5)
  const views = around(c, [long], 1.5, { steps: 12, rows: 3 })
  assert.equal(views.length, 12)
  for (const { camera: v } of views)
    for (const at of corners(long)) {
      const p = project(v, at, 1.5)!
      assert.ok(p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1, `${p.x}, ${p.y}`)
    }
})

test('a part that only another look shows is in the picture too', () => {
  const low: Box = { min: [-60, 0, -20], max: [60, 40, 20] }
  const antenna: Box = { min: [50, 40, 0], max: [52, 200, 2] }
  const c = frame({ ...camera, position: [0, 20, 900], target: [0, 20, 0] }, low, 1.5)
  for (const { camera: v } of around(c, [low, antenna], 1.5, { steps: 12, rows: 1 }, [low]))
    for (const at of [...corners(low), ...corners(antenna)]) {
      const p = project(v, at, 1.5)!
      assert.ok(p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1, `${p.x}, ${p.y}`)
    }
})

test('the first picture of a turn is the one on the screen, and each next one stands further to the right', () => {
  const b: Box = { min: [-10, -10, -10], max: [10, 10, 10] }
  const c: Camera = { ...camera, position: [0, 0, 600], target: [0, 0, 0] }
  const [first, second, ...more] = around(c, [b], 1.5, { steps: 4, rows: 1 })
  same(first!.camera.position, c.position)
  assert.equal(first!.turned, 0)
  same(second!.camera.position, [600, 0, 0], 1e-6)
  assert.deepEqual([second!.turned, ...more.map((v) => v.turned)], [90, 180, 270])
})

test('higher rows go up in equal steps and never over the top', () => {
  assert.deepEqual(tilts({ ...camera, position: [0, 0, 100], target: [0, 0, 0] }, 3), [0, 22, 44])
  const high = tilts({ ...camera, position: [0, 100, 100], target: [0, 0, 0] }, 3)
  near(45 + high[2]!, 80, 1e-9)
  // From the top there is no higher, and the same pictures three times help nobody
  assert.deepEqual(tilts({ ...camera, position: [0, 100, 0], target: [0, 0, 0] }, 3), [0])
  const b: Box = { min: [-10, -10, -10], max: [10, 10, 10] }
  const up = around({ ...camera, position: [0, 0, 600], target: [0, 0, 0] }, [b], 1.5, { steps: 4, rows: 2 })
  assert.ok(up[4]!.camera.position[1] > 200 && up[4]!.camera.position[2] > 500, String(up[4]!.camera.position))
})

test('a camera with parallel lines has all of the product before it, wherever it looks', () => {
  const box: Box = { min: [-100, 0, -40], max: [100, 120, 40] }
  const start: Camera = { ...frame({ ...camera, parallel: true }, box, 1.5), parallel: true }
  const places = [start, orbit(pan(zoom(start, 2.5, 1, 1e6), -1.2, 0, 1.5), 90, 0), orbit(pan(start, 3, -2, 1.5), -120, 40), zoom(start, 0.01, 1, 1e6), { ...start, position: add(start.position, scale(sub(start.position, start.target), 5)), target: add(start.target, scale(sub(start.position, start.target), 5)) }]
  for (const c of places) {
    const ahead = normalize(sub(c.target, c.position))
    const { position, room } = standBack(c, box)
    for (let i = 0; i < 8; i++) {
      const corner: Vec3 = [box[i & 1 ? 'max' : 'min'][0], box[i & 2 ? 'max' : 'min'][1], box[i & 4 ? 'max' : 'min'][2]]
      assert.ok(dot(sub(corner, position), ahead) >= room - 1e-6, `a corner is behind it, by ${dot(sub(corner, position), ahead)}`)
    }
    // Only along its own line, so the picture stays the same
    near(length(cross(sub(position, c.target), ahead)), 0, 1e-6)
  }
})

test('with parallel lines a lamp shines back from a flat side the same way everywhere, and the view keeps its side', () => {
  const c: Camera = { position: [0, 0, 20], target: [0, 0, 0], lens: 85, fstop: 0, focus: null, parallel: true }
  for (const spot of [[0, 0, 30], [50, 0, 30], [-80, 40, 30]] as Vec3[]) {
    const at = lampFor(eyeFor(c, spot), spot, [0, 0, 1])
    near(at.turn, 0)
    near(at.height, 0)
    const next = lookAt(c, spot)
    same(next.target, spot)
    same(sub(next.position, next.target), [0, 0, 20])
  }
  same(eyeFor({ ...c, parallel: false }, [50, 0, 30]), [0, 0, 20])
})

test('a picture keeps its shape between the smallest and the largest size', () => {
  assert.deepEqual(sizeWith(1.5, 1200), { width: 1200, height: 800 })
  assert.deepEqual(sizeWith(16 / 9, 10922), { width: 8192, height: 4608 })
  assert.deepEqual(sizeWith(16 / 9, 8192 * (16 / 9)), { width: 8192, height: 4608 })
  assert.deepEqual(sizeWith(9 / 16, 8192), { width: 4608, height: 8192 })
  assert.deepEqual(sizeWith(16 / 9, 64), { width: 114, height: 64 })
  for (const ratio of [0.001, 1000]) for (const n of Object.values(sizeWith(ratio, 500))) assert.ok(n >= SIDES.least && n <= SIDES.most)
})

test('every photographed material has its pictures and what was measured in them', () => {
  const file = (name: string): boolean => existsSync(new URL(`../public/scans/${name}.webp`, import.meta.url))
  assert.deepEqual(Object.keys(SCANNED).sort(), Object.keys(SCANS).sort())
  assert.ok(file(WEAR.file))
  for (const [id, x] of Object.entries(SCANNED)) {
    for (const k of SCAN_PICTURES) if (k !== 'height' || hasHeights(id)) assert.ok(file(`${id}-${k}`), `${id}-${k}`)
    assert.match(x.color, /^#[0-9a-f]{6}$/)
    assert.ok(x.rough > 0 && x.rough <= x.top && x.top <= 1, `${id}: ${x.rough} of ${x.top}`)
    // Cloth, leather and veneer. More than this is a mistake in the units
    assert.ok(x.deep > 0 && x.deep < 12, `${id} is ${x.deep} mm deep`)
    assert.ok(x.level >= 0.5 && x.level <= 1, `${id}: ${x.level}`)
    assert.ok(PRESETS.some((p) => p.scan === id), `nothing in the library uses ${id}`)
  }
  assert.equal(cleanMaterial({ finish: 'scan', scan: 'moon rock' }).finish, 'none')
  assert.equal(cleanMaterial({ finish: 'scan', scan: 'oak' }).scan, 'oak')
})

test('a lens that bends lines can be calculated back', () => {
  for (const bend of [-0.12, 0, 0.045, 0.12])
    for (const [x, y] of [[0.5, 0.5], [0, 0], [1, 0.2], [0.3, 0.9]] as const) {
      const there = unbent(bend, 1.5, x, y)
      const [u, v] = bent(bend, 1.5, ...there)
      near(u, x, 1e-6)
      near(v, y, 1e-6)
    }
  // The middle stays, and a corner moves by exactly the bend
  assert.deepEqual(unbent(0.1, 1.5, 0.5, 0.5), [0.5, 0.5])
  near(unbent(0.1, 1.5, 1, 1)[0], 1.05)
})

test('two bright backdrops never have the same light, or the picture would not change', () => {
  for (const tone of ['film', 'true', 'soft'] as const) {
    const light = (c: string): string => lightBehind(tone, linear(c), 1).join()
    assert.equal(new Set(['#ffffff', '#fefefe', '#f0f0f0', '#fef2e8'].map(light)).size, 4, tone)
  }
})

test('what a bent lens has no place for stays outside the picture, at a place that is a number', () => {
  for (const bend of [-0.2, -0.12, -0.02, 0.2])
    for (const [x, y] of [[2, 2], [-3, 0.5], [40, -40], [0, 0]] as const) {
      const at = bent(bend, 1.5, x, y)
      assert.ok(at.every((v) => Number.isFinite(v) && Math.abs(v) < 100), `${bend} at ${x}, ${y}: ${at}`)
      if (x !== 0) assert.ok(at.some((v) => v < 0 || v > 1), `${bend} at ${x}, ${y}: ${at} is in the picture`)
    }
})

test('what is clicked with a bent lens is what is drawn there', () => {
  const c: Camera = { ...camera, optics: { ...PERFECT, bend: 0.08 } }
  for (const [x, y] of [[0.1, 0.15], [0.5, 0.5], [0.95, 0.7]] as const) {
    const r = rayAt(c, x, y, 1.5)
    const at = project(c, add(r.from, scale(r.direction, 300)), 1.5)!
    near(at.x, x, 1e-6)
    near(at.y, y, 1e-6)
  }
  assert.notDeepEqual(rayAt(c, 0.1, 0.15, 1.5).direction, rayAt(camera, 0.1, 0.15, 1.5).direction)
})

test('a camera from a file is whole, and a perfect lens leaves nothing in it', () => {
  assert.equal(cleanOptics(undefined), undefined)
  assert.equal(cleanOptics({ ...PERFECT }), undefined)
  const o = cleanOptics({ sensor: 1e9, blades: 6.4, bend: NaN, grain: '1', cat: 0.5 })!
  assert.deepEqual(o, { ...PERFECT, sensor: 5, blades: 6, cat: 0.5 })
  assert.equal(new Set(CAMERAS.map((x) => x.id)).size, CAMERAS.length)
  for (const x of CAMERAS) {
    const all = { ...PERFECT, ...x.optics }
    // What a style asks for is within what a file may hold
    assert.ok(sameOptics(cleanOptics(all) ?? PERFECT, all), x.id)
    assert.equal(styleOf({ ...camera, optics: cleanOptics(all) })?.id, x.id)
  }
  assert.deepEqual(glassOf(camera, 1.5, { x: 1, y: 1 }, true), [])
})

test('a larger sensor blurs more', () => {
  const at = (sensor: number): number => {
    const { near: a, far: b } = sharpRange({ ...camera, fstop: 4, optics: { ...PERFECT, sensor } }) as { near: number; far: number }
    return b - a
  }
  assert.ok(at(1.55) < at(1) && at(1) < at(0.27), `${at(1.55)}, ${at(1)}, ${at(0.27)}`)
})
