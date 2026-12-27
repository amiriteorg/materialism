import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fieldOfView, focusDistance, frame, orbit, pan, project, rayAt, sharpRange, withLens, zoom } from '../src/core/camera.ts'
import { hex, linear, parseColor } from '../src/core/color.ts'
import { decalFrame, makeDecal } from '../src/core/decal.ts'
import { apartDirections, cameraAt, filmCamera, frameCount, partsAt, progress } from '../src/core/film.ts'
import { FINISHES, PRESETS, cleanMaterial, preset } from '../src/core/materials.ts'
import { makeTile } from '../src/core/finish.ts'
import { History } from '../src/core/history.ts'
import { STUDIOS, fromPicture, lampFor, newLamp, paintLight, toDirection, toPicture } from '../src/core/light.ts'
import { add, cross, distance, dot, identity, invert, length, middle, multiply, normalize, rotation, scale, sub, transform, transformBox, translation } from '../src/core/math.ts'
import type { Box } from '../src/core/math.ts'
import { pick } from '../src/core/pick.ts'
import { lightBehind } from '../src/core/tone.ts'
import type { Camera, Film, Move, Vec3 } from '../src/core/types.ts'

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

test('the light picture is brightest where a lamp hangs', () => {
  const light = { ...STUDIOS[0]!.make(), lamps: [{ ...newLamp({ turn: 60, height: 25 }), width: 10, tall: 10 }], ambient: 0.1 }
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

test('a light picture from a file keeps its size and turns with the slider', () => {
  const under = { width: 8, height: 4, data: new Float32Array(8 * 4 * 4) }
  for (let y = 0; y < 4; y++) under.data[(y * 8 + 2) * 4] = 1
  const light = { ...STUDIOS[0]!.make(), lamps: [], ambient: 0 }
  const column = (turn: number): number => {
    const p = paintLight({ ...light, turn }, 8, 4, under)
    return [...Array(8).keys()].find((x) => p.data[(8 + x) * 4]! > 0.5)!
  }
  assert.equal(column(0), 2)
  assert.equal(column(90), 4)
  assert.equal(column(-90), 0)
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
  assert.equal(progress({ ...m, back: true }, 3), 0)
  const boxes = new Map([['a', { min: [0, 0, 0], max: [1, 1, 1] } as Box]])
  same(transform(partsAt({ ...film, moves: [m] }, 3, boxes).get('a')!, [0, 0, 0]), [0, 50, 0])
  const spin: Move = { ...m, kind: 'spin', amount: 180 }
  same(transform(partsAt({ ...film, moves: [spin] }, 3, boxes).get('a')!, [0, 0, 0]), [1, 0, 1], 1e-9)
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
    if (finish === 'none' || finish === 'image' || finish === 'skin') continue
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
  const d = makeDecal(square(50, 7), [5, -3, 0], f, 30, 12, 0.02)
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
  assert.equal(makeDecal(back, [0, 0, 0], decalFrame([0, 0, 1], 0), 30, 12, 0.02).indices.length, 0)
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
