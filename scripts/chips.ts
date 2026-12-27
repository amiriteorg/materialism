// Photographs the materials of the library: node scripts/chips.ts [id ...]
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PRESETS } from '../src/core/materials.ts'
import type { Lab } from '../src/lab.ts'
import { openPage } from './browser.ts'

const root = new URL('..', import.meta.url).pathname
const only = process.argv.slice(2)
const wanted = PRESETS.filter((p) => only.length === 0 || only.includes(p.id) || only.includes(p.family)).map((p) => p.id)
const out = join(root, 'public/chips')
mkdirSync(out, { recursive: true })
const bytes = (url: string): Buffer => Buffer.from(url.split(',')[1]!, 'base64')
const o = await openPage('lab.html', { width: 900, height: 600 })
await o.page.waitForFunction(() => 'lab' in window)
const step = readFileSync(join(root, 'samples/chip.step')).toString('base64')
const shape = await o.page.evaluate(async (data) => {
  const { lab } = window as unknown as { lab: Lab }
  const chips = await lab.chips(`data:application/step;base64,${data}`)
  Object.assign(window, { chips })
  return chips.shape()
}, step)
writeFileSync(join(root, 'public/samples/chip.bin'), bytes(shape))
for (const id of wanted) {
  const url = await o.page.evaluate((id) => (window as unknown as { chips: Awaited<ReturnType<Lab['chips']>> }).chips.take(id, 384), id)
  const png = join(out, `${id}.png`)
  writeFileSync(png, bytes(url))
  execFileSync('cwebp', ['-quiet', '-q', '86', '-alpha_q', '95', png, '-o', join(out, `${id}.webp`)])
  unlinkSync(png)
  process.stdout.write(`${id} `)
}
console.log(o.errors.filter((e) => !e.includes('404')).slice(0, 5).join('\n'))
await o.close()
