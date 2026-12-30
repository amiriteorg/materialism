import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { studio, newLamp } from '../src/core/light.ts'
import { identity, transformBox } from '../src/core/math.ts'
import { preset } from '../src/core/materials.ts'
import { guess } from '../src/core/guess.ts'
import { matchParts, withCopies, withoutNumber } from '../src/core/parts.ts'
import type { Incoming, Known } from '../src/core/parts.ts'
import * as edit from '../src/core/project.ts'
import type { NewPart } from '../src/core/project.ts'
import { cleanProject } from '../src/core/clean.ts'
import { depthOf } from './help.ts'
import type { Label, Node, Project } from '../src/core/types.ts'
import { arrange } from '../src/io/cad.ts'
import type { Occt } from '../src/io/cad.ts'
import { noAssets, openProject, readShape, saveProject, writeShape, isProject } from '../src/io/file.ts'
import type { Assets } from '../src/io/file.ts'
import { writeMp4 } from '../src/io/mp4.ts'
import { crc32, mmFor, pixelsFor, withDpi } from '../src/io/png.ts'
import { boxOf, makeNormals } from '../src/io/shape.ts'
import type { Shape } from '../src/io/shape.ts'
import { frameCode, turningPage } from '../src/io/turning.ts'

const box = (x: number, y = 0, z = 0, s = 10) => ({ min: [x, y, z] as [number, number, number], max: [x + s, y + s, z + s] as [number, number, number] })
const part = (name: string, x = 0, more: Partial<NewPart> = {}): NewPart => ({ name, path: ['Radio', name], shape: 's1', matrix: identity(), ...more, ...(x ? { matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1] } : {}) })
const leaf = (i: number): Node => ({ id: `n${i}`, name: `n${i}`, part: String(i), children: [] })
const label = (p: string): Label => ({ id: 'l1', name: 'Logo', part: p, image: 'i1', at: [0, 0, 0], normal: [0, 0, 1], angle: 0, width: 10, ratio: 2, metal: 0, rough: 0.4, coat: 0, tint: null, glow: 0 })
const file = { id: 'f1', name: 'radio.step', up: 'z' as const, scale: 1 }

function start(names = ['Case', 'Knob', 'Glass', 'Panel A', 'Panel B']): { p: Project; id: (name: string) => string } {
  const p = edit.addFile(edit.newProject(), file, names.map((n, i) => part(n, i * 20)), [{ id: 'g', name: 'Radio', children: names.map((_, i) => leaf(i)) }])
  return { p, id: (name) => Object.values(p.parts).find((x) => x.name === name)!.id }
}

test('a new file names the project, and its parts begin with a material that fits their name', () => {
  const { p, id } = start()
  assert.equal(p.name, 'radio')
  assert.equal(edit.materialOf(p, id('Glass'))!.name, 'Clear glass')
  assert.equal(edit.materialOf(p, id('Panel A')), edit.materialOf(p, id('Panel B')))
  assert.equal(guess('Grille_ring.001')?.preset, 'steel-brushed')
  assert.equal(guess('Ledge'), null)
})

test('what was guessed can go back to the colours of the file, and nothing else does', () => {
  const colors: Record<string, string> = { Frame: '#27352a', 'Oak top': '#27352a', Panel: '#cc3322' }
  let p = edit.addFile(edit.newProject(), file, Object.entries(colors).map(([n, color], i) => part(n, i * 20, { color })), [])
  const id = (name: string): string => Object.values(p.parts).find((x) => x.name === name)!.id
  assert.deepEqual([edit.materialOf(p, id('Frame'))!.name, edit.materialOf(p, id('Frame'))!.color], ['Powder coat', '#27352a'])
  assert.deepEqual(edit.guessed(p).sort(), [id('Frame'), id('Oak top')].sort())
  // One that a person has chosen isn't a guess any more
  p = edit.assignPreset(p, [id('Oak top')], preset('walnut'))
  assert.deepEqual(edit.guessed(p), [id('Frame')])
  p = edit.asInFile(p, edit.guessed(p))
  assert.deepEqual([edit.materialOf(p, id('Frame'))!.name, edit.materialOf(p, id('Frame'))!.color], ['From the file', '#27352a'])
  assert.equal(edit.materialOf(p, id('Oak top'))!.name, 'Walnut, oiled')
  assert.equal(edit.materialOf(p, id('Panel'))!.color, '#cc3322')
  assert.deepEqual(edit.guessed(p), [])
  assert.equal(Object.keys(p.materials).length, 3)
})

