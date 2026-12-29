import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { patchMutracer } from '../build-patches.ts'

interface Pieces {
  reset(): void
  setSize(width: number, height: number): void
  setDesiredMsPerTile(ms: number): void
  needsUpdatePredicting(): void
  nextTile(): { columns: number; rows: number }
  setLastTraceTime(ms: number, columns: number, rows: number): void
}

/** MuTracer's own file as the program gets it, new each time: it remembers how fast the graphics card is. */
async function pieces(): Promise<Pieces> {
  const from = new URL('../node_modules/@meimu/mutracer/lib/renderer/', import.meta.url)
  const folder = mkdtempSync(join(tmpdir(), 'pieces-'))
  try {
    const { transform } = patchMutracer() as unknown as { transform(code: string, id: string): { code: string } }
    const id = '/node_modules/@meimu/mutracer/lib/renderer/TileRender.js'
    const file = join(folder, 'TileRender.mjs')
    writeFileSync(file, transform.call({}, readFileSync(new URL('TileRender.js', from), 'utf8'), id).code.replace('./util.js', new URL('util.js', from).href))
    const made = (await import(pathToFileURL(file).href)) as { makeTileRenderWithPredict(least: number): Pieces }
    return made.makeTileRenderWithPredict(8)
  } finally {
    rmSync(folder, { recursive: true })
  }
}

/** What MuTracer aims at for one piece, in ms, when nobody says otherwise. */
const AIM = 21

/**
 * Takes a picture on a card that needs `start` ms for each piece and `each` µs for each point. The times come two pieces
 * late, as they do in a browser. A saved picture has only the time of one piece of each sample. Gives the time and the
 * points of every piece.
 */
function take(p: Pieces, width: number, height: number, samples: number, start: number, each: number, odd = (_i: number, _s: number): number => 1, saved = false): { ms: number; points: number }[] {
  const all: { ms: number; points: number }[] = []
  const late: [number, number, number][] = []
  p.reset()
  p.setSize(width, height)
  p.setDesiredMsPerTile(AIM)
  p.needsUpdatePredicting()
  for (let s = 0; s < samples; s++)
    for (let i = 0, count = 1; i < count; i++) {
      const { columns, rows } = p.nextTile()
      count = columns * rows
      const points = Math.ceil(width / columns) * Math.ceil(height / rows)
      const ms = (start + (points / 1000) * each) * odd(all.length, s)
      all.push({ ms, points })
      if (!saved || i === 0) late.push([ms, columns, rows])
      if (late.length > (saved ? 0 : 2)) p.setLastTraceTime(...late.shift()!)
    }
  return all
}
const longest = (all: { ms: number }[]): number => Math.max(...all.map((x) => x.ms))

// What silicone and oak took on a Radeon 890M, in µs for each point
const [SILICONE, OAK] = [7, 1.1]

test('a slow graphics card never gets a large piece, also when only easy materials were seen before', async () => {
  assert.ok(longest(take(await pieces(), 2400, 1600, 6, 4, SILICONE)) < 150)
  const p = await pieces()
  take(p, 1440, 960, 8, 4, OAK)
  const after = longest(take(p, 2400, 1600, 6, 4, SILICONE))
  assert.ok(after < 400, `after oak a piece took ${after} ms`)
  // Silicone is the first thing after plastic. In the pictures of the materials, where nothing else is, it takes even longer
  for (const [width, height, each] of [[2400, 1600, SILICONE], [224, 224, 20]] as const) {
    const q = await pieces()
    for (let i = 0; i < 6; i++) take(q, 224, 224, 16, 4, 0.4)
    take(q, 1440, 960, 20, 4, 0.4)
    const first = longest(take(q, width, height, 4, 4, each))
    assert.ok(first < 550, `after plastic a piece took ${first} ms`)
  }
  // Not even after a picture in which there was nearly nothing to do
  for (let i = 0; i < 9; i++) take(p, 1440, 960, 8, 1, 0.05)
  const next = longest(take(p, 2400, 1600, 3, 4, SILICONE))
  assert.ok(next < 750, `after an empty picture a piece took ${next} ms`)
})

test('no piece gets larger than the limit, whatever the times and the shape of the picture are', async () => {
  // Three times that made MuTracer guess that eight pieces are enough for all of the picture
  let p = await pieces()
  const times = [123.47, 33.87, 32.87]
  p.setSize(2400, 1600)
  p.setDesiredMsPerTile(AIM)
  p.needsUpdatePredicting()
  let [slowest, before] = [0, 0]
  for (let s = 0; s < 8; s++)
    for (let i = 0, count = 1; i < count; i++) {
      const { columns, rows } = p.nextTile()
      count = columns * rows
      const points = (2400 * 1600) / count
      if (slowest) assert.ok(Math.ceil(2400 / columns) * Math.ceil(1600 / rows) <= Math.max(16384, 350 / slowest), `sample ${s}: ${points} points`)
      const ms = times[Math.min(s, 2)]!
      p.setLastTraceTime(ms, columns, rows)
      // The time of a tiny piece says little about its points
      if (points >= 4096) [slowest, before] = [Math.max(i ? slowest : slowest * 0.95, Math.min(ms / points, before)), ms / points]
    }
  // The number of pieces was rounded, and the first one of a square picture was twice as large as meant
  for (const [width, height] of [[464, 464], [600, 200], [1000, 333], [90, 1200], [990, 893], [2399, 1601]] as const) {
    p = await pieces()
    take(p, 300, 300, 3, 0.1, 0)
    assert.ok(take(p, width, height, 1, 0.1, 0)[0]!.points <= 98304, `${width} by ${height}`)
  }
  // Times are never even
  for (let seed = 1; seed < 40; seed++) {
    p = await pieces()
    let x = seed
    const odd = (): number => 0.5 + ((x = (x * 16807) % 2147483647) / 2147483647) * 1.5
    const ms = longest([...take(p, 1440, 960, 6, 10, SILICONE, odd), ...take(p, 2400, 1600, 6, 10, SILICONE, odd)])
    assert.ok(ms < 900, `seed ${seed}: a piece took ${ms} ms`)
  }
})

test('a fast graphics card does not work in tiny pieces', async () => {
  const p = await pieces()
  // What the screen has shown before somebody saves a picture
  take(p, 1440, 960, 20, 4, 0.1)
  // Each piece costs 4 ms before it begins: 234 of them for the first sample would be a second
  const count = (): number => take(p, 2400, 1600, 1, 4, 0.1).length
  assert.ok(count() <= 48)
  // One long moment changes nothing for the next picture. After three in a row, the pieces grow again within the same one
  take(p, 2400, 1600, 1, 4, 0.1, (i) => (i === 3 ? 100 : 1))
  assert.ok(count() <= 48)
  const few = (long: number, most: number): void => {
    const all = take(p, 2400, 1600, 80, 4, 0.1, (_, s) => (s >= 10 && s < 10 + long ? 100 : 1), true)
    const last = all.at(-1)!.points
    assert.ok(all.length < 80 * most && last > 60000, `${all.length} pieces, the last one of ${last} points`)
  }
  few(1, 24)
  few(3, 60)
  for (let i = 0; i < 4; i++) take(p, 2400, 1600, 12, 4, 0.1, undefined, true)
  assert.ok(count() <= 48, `${count()} pieces`)
})
