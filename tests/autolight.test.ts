import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MOODS, brightnessOf, candidates, exposureFor, hueOf, lightFor, mix, readPoints, survey, trials } from '../src/core/autolight.ts'
import type { Point } from '../src/core/autolight.ts'
import { linear } from '../src/core/color.ts'
import { firstLight, toDirection } from '../src/core/light.ts'
import { fromPreset, preset } from '../src/core/materials.ts'
import { dot, normalize } from '../src/core/math.ts'
import { curve } from '../src/core/tone.ts'
import type { Camera, Light, Material, Vec3 } from '../src/core/types.ts'

const camera: Camera = { position: [0, 60, 400], target: [0, 0, 0], lens: 60, fstop: 0, focus: null }
const material = (id: string): Material => fromPreset(preset(id))

/** A box of 100 mm as the program holds it. */
const box = () => {
  const positions: number[] = []
  const normals: number[] = []
  const indices: number[] = []
  for (let axis = 0; axis < 3; axis++)
    for (const side of [-1, 1]) {
      const from = positions.length / 3
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const p: Vec3 = [0, 0, 0]
        p[axis] = side * 50
        p[(axis + 1) % 3] = a * 50
        p[(axis + 2) % 3] = b * 50
        const n: Vec3 = [0, 0, 0]
        n[axis] = side
        positions.push(...p)
        normals.push(...n)
      }
      indices.push(from, from + 1, from + 2, from, from + 2, from + 3)
    }
  // A quarter turned, so that the camera sees two sides and the top
  const c = Math.SQRT1_2
  return { id: 'box', matrix: [c, 0, -c, 0, 0, 1, 0, 0, c, 0, c, 0, 0, 0, 0, 1], box: { min: [-50, -50, -50] as Vec3, max: [50, 50, 50] as Vec3 }, positions: new Float32Array(positions), normals: new Float32Array(normals), indices: new Uint32Array(indices) }
}

/** What a very simple renderer makes of a light: matt things, no shadows, and paper that all of the lamps shine on. */
const draw = (points: Point[], light: Light): Float32Array =>
  Float32Array.from(points, (x) => {
    const paper = linear(light.backdropColor)[0]
    const eye = normalize(camera.position)
    // The normal is halfway between the way to the eye and the way a mirror shows
    const n: Vec3 = x.material ? normalize([x.bounce[0] + eye[0], x.bounce[1] + eye[1], x.bounce[2] + eye[2]]) : [0, 1, 0]
    const own = x.material ? linear(x.material.color)[1] : paper
    const sum = light.lamps.reduce((all, l) => {
      const solid = 4 * Math.asin(Math.sin((l.width * Math.PI) / 360) * Math.sin((l.tall * Math.PI) / 360))
      return all + (l.power * solid * Math.max(0.03, dot(n, toDirection(l.turn, l.height)))) / Math.PI
    }, light.ambient)
    return own * (sum + (x.material && light.backdrop === 'sweep' ? 0.35 * paper * sum : 0))
  })

const setUp = (id: string) => {
  const m = material(id)
  const points = survey(camera, [box()], () => m, 120, 80)
  const list = candidates(camera, points)
  return { points, list, pictures: trials(list).map((l) => draw(points, l)) }
}

test('the small picture knows where the product is, and which places lie beside each other', () => {
  const { points } = setUp('plastic-white')
  assert.equal(points.length, 40 * 26)
  const on = points.filter((x) => x.material)
  assert.ok(on.length > 150 && on.length < 700, `${on.length} places show the product`)
  for (const [i, x] of points.entries()) for (const k of x.beside) assert.ok(points[k]!.beside.includes(i))
})

test('every mood gets the paper it asks for, with few lamps', () => {
  const { points, list, pictures } = setUp('plastic-black')
  for (const mood of MOODS) {
    const found = mix(mood, points, list, pictures)
    const light = lightFor(mood, found, list, points)
    assert.ok(light.lamps.length >= 1 && light.lamps.length <= mood.lamps + 1, `${mood.name} has ${light.lamps.length} lamps`)
    assert.ok(found.powers.every((w) => w >= 0) && light.lamps.every((l) => l.power > 0 && Number.isFinite(l.power)))
    if (mood.pure) assert.deepEqual([light.backdrop, light.backdropColor], ['color', mood.pure])
    if (mood.tint || mood.pure) continue
    const seen = draw(points, light).filter((_, i) => !points[i]!.material)
    const mean = seen.reduce((sum, v) => sum + v, 0) / seen.length
    const looks = curve('film', mean * 0.8) ** (1 / 2.2)
    assert.ok(Math.abs(looks - mood.paper) < 0.12, `the paper of ${mood.name} looks ${looks}, and should look ${mood.paper}`)
  }
})