test('all screws of one kind can be chosen at once', () => {
  const { p, id } = start(['Foot 1', 'Foot 2', 'M3 x 5', 'M3 x 10', 'Nut', 'nut.002', 'Plate', 'DIN_125', 'DIN_912'])
  p.parts[id('M3 x 10')]!.shape = 'long'
  const all = (name: string): string[] => edit.alike(p, id(name), (shape) => (shape === 'long' ? 90 : 40)).map((x) => p.parts[x]!.name)
  assert.deepEqual(all('Foot 2'), ['Foot 1', 'Foot 2'])
  assert.deepEqual(all('M3 x 5'), ['M3 x 5'])
  assert.deepEqual(all('Nut'), ['Nut', 'nut.002'])
  assert.deepEqual(all('Plate'), ['Plate'])
  assert.deepEqual(all('DIN_912'), ['DIN_912'])
  assert.deepEqual(['M3_x_10', 'DIN-912', 'Füßen_1', 'Arm L.002', 'Case v3'].map(withoutNumber), ['m3 x 10', 'din-912', 'füßen', 'arm l', 'case'])
})

test('five or more copies of a thing share a row in the list, and different things with one name do not', () => {
  const node = (name: string, i: number, children: Node[] = []): Node => ({ id: `n${i}`, name, ...(children.length ? {} : { part: `${name}#${i}` }), children })
  const rows = (nodes: Node[], kind = (_: string): number => 12): string[] => withCopies(nodes, kind).map((r) => (r.copies ? `${r.children.length} of ${r.name}` : r.name))
  const times = (n: number, name: (i: number) => string): Node[] => Array.from({ length: n }, (_, i) => node(name(i + 1), i))
  assert.deepEqual(rows([node('Floor', 90), ...times(47, (i) => (i === 1 ? 'Railing' : `Railing (${i})`)), node('Top rail', 91)]), ['Floor', '47 of Railing', 'Top rail'])
  // A baluster that was cut shorter is still one
  const cut = (part: string): number => (/00[67]#|x [67]#/.test(part) ? 90 : 12)
  assert.deepEqual(rows(times(7, (i) => `Joist.00${i}`), cut), ['7 of Joist'])
  assert.deepEqual(rows(times(5, () => 'M3 x 10')), ['5 of M3 x 10'])
  assert.deepEqual(rows(times(4, (i) => `Foot ${i}`)), ['Foot 1', 'Foot 2', 'Foot 3', 'Foot 4'])
  // Names that say nothing: only shapes that could be the same share a row
  assert.deepEqual(rows(times(7, (i) => `Solid.00${i}`), cut), ['5 of Solid', 'Solid.006', 'Solid.007'])
  assert.deepEqual(rows(times(6, (i) => `${i}`)), ['1', '2', '3', '4', '5', '6'])
  // Here the number says what it is
  for (const names of [['DIN 125', 'DIN 912', 'DIN 933', 'DIN 934', 'DIN 7991'], ['ISO_4014', 'ISO_4017', 'ISO_4762', 'ISO_7089', 'ISO_7380'], ['Bolt M3', 'Bolt M4', 'Bolt M5', 'Bolt M6', 'Bolt M8'], ['M3x10', 'M3x12', 'M3x16', 'M3x20', 'M3x25'], ['M3 x 10', 'M3 x 12', 'M3 x 16', 'M3 x 20', 'M3 x 25'], ['DIN-125', 'DIN-912', 'DIN-933', 'DIN-934', 'DIN-7991'], ['Bolt-M3', 'Bolt-M4', 'Bolt-M5', 'Bolt-M6', 'Bolt-M8'], ['M3_x_10', 'M3_x_12', 'M3_x_16', 'M3_x_20', 'M3_x_25']])
    assert.deepEqual(rows(names.map((n, i) => node(n, i))), names)
  for (const name of ['DIN 912', 'Bolt M4', 'M3 x 10', 'M3x10', 'Shelf 2']) assert.deepEqual(rows(times(5, (i) => `${name} (${i})`)), [`5 of ${name}`])
  assert.deepEqual(rows(times(5, (i) => `ISO 4762.00${i}`)), ['5 of ISO 4762'])
  for (const [name, wanted] of [['Panel A.00', 'Panel A'], ['Arm L_', 'Arm L'], ['Füßen_', 'Füßen'], ['Foot-', 'Foot'], ['Leg 2x.00', 'Leg 2x'], ['Cover_EN.00', 'Cover_EN'], ['Låg '.normalize('NFD'), 'Låg'.normalize('NFD')]] as const) assert.deepEqual(rows(times(5, (i) => `${name}${i}`)), [`5 of ${wanted}`])
  // So can groups
  const hinge = (i: number, pins: number): Node => node(`Hinge:${i}`, i, times(pins, () => 'Pin').map((x) => ({ ...x, id: `${x.id} in ${i}`, part: `${x.part} in ${i}` })))
  const hinges = withCopies([1, 2, 3, 4, 5].map((i) => hinge(i, 6)), () => 12)
  assert.deepEqual(hinges.map((r) => `${r.name} ${r.children.length}`), ['Hinge 5'])
  assert.deepEqual(hinges[0]!.children[0]!.children.map((r) => `${r.name} ${r.children.length}`), ['Pin 6'])
  // Every part is still there, once
  assert.equal(new Set(hinges.flatMap(edit.partsIn)).size, 30)
})

test('parts with the same material change together, until one is taken out', () => {
  let { p, id } = start()
  const both = [id('Panel A'), id('Panel B')]
  p = edit.assignPreset(p, both, preset('brass'))
  p = edit.assignPreset(p, [id('Case')], preset('brass'))
  const m = edit.materialOf(p, id('Case'))!
  assert.equal(edit.partsWith(p, m.id).length, 3)
  p = edit.changeMaterial(p, m.id, { rough: 0.9 })
  assert.equal(edit.materialOf(p, both[0]!)!.rough, 0.9)
  p = edit.separate(p, [both[0]!])
  p = edit.changeMaterial(p, edit.materialOf(p, both[0]!)!.id, { rough: 0.1 })
  assert.equal(edit.materialOf(p, both[0]!)!.name, 'Brass, satin 2')
  assert.equal(edit.materialOf(p, both[1]!)!.rough, 0.9)
})

test('materials that nobody uses any more are dropped', () => {
  let { p, id } = start()
  const all = Object.keys(p.parts)
  p = edit.assignPreset(p, all, preset('gold'))
  assert.equal(Object.keys(p.materials).length, 1)
  // Another look can still need one
  p = edit.addLook(p)
  p = edit.assignPreset(p, [id('Case')], preset('oak'))
  p = edit.assignPreset(p, all, preset('chrome'))
  assert.deepEqual(Object.values(p.materials).map((m) => m.name).sort(), ['Chrome', 'Gold'])
})

test('a look has its own materials and its own hidden parts', () => {
  let { p, id } = start()
  p = edit.assignPreset(p, [id('Case')], preset('oak'))
  const first = p.look
  p = edit.addLook(p, 'Dark')
  p = edit.assignPreset(p, [id('Case')], preset('ebony'))
  p = edit.hideParts(p, [id('Glass')], true)
  assert.equal(edit.materialOf(p, id('Case'), first)!.name, 'Oak, oiled')
  assert.deepEqual(edit.lookOf(p, first).hidden, [])
  assert.deepEqual(edit.lookOf(p).hidden, [id('Glass')])
  p = edit.removeLook(p, p.look)
  assert.equal(p.look, first)
  assert.equal(edit.removeLook(p, first), p, 'the last look stays')
})

test('a shot keeps its camera, look and light, whatever happens afterwards', () => {
  let { p } = start()
  p = edit.useLight(p, studio('rim').make())
  const camera = p.camera
  p = edit.addShot(p, 'Front')
  p = edit.addLook(p)
  p = edit.changeLight(p, { exposure: 2 })
  p = edit.addLamp(p, newLamp({ turn: 0, height: 0 }))
  p = { ...p, camera: { ...camera, lens: 24 } }
  const back = edit.openShot(p, p.shots[0]!.id)
  assert.equal(back.camera, camera)
  assert.equal(back.look, p.shots[0]!.look)
  assert.equal(edit.lightOf(back).exposure, 0)
  assert.equal(edit.lightOf(back).lamps.length, studio('rim').make().lamps.length)
  // Lights that no shot needs don't pile up
  let q = back
  for (let i = 0; i < 20; i++) q = edit.openShot(q, q.shots[0]!.id)
  assert.equal(q.lights.length, 2)
  const updated = edit.updateShot(edit.changeLight(back, { exposure: 1 }), back.shots[0]!.id)
  assert.equal(edit.lightOf(edit.openShot(updated, updated.shots[0]!.id)).exposure, 1)
})

test('every look in every shot, with names that tell them apart', () => {
  let { p } = start()
  p = edit.addShot(p, 'Front')
  p = edit.addShot(p, 'Side')
  p = edit.addLook(p, 'Dark')
  const list = edit.sheet(p, p.looks.map((l) => l.id), p.shots.map((s) => s.id))
  assert.equal(list.length, 4)
  assert.equal(new Set(list.map((x) => x.name)).size, 4)
  assert.equal(list[1]!.name, 'radio - Front - Dark')
})

const known = (id: string, name: string, x: number, path = ['Radio', name]): Known => ({ id, name, path, box: box(x), triangles: 12 })
const now = (name: string, x: number, path = ['Radio', name]): Incoming => ({ name, path, box: box(x), triangles: 12 })

test('parts of a newer file are found again by name, by number and by place', () => {
  const old = [known('a', 'Case', 0), known('b', 'Screw.001', 100), known('c', 'Screw.002', 200), known('d', 'Knob', 300), known('e', 'Foot', 400)]
  const m = matchParts(old, [now('Case', 2), now('Screw.007', 201), now('Screw.003', 99), now('Dial', 300), now('Antenna', 900)])
  assert.deepEqual(m.ids, ['a', 'c', 'b', 'd', null])
  assert.deepEqual(m.gone, ['e'])
  assert.deepEqual(m.renamed, [{ id: 'd', from: 'Knob', to: 'Dial' }])
})

test('two parts with the same name keep their places', () => {
  const old = [known('left', 'Foot', 0), known('right', 'Foot', 100)]
  assert.deepEqual(matchParts(old, [now('Foot', 101), now('Foot', 1)]).ids, ['right', 'left'])
})

test('a project keeps its materials when the names in it have underlines for spaces', () => {
  const old = [known('a', 'Wall_plate', 0), known('b', 'Chair,_steel', 100), known('c', 'Chair,_steel_1', 900)]
  assert.deepEqual(matchParts(old, [now('Chair, steel', 901), now('Chair, steel', 101), now('Wall plate', 400)]).ids, ['c', 'b', 'a'])
})

test('a part that moved to another group is still the same part', () => {
  const m = matchParts([known('a', 'Case', 0)], [now('case ', 500, ['Assembly', 'Body', 'case '])])
  assert.deepEqual(m.ids, ['a'])
})

test('an updated file keeps materials in every look, labels, moves and hidden parts', () => {
  let { p, id } = start()
  p = edit.assignPreset(p, [id('Case')], preset('oak'))
  p = edit.addLook(p, 'Dark')
  p = edit.assignPreset(p, [id('Case')], preset('ebony'))
  p = edit.hideParts(p, [id('Glass'), id('Knob')], true)
  p = edit.addLabel(p, label(id('Case')))
  p = edit.addLabel(p, { ...label(id('Panel B')), id: 'l2' })
  p = edit.setFilm(p, { moves: [{ id: 'm', name: '', parts: [id('Knob'), id('Panel B')], kind: 'spin', axis: [0, 0, 1], amount: 90, pivot: null, from: 0, to: 1, back: false }] })
  const wasCase = id('Case')
  const names = ['Glass', 'Case', 'Knob', 'Panel A', 'Antenna']
  const match = { ids: [id('Glass'), id('Case'), id('Knob'), id('Panel A'), null], gone: [id('Panel B')], renamed: [] }
  const q = edit.updateFile(p, 'f1', names.map((n, i) => part(n, i * 20, { shape: 's2' })), names.map((_, i) => leaf(i)), match)
  assert.equal(q.parts[wasCase]!.shape, 's2')
  assert.equal(edit.materialOf(q, wasCase, q.looks[0]!.id)!.name, 'Oak, oiled')
  assert.equal(edit.materialOf(q, wasCase, q.looks[1]!.id)!.name, 'Black ash')
  assert.deepEqual(q.looks[1]!.hidden.sort(), [id('Glass'), id('Knob')].sort())
  assert.deepEqual(q.labels.map((l) => l.id), ['l1'])
  assert.deepEqual(q.film.moves[0]!.parts, [id('Knob')])
  assert.equal(Object.keys(q.parts).length, 5)
  assert.equal(q.files.length, 1)
  const fresh = Object.values(q.parts).find((x) => x.name === 'Antenna')!
  assert.ok(q.looks.every((l) => q.materials[l.assign[fresh.id]!]), 'a new part has a material in every look')
  // The list of parts is the new file's, once
  assert.equal(q.tree.flatMap(edit.partsIn).length, 5)
  assert.ok(q.tree.flatMap(edit.partsIn).every((x) => q.parts[x]))
})

test('deleting a part takes everything that belonged to it', () => {
  let { p, id } = start()
  p = edit.addLabel(p, label(id('Case')))
  p = edit.removeParts(p, [id('Case'), id('Knob')])
  assert.equal(p.labels.length, 0)
  assert.equal(Object.keys(p.parts).length, 3)
  assert.equal(p.tree.flatMap(edit.partsIn).length, 3)
  p = edit.removeParts(p, Object.keys(p.parts))
  assert.deepEqual([p.files, p.tree, p.materials], [[], [], {}])
})

function cube(id: string, uv = false): Shape {
  const c = [0, 10]
  const corners = c.flatMap((x) => c.flatMap((y) => c.map((z) => [x, y, z]))).flat()
  const indices = Uint32Array.from([0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 4, 5, 0, 5, 1, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3])
  const made = makeNormals(Float32Array.from(corners), indices)
  return { id, ...made, box: boxOf(made.positions), ...(uv ? { uvs: new Float32Array((made.positions.length / 3) * 2).fill(0.25) } : {}), faces: Uint32Array.from([0, 2, 4]) }
}

test('a cube without normals gets sharp edges', () => {
  const s = cube('s1')
  assert.equal(s.indices.length, 36)
  for (let i = 0; i < s.normals.length; i += 3) assert.equal([0, 1, 2].filter((k) => Math.abs(s.normals[i + k]!) > 0.999).length, 1)
})

test('a shape is the same after writing and reading', () => {
  for (const uv of [false, true]) {
    const s = cube('s1', uv)
    assert.deepEqual(readShape('s1', writeShape(s)), s)
  }
})

test('a damaged shape is refused', () => {
  const bytes = writeShape(cube('s1'))
  assert.throws(() => readShape('s1', bytes.subarray(0, bytes.length - 4)), /damaged/)
  assert.throws(() => readShape('s1', bytes.subarray(0, 10)), /damaged/)
  const vertices = cube('s1').positions.length / 3
  for (const [at, value] of [[0, 1], [4, 2], [8, 0xffffffff], [12, 35], [12, 0xfffffffd], [24 + vertices * 24, 9999], [24, 0x7fc00000]] as const) {
    const wrong = bytes.slice()
    new DataView(wrong.buffer).setUint32(at, value, true)
    assert.throws(() => readShape('s1', wrong), /damaged/, `${value} at ${at}`)
  }
})

const assets = (): Assets => {
  const a = noAssets()
  a.shapes.set('s1', cube('s1'))
  a.shapes.set('unused', cube('unused'))
  a.images.set('i1', { id: 'i1', name: 'logo.png', type: 'image/png', bytes: Uint8Array.from([1, 2, 3]) })
  return a
}

test('a saved project opens again as it was, without what it no longer needs', async () => {
  let { p, id } = start()
  p = edit.addLabel(edit.addShot(edit.addLook(edit.assignPreset(p, [id('Case')], preset('carbon'))), 'Front'), label(id('Case')))
  const back = await openProject(await saveProject(p, assets()))
  assert.deepEqual(JSON.parse(JSON.stringify(back.project)), JSON.parse(JSON.stringify(p)))
  assert.deepEqual([...back.assets.shapes.keys()], ['s1'])
  assert.deepEqual([...back.assets.images.get('i1')!.bytes], [1, 2, 3])
})

test('a project with parts missing opens with what is left', async () => {
  let { p, id } = start()
  p = { ...p, parts: { ...p.parts, [id('Knob')]: { ...p.parts[id('Knob')]!, shape: 'lost' } } }
  const { project } = await openProject(await saveProject(p, assets()))
  assert.equal(Object.keys(project.parts).length, 4)
  assert.equal(project.tree.flatMap(edit.partsIn).length, 4)
  assert.equal(edit.lookOf(project).assign[id('Knob')], undefined)
})

test('a project made to do harm opens as a sound one, or not at all', () => {
  const { p, id } = start()
  const all = (x: unknown): Project => cleanProject(x, (s) => s === 's1', (i) => i === 'i1')
  const plain = JSON.parse(JSON.stringify(p)) as Record<string, unknown>
  assert.deepEqual(JSON.parse(JSON.stringify(all(plain))), plain)
  // Whatever stands anywhere: the result has to have the same form as a good project
  const nasty: unknown[] = [null, 7, -1e308, 'x', '__proto__', [], [null], {}, { id: 'constructor' }, true, 'javascript:alert(1)', '<img src=x>']
  const walk = (at: Record<string, unknown> | unknown[], done: () => void): void => {
    for (const key of Object.keys(at)) {
      const box = at as Record<string, unknown>
      const good = box[key]
      for (const bad of nasty) {
        box[key] = bad
        done()
      }
      delete box[key]
      if (!Array.isArray(at)) done()
      box[key] = good
      if (good && typeof good === 'object') walk(good as unknown[], done)
    }
  }
  const labelled = edit.setFilm(edit.addShot(edit.addLabel(p, label(id('Case'))), 'Front'), { moves: [{ id: 'm', name: 'Out', parts: [id('Knob')], kind: 'slide', axis: [0, 0, 1], amount: 20, pivot: null, from: 0, to: 1, back: true }] })
  const raw = JSON.parse(JSON.stringify(labelled)) as Record<string, unknown>
  let count = 0
  walk(raw, () => {
    count++
    const q = all(raw)
    const parts = Object.keys(q.parts)
    assert.deepEqual(q.tree.flatMap(edit.partsIn).sort(), parts.sort(), 'every part is in the list once')
    for (const part of parts) assert.ok(edit.materialOf(q, part)?.color, 'every part has a material')
    for (const l of q.labels) assert.ok(q.parts[l.part] && l.image === 'i1')
    for (const n of [q.camera.position, q.camera.target, [q.camera.lens, q.camera.fstop, q.film.seconds, q.picture.width], ...Object.values(q.parts).map((x) => x.matrix)].flat()) assert.ok(Number.isFinite(n))
    assert.ok(edit.lightOf(q) && edit.lookOf(q) && q.film.moves.every((m) => m.parts.every((x) => q.parts[x])))
    assert.equal(({} as Record<string, unknown>).id, undefined)
  })
  assert.ok(count > 1000, `${count} damaged projects`)
  // Things with the same name are changed and deleted together, so they get names of their own
  const twice = <T,>(x: T): T[] => [x, JSON.parse(JSON.stringify(x)) as T]
  const q0 = JSON.parse(JSON.stringify(labelled)) as Project
  const doubled = all({ ...q0, looks: twice(q0.looks[0]), shots: twice(q0.shots[0]), labels: twice(q0.labels[0]), lights: twice({ ...q0.lights[0], lamps: twice(q0.lights[0]!.lamps[0]) }), film: { ...q0.film, moves: twice(q0.film.moves[0]) } })
  for (const list of [doubled.looks, doubled.shots, doubled.labels, doubled.lights, doubled.lights[0]!.lamps, doubled.film.moves]) {
    assert.equal(list.length, 2)
    assert.notEqual(list[0]!.id, list[1]!.id)
  }
  assert.equal(edit.removeLook(doubled, doubled.looks[0]!.id).looks.length, 1)
  assert.deepEqual(all({ ...q0, camera: { ...q0.camera, position: [1e300, 0, 0] } }).camera.position, edit.newProject().camera.position)
  // A tree that is a thousand groups deep doesn't fill the stack
  let deep: unknown = { id: 'a', name: 'a', part: id('Case'), children: [] }
  for (let i = 0; i < 1000; i++) deep = { id: `g${i}`, name: 'g', children: [deep] }
  assert.ok(depthOf(all({ ...raw, tree: [deep] }).tree) < 70)
})

test('a small file that would fill the memory is refused, and other files in it are left alone', async () => {
  const { p } = start()
  const good = await saveProject(p, assets())
  const { unzipSync, zipSync } = await import('three/examples/jsm/libs/fflate.module.js')
  const files = unzipSync(good)
  const more = await openProject(zipSync({ ...files, '../evil.sh': Uint8Array.from([1]), 'shapes/../../x.bin': Uint8Array.from([1]) }))
  assert.deepEqual([...more.assets.shapes.keys()], ['s1'])
  const bomb = zipSync({ ...files, 'shapes/big.bin': new Uint8Array(3e8) })
  assert.ok(bomb.length < 1e6)
  await assert.rejects(openProject(bomb), /more memory/)
})

test('a shot knows whether the picture still shows it', () => {
  let { p, id } = start()
  p = edit.addShot(p, 'Front')
  const shot = p.shot!
  assert.equal(edit.shotIsNow(p, shot), true)
  // After a file was read, nothing is the same object any more
  assert.equal(edit.shotIsNow(JSON.parse(JSON.stringify(p)) as Project, shot), true)
  assert.equal(edit.shotIsNow(edit.changeLight(p, { exposure: 1 }), shot), false)
  assert.equal(edit.shotIsNow({ ...p, camera: { ...p.camera, lens: 200 } }, shot), false)
  assert.equal(edit.shotIsNow(edit.addLook(p), shot), false)
  assert.equal(edit.shotIsNow(edit.openShot(edit.changeLight(p, { exposure: 1 }), shot), shot), true)
  // The look's materials belong to the look, not to the shot
  assert.equal(edit.shotIsNow(edit.assignPreset(p, [id('Case')], preset('carbon')), shot), true)
})

test('a file that is no project says so', async () => {
  await assert.rejects(openProject(Uint8Array.from([1, 2, 3, 4])), /not a Materialism project/)
  const { p } = start()
  await assert.rejects(openProject(await saveProject({ ...p, format: 2 as 1 }, assets())), /newer version/)
})

test('the sample STEP file has its 26 parts, upright and in millimetres', { timeout: 60000 }, async () => {
  const load = createRequire(import.meta.url)('occt-import-js') as () => Promise<Occt>
  const occt = await load()
  const result = occt.ReadStepFile(new Uint8Array(readFileSync(new URL('../samples/radio.step', import.meta.url))), { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.002, angularDeflection: 0.4 })
  const { parts, tree } = arrange(result)
  assert.equal(parts.length, 26)
  const all = parts.reduce((a, p) => ({ min: a.min.map((x, i) => Math.min(x, p.shape.box.min[i]!)), max: a.max.map((x, i) => Math.max(x, p.shape.box.max[i]!)) }), { min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] })
  const size = all.max.map((x, i) => Math.round(x - all.min[i]!))
  assert.deepEqual(size, [204, 149, 73])
  const knob = parts.find((p) => p.name === 'Knob')!
  assert.ok(knob.shape.box.max[2] > 30, 'the knob is in front')
  assert.equal(parts.find((p) => p.name === 'Dial pointer')!.color, '#e54019')
  const count = (n: { part?: number; children: unknown[] }): number => (n.part === undefined ? 0 : 1) + (n.children as (typeof n)[]).reduce((s, c) => s + count(c), 0)
  assert.equal(tree.reduce((s, n) => s + count(n), 0), 26)
})

