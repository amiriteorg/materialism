// Opens the finished program from dist/ with its real policy and does the main things once: npm run build, then
// node tests/build.ts [folder] [webgl]. The window test uses the development version and tests much more.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const [folder = join(tmpdir(), 'materialism'), kind] = process.argv.slice(2)
mkdirSync(folder, { recursive: true })
const root = new URL('..', import.meta.url).pathname
const server = await preview({ root, preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' })
const { port } = server.httpServer.address() as { port: number }
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: kind === 'webgl' ? ['--disable-features=WebGPU', '--enable-gpu', '--ignore-gpu-blocklist'] : ['--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
if (kind === 'webgl') await page.addInitScript(() => Object.defineProperty(navigator, 'gpu', { value: undefined }))
const said: string[] = []
const asked = new Set<string>()
page.on('console', (m) => void (m.type() === 'error' || m.type() === 'warning' ? said.push(`${m.type()}: ${m.text()}`) : 0))
page.on('pageerror', (e) => void said.push(`error: ${e.message}`))
page.on('response', (r) => void (r.status() >= 400 ? said.push(`${r.status()}: ${r.url()}`) : 0))
page.on('request', (r) => void (/^(blob|data):/.test(r.url()) ? 0 : asked.add(new URL(r.url()).host)))
const samples = (n: number): Promise<unknown> =>
  page.waitForFunction((n) => { const m = /^(\d+) of|Finished/.exec(document.querySelector('.progress')?.textContent ?? ''); return !!m && (!m[1] || Number(m[1]) >= n) }, n, { timeout: 180000 })
try {
  let t = Date.now()
  await page.goto(`http://127.0.0.1:${port}/`)
  await samples(1)
  console.log(`first picture after ${((Date.now() - t) / 1000).toFixed(1)} s`)
  await samples(60)
  console.log(`60 samples after ${((Date.now() - t) / 1000).toFixed(1)} s`)
  await page.screenshot({ path: join(folder, `smoke${kind ?? ''}.png`) })

  // A style is a filter of the browser, which the policy must let through
  await page.locator('.modes').getByRole('button', { name: 'Film' }).click()
  await page.getByRole('button', { name: 'Black and white' }).click()
  assert.match(await page.locator('.picture').evaluate((x) => getComputedStyle(x).filter), /grade-now/)
  await page.screenshot({ path: join(folder, `smoke${kind ?? ''}-style.png`) })
  await page.locator('.modes').getByRole('button', { name: 'Materials' }).click()

  t = Date.now()
  await page.locator('.file').click()
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('menuitem', { name: 'Open a file' }).click()])
  await chooser.setFiles({ name: 'mine.step', mimeType: 'model/step', buffer: readFileSync(join(root, 'samples/radio.step')) })
  // The sample has another style now, so the program asks about it
  await page.getByRole('button', { name: "Don't save" }).click()
  await page.waitForFunction(() => /mine\.step: 26 parts/.test(document.querySelector('.note')?.textContent ?? ''), undefined, { timeout: 90000 })
  await page.waitForTimeout(300)
  await samples(20)
  console.log(`a STEP file after ${((Date.now() - t) / 1000).toFixed(1)} s`)
  await page.screenshot({ path: join(folder, `smoke${kind ?? ''}-step.png`) })

  await page.getByRole('button', { name: 'Render', exact: true }).click()
  await page.getByText('Draft', { exact: true }).click()
  t = Date.now()
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 400000 }), page.getByRole('button', { name: 'Save the picture' }).click()])
  await file.saveAs(join(folder, `smoke${kind ?? ''}-saved.png`))
  console.log(`a draft of 2400 by 1600 after ${((Date.now() - t) / 1000).toFixed(1)} s`)

  await page.goto(`http://127.0.0.1:${port}/about.html`)
  await page.locator('iframe').scrollIntoViewIfNeeded()
  const turned = page.frameLocator('iframe').getByRole('slider', { name: 'Table radio' })
  await turned.press('ArrowRight')
  assert.equal(await turned.getAttribute('aria-valuetext'), '15°')
  await page.waitForTimeout(500)
  await page.screenshot({ path: join(folder, `smoke${kind ?? ''}-about.png`), fullPage: true })
  assert.ok((await (await fetch(`http://127.0.0.1:${port}/licences.txt`)).text()).includes('Open CASCADE'))
  assert.deepEqual([...asked], [`127.0.0.1:${port}`], 'it asked another address for something')
  // With WebGL, MuTracer sometimes binds a table one moment before it is filled. Chrome says so, and the picture is right
  assert.deepEqual(said.filter((x) => !(kind === 'webgl' && x === 'warning: WebGL: INVALID_ENUM: texImage2D: invalid format')), [])
  console.log('ok')
} catch (e) {
  console.log(said)
  await page.screenshot({ path: join(folder, `smoke${kind ?? ''}-wrong.png`) })
  throw e
} finally {
  await browser.close()
  await server.close()
}
