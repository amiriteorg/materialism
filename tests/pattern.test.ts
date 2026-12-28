import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MaterialGraph } from '@meimu/mutracer'
import type { MaterialGraphNode, MaterialGraphTerminal } from '@meimu/mutracer'
import { identity, multiply, rotation, transformDirection, translation } from '../src/core/math.ts'
import { PRESETS, cleanMaterial, preset } from '../src/core/materials.ts'
import { PATTERNS, PATTERN_KINDS, cleanPattern, isOwnPiece, isPlaced, newPattern, patternNet, spotIn } from '../src/core/pattern.ts'
import type { Mat4, Material, PatternKind, Vec3 } from '../src/core/types.ts'

const metres: Mat4 = [1000, 0, 0, 0, 0, 1000, 0, 0, 0, 0, 1000, 0, 0, 0, 0, 1]
const plain = { color: '#808080', rough: 0.4, metal: 0, clear: 0 }
const near = (a: readonly number[], b: readonly number[], by = 1e-6): void => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]!) <= by, `[${a}] is not [${b}]`))

test('the renderer can calculate every pattern, in a solid and in a clear material', () => {
  for (const kind of PATTERN_KINDS)
    for (const m of [plain, { ...plain, metal: 1 }, { ...plain, clear: 1 }]) {
      const net = patternNet(m, newPattern(kind))
      const found = new MaterialGraph({ nodes: net.steps as unknown as MaterialGraphNode[], terminal: net.ends as MaterialGraphTerminal }).validate()
      assert.deepEqual(found, [], `${kind}: ${JSON.stringify(found)}`)
      assert.ok(Object.keys(net.ends).length > 0, `${kind} changes nothing`)
      assert.ok(net.mean.every((v) => v >= 0 && v <= 1), `${kind}: its plain colour is ${net.mean}`)
      if (m.clear) assert.ok(!net.ends.baseColor, `${kind} has to colour the light that goes through`)
    }
})

test('another size, colour, direction or place needs no new network, so nothing has to be compiled while a slider moves', () => {
  const shape = (x: ReturnType<typeof patternNet>): string => JSON.stringify([x.steps.map((s) => [s.category, s.type, Object.entries(s.inputs).map(([k, v]) => [k, 'connection' in v ? v.connection : 'number'])]), x.ends])
  for (const kind of PATTERN_KINDS) {
    const a = patternNet(plain, newPattern(kind))
    const b = patternNet({ ...plain, color: '#123456', rough: 0.9 }, newPattern(kind, { size: 77, amount: 0.9, detail: 0.1, seed: 8, colors: newPattern(kind).colors.map(() => '#abcdef') }), { size: [1000, 1000, 1000], middle: [5, 6, 7], along: [1, 0, 0], piece: 42 })
    assert.equal(shape(b), shape(a), kind)
  }
})

test('a pattern from a file gets every value it needs, and none that harms', () => {
  assert.equal(cleanPattern(undefined), undefined)
  assert.equal(cleanPattern({ kind: 'constructor' }), undefined)
  for (const kind of PATTERN_KINDS) assert.deepEqual(cleanPattern(JSON.parse(JSON.stringify(newPattern(kind)))), newPattern(kind))
  const x = cleanPattern({ kind: 'marble', colors: ['red', 7], size: 1e99, amount: -4, detail: 'much', seed: 1.6, axis: 'q' })!
  assert.deepEqual(x, { ...newPattern('marble'), size: 5000, amount: 0, seed: 2 })
  // A material of an older file has none
  const { pattern: _, ...old } = preset('marble-white') as Material & { pattern?: unknown }
  assert.equal(cleanMaterial(old).pattern, undefined)
})

test('every material of the library with a pattern has as many colours as the pattern uses', () => {
  const used = new Set<PatternKind>()
  for (const { pattern } of PRESETS) {
    if (!pattern) continue
    used.add(pattern.kind)
    assert.deepEqual(cleanPattern(JSON.parse(JSON.stringify(pattern))), pattern)
  }
  assert.deepEqual(PATTERN_KINDS.filter((k) => !used.has(k)), [], 'nobody finds a pattern that no material shows')
  for (const kind of PATTERN_KINDS) assert.ok(PRESETS.some((m) => m.id === PATTERNS[kind].picture), `${kind} has no picture`)
})

