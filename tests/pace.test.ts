import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AREA, nextArea } from '../src/core/pace.ts'

/** A graphics card that needs some time for every picture and more for every pixel, on a screen of so many steps a second. */
const card = (start: number, perMillion: number, screen: number) => (area: number): number => Math.ceil((start + (area / 1e6) * perMillion) / (1000 / screen)) * (1000 / screen)

test('the quick picture finds a size that is ready 25 times a second or more, and stays there', () => {
  for (const screen of [60, 120])
    for (const [name, took, most] of [['fast', card(2, 8, screen), 800_000], ['usual', card(6, 45, screen), 800_000], ['slow', card(12, 160, screen), 800_000]] as const) {
      const areas: number[] = []
      let area = AREA.first
      for (let i = 0; i < 20; i++) areas.push((area = Math.min(most, nextArea(area, Array.from({ length: 9 }, () => took(area))))))
      const last = areas.slice(-6)
      assert.ok(last.every((a) => took(a) <= 41), `${name} at ${screen}: ${last.map((a) => took(a).toFixed(0)).join()}`)
      assert.ok(Math.max(...last) / Math.min(...last) < 1.01, `${name} at ${screen} keeps changing: ${last.map(Math.round).join()}`)
    }
})

test('a few pictures say nothing yet, and it never gets tiny', () => {
  assert.equal(nextArea(AREA.first, [900, 900, 900, 900]), AREA.first)
  let area = AREA.first
  for (let i = 0; i < 9; i++) area = nextArea(area, [900, 900, 900, 900, 900])
  assert.equal(area, AREA.least)
})
