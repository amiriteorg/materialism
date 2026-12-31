// Does the jobs of README.md in the real program, with mouse and keyboard, in the Chrome on this computer:
// npm run test:window [-- folder [job ...]]. It needs a graphics card, so it isn't part of `npm test`.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { crc32, deflateSync } from 'node:zlib'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { Download, Page } from 'playwright-core'
import { unzipSync } from 'three/examples/jsm/libs/fflate.module.js'
import { isKnown, openPage } from '../scripts/browser.ts'
import { BALL, SIZE, blocks, exr, hdr, threeParts, twins } from './files.ts'

const [folder = join(tmpdir(), 'materialism'), ...only] = process.argv.slice(2)
mkdirSync(folder, { recursive: true })
const root = fileURLToPath(new URL('..', import.meta.url))
const step = readFileSync(join(root, 'samples/radio.step'), 'utf8')

const o = await openPage('', { width: 1440, height: 900 })
const page: Page = o.page
const shot = (name: string): Promise<unknown> => page.screenshot({ path: join(folder, `${name}.png`) })
/** What will be in the saved picture. The canvas is larger: it fills everything between the panels. */
const sheet = page.locator('.sheet').first()
const button = (name: string | RegExp, exact = true) => page.getByRole('button', { name, exact })
const mode = (name: string): Promise<void> => page.locator('.modes').getByRole('button', { name }).click()
const store = <T>(run: string): Promise<T> => page.evaluate(`import('/src/app/store.ts').then((s) => { ${run} })`) as Promise<T>
/** For what the page may never answer. */
const within = <T>(seconds: number, job: Promise<T>): Promise<T> => {
  let late: ReturnType<typeof setTimeout>
  return Promise.race([job, new Promise<never>((_, no) => (late = setTimeout(() => no(new Error(`No answer for ${seconds} s`)), seconds * 1000)))]).finally(() => clearTimeout(late))
}
const settle = async (samples = 40): Promise<void> => {
  await page.waitForTimeout(300)
  await page.waitForFunction((n) => { const m = /^(\d+) of|Finished/.exec(document.querySelector('.progress')?.textContent ?? ''); return !!m && (!m[1] || Number(m[1]) >= n) }, samples, { timeout: 90000 })
}
async function give(open: () => Promise<unknown>, files: { name: string; mimeType: string; buffer: Buffer }[]): Promise<void> {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), open()])
  await chooser.setFiles(files)
}
async function saved(start: () => Promise<unknown>, timeout = 240000): Promise<{ name: string; path: string; url: string; bytes: Buffer }> {
  const [d] = await Promise.all([page.waitForEvent('download', { timeout }) as Promise<Download>, start()])
  const path = join(folder, d.suggestedFilename())
  await d.saveAs(path)
  return { name: d.suggestedFilename(), path, url: d.url(), bytes: readFileSync(path) }
}
const at = async (x: number, y: number): Promise<[number, number]> => {
  const b = (await sheet.boundingBox())!
  return [b.x + b.width * x, b.y + b.height * y]
}
/** Where a part is in the picture, found the way a person does it: by looking. */
async function find(name: string): Promise<[number, number]> {
  const p = await store<[number, number] | null>(`
    const v = s.project.value; const part = Object.values(v.parts).find((x) => x.name === ${JSON.stringify(name)})
    if (!part) return null
    return Promise.all([import('/src/core/camera.ts'), import('/src/core/pick.ts')]).then(([c, k]) => {
      const targets = s.targets()
      const hits = []
      for (let y = 0.02; y < 1; y += 0.02) for (let x = 0.02; x < 1; x += 0.0133) if (k.pick(c.rayAt(s.shown.value.project.camera, x, y, s.aspect.value), targets)?.id === part.id) hits.push([x, y])
      if (hits.length === 0) return null
      const mid = hits.reduce((a, h) => [a[0] + h[0] / hits.length, a[1] + h[1] / hits.length], [0, 0])
      return hits.sort((a, b) => Math.hypot(a[0] - mid[0], a[1] - mid[1]) - Math.hypot(b[0] - mid[0], b[1] - mid[1]))[0]
    })`)
  assert.ok(p, `${name} can't be seen`)
  return at(...p)
}
const click = async (name: string, modifiers: ('Shift')[] = []): Promise<void> => {
  const [x, y] = await find(name)
  for (const m of modifiers) await page.keyboard.down(m)
  await page.mouse.click(x, y)
  for (const m of modifiers) await page.keyboard.up(m)
}
async function drag(from: [number, number], to: [number, number], pause = 0): Promise<void> {
  await page.mouse.move(...from)
  await page.mouse.down()
  await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { steps: 6 })
  await page.mouse.move(...to, { steps: 6 })
  if (pause) await page.waitForTimeout(pause)
  await page.mouse.up()
}
/** Chooses something in the menu, and leaves the project behind without saving it if the program asks. */
const menu = async (item: string, answer: string | null = "Don't save"): Promise<void> => {
  await page.locator('.file').click()
  await page.getByRole('menuitem', { name: item }).click()
  await page.waitForTimeout(200)
  if (answer && (await page.getByRole('button', { name: answer, exact: true }).last().isVisible())) await page.getByRole('button', { name: answer, exact: true }).last().click()
}
const openFiles = (files: Parameters<typeof give>[1]): Promise<void> => give(() => menu('Open a file', null), files)
const saveProject = (): ReturnType<typeof saved> => saved(() => menu('Save project', null))
const addLabel = (files: Parameters<typeof give>[1]): Promise<void> => give(() => page.locator('.labels').getByRole('button', { name: 'Add a label or logo' }).click(), files)
const sampleAgain = async (): Promise<void> => {
  await mode('Materials')
  await menu('Open the sample')
  await page.waitForTimeout(100)
  await page.waitForFunction(() => !document.querySelector('.busy') && !document.querySelector('dialog[open]'), undefined, { timeout: 60000 })
  await page.waitForFunction(() => !!document.querySelector('.sample') && document.querySelectorAll('.tree .part').length > 5, undefined, { timeout: 60000 })
}
const chip = async (name: string): Promise<[number, number]> => {
  await page.getByPlaceholder('Find a material').fill(name)
  const b = (await page.locator('.chip').first().boundingBox())!
  return [b.x + b.width / 2, b.y + 40]
}
const materialOf = (name: string): Promise<string> => store(`const p = s.project.value; const part = Object.values(p.parts).find((x) => x.name === ${JSON.stringify(name)}); return p.materials[s.currentLook.value.assign[part.id]].name`)
const slide = async (label: string, value: string, panel = '.settings'): Promise<void> => {
  const field = page.locator(panel).getByRole('textbox', { name: new RegExp(`^${label}(,|$)`) })
  await field.fill(value)
  await field.press('Enter')
}
const surface = () => page.getByRole('combobox', { name: /^Surface/ })
/** The colours of a saved picture at some places, from 0 to 1. */
const look = (bytes: Buffer, places: [number, number][]): Promise<{ width: number; height: number; colors: number[][] }> =>
  page.evaluate(
    async ({ data, places }) => {
      const image = await createImageBitmap(await (await fetch(`data:image/*;base64,${data}`)).blob())
      const c = new OffscreenCanvas(image.width, image.height)
      const g = c.getContext('2d', { willReadFrequently: true })!
      g.drawImage(image, 0, 0)
      return { width: image.width, height: image.height, colors: places.map(([x, y]) => [...g.getImageData(Math.floor(x * (image.width - 1)), Math.floor(y * (image.height - 1)), 1, 1).data]) }
    },
    { data: bytes.toString('base64'), places },
  )

const colorsAt = look

/** How many points along the edge of a picture are not exactly the backdrop's colour, and how far off the worst one is. */
const edge = (bytes: Buffer, backdrop: [number, number, number], wide = 40): Promise<{ off: number; worst: number; at: string }> =>
  page.evaluate(
    async ({ data, backdrop, wide }) => {
      const image = await createImageBitmap(await (await fetch(`data:image/*;base64,${data}`)).blob())
      const c = new OffscreenCanvas(image.width, image.height)
      const g = c.getContext('2d', { willReadFrequently: true })!
      g.drawImage(image, 0, 0)
      const px = g.getImageData(0, 0, c.width, c.height).data
      let [off, worst, at] = [0, 0, '']
      for (let y = 0; y < c.height; y++)
        for (let x = 0; x < c.width; x++) {
          if (Math.min(x, y, c.width - 1 - x, c.height - 1 - y) >= wide) continue
          const by = Math.max(...backdrop.map((v, i) => Math.abs(px[(y * c.width + x) * 4 + i]! - v)))
          if (by > 0) off++
          if (by > worst) [worst, at] = [by, `${x}, ${y}`]
        }
      return { off, worst, at }
    },
    { data: bytes.toString('base64'), backdrop, wide },
  )

type Region = [number, number, number, number]
/** The picture as a person sees it on the screen, with the mouse out of the way. */
async function seen(): Promise<Buffer> {
  await page.mouse.move(700, 3)
  await page.waitForTimeout(100)
  return asShown()
}
/** Only the picture: without the buttons, the frame and the numbers that lie on top of it. */
const asShown = (): Promise<Buffer> => sheet.screenshot({ style: '.corner, .tools, .progress, .aim, .note, .corners, .part-name, .lines { visibility: hidden !important }' })
/** The part of the picture around a place of the window. */
async function around([x, y]: [number, number], size = 0.012): Promise<Region> {
  const b = (await sheet.boundingBox())!
  const [u, v] = [(x - b.x) / b.width, (y - b.y) / b.height]
  return [u - size, v - size * 1.5, u + size, v + size * 1.5]
}
/** The mean colour of a region from 0 to 255, how much its points differ from that, and how much they differ from another picture. */
const measure = (bytes: Buffer, region: Region = [0, 0, 1, 1], other: Buffer = bytes, coarse = 1): Promise<{ color: [number, number, number]; spread: number; change: number }> =>
  page.evaluate(
    async ({ files, region: [x0, y0, x1, y1], w, h }) => {
      const [a, b] = (await Promise.all(
        files.map(async (data) => {
          const image = await createImageBitmap(await (await fetch(`data:image/*;base64,${data}`)).blob())
          // Both in the same size, so that a thumbnail can be compared with the picture
          const c = new OffscreenCanvas(w, h)
          const g = c.getContext('2d', { willReadFrequently: true })!
          g.imageSmoothingQuality = 'high'
          g.drawImage(image, 0, 0, w, h)
          return g.getImageData(Math.round(x0 * w), Math.round(y0 * h), Math.max(1, Math.round((x1 - x0) * w)), Math.max(1, Math.round((y1 - y0) * h))).data
        }),
      )) as [Uint8ClampedArray, Uint8ClampedArray]
      const n = a.length / 4
      const color = [0, 0, 0]
      let change = 0
      for (let i = 0; i < a.length; i += 4) for (let k = 0; k < 3; k++) { color[k]! += a[i + k]! / n; change += Math.abs(a[i + k]! - b[i + k]!) / n / 3 }
      let spread = 0
      for (let i = 0; i < a.length; i += 4) for (let k = 0; k < 3; k++) spread += (a[i + k]! - color[k]!) ** 2 / n / 3
      return { color: color as [number, number, number], spread: Math.sqrt(spread), change }
    },
    { files: [bytes, other].map((b) => b.toString('base64')), region, w: 900 / coarse, h: 600 / coarse },
  )
/** How much a picture changes along a line in the window, compared with straight across it. Grain that runs along the line gives less than 1. */
const grainAlong = async (bytes: Buffer, [x, y]: [number, number], [dx, dy]: [number, number]): Promise<number> => {
  const b = (await sheet.boundingBox())!
  return page.evaluate(
    async ({ data, x, y, dx, dy, wide }) => {
      const image = await createImageBitmap(await (await fetch(`data:image/*;base64,${data}`)).blob())
      const c = new OffscreenCanvas(image.width, image.height)
      const g = c.getContext('2d', { willReadFrequently: true })!
      g.drawImage(image, 0, 0)
      const px = g.getImageData(0, 0, c.width, c.height).data
      const k = image.width / wide
      const at = (along: number, across: number): number => {
        const [u, v] = [Math.round((x + dx * along - dy * across) * k), Math.round((y + dy * along + dx * across) * k)]
        const i = (v * c.width + u) * 4
        return px[i]! + px[i + 1]! + px[i + 2]!
      }
      let [along, across] = [0, 0]
      for (let i = -60; i <= 60; i++) for (let j = -10; j <= 6; j++) {
        along += Math.abs(at(i + 4, j) - at(i, j))
        across += Math.abs(at(i, j + 4) - at(i, j))
      }
      return along / across
    },
    { data: bytes.toString('base64'), x: x - b.x, y: y - b.y, dx, dy, wide: b.width },
  )
}
/** The backdrop of the sample, and how much of it is left at a place when it fades. */
const WALL = [0xc9, 0xc1, 0xba] as const
const faded = (fade: number, x: number, y: number): number => {
  const t = Math.min(1, Math.hypot(x - 0.5, y - 0.5) / 0.72 / 1.4)
  return 1 - fade * 0.75 * t * t * (3 - 2 * t)
}
/** How bright the middle of a picture is, in strips of one point by twelve. Grain hardly counts that way, but what is smeared does. */
const strips = (bytes: Buffer): Promise<number[]> =>
  page.evaluate(async (data) => {
    const image = await createImageBitmap(await (await fetch(`data:image/*;base64,${data}`)).blob())
    const g = new OffscreenCanvas(image.width, image.height).getContext('2d', { willReadFrequently: true })!
    g.drawImage(image, 0, 0)
    const [w, h] = [Math.round(image.width * 0.4), Math.floor((image.height * 0.3) / 12)]
    const px = g.getImageData(Math.round(image.width * 0.3), Math.round(image.height * 0.35), w, h * 12).data
    return Array.from({ length: w * h }, (_, n) => { let t = 0; for (let y = 0; y < 12; y++) t += px[((Math.floor(n / w) * 12 + y) * w + (n % w)) * 4 + 1]!; return t / 12 })
  }, bytes.toString('base64'))
/** How alike two pictures are: 1 when one is only brighter than the other, and 0 when they have nothing in common. */
const alike = (a: number[], b: number[]): number => {
  const [x, y] = [a, b].map((v) => { const mean = v.reduce((t, w) => t + w, 0) / v.length; return v.map((w) => w - mean) }) as [number[], number[]]
  const by = (u: number[], v: number[]): number => u.reduce((t, w, i) => t + w * v[i]!, 0)
  return by(x, y) / Math.sqrt(by(x, x) * by(y, y))
}
const text = (name: string, content: string | Uint8Array, mimeType = 'application/octet-stream') => ({ name, mimeType, buffer: Buffer.from(content) })
async function partCount(n: number): Promise<void> {
  await page.waitForFunction((n) => document.querySelectorAll('.tree .part').length === n || document.querySelector('.note[data-bad]'), n, { timeout: 60000 })
  const note = page.locator('.note[data-bad] p')
  assert.equal(await note.count(), 0, (await note.allTextContents()).join())
}
/** Where nothing stands in the way of a wrong answer: the panel that says the picture can't be drawn. */
const isDrawn = async (): Promise<void> => assert.equal(await page.locator('.failed').count(), 0, (await page.locator('.failed').allTextContents()).join())

/** A PNG of 256 by 256 points, from a function of the place. */
function png(at: (x: number, y: number) => [number, number, number]): Buffer {
  const n = 256
  const rows = Buffer.alloc(n * (n * 3 + 1))
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) rows.set(at((x + 0.5) / n, (y + 0.5) / n).map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255)), y * (n * 3 + 1) + 1 + x * 3)
  const chunk = (name: string, data: Buffer): Buffer => {
    const out = Buffer.alloc(12 + data.length)
    out.writeUInt32BE(data.length, 0)
    out.write(name, 4, 'latin1')
    data.copy(out, 8)
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(n, 0)
  head.writeUInt32BE(n, 4)
  head.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}

/** A plate of 100 mm that stands upright and looks towards the viewer, as a GLB with pictures. */
function plate(pictures: Buffer[], material: object): Buffer {
  const numbers = [Float32Array.of(-0.05, 0, 0, 0.05, 0, 0, 0.05, 0.1, 0, -0.05, 0.1, 0), Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1), Float32Array.of(0, 1, 1, 1, 1, 0, 0, 0), Uint32Array.of(0, 1, 2, 0, 2, 3)]
  const pieces = [...numbers.map((a) => Buffer.from(a.buffer)), ...pictures].map((b) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]))
  let at = 0
  const views = pieces.map((b) => ({ buffer: 0, byteOffset: (at += b.length) - b.length, byteLength: b.length }))
  const json = {
    asset: { version: '2.0' },
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'Plate' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 4, type: 'VEC3', min: [-0.05, 0, 0], max: [0.05, 0.1, 0] }, { bufferView: 1, componentType: 5126, count: 4, type: 'VEC3' }, { bufferView: 2, componentType: 5126, count: 4, type: 'VEC2' }, { bufferView: 3, componentType: 5125, count: 6, type: 'SCALAR' }],
    materials: [material],
    textures: pictures.map((_, source) => ({ source })),
    images: pictures.map((_, i) => ({ bufferView: numbers.length + i, mimeType: 'image/png' })),
    buffers: [{ byteLength: at }],
    bufferViews: views,
  }
  const text = Buffer.from(JSON.stringify(json))
  const words = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 32)])
  const head = (...n: number[]): Buffer => Buffer.from(Uint32Array.from(n).buffer)
  return Buffer.concat([head(0x46546c67, 2, 28 + words.length + at, words.length, 0x4e4f534a), words, head(at, 0x004e4942), ...pieces])
}

