import assert from 'node:assert/strict'
import { test } from 'node:test'
import { NEAR, toDirection } from '../src/core/light.ts'
import { add, scale } from '../src/core/math.ts'
import { paperHides, sheetMatrix } from '../src/core/sweep.ts'
import type { Vec3 } from '../src/core/types.ts'

// A product of 100 mm that stands beside the middle of the scene, and a camera that looks at it from the right
const foot: Vec3 = [300, 20, -40]
const middle: Vec3 = [300, 60, -40]
const side = 90
const inRoom = (turn: number, height: number, near: number): boolean =>
  paperHides(sheetMatrix(foot, 100 * Math.max(1, near / NEAR), side), middle, add(middle, scale(toDirection(turn + side, height), near * 100)))
const farAway = (turn: number, height: number): boolean => paperHides(sheetMatrix(foot, 100, side), middle, toDirection(turn + side, height), true)

test('lamps in the room hang in front of the paper, also far behind the product', () => {
  for (const near of [0.8, NEAR, 3, 8]) for (const turn of [0, 90, 135, 180]) assert.equal(inRoom(turn, 34, near), false, `${turn} degrees around, ${near} sizes away`)
})

test('the paper hides a lamp under the floor, and one behind it that is endlessly far away', () => {
  assert.equal(inRoom(0, -30, NEAR), true)
  assert.equal(farAway(0, -10), true)
  assert.equal(farAway(180, 34), true)
  assert.equal(farAway(135, 34), true)
  assert.equal(farAway(0, 34), false)
  assert.equal(farAway(60, 10), false)
})