test('a pattern has its size in mm in a file that counts in metres, and runs along a board however the board lies', () => {
  const board = { min: [-0.5, 0, 0] as Vec3, max: [0.5, 0.02, 0.1] as Vec3 }
  const wood = newPattern('wood')
  const spot = spotIn(wood, board, metres, 'a')
  near(spot.size, [1000, 1000, 1000])
  near(spot.middle, [0, 10, 50])
  near(spot.along, [1, 0, 0])
  // Turned and moved, the board stays the same piece of the same wood
  const turned = multiply(translation([9, 8, 7]), multiply(rotation([0, 1, 0], 90), metres))
  assert.deepEqual(spotIn(wood, board, turned, 'a'), spot)
  assert.notEqual(spotIn(wood, board, turned, 'b').piece, spot.piece)
  assert.ok(isOwnPiece(wood) && isPlaced(wood) && !isPlaced(newPattern('granite')))
  // Somebody who says "upwards" means upwards in the scene
  near(spotIn({ ...wood, axis: 'y' }, board, rotation([1, 0, 0], 90), 'a').along, [0, 0, -1], 1e-6)
  // A turned part is turned around the axis with two equal sides beside it
  near(spotIn(newPattern('spun'), { min: [-5, -20, -20], max: [5, 20, 20] }, identity()).along, [1, 0, 0])
})

test('a pattern follows the scene on a part that was turned and made longer', () => {
  const box = { min: [-1, -1, -1] as Vec3, max: [1, 1, 1] as Vec3 }
  const c = Math.SQRT1_2
  // Ten times as long, then turned by 45 degrees
  const long: Mat4 = [10 * c, 10 * c, 0, 0, -c, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  near(spotIn(newPattern('stripes', { axis: 'y' }), box, long).along, [c, c, 0], 1e-4)
})

/** Works out the directions of a pattern at one place, the way the renderer does. What needs noise is left out. */
function directions(steps: ReturnType<typeof patternNet>['steps'], position: Vec3, matrix: Mat4): Vec3[] {
  type Value = number | number[]
  const made = new Map<string, Value | undefined>()
  const each = (a: Value, b: Value, f: (x: number, y: number) => number): Value => (Array.isArray(a) ? a.map((x, i) => f(x, Array.isArray(b) ? b[i]! : b)) : Array.isArray(b) ? b.map((y) => f(a, y)) : f(a, b))
  const out: Vec3[] = []
  for (const x of steps as unknown as { id: string; category: string; inputs: Record<string, { value?: Value | string; connection?: { node: string } }> }[]) {
    const get = (k: string): Value | undefined => { const i = x.inputs[k]; return i?.connection ? made.get(i.connection.node) : (i?.value as Value | undefined) }
    const [a, b, v] = [get('in1'), get('in2'), get('in')]
    const two = (f: (x: number, y: number) => number): Value | undefined => (a === undefined || b === undefined ? undefined : each(a, b, f))
    let r: Value | undefined
    if (x.category === 'position') r = [...position]
    else if (x.category === 'constant') r = get('value')
    else if (x.category === 'add') r = two((p, q) => p + q)
    else if (x.category === 'subtract') r = two((p, q) => p - q)
    else if (x.category === 'multiply') r = two((p, q) => p * q)
    else if (x.category === 'divide') r = two((p, q) => p / q)
    else if (x.category === 'dotproduct' && Array.isArray(a) && Array.isArray(b)) r = a.reduce((sum, p, i) => sum + p * b[i]!, 0)
    else if (x.category === 'sqrt' && typeof v === 'number') r = Math.sqrt(v)
    // It turns the other way round than ours
    else if (x.category === 'rotate3d' && Array.isArray(v)) r = transformDirection(rotation(get('axis') as Vec3, -(get('amount') as number)), v as Vec3)
    else if (x.category === 'transformvector' && Array.isArray(v)) r = transformDirection(matrix, v as Vec3)
    else if (x.category === 'normalize' && Array.isArray(v)) {
      const long = Math.hypot(...v)
      r = v.map((p) => p / long)
      out.push(r as Vec3)
    }
    made.set(x.id, r)
  }
  return out
}

test('turned metal knows its directions everywhere, also in the very middle and on a part that was stretched', () => {
  const x = newPattern('spun', { axis: 'y' })
  const box = { min: [-1, -1, -1] as Vec3, max: [1, 1, 1] as Vec3 }
  const c = Math.SQRT1_2
  for (const matrix of [identity(), metres, [10 * c, 10 * c, 0, 0, -c, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] as Mat4]) {
    const net = patternNet({ ...plain, metal: 1 }, x, spotIn(x, box, matrix))
    for (const at of [[0, 0, 0], [0, 0.5, 0], [0.3, 0.1, -0.4]] as Vec3[]) {
      const [up, out] = directions(net.steps, at, matrix) as [Vec3, Vec3]
      near(up, [0, 1, 0], 1e-4)
      assert.ok(out.every(Number.isFinite), `at ${at}: ${out}`)
      assert.ok(Math.abs(out[1]) < 1e-4 && Math.abs(Math.hypot(...out) - 1) < 1e-6, `at ${at} it leads ${out}`)
    }
  }
})