test('solids without a name of their own are one part, ones with a name are parts, and a coloured face is a part of its own', () => {
  const mesh = (name: string, x: number, faces: { first: number; last: number; color: number[] | null }[]) => ({
    name,
    color: [0.5, 0.5, 0.5],
    brep_faces: faces,
    attributes: { position: { array: [x, 0, 0, x + 1, 0, 0, x, 1, 0, x, 0, 1] }, normal: { array: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1] } },
    index: { array: [0, 1, 2, 0, 2, 3] },
  })
  const plain = [{ first: 0, last: 1, color: null }]
  const two = [{ first: 0, last: 0, color: null }, { first: 1, last: 1, color: [1, 0, 0] }]
  const a = arrange({ success: true, root: { name: '', meshes: [], children: [{ name: 'Lid', meshes: [0, 1], children: [] }, { name: 'Body', meshes: [2], children: [] }] }, meshes: [mesh('', 0, plain), mesh('', 5, plain), mesh('Body', 0, two)] })
  assert.deepEqual(a.parts.map((p) => p.name), ['Lid', 'Body', 'Body, colour 2'])
  assert.equal(a.parts[0]!.shape.indices.length, 12)
  assert.equal(a.parts[2]!.color, '#ff0000')
  // Screws have a name of their own: each is a part. "SOLID" is what the format calls a thing without a name
  const b = arrange(
    { success: true, root: { name: '', meshes: [3], children: [{ name: 'Lid\r_2', meshes: [0, 1, 2], children: [] }] }, meshes: [mesh('Scr\rew', 0, plain), mesh('Scr\rew', 5, plain), mesh('SOLID', 9, plain), mesh('', 20, plain)] },
    'pump',
  )
  assert.deepEqual(b.parts.map((p) => p.path.join('/')), ['Lid_2/Screw', 'Lid_2/Screw', 'Lid_2/Lid_2', 'pump'])
  // Z is up in CAD files, Y is up here
  assert.deepEqual([...a.parts[0]!.shape.positions.subarray(9, 12)].map((x) => x + 0), [0, 1, 0])
})