const jobs: [string, () => Promise<void>][] = [
  [
    'start: a finished picture is there at once, and it is the same as the real one',
    async () => {
      await page.reload()
      const poster = page.locator('.poster')
      await page.waitForFunction(() => (document.querySelector('.poster') as HTMLImageElement | null)?.naturalWidth, undefined, { timeout: 5000, polling: 20 })
      const [large, small] = [(await poster.boundingBox())!, (await sheet.boundingBox())!]
      const middle = (b: typeof large): number[] => [b.x + b.width / 2, b.y + b.height / 2]
      assert.deepEqual([middle(large), large.width], [middle(small), small.width * 1.5], 'it has to lie exactly over the real one')
      assert.ok(middle(small).every(Number.isInteger) && Number.isInteger(small.x) && Number.isInteger(small.y), 'half a point would make it jump')
      const first = await seen()
      await poster.waitFor({ state: 'detached', timeout: 60000 })
      await settle(200)
      // Every nine points together: the poster has more points, so the lines of the wood are finer in it
      const by = (await measure(await seen(), undefined, first, 3)).change
      assert.ok(by < 1.5, `the poster shows something else than the sample: ${by}. Run node scripts/poster.ts`)
      // It goes at once when the camera moves, or the old view would lie over the new one
      await sampleAgain()
      assert.equal(await poster.count(), 1)
      const [x, y] = await at(0.05, 0.1)
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + 40, y, { steps: 3 })
      assert.equal(await poster.count(), 0)
      await page.mouse.up()
    },
  ],
  [
    'open: a STEP file with its parts, and a newer version of it that keeps the materials',
    async () => {
      await openFiles([{ name: 'radio.step', mimeType: 'application/step', buffer: Buffer.from(step) }])
      await page.waitForFunction(() => document.querySelector('.file span')?.textContent === 'radio' && document.querySelectorAll('.tree .part').length === 26, undefined, { timeout: 60000 })
      await settle()
      await drag(await chip('Oak, natural'), await find('Case'))
      await drag(await chip('Copper'), await find('Knob'))
      assert.equal(await materialOf('Case'), 'Oak, natural')
      // The newer file: one part has another name, one has another colour
      const newer = step.replaceAll("'Knob'", "'Volume knob'").replaceAll("'Socket'", "'USB socket'")
      assert.notEqual(newer, step)
      await page.keyboard.press('Escape')
      await give(() => button('Update').click(), [{ name: 'radio-v2.step', mimeType: 'application/step', buffer: Buffer.from(newer) }])
      await page.waitForFunction(() => /renamed/.test(document.querySelector('.note')?.textContent ?? ''), undefined, { timeout: 60000 })
      assert.match((await page.locator('.note p').textContent())!, /26 parts keep their material, 2 renamed/)
      assert.equal(await materialOf('Case'), 'Oak, natural')
      assert.equal(await materialOf('Volume knob'), 'Copper')
      await settle()
      await shot('1-open')
    },
  ],
  [
    'first look: a file of one\'s own gets materials that fit, a clean light, and the next steps',
    async () => {
      const radio = { name: 'radio.step', mimeType: 'application/step', buffer: Buffer.from(step) }
      await menu('New project')
      await openFiles([radio])
      await partCount(26)
      const light = (): Promise<string> => store('return s.currentLight.value.name')
      assert.deepEqual([await materialOf('Screw 1'), await materialOf('Foot 1'), await materialOf('Dial glass'), await materialOf('Strap'), await materialOf('Case')], ['Steel, satin', 'Black rubber', 'Clear glass', 'Leather', 'From the file'])
      assert.equal(await light(), 'Clean studio')
      const greeting = page.locator('.greeting')
      assert.match((await greeting.textContent())!, /Your 26 parts are here.*The materials of \d+ are a guess/s)
      // It isn't a step that can be undone: there is nothing before it
      assert.equal(await button('Undo').isDisabled(), true)
      await settle()
      // The light product stands out from the paper behind it
      const [sky, front] = (await look(await seen(), [[0.06, 0.3], [0.5, 0.62]])).colors
      assert.ok(front![1]! - sky![1]! > 40, `product ${front}, paper ${sky}`)
      await shot('1-first-look')
      await greeting.getByRole('button', { name: 'Light it for me' }).click()
      const more = greeting.getByRole('button', { name: /^See \d more lights/ })
      await more.waitFor({ timeout: 120000 })
      assert.equal(await light(), 'Clean')
      assert.ok(await more.evaluate((b) => b === document.activeElement), 'the keyboard has to stay where it was')
      await button('Undo').click()
      assert.equal(await light(), 'Clean studio')
      await button('Redo').click()
      const colors = greeting.getByRole('button', { name: "Use the file's colours" })
      await colors.click()
      assert.deepEqual([await materialOf('Screw 1'), await materialOf('Strap')], ['From the file', 'From the file'])
      await page.waitForFunction(() => document.activeElement?.closest('.greeting'))
      // One step back brings the guesses and the choice back
      await button('Undo').first().click()
      assert.deepEqual([await materialOf('Screw 1'), await materialOf('Strap')], ['Steel, satin', 'Leather'])
      await colors.click()
      await more.click()
      assert.equal(await page.locator('.tabs').getByRole('button', { name: 'For this product' }).getAttribute('aria-pressed'), 'true')
      assert.equal(await page.locator('.tiles li').count(), 6)
      await mode('Materials')
      assert.equal(await greeting.count(), 0)
      // Lamps that were chosen before there was a product stay
      await menu('New project')
      await store("return void s.useStudio('rim')")
      await openFiles([radio])
      await partCount(26)
      assert.equal(await light(), 'Rim light')
      // Also when they come from a project that has nothing else in it
      await menu('New project')
      const opened = store("s.useStudio('noir'); return import('/src/io/file.ts').then(async (f) => s.openFiles([new File([await f.saveProject(s.project.value, f.noAssets())], 'light.materialism')]))")
      await page.getByRole('dialog').getByRole('button', { name: "Don't save" }).click()
      await opened
      await page.waitForFunction(() => document.querySelectorAll('.tree .part').length === 0 && document.querySelector('.file span')?.textContent === 'Untitled')
      await openFiles([radio])
      await partCount(26)
      assert.equal(await light(), 'Noir')
      // A change of anything else doesn't count as one
      await menu('New project')
      await store('return void s.change({ ...s.project.value, picture: { ...s.project.value.picture, dpi: 200 } })')
      await openFiles([radio])
      await partCount(26)
      assert.equal(await light(), 'Clean studio')
      await sampleAgain()
    },
  ],
  [
    'mesh: an OBJ file without normals or units, beside the first file',
    async () => {
      const box = (n: number, x: number): string => `o Box ${n}\n${[0, 1].flatMap((a) => [0, 1].flatMap((b) => [0, 1].map((c) => `v ${x + a * 0.05} ${b * 0.05} ${c * 0.05}`))).join('\n')}\n${['1 2 4 3', '5 7 8 6', '1 5 6 2', '3 4 8 7', '1 3 7 5', '2 6 8 4'].map((f) => `f ${f.split(' ').map((i) => Number(i) + (n - 1) * 8).join(' ')}`).join('\n')}\n`
      await menu('New project')
      await openFiles([{ name: 'boxes.obj', mimeType: 'text/plain', buffer: Buffer.from(box(1, 0) + box(2, 0.1)) }])
      await page.waitForFunction(() => document.querySelectorAll('.tree .part').length === 2, undefined, { timeout: 30000 })
      const size = await store<number[]>('const b = s.bounds.value; return b.max.map((x, i) => x - b.min[i])')
      assert.ok(size[0]! > 5, `The boxes are ${size} mm`)
      await settle()
      await shot('1-mesh')
      // A newer file with its colours beside it. They have to come along when the first one is updated
      const mtl = box(1, 0).replace('o Box 1', 'mtllib boxes.mtl\no Box 1\nusemtl Red')
      await give(() => button('Update').click(), [text('boxes.obj', mtl), text('boxes.mtl', 'newmtl Red\nKd 1 1 1\nmap_Kd 100%.png\n'), text('100%.png', png(() => [0.8, 0.05, 0.05]))])
      await page.waitForFunction(() => /1 gone/.test(document.querySelector('.note')?.textContent ?? ''), undefined, { timeout: 30000 })
      // The part that was there keeps its material. The one from the file is what a part without one would get
      assert.notEqual(await materialOf('Box 1'), 'Red')
      await give(() => button('Update').click(), [text('boxes.obj', `${mtl}${box(2, 0.1).replace('o Box 2', 'o Box 3\nusemtl Red')}`), text('boxes.mtl', 'newmtl Red\nKd 1 1 1\nmap_Kd 100%.png\n'), text('100%.png', png(() => [0.8, 0.05, 0.05]))])
      await partCount(2)
      assert.equal(await materialOf('Box 3'), 'Red', 'a new part has to bring its material along')
      assert.ok(await store<boolean>("const p = s.project.value; const m = Object.values(p.materials).find((x) => x.name === 'Red'); return !!m.skin?.color && !!s.imageOf(m.skin.color)"), 'and its picture')
      await menu('New project')
      await openFiles([text('boxes.obj', mtl), text('boxes.mtl', 'newmtl Red\nKd 1 1 1\nmap_Kd 100%.png\n'), text('100%.png', png(() => [0.8, 0.05, 0.05]))])
      await partCount(1)
      assert.equal(await materialOf('Box 1'), 'Red')
      await sampleAgain()
    },
  ],
  [
    'copies: many parts of one kind share a row that can be opened',
    async () => {
      const names = ['Plate', ...Array.from({ length: 8 }, (_, i) => (i ? `Bar (${i + 1})` : 'Bar')), 'Rail']
      const obj = names.map((name, n) => `o ${name}\n${[0, 1].flatMap((a) => [0, 1].flatMap((b) => [0, 1].map((c) => `v ${n * 20 + a * 10} ${b * 60} ${c * 10}`))).join('\n')}\n${['1 2 4 3', '5 7 8 6', '1 5 6 2', '3 4 8 7', '1 3 7 5', '2 6 8 4'].map((f) => `f ${f.split(' ').map((i) => Number(i) + n * 8).join(' ')}`).join('\n')}\n`).join('')
      await menu('New project')
      await openFiles([{ name: 'fence.obj', mimeType: 'text/plain', buffer: Buffer.from(obj) }])
      await partCount(3)
      const rows = async (): Promise<string[]> => (await page.locator('.tree .part .row').allTextContents()).map((x) => x.trim())
      const chosen = (): Promise<string[]> => store('const p = s.project.value; return s.chosenParts.value.map((id) => p.parts[id].name)')
      assert.deepEqual(await rows(), ['Plate', 'Bar × 8', 'Rail'])
      assert.equal(await page.locator('.tree header .count').textContent(), '10')
      const all = page.locator('.tree .part').nth(1)
      await all.getByRole('button', { name: 'Bar × 8', exact: true }).click()
      assert.deepEqual(await chosen(), names.slice(1, 9))
      assert.equal(await all.getAttribute('data-on'), 'true')
      // One of them, chosen in the picture, leaves a mark on the closed row
      await store("const p = s.project.value; s.choose([Object.values(p.parts).find((x) => x.name === 'Bar (3)').id])")
      await page.waitForSelector('.tree .part[data-inside]')
      assert.equal(await all.getAttribute('data-on'), null)
      assert.equal(await all.locator('.row').getAttribute('aria-pressed'), 'mixed')
      await shot('1-one-row')
      await button('Open Bar × 8').click()
      assert.deepEqual(await rows(), ['Plate', 'Bar × 8', ...names.slice(1, 9), 'Rail'])
      assert.equal(await page.locator('.tree .part[data-on]').textContent(), 'Bar (3)')
      assert.equal(await page.locator('.tree .part[data-inside]').count(), 0)
      await button('Close Bar × 8').click()
      await button('Hide Bar × 8').click()
      assert.equal(await store<number>('return s.hiddenParts.value.size'), 8)
      assert.equal(await all.getAttribute('data-off'), 'true')
      await button('Undo').click()
      assert.equal(await all.getAttribute('data-off'), null)
      // A search for all of them keeps the one row, and a search for one shows that one
      await page.fill('.tree input', 'bar')
      assert.deepEqual(await rows(), ['Bar × 8'])
      await page.fill('.tree input', '(5)')
      assert.deepEqual(await rows(), ['Bar × 8', 'Bar (5)'])
      // What a search opened can be closed, and that says nothing about the list without it
      await button('Close Bar × 8').click()
      assert.deepEqual(await rows(), ['Bar × 8'])
      await button('Open Bar × 8').click()
      await page.locator('.tree .row').nth(1).click()
      assert.deepEqual(await chosen(), ['Bar (5)'])
      await page.fill('.tree input', '')
      assert.deepEqual(await rows(), ['Plate', 'Bar × 8', 'Rail'])
      await sampleAgain()
    },
  ],
  [
    'twins: a label goes to another part with the same shape, and onto a mirrored one',
    async () => {
      await menu('New project')
      await openFiles([text('twins.gltf', twins())])
      await partCount(3)
      await store(`return import('/src/core/project.ts').then((e) => { const p = e.changeLight(s.project.value, { tone: 'true' }); s.change({ ...p, camera: { ...p.camera, position: [0, -20, 700], target: [0, -20, 0], lens: 85 } }) })`)
      const red = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="#d01010"/></svg>'
      await addLabel([text('red.svg', red, 'image/svg+xml')])
      await page.waitForSelector('.aim')
      // A name with a space and a point in it is shown as it is in the file
      const right = 'Right side, no. 2'
      const places = { Left: await find('Left'), [right]: await find(right), Mirrored: await find('Mirrored') }
      const redOnes = async (): Promise<string[]> => {
        await settle(24)
        const picture = await seen()
        const out: string[] = []
        for (const [name, place] of Object.entries(places)) {
          const [r, g] = (await measure(picture, await around(place, 0.004))).color
          if (r > g * 2 && r > 60) out.push(name)
        }
        return out
      }
      await page.mouse.click(...places.Left)
      assert.deepEqual(await redOnes(), ['Left'])
      for (const name of [right, 'Mirrored']) {
        // To exactly the same place on the other part
        await store(`const v = s.project.value; const l = v.labels[0]; s.waitingLabel.value = { label: l.id }; s.placeLabel(Object.values(v.parts).find((x) => x.name === '${name}').id, l.at, l.normal)`)
        assert.deepEqual(await redOnes(), [name])
      }
      await shot('1-twins')
      await sampleAgain()
    },
  ],
  [
    'formats: every other kind of file comes in at its real size, the right way up, and can have a label',
    async () => {
      for (const [name, bytes] of Object.entries(await blocks())) {
        await menu('New project')
        await openFiles([text(name, bytes)])
        await partCount(1)
        const size = await store<number[]>('const b = s.bounds.value; return b.max.map((x, i) => x - b.min[i])')
        assert.ok(size.every((x, i) => Math.abs(x - SIZE[i]!) < 0.01), `${name} is ${size} mm`)
        // From the front, where it is 60 wide and 30 high
        await store(`return import('/src/core/project.ts').then((e) => { const b = s.bounds.value; const m = b.max.map((x, i) => (x + b.min[i]) / 2); const p = e.changeLight(s.project.value, { tone: 'true' }); s.change({ ...p, camera: { ...p.camera, position: [m[0], m[1], m[2] + 300], target: m, lens: 85 } }) })`)
        const red = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="#d01010"/></svg>'
        await addLabel([text('red.svg', red, 'image/svg+xml')])
        await page.waitForSelector('.aim')
        await page.mouse.click(...(await at(0.5, 0.5)))
        const width = await store<number>('return s.project.value.labels[0].width')
        assert.ok(Math.abs(width - 11.2) < 0.2, `${name}: a new label is ${width} mm wide`)
        await page.keyboard.press('Escape')
        await settle(24)
        const picture = await seen()
        // 300 mm away, an 85 mm lens shows 84.7 mm of height
        const mm = (x: number, y: number): Region => { const h = (24 / 85) * 300 - 0; const [u, v] = [0.5 + x / h / 1.5, 0.5 - y / h]; return [u - 0.004, v - 0.006, u + 0.004, v + 0.006] }
        const inside = (await measure(picture, mm(4, 4))).color
        const beside = (await measure(picture, mm(9, 9))).color
        assert.ok(inside[0] > inside[1] * 2, `${name}: the label isn't there, ${inside}`)
        assert.ok(beside[0] < beside[1] * 1.3, `${name}: the label is too large, ${beside}`)
        await isDrawn()
      }
      await shot('1-formats')
      await sampleAgain()
    },
  ],
  [
    'far: through the holes in a logo on the end of a beam of six metres you see the beam',
    async () => {
      await menu('New project')
      const corners = [0, 6000].flatMap((x) => [0, 40].flatMap((y) => [0, 40].map((z) => `v ${x} ${y} ${z}`)))
      const sides = ['1 2 4 3', '5 7 8 6', '1 5 6 2', '3 4 8 7', '1 3 7 5', '2 6 8 4'].map((f) => `f ${f}`)
      await openFiles([text('beam.obj', [...corners, ...sides, ''].join('\n'))])
      await partCount(1)
      const ring = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><path d="M10 10h180v80h-180z M25 25v50h150v-50z" fill="#d01010" fill-rule="evenodd"/></svg>'
      await addLabel([text('ring.svg', ring, 'image/svg+xml')])
      await page.waitForSelector('.aim')
      await store(`const p = Object.values(s.project.value.parts)[0]; s.placeLabel(p.id, [5900, 20, 40], [0, 0, 1]); const v = s.project.value; s.change({ ...v, labels: v.labels.map((l) => ({ ...l, width: 40 })), camera: { ...v.camera, position: [5900, 20, 340], target: [5900, 20, 40], lens: 85 } })`)
      await settle(24)
      const picture = await seen()
      await shot('1-far')
      // 300 mm away, an 85 mm lens shows 127 mm of width
      const [middle, red, beside] = await Promise.all([[0, 0], [17, 0], [27, 0]].map(async ([x, y]) => (await measure(picture, [0.5 + x! / 127 - 0.004, 0.5 - y! / 84.7 - 0.006, 0.5 + x! / 127 + 0.004, 0.5 - y! / 84.7 + 0.006])).color))
      assert.ok(red![0] > red![1] * 2, `the logo isn't there, ${red}`)
      assert.ok(Math.abs(middle![1] - beside![1]) < 6, `through the logo the beam is ${middle}, and next to it ${beside}`)
      await sampleAgain()
    },
  ],
  [
    'stack: a small logo lies on a large one, and one with holes also works for a camera that is far away',
    async () => {
      await menu('New project')
      const corners = [-100, 100].flatMap((x) => [-100, 100].flatMap((y) => [-10, 0].map((z) => `v ${x} ${y} ${z}`)))
      const sides = ['1 2 4 3', '5 7 8 6', '1 5 6 2', '3 4 8 7', '1 3 7 5', '2 6 8 4'].map((f) => `f ${f}`)
      await openFiles([text('plate.obj', [...corners, ...sides, ''].join('\n'))])
      await partCount(1)
      const put = async (name: string, svg: string, at: [number, number], width: number): Promise<void> => {
        await addLabel([text(name, svg, 'image/svg+xml')])
        await page.waitForSelector('.aim')
        await store(`const p = Object.values(s.project.value.parts)[0]; s.placeLabel(p.id, [${at}, 0], [0, 0, 1]); const v = s.project.value; s.change({ ...v, labels: v.labels.map((l, i) => (i === v.labels.length - 1 ? { ...l, width: ${width} } : l)) })`)
      }
      const plain = (color: string): string => `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="${color}"/></svg>`
      await put('large.svg', plain('#1030d0'), [-20, 0], 100)
      await put('small.svg', plain('#d01010'), [-20, 0], 10)
      await put('ring.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><path d="M5 5h90v90h-90z M25 25v50h50v-50z" fill="#d01010" fill-rule="evenodd"/></svg>', [65, 0], 30)
      // 60 m away. No lens is this long, but it shows in full what is a few points large with a real one
      await store(`const v = s.project.value; s.change({ ...v, camera: { ...v.camera, position: [0, 0, 60000], target: [0, 0, 0], lens: 6000 } })`)
      await settle(24)
      const picture = await seen()
      await shot('1-stack')
      // It shows 240 mm of height, and 360 mm of width
      const color = async (x: number, y: number): Promise<[number, number, number]> => (await measure(picture, [0.5 + x / 360 - 0.004, 0.5 - y / 240 - 0.006, 0.5 + x / 360 + 0.004, 0.5 - y / 240 + 0.006])).color
      const [small, large, hole, beside] = [await color(-20, 0), await color(-45, 0), await color(65, 0), await color(90, 0)]
      assert.ok(small[0] > small[2] * 2, `the small logo is hidden under the large one, ${small}`)
      assert.ok(large[2] > large[0] * 2, `the large logo isn't there, ${large}`)
      assert.ok(Math.abs(hole[1] - beside[1]) < 6, `through the ring the plate is ${hole}, and next to it ${beside}`)
      await sampleAgain()
    },
  ],
  [
    'switch: another project opens while a part is chosen, and one that fails leaves the picture alone',
    async () => {
      await settle(8)
      await click('Case')
      await openFiles([text('radio.step', step)])
      await page.waitForFunction(() => document.querySelector('.file span')?.textContent === 'radio' && document.querySelectorAll('.tree .part').length === 26, undefined, { timeout: 60000 })
      await isDrawn()
      await click('Knob')
      await sampleAgain()
      await isDrawn()
      await settle(20)
      assert.ok((await measure(await seen())).spread > 15, 'the picture is empty')
      for (const bad of ['nothing.stl', 'nothing.glb', 'nothing.step', 'nothing.3mf', 'nothing.materialism']) {
        await openFiles([text(bad, 'This is no model')])
        await page.waitForSelector('.note[data-bad]', { timeout: 30000 })
        await button('Close this message').click()
        assert.ok(await page.locator('.sample').count(), `${bad} took the place of the sample`)
      }
      // An iPhone can promise a file and not hand it over
      await page.evaluate(() => {
        const { arrayBuffer } = Blob.prototype
        Blob.prototype.arrayBuffer = function () {
          return this instanceof File && this.name === 'late.step' ? Promise.reject(new DOMException('gone', 'NotFoundError')) : arrayBuffer.call(this)
        }
      })
      await openFiles([text('late.step', step)])
      await page.locator('.note[data-bad]', { hasText: 'Choose it once more' }).waitFor({ timeout: 30000 })
      await button('Close this message').click()
      await isDrawn()
    },
  ],
  [
    'skin: the pictures of a GLB file lie the right way round, and its relief is lit from the right side',
    async () => {
      // Red, green, blue and grey corners, and four buttons that stand out
      const color = png((x, y) => (y < 0.5 ? (x < 0.5 ? [0.8, 0.1, 0.1] : [0.1, 0.6, 0.1]) : x < 0.5 ? [0.1, 0.1, 0.8] : [0.5, 0.5, 0.5]))
      const relief = png((x, y) => {
        const [dx, dy] = [((x * 2) % 1) - 0.5, 0.5 - ((y * 2) % 1)]
        const r = Math.hypot(dx, dy) / 0.35
        const lean = r < 1 ? 0.75 * r : 0
        const l = Math.hypot(dx, dy) || 1
        return [0.5 + (dx / l) * lean * 0.5, 0.5 + (dy / l) * lean * 0.5, 0.5 + Math.sqrt(1 - lean * lean) * 0.5]
      })
      const matt = png(() => [1, 0.9, 0])
      const glb = plate([color, relief, matt], { name: 'Enamel', pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicRoughnessTexture: { index: 2 } }, normalTexture: { index: 1 } })
      // The same plate as an OBJ file, which has its picture beside it and counts from the bottom
      const obj = 'mtllib plate.mtl\no Plate\nv -50 0 0\nv 50 0 0\nv 50 100 0\nv -50 100 0\nvt 0 0\nvt 1 0\nvt 1 1\nvt 0 1\nvn 0 0 1\nusemtl Enamel\nf 1/1/1 2/2/1 3/3/1 4/4/1\n'
      for (const [kind, files] of [
        ['obj', [text('plate.obj', obj), text('plate.mtl', 'newmtl Enamel\nKd 1 1 1\nmap_Kd plate.png\n'), { name: 'plate.png', mimeType: 'image/png', buffer: color }]],
        ['glb', [{ name: 'plate.glb', mimeType: 'model/gltf-binary', buffer: glb }]],
      ] as const) {
        await menu('New project')
        await openFiles([...files])
        await page.waitForFunction(() => document.querySelectorAll('.tree .part').length === 1, undefined, { timeout: 30000 })
        assert.equal(await materialOf('Plate'), 'Enamel')
        // Straight from the front, with one lamp above
        await store(`return Promise.all([import('/src/core/project.ts'), import('/src/core/light.ts')]).then(([e, l]) => {
          let p = s.project.value
          p = e.changeLight(p, { lamps: [{ ...l.newLamp({ turn: 0, height: 80 }), width: 60, tall: 30, power: 6 }], ambient: 0.1, tone: 'true' })
          p = e.setPicture({ ...p, camera: { ...p.camera, position: [0, 50, 600], target: [0, 50, 0], lens: 85 } }, { width: 600, height: 400, format: 'png' })
          s.change(p)
        })`)
        await settle()
        await shot(`1-skin-${kind}`)
        await button('Render').click()
        await page.getByText('Good', { exact: true }).click()
        const picture = await saved(() => button('Save the picture').click())
        // Above and below the middle of each button. 100 mm are this much of the picture's height
        const mm = (24 / 85) * 600
        const places = [[-1, 1], [1, 1], [-1, -1], [1, -1]].flatMap(([x, y]) => [0.6, -0.6].map((up): [number, number] => [0.5 + (x! * 25) / (mm * 1.5), 0.5 - (y! * 25 + up * 17.5) / mm]))
        const colors = (await look(picture.bytes, places)).colors.map((c) => c.slice(0, 3))
        const most = (c: number[]): number => c.indexOf(Math.max(...c))
        const said = `${kind}: ${colors.map((c) => c.join(' ')).join(' | ')}`
        assert.deepEqual([0, 2, 4].map((i) => most(colors[i]!)), [0, 1, 2], `The colours lie in the wrong corners, ${said}`)
        if (kind === 'glb') for (let i = 0; i < 8; i += 2) assert.ok(Math.max(...colors[i]!) > Math.max(...colors[i + 1]!) * 1.15, `The upper side of a button has to be brighter, ${said}`)
      }
      // They are in the project's file too
      const kept = await saveProject()
      await menu('New project')
      await openFiles([{ name: kept.name, mimeType: 'application/zip', buffer: kept.bytes }])
      await page.waitForFunction(() => document.querySelectorAll('.tree .part').length === 1, undefined, { timeout: 30000 })
      const pictures = await store<string>("return new Promise((ok) => setTimeout(() => { const k = Object.values(s.project.value.materials)[0].skin; ok(['color', 'rough', 'metal', 'relief'].map((x) => s.shelf.image(k[x])?.width).join()) }, 500))")
      assert.equal(pictures, '256,256,256,256')
      await sampleAgain()
    },
  ],
  [
    'edge: an even backdrop is even right up to the edge of the picture',
    async () => {
      const found: string[] = []
      for (const [width, height, color] of [[600, 400, '#8d8f92'], [600, 400, '#ffffff'], [1080, 1350, '#17181b'], [1600, 500, '#2f6fb0'], [1000, 1000, '#d8c7a8']] as const) {
        await store(`return import('/src/core/project.ts').then((e) => {
          let p = e.changeLight(s.project.value, { backdrop: 'color', backdropColor: '${color}', fade: 0 })
          const c = p.camera
          p = { ...p, camera: { ...c, position: c.position.map((x, i) => c.target[i] + (x - c.target[i]) * 2.5) } }
          s.change(e.setPicture(p, { width: ${width}, height: ${height}, format: 'png' }))
        })`)
        await settle()
        const n = parseInt(color.slice(1), 16)
        const backdrop: [number, number, number] = [n >> 16, (n >> 8) & 255, n & 255]
        for (const x of await button('Close this message').all()) await x.click()
        const shown = await edge(await seen(), backdrop, 24)
        await button('Render').click()
        await page.getByText('Draft', { exact: true }).click()
        const picture = await saved(() => button('Save the picture').click())
        const kept = await edge(picture.bytes, backdrop)
        found.push(`${width} by ${height} on ${color}: ${shown.worst} on the screen (${shown.at}), ${kept.worst} in the file (${kept.at})`)
        await sampleAgain()
      }
      console.log(`    ${found.join('\n    ')}`)
      // The far end of the floor may show as a hint that nobody can see
      assert.ok(found.every((f) => f.match(/(\d+) (on the screen|in the file)/g)!.every((x) => parseInt(x) <= 3)), found.join('; '))
    },
  ],
  [
    'drag: a material goes onto a part, and its changes show on every part that shares it',
    async () => {
      await settle()
      const plate = await find('Front plate')
      const [x, y] = plate
      const orange = async (): Promise<boolean> => { const [r, , b] = (await measure(await seen(), await around(plate))).color; return r > b * 2 }
      assert.equal(await orange(), false)
      const from = await chip('Anodised orange')
      await page.mouse.move(...from)
      await page.mouse.down()
      await page.mouse.move(x, y, { steps: 10 })
      await page.waitForTimeout(1500)
      assert.notEqual(await materialOf('Front plate'), 'Anodised orange', 'nothing changes before the button is let go')
      await shot('2-trying')
      const trying = (await measure(await asShown(), await around([plate[0] + 24, plate[1] + 24]))).color
      assert.ok(trying[0] > trying[2] * 2, `the picture has to show it before the button is let go, ${trying}`)
      await page.mouse.up()
      await settle(20)
      assert.ok(await orange())
      assert.equal(await materialOf('Front plate'), 'Anodised orange')
      assert.equal(await materialOf('Case'), 'Oak, natural', 'only the part under the pointer changes')
      await click('Button left')
      await click('Button right', ['Shift'])
      await page.mouse.click(...(await chip('Anodised orange')))
      assert.equal(await materialOf('Button right'), 'Anodised orange')
      await click('Front plate')
      await slide('Roughness', '0.8')
      const rough = await store<number[]>(`const p = s.project.value; return Object.values(p.parts).filter((x) => /Button (left|right)|Front plate/.test(x.name)).map((x) => p.materials[s.currentLook.value.assign[x.id]].rough)`)
      assert.deepEqual(rough, [0.8, 0.8, 0.8])
      await page.keyboard.press('ControlOrMeta+z')
      await page.keyboard.press('ControlOrMeta+z')
      assert.equal(await materialOf('Button right'), 'Black, matt')
      await page.keyboard.press('ControlOrMeta+Shift+z')
      assert.equal(await materialOf('Button right'), 'Anodised orange')
    },
  ],
  [
    'sharpen: the picture moves with the mouse and gets clean when it is left alone',
    async () => {
      await sampleAgain()
      await settle(8)
      const before = await store<number[]>('return s.project.value.camera.position')
      const still = await seen()
      const t0 = Date.now()
      await drag(await at(0.05, 0.1), await at(0.35, 0.2))
      const after = await store<number[]>('return s.project.value.camera.position')
      assert.ok(Math.hypot(...before.map((x, i) => x - after[i]!)) > 50)
      await settle(4)
      const first = Date.now() - t0
      const early = await seen()
      await settle(100)
      console.log(`    a picture ${((first) / 1000).toFixed(1)} s after the movement began, 100 samples after ${((Date.now() - t0) / 1000).toFixed(1)} s`)
      await shot('3-turned')
      // Neither the mouse nor a new name is a reason to begin again
      await page.mouse.move(...(await find('Case')))
      await page.mouse.move(...(await find('Strap')))
      await store("return void s.change({ ...s.project.value, name: 'Another name' })")
      await page.waitForTimeout(200)
      assert.ok((await store<number>('return s.theStage().loop.samples')) >= 100, 'the picture began again')
      const hundred = await seen()
      await settle(100000)
      const finished = await seen()
      assert.ok((await measure(still, undefined, finished)).change > 5, 'the picture has to turn')
      const [a, b] = [(await measure(early, undefined, finished)).change, (await measure(hundred, undefined, finished)).change]
      console.log(`    away from the finished picture: ${a.toFixed(2)} of 255 at first, ${b.toFixed(2)} at 100 samples`)
      assert.ok(b < a && b < 2, 'the picture has to get cleaner')
      await button('Show all of the product').click()
    },
  ],
  [
    'light: a lamp lands where the click should shine',
    async () => {
      await sampleAgain()
      await mode('Light')
      await button('Rim light').click()
      // The job "room" does the same with lamps that hang close by
      await page.getByRole('radio', { name: 'Far away' }).click()
      assert.equal(await store('return s.currentLight.value.backdrop'), 'color', 'paper would stand in front of lamps that are far behind it')
      await settle()
      await button('Add a lamp').click()
      await slide('Power', '0')
      const spot = await find('Case')
      await page.mouse.click(...spot)
      await settle(60)
      const dark = await seen()
      const angle = await store<number>(`
        return Promise.all([import('/src/core/light.ts'), import('/src/core/camera.ts'), import('/src/core/pick.ts'), import('/src/core/math.ts')]).then(([l, c, k, m]) => {
          const v = s.project.value; const b = document.querySelector('.sheet').getBoundingClientRect()
          const hit = k.pick(c.rayAt(v.camera, (${spot[0]} - b.left) / b.width, (${spot[1]} - b.top) / b.height, s.aspect.value), s.targets())
          const lamp = s.currentLight.value.lamps.at(-1); const d = l.toDirection(lamp.turn, lamp.height)
          const eye = m.normalize(m.sub(v.camera.position, hit.point)); const half = m.normalize(m.add(d, eye))
          return Math.acos(Math.min(1, Math.abs(m.dot(half, m.normalize(hit.normal))))) * 180 / Math.PI
        })`)
      assert.ok(angle < 0.1, `The highlight misses the spot by ${angle} degrees`)
      await slide('Power', '30')
      await settle(60)
      await shot('4-lamp')
      const lit = await seen()
      const sum = (c: number[]): number => c.reduce((n, x) => n + x, 0)
      const [was0, is0] = [sum((await measure(dark, await around(spot))).color), sum((await measure(lit, await around(spot))).color)]
      assert.ok(is0 > was0 * 1.5 + 30, `it has to get bright where the click was, ${was0} and ${is0}`)
      // A lamp can be moved in the picture of the light too
      const lamp = page.locator('.lamp[data-on]')
      const b = (await lamp.boundingBox())!
      const was = await store<number>('return s.currentLight.value.lamps.at(-1).turn')
      await drag([b.x + b.width / 2, b.y + b.height / 2], [b.x + b.width / 2 + 30, b.y + b.height / 2 + 10])
      assert.notEqual(await store<number>('return s.currentLight.value.lamps.at(-1).turn'), was)
    },
  ],
  [
    'own light: the program hangs the lamps for this product, and measures its brightness',
    async () => {
      await sampleAgain()
      await mode('Light')
      await button('Rim light').click()
      const before = await store<string>('return JSON.stringify(s.currentLight.value)')
      const t0 = Date.now()
      await button('Light it for me').click()
      await page.waitForFunction(() => document.querySelectorAll('.tiles .tile').length === 6, undefined, { timeout: 120000 })
      const took = ((Date.now() - t0) / 1000).toFixed(1)
      assert.equal(await store('return s.currentLight.value.name'), 'Clean')
      await button('Undo').click()
      assert.equal(await store<string>('return JSON.stringify(s.currentLight.value)'), before, 'one step back is the light from before')
      const region: Region = [0.2, 0.2, 0.8, 0.85]
      /** How light the product and the far corners are. */
      const of = async (name: string): Promise<{ product: number; corner: number; bytes: Buffer }> => {
        await page.locator('.tiles').getByRole('button', { name, exact: true }).click()
        // Another kind of backdrop takes the renderer a moment, and until then the old count is there
        await page.waitForTimeout(2000)
        await settle(60)
        await shot(`4-own-${name.toLowerCase().replaceAll(' ', '-')}`)
        const bytes = await seen()
        const mean = async (r: Region): Promise<number> => (await measure(bytes, r)).color.reduce((n, x) => n + x / 3, 0)
        return { product: await mean(region), corner: await mean([0.01, 0.01, 0.1, 0.1]), bytes }
      }
      const said: string[] = []
      const all = new Map<string, Awaited<ReturnType<typeof of>>>()
      for (const name of ['Clean', 'White', 'Strong shape', 'Dark', 'Warm', 'On a colour']) {
        const x = await of(name)
        const lamps = await store<number>('return s.currentLight.value.lamps.length')
        assert.ok(lamps >= 1 && lamps <= 7, `${name} has ${lamps} lamps`)
        assert.ok(x.product > 25, `the product can hardly be seen in "${name}": ${x.product}`)
        for (const [other, y] of all) assert.ok((await measure(x.bytes, undefined, y.bytes)).change > 3, `${name} looks like ${other}`)
        all.set(name, x)
        said.push(`${name} ${lamps} lamps, product ${x.product.toFixed(0)}, corner ${x.corner.toFixed(0)}`)
      }
      console.log(`    ${took} s. ${said.join('; ')}`)
      assert.ok(all.get('White')!.corner > 254.5, `"White" has to stand on pure white, ${all.get('White')!.corner}`)
      assert.ok(all.get('Dark')!.corner < 60, `"Dark" has to be dark behind the product, ${all.get('Dark')!.corner}`)
      // The same product needs no new trial
      await button('Use the best one').click()
      assert.equal(await store('return s.currentLight.value.name'), 'Clean')
      // Measured from both sides, the brightness comes out the same
      const bright: number[] = []
      for (const wrong of ['3', '-2']) {
        await slide('Exposure', wrong)
        await button('Measure the brightness').click()
        for (let i = 0; i < 100 && Math.abs((await store<number>('return s.currentLight.value.exposure')) - Number(wrong)) < 0.05; i++) await page.waitForTimeout(100)
        bright.push(await store<number>('return s.currentLight.value.exposure'))
      }
      assert.ok(Math.abs(bright[0]! - bright[1]!) < 0.15 && Math.abs(bright[0]!) < 1, `measured from +3 and from -2 stops: ${bright.join(' and ')}`)
      await button('All').click()
    },
  ],
  [
    'fading lamp: it is darker below in the room, as it is far away',
    async () => {
      const both = await blocks()
      const shares: number[] = []
      for (const near of [undefined, 1.8]) {
        await menu('New project')
        await openFiles([text('block.obj', both['block.obj']!)])
        await partCount(1)
        await mode('Light')
        // A mirror that stands upright, and a lamp behind the camera that fades downwards
        await store(`return Promise.all([import('/src/core/project.ts'), import('/src/core/materials.ts'), import('/src/core/light.ts')]).then(([e, m, l]) => {
          const b = s.bounds.value; const c = b.max.map((x, i) => (x + b.min[i]) / 2); const far = Math.hypot(...b.max.map((x, i) => x - b.min[i]))
          s.give_({ ...m.preset('chrome'), rough: 0.02 }, Object.keys(s.project.value.parts))
          const lamp = { ...l.newLamp({ turn: 0, height: 0 }), width: 60, tall: 60, power: 1, softness: 0, falloff: 1 }
          const p = e.changeLight(s.project.value, { near: ${near}, lamps: [lamp], ambient: 0, exposure: 0, tone: 'true', shadow: 0, backdrop: 'color', backdropColor: '#808080', image: null })
          s.change({ ...p, camera: { ...p.camera, position: [c[0], c[1], b.max[2] + far * 0.9], target: [c[0], c[1], b.max[2]], lens: 40, fstop: 0 } })
        })`)
        await settle(60)
        await shot(`4-fading-${near ? 'room' : 'far'}`)
        const now = await seen()
        const at = async (y: number): Promise<number> => (await measure(now, [0.48, y, 0.52, y + 0.03])).color[1]
        const [high, low] = [await at(0.33), await at(0.64)]
        console.log(`    ${near ? 'in the room' : 'far away'}: ${high.toFixed(0)} above and ${low.toFixed(0)} below`)
        shares.push(high / low)
      }
      assert.ok(shares.every((x) => x > 1.1), `above by below: ${shares.join(' far away, ')} in the room`)
      await sampleAgain()
    },
  ],
  [
    'camera: a lens, a sharp spot, and a kept view',
    async () => {
      await sampleAgain()
      await mode('Camera')
      await button('Three-quarter').click()
      await page.locator('.settings').getByRole('combobox', { name: 'Lens' }).selectOption('50')
      await page.getByRole('switch', { name: 'Depth of field' }).check()
      await slide('Aperture', '1.4')
      await button('Click what should be sharp').click()
      await page.mouse.click(...(await find('Knob')))
      await settle(100)
      // Without the ring around the sharp spot
      await mode('Materials')
      const blurred = await seen()
      await mode('Camera')
      await page.getByRole('switch', { name: 'Depth of field' }).uncheck()
      await settle(100)
      await mode('Materials')
      const sharp = await seen()
      await mode('Camera')
      writeFileSync(join(folder, '5-blurred.png'), blurred)
      writeFileSync(join(folder, '5-sharp.png'), sharp)
      // Undo brings the blur back, and with another undo the sharp spot goes
      await button('Undo').click()
      const camera = await store<{ lens: number; fstop: number; focus: number[] | null }>('return s.project.value.camera')
      assert.equal(camera.fstop, 1.4)
      await button('Undo').click()
      assert.equal(await store('return s.project.value.camera.focus'), null)
      await button('Redo').click()
      // The knob is sharp, and the far end of the case isn't
      const near = (await measure(blurred, await around(await find('Knob'), 0.012), sharp)).change
      const far = (await measure(blurred, await around(await find('Grille'), 0.05), sharp)).change
      assert.ok(far > near * 1.5 && far > 5, `the blur changes the grille by ${far} and the sharp spot by ${near}`)
      assert.equal(camera.lens, 50)
      assert.ok(camera.focus && camera.focus[2]! > 30)
      await settle(80)
      await button('Keep this view').click()
      await page.waitForFunction(() => document.querySelectorAll('.cameras li img').length === 5)
      const thumb = Buffer.from((await page.locator('.cameras li img').last().getAttribute('src'))!.split(',')[1]!, 'base64')
      const like = await measure(thumb, undefined, await seen())
      assert.ok(like.spread > 15 && like.change < 8, `the small picture has to show the shot: it varies by ${like.spread} and is ${like.change} away from the picture`)
      const update = page.locator('.cameras').getByRole('button', { name: 'Update', exact: true })
      assert.equal(await update.count(), 0, 'nothing changed yet')
      // Another light belongs to the shot too
      await mode('Light')
      await button('Rim light').click()
      await settle(30)
      await mode('Camera')
      await update.click()
      await update.waitFor({ state: 'detached' })
      const darker = Buffer.from((await page.locator('.cameras li img').last().getAttribute('src'))!.split(',')[1]!, 'base64')
      assert.ok((await measure(darker, undefined, thumb)).change > 10, 'the small picture has to show the new light')
      await shot('5-camera')
      await button('Open Hero').click()
      assert.notEqual(await store<number>('return s.project.value.camera.lens'), 50)
      await page.getByRole('button', { name: 'Open Camera 1' }).click()
      assert.equal(await store<number>('return s.project.value.camera.lens'), 50)
    },
  ],
  [
    'presets: each small picture shows what a click on it does, on this product',
    async () => {
      await sampleAgain()
      await settle(24)
      const tiles = page.locator('.tile')
      const ready = async (n: number): Promise<void> => {
        await page.waitForFunction((n) => document.querySelectorAll('.tile').length === n && [...document.querySelectorAll('.tile img')].filter((x) => (x as HTMLImageElement).naturalWidth > 0).length === n, n, { timeout: 60000 })
      }
      /** A tile without its name, as a picture of the same shape as the large one. */
      const tile = async (name: string): Promise<Buffer> => page.locator('.tile', { hasText: name }).locator('.shows').screenshot()
      await mode('Light')
      await ready(13)
      await shot('11-lights')
      // The small pictures leave more room around the product. From the same place the two can be laid on each other
      await store(`return import('/src/core/camera.ts').then(({ frame }) => { const p = s.project.value; s.look({ ...p, camera: { ...frame(p.camera, s.bounds.value, 1.5, 1.2), fstop: 0 } }) })`)
      for (const name of ['Noir', 'Overcast']) {
        const small = await tile(name)
        const other = await tile(name === 'Noir' ? 'Overcast' : 'Noir')
        await button(name).click()
        await settle(60)
        const now = await seen()
        const [right, wrong] = [(await measure(now, undefined, small, 6)).change, (await measure(now, undefined, other, 6)).change]
        assert.ok(right < 12 && wrong > right * 3, `the small picture of ${name} is ${right} away from the large one, another one ${wrong}`)
      }
      await button('Soft studio').click()
      await mode('Camera')
      await page.waitForFunction(() => document.querySelectorAll('.tile').length >= 6, undefined, { timeout: 60000 })
      await ready(await tiles.count())
      await shot('11-views')
      await button('Left').click()
      const { position, target } = await store<{ position: number[]; target: number[] }>('return s.project.value.camera')
      assert.ok(position[0]! < target[0]! - 100 && Math.abs(position[2]! - target[2]!) < 1, `the view from the left is from ${position}`)
      await button('Open Hero').click()
      await settle(60)
      await mode('Film')
      await ready(8)
      await shot('11-styles')
      const plain = await seen()
      await button('Black and white').click()
      const grey = await seen()
      const color = (await measure(grey, await around(await find('Case'), 0.03))).color
      assert.ok(Math.max(...color) - Math.min(...color) < 2, `the case has a colour, ${color}`)
      assert.ok((await measure(grey, undefined, plain)).change > 3)
      // The picture itself doesn't change, so nothing has to begin again
      assert.ok((await store<number>('return s.theStage().loop.samples')) >= 60, 'a style made the picture begin again')
      await sampleAgain()
    },
  ],
  [
    'lenses: a camera draws as its small picture shows, and a click meets what a bent lens draws there',
    async () => {
      await sampleAgain()
      await settle(24)
      await mode('Camera')
      await button('Lenses and film').click()
      await page.waitForFunction(() => document.querySelectorAll('.tile').length === 10 && [...document.querySelectorAll('.tile img')].filter((x) => (x as HTMLImageElement).naturalWidth > 0).length === 10, undefined, { timeout: 60000 })
      await shot('13-lenses')
      const before = await store<{ optics?: unknown; fstop: number }>('return s.project.value.camera')
      assert.equal(before.optics, undefined, 'the sample has a perfect lens')
      for (const name of ['Black and white film', 'Cinema']) {
        const small = await page.locator('.tile', { hasText: name }).locator('.shows').screenshot()
        const other = await page.locator('.tile', { hasText: name === 'Cinema' ? 'Black and white film' : 'Phone' }).locator('.shows').screenshot()
        await button(name).click()
        await settle(80)
        const now = await seen()
        const [right, wrong] = [(await measure(now, undefined, small, 6)).change, (await measure(now, undefined, other, 6)).change]
        assert.ok(right < 8 && wrong > right * 1.5, `the small picture of ${name} is ${right} away from the large one, another one ${wrong}`)
      }
      // The cinema lens bends lines, by the most in the corners. A stronger bend makes that easy to see
      await page.locator('.settings summary', { hasText: 'Lens and film' }).click().catch(() => undefined)
      await store(`const p = s.project.value; s.look({ ...p, camera: { ...p.camera, fstop: 0, optics: { ...p.camera.optics, bend: 0.12, grain: 0 } } })`)
      await settle(60)
      await mode('Materials')
      const bent = await seen()
      for (const name of ['Case', 'Strap', 'Knob']) {
        const place = await find(name)
        await page.mouse.click(...place)
        assert.equal(await store('return s.project.value.parts[s.chosenParts.value[0]].name'), name, 'a click has to meet what is drawn there')
        await page.keyboard.press('Escape')
      }
      // Where the program says the red button is, it is red. A perfect lens draws it somewhere else
      const red = (await measure(bent, await around(await find('Button left'), 0.006))).color
      assert.ok(red[0] > red[1] * 2.5, `the red button isn't where it should be, there is ${red}`)
      await mode('Camera')
      await button('Lenses and film').click()
      await button('Perfect lens').click()
      assert.equal(await store('return s.project.value.camera.optics'), undefined)
      // Three choices are three steps. Moving the camera isn't one
      for (let i = 0; i < 3; i++) await button('Undo').click()
      assert.deepEqual(await store('return s.project.value.camera'), before, 'undo brings the first camera back')
      await button('Views').click()
    },
  ],
  [
    'photographs: a photographed material comes in its size and direction, with depth and traces of use',
    async () => {
      await sampleAgain()
      await settle(24)
      await click('Case')
      await page.getByPlaceholder('Find a material').fill('Oak veneer')
      await page.locator('.chip').first().click()
      assert.equal(await materialOf('Case'), 'Oak veneer, oiled')
      await settle(80)
      const spot = await around(await find('Case'), 0.05)
      const along = await seen()
      assert.ok((await measure(along, spot)).spread > 2, 'the wood has to be seen')
      await page.getByRole('radio', { name: 'Across' }).click()
      await settle(80)
      const across = await seen()
      assert.ok((await measure(across, spot, along)).change > 1.5, 'wood that runs the other way looks different')
      await shot('14-oak')
      // The same photographs lie on the graphics card once, however many materials have them
      const pictures = (): Promise<number> => store('return s.theStage().engine.getDiagnostics().textureAtlas.sourcePixels')
      const one = await pictures()
      await store(`return import('/src/core/materials.ts').then((m) => { const of = (n) => Object.values(s.project.value.parts).filter((x) => x.name === n).map((x) => x.id); s.give_({ ...m.preset('oak-veneer'), finishAngle: 90, color: '#705030', name: 'Dark oak' }, of('Front plate')) })`)
      await settle(30)
      assert.equal(await pictures(), one, 'a second material with the same photograph takes room of its own')
      await button('Undo').click()
      // Traces of use only show on what shines
      await store(`return import('/src/core/materials.ts').then((m) => { const of = (n) => Object.values(s.project.value.parts).filter((x) => x.name === n).map((x) => x.id); s.give_({ ...m.preset('plastic-black-gloss'), marks: 0 }, of('Front plate')); s.choose(of('Front plate')) })`)
      await settle(80)
      const plate = await around(await find('Front plate'), 0.04)
      const clean = await seen()
      await slide('Traces of use', '0.8')
      // Finished, because the noise of an unfinished picture is as large as what is looked for below. It says 400 of 400 before that is taken out
      await settle(100000)
      const used = await seen()
      await shot('14-used')
      assert.ok((await measure(used, plate, clean)).change > 0.5, `fingerprints change the plate by ${(await measure(used, plate, clean)).change}`)
      // Fingers have their own size, whatever size the finish under them has. A piece of 20 mm of them was repeated like tiles
      await store(`return import('/src/core/materials.ts').then((m) => { const of = (n) => Object.values(s.project.value.parts).filter((x) => x.name === n).map((x) => x.id); s.give_({ ...m.preset('plastic-black-gloss'), marks: 0.8, finishSize: 60 }, of('Front plate')) })`)
      await settle(100000)
      const { change: tiled } = await measure(await seen(), plate, used)
      console.log(`    fingerprints change by ${tiled.toFixed(2)} of 255 with the size of the finish`)
      assert.ok(tiled < 0.2, `the fingerprints changed with the size of the finish: ${tiled}`)
      await button('Undo').click()
      // Real depth: the edge of the strap is no longer a straight line
      await store(`return import('/src/core/materials.ts').then((m) => { const of = (n) => Object.values(s.project.value.parts).filter((x) => x.name === n).map((x) => x.id); s.give_({ ...m.preset('leather-pebbled'), finishDepth: 1 }, of('Strap')); s.choose(of('Strap')) })`)
      await settle(80)
      const flat = await seen()
      await page.getByRole('switch', { name: 'Real depth' }).check()
      await settle(80)
      const deep = await seen()
      await shot('14-deep')
      assert.ok((await measure(deep, await around(await find('Strap'), 0.03), flat)).change > 0.5, 'real depth has to be seen')
      await page.evaluate(() => {
        const { createObjectURL } = URL
        const types = Object.assign(window, { types: {} as Record<string, string> }).types
        URL.createObjectURL = (x) => {
          const url = createObjectURL.call(URL, x)
          if (x instanceof Blob) types[url] = x.type
          return url
        }
      })
      const kept = await saveProject()
      assert.equal(kept.name, 'Table radio.materialism')
      const type = await page.evaluate((url) => (window as unknown as { types: Record<string, string> }).types[url], kept.url)
      assert.equal(type, 'application/octet-stream', 'an iPhone adds .zip to the name of a zip')
      // One that an iPhone has saved before, and nothing of it is there any more
      await menu('New project')
      assert.equal(await page.locator('.tree .part').count(), 0)
      await openFiles([{ name: `${kept.name}.zip`, mimeType: 'application/zip', buffer: kept.bytes }])
      await settle(80)
      assert.equal(await materialOf('Case'), 'Oak veneer, oiled')
      assert.ok((await measure(await seen(), undefined, deep)).change < 1, 'the project looks the same after it was opened again')
    },
  ],
  [
    'grain: wood runs along each part, also along a slanted one, and can lie the same way on all',
    async () => {
      const slant = (35 * Math.PI) / 180
      /** A bar of 400 by 40 by 20 mm on the floor, turned around the vertical, or one that stands. */
      const bars: [string, (l: number, w: number, h: number) => number[]][] = [
        ['Sideways', (l, w, h) => [l, h, w + 260]],
        ['Inwards', (l, w, h) => [w + 440, h, 300 - l]],
        ['Slanted', (l, w, h) => [l * Math.cos(slant) + w * Math.sin(slant), h, w * Math.cos(slant) - l * Math.sin(slant) + 160]],
        ['Post', (l, w, h) => [w + 560, l, h + 260]],
      ]
      const obj = bars.map(([name, to], n) => `o ${name}\n${[0, 1].flatMap((a) => [0, 1].flatMap((b) => [0, 1].map((c) => `v ${to(a * 400, c * 40, b * 20).join(' ')}`))).join('\n')}\n${['1 2 4 3', '5 7 8 6', '1 5 6 2', '3 4 8 7', '1 3 7 5', '2 6 8 4'].map((f) => `f ${f.split(' ').map((i) => Number(i) + n * 8).join(' ')}`).join('\n')}\n`).join('')
      await menu('New project')
      await openFiles([{ name: 'bars.obj', mimeType: 'text/plain', buffer: Buffer.from(obj) }])
      await partCount(4)
      await store("return import('/src/core/materials.ts').then((m) => { const all = Object.keys(s.project.value.parts); s.give_({ ...m.preset('cumaru'), marks: 0, edge: 0 }, all) })")
      const ways: Record<string, [number, number]> = { Sideways: [1, 0], Inwards: [0, 1], Slanted: [Math.cos(slant), -Math.sin(slant)], Post: [0, 1] }
      const grain = async (view: string, names: string[]): Promise<Record<string, number>> => {
        await mode('Camera')
        await button(view).click()
        await settle(160)
        const picture = await seen()
        const out: Record<string, number> = {}
        for (const name of names) out[name] = Number((await grainAlong(picture, await find(name), ways[name]!)).toFixed(2))
        return out
      }
      const above = await grain('Top', ['Sideways', 'Inwards', 'Slanted'])
      await shot('14-grain')
      // Paper is even everywhere. Around the place where all three numbers are zero, a ray began too close to it and met it again
      const spots = await store<[number, number][]>("return import('/src/core/camera.ts').then((c) => [[0, 0], [-60, 0], [60, 0]].map(([x, z]) => { const p = c.project(s.shown.value.project.camera, [x, 0, z], s.aspect.value); return [p.x, p.y] }))")
      const paper = await seen()
      const [zero, left, right] = (await Promise.all(spots.map(async (p) => measure(paper, await around(await at(...p), 0.006))))).map((m) => m.color[0]) as [number, number, number]
      console.log(`    the paper is ${zero.toFixed(1)} at zero, ${left.toFixed(1)} and ${right.toFixed(1)} beside it`)
      assert.ok(Math.abs(zero - (left + right) / 2) < 1.5, `the paper isn't even: ${zero} between ${left} and ${right}`)
      const before = await grain('Front', ['Post'])
      console.log(`    along compared with across: ${JSON.stringify({ ...above, ...before })}`)
      for (const [name, v] of Object.entries({ ...above, ...before })) assert.ok(v < 0.85, `the grain doesn't run along ${name}: ${v}`)
      // The same way on all of them, as in projects from before
      await mode('Materials')
      await store("s.choose(Object.values(s.project.value.parts).filter((x) => x.name === 'Inwards').map((x) => x.id))")
      await page.getByRole('switch', { name: 'Follow each part' }).uncheck()
      const same = await grain('Top', ['Sideways', 'Inwards'])
      console.log(`    the same way on all: ${JSON.stringify(same)}`)
      assert.ok(same.Sideways! < 0.85 && same.Inwards! > 1.3, `without following it runs ${JSON.stringify(same)}`)
      await sampleAgain()
    },
  ],
  [
    'inside out: a part whose faces point inwards looks like any other, and so does the back of a sheet',
    async () => {
      const pictures: Record<string, Buffer> = {}
      const which: Record<string, string[]> = { 'plastic-black': ['Block', 'Ball', 'Sheet'], oak: ['Block', 'Ball', 'Sheet'], 'glass-clear': ['Block', 'Ball'], 'silicone-white': ['Block', 'Ball'] }
      await menu('New project')
      for (const side of ['out', 'in']) {
        // The second file takes the place of the first one, so light and camera stay
        await openFiles([text('three.obj', threeParts(side === 'in'))])
        await partCount(3)
        if (side === 'out') {
          // A ball without normals in its file is round, not cut like a stone
          const off = await store<number>(`
            const part = Object.values(s.project.value.parts).find((x) => x.name === 'Ball'); const { positions: p, normals: n } = s.shapeOf(part.shape)
            let worst = 0
            for (let i = 0; i < p.length; i += 3) if (n[i] || n[i + 1] || n[i + 2]) { const r = [0, 1, 2].map((k) => p[i + k] - ${JSON.stringify(BALL)}[k]); worst = Math.max(worst, Math.acos(Math.min(1, (r[0] * n[i] + r[1] * n[i + 1] + r[2] * n[i + 2]) / Math.hypot(...r)))) }
            return worst * 180 / Math.PI`)
          console.log(`    the normals of the ball are at most ${off.toFixed(1)}° off`)
          assert.ok(off < 3, `the ball isn't round: ${off}`)
          await store(`const p = s.project.value; s.change({ ...p, picture: { ...p.picture, width: 720, height: 360 }, camera: { ...p.camera, position: [150, 120, 420], target: [90, 18, 20], lens: 60, fstop: 0 } })`)
        }
        for (const [id, names] of Object.entries(which)) {
          await store(`return import('/src/core/materials.ts').then((m) => { const p = Object.values(s.project.value.parts); const of = (all) => p.filter((x) => all.includes(x.name)).map((x) => x.id); s.give_(m.preset('plastic-grey'), of(['Sheet'])); s.give_(m.preset('${id}'), of(${JSON.stringify(names)})) })`)
          const { bytes } = await saved(() => page.evaluate("import('/src/app/output.ts').then((o) => void o.savePicture('draft'))"))
          pictures[`${id} ${side}`] = bytes
          writeFileSync(join(folder, `15-inside-out-${id}-${side}.png`), bytes)
        }
      }
      for (const id of Object.keys(which)) {
        const { change } = await measure(pictures[`${id} in`]!, undefined, pictures[`${id} out`]!)
        console.log(`    ${id}: ${change.toFixed(2)} of 255 between the two`)
        assert.ok(change < 0.6, `${id} looks different from inside out: ${change}`)
      }
      await sampleAgain()
    },
  ],
  [
    'room: lamps in the room light the near side more, over a sheet of paper',
    async () => {
      await sampleAgain()
      await mode('Light')
      await button('Two softboxes').click()
      await settle(60)
      assert.equal(await store('return s.currentLight.value.backdrop'), 'sweep')
      // From the left only
      await store(`return import('/src/core/project.ts').then((e) => { const l = s.currentLight.value; s.change(e.changeLight(s.project.value, { ambient: 0.05, lamps: [{ ...l.lamps[0], turn: -85, height: 25 }] })) })`)
      const share = async (near: string): Promise<number> => {
        await slide('Distance', near)
        await settle(80)
        const now = await seen()
        const sum = async (x: number): Promise<number> => (await measure(now, [x, 0.9, x + 0.08, 0.97])).color.reduce((n, v) => n + v, 0)
        return (await sum(0.04)) / (await sum(0.88))
      }
      const [close, far] = [await share('1.2'), await share('6')]
      await shot('15-room')
      assert.ok(close > far * 1.1, `the paper is ${close} times as bright on the left with a close lamp, and ${far} times with a far one`)
      // Aimed at a spot, it is mirrored there although it hangs close by
      const spot = await find('Case')
      const where = (): Promise<{ turn: number; height: number }> => store('const l = s.currentLight.value.lamps.at(-1); return { turn: l.turn, height: l.height }')
      await slide('Distance', '4')
      await button('Add a lamp').click()
      // From above the front mirrors the paper. A lamp this far away would hang under the floor, and the program says so
      const first = await where()
      await page.mouse.click(...spot)
      assert.deepEqual(await where(), first, 'a lamp must not go where the paper hides it')
      await button('One colour as backdrop').click()
      assert.notDeepEqual(await where(), first)
      assert.equal(await store('return s.currentLight.value.backdrop'), 'color')
      await button('Undo').click()
      assert.deepEqual(await where(), first)
      // Closer by it is above the floor
      const row = page.locator('.parts').getByRole('button', { name: 'Lamp', exact: true })
      await row.click()
      await slide('Distance', '1.5')
      await row.click()
      await slide('Power', '60')
      await settle(60)
      const unlit = (await measure(await seen(), await around(spot))).color[1]
      await page.mouse.click(...spot)
      await settle(60)
      const lit = (await measure(await seen(), await around(spot))).color[1]
      assert.ok(lit > unlit * 1.2, `it has to get bright where the click was, ${unlit} and ${lit}`)
      const angle = await store<number>(`
        return Promise.all([import('/src/core/light.ts'), import('/src/core/camera.ts'), import('/src/core/pick.ts'), import('/src/core/math.ts')]).then(([l, c, k, m]) => {
          const v = s.project.value; const b = document.querySelector('.sheet').getBoundingClientRect()
          const hit = k.pick(c.rayAt(v.camera, (${spot[0]} - b.left) / b.width, (${spot[1]} - b.top) / b.height, s.aspect.value), s.targets())
          const lamp = s.currentLight.value.lamps.at(-1); const { middle, away } = s.theStage().room(v)
          const d = m.normalize(m.sub(m.add(middle, m.scale(l.toDirection(lamp.turn, lamp.height), away)), hit.point))
          const eye = m.normalize(m.sub(v.camera.position, hit.point)); const half = m.normalize(m.add(d, eye))
          return Math.acos(Math.min(1, Math.abs(m.dot(half, m.normalize(hit.normal))))) * 180 / Math.PI
        })`)
      assert.ok(angle < 0.2, `The highlight misses the spot by ${angle} degrees`)
    },
  ],
  [
    'same: the saved picture is the one on the screen, with a style, darker corners and a backdrop that fades',
    async () => {
      const said: string[] = []
      for (const [name, change, grade] of [
        ['as it is', {}, {}],
        ['much fade', { fade: 1 }, {}],
        ['style', { fade: 0.6 }, { contrast: 0.35, warmth: 0.6, saturation: -0.35, shadows: 0.35, highlights: 0.3, vignette: 0.6 }],
        ['bloom', { fade: 0.35 }, { bloom: 0.8, contrast: -0.4 }],
      ] as const) {
        await sampleAgain()
        await store(`return import('/src/core/project.ts').then((e) => { const p = e.setPicture(e.changeLight(s.project.value, ${JSON.stringify(change)}), { width: 1200, height: 800, format: 'png' }); s.change(e.setGrade(p, ${JSON.stringify(grade)})) })`)
        await settle(150)
        const shown = await seen()
        await button('Render').click()
        await page.getByRole('radio', { name: 'Good' }).click()
        const kept = (await saved(() => button('Save the picture').click())).bytes
        // Nine points together, because the saved picture has more of them
        const all = (await measure(kept, undefined, shown, 3)).change
        const corner = (await measure(kept, [0, 0, 0.08, 0.08], shown, 3)).change
        said.push(`${name}: ${all.toFixed(2)}, in a corner ${corner.toFixed(2)}`)
        assert.ok(all < 1.5 && corner < 2, `the saved picture is another one than on the screen, ${said.at(-1)}`)
      }
      console.log(`    away from the screen, of 255: ${said.join('; ')}`)
      await sampleAgain()
    },
  ],
  [
    'parallel: without perspective the product stays as it is, only its lines run side by side',
    async () => {
      await sampleAgain()
      await mode('Camera')
      await button('Front').click()
      await page.getByRole('combobox', { name: 'How the camera sees' }).selectOption('parallel')
      await settle(100)
      await shot('12-parallel')
      const flat = await seen()
      // Nearer or further along its own line it sees the same, also when it looks at a spot far in front of the product
      const before = await store<unknown>('return s.project.value.camera')
      await store(`return import('/src/core/math.ts').then((m) => { const p = s.project.value; const by = m.scale(m.normalize(m.sub(p.camera.position, p.camera.target)), 3 * m.diagonal(s.bounds.value)); s.look({ ...p, camera: { ...p.camera, position: m.add(p.camera.position, by), target: m.add(p.camera.target, by) } }) })`)
      await settle(100)
      const along = (await measure(await seen(), undefined, flat, 6)).change
      assert.ok(along < 1, `the product is ${along} of 255 different when the camera looks at a spot before it`)
      await store(`s.look({ ...s.project.value, camera: ${JSON.stringify(before)} })`)
      const place = await find('Case')
      // A click meets the part that is shown there
      await mode('Materials')
      await page.mouse.click(...place)
      assert.equal(await store('return s.project.value.parts[s.chosenParts.value[0]].name'), 'Case')
      await page.keyboard.press('Escape')
      // From close by a double-click brings a spot to the middle, and the camera stays on its side
      await store('return import("/src/core/camera.ts").then((c) => s.look({ ...s.project.value, camera: c.zoom(s.project.value.camera, 0.08, 1, 1e6) }))')
      const ahead = (): Promise<number[]> => store('return import("/src/core/math.ts").then((m) => { const c = s.project.value.camera; return m.normalize(m.sub(c.target, c.position)) })')
      const was = await ahead()
      await page.mouse.dblclick(...(await at(0.6, 0.6)))
      const is = await ahead()
      assert.ok(was.reduce((sum, v, i) => sum + v * is[i]!, 0) > 0.9999, `the camera looks along ${is.join()} instead of ${was.join()}`)
      await store(`s.look({ ...s.project.value, camera: ${JSON.stringify(before)} })`)
      await page.keyboard.press('Escape')
      await mode('Camera')
      await page.getByRole('combobox', { name: 'How the camera sees' }).selectOption('perspective')
      await slide('Focal length', '300')
      await settle(100)
      await shot('12-tele')
      const tele = await seen()
      // From far away with a long lens the lines are nearly parallel too, so the two have to be nearly the same
      const by = (await measure(tele, undefined, flat, 6)).change
      // An even place of the front plate. A camera that is too far away makes folds in thin parts
      const even: Region = [0.51, 0.3, 0.58, 0.8]
      const [a, b] = [(await measure(flat, even, tele, 6)).spread, (await measure(tele, even, tele, 6)).spread]
      console.log(`    ${by.toFixed(2)} of 255 away from the picture of a 300 mm lens. The front plate varies by ${a.toFixed(1)}, and by ${b.toFixed(1)} there`)
      assert.ok(by < 4, `the picture with parallel lines is ${by} away from that of a long lens`)
      assert.ok(a < b * 1.5 + 1, `the front plate is uneven: ${a} instead of ${b}`)
      await sampleAgain()
    },
  ],
  [
    'upright: walls stay vertical when the camera looks up or down, and a click still meets what is shown there',
    async () => {
      const files = await blocks()
      await menu('New project')
      await openFiles([text('block.obj', files['block.obj']!)])
      await partCount(1)
      // Without paper, which the glowing block would colour
      await store("return void s.useStudio('softboxes')")
      await store(`return import('/src/core/materials.ts').then((m) => { s.give_(m.preset('glow-red'), Object.keys(s.project.value.parts)) })`)
      await mode('Camera')
      const look = (height: number): Promise<void> => store(`return import('/src/core/math.ts').then((m) => { const p = s.project.value; const b = s.bounds.value; const t = m.middle(b); s.change({ ...p, camera: { ...p.camera, lens: 35, position: m.add(t, [55, ${height}, 95]), target: t } }) })`)
      /** Of many places in the picture, how many show the block where a click finds none, or the other way round. And how far each side of it leans. */
      const compare = async (): Promise<{ wrong: number; on: number; lean: number }> => {
        await settle(40)
        const places: [number, number][] = []
        for (let y = 0.02; y < 1; y += 0.02) for (let x = 0.01; x < 1; x += 0.01) places.push([x, y])
        const hit = await store<boolean[]>(`return Promise.all([import('/src/core/camera.ts'), import('/src/core/pick.ts')]).then(([c, k]) => { const t = s.targets(); return ${JSON.stringify(places)}.map(([x, y]) => !!k.pick(c.rayAt(s.shown.value.project.camera, x, y, s.aspect.value), t)) })`)
        const { colors } = await colorsAt(await seen(), places)
        const red = colors.map(([r, , b]) => r! > b! * 1.3)
        const lean = await store<number>(`return import('/src/core/camera.ts').then((c) => { const b = s.bounds.value; const at = (y) => c.project(s.project.value.camera, [b.max[0], y, b.max[2]], s.aspect.value).x; return Math.abs(at(b.min[1]) - at(b.max[1])) })`)
        return { wrong: red.filter((x, i) => x !== hit[i]).length, on: hit.filter(Boolean).length, lean }
      }
      for (const [height, name] of [[70, 'above'], [-60, 'below']] as const) {
        await page.getByRole('combobox', { name: 'How the camera sees' }).selectOption('perspective')
        await look(height)
        const before = await compare()
        await page.getByRole('combobox', { name: 'How the camera sees' }).selectOption('upright')
        const after = await compare()
        await shot(`12-upright-${name}`)
        console.log(`    from ${name}: ${before.wrong} of ${before.on} points differ, upright ${after.wrong} of ${after.on}. An edge leans by ${(before.lean * 100).toFixed(1)} %, upright ${(after.lean * 100).toFixed(1)} %`)
        assert.ok(after.on > 300, 'the block has to be in the picture')
        assert.ok(after.wrong < after.on * 0.06, `the picture isn't where a click looks for it: ${after.wrong} of ${after.on} points`)
        assert.ok(before.lean > 0.01 && after.lean < 1e-6, `an upright edge leans by ${after.lean}`)
      }
      await page.getByRole('combobox', { name: 'How the camera sees' }).selectOption('perspective')
      await sampleAgain()
    },
  ],
  [
    'units: a surface and a pattern have their size in mm, whatever the file counts in, also after making the model larger',
    async () => {
      const files = await blocks()
      const pictures: Record<string, Buffer> = {}
      // The same block in mm, in metres, and in inches
      for (const name of ['block.obj', 'block.usdz', 'block.3mf']) {
        await menu('New project')
        await openFiles([text(name, files[name]!)])
        await partCount(1)
        // The first light depends on the colour in the file, and only one of these has one
        await store("return void s.useStudio('softboxes')")
        for (const [what, id, change] of [['surface', 'steel-perforated', { finishSize: 12 }], ['pattern', 'plastic-checked', {}], ['placed pattern', 'paint-fade', {}]] as const) {
          await store(`return Promise.all([import('/src/core/materials.ts'), import('/src/core/math.ts')]).then(([m, v]) => { s.give_({ ...m.preset('${id}'), ...${JSON.stringify(change)} }, Object.keys(s.project.value.parts)); const p = s.project.value; const b = s.bounds.value; const t = v.middle(b); s.change({ ...p, camera: { ...p.camera, lens: 85, position: v.add(t, [60, 60, 220]), target: t } }) })`)
          await settle(80)
          const picture = await seen()
          await shot(`12-units-${name.split('.')[1]}-${what.replace(' ', '-')}`)
          if (!pictures[what]) pictures[what] = picture
          else {
            // The files have their zero point at other corners, so the holes and squares lie elsewhere. There are as many of them
            const front: Region = [0.25, 0.4, 0.7, 0.65]
            const [a, b] = [await measure(pictures[what], front), await measure(picture, front)]
            console.log(`    ${what} in ${name}: the front varies by ${b.spread.toFixed(1)}, in mm by ${a.spread.toFixed(1)}`)
            assert.ok(Math.abs(b.spread / a.spread - 1) < 0.12, `the ${what} looks different in ${name}: ${b.spread} instead of ${a.spread}`)
            const { change: by } = await measure(picture, front, pictures[what], 2)
            if (what === 'placed pattern') assert.ok(by < 3, `a pattern with a place in the part has to be the same in ${name}: ${by}`)
          }
        }
      }
      await sampleAgain()
    },
  ],
  [
    'at once: a picture can be saved while the program is still getting its first pattern ready',
    async () => {
      for (const id of ['granite-grey', 'plastic-checked', 'walnut-solid']) {
        // Only the first pattern after opening the page has to wait for the graphics card, so each one gets a new page
        await page.reload()
        const { bytes } = await saved(
          () =>
            page.evaluate(`Promise.all([import('/src/app/store.ts'), import('/src/core/materials.ts'), import('/src/app/output.ts')]).then(async ([s, m, o]) => {
              const until = async (ready) => { for (let i = 0; !ready() && i < 4000; i++) await new Promise((r) => setTimeout(r, 4)) }
              await until(() => s.theStage() && Object.keys(s.project.value.parts).length > 5)
              s.give_(m.preset('${id}'), Object.keys(s.project.value.parts))
              s.change({ ...s.project.value, picture: { ...s.project.value.picture, width: 600, height: 400 } })
              const graphs = () => s.theStage().engine.getDiagnostics()?.materialGraphs?.status
              await until(() => graphs() === 'compiling' && s.theStage().status !== 'preparing' || graphs() === 'ready')
              window.wasReady = graphs()
              void o.savePicture('draft')
            })`),
          60000,
        )
        writeFileSync(join(folder, `12-at-once-${id}.png`), bytes)
        const { spread } = await measure(bytes, [0.3, 0.4, 0.7, 0.7])
        console.log(`    ${id}: the pattern was ${await page.evaluate('window.wasReady')} when the picture was asked for, and the picture varies by ${spread.toFixed(1)}`)
      }
      // The file that draws patterns doesn't come. That only matters to a picture that has one, also when nothing had one before
      const without = await page.context().newPage()
      let asked = 0
      let answer = (): void => {}
      const answered = new Promise<void>((done) => (answer = done))
      await without.route(/materialGraph\/runtime\.js|\/runtime-/, async (r) => {
        asked++
        await answered
        await r.fulfill({ status: 404, contentType: 'text/html', body: '' })
      })
      await without.goto(page.url())
      await without.waitForFunction(() => /^\d\d+ of|Finished/.test(document.querySelector('.progress')?.textContent ?? ''), undefined, { timeout: 60000 })
      const take = (id: string): Promise<string> => without.evaluate(`Promise.all([import('/src/app/store.ts'), import('/src/core/materials.ts'), import('/src/core/project.ts')]).then(async ([s, m, e]) => {
        const p = s.project.value
        const next = '${id}' ? e.assignPreset(p, Object.keys(p.parts), m.preset('${id}')) : p
        return s.theStage().take(next, { width: 300, height: 200, samples: 4, transparent: false, type: 'image/png' }).then((b) => 'a picture', (x) => x.message)
      })`)
      assert.equal(asked, 1, 'the file was asked for')
      // It is still on its way when the picture begins
      const early = take('plastic-checked')
      await without.waitForTimeout(3000)
      answer()
      assert.match(await early, /A part of the program did not load/)
      assert.equal(await take(''), 'a picture')
      assert.equal(await without.locator('.note').count(), 0, 'nothing is missing in this product')
      assert.match(await take('plastic-checked'), /A part of the program did not load/)
      assert.equal(await take(''), 'a picture')
      await without.close()
    },
  ],
  [
    'few samples: small things behind glass are there at once, no line where the floor ends, and the graphics chip may rest',
    async () => {
      try {
        // Fine grey lines on a white plate, as on the scale of a dial, and a sheet of clear glass before them
        const parts: [string, number[], number[]][] = [['Plate', [-60, 0, -8], [60, 80, -6]], ...Array.from({ length: 25 }, (_, i): [string, number[], number[]] => [`Line ${i + 1}`, [-48.25 + i * 4, 10, -6], [-47.75 + i * 4, 70, -5.9]]), ['Window', [-60, 0, 0], [60, 80, 3]]]
        const obj = parts.map(([name, a, b], n) => `o ${name}\n${[a, b].flatMap(([x]) => [a, b].flatMap(([, y]) => [a, b].map(([, , z]) => `v ${x} ${y} ${z}`))).join('\n')}\n${['1 2 4 3', '5 7 8 6', '1 5 6 2', '3 4 8 7', '1 3 7 5', '2 6 8 4'].map((f) => `f ${f.split(' ').map((i) => Number(i) + n * 8).join(' ')}`).join('\n')}\n`).join('')
        await menu('New project')
        await openFiles([text('scale.obj', obj)])
        await page.waitForFunction(() => /27/.test(document.querySelector('.tree header .count')?.textContent ?? ''), undefined, { timeout: 30000 })
        await store(`return Promise.all([import('/src/core/project.ts'), import('/src/core/materials.ts')]).then(([e, m]) => {
          let p = s.project.value
          const of = (x) => Object.values(p.parts).filter((y) => y.name.startsWith(x)).map((y) => y.id)
          for (const [name, id] of [['Plate', 'plastic-white'], ['Line', 'plastic-grey'], ['Window', 'glass-clear']]) p = e.assignPreset(p, of(name), m.preset(id))
          const [x, y] = s.bounds.value.max.map((v, i) => (v + s.bounds.value.min[i]) / 2)
          s.change({ ...p, camera: { ...p.camera, position: [x, y, 400], target: [x, y, 0], lens: 85 } })
        })`)
        const take = async (samples: number): Promise<Buffer> => Buffer.from(await within(120, store<string>(`return s.theStage().take(s.project.value, { width: 900, height: 600, samples: ${samples}, transparent: false, type: 'image/png' }).then((b) => new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.readAsDataURL(b) }))`)), 'base64')
        const [few, many] = [await take(2), await take(200)]
        writeFileSync(join(folder, '12-behind-glass-2.png'), few)
        writeFileSync(join(folder, '12-behind-glass-200.png'), many)
        const like = alike(await strips(few), await strips(many))
        console.log(`    the lines behind the glass at 2 samples and at 200: ${like.toFixed(2)} alike`)
        assert.ok(like > 0.92, 'the lines behind the glass are smeared')

        // While the product is turned there is only the quick picture. Seen from low, the end of the floor is in it
        await sampleAgain()
        await page.waitForFunction(() => !document.querySelector('.poster'), undefined, { timeout: 60000 })
        const [line, quick] = await store<[number, string]>(`
          const st = s.theStage(), { loop } = st, { select } = loop, most = loop.preview.maxSamples
          const { project } = s.shown.value, { camera } = project, d = Math.hypot(...camera.position.map((v, i) => v - camera.target[i]))
          loop.select = () => 'preview'
          loop.preview.maxSamples = 1
          return (async () => {
            let [worst, seen] = [-1, null]
            // Where that end falls between two rows of points it hardly shows, so from several heights
            for (let up = 0.05; up < 0.14; up += 0.0093) {
              st.show({ ...project, camera: { ...camera, position: [camera.target[0], camera.target[1] + d * up, camera.target[2] + d] } }, {})
              await new Promise((ok) => setTimeout(ok, 500))
              await new Promise(requestAnimationFrame)
              const c = document.querySelector('canvas'), copy = new OffscreenCanvas(c.width, c.height), g = copy.getContext('2d')
              g.drawImage(c, 0, 0)
              const w = Math.round(c.width * 0.12), px = g.getImageData(0, 0, w, c.height).data
              const rows = Array.from({ length: c.height }, (_, y) => { let t = 0; for (let i = 0; i < w; i++) t += px[(y * w + i) * 4 + 1] / w; return t })
              const line = Math.max(...rows.slice(4, -4).map((v, i) => Math.abs(v - (rows[i] + rows[i + 8]) / 2)))
              if (line > worst) [worst, seen] = [line, copy]
            }
            Object.assign(loop, { select })
            loop.preview.maxSamples = most
            st.show(project, {})
            const file = new FileReader()
            return [worst, await seen.convertToBlob().then((b) => new Promise((ok) => { file.onload = () => ok(file.result.split(',')[1]); file.readAsDataURL(b) }))]
          })()`)
        writeFileSync(join(folder, '12-quick-from-low.png'), Buffer.from(quick, 'base64'))
        console.log(`    the strongest line across the backdrop is ${line.toFixed(1)} of 255`)
        assert.ok(line < 2, 'there is a line where the floor ends')

        // The large picture doesn't come after a single sample, when it is worse than the quick one
        await settle(40)
        const first = await store<{ samples: number; ms: number }>(`
          const { loop } = s.theStage(), { camera } = s.project.value, frame = () => new Promise(requestAnimationFrame)
          return (async () => {
            for (let i = 1; i <= 12; i++) { s.change({ ...s.project.value, camera: { ...camera, position: camera.position.map((v) => v * (1 + i / 600)) } }); await frame() }
            const from = performance.now()
            if (loop.status !== 'previewing') throw new Error('There was no quick picture')
            while (loop.status === 'previewing' || loop.changing) { if (performance.now() - from > 20000) throw new Error('The large picture never came'); await frame() }
            return { samples: loop.final.samples, ms: performance.now() - from }
          })()`)
        console.log(`    after a move the large picture came with ${first.samples} samples, after ${first.ms.toFixed(0)} ms`)
        assert.ok(first.samples >= 8 || first.ms >= 700, 'the large picture came too early')
        await button('Undo').click()

        // A graphics chip that went slow gets a moment with nothing to do. When that is decided is in rest.test.ts
        await store(`return import('/src/core/rest.ts').then(({ Rests }) => {
          window.restAt = Infinity
          Rests.prototype.at = (samples) => samples >= window.restAt && ((window.restAt = Infinity), true)
        })`)
        /** Begins another view, and waits until the picture rests in it. */
        const resting = (): Promise<unknown> => store(`
          const { camera } = s.project.value, from = performance.now()
          window.restAt = 5
          s.change({ ...s.project.value, camera: { ...camera, position: camera.position.map((v) => v * 1.01) } })
          return new Promise((ok, no) => { const look = () => (s.theStage().resting !== undefined ? ok(null) : performance.now() - from > 20000 ? no(new Error('It never rested')) : requestAnimationFrame(look)); look() })`)
        await resting()
        const paused = await store<number[]>("const { final } = s.theStage().loop, a = final.samples; return new Promise((ok) => setTimeout(() => ok([a, final.samples]), 800))")
        assert.ok(paused[1]! - paused[0]! <= 1, `${paused.join(' and ')} samples: there was no rest`)
        await page.waitForFunction((n) => { const m = /^(\d+) of|Finished/.exec(document.querySelector('.progress')?.textContent ?? ''); return !!m && (!m[1] || Number(m[1]) > n + 20) }, paused[1]!, { timeout: 30000 })
        // Somebody who changes something doesn't wait for that
        await resting()
        const again = await store<number>(`
          const st = s.theStage(), { camera } = s.project.value, from = performance.now()
          s.change({ ...s.project.value, camera: { ...camera, position: camera.position.map((v) => v * 1.02) } })
          return new Promise((ok) => { const look = () => (st.resting === undefined && st.loop._running || performance.now() - from > 5000 ? ok(performance.now() - from) : requestAnimationFrame(look)); look() })`)
        assert.ok(again < 500, `the picture came ${again.toFixed(0)} ms after the change`)
        // While the lamps are tried they have the graphics chip for themselves, also when that began in a rest
        await resting()
        const trial = await within(120, store<{ drew: boolean; after: boolean }>(`
          const { loop } = s.theStage()
          return import('/src/app/autolight.ts').then(async (a) => {
            let drew = false
            const done = a.findLight()
            const look = setInterval(() => (drew ||= loop._running && a.trying.value !== null), 5)
            // Nor does the picture go on when something changes that it can show without new samples, or somebody saves one that fails
            s.saving.value = true
            return import('/src/core/project.ts').then((e) => s.change(e.changeLight(s.project.value, { fade: 0.7 }))).then(() => done).finally(() => (clearInterval(look), (s.saving.value = false))).then(() => ({ drew, after: loop._running }))
          })`))
        assert.deepEqual(trial, { drew: false, after: true })
        // Nor does a picture that is saved. It is the same with a rest in it as without, and can be stopped then
        await resting()
        const without = await take(24)
        const withRest = await within(120, store<[string, number]>(`
          const from = performance.now(); window.restAt = 8
          return s.theStage().take(s.project.value, { width: 900, height: 600, samples: 24, transparent: false, type: 'image/png' }).then((b) => new Promise((ok) => { const r = new FileReader(); r.onload = () => ok([r.result.split(',')[1], performance.now() - from]); r.readAsDataURL(b) }))`))
        assert.ok(withRest[1] >= 1000, `${withRest[1]} ms`)
        assert.equal((await measure(without, undefined, Buffer.from(withRest[0], 'base64'))).change, 0, 'a rest must not change the picture')
        for (const early of [true, false]) {
          const stopped = await within(120, store<[string, number]>(`
            const stop = new AbortController(), { Rests } = await import('/src/core/rest.ts'), { at } = Rests.prototype
            let from
            const end = () => ((from = performance.now()), stop.abort())
            // Just before the rest, or in the middle of it
            Rests.prototype.at = function (samples) { if (samples < 8) return false; ${early} ? end() : setTimeout(end, 100); return true }
            return s.theStage().take(s.project.value, { width: 900, height: 600, samples: 24, transparent: false, type: 'image/png', signal: stop.signal }).then(() => ['made', 0], (e) => [e.name, performance.now() - from]).finally(() => void (Rests.prototype.at = at))`.replace(/^/, 'return (async () => {') + '})()'))
          assert.equal(stopped[0], 'AbortError')
          assert.ok(stopped[1] < 700, `it stopped after ${stopped[1].toFixed(0)} ms`)
        }
      } finally {
        await page.reload()
        await page.waitForFunction(() => document.querySelectorAll('.tree .part').length > 5, undefined, { timeout: 60000 })
      }
      await sampleAgain()
    },
  ],
  [
    'measure: two clicks say how far apart two points of the product are',
    async () => {
      const files = await blocks()
      await menu('New project')
      await openFiles([text('block.obj', files['block.obj']!)])
      await partCount(1)
      // From the front, 300 mm before the middle of the block, where an 85 mm lens shows 84.7 mm of height
      await store(`return import('/src/core/project.ts').then(() => { const b = s.bounds.value; const m = b.max.map((x, i) => (x + b.min[i]) / 2); const p = s.project.value; s.change({ ...p, camera: { ...p.camera, position: [m[0], m[1], b.max[2] + 300], target: [m[0], m[1], b.max[2]], lens: 85 } }) })`)
      await button('Measure from one point to another').click()
      await page.getByText('Click two points of the product').waitFor()
      const h = (24 / 85) * 300
      for (const [from, to, long] of [[[-20, 0], [20, 0], 40], [[-15, -10], [15, 10], Math.hypot(30, 20)]] as const) {
        await page.mouse.click(...(await at(0.5 + from[0] / h / 1.5, 0.5 - from[1] / h)))
        await page.mouse.click(...(await at(0.5 + to[0] / h / 1.5, 0.5 - to[1] / h)))
        const said = parseFloat((await page.locator('.measure output').textContent())!)
        assert.ok(Math.abs(said - long) < 0.4, `${said} mm instead of ${long}`)
      }
      await shot('12-measure')
      await page.keyboard.press('Escape')
      assert.equal(await page.locator('.measure').count(), 0)
      await sampleAgain()
    },
  ],
  [
    'save: a clean picture at print size, with and without a background',
    async () => {
      await sampleAgain()
      await settle(8)
      await store(`return import('/src/core/project.ts').then((e) => s.change(e.changeLight(s.project.value, { fade: 0 })))`)
      await button('Render').click()
      await button('A5').click()
      const t0 = Date.now()
      const full = await saved(() => button('Save the picture').click())
      console.log(`    A5 at 300 points an inch in ${((Date.now() - t0) / 1000).toFixed(0)} s, ${(full.bytes.length / 1e6).toFixed(1)} MB`)
      const a = await look(full.bytes, [[0, 0], [1, 0], [0.5, 0.02]])
      assert.deepEqual([a.width, a.height], [2480, 1653])
      for (const c of a.colors) assert.deepEqual(c, [...WALL, 255], 'the backdrop has exactly its colour')
      assert.equal(full.bytes.readUInt32BE(full.bytes.indexOf('pHYs') + 4), 11811)
      const product = (await look(full.bytes, [[0.4, 0.5], [0.6, 0.55]])).colors
      assert.ok(product.some((c) => c.slice(0, 3).some((x, i) => Math.abs(x - WALL[i]!) > 20)), 'the product has to be in the picture')
      // A backdrop that shows the light mustn't come back in a see-through picture
      await mode('Light')
      await page.getByRole('combobox', { name: 'Backdrop' }).selectOption('light')
      await button('Render').click()
      await button('Web').click()
      await page.getByRole('switch', { name: /See-through/ }).check()
      const clear = await saved(() => button('Save the picture').click())
      const [corner, middle] = (await look(clear.bytes, [[0, 0], [0.5, 0.5]])).colors
      assert.equal(corner![3], 0)
      assert.equal(middle![3], 255)
    },
  ],
  [
    'moving: while something is dragged the picture follows it at once, and it is clean',
    async () => {
      await sampleAgain()
      await settle(60)
      /** Drags from one place to another, takes the picture on the way there, and again when it is finished. */
      const during = async (name: string, from: [number, number], to: [number, number]): Promise<void> => {
        const before = await seen()
        await page.mouse.move(...from)
        await page.mouse.down()
        for (let i = 1; i <= 40; i++) {
          await page.mouse.move(from[0] + ((to[0] - from[0]) * i) / 40, from[1] + ((to[1] - from[1]) * i) / 40)
          await page.waitForTimeout(12)
        }
        await page.waitForTimeout(80)
        const moving = await asShown()
        await page.mouse.up()
        await settle(60)
        const after = await seen()
        writeFileSync(join(folder, `moving-${name}.png`), moving)
        const [moved, grain, soft] = await Promise.all([measure(moving, undefined, before), measure(moving, undefined, after), measure(moving, undefined, after, 6)])
        console.log(`    ${name}: ${moved.change.toFixed(1)} away from where it was, ${grain.change.toFixed(1)} from the finished picture, ${soft.change.toFixed(1)} from a small one of it`)
        assert.ok(moved.change > 2 * soft.change, `${name}: the picture stands still`)
        // Grain is what a small picture doesn't have
        assert.ok(grain.change - soft.change < 2, `${name}: the picture is grainy, ${grain.change - soft.change}`)
      }
      await during('turning', await at(0.1, 0.12), await at(0.25, 0.12))
      await mode('Light')
      const power = (await page.locator('.parts').locator('.slider', { hasText: 'Power' }).first().locator('input[type=range]').boundingBox())!
      await during('light', [power.x + power.width * 0.3, power.y + power.height / 2], [power.x + power.width * 0.5, power.y + power.height / 2])
      await sampleAgain()
    },
  ],
  [
    'steady: what changes while a picture is being made comes after it, and there is one at a time',
    async () => {
      await sampleAgain()
      await settle(8)
      const take = async (meanwhile?: () => Promise<void>): Promise<Buffer> => {
        await button('Render').click()
        await button('Web').click()
        await page.getByText('Draft', { exact: true }).click()
        return (await saved(async () => {
          await button('Save the picture').click()
          await page.locator('.working').waitFor()
          await meanwhile?.()
        })).bytes
      }
      const plain = await take()
      const disturbed = await take(async () => {
        assert.ok(await button('Render').isDisabled(), 'a second picture must not begin')
        await store(`return import('/src/core/project.ts').then((e) => { const p = e.changeLight(s.project.value, { backdropColor: '#103050', exposure: 1 }); s.change({ ...p, camera: { ...p.camera, position: [400, 300, 100] } }); s.useStudio('rim') })`)
      })
      const away = (await measure(disturbed, undefined, plain)).change
      assert.ok(away < 1, `the picture changed while it was made, by ${away} of 255`)
      await page.locator('.working').waitFor({ state: 'detached' })
      await settle(24)
      const now = (await measure(await seen(), undefined, plain)).change
      assert.ok(now > 10, `the change has to show afterwards, ${now}`)
      // Begun in the middle of a movement: afterwards what was only for the saved picture mustn't be on the screen
      const wrong = await store<number>(`
        const stage = s.theStage(); const { loop, engine } = stage; const { display } = loop
        const { update } = engine; const { present } = display
        let clear = false; let wrong = 0
        engine.update = () => { const changed = update(); if (changed) clear = !!stage.passing.clear; return changed }
        display.present = (r) => { const out = present.call(display, r); if (out && clear) wrong++; return out }
        const step = () => new Promise(requestAnimationFrame)
        return (async () => {
          for (let i = 0; i < 300 && !(i > 20 && loop.preview.denoising); i++) {
            const p = s.project.value; const [x, y, z] = p.camera.position
            s.change({ ...p, camera: { ...p.camera, position: [x + 1, y, z] } }, 'test')
            await step()
          }
          if (!loop.preview.denoising) throw new Error('nothing moved')
          await stage.take(s.project.value, { width: 300, height: 200, samples: 4, transparent: true, type: 'image/png' })
          for (let i = 0; i < 60; i++) await step()
          engine.update = update; delete display.present
          return wrong
        })()`)
      assert.equal(wrong, 0, 'the see-through picture was on the screen')
      // Stopped halfway, the program goes on as before
      await button('Render').click()
      await page.getByText('Best', { exact: true }).click()
      await button('Save the picture').click()
      await page.locator('.working').getByRole('button', { name: 'Stop' }).click()
      await page.locator('.working').waitFor({ state: 'detached' })
      await settle(24)
      assert.ok(await button('Render').isEnabled())
      await sampleAgain()
    },
  ],
  [
    'manners: a click that changes nothing begins nothing again, and nothing stays behind that is over',
    async () => {
      await sampleAgain()
      // Nothing to undo is no change, so nobody is asked about it
      await page.keyboard.press('ControlOrMeta+z')
      await menu('New project', null)
      await page.getByText('Drop a CAD or 3D file here').waitFor({ timeout: 3000 })
      await sampleAgain()
      await mode('Light')
      await settle(60)
      const samples = (): Promise<number> => store<number>('return s.theStage().loop.samples')
      const before = await samples()
      const lamp = (await page.locator('.lamp').last().boundingBox())!
      await page.mouse.click(lamp.x + lamp.width / 2, lamp.y + lamp.height / 2)
      await store(`return import('/src/core/project.ts').then((e) => { const l = s.currentLight.value.lamps.at(-1); s.change(e.changeLamp(s.project.value, l.id, { name: 'Another name' })) })`)
      await page.waitForTimeout(500)
      assert.ok((await samples()) >= before, 'the picture began again')
      // The strength of the shadow is only put together again
      const lit = await seen()
      await store(`return import('/src/core/project.ts').then((e) => s.change(e.changeLight(s.project.value, { shadow: 0.2 })))`)
      await page.waitForTimeout(60)
      const bare = await seen()
      assert.ok((await samples()) >= before, 'the shadow made the picture begin again')
      assert.ok((await measure(bare, [0, 0.75, 0.3, 1], lit)).change > 1, 'the shadow has to get weaker')
      await page.waitForTimeout(400)
      assert.ok((await samples()) > before, 'the picture has to go on')
      // After a camera move there is a blurred picture too. It mustn't come up while the shadow changes
      const [px, py] = await at(0.04, 0.5)
      await drag([px, py], [px + 40, py])
      await settle(70)
      await store(`const { loop } = s.theStage(); window.blurs = 0; window.off = loop.on('status', (e) => { if (e.status === 'previewing') window.blurs++ })`)
      for (const shadow of [0.5, 0.9]) {
        await store(`return import('/src/core/project.ts').then((e) => s.change(e.changeLight(s.project.value, { shadow: ${shadow} }), 'shadow'))`)
        await page.waitForTimeout(700)
      }
      assert.equal(await page.evaluate('window.off(), window.blurs'), 0, 'the blurred picture came up')
      await store("return s.theStage().loop.final.fallback === s.theStage().loop.preview ? 1 : Promise.reject(new Error('camera moves have lost their quick picture'))")
      await button('Undo').click()
      await button('Undo').click()
      // Another studio has other lamps, so the click for the old one is over
      await page.getByText('Click the product where this lamp').waitFor()
      await button('Big window').click()
      assert.equal(await page.locator('.aim').count(), 0)
      await mode('Materials')
      await page.locator('.labels').getByText('Materialism').click()
      await button('Put it somewhere else').click()
      await page.locator('.aim').waitFor()
      await button('Delete').click()
      assert.equal(await page.locator('.aim').count(), 0)
      // A picture that nobody chose isn't the pattern
      await click('Front plate')
      const was = await surface().inputValue()
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), surface().selectOption('image')])
      void chooser
      await page.waitForTimeout(200)
      assert.equal(await surface().inputValue(), was)
      await surface().selectOption('hammered')
      assert.equal(await surface().inputValue(), 'hammered')
      // One that takes a moment to read changes only the surface, and what somebody did in the meantime stays
      const slowly = async (meanwhile: string): Promise<void> => {
        const [chooser] = await Promise.all([page.waitForEvent('filechooser'), surface().selectOption('image')])
        await page.evaluate(() => {
          const read = window.createImageBitmap as (...what: unknown[]) => Promise<ImageBitmap>
          Object.assign(window, { createImageBitmap: async (...what: unknown[]) => {
            Object.assign(window, { createImageBitmap: read, reading: true })
            await new Promise((done) => setTimeout(done, 2000))
            return read.apply(window, what)
          } })
        })
        await chooser.setFiles({ name: 'red.png', mimeType: 'image/png', buffer: Buffer.from(png(() => [0.8, 0.05, 0.05])) })
        await page.waitForFunction(() => 'reading' in window)
        await store(meanwhile)
        await page.waitForTimeout(3000)
        await page.evaluate(() => void delete (window as { reading?: true }).reading)
      }
      await slowly("s.change({ ...s.project.value, name: 'Meanwhile' })")
      assert.equal(await surface().inputValue(), 'image')
      assert.equal(await store('return s.project.value.name'), 'Meanwhile')
      await surface().selectOption('hammered')
      // A picture that is a thin line, as a damaged file could have it, is no reason to stop
      await store(`return import('/src/core/project.ts').then((e) => s.change(e.setPicture(s.project.value, { width: 16384, height: 16 })))`)
      await page.waitForTimeout(500)
      await button('Undo').click()
      await settle(24)
      await isDrawn()
      await sampleAgain()
      // And when another model is open by then, the material it was meant for is gone
      await click('Front plate')
      await slowly(`return s.openFiles([new File([${JSON.stringify(threeParts(false))}], 'three.obj')])`)
      assert.deepEqual(await store('return Object.values(s.project.value.parts).map((x) => !!s.shapeOf(x.shape))'), [true, true, true])
      await sampleAgain()
    },
  ],
  [
    'label: a logo on a part, with a material of its own',
    async () => {
      await sampleAgain()
      await settle(8)
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><circle cx="100" cy="100" r="96" fill="#d9381e"/><path d="M60 140 100 50l40 90" fill="none" stroke="#fff" stroke-width="22"/></svg>'
      await addLabel([{ name: 'badge.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) }])
      await page.waitForSelector('.aim')
      const b = (await page.locator('.picture').boundingBox())!
      void b
      const first = await find('Case')
      const reddish = async (place: [number, number]): Promise<boolean> => { const [r, g, b] = (await measure(await seen(), await around(place, 0.005))).color; return r > g * 1.7 && r > b * 1.7 }
      assert.equal(await reddish(first), false)
      await page.mouse.click(...first)
      assert.equal(await store<number>('return s.project.value.labels.length'), 2)
      await settle(30)
      assert.ok(await reddish(first), 'the logo has to be where the click was')
      await slide('Width', '26')
      await slide('Metal', '1')
      const l = await store<{ width: number; metal: number; ratio: number }>('return s.project.value.labels.at(-1)')
      assert.deepEqual([l.width, l.metal, l.ratio], [26, 1, 1])
      await settle(80)
      await shot('7-label')
      await slide('Metal', '0')
      // It moves to another part with all of its settings, and the old place is empty again
      await button('Put it somewhere else').click()
      const second = await find('Front plate')
      await page.mouse.click(...second)
      assert.equal(await store<number>('return s.project.value.labels.length'), 2)
      assert.equal(await store<number>('return s.project.value.labels.at(-1).width'), 26)
      await settle(30)
      assert.ok(await reddish(second), 'the logo has to be at its new place')
      assert.equal(await reddish(first), false, 'the logo has to leave its old place')
      await shot('7-label-moved')
    },
  ],
  [
    'library: a changed material is kept, also after the page is loaded again',
    async () => {
      await sampleAgain()
      await settle(8)
      await click('Case')
      const color = page.getByRole('textbox', { name: 'Colour, as a hex number' })
      await color.fill('#2f6f62')
      await color.press('Enter')
      await slide('Roughness', '0.2')
      await surface().selectOption('hammered')
      await slide('Size', '30')
      await page.waitForFunction(() => document.querySelector<HTMLImageElement>('.subject img')?.src.startsWith('blob:'), undefined, { timeout: 60000 })
      await button('Keep in my library').click()
      await settle(60)
      await shot('8-library')
      await page.waitForFunction(() => /in your library/.test(document.querySelector('.note')?.textContent ?? ''))
      // One with a picture of its own, in another project
      await click('Front plate')
      await give(() => surface().selectOption('image'), [text('dots.png', png((x, y) => (Math.hypot(((x * 4) % 1) - 0.5, ((y * 4) % 1) - 0.5) < 0.3 ? [0.9, 0.1, 0.1] : [0.95, 0.95, 0.9])), 'image/png')])
      await page.waitForFunction(() => (document.querySelector('.settings .select select') as HTMLSelectElement | null)?.value === 'image')
      const dots = await materialOf('Front plate')
      await button('Keep in my library').click()
      await page.waitForFunction((name) => (document.querySelector('.note')?.textContent ?? '').startsWith(name), dots)
      await menu('New project')
      await openFiles([text('radio.step', step)])
      await partCount(26)
      await page.locator('.tabs').getByRole('button', { name: 'Mine' }).click()
      await drag(await chip(dots), await find('Front plate'))
      await page.getByPlaceholder('Find a material').fill('')
      await settle(60)
      await shot('8-library-picture')
      const [r, , blue] = (await measure(await seen(), await around(await find('Front plate'), 0.04))).color
      assert.ok(r > blue * 1.15, `the red dots have to be there, ${r} and ${blue}`)
      const packed = unzipSync((await saveProject()).bytes)
      assert.equal(Object.keys(packed).filter((x) => x.startsWith('images/')).length, 1, 'the picture has to be in the project file')
      await sampleAgain()
      // As the version before kept it, without a word about following
      await page.evaluate(`Promise.all([import('/src/app/keep.ts'), import('/src/core/materials.ts')]).then(([k, m]) => { const { follows, ...old } = { ...m.fromPreset(m.preset('cumaru')), id: 'mine-old', name: 'Old rail' }; return k.rework('library', (all) => [...(all ?? []), old]) })`)
      await page.reload()
      await page.waitForFunction(() => document.querySelectorAll('.tree .part').length > 5, undefined, { timeout: 60000 })
      await page.locator('.tabs').getByRole('button', { name: 'Mine' }).click()
      await drag(await (async () => { const b = (await page.locator('.chip').nth(1).boundingBox())!; return [b.x + 44, b.y + 40] as [number, number] })(), await find('Front plate'))
      const m = await store<{ color: string; rough: number; finish: string; finishSize: number }>(`const p = s.project.value; const part = Object.values(p.parts).find((x) => x.name === 'Front plate'); return p.materials[s.currentLook.value.assign[part.id]]`)
      assert.deepEqual([m.color, m.rough, m.finish, m.finishSize], ['#2f6f62', 0.2, 'hammered', 30])
      const old = await store<{ name: string; follows: boolean }>(`const of = () => Object.values(s.project.value.parts).find((x) => x.name === 'Front plate').id; s.give_(s.allPresets.value.find((x) => x.name === 'Old rail'), [of()]); return s.project.value.materials[s.currentLook.value.assign[of()]]`)
      assert.deepEqual([old.name, old.follows], ['Old rail', false], 'what was kept before lies as it did')
    },
  ],
  [
    'sheet: all looks in all shots at once',
    async () => {
      await sampleAgain()
      await settle(8)
      await store(`return import('/src/core/project.ts').then((e) => s.change(e.setPicture(s.project.value, { width: 600, height: 400 })))`)
      await button('Render').click()
      await page.getByRole('radio', { name: 'All looks and cameras' }).click()
      await page.getByRole('radio', { name: 'Draft' }).click()
      await shot('9-all')
      const t0 = Date.now()
      const zip = await saved(() => button('Save all pictures').click(), 400000)
      const names = [...zip.bytes.toString('latin1').matchAll(/PK\x01\x02[\s\S]{42}(Table radio - [^\x00-\x1f]+?\.png)/g)].map((m) => m[1])
      assert.equal(new Set(names).size, 12)
      const files = unzipSync(zip.bytes)
      const pictures = names.map((n) => Buffer.from(files[n!]!))
      for (const [i, one] of pictures.entries()) {
        const a = await look(one, [[0, 0]])
        assert.deepEqual([a.width, a.height], [600, 400])
        assert.ok((await measure(one)).spread > 15, `${names[i]} is empty`)
        for (const other of pictures.slice(0, i)) assert.ok((await measure(one, undefined, other)).change > 1, `${names[i]} is there twice`)
      }
      console.log(`    12 pictures in ${((Date.now() - t0) / 1000).toFixed(0)} s`)
    },
  ],
  [
    'set: every view, light and size in one file',
    async () => {
      await sampleAgain()
      await settle(8)
      await button('Render').click()
      await page.getByRole('radio', { name: 'A whole set' }).click()
      await page.getByRole('radio', { name: 'Draft' }).click()
      const kind = (name: string) => page.locator('.sets').getByRole('button', { name: new RegExp(`^${name}`) })
      const pick = (label: string, name: string | RegExp) => page.getByRole('group', { name: label }).getByRole('button', { name, exact: true })
      await kind('Website').click()
      assert.equal(await kind('Website').getAttribute('aria-pressed'), 'true')
      await shot('9-set')
      // Two views in two lights and two sizes
      await pick('From', 'Back').click()
      await pick('Light', 'As it is now').click()
      await pick('Size', /^Wide/).click()
      await page.getByRole('switch', { name: 'Also a page that visitors turn' }).uncheck()
      assert.equal(await kind('Website').getAttribute('aria-pressed'), 'false')
      assert.match((await page.locator('dialog.save').textContent()) ?? '', /8 pictures in one zip file\./)
      const t0 = Date.now()
      const zip = await saved(() => button('Make the set').click(), 400000)
      assert.equal(zip.name, 'Table radio - pictures.zip')
      const files = unzipSync(zip.bytes)
      const want = ['View', 'Back'].flatMap((v) => ['Light', 'Clean'].flatMap((l) => ['Banner', 'Link preview'].map((x) => `${v} - ${l} - ${x}.jpg`)))
      assert.deepEqual(Object.keys(files).sort(), want.sort())
      const pictures = new Map(Object.entries(files).map(([n, x]) => [n, Buffer.from(x)]))
      for (const [n, bytes] of pictures) {
        const a = await look(bytes, [[0, 0]])
        assert.deepEqual([a.width, a.height], n.includes('Banner') ? [2400, 1000] : [1200, 630], n)
        assert.ok((await measure(bytes)).spread > 8, `${n} is empty`)
        writeFileSync(join(folder, `9-set ${n}`), bytes)
      }
      // The same product from the same side in the same light looks the same in both shapes: as light, in the middle
      const middle = async (n: string): Promise<number> => (await measure(pictures.get(n)!, [0.45, 0.4, 0.55, 0.6])).color.reduce((n, x) => n + x / 3, 0)
      const back = [await middle('Back - Clean - Banner.jpg'), await middle('Back - Clean - Link preview.jpg')]
      assert.ok(Math.abs(back[0]! - back[1]!) < 12, `the back is ${back.join(' and ')}`)
      // The lamps went around with the camera, so the back isn't in the dark
      assert.ok(back[0]! > (await middle('View - Clean - Banner.jpg')) * 0.25, `the back is dark: ${back[0]}`)
      console.log(`    8 pictures in ${((Date.now() - t0) / 1000).toFixed(0)} s`)
      // The picture on the screen goes on afterwards, and the choice is still there
      await settle(20)
      assert.equal(await store('return s.project.value.flow.views.join()'), 'now,back')
    },
  ],
  [
    'web: a page with a product that visitors turn',
    async () => {
      await sampleAgain()
      await settle(8)
      await button('Render').click()
      await page.getByRole('radio', { name: 'Website' }).click()
      await page.getByRole('switch', { name: 'Graphite' }).uncheck()
      await page.getByRole('combobox', { name: 'Pictures in one turn' }).selectOption('24')
      await page.getByRole('combobox', { name: 'Width in pixels' }).selectOption('800')
      await page.getByRole('radio', { name: 'Draft' }).click()
      await shot('9-web')
      const t0 = Date.now()
      const file = await saved(() => button('Save the page').click(), 400000)
      assert.equal(file.name, 'Table radio.html')
      console.log(`    48 pictures in ${((Date.now() - t0) / 1000).toFixed(0)} s, ${(file.bytes.length / 1e6).toFixed(1)} MB`)
      const visitor = await page.context().newPage()
      const wrong: string[] = []
      visitor.on('console', (m) => void (m.type() === 'error' && wrong.push(m.text())))
      visitor.on('pageerror', (e) => void wrong.push(e.message))
      visitor.on('request', (r) => void (/^(file|data):/.test(r.url()) || wrong.push(`asked for ${r.url()}`)))
      try {
        await visitor.setViewportSize({ width: 900, height: 700 })
        await visitor.goto(pathToFileURL(file.path).href)
        const product = visitor.getByRole('slider', { name: 'Table radio' })
        const turned = (): Promise<string | null> => product.getAttribute('aria-valuetext')
        await visitor.waitForFunction(() => document.querySelector('canvas')!.getContext('2d')!.getImageData(400, 260, 1, 1).data[3] === 255)
        const now = async (): Promise<Buffer> => {
          await visitor.waitForTimeout(400)
          return visitor.screenshot({ path: join(folder, `9-web-${await turned()}.png`) })
        }
        const front = await now()
        assert.ok((await measure(front)).spread > 15, 'the page is empty')
        // Three pictures to the right, and held still before letting go, so it isn't thrown
        await visitor.mouse.move(400, 300)
        await visitor.mouse.down()
        await visitor.mouse.move(400 + (900 / 24) * 3, 300, { steps: 6 })
        await visitor.waitForTimeout(120)
        await visitor.mouse.up()
        assert.equal(await turned(), '45°')
        const right = await now()
        assert.ok((await measure(right, undefined, front)).change > 5, 'the product has to turn')
        // Turned to the right, the oak side of the radio comes to where the black grille was
        const brown = async (x: Buffer, region: Region): Promise<number> => { const [r, , b] = (await measure(x, region)).color; return r - b }
        assert.ok((await brown(front, [0.3, 0.4, 0.42, 0.6])) < 20 && (await brown(right, [0.3, 0.4, 0.42, 0.6])) > 50, 'the oak has to come in on the left')
        await visitor.keyboard.press('Home')
        assert.equal(await turned(), '0°')
        // Without the edge, where the line around the chosen part of the page is
        assert.ok((await measure(await now(), [0.1, 0.1, 0.9, 0.8], front)).change < 0.5, 'Home brings back the first picture')
        await visitor.keyboard.press('ArrowLeft')
        assert.equal(await turned(), '345°')
        await visitor.keyboard.press('Home')
        await visitor.getByRole('button', { name: 'Clay' }).click()
        assert.ok((await measure(await now(), undefined, front)).change > 5, 'another look')
        assert.equal(await visitor.getByRole('button').count(), 2)
        // In a small frame on another page the product stays the main thing
        await visitor.setViewportSize({ width: 320, height: 213 })
        assert.ok((await visitor.locator('canvas').boundingBox())!.height > 130, 'the names take the room of the product')
        assert.deepEqual(wrong, [])
      } finally {
        await visitor.close()
      }
    },
  ],
  [
    'film: a product that comes apart while the camera goes around it',
    async () => {
      await sampleAgain()
      await mode('Film')
      await button('Turntable').click()
      await page.getByRole('radio', { name: 'To the left' }).click()
      await slide('Seconds', '2', '.parts')
      await page.getByRole('combobox', { name: 'Per second' }).selectOption('24')
      const ruler = (await page.locator('.ruler').boundingBox())!
      await page.mouse.click(ruler.x + ruler.width / 2, ruler.y + 10)
      await settle(40)
      await shot('10-apart')
      const apart = await seen()
      // A click meets the part where it is shown now, not where it is in the product
      const moved = await find('Strap')
      await page.mouse.click(...moved)
      assert.equal(await store('return s.project.value.parts[s.chosenParts.value[0]].name'), 'Strap')
      await page.keyboard.press('Escape')
      await button('Render').click()
      await page.locator('dialog.save').getByRole('radio', { name: '720p' }).click()
      await page.getByRole('radio', { name: 'Draft' }).click()
      const t0 = Date.now()
      const film = await saved(() => button('Save the film').click(), 400000)
      console.log(`    48 pictures in ${((Date.now() - t0) / 1000).toFixed(0)} s, ${(film.bytes.length / 1e6).toFixed(1)} MB`)
      const v = await page.evaluate(async (data) => {
        const video = document.createElement('video')
        video.muted = true
        video.src = URL.createObjectURL(await (await fetch(`data:video/mp4;base64,${data}`)).blob())
        await new Promise((ok, no) => { video.onloadeddata = ok; video.onerror = () => no(new Error(video.error?.message)) })
        const colors: number[][] = []
        const pictures: string[] = []
        for (const t of [0.02, 1, 1.98, 0.27, 0.52, 0.77]) {
          video.currentTime = t
          await new Promise((ok) => (video.onseeked = ok))
          const c = new OffscreenCanvas(video.videoWidth, video.videoHeight)
          const g = c.getContext('2d', { willReadFrequently: true })!
          g.drawImage(video, 0, 0)
          colors.push([...g.getImageData(10, 10, 1, 1).data])
          const bytes = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer())
          pictures.push(btoa(Array.from(bytes, (x) => String.fromCharCode(x)).join('')))
        }
        return { width: video.videoWidth, height: video.videoHeight, seconds: video.duration, colors, pictures }
      }, film.bytes.toString('base64'))
      assert.deepEqual([v.width, v.height, v.seconds], [1080, 720, 2])
      const [begin, middle, end, ...quarter] = v.pictures.map((x) => Buffer.from(x, 'base64')) as [Buffer, Buffer, Buffer, ...Buffer[]]
      const by = async (a: Buffer, b: Buffer): Promise<number> => (await measure(a, undefined, b)).change
      assert.ok((await measure(begin)).spread > 15, 'the film is empty')
      assert.ok((await by(begin, middle)) > 5, 'the product has to move')
      assert.ok((await by(begin, end)) < (await by(begin, middle)) / 2, 'the film has to end where it began')
      // The picture on the screen stands in the middle of the film
      assert.ok((await by(apart, middle)) < 5, `the film shows something else than the screen: ${await by(apart, middle)}`)
      // The light goes around with the camera, so no side of the product is a dark one
      const wood = async (x: Buffer): Promise<number> => (await measure(x, [0.4, 0.5, 0.6, 0.6])).color[0]
      const bright = [await wood(quarter[1]!), await wood(quarter[2]!), await wood(middle)]
      assert.ok(Math.min(...bright) > 60, `the product gets dark on the way, ${bright}`)
      const wall = WALL.map((x) => x * faded(0.35, 10.5 / 1080, 10.5 / 720))
      for (const c of v.colors) for (const [i, x] of wall.entries()) assert.ok(Math.abs(c[i]! - x) <= 3, `the backdrop is ${c} and should be ${wall}`)
    },
  ],
  [
    'menu: nothing is lost when another project takes the place of this one',
    async () => {
      await menu('New project')
      await page.getByText('Drop a CAD or 3D file here').waitFor()
      await shot('9-new')
      await give(() => page.locator('.nothing').getByRole('button', { name: 'Open a file' }).click(), [{ name: 'radio.step', mimeType: 'application/step', buffer: Buffer.from(step) }])
      await page.waitForFunction(() => document.querySelectorAll('.tree .part').length === 26, undefined, { timeout: 60000 })
      const name = await store<string>('return s.project.value.name')
      const question = page.getByRole('heading', { name: `Save ${name} first?` })
      await menu('New project', null)
      await question.waitFor()
      await shot('9-question')
      await page.keyboard.press('Escape')
      await question.waitFor({ state: 'hidden' })
      assert.equal(await page.locator('.tree .part').count(), 26, 'Escape must keep the project')
      await menu('New project', null)
      const file = await saved(() => page.locator('dialog[open]').getByRole('button', { name: 'Save project' }).click())
      assert.equal(file.name, `${name}.materialism`)
      await page.getByText('Drop a CAD or 3D file here').waitFor()
      // From the saved file: only looking around doesn't make it a changed project
      await openFiles([{ name: file.name, mimeType: 'application/zip', buffer: file.bytes }])
      await page.waitForFunction(() => document.querySelectorAll('.tree .part').length === 26, undefined, { timeout: 60000 })
      await drag(await at(0.05, 0.05), await at(0.2, 0.1))
      await menu('Open the sample', null)
      await page.waitForFunction(() => !!document.querySelector('.sample'), undefined, { timeout: 60000 })
    },
  ],
  [
    'project: saved to a file, opened again, and still there after closing the tab',
    async () => {
      await sampleAgain()
      const file = await saveProject()
      assert.equal(file.name, 'Table radio.materialism')
      const before = await store<string>('return JSON.stringify(s.project.value)')
      // What is changed while the file is being written isn't in it, so it counts as not saved
      await saved(() => store('const written = s.download(); s.change({ ...s.project.value, name: "Later" }); return written'))
      await menu('New project', null)
      await page.locator('dialog[open]').getByRole('button', { name: 'Cancel' }).click()
      await button('Undo').click()
      await saveProject()
      await menu('New project', null)
      await page.waitForFunction(() => document.querySelectorAll('.tree .part').length === 0)
      await openFiles([{ name: file.name, mimeType: 'application/zip', buffer: file.bytes }])
      await page.waitForFunction(() => document.querySelectorAll('.tree .part').length > 5)
      assert.deepEqual(JSON.parse(await store<string>('return JSON.stringify(s.project.value)')), JSON.parse(before))
      await button('Graphite').click()
      await page.waitForTimeout(2000)
      questions.length = 0
      await page.reload()
      await page.waitForFunction(() => document.querySelectorAll('.tree .part').length > 5, undefined, { timeout: 60000 })
      assert.equal(await store<string>('return s.currentLook.value.name'), 'Graphite')
      assert.deepEqual(questions, [], 'nothing is lost, so nobody has to be asked')
      // At once after a change: the browser asks, and the change is there afterwards too
      for (const other of ['Clay', 'Graphite', 'Oak and aluminium', 'Clay']) {
        questions.length = 0
        await button(other).click()
        await page.reload()
        await page.waitForFunction(() => document.querySelectorAll('.tree .part').length > 5, undefined, { timeout: 60000 })
        assert.deepEqual(questions, ['beforeunload'])
        assert.equal(await store<string>('return s.currentLook.value.name'), other)
      }
      // A light that was set up before there is a product stays too. An untouched new project makes room for the sample
      /** The name of the project after the page was loaded again, and the depth of its shadow. */
      const after = async (load: () => Promise<unknown>): Promise<[string, number]> => {
        const before = await page.evaluate(() => performance.timeOrigin)
        await load()
        await page.waitForFunction((before) => performance.timeOrigin > before, before, { timeout: 60000 })
        // waitForFunction would take the promise itself for a yes
        for (const until = Date.now() + 60000; !(await store<boolean>('return s.ready.value')); await page.waitForTimeout(50)) assert.ok(Date.now() < until, 'the program does not start')
        return store("return [s.project.value.name, s.currentLight.value.shadow]")
      }
      const ownLight = (more = ''): Promise<unknown> => store(`return import('/src/core/project.ts').then((e) => { let p = s.project.value; ${more} s.change({ ...e.changeLight(p, { shadow: 0.37 }), name: 'Only a light' }) })`)
      await saveProject()
      await menu('New project')
      await ownLight()
      // The old page is gone before it can answer
      assert.deepEqual(await after(() => store('return s.loadAgain()').catch(() => undefined)), ['Only a light', 0.37])
      await saveProject()
      await page.waitForTimeout(1500)
      assert.deepEqual(await after(() => page.reload()), ['Only a light', 0.37], 'also when it is in a file')
      await menu('New project')
      await page.waitForTimeout(1500)
      assert.equal((await after(() => page.reload()))[0], 'Table radio')
      // The sample without its parts, and with a light of one's own: nothing takes its place without a question
      await ownLight('p = e.removeParts(p, Object.keys(p.parts));')
      for (const again of [false, true]) {
        if (again) assert.deepEqual(await after(() => store('return s.loadAgain()').catch(() => undefined)), ['Only a light', 0.37])
        await openFiles([text('radio.step', step)])
        await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click({ timeout: 10000 })
        assert.deepEqual(await store("return [s.project.value.name, s.currentLight.value.shadow, Object.keys(s.project.value.parts).length]"), ['Only a light', 0.37, 0])
      }
      // What was saved to a file comes back as it was saved, not as it was before
      await store("return import('/src/core/project.ts').then((e) => s.change(e.changeLight(s.project.value, { shadow: 0.74 })))")
      await saveProject()
      assert.deepEqual(await after(() => store('return s.loadAgain()').catch(() => undefined)), ['Only a light', 0.74])
      // A new project that has only a name and a film
      await menu('New project')
      await store("s.change({ ...s.project.value, name: 'Launch', film: { ...s.project.value.film, fps: 60 } })")
      await saveProject()
      assert.equal((await after(() => store('return s.loadAgain()').catch(() => undefined)))[0], 'Launch')
      assert.equal(await store<number>('return s.project.value.film.fps'), 60)
      // What somebody didn't want to save doesn't come back over the sample
      for (const save of [true, false]) {
        await menu('New project', null)
        await store("s.change({ ...s.project.value, name: 'Thrown away' })")
        await page.waitForTimeout(1500)
        if (save) await saveProject()
        await menu('Open the sample', null)
        if (!save) await page.getByRole('dialog').getByRole('button', { name: "Don't save" }).click()
        await page.waitForFunction(() => !!document.querySelector('.sample'), undefined, { timeout: 60000 })
        assert.equal((await after(() => store('return s.loadAgain()').catch(() => undefined)))[0], 'Table radio')
        assert.equal(await store<boolean>('return s.sample.value'), true)
      }
      // Each thing that can be made without a product is asked for, and looking around is not
      await menu('New project', null)
      for (const made of ["flow: { views: ['front'], lights: ['now'], looks: 'now', sizes: ['web'], clear: true, format: 'png', turning: false, film: false }", "looks: [{ ...p.looks[0], name: 'Night' }]", 'looks: [...p.looks, { ...p.looks[0], id: "other" }]', 'camera: { ...p.camera, lens: 50 }', 'grade: { ...p.grade, contrast: 0.7 }', 'picture: { ...p.picture, width: 1080 }']) {
        await store('const p = s.project.value; s.look({ ...p, camera: { ...p.camera, position: [100, 200, 300], target: [1, 2, 3] } })')
        await menu('New project', null)
        assert.equal(await page.locator('dialog[open]').count(), 0, 'only the camera was moved')
        await store(`const p = s.project.value; s.change({ ...p, ${made} })`)
        await menu('New project', null)
        await page.getByRole('dialog').getByRole('button', { name: "Don't save" }).click({ timeout: 5000 })
      }
      // A project with a light whose reader doesn't come, and after it a picture that is broken: the button stays
      await page.route(/EXRLoader/, (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '' }))
      await store(`return import('/src/io/file.ts').then(async (f) => {
        const a = f.noAssets()
        a.images.set('sun', { id: 'sun', name: 'sun.exr', type: '', bytes: new Uint8Array([118, 47, 49, 1]) })
        a.images.set('bad', { id: 'bad', name: 'bad.png', type: 'image/png', bytes: new Uint8Array([1, 2, 3]) })
        const p = s.project.value
        const [l] = p.lights
        await s.openFiles([new File([await f.saveProject({ ...p, lights: [{ ...l, image: 'sun' }, { ...l, id: 'second', image: 'bad' }] }, a)], 'two.materialism')]) })`)
      await page.waitForTimeout(1500)
      assert.match(await page.locator('.note[data-bad]').innerText(), /A part of the program did not load/)
      await page.unroute(/EXRLoader/)
      await after(() => page.getByRole('button', { name: 'Load again' }).click())
      // The storage failed once and works again: then there is nothing to warn of
      await page.evaluate(() => {
        const { transaction } = IDBDatabase.prototype
        IDBDatabase.prototype.transaction = () => { throw new Error('Full') }
        Object.assign(window, { mend: () => (IDBDatabase.prototype.transaction = transaction) })
      })
      await store("s.change({ ...s.project.value, name: 'Kept in the end' })")
      await page.locator('.note[data-bad]', { hasText: "can't keep your project" }).waitFor({ timeout: 5000 })
      await page.evaluate(() => void (window as unknown as { mend(): void }).mend())
      await store("s.change({ ...s.project.value, name: 'Kept in the end 2' })")
      await page.locator('.note').waitFor({ state: 'detached', timeout: 3000 })
      // An older one that is only ready after a newer one has failed doesn't take the warning away
      await page.evaluate(() => {
        const { query } = LockManager.prototype
        LockManager.prototype.query = async function () {
          Object.assign(window, { tidies: true })
          while (!('go' in window)) await new Promise((done) => setTimeout(done, 20))
          LockManager.prototype.query = query
          return query.call(this)
        }
      })
      await store("s.change({ ...s.project.value, name: 'Kept' })")
      await page.waitForFunction(() => 'tidies' in window, undefined, { timeout: 5000 })
      await store("s.change({ ...s.project.value, name: 'Not kept yet' })")
      await page.evaluate(() => {
        const { transaction } = IDBDatabase.prototype
        IDBDatabase.prototype.transaction = () => { throw new Error('Full') }
        Object.defineProperty(document, 'hidden', { value: true, configurable: true })
        document.dispatchEvent(new Event('visibilitychange'))
        IDBDatabase.prototype.transaction = transaction
        Reflect.deleteProperty(document, 'hidden')
      })
      await page.locator('.note[data-bad]', { hasText: "can't keep your project" }).waitFor({ timeout: 5000 })
      await page.evaluate(() => void Object.assign(window, { go: true }))
      await page.waitForTimeout(1500)
      assert.match(await page.locator('.note[data-bad]').innerText(), /can't keep your project/)
      await store("s.change({ ...s.project.value, name: 'Kept in the end 2' })")
      await page.locator('.note').waitFor({ state: 'detached', timeout: 3000 })
      await store("s.sayWhy(new Error('A part of the program did not load. Check your connection, then load the page again.'))")
      assert.equal((await page.locator('.note[data-bad]').innerText()).includes("can't keep your project"), false)
      assert.equal((await after(() => page.getByRole('button', { name: 'Load again' }).click()))[0], 'Kept in the end 2')
      // Something changes while the project is being written: that is kept too before the page goes
      await store("s.sayWhy(new Error('A part of the program did not load. Check your connection, then load the page again.')); s.change({ ...s.project.value, name: 'Written' })")
      await page.evaluate(() => {
        const { transaction } = IDBDatabase.prototype
        IDBDatabase.prototype.transaction = function (...how) {
          IDBDatabase.prototype.transaction = transaction
          void import('/src/app/store.ts' as string).then((s) => s.change({ ...s.project.value, name: 'Changed meanwhile' }))
          return transaction.apply(this, how)
        }
      })
      assert.equal((await after(() => page.getByRole('button', { name: 'Load again' }).click()))[0], 'Changed meanwhile')
      // A project is still being written to a file when the sample takes its place. That says nothing about the sample
      await menu('Open the sample')
      await page.waitForFunction(() => !!document.querySelector('.sample'), undefined, { timeout: 60000 })
      await store(`const { postMessage } = Worker.prototype
        Worker.prototype.postMessage = function (...what) { setTimeout(() => postMessage.apply(this, what), 4000) }
        window.wrote = false
        void s.download().then(() => (window.wrote = true))
        Worker.prototype.postMessage = postMessage
        s.change({ ...s.project.value, name: 'Changed later' })
        window.came = s.openSample()`)
      await page.locator('dialog[open]').getByRole('button', { name: "Don't save" }).click({ timeout: 5000 })
      await store('return window.came')
      assert.deepEqual(await store('return [s.project.value.name, s.sample.value, window.wrote]'), ['Table radio', true, false])
      await page.waitForFunction(() => (window as unknown as { wrote: boolean }).wrote, undefined, { timeout: 30000 })
      await store('window.left = s.startNew()')
      await page.waitForFunction(() => document.querySelectorAll('.tree .part').length === 0, undefined, { timeout: 5000 })
      assert.equal(await page.locator('dialog[open]').count(), 0, 'nobody has changed the sample')
      await store("return import('/src/core/project.ts').then((e) => s.change({ ...e.changeLight(s.project.value, { shadow: 0.37 }), name: 'Changed meanwhile' }))")
      // The sample is a file of the program too
      await page.route(/radio\.materialism/, (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '' }))
      await menu('Open the sample')
      await page.locator('.note[data-bad]', { hasText: 'A part of the program did not load' }).waitFor({ timeout: 10000 })
      await page.unroute(/radio\.materialism/)
      assert.equal((await after(() => page.getByRole('button', { name: 'Load again' }).click()))[0], 'Changed meanwhile')
      // The sample comes late, and somebody has a file of their own open by then
      await menu('New project')
      await page.route(/radio\.materialism/, async (r) => {
        await new Promise((done) => setTimeout(done, 4000))
        await r.continue()
      })
      await store(`void s.openSample(); return s.openFiles([new File([${JSON.stringify(threeParts(false))}], 'three.obj')])`)
      await store("return import('/src/core/project.ts').then((e) => s.change(e.changeLight(s.project.value, { shadow: 0.37 })))")
      await page.waitForTimeout(6000)
      const own = (): Promise<[number, number]> => store('return [Object.keys(s.project.value.parts).length, s.currentLight.value.shadow]')
      assert.deepEqual(await own(), [3, 0.37])
      await page.unroute(/radio\.materialism/)
      await after(() => page.reload())
      assert.deepEqual(await own(), [3, 0.37])
      await sampleAgain()
    },
  ],
  [
    'tabs: two tabs have a project of their own, and one library',
    async () => {
      const opened = async (p: Page): Promise<void> => void (await p.waitForFunction(() => document.querySelectorAll('.tree .part').length > 5, undefined, { timeout: 60000 }))
      const name = (p: Page): Promise<string> => p.evaluate("import('/src/app/store.ts').then((s) => s.project.value.name)") as Promise<string>
      const rename = async (p: Page, to: string): Promise<void> => {
        await p.evaluate(`import('/src/app/store.ts').then((s) => s.change({ ...s.project.value, name: ${JSON.stringify(to)} }))`)
        await p.waitForTimeout(1500)
      }
      const keepOne = (p: Page, part: string): Promise<unknown> => p.evaluate(`import('/src/app/store.ts').then((s) => { const v = s.project.value; const x = Object.values(v.parts).find((x) => x.name === '${part}'); return s.keepMaterial({ ...v.materials[s.currentLook.value.assign[x.id]], name: 'Mine from ${part}' }) })`)
      const mine = (p: Page): Promise<string[]> => p.evaluate("import('/src/app/store.ts').then((s) => s.library.value.map((m) => m.name).filter((n) => n.startsWith('Mine from')).sort())") as Promise<string[]>
      await rename(page, 'First tab')
      const second = await page.context().newPage()
      await second.goto(page.url())
      await opened(second)
      assert.equal(await name(second), 'Table radio', 'a new tab must not take the project of an open one')
      await rename(second, 'Second tab')
      await rename(page, 'First tab, later')
      await Promise.all([keepOne(page, 'Case'), keepOne(second, 'Knob')])
      await Promise.all([page.reload(), second.reload()])
      await Promise.all([opened(page), opened(second)])
      assert.deepEqual([await name(page), await name(second)], ['First tab, later', 'Second tab'])
      assert.deepEqual(await mine(page), ['Mine from Case', 'Mine from Knob'])
      // The project of a closed tab comes back in the next one
      await second.close()
      const third = await page.context().newPage()
      await third.goto(page.url())
      await opened(third)
      assert.equal(await name(third), 'Second tab')
      await third.close()
      // Somebody opens a file before the browser knows which project belongs to the tab. Both stay
      const fourth = await page.context().newPage()
      await fourth.addInitScript(() => {
        const { request } = LockManager.prototype
        LockManager.prototype.request = async function (this: LockManager, ...all: unknown[]) {
          await new Promise((done) => setTimeout(done, 1500))
          return (request as (...all: unknown[]) => Promise<unknown>).apply(this, all)
        } as typeof request
      })
      await fourth.goto(page.url())
      await fourth.evaluate(`import('/src/app/store.ts').then((s) => s.openFiles([new File([${JSON.stringify(threeParts(false))}], 'three.obj')]))`)
      const parts = (): Promise<number> => fourth.locator('.tree .part').count()
      assert.equal(await parts(), 3)
      await fourth.waitForTimeout(6000)
      assert.equal(await parts(), 3)
      // The one that this tab didn't take stays with it until it is closed, so the next one begins with the sample
      const fifth = await page.context().newPage()
      await fifth.goto(page.url())
      await opened(fifth)
      assert.equal(await name(fifth), 'Table radio')
      await fifth.close()
      await fourth.reload()
      await fourth.waitForFunction(() => document.querySelectorAll('.tree .part').length > 0, undefined, { timeout: 60000 })
      assert.equal(await parts(), 3)
      const all = await fourth.evaluate(() => new Promise<string[]>((done) => {
        const db = indexedDB.open('materialism')
        db.onsuccess = () => {
          const r = db.result.transaction('projects').objectStore('projects').getAll() as IDBRequest<{ project: { name: string } }[]>
          r.onsuccess = () => done((db.result.close(), r.result.map((x) => x.project.name)))
        }
      }))
      assert.ok(all.includes('Second tab') && all.includes('First tab, later'), all.join())
      // A file can take longer to read than the browser needs for what it had kept. Here that waits until the reading has begun
      await fourth.addInitScript(() => {
        const { request } = LockManager.prototype as unknown as { request(...how: unknown[]): Promise<unknown> }
        Object.assign(LockManager.prototype, {
          async request(...how: unknown[]) {
            while (!('began' in window)) await new Promise((done) => setTimeout(done, 20))
            return request.apply(this, how)
          },
        })
      })
      await fourth.reload()
      const readSlowly = (p: Page, file: string, bytes: string, then = 's.openFiles([file])'): Promise<unknown> => p.evaluate(`import('/src/app/store.ts').then(async (s) => {
        const file = new File([${bytes}], '${file}')
        file.arrayBuffer = async () => (window.began = (window.began ?? 0) + 1, await new Promise((done) => setTimeout(done, 4000)), File.prototype.arrayBuffer.call(file))
        delete window.began
        window.reading = ${then}
      })`)
      const began = (p: Page, files = 1): Promise<unknown> => p.waitForFunction((files) => ((window as unknown as { began?: number }).began ?? 0) >= files, files, { timeout: 10000 })
      /** Until every file is dealt with. A question that nobody can answer any more would never end. */
      const dealt = (p: Page): Promise<unknown> => p.evaluate("Promise.race([window.reading, new Promise((_, failed) => setTimeout(() => failed(new Error('a file is still waiting')), 15000))])")
      const answer = (p: Page, name: string): Promise<void> => p.locator('dialog[open]').getByRole('button', { name }).click({ timeout: 15000 })
      const own = "await (await fetch('/samples/radio.materialism')).blob()"
      await readSlowly(fourth, 'own.materialism', own)
      await answer(fourth, 'Cancel')
      await fourth.evaluate('window.reading')
      assert.equal(await parts(), 3)
      // And longer than somebody needs for a change
      const sixth = await page.context().newPage()
      await sixth.goto(page.url())
      await opened(sixth)
      await rename(sixth, 'Sixth tab')
      const change = (to: string): Promise<unknown> => sixth.evaluate(`import('/src/app/store.ts').then((s) => void s.change({ ...s.project.value, name: '${to}' }))`)
      await readSlowly(sixth, 'own.materialism', own)
      await answer(sixth, "Don't save")
      await began(sixth)
      await change('Sixth tab, later')
      await answer(sixth, 'Cancel')
      await dealt(sixth)
      assert.equal(await name(sixth), 'Sixth tab, later')
      await readSlowly(sixth, 'own.materialism', own)
      await answer(sixth, "Don't save")
      await dealt(sixth)
      assert.equal(await name(sixth), 'Table radio')
      // Two at once, and each one has a question of its own: when both have been read, and before that
      await readSlowly(sixth, 'own.materialism', own, 'Promise.all([s.openOwn(file), s.openOwn(file)])')
      await began(sixth, 2)
      await change('Two at once')
      for (const says of ['Cancel', 'Cancel']) await answer(sixth, says).then(() => sixth.waitForTimeout(300))
      await dealt(sixth)
      assert.equal(await name(sixth), 'Two at once')
      await readSlowly(sixth, 'own.materialism', own, 'Promise.all([s.openOwn(file), s.openOwn(file)])')
      for (const says of ["Don't save", "Don't save"]) await answer(sixth, says).then(() => sixth.waitForTimeout(300))
      await dealt(sixth)
      assert.equal(await name(sixth), 'Table radio')
      assert.equal(await sixth.locator('dialog[open]').count(), 0)
      // The first model takes the place of the sample, but not when somebody has begun to work with that
      const three = JSON.stringify(threeParts(false))
      await sixth.evaluate("import('/src/app/store.ts').then((s) => s.openSample())")
      await readSlowly(sixth, 'three.obj', three)
      await began(sixth)
      await change('My radio')
      await answer(sixth, 'Cancel')
      await dealt(sixth)
      assert.equal(await name(sixth), 'My radio')
      await readSlowly(sixth, 'three.obj', three)
      await answer(sixth, "Don't save")
      await dealt(sixth)
      assert.equal(await sixth.locator('.tree .part').count(), 3)
      // A newer version of the model keeps what was changed while it was being read
      const width = (): Promise<number> => sixth.evaluate("import('/src/app/store.ts').then((s) => { const b = Object.values(s.project.value.parts).filter((x) => x.name === 'Block').map((x) => s.shapeOf(x.shape).box)[0]; return b.max[0] - b.min[0] })") as Promise<number>
      const before = await width()
      const wider = JSON.stringify(threeParts(false).replace(/^v (\S+)/gm, (_, x: string) => `v ${Number(x) * 1.5}`))
      await readSlowly(sixth, 'three.obj', wider, 's.updateModel(s.project.value.files[0].id, file)')
      await began(sixth)
      await change('Three parts')
      await dealt(sixth)
      assert.equal(await name(sixth), 'Three parts')
      assert.ok(Math.abs((await width()) / before - 1.5) < 1e-3, `${before} mm became ${await width()}`)
      // Another version of the project has the same file in it. An update that was meant for this one doesn't change that
      const now = await width()
      await readSlowly(sixth, 'three.obj', three, 's.updateModel(s.project.value.files[0].id, file)')
      await began(sixth)
      await sixth.evaluate(`Promise.all([import('/src/app/store.ts'), import('/src/io/file.ts')]).then(async ([s, f]) => {
        const a = f.noAssets()
        const p = s.project.value
        for (const x of Object.values(p.parts)) a.shapes.set(x.shape, s.shapeOf(x.shape))
        const file = new File([await f.saveProject({ ...p, name: 'Another version' }, a)], 'another.materialism')
        void s.openOwn(file)
      })`)
      await answer(sixth, "Don't save")
      await dealt(sixth)
      assert.equal(await name(sixth), 'Another version')
      assert.equal(await width(), now)
      await sixth.locator('.note[data-bad]', { hasText: 'three.obj was not opened, because another project is open now' }).waitFor({ timeout: 5000 })
      await sixth.getByRole('button', { name: 'Close this message' }).click()
      // Nor do the other files that were chosen with it, or a label: all of them were meant for the project before
      const logo = `new Uint8Array(${JSON.stringify([...png(() => [0.8, 0.05, 0.05])])})`
      for (const [file, bytes, then, says] of [
        ['three.obj', three, `s.openFiles([file, new File([${three}], 'four.obj')])`, 'three.obj, four.obj were not opened'],
        ['logo.png', logo, 's.openFiles([file])', 'logo.png was not opened'],
      ] as const) {
        await readSlowly(sixth, file, bytes, then)
        await began(sixth)
        await sixth.evaluate("import('/src/app/store.ts').then(async (s) => { await s.startNew(); s.change({ ...s.project.value, name: 'New one' }) })")
        await dealt(sixth)
        await sixth.locator('.note[data-bad]', { hasText: `${says}, because another project is open now` }).waitFor({ timeout: 5000 })
        assert.deepEqual(await sixth.evaluate("import('/src/app/store.ts').then((s) => [s.project.value.name, s.project.value.files.length, s.waitingLabel.value, s.steps.value.undo])"), ['New one', 0, null, true])
        await sixth.getByRole('button', { name: 'Close this message' }).click()
        await sixth.evaluate("import('/src/app/store.ts').then((s) => void s.undo())")
      }
      assert.equal(await sixth.evaluate("import('/src/app/store.ts').then(async (s) => { const view = s.addShot(); await s.startNew(); await view; return s.project.value.shots.length })"), 0)
      await sixth.locator('.note[data-bad]', { hasText: 'The view was not kept' }).waitFor({ timeout: 5000 })
      const state = (): Promise<[string, string[], number]> => sixth.evaluate("import('/src/app/store.ts').then((s) => { const p = s.project.value; return [p.name, p.files.map((f) => f.name), Object.keys(p.parts).length] })") as Promise<[string, string[], number]>
      const run = (what: string): Promise<unknown> => sixth.evaluate(`import('/src/app/store.ts').then(async (s) => { ${what} })`)
      // The same when the first of them can't be read
      await readSlowly(sixth, 'bad.obj', "''", `s.openFiles([file, new File([${three}], 'four.obj')])`)
      await began(sixth)
      await run("await s.startNew(); s.change({ ...s.project.value, name: 'New one' })")
      await dealt(sixth)
      assert.deepEqual(await state(), ['New one', [], 0])
      // What was asked for last stays open, also when a project that was asked for before takes longer
      await run('s.undo(); await s.startNew()')
      await readSlowly(sixth, 'own.materialism', own)
      await began(sixth)
      await run('await s.startNew()')
      await dealt(sixth)
      assert.deepEqual((await state()).slice(1), [[], 0])
      await sixth.locator('.note[data-bad]', { hasText: 'own.materialism was not opened' }).waitFor({ timeout: 5000 })
      // A model for the sample is ready while the program asks whether to save that before a new project
      await run('await s.openSample()')
      await readSlowly(sixth, 'late.obj', three)
      await began(sixth)
      await run("s.change({ ...s.project.value, name: 'My radio' }); void s.startNew()")
      await sixth.waitForTimeout(5500)
      await answer(sixth, "Don't save")
      await dealt(sixth)
      assert.deepEqual((await state()).slice(1), [[], 0])
      await sixth.locator('.note[data-bad]', { hasText: 'late.obj was not opened' }).waitFor({ timeout: 5000 })
      // Or while the program asks about them, and another project comes in that moment, which has a model of the same name
      await run("s.change({ ...s.project.value, name: 'Another product' })")
      await run(`await s.openFiles([new File([${three}], 'three.obj')])`)
      const product = `await Promise.all([import('/src/app/store.ts'), import('/src/io/file.ts')]).then(async ([s, f]) => {
        const a = f.noAssets()
        const p = s.project.value
        for (const x of Object.values(p.parts)) a.shapes.set(x.shape, s.shapeOf(x.shape))
        return f.saveProject(p, a)
      })`
      await sixth.evaluate(`(async () => { window.product = ${product} })()`)
      const its = await width()
      await run(`void s.openSample()`)
      await answer(sixth, "Don't save")
      await sixth.waitForFunction(() => !!document.querySelector('.sample'), undefined, { timeout: 30000 })
      await run(`s.change({ ...s.project.value, name: 'My radio' })
        const file = new File([window.product], 'another.materialism')
        file.arrayBuffer = async () => (await new Promise((done) => setTimeout(done, 2000)), File.prototype.arrayBuffer.call(file))
        void s.openOwn(file)
        window.reading = s.openFiles([new File([${three}], 'incoming.obj'), new File([${wider}], 'three.obj')])`)
      await answer(sixth, "Don't save")
      for (let i = 0; i < 100 && (await state())[0] !== 'Another product'; i++) await sixth.waitForTimeout(100)
      await answer(sixth, "Don't save")
      await dealt(sixth)
      assert.deepEqual(await state(), ['Another product', ['three.obj'], 3])
      assert.equal(await width(), its)
      await sixth.locator('.note[data-bad]', { hasText: 'incoming.obj, three.obj were not opened' }).waitFor({ timeout: 5000 })
      // A label that is still being read when the first model takes the place of the sample belongs to that model
      await run('await s.openSample()')
      await readSlowly(sixth, 'logo.png', logo)
      await began(sixth)
      await run(`await s.openFiles([new File([${three}], 'three.obj')])`)
      await dealt(sixth)
      assert.deepEqual((await state()).slice(1), [['three.obj'], 3])
      assert.equal(await sixth.evaluate("import('/src/app/store.ts').then((s) => !!s.imageOf(s.waitingLabel.value.image))"), true)
      // Somebody removes everything while two files are being read. The second one opens, and every step can still be taken back
      await sixth.evaluate("Promise.all([import('/src/app/store.ts'), import('/src/core/project.ts')]).then(([s, e]) => void s.change({ ...e.changeLight(s.project.value, { exposure: 0.3 }), name: 'Mine' }))")
      const target = (): Promise<number> => sixth.evaluate("import('/src/app/store.ts').then((s) => s.project.value.camera.target[0])") as Promise<number>
      const near = await target()
      const far = JSON.stringify(threeParts(false).replace(/^v (\S+)/gm, (_, x: string) => `v ${Number(x) + 10000}`))
      await readSlowly(sixth, 'three.obj', three, `s.openFiles([file, new File([${far}], 'four.obj')])`)
      await began(sixth)
      await sixth.evaluate("Promise.all([import('/src/app/store.ts'), import('/src/core/project.ts')]).then(([s, e]) => void s.change({ ...e.removeParts(s.project.value, Object.keys(s.project.value.parts)), files: [] }))")
      await dealt(sixth)
      assert.deepEqual(await state(), ['Mine', ['four.obj'], 3])
      assert.ok((await target()) - near > 9000, `the camera looks at ${await target()}`)
      await run('s.undo()')
      assert.deepEqual(await state(), ['Mine', [], 0])
      await run('s.redo()')
      assert.deepEqual(await state(), ['Mine', ['four.obj'], 3])
      assert.ok((await target()) - near > 9000, `the camera looks at ${await target()}`)
      await run('s.undo(); s.undo()')
      assert.deepEqual(await state(), ['Mine', ['three.obj'], 3])
      assert.equal(await target(), near)
      // The second first model gets its light by itself as well, but not when somebody has chosen one
      const light = (): Promise<[string, number]> => sixth.evaluate("import('/src/app/store.ts').then((s) => [s.currentLight.value.name, s.currentLight.value.exposure])") as Promise<[string, number]>
      const model = `await s.openFiles([new File([${three}], 'three.obj')])`
      await run('void s.startNew()')
      await answer(sixth, "Don't save")
      await sixth.waitForFunction(() => document.querySelectorAll('.tree .part').length === 0, undefined, { timeout: 15000 })
      const [empty] = await light()
      await run(`s.change({ ...s.project.value, name: 'Mine' }); ${model}`)
      const [bright, exposure] = await light()
      assert.notEqual(bright, empty)
      await run(`s.undo(); ${model}`)
      assert.deepEqual(await light(), [bright, exposure])
      await run('s.undo()')
      await sixth.evaluate("Promise.all([import('/src/app/store.ts'), import('/src/core/project.ts')]).then(([s, e]) => void s.change(e.changeLight(s.project.value, { exposure: 0.3 })))")
      await run(model)
      assert.deepEqual(await light(), [empty, 0.3])
      // While a picture is being made its shapes have to stay, also when a project that was asked for before comes only now
      await run('await s.download()')
      await readSlowly(sixth, 'own.materialism', own)
      await began(sixth)
      await run('s.saving.value = true')
      await dealt(sixth)
      assert.deepEqual(await state(), ['Mine', ['three.obj'], 3])
      await sixth.locator('.note[data-bad]', { hasText: 'Wait for the picture' }).waitFor({ timeout: 5000 })
      await run("s.saving.value = false; s.say('Ready')")
      // Also a picture that somebody begins while the project is being saved for the other one. A large one takes a moment to save
      await run(`await s.openOwn(new File([${own}], 'large.materialism'))`)
      const large = (await state()).slice(1)
      await readSlowly(sixth, 'own.materialism', own)
      await began(sixth)
      await run("s.change({ ...s.project.value, name: 'Saved first' })")
      await sixth.locator('dialog[open]').waitFor({ timeout: 15000 })
      await run(`const { postMessage } = Worker.prototype
        Worker.prototype.postMessage = function (...what) { setTimeout(() => postMessage.apply(this, what), 2000) }
        window.mend = () => (Worker.prototype.postMessage = postMessage)`)
      await answer(sixth, 'Save project')
      await sixth.locator('.busy', { hasText: 'Saving' }).waitFor({ timeout: 5000 })
      await run('window.mend(); s.saving.value = true')
      await dealt(sixth)
      assert.deepEqual(await state(), ['Saved first', ...large])
      await sixth.locator('.note[data-bad]', { hasText: 'Wait for the picture' }).waitFor({ timeout: 5000 })
      await run('s.saving.value = false')
      // And it says so when there is nothing left to update
      await readSlowly(sixth, 'three.obj', three, 's.updateModel(s.project.value.files[0].id, file)')
      await began(sixth)
      await sixth.evaluate("Promise.all([import('/src/app/store.ts'), import('/src/core/project.ts')]).then(([s, e]) => void s.change({ ...e.removeParts(s.project.value, Object.keys(s.project.value.parts)), files: [] }))")
      await dealt(sixth)
      assert.equal(await sixth.locator('.tree .part').count(), 0)
      await sixth.locator('.note[data-bad]', { hasText: 'three.obj was not updated' }).waitFor({ timeout: 5000 })
      // Two versions of a project have different pictures with the same number. The one of the first takes longer, and stays away
      await run('void s.startNew()')
      await answer(sixth, "Don't save")
      const sky = await sixth.evaluate(`Promise.all([import('/src/app/store.ts'), import('/src/core/project.ts'), import('/src/io/file.ts')]).then(async ([s, e, f]) => {
        const version = (bytes) => {
          const a = f.noAssets()
          a.images.set('i-sky', { id: 'i-sky', name: 'sky.png', type: 'image/png', bytes })
          return f.saveProject(e.changeLight(e.newProject(), { image: 'i-sky', imageName: 'sky.png' }), a)
        }
        const [first, second] = [await version(${logo}), await version(new Uint8Array(${JSON.stringify([...png(() => [0.05, 0.05, 0.8])])}))]
        const read = window.createImageBitmap
        let calls = 0
        window.createImageBitmap = async (...what) => {
          if (++calls === 1) await new Promise((done) => setTimeout(done, 2000))
          return read.apply(window, what)
        }
        await s.openOwn(new File([first], 'first.materialism'))
        await s.openOwn(new File([second], 'second.materialism'))
        await new Promise((done) => setTimeout(done, 3000))
        window.createImageBitmap = read
        const c = new OffscreenCanvas(1, 1).getContext('2d')
        c.drawImage(s.shelf.image('i-sky'), 0, 0, 1, 1)
        return [calls, ...c.getImageData(0, 0, 1, 1).data]
      })`) as number[]
      assert.ok(sky[0]! >= 2 && sky[3]! > 2 * sky[1]!, `the picture is ${sky.join()}`)
      await sixth.close()
      // A copy of a tab reads its project after the other one has let go of it, not as it was before
      const id = await fourth.evaluate(() => sessionStorage.getItem('materialism')!)
      const copy = await page.context().newPage()
      await copy.addInitScript((id) => {
        sessionStorage.setItem('materialism', id)
        const { request } = LockManager.prototype as unknown as { request(...how: unknown[]): Promise<unknown> }
        Object.assign(LockManager.prototype, {
          async request(...how: unknown[]) {
            Object.assign(window, { asked: true })
            while (!('go' in window)) await new Promise((done) => setTimeout(done, 20))
            return request.apply(this, how)
          },
        })
      }, id)
      await copy.goto(page.url())
      await copy.waitForFunction(() => 'asked' in window, undefined, { timeout: 60000 })
      await rename(fourth, 'Newer')
      await fourth.close()
      await copy.evaluate(() => void Object.assign(window, { go: true }))
      const ready = async (p: Page): Promise<void> => {
        for (const until = Date.now() + 60000; !(await p.evaluate("import('/src/app/store.ts').then((s) => s.ready.value)")); await p.waitForTimeout(100)) assert.ok(Date.now() < until, 'the program does not start')
      }
      await ready(copy)
      assert.equal(await name(copy), 'Newer')
      await copy.close()
      // Nothing is kept yet, and somebody opens a file while the program is still finding that out. The sample stays away
      const firstTab = async (): Promise<Page> => {
        const first = await (await page.context().browser()!.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
        await first.addInitScript(() => {
          const { request } = LockManager.prototype as unknown as { request(...how: unknown[]): Promise<unknown> }
          const soon = window.setTimeout
          Object.assign(LockManager.prototype, {
            async request(...how: unknown[]) {
              Object.assign(window, { asked: true })
              while (!('go' in window)) await new Promise((done) => setTimeout(done, 20))
              return request.apply(this, how)
            },
          })
          // What comes at once on a quick computer takes a moment on this one
          Object.assign(window, { setTimeout: (what: () => void, ms?: number, ...more: unknown[]) => soon(what, ms ?? 1500, ...more) })
        })
        await first.goto(page.url())
        await first.waitForFunction(() => 'asked' in window, undefined, { timeout: 60000 })
        return first
      }
      const first = await firstTab()
      const fresh = first.context()
      await first.evaluate(`import('/src/app/store.ts').then(async (s) => {
        const file = new File([${own}], 'own.materialism')
        file.arrayBuffer = async () => (window.go = true, await new Promise((done) => setTimeout(done, 500)), File.prototype.arrayBuffer.call(file))
        await s.openFiles([file])
      })`)
      await ready(first)
      await first.waitForTimeout(2000)
      assert.equal(await first.evaluate("import('/src/app/store.ts').then((s) => s.sample.value)"), false)
      assert.ok((await first.locator('.tree .part').count()) > 5)
      // Or somebody changes something in that moment: nobody has asked for the sample, so nobody is asked whether to save
      const other = await firstTab()
      await other.evaluate(`import('/src/app/store.ts').then((s) => {
        const file = new File(['broken'], 'broken.materialism')
        file.arrayBuffer = () => (window.go = true, File.prototype.arrayBuffer.call(file))
        return s.openOwn(file)
      })`)
      await other.waitForTimeout(700)
      await other.evaluate("import('/src/app/store.ts').then((s) => s.change({ ...s.project.value, name: 'Only a name' }))")
      await other.waitForTimeout(2500)
      assert.equal(await other.locator('dialog[open]').count(), 0)
      await ready(other)
      assert.equal(await name(other), 'Only a name')
      await other.context().close()
      // A project that is in a file is there too when the page is loaded again before the browser had time to keep it
      const quick = await firstTab()
      await quick.evaluate(`import('/src/app/store.ts').then(async (s) => {
        await s.openFiles([new File([${own}], 'own.materialism')])
        void s.loadAgain()
      })`)
      const loaded = await quick.evaluate(() => performance.timeOrigin)
      await quick.waitForTimeout(1000)
      await quick.evaluate(() => void Object.assign(window, { go: true }))
      await quick.waitForFunction((loaded) => performance.timeOrigin > loaded && 'asked' in window, loaded, { timeout: 30000 })
      await quick.evaluate(() => void Object.assign(window, { go: true }))
      await ready(quick)
      assert.equal(await quick.evaluate("import('/src/app/store.ts').then((s) => s.sample.value)"), false)
      await quick.context().close()
      // Twelve other tabs with newer projects: the one that this tab had until now stays in the browser, with its shapes
      const others = await fresh.newPage()
      await others.goto(`${new URL(page.url()).origin}/about.html`)
      /** What the browser has, and which shapes and pictures of those it has. */
      const inBrowser = (): Promise<{ name: string; id: string; lost: string[] }[]> => others.evaluate(() => new Promise((done) => {
        const open = indexedDB.open('materialism')
        open.onsuccess = () => {
          const t = open.result.transaction(['projects', 'large'])
          const [all, keys] = [t.objectStore('projects').getAll(), t.objectStore('large').getAllKeys()]
          t.oncomplete = () => {
            open.result.close()
            done((all.result as { id: string; project: { name: string }; large: string[] }[]).map((x) => ({ name: x.project.name, id: x.id, lost: x.large.filter((l) => !keys.result.includes(l)) })))
          }
        }
      }))
      const twelve = (held: boolean): Promise<void> => others.evaluate((held) => new Promise<void>((done) => {
        const open = indexedDB.open('materialism')
        open.onsuccess = () => {
          const t = open.result.transaction(['projects'], 'readwrite')
          const all = t.objectStore('projects').getAll()
          all.onsuccess = () => {
            for (let i = 0; i < 12; i++) {
              const id = `p-other-${i}`
              t.objectStore('projects').put({ ...all.result[0], id, project: { ...all.result[0].project, name: `Other ${i}` }, large: [], at: Date.now() + i }, id)
              if (held) void navigator.locks.request(`materialism ${id}`, () => new Promise(() => {}))
            }
          }
          t.oncomplete = () => (open.result.close(), done())
        }
      }), held)
      /** This tab gets another project, because somebody is quicker than the browser. */
      const quicker = async (before: string, now: string, held: boolean, trouble = ''): Promise<[string, string[]][]> => {
        await first.evaluate(`import('/src/app/store.ts').then((s) => s.change({ ...s.project.value, name: '${before}' }))`)
        await first.waitForTimeout(3000)
        await twelve(held)
        await first.reload()
        await first.waitForFunction(() => 'asked' in window && !('go' in window), undefined, { timeout: 60000 })
        await first.evaluate(`import('/src/app/store.ts').then((s) => { ${trouble}; window.go = true; s.change({ ...s.project.value, name: '${now}' }) })`)
        await ready(first)
        await first.waitForTimeout(4000)
        assert.equal(await name(first), now)
        assert.equal(await first.locator('dialog[open]').count(), 0)
        return (await inBrowser()).map((x): [string, string[]] => [x.name, x.lost]).sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true }))
      }
      const rest = (from: number): [string, string[]][] => Array.from({ length: 12 - from }, (_, i) => [`Other ${i + from}`, []])
      assert.deepEqual(await quicker('Former', 'Quicker', true), [['Former', []], ...rest(0), ['Quicker', []]])
      // The same when those twelve tabs are closed: the one that was open until now stays with this tab, and doesn't count
      await others.reload()
      await first.evaluate(`import('/src/app/store.ts').then(async (s) => void s.openFiles([new File([${own}], 'own.materialism')]))`)
      await answer(first, "Don't save")
      await first.waitForFunction(() => document.querySelectorAll('.tree .part').length > 5, undefined, { timeout: 15000 })
      assert.deepEqual(await quicker('Just open', 'Quickest', false), [['Just open', []], ...rest(0), ['Quickest', []]])
      // And when the browser can't read the former one in just that moment
      const kept = await quicker('Not read', 'Kept', false, `const { transaction } = IDBDatabase.prototype
        IDBDatabase.prototype.transaction = function (stores, mode) {
          if (mode !== 'readonly' || stores.join() !== 'projects') return transaction.apply(this, arguments)
          IDBDatabase.prototype.transaction = transaction
          window.failed = true
          throw new DOMException('Not now', 'UnknownError')
        }`)
      assert.equal(await first.evaluate('window.failed'), true)
      for (const name of ['Not read', 'Kept']) assert.ok(kept.some((x) => x[0] === name), `${name}: ${kept.join()}`)
      await fresh.close()
      // A browser that gives no locks: the program starts, and says that it can't keep the project
      const none = await page.context().newPage()
      await none.addInitScript(() => Object.assign(LockManager.prototype, { request: () => Promise.reject(new DOMException('No locks here', 'SecurityError')) }))
      await none.goto(page.url())
      await ready(none)
      await none.evaluate("import('/src/app/store.ts').then((s) => { s.change({ ...s.project.value, name: 'Not kept' }); return s.loadAgain() })")
      await none.locator('.note[data-bad]', { hasText: "can't keep your project" }).waitFor({ timeout: 5000 })
      assert.equal(await name(none), 'Not kept')
      await none.close()
      // Loading the page again waits until the browser knows which project this tab has
      const seventh = await page.context().newPage()
      await seventh.addInitScript(() => {
        const { request } = LockManager.prototype as unknown as { request(...how: unknown[]): Promise<unknown> }
        Object.assign(LockManager.prototype, {
          async request(...how: unknown[]) {
            Object.assign(window, { asked: true })
            await new Promise((done) => setTimeout(done, 1000))
            return request.apply(this, how)
          },
        })
      })
      await seventh.goto(page.url())
      await seventh.waitForFunction(() => 'asked' in window, undefined, { timeout: 60000 })
      const from = await seventh.evaluate(() => performance.timeOrigin)
      // But not over a picture that somebody has begun while they were waiting, also when another one was being made before
      for (const before of [false, true]) {
        await seventh.evaluate(`import('/src/app/store.ts').then((s) => {
          s.note.value = null
          s.saving.value = ${before}
          s.change({ ...s.project.value, name: 'Quick' })
          void s.loadAgain()
          s.saving.value = false
          s.saving.value = true
        })`)
        await seventh.locator('.note[data-bad]', { hasText: 'Wait for the picture' }).waitFor({ timeout: 20000 })
        assert.equal(await seventh.evaluate(() => performance.timeOrigin), from)
        await seventh.evaluate("import('/src/app/store.ts').then((s) => void (s.saving.value = false))")
      }
      await seventh.locator('.note').getByRole('button', { name: 'Load again' }).click()
      await seventh.waitForFunction((from) => performance.timeOrigin > from, from, { timeout: 30000 })
      await ready(seventh)
      assert.equal(await name(seventh), 'Quick')
      await seventh.close()
      await page.bringToFront()
    },
  ],
  [
    'no timer: pieces fit the graphics card also in a browser that does not say how long it worked',
    async () => {
      const context = await o.browser.newContext({ viewport: { width: 900, height: 600 }, acceptDownloads: true })
      try {
        const p = await context.newPage()
        const said: string[] = []
        p.on('pageerror', (e) => said.push(e.message))
        // As in Firefox. And a card that takes `slow` ms for each point, as far as the program can see
        await p.addInitScript(() => {
          const w = window as unknown as { slow: number; made: number[]; timer: boolean }
          Object.assign(w, { slow: 0.004, made: [], timer: false })
          const { has } = GPUSupportedFeatures.prototype
          GPUSupportedFeatures.prototype.has = function (x) { return x !== 'timestamp-query' && has.call(this, x) }
          const { setPipeline, dispatchWorkgroups } = GPUComputePassEncoder.prototype
          const { submit, onSubmittedWorkDone } = GPUQueue.prototype
          const { createQuerySet } = GPUDevice.prototype
          GPUDevice.prototype.createQuerySet = function (d) { w.timer ||= d.type === 'timestamp'; return createQuerySet.call(this, d) }
          const rays = new WeakSet<GPUComputePassEncoder>()
          let points = 0
          let ready = 0
          GPUComputePassEncoder.prototype.setPipeline = function (x) { x.label.startsWith('Ray Trace') ? rays.add(this) : rays.delete(this); return setPipeline.call(this, x) }
          GPUComputePassEncoder.prototype.dispatchWorkgroups = function (x, y = 1, z = 1) { if (rays.has(this)) w.made.push((points = x * y * 64)); return dispatchWorkgroups.call(this, x, y, z) }
          GPUQueue.prototype.submit = function (x) { ready = Math.max(ready, performance.now()) + points * w.slow; points = 0; return submit.call(this, x) }
          GPUQueue.prototype.onSubmittedWorkDone = async function () { const until = ready; await onSubmittedWorkDone.call(this); while (performance.now() < until) await new Promise((r) => setTimeout(r, Math.min(20, until - performance.now()))) }
        })
        const made = (): Promise<number[]> => p.evaluate(() => (window as unknown as { made: number[] }).made.splice(0))
        const clean = (n: number): Promise<unknown> => p.waitForFunction((n) => { const m = /^(\d+) of|Finished/.exec(document.querySelector('.progress')?.textContent ?? ''); return !!m && (!m[1] || Number(m[1]) >= n) }, n, { timeout: 90000 })
        await p.goto(page.url())
        await clean(3)
        const first = await made()
        assert.equal(await p.evaluate(() => (window as unknown as { timer: boolean }).timer), false, 'the browser has to be one without the timer')
        // 16,384 points, and whole squares of eight at the edges
        assert.ok(first[0]! < 20000, `the first piece had ${first[0]} points`)
        assert.ok(Math.max(...first) * 0.004 < 400, `a piece of ${Math.max(...first)} points on a slow card`)
        await p.evaluate(() => void Object.assign(window, { slow: 0 }))
        await clean(60)
        const later = await made()
        console.log(`    slow: ${first.length} pieces up to ${Math.max(...first)} points. Not slow: ${later.length} up to ${Math.max(...later)}`)
        await p.getByRole('button', { name: 'Render', exact: true }).click()
        await p.getByText('Draft', { exact: true }).click()
        // Small enough for a graphics chip that is really slow
        await p.getByLabel('Width').first().fill('720')
        await p.getByLabel('Width').first().press('Enter')
        const [file] = await Promise.all([p.waitForEvent('download', { timeout: 240000 }), p.getByRole('button', { name: 'Save the picture' }).click()])
        await file.saveAs(join(folder, '9-no-timer.png'))
        const picture = await made()
        console.log(`    the draft: ${picture.length} pieces up to ${Math.max(...picture)} points`)
        assert.deepEqual(said, [])
      } finally {
        await context.close()
      }
    },
  ],
  [
    'filter: when the noise filter breaks there still is a picture, on the screen and in the file',
    async () => {
      const context = await o.browser.newContext({ viewport: { width: 1100, height: 720 } })
      /** What breaks, or the one thing that is refused once, how often that was, and how many bytes the graphics card has for large things: in use, the most before a filter wanted some, and all there are. */
      type Broken = { broken: '' | 'once' | 'good' | 'all' | 'quiet'; one: string; tries: number; used: number; peak: number; filters: boolean; room: number }
      try {
        const p = await context.newPage()
        const said: string[] = []
        p.on('pageerror', (e) => said.push(e.message))
        p.on('console', (m) => { if (m.type() === 'error') said.push(m.text()) })
        /** Each time that another filter took the place of one. */
        const given: string[] = []
        p.on('console', (m) => { if (m.text().startsWith('The noise filter failed')) given.push(m.text()) })
        // As on a graphics card without any memory left: what a filter wants to put there is refused, with an error or quietly
        await p.addInitScript(() => {
          const w: Broken = Object.assign(window, { broken: '' as const, one: '', tries: 0, used: 0, peak: 0, filters: false, room: Infinity })
          const fails = (): boolean => {
            if (!w.broken || w.broken === 'quiet' || !(w.broken === 'all' ? /oidn|JNLM/ : /oidn/).test(new Error().stack ?? '')) return false
            w.tries++
            if (w.broken === 'once') w.broken = ''
            return true
          }
          const { createBuffer, createTexture, createBindGroup } = GPUDevice.prototype
          const sizes = new WeakMap<object, number>()
          const isIt = (label = ''): boolean => !!label && label === w.one && !!++w.tries && !(w.one = '')
          const isFull = (bytes: number): boolean => bytes > 4e6 && w.used + bytes > w.room && !!++w.tries
          const kept = <T extends object>(it: T, bytes: number, label = ''): T => {
            sizes.set(it, bytes)
            w.used += bytes
            w.filters ||= label === 'Shared inference input'
            if (!w.filters) w.peak = Math.max(w.peak, w.used)
            return it
          }
          for (const it of [GPUBuffer.prototype, GPUTexture.prototype]) {
            const { destroy } = it
            it.destroy = function (this: GPUBuffer & GPUTexture) {
              w.used -= sizes.get(this) ?? 0
              sizes.delete(this)
              return destroy.call(this)
            }
          }
          GPUDevice.prototype.createBuffer = function (d) {
            if (w.broken === 'quiet' && d.label?.startsWith('oidn/activation')) return w.tries++, createBuffer.call(this, { ...d, size: 2 ** 45 })
            // Both kinds of map at once are not allowed. The size stays, as when there really is no room
            if (isIt(d.label) || isFull(d.size)) return createBuffer.call(this, { ...d, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.MAP_WRITE })
            return kept(createBuffer.call(this, fails() ? { ...d, mappedAtCreation: true, size: 2 ** 45 } : d), d.size, d.label)
          }
          GPUDevice.prototype.createTexture = function (d) {
            const { size } = d
            const [width = 1, height = 1, layers = 1] = Symbol.iterator in size ? [...size] : [size.width, size.height, size.depthOrArrayLayers]
            const bytes = width * height * layers * (d.format.startsWith('rgba32') ? 16 : d.format.startsWith('rgba16') ? 8 : 4)
            if (!isIt(d.label) && !isFull(bytes)) return kept(createTexture.call(this, d), bytes, d.label)
            return createTexture.call(this, { ...d, mipLevelCount: 99 })
          }
          GPUDevice.prototype.createBindGroup = function (d) { if (fails()) throw new Error('No memory left'); return createBindGroup.call(this, d) }
        })
        const breaks = (how: Broken['broken']): Promise<number> => p.evaluate((how) => { const w = window as unknown as Broken; const { tries } = w; Object.assign(w, { broken: how, tries: 0 }); return tries }, how)
        const has = (text: RegExp): Promise<unknown> => p.waitForFunction((t) => new RegExp(t).test(document.querySelector('.progress')?.textContent ?? '') && !document.querySelector('.poster'), text.source, { timeout: 90000 })
        /** A small picture, and what breaks while it is made. */
        const take = async (how: Broken['broken'], width = 600, samples = 32): Promise<Buffer> => {
          const made = await p.evaluate(`import('/src/app/store.ts').then(async (s) => {
            const blob = await s.theStage().take(s.project.value, { width: ${width}, height: ${(width / 3) * 2}, samples: ${samples}, transparent: false, type: 'image/png', onProgress: () => void (window.broken = window.broken || '${how}') })
            window.broken = ''
            return [...new Uint8Array(await blob.arrayBuffer())]
          })`)
          return Buffer.from(made as number[])
        }
        const near = async (picture: Buffer, most: number, good = whole): Promise<void> => {
          const by = (await measure(picture, undefined, good, 3)).change
          console.log(`    it differs by ${by.toFixed(2)} from the one with a good filter`)
          assert.ok(by < most, `the picture is another one: ${by}`)
        }
        await p.goto(page.url())
        await has(/^\d\d+ of 400$/)
        const whole = await take('')
        // Once is chance: the good filter stays
        assert.ok(await breaks('once') === 0)
        await near(await take(''), 0.5)
        assert.equal(await breaks(''), 1)
        await has(/^\d\d+ of 400$/)
        // It breaks at the end of a saved picture. That one gets the simple filter, and the picture on the screen keeps the good one
        const simple = await take('good')
        await near(simple, 3)
        assert.equal(await breaks(''), 2)
        await has(/^\d\d+ of 400$/)
        // None works any more. Then the saved picture takes more samples
        await near(await take('all'), 3)
        assert.equal(await breaks(''), 4)
        await has(/^\d\d+ of 400$/)
        // The graphics card stops, and after that the filter can't be loaded at the first try
        await breaks('once')
        await p.evaluate("import('/src/app/store.ts').then((s) => s.theStage().engine.device.destroy())")
        await p.waitForFunction(() => (window as unknown as Broken).tries === 1, undefined, { timeout: 30000 })
        await has(/^\d\d+ of 400$/)
        assert.equal(await p.locator('.failed').count(), 0, (await p.locator('.failed').allTextContents()).join())
        assert.equal(await p.evaluate("import('/src/app/store.ts').then((s) => s.theStage().loop.final._filter?.kind)"), 'oidn')
        // The small renderer beside the large one has no room for its filter. That says nothing about the large picture
        const beside = await p.evaluate(`Promise.all([import('/src/app/store.ts'), import('/src/app/side.ts')]).then(async ([s, side]) => {
          const project = s.project.value
          let at = 0
          let large
          await new Promise((begun) => {
            large = s.theStage().take(project, { width: 900, height: 600, samples: 400, transparent: false, type: 'image/png', onProgress: (x) => { at = x; if (x > 0.05) begun() } })
          })
          window.broken = 'quiet'
          const small = await side.sidePicture(() => project, { width: 333, height: 222, samples: 4, transparent: false })
          window.broken = ''
          const then = at
          return [then, small.size, (await large).size]
        })`) as [number, number, number]
        assert.ok(await breaks('') > 0, 'nothing was refused')
        assert.ok(beside[0] < 0.98 && beside[1] > 500 && beside[2] > 1e5, `${beside}`)
        // On the screen: the quick picture while the camera moves, and then the large one
        const move = async (): Promise<void> => {
          const b = (await p.locator('.sheet').first().boundingBox())!
          await p.mouse.move(b.x + 20, b.y + 40)
          await p.mouse.down()
          await p.mouse.move(b.x + 60, b.y + 40, { steps: 12 })
          await p.mouse.up()
        }
        for (const [how, line] of [['good', /^\d\d+ of 400, simpler noise filter$/], ['all', /^\d\d+ of 2400, no noise filter$/]] as const) {
          await breaks(how)
          await move()
          await has(line)
          assert.equal(await p.locator('.failed').count(), 0, (await p.locator('.failed').allTextContents()).join())
          await p.screenshot({ path: join(folder, `9-filter-${how}.png`) })
          const { tries } = await p.evaluate(() => ({ tries: (window as unknown as Broken).tries }))
          assert.ok(tries <= 6, `it tried ${tries} times`)
        }
        // Without an error, too. In a size that the filter hasn't had before, so that it needs new room
        const small = await take('')
        await breaks('quiet')
        const quiet = await take('', 900)
        assert.ok(await breaks('') > 0, 'nothing was refused')
        const [a, b] = [await measure(quiet), await measure(small)]
        assert.ok(Math.abs(a.spread - b.spread) < 4 && a.color.every((x, i) => Math.abs(x - b.color[i]!) < 4), `the picture is another one: ${JSON.stringify([a, b])}`)
        // A single thing is refused once, one of the last that a filter needs. At the second try it is there, and the good filter stays.
        for (const [one, width] of [['Persistent denoised output', 1050], ['OIDN composed display', 1080]] as const) {
          given.length = 0
          await p.evaluate((one) => void Object.assign(window, { one }), one)
          const picture = await take('', width)
          assert.equal(await breaks(''), 1, `${one}, ${width}`)
          assert.deepEqual(given, [], one)
          await near(picture, 0.5, await take('', width))
        }
        // Something is refused to the picture itself, while the filter of another one is still being loaded. That isn't taken for a failure of the filter
        for (const one of ['Environment row scans', 'Ray Trace ShadowCatcher', 'output readback']) {
          const why = await p.evaluate(`import('/src/app/store.ts').then(async (s) => {
            const stage = s.theStage()
            let come
            const loading = stage.loop.preview._hasRoom(() => new Promise((done) => (come = done))).catch(() => {})
            window.one = '${one}'
            const said = await stage.take(s.project.value, { width: 1200, height: 800, samples: 8, transparent: false, type: 'image/png' }).then((x) => x.size, (e) => e.message)
            come()
            await loading
            return said
          })`)
          assert.equal(await breaks(''), 1, one)
          assert.match(String(why), /doesn't fit on the graphics card/, one)
        }
        // A full card: there is room for a large picture and for reading it, but not for a filter as well. What a filter took before it failed is given back
        // How much the picture needs alone is known when the first filter wants something. Reading it takes 40 MB more, and every filter over 100
        await take('')
        await has(/^\d\d+ of \d+/)
        const about = await p.evaluate(() => { const w = window as unknown as Broken; Object.assign(w, { broken: '', tries: 0, peak: w.used, filters: false }); return w.used })
        const plain = await take('all', 2550, 2)
        const { peak } = await p.evaluate(() => { const w = window as unknown as Broken; const { peak } = w; Object.assign(w, { broken: '', tries: 0, room: peak + 6e7 }); return { peak } })
        const full = await take('', 2550, 2)
        const { tries, used } = await p.evaluate(() => { const w = window as unknown as Broken; w.room = Infinity; return { tries: w.tries, used: w.used } })
        console.log(`    a large picture needs ${((peak - about) / 1e6).toFixed(0)} MB. With 60 more, ${tries} things had no room, and ${((used - about) / 1e6).toFixed(0)} MB are kept`)
        assert.ok(tries > 0, 'there was room for everything')
        assert.ok((await measure(full, undefined, plain, 3)).change < 1.5, 'the picture is another one')
        assert.deepEqual(said, [])
      } finally {
        await context.close()
      }
    },
  ],
  [
    'saving: it goes on while somebody looks at another tab',
    async () => {
      // A clock in a worker goes on. Where that one never starts, the slow timers of the page still come to an end
      for (const [slowest, width, starts] of [[60000, 1800, true], [1000, 600, false]] as const) {
        const context = await o.browser.newContext({ viewport: { width: 1100, height: 720 } })
        const p = await context.newPage()
        await p.goto(page.url())
        await p.waitForFunction(() => /^\d\d+ of 400$/.test(document.querySelector('.progress')?.textContent ?? ''), undefined, { timeout: 90000 })
        // Playwright shows every page. In a tab that nobody looks at there are no frames, and a timer runs once a second, or after five minutes once a minute
        const saved = p.evaluate(`import('/src/app/store.ts').then(async (s) => {
          const real = window.setTimeout
          Object.defineProperty(document, 'hidden', { value: true })
          window.requestAnimationFrame = () => 0
          window.setTimeout = (run, ms = 0, ...more) => real(run, Math.max(${slowest}, ms), ...more)
          if (!${starts}) Worker.prototype.postMessage = () => {}
          // The best quality needs a program that the graphics card hasn't had yet, and that is waited for
          return (await s.theStage().take(s.project.value, { width: ${width}, height: ${(width / 3) * 2}, samples: 4, transparent: false, type: 'image/png', gathers: true })).size
        })`)
        const size = await Promise.race([saved, new Promise((done) => setTimeout(done, 50000, 0))])
        await context.close()
        assert.ok(Number(size) > 100000, `after 50 seconds there was no picture: ${size}`)
      }
    },
  ],
  [
    'light files: a picture, an HDR and an EXR file light the product from the right side, also when it is saved at once',
    async () => {
      const both = await blocks()
      for (const [name, bytes] of [['left.exr', await exr('left')], ['right.exr', await exr('right')], ['left.hdr', hdr('left')], ['right.hdr', hdr('right')], ['left.png', png((x, y) => (Math.abs(x - 0.25) < 0.08 && Math.abs(y - 0.38) < 0.19 ? [1, 1, 1] : [0.05, 0.05, 0.05]))]] as const) {
        await menu('New project')
        await openFiles([text('block.obj', both['block.obj']!)])
        await partCount(1)
        await mode('Light')
        await give(() => button('Light picture from a file').click(), [text(name, bytes, name.endsWith('png') ? 'image/png' : 'application/octet-stream')])
        await page.waitForFunction((n) => (document.querySelector('.settings')?.textContent ?? '').includes(n), name, { timeout: 30000 })
        assert.equal(await store('return s.currentLight.value.backdrop'), 'color', 'paper would stand in front of what shines from behind')
        // One edge of the block in the middle, so that one side looks to the left and the other to the right
        await store(`return import('/src/core/project.ts').then((e) => { const b = s.bounds.value; const m = b.max.map((x, i) => (x + b.min[i]) / 2); const p = e.changeLight(s.project.value, { tone: 'true', shadow: 0 }); s.change({ ...p, camera: { ...p.camera, position: [m[0] + 250, m[1] + 30, m[2] + 250], target: [b.max[0], m[1], b.max[2]], lens: 85 } }) })`)
        await settle(40)
        await shot(`4-${name.replace('.', '-')}`)
        const picture = await seen()
        const [front, side] = [await measure(picture, [0.42, 0.45, 0.47, 0.55]), await measure(picture, [0.53, 0.45, 0.56, 0.55])].map((x) => x.color[1]) as [number, number]
        // Who looks at the camera from inside the light has on the left what is on the right of the picture
        if (name.startsWith('left')) assert.ok(side > front * 1.5, `${name}: ${front} on the left and ${side} on the right`)
        else assert.ok(front > side * 1.5, `${name}: ${front} on the left and ${side} on the right`)
      }
      // Only a red picture lights the block, and it takes a while to read. A picture that is saved at once waits for it
      await saveProject()
      await page.evaluate(`Promise.all([import('/src/app/store.ts'), import('/src/core/project.ts'), import('/src/io/file.ts')]).then(async ([s, e, f]) => {
        const p = e.setPicture(e.changeLight(s.project.value, { image: 'i-red', imageName: 'red.png' }), { width: 600, height: 400, format: 'png' })
        const a = f.noAssets()
        for (const { shape } of Object.values(p.parts)) a.shapes.set(shape, s.shapeOf(shape))
        const plain = new File([await f.saveProject({ ...p, name: 'Plain', lights: [e.changeLight(p, { image: null }).lights[0]] }, a)], 'plain.materialism')
        a.images.set('i-red', { id: 'i-red', name: 'red.png', type: 'image/png', bytes: new Uint8Array(${JSON.stringify([...png(() => [0.9, 0.05, 0.05])])}) })
        const red = new File([await f.saveProject({ ...p, name: 'Red' }, a)], 'red.materialism')
        const read = window.createImageBitmap
        window.openRed = async (time) => {
          window.createImageBitmap = async (...what) => {
            window.createImageBitmap = read
            await new Promise((done) => setTimeout(done, time))
            return read.apply(window, what)
          }
          await s.openOwn(red)
          return !s.shelf.lightPicture('i-red')
        }
        window.openPlain = () => s.openOwn(plain)
      })`)
      const save = "import('/src/app/output.ts').then((o) => void o.savePicture('draft'))"
      const block = async (bytes: Buffer): Promise<[number, number, number]> => (await measure(bytes, [0.42, 0.45, 0.47, 0.55])).color
      const red = await block((await saved(async () => { assert.equal(await page.evaluate('window.openRed(2000)'), true); await page.evaluate(save) })).bytes)
      assert.ok(red[0] > 0.2 && red[0] > 3 * red[2], `the block is ${red.join()}`)
      // One that doesn't come at all: the picture can be stopped. Without that light, and in another project, nothing waits for it
      assert.equal(await page.evaluate('window.openRed(1e9)'), true)
      await page.evaluate(save)
      await page.waitForTimeout(1500)
      assert.equal(await store('return s.saving.value'), true)
      await page.evaluate("import('/src/app/output.ts').then((o) => o.job.value.cancel())")
      await page.waitForTimeout(1500)
      assert.equal(await store('return s.saving.value'), false)
      await store("return import('/src/core/project.ts').then((e) => s.change(e.changeLight(s.project.value, { image: null })))")
      assert.match((await saved(() => page.evaluate(save), 30000)).name, /^Red/)
      await page.evaluate('void window.openPlain()')
      await page.getByRole('dialog').getByRole('button', { name: "Don't save" }).click({ timeout: 5000 })
      await page.waitForTimeout(1500)
      assert.equal(await store('return s.project.value.name'), 'Plain')
      assert.match((await saved(() => page.evaluate(save), 30000)).name, /^Plain/)
      await sampleAgain()
      await store(`return new Promise((ok) => { const r = indexedDB.deleteDatabase('materialism'); r.onsuccess = r.onerror = r.onblocked = ok })`)
    },
  ],
]

