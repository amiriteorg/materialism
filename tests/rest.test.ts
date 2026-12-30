import assert from 'node:assert/strict'
import { test } from 'node:test'
import { REST, Rests } from '../src/core/rest.ts'

/** Makes samples for some minutes. `each` says how long one takes, from the time and from when the chip last had nothing to do. */
function make(minutes: number, each: (now: number, idle: number) => number, rests = new Rests(), from = 0): { samples: number; rests: number[]; now: number } {
  let [now, idle, samples] = [from, from, 0]
  const at: number[] = []
  rests.begin(0, now)
  while (now < from + minutes * 60000) {
    now += each(now - from, now - idle)
    if (!rests.at(++samples, now)) continue
    at.push(now - from)
    now += REST
    idle = now
    rests.again(samples, now)
  }
  return { samples, rests: at, now }
}

/** As measured on an M3 Pro: 35 ms, and five times that after 80 s without a rest. */
const mac = (_: number, awake: number): number => (awake > 80000 ? 175 : 35)

test('a graphics chip that went to its slowest step is woken up', () => {
  const { samples, rests } = make(10, mac)
  assert.ok(rests.length >= 6 && rests.length <= 8, `${rests.length} rests`)
  // Without them it was fast for 80 of 600 seconds
  assert.ok(samples > (0.94 * 600000) / 35, `${samples} samples`)
})

test('a graphics card that goes on at the same speed never rests, fast or slow', () => {
  for (const ms of [4, 35, 900, 9000]) assert.deepEqual(make(10, () => ms).rests, [], `${ms} ms`)
  // One odd time, such as while the noise filter works or the computer slept
  let k = 0
  assert.deepEqual(make(10, () => (++k % 60 === 0 ? 400 : 35)).rests, [])
  assert.deepEqual(make(10, () => (++k % 5000 === 0 ? 60000 : 35)).rests, [])
})

test('where a rest does not help it is only tried now and then', () => {
  const { rests } = make(30, (now) => (now > 20000 ? 120 : 35))
  assert.ok(rests.length > 2 && rests.length <= 12, `${rests.length} rests`)
  assert.ok(rests.at(-1)! - rests.at(-2)! > 200000, 'still often at the end')
})

test('a view that begins while the chip is slow does not take that for its speed', () => {
  const r = new Rests()
  let now = 0
  r.begin(0, now)
  for (let i = 1; i <= 100; i++) r.at(i, (now += 35))
  // Not long enough to be sure of it
  for (let i = 101; i <= 106; i++) assert.ok(!r.at(i, (now += 175)))
  const { rests } = make(1, () => 175, r, now)
  assert.ok(rests[0]! < 1500, `the first rest after ${rests[0]} ms`)
})