test('the print size is written into a PNG once, and into a JPEG', () => {
  const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'))
  const twice = withDpi(withDpi(png, 72), 300)
  const at = Buffer.from(twice).indexOf('pHYs')
  assert.equal(at, 37)
  assert.equal(Buffer.from(twice).lastIndexOf('pHYs'), at)
  const v = new DataView(twice.buffer)
  assert.equal(v.getUint32(at + 4), 11811)
  assert.equal(v.getUint32(at + 13), crc32(twice.subarray(at, at + 13)))
  const jpeg = withDpi(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 9, 9, 0xff, 0xdb]), 300)
  assert.deepEqual([...jpeg.subarray(13, 18)], [1, 1, 44, 1, 44])
  assert.deepEqual([...jpeg.subarray(-2)], [0xff, 0xdb])
  assert.equal(pixelsFor(210, 300), 2480)
  assert.equal(Math.round(mmFor(2480, 300)), 210)
})

test('a film says where each of its pictures is', () => {
  const samples = [5, 7, 3].map((n, i) => ({ data: new Uint8Array(n).fill(i + 1), key: i === 0 }))
  const bytes = writeMp4({ width: 320, height: 180, fps: 30, avcC: Uint8Array.from([1, 2, 3]), samples })
  const v = new DataView(bytes.buffer)
  const find = (name: string): number => Buffer.from(bytes).indexOf(name)
  const start = v.getUint32(find('stco') + 12)
  assert.deepEqual([...bytes.subarray(start, start + 6)], [1, 1, 1, 1, 1, 2])
  assert.deepEqual([0, 1, 2].map((i) => v.getUint32(find('stsz') + 16 + i * 4)), [5, 7, 3])
  // The boxes fill the file exactly
  let at = 0
  const names: string[] = []
  while (at < bytes.length) {
    names.push(String.fromCharCode(...bytes.subarray(at + 4, at + 8)))
    at += v.getUint32(at)
  }
  assert.equal(at, bytes.length)
  assert.deepEqual(names, ['ftyp', 'moov', 'mdat'])
})