/** What the browser asked, such as whether to leave the page. The answer is always yes, at once. */
const questions: string[] = []
page.on('dialog', (d) => { questions.push(d.type()); void d.accept() })

let failed = 0
await page.waitForFunction(() => document.querySelectorAll('.tree .part').length > 5, undefined, { timeout: 60000 })
for (const [name, run] of jobs) {
  if (only.length > 0 && !only.some((x) => name.startsWith(x))) continue
  const t0 = Date.now()
  const errors = o.errors.length
  try {
    await run()
    assert.deepEqual(o.errors.slice(errors).filter((e) => !isKnown(e) && !e.includes('404') && !e.includes('with a Z-UP coordinate system')), [], 'the browser reported errors')
    console.log(`ok      ${name} (${((Date.now() - t0) / 1000).toFixed(0)} s)`)
  } catch (e) {
    failed++
    console.log(`FAILED  ${name}\n    ${e instanceof Error ? e.message.split('\n').slice(0, 12).join('\n    ') : e}`)
    await shot(`failed-${name.split(':')[0]}`)
    await page.keyboard.press('Escape')
  }
}
writeFileSync(join(folder, 'errors.txt'), o.errors.join('\n'))
await o.close()
console.log(failed ? `${failed} failed. Pictures are in ${folder}` : `All done. Pictures are in ${folder}`)
process.exit(failed ? 1 : 0)