test('without paper the lamps make up for the light that it would throw back', () => {
  const white = MOODS.find((x) => x.pure)!
  for (const id of ['plastic-red', 'plastic-black', 'concrete']) {
    const { points, list, pictures } = setUp(id)
    const off = exposureFor(points, draw(points, lightFor(white, mix(white, points, list, pictures), list, points)), white.level)!
    assert.ok(Math.abs(off) < 0.2, `${id} is ${off} stops off`)
  }
})

test('light from everywhere only helps out, because it draws no shape', () => {
  // Also for a mood that would like it best to see no shape at all
  const flat = { ...MOODS[0]!, form: 0, outline: 0 }
  for (const id of ['plastic-white', 'plastic-black', 'plastic-red', 'concrete']) {
    const { points, list, pictures } = setUp(id)
    const { powers } = mix(flat, points, list, pictures)
    assert.ok(powers[list.findIndex((x) => x.around)]! <= 0.5, `${id}: ${powers.at(-1)}`)
    assert.ok(powers.some((w, k) => w > 0 && !list[k]!.around), `${id} has no lamp`)
  }
})

test('white things get darker paper, so that they can be seen on it', () => {
  const clean = MOODS.find((x) => x.id === 'clean')!
  const paperFor = (id: string): number => { const { points, list, pictures } = setUp(id); const f = mix(clean, points, list, pictures); const l = lightFor(clean, f, list, points); const seen = draw(points, l).filter((_, i) => !points[i]!.material); return seen.reduce((s, v) => s + v, 0) / seen.length }
  assert.ok(paperFor('plastic-white') < 0.8 * paperFor('plastic-black'))
})

test('lamps hang around the camera, wherever it stands', () => {
  const points = survey(camera, [box()], () => material('plastic-white'), 60, 40)
  const from = (c: Camera): number => candidates(c, points)[0]!.lamp.turn
  const behind: Camera = { ...camera, position: [0, 60, -400] }
  assert.equal((((from(behind) - from(camera)) % 360) + 360) % 360, 180)
})

test('what shines gets a card where it looks', () => {
  const names = (id: string): string[] => candidates(camera, survey(camera, [box()], () => material(id), 120, 80)).map((x) => x.lamp.name)
  assert.ok(names('steel-polished').includes('Card for the shine'))
  assert.ok(!names('concrete').includes('Card for the shine'))
})

test('the exposure makes up for a picture that is too dark, and for one that is too bright', () => {
  const { points } = setUp('plastic-red')
  const own = linear(material('plastic-red').color)
  const picture = (much: number): Float32Array => Float32Array.from({ length: 120 * 80 * 3 }, (_, i) => own[i % 3]! * much)
  const right = exposureFor(points, readPoints(picture(1), points))!
  assert.ok(Math.abs(exposureFor(points, readPoints(picture(0.25), points))! - right - 2) < 0.11)
  assert.ok(Math.abs(exposureFor(points, readPoints(picture(4), points))! - right + 2) < 0.11)
})

test('the colour of a product is found, and grey has none', () => {
  const hue = (id: string): number | null => hueOf(survey(camera, [box()], () => material(id), 60, 40))
  assert.ok(Math.abs(((hue('plastic-red')! + 180) % 360) - 180) < 25, `red is ${hue('plastic-red')}`)
  assert.equal(hue('plastic-white'), null)
})

test('what has no brightness of its own is measured by what it mirrors, and glass is left alone', () => {
  const measured = (id: string): number | null => {
    const { points } = setUp(id)
    // Half as bright as white paper, with one point that shines
    const picture = new Float32Array(120 * 80 * 3).fill(0.4)
    const at = points.find((x) => x.material)!.at
    picture.fill(5, at * 3, at * 3 + 3)
    return exposureFor(points, readPoints(picture, points))
  }
  for (const id of ['chrome', 'steel-polished']) assert.ok(Math.abs(measured(id)!) < 1.5, `${id}: ${measured(id)}`)
  for (const id of ['glass-clear', 'glow-white']) assert.equal(measured(id), null)
})

test('a light product gets a darker paper at first, so that it stands out', () => {
  const seen = (...all: (Material | null)[]): number | null => brightnessOf(all.map((m, at) => ({ at, material: m, bounce: [0, 1, 0], beside: [] })))
  const plain = (color: string): Material => ({ ...material('plastic-white'), color })
  // Paper, clear glass and things that shine by themselves say nothing about it
  assert.equal(seen(null, material('glass-clear'), material('glow-warm')), null)
  assert.ok(Math.abs(seen(plain('#ffffff'), plain('#000000'), null)! - 0.5) < 1e-6)
  const paper = (color: string): string => firstLight(seen(plain(color))!).backdropColor
  assert.ok(linear(paper('#f0f0f0'))[1]! < linear(paper('#202020'))[1]! / 2, `${paper('#f0f0f0')} and ${paper('#202020')}`)
})