test('a film from an encoder that changes the order says when each picture is shown', () => {
  const film = (shown?: number[]) => writeMp4({ width: 320, height: 180, fps: 30, avcC: Uint8Array.from([1]), samples: [0, 1, 2, 3].map((i) => ({ data: new Uint8Array(4), key: i === 0, ...(shown ? { shown: shown[i]! } : {}) })) })
  const plain = film()
  assert.deepEqual(film([0, 1, 2, 3]), plain)
  assert.equal(Buffer.from(plain).indexOf('ctts'), -1)
  const mixed = film([0, 3, 1, 2])
  const v = new DataView(mixed.buffer)
  const at = Buffer.from(mixed).indexOf('ctts') + 8
  const count = v.getUint32(at)
  const wait = v.getInt32(Buffer.from(mixed).indexOf('elst') + 16)
  // Its turn, plus how much later it is shown, minus what is cut off at the beginning
  const times = Array.from({ length: count }, (_, i) => i * 1000 + v.getUint32(at + 8 + i * 8) - wait)
  assert.deepEqual(times, [0, 3000, 1000, 2000])
})

test('a box turned by a quarter stays a box', () => {
  assert.deepEqual(transformBox([0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1], { min: [0, 0, 0], max: [1, 2, 3] }), { min: [0, 0, -1], max: [3, 2, 0] })
})

