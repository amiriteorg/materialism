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

/** Takes a picture on a card that needs `start` ms for each piece and `each` µs for each point. Gives the time of every piece. */
function take(p: Pieces, width: number, height: number, samples: number, start: number, each: number): number[] {
  const times: number[] = []
  p.setSize(width, height)
  p.setDesiredMsPerTile(100)
  p.reset()
  p.needsUpdatePredicting()
  for (let s = 0; s < samples; s++)
    for (let i = 0, count = 1; i < count; i++) {
      const { columns, rows } = p.nextTile()
      count = columns * rows
      times.push(start + ((width * height) / count / 1000) * each)
      p.setLastTraceTime(times.at(-1)!, columns, rows)
    }
  return times
}

test('a slow graphics card gets a small piece first, also when only easy materials were seen before', async () => {
  // What silicone and oak took on a Radeon 890M
  const [silicone, oak] = [7, 1.1]
  assert.ok(take(await pieces(), 2400, 1600, 3, 4, silicone)[0]! < 150)
  const p = await pieces()
  take(p, 1440, 960, 8, 4, oak)
  const first = take(p, 2400, 1600, 3, 4, silicone)[0]!
  assert.ok(first < 400, `the first piece took ${first} ms`)
  // Not even after a picture in which there was nearly nothing to do
  for (let i = 0; i < 9; i++) take(p, 1440, 960, 8, 1, 0.05)
  const next = take(p, 2400, 1600, 3, 4, silicone)[0]!
  assert.ok(next < 1000, `the first piece took ${next} ms`)
})

test('a fast graphics card does not work in tiny pieces', async () => {
  const p = await pieces()
  take(p, 720, 480, 4, 4, 0.1)
  // Each piece costs 4 ms before it begins: 234 of them for the first sample would be a second
  const count = (): number => take(p, 2400, 1600, 1, 4, 0.1).length
  assert.ok(count() <= 40)
  // One long moment is forgotten again
  const { columns, rows } = p.nextTile()
  p.setLastTraceTime(2000, columns, rows)
  assert.ok(count() > 200)
  for (let i = 0; i < 6; i++) take(p, 2400, 1600, 2, 4, 0.1)
  assert.ok(count() <= 40)
})
