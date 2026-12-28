import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import { chipFor, setPhotographer } from '../src/app/chips.ts'
import { PRESETS } from '../src/core/materials.ts'

test('a changed material is photographed when its slider rests, also after another photograph', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const taken: string[] = []
  let finish = (): void => {}
  setPhotographer((m) => new Promise((done) => {
    taken.push(m.id)
    finish = () => done('blob:' + m.id)
  }))
  const base = { ...PRESETS[0]!, family: 'Mine' as const }
  chipFor({ ...base, id: 'a', rough: 0.11 })
  mock.timers.tick(900)
  assert.deepEqual(taken, ['a'])
  // The next slider moves while the first photograph is still being taken, and goes on after it
  for (let i = 0; i < 20; i++) {
    if (i === 4) finish()
    await Promise.resolve().then(() => {}).then(() => {}).then(() => {})
    chipFor({ ...base, id: 'b', rough: 0.2 + i / 100 })
    mock.timers.tick(100)
    assert.deepEqual(taken, ['a'], `in the middle of the drag, after ${i * 100} ms`)
  }
  mock.timers.tick(900)
  assert.deepEqual(taken, ['a', 'b'])
  mock.timers.reset()
})