test('a name can be anything on a page that visitors turn', () => {
  const bad = `</script><script>alert(1)</script>"'&--><!--`
  const page = turningPage({ name: bad, language: 'en"><x', width: 300, height: 200, background: '#c9c8c5', soft: true, steps: 1, rows: 1, type: 'image/webp', looks: [{ name: bad, pictures: ['AAAA'] }, { name: 'Clay', pictures: ['BBBB'] }] })
  assert.equal(page.match(/<script/g)!.length, 2)
  assert.equal(page.match(/<\/script>/g)!.length, 2)
  assert.equal(page.match(/<!--/g)!.length, 1)
  assert.equal(page.match(/-->/g)!.length, 1)
  assert.ok(page.startsWith('<!doctype html>\n<html lang="en&#34;&#62;&#60;x">'))
  // The program finds the name as it was
  const data = JSON.parse(/<script id="data" type="application\/json">(.*)<\/script>/.exec(page)![1]!)
  assert.equal(data.name, bad)
  assert.deepEqual(data.looks.map((l: { name: string }) => l.name), [bad, 'Clay'])
  assert.equal(frameCode('My "radio" & co.html', 'My "radio"', 300, 200), '<iframe src="My%20%22radio%22%20&#38;%20co.html" title="My &#34;radio&#34;" style="width:100%;aspect-ratio:300/200;border:0"></iframe>')
})

test('a page that visitors turn asks no other address for anything', () => {
  const page = turningPage({ name: 'Radio', language: 'en', width: 300, height: 200, background: null, soft: false, steps: 1, rows: 1, type: 'image/webp', looks: [{ name: 'Oak', pictures: ['AAAA'] }] })
  assert.match(page, /default-src 'none'; img-src data:/)
  assert.deepEqual(page.match(/https?:\/\/[^\s.]+\.\w+/g), ['https://materialism.app'])
  assert.doesNotMatch(page, /\b(src|href)=/)
  // One look needs no buttons
  assert.doesNotMatch(page, /<button/)
})

test('a project is known by its name, also when a phone has changed it', () => {
  for (const name of ['Lamp.materialism', 'Lamp.materialism.zip', 'Lamp.materialism-2.zip', 'Lamp.materialism (1)', 'my.lamp.Materialism']) assert.ok(isProject(name), name)
  for (const name of ['Lamp.materialism-assets.zip', 'Lamp.zip', 'materialism.zip', 'Lamp.materialism.step', 'materialism', 'Lamp.glb']) assert.ok(!isProject(name), name)
})
