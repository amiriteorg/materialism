// Opens the finished program from dist/ with its real policy and does the main things once: npm run build, then
// node tests/build.ts [folder] [webgl or phone]. The window test uses the development version and tests much more.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { isKnown, LAUNCH } from '../scripts/browser.ts'
import { threeParts } from './files.ts'

const [folder = join(tmpdir(), 'materialism'), kind] = process.argv.slice(2)
/** Without WebGPU. "phone" also leaves out what the graphics chip of an iPhone can't do, for those before iOS 26. */
const webgl = kind === 'webgl' || kind === 'phone'
mkdirSync(folder, { recursive: true })
const root = fileURLToPath(new URL('..', import.meta.url))
const server = await preview({ root, preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' })
const { port } = server.httpServer.address() as { port: number }
const browser = await chromium.launch(webgl ? { ...LAUNCH, args: LAUNCH.args.map((x) => (x === '--enable-unsafe-webgpu' ? '--disable-features=WebGPU' : x)) } : LAUNCH)
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
/** When the graphics card is stopped on purpose: while a picture is drawn, or at the worst moment, when it is ready and about to be read. */
type Stop = '' | 'drawing' | 'reading' | 'reading beside' | 'no room' | 'no room to read'
interface Card {
  /** How long the graphics card was busy with each piece of work, without WebGPU: for the large picture, and for the small ones beside it. */
  pieces: number[]
  beside: number[]
  /** How often the page asked a worker for something: also for the time, while nobody looks at the tab. */
  asked: number
  stop: Stop
}
await page.addInitScript((webgl) => {
  const card: Card = Object.assign(window, { pieces: [], beside: [], asked: 0, stop: '' as Stop })
  if (!webgl) {
    const devices: GPUDevice[] = []
    const ask = GPUAdapter.prototype.requestDevice
    GPUAdapter.prototype.requestDevice = async function (what) {
      const device = await ask.call(this, what)
      devices.push(device)
      return device
    }
    const stop = (): void => {
      card.stop = ''
      for (const device of devices.splice(0)) device.destroy()
    }
    setInterval(() => void (card.stop === 'drawing' && stop()), 50)
    const { createBuffer } = GPUDevice.prototype
    GPUDevice.prototype.createBuffer = function (d) {
      const refuses = card.stop === 'no room' ? d.label === 'Ray Trace Color' : card.stop === 'no room to read' && d.usage & GPUBufferUsage.MAP_READ && d.size > 480 * 200 * 16
      if (!refuses) return createBuffer.call(this, d)
      card.stop = ''
      // Without an error and with the size it should have, as on a card that is full. Both kinds of map at once are not allowed
      return createBuffer.call(this, { ...d, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.MAP_WRITE })
    }
    const map = GPUBuffer.prototype.mapAsync
    GPUBuffer.prototype.mapAsync = function (...a) {
      if (card.stop === 'reading' && this.size > 480 * 320 * 4) stop()
      return map.apply(this, a)
    }
    return
  }
  Object.defineProperty(navigator, 'gpu', { value: undefined })
  const { postMessage } = Worker.prototype
  Worker.prototype.postMessage = function (this: Worker, ...a: unknown[]) {
    card.asked++
    ;(postMessage as (...a: unknown[]) => void).apply(this, a)
  } as typeof postMessage
  const stop = (gl: WebGL2RenderingContext): void => {
    card.stop = ''
    const it = gl.getExtension('WEBGL_lose_context')!
    it.loseContext()
    setTimeout(() => it.restoreContext(), 1000)
  }
  interface Pieces { drawn: () => Promise<void>; next: (isFirst: boolean) => number }
  const now = new WeakMap<HTMLCanvasElement, Pieces | undefined>()
  let wasRead = false
  Object.defineProperty(HTMLCanvasElement.prototype, 'pieces', {
    get(this: HTMLCanvasElement) {
      return now.get(this)
    },
    set(this: HTMLCanvasElement, it: Pieces | undefined) {
      now.set(this, it)
      if (!it) return
      // The errors of before are cleared at the start of a picture. What was read then doesn't count for this one
      wasRead = false
      let begun = 0
      let count = 0
      const { next, drawn } = it
      it.next = (isFirst) => {
        begun = performance.now()
        if (card.stop === 'drawing' && this.isConnected && ++count === 5) stop(this.getContext('webgl2')!)
        return next(isFirst)
      }
      it.drawn = async () => {
        await drawn()
        if (begun) card[this.isConnected ? 'pieces' : 'beside'].push(performance.now() - begun)
        begun = 0
      }
    },
  })
  const { readPixels, getError } = WebGL2RenderingContext.prototype
  WebGL2RenderingContext.prototype.readPixels = function (this: WebGL2RenderingContext, ...a: unknown[]) {
    const { isConnected } = this.canvas as HTMLCanvasElement
    // Beside it there may still be small pictures of materials to make, which are square. When one of those is lost, nobody is told
    if ((a[2] as number) > 1 && card.stop === (isConnected ? 'reading' : 'reading beside') && (isConnected || a[2] !== a[3])) stop(this)
    ;(readPixels as (...a: unknown[]) => void).apply(this, a)
    wasRead = (a[2] as number) > 1 && (this.canvas as HTMLCanvasElement).isConnected
  } as typeof readPixels
  WebGL2RenderingContext.prototype.getError = function () {
    const e = getError.call(this)
    if (e || card.stop !== 'no room' || !wasRead) return e
    card.stop = ''
    return this.OUT_OF_MEMORY
  }
}, webgl)
if (kind === 'phone') {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'vendor', { value: 'Apple Computer, Inc.' })
    Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 })
    const it = WebGL2RenderingContext.prototype
    const { getExtension, drawArrays } = it
    it.getExtension = function (this: WebGL2RenderingContext, name: string) {
      return name === 'EXT_float_blend' || name === 'OES_texture_float_linear' ? null : (getExtension as (name: string) => unknown).call(this, name)
    } as typeof getExtension
    // How large each texture is, to see what is read from beyond the edge, and what stays in memory
    const sizes = new Map<WebGLTexture, [number, number]>()
    // A deleted one stays for as long as it is attached to something
    const deleted = new WeakSet<WebGLTexture>()
    const attached = new Map<WebGLFramebuffer, Map<number, WebGLTexture | null>>()
    const { deleteTexture, framebufferTexture2D, deleteFramebuffer } = it
    const bound = (gl: WebGL2RenderingContext, target: number): Map<number, WebGLTexture | null> | undefined => {
      const one = gl.getParameter(target === gl.READ_FRAMEBUFFER ? gl.READ_FRAMEBUFFER_BINDING : gl.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null
      if (one && !attached.has(one)) attached.set(one, new Map())
      return one ? attached.get(one) : undefined
    }
    it.deleteTexture = function (texture) {
      if (texture) {
        deleted.add(texture)
        for (const target of [this.READ_FRAMEBUFFER, this.DRAW_FRAMEBUFFER]) {
          const here = bound(this, target)
          for (const [at, one] of here ?? []) if (one === texture) here!.delete(at)
        }
      }
      deleteTexture.call(this, texture)
    }
    it.framebufferTexture2D = function (...a) {
      bound(this, a[0])?.set(a[1], a[3])
      framebufferTexture2D.apply(this, a)
    }
    it.deleteFramebuffer = function (one) {
      if (one) attached.delete(one)
      deleteFramebuffer.call(this, one)
    }
    Object.assign(window, {
      held: (width: number) => {
        const used = new Set([...attached.values()].flatMap((x) => [...x.values()]))
        return [...sizes].filter(([texture, [w]]) => w === width && (!deleted.has(texture) || used.has(texture))).map(([texture, size]) => `${size.join(' x ')}${deleted.has(texture) ? ', still attached' : ''}`)
      },
    })
    // Those that have not been copied to since they got their size
    const fresh = new WeakSet<WebGLTexture>()
    const { texStorage2D, texImage2D, copyTexSubImage2D } = it
    const note = (gl: WebGL2RenderingContext, target: number, w: number, h: number): void => {
      const texture = target === gl.TEXTURE_2D && (gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null)
      if (!texture) return
      sizes.set(texture, [w, h])
      fresh.add(texture)
    }
    it.texStorage2D = function (this: WebGL2RenderingContext, ...a) {
      note(this, a[0], a[3], a[4])
      return texStorage2D.apply(this, a)
    }
    it.texImage2D = function (this: WebGL2RenderingContext, ...a: unknown[]) {
      if (a.length > 6) note(this, a[0] as number, a[3] as number, a[4] as number)
      ;(texImage2D as (...a: unknown[]) => void).apply(this, a)
    } as typeof texImage2D
    it.copyTexSubImage2D = function (this: WebGL2RenderingContext, ...a) {
      const from = this.getFramebufferAttachmentParameter(this.READ_FRAMEBUFFER, this.COLOR_ATTACHMENT0, this.FRAMEBUFFER_ATTACHMENT_OBJECT_NAME) as WebGLTexture | null
      const [w, h] = (from && sizes.get(from)) ?? [Infinity, Infinity]
      if (a[4] + a[6] > w || a[5] + a[7] > h) console.error(`a piece of ${a[6]} x ${a[7]} was copied from a picture of ${w} x ${h}`)
      const to = this.getParameter(this.TEXTURE_BINDING_2D) as WebGLTexture | null
      const [tw, th] = (to && sizes.get(to)) ?? [0, 0]
      if (to && fresh.delete(to) && tw * th > w * h) console.error(`a copy of ${tw} x ${th} was made for a picture of ${w} x ${h}`)
      return copyTexSubImage2D.apply(this, a)
    }
    let draws = 0
    it.drawArrays = function (...a) {
      // Asking takes time, so later only now and then
      if ((++draws < 500 || draws % 40 === 0) && this.getParameter(this.DRAW_FRAMEBUFFER_BINDING)) {
        const bits: number[] = []
        for (let i = 0; i < 8; i++) {
          const one = this.COLOR_ATTACHMENT0 + i
          if (this.getFramebufferAttachmentParameter(this.DRAW_FRAMEBUFFER, one, this.FRAMEBUFFER_ATTACHMENT_OBJECT_TYPE)) bits.push(this.getFramebufferAttachmentParameter(this.DRAW_FRAMEBUFFER, one, this.FRAMEBUFFER_ATTACHMENT_RED_SIZE) as number)
        }
        if (bits.reduce((sum, x) => sum + 4 * x, 0) > 256) console.error(`an old phone can't draw into ${bits.join(' + ')} bits at once`)
        if (bits.includes(32) && this.isEnabled(this.BLEND)) console.error("an old phone can't add to 32 bits")
      }
      return drawArrays.apply(this, a)
    }
  })
}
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

  if (kind === 'phone') {
    // A wide picture and then a tall one
    for (const [width, height] of [[1700, 420], [500, 1300], [1440, 900]] as const) {
      await page.setViewportSize({ width, height })
      await page.waitForTimeout(700)
      await samples(10)
    }
  }

  // A style is a filter of the browser, which the policy must let through
  await page.locator('.modes').getByRole('button', { name: 'Film' }).click()
  await page.getByRole('button', { name: 'Black and white' }).click()
  assert.match(await page.locator('.picture').evaluate((x) => getComputedStyle(x).filter), /grade-now/)
  await page.screenshot({ path: join(folder, `smoke${kind ?? ''}-style.png`) })
  await page.locator('.modes').getByRole('button', { name: 'Materials' }).click()

  t = Date.now()
  await page.locator('.file').click()
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('menuitem', { name: 'Open a file' }).click()])
  // An iPhone needs the field in the page, and can't choose a STEP file when its ending is asked for
  assert.deepEqual(await chooser.element().evaluate((x: HTMLInputElement) => [x.isConnected, /\.step/.test(x.accept)]), [true, kind !== 'phone'])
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
  const saved = join(folder, `smoke${kind ?? ''}-saved.png`)
  await file.saveAs(saved)
  console.log(`a draft of 2400 by 1600 after ${((Date.now() - t) / 1000).toFixed(1)} s`)
  assert.ok(statSync(saved).size > 1e6, 'the saved picture is empty')
  const pieces = (which: 'pieces' | 'beside' = 'pieces'): Promise<number[]> => page.evaluate((which) => (window as unknown as Card)[which].splice(0), which)
  /** Without a wait after each piece, minutes of work pile up. That can stop the whole screen of a computer. */
  const inPieces = async (what: string, least: number, which: 'pieces' | 'beside' = 'pieces'): Promise<void> => {
    if (!webgl) return
    // Chrome still gets its programs ready during the first ones
    const all = (await pieces(which)).slice(5)
    const longest = Math.max(...all)
    console.log(`${what}: ${all.length} pieces, the longest took ${longest.toFixed(0)} ms`)
    assert.ok(all.length >= least && longest < 1500, `${what}: ${all.length} pieces, the longest took ${longest} ms`)
  }
  await inPieces('the draft', 500)

  if (kind === 'phone') {
    // A see-through picture draws the shadow by itself, which nothing on the screen does then
    await page.getByRole('button', { name: 'Render', exact: true }).click()
    await page.getByLabel('Width').first().fill('1202')
    await page.getByLabel('Width').first().press('Enter')
    await page.getByRole('switch', { name: /See-through/ }).check()
    await Promise.all([page.waitForEvent('download', { timeout: 400000 }), page.getByRole('button', { name: 'Save the picture' }).click()])
    await page.waitForTimeout(1500)
    const held = await page.evaluate(() => (window as unknown as { held: (width: number) => string[] }).held(1202))
    console.log(`after a picture of 1202 points, ${held.length} of its size stay in memory`, held)
    assert.deepEqual(held, [])
    await pieces()
    await page.getByRole('button', { name: 'Render', exact: true }).click()
    await page.getByRole('switch', { name: /See-through/ }).uncheck()
    await page.keyboard.press('Escape')
  }

  // When the graphics card stops there is a message and no empty picture, and the next one can be saved right away
  let given = 0
  page.on('download', () => void given++)
  const press = async (stop: Stop): Promise<void> => {
    await page.getByRole('button', { name: 'Render', exact: true }).click()
    await page.getByLabel('Width').first().fill('480')
    await page.getByLabel('Width').first().press('Enter')
    const arm = (): Promise<void> => page.evaluate((stop) => void Object.assign(window, { stop }), stop)
    if (stop !== 'drawing') await arm()
    await page.getByRole('button', { name: 'Save the picture' }).click()
    if (stop === 'drawing') await arm()
  }
  const stops: [Stop, RegExp][] = [['drawing', /graphics card gave up/], ['reading', /graphics card gave up/], ['no room', /doesn't fit on the graphics card/]]
  if (!webgl) stops.push(['no room to read', /doesn't fit on the graphics card/])
  for (const [stop, message] of stops) {
    await pieces()
    const before = said.length
    await press(stop)
    await page.locator('.note', { hasText: 'could not be made' }).waitFor({ timeout: 120000 })
    assert.match((await page.locator('.note').textContent())!, message)
    // Chrome says which work it left out, because of the buffer that this test spoiled
    if (stop.startsWith('no room')) said.push(...said.splice(before).filter((x) => !x.includes('BufferUsage::(MapRead|MapWrite)') && !x.includes('is invalid due to a previous error')))
    assert.equal(given, 0, `${stop}: it saved a picture although the graphics card had stopped`)
    // At once, and while nobody looks at the tab: then timers are slow, so it waits in another way
    if (stop === 'reading') await page.evaluate(() => Object.defineProperty(document, 'hidden', { value: true, configurable: true }))
    await pieces()
    const [after] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), press('')])
    const second = join(folder, `smoke${kind ?? ''}-after-${stop.replaceAll(' ', '-')}.png`)
    await after.saveAs(second)
    assert.ok(statSync(second).size > 5e4, `${stop}: the picture after that is empty`)
    await inPieces(`the picture after that (${stop})`, 20)
    // The browser says when a tab can be seen again, and only then the picture on the screen goes on
    await page.evaluate(() => Reflect.deleteProperty(document, 'hidden') && document.dispatchEvent(new Event('visibilitychange')))
    given = 0
    console.log(`${stop}: a stopped graphics card is reported, and the next picture is saved`)
  }
  if (webgl) {
    // The small renderer beside the large one has a graphics card of its own to lose
    const light = page.getByRole('button', { name: 'Light it for me' })
    await page.evaluate(() => void Object.assign(window, { stop: 'reading beside' }))
    await light.click()
    await page.locator('.note', { hasText: 'The graphics card gave up' }).waitFor({ timeout: 120000 })
    await pieces('beside')
    // Both at the same time, while nobody looks: each has to wait for its own graphics card, without waking the other
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true })
      Object.assign(window, { asked: 0 })
    })
    t = Date.now()
    await light.click()
    await Promise.all([page.waitForEvent('download', { timeout: 300000 }), press('')])
    await page.getByRole('button', { name: /^See \d more lights/ }).waitFor({ timeout: 300000 })
    const often = ((await page.evaluate(() => (window as unknown as Card).asked)) / (Date.now() - t)) * 1000
    console.log(`a hidden tab asks a worker for the time ${often.toFixed(0)} times per second`)
    assert.ok(often > 1 && often < 400, `it asked ${often} times per second`)
    await page.evaluate(() => Reflect.deleteProperty(document, 'hidden'))
    await inPieces('lighting again', 20, 'beside')
    console.log('beside: a stopped graphics card is reported, and the next try finds a light')
  }

  if (!webgl) {
    // Chrome doesn't always give it back. Then the page says so, and has the same project after it was loaded again
    const before = said.length
    const parts = await page.locator('.part').allTextContents()
    await page.evaluate(() => {
      GPU.prototype.requestAdapter = async () => null
      Object.assign(window, { stop: 'drawing' })
    })
    await page.getByRole('heading', { name: 'The graphics card stopped' }).waitFor({ timeout: 30000 })
    await page.screenshot({ path: join(folder, 'smoke-gone.png') })
    // It was told what had happened, and nothing else
    assert.deepEqual(said.splice(before).filter((x) => !isKnown(x) && !/WebGL 2\.0 is required|A valid external Instance reference no longer exists|DXGI_ERROR_DEVICE_(HUNG|REMOVED|RESET)/.test(x)), [])
    await page.getByRole('button', { name: 'Load the page again' }).click()
    await page.waitForFunction(() => GPU.prototype.requestAdapter.toString().includes('native'))
    await samples(20)
    assert.deepEqual(await page.locator('.part').allTextContents(), parts)
    console.log('gone: a graphics card that stays away is reported, and the project is there after loading the page again')
  }

  // One file of the program after the other doesn't come, as when a new version was put online since the page was opened
  {
    const visitor = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    const without = async (file: string): Promise<void> => {
      await visitor.unrouteAll()
      await visitor.route(new RegExp(`/${file}(-[^/]*\\.js)?$`), (r) => r.fulfill({ status: 404, contentType: 'text/html', body: '' }))
    }
    const open = async (name: string, text: string, ...more: { name: string; mimeType: string; buffer: Buffer }[]): Promise<void> => {
      await visitor.locator('.file').click()
      const [chooser] = await Promise.all([visitor.waitForEvent('filechooser'), visitor.getByRole('menuitem', { name: 'Open a file' }).click()])
      await chooser.setFiles([{ name, mimeType: 'application/octet-stream', buffer: Buffer.from(text) }, ...more])
    }
    // Also for somebody who has asked for less movement: nothing else brings the line up
    await visitor.emulateMedia({ reducedMotion: 'reduce' })
    await without('index')
    await visitor.goto(`http://127.0.0.1:${port}/`)
    await visitor.getByText('Materialism is still loading').waitFor({ timeout: 15000 })
    const box = await visitor.getByText('Materialism is still loading').boundingBox()
    assert.ok(box && box.y > 0 && box.y + box.height < 900, `the line lies outside of the window, at ${box?.y}`)
    await visitor.screenshot({ path: join(folder, `smoke${kind ?? ''}-late.png`) })
    await without('openPbrEnergyLut')
    await visitor.getByRole('link', { name: 'load the page again' }).click()
    await visitor.getByRole('heading', { name: "A part of the program didn't load" }).waitFor({ timeout: 60000 })
    assert.equal(await visitor.getByText('Materialism is still loading').isVisible(), false)
    await visitor.screenshot({ path: join(folder, `smoke${kind ?? ''}-missing.png`) })
    for (const [file, name, text] of [['STLLoader', 'part.stl', 'solid a\nendsolid a\n'], ['cad\\.worker', 'part.step', 'ISO-10303-21;'], ['occt\\.js', 'part.step', 'ISO-10303-21;'], ['occt-import-js\\.wasm', 'part.step', 'ISO-10303-21;'], ['EXRLoader', 'sun.exr', 'v/1']] as const) {
      await without(file)
      await visitor.getByRole('button', { name: /Load (the page )?again/ }).first().click()
      await visitor.waitForFunction(() => /^\d+ of|Finished/.test(document.querySelector('.progress')?.textContent ?? ''), undefined, { timeout: 60000 })
      await open(name, text)
      await visitor.locator('.note[data-bad]', { hasText: 'A part of the program did not load' }).waitFor({ timeout: 30000 })
    }
    if (!webgl) {
      await without('WGPUCaustics')
      await visitor.getByRole('button', { name: 'Load again' }).click()
      await visitor.waitForFunction(() => /^\d+ of|Finished/.test(document.querySelector('.progress')?.textContent ?? ''), undefined, { timeout: 60000 })
      await visitor.getByRole('button', { name: 'Render' }).click()
      await visitor.getByText('Best', { exact: true }).first().click()
      await visitor.getByRole('button', { name: 'Save the picture' }).click()
      await visitor.locator('.note[data-bad]', { hasText: 'A part of the program did not load' }).waitFor({ timeout: 60000 })
    }
    // The next file opens well, and that doesn't cover the message
    await without('STLLoader')
    await visitor.getByRole('button', { name: 'Load again' }).click()
    await visitor.waitForFunction(() => /^\d+ of|Finished/.test(document.querySelector('.progress')?.textContent ?? ''), undefined, { timeout: 60000 })
    await open('part.stl', 'solid a\nendsolid a\n', { name: 'three.obj', mimeType: 'text/plain', buffer: Buffer.from(threeParts(false)) })
    await visitor.waitForFunction(() => document.querySelectorAll('.tree .part').length === 3 && !document.querySelector('.busy'), undefined, { timeout: 30000 })
    await visitor.locator('.note[data-bad]', { hasText: 'A part of the program did not load' }).waitFor({ timeout: 2000 })
    await visitor.context().close()
    // A browser that keeps nothing: the click must not load the page again, and says why
    const [good, stl, step] = [['three.obj', threeParts(false)], ['part.stl', 'solid a\nendsolid a\n'], ['part.step', 'ISO-10303-21;']].map(([name, text]) => ({ name: name!, mimeType: 'application/octet-stream', buffer: Buffer.from(text!) }))
    // The warning about the storage comes 0.6 s after the good file: after the failure, before it, and between two of them
    for (const [reader, late, files] of [[/STLLoader/, 0, [stl!, good!]], [/cad\.worker/, 2000, [good!, step!]], [/STLLoader|cad\.worker/, 2000, [stl!, good!, step!]]] as const) {
      const closed = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
      await closed.addInitScript(() => Object.defineProperty(window, 'indexedDB', { get: () => { throw new Error('No storage here') } }))
      await closed.route(reader, async (r) => {
        await new Promise((done) => setTimeout(done, late))
        await r.fulfill({ status: 404, contentType: 'text/html', body: '' })
      })
      await closed.goto(`http://127.0.0.1:${port}/`)
      await closed.waitForFunction(() => document.querySelectorAll('.tree .part').length > 5, undefined, { timeout: 60000 })
      await closed.locator('.file').click()
      const [chooser] = await Promise.all([closed.waitForEvent('filechooser'), closed.getByRole('menuitem', { name: 'Open a file' }).click()])
      await chooser.setFiles([...files])
      // Both reasons stand there, and neither covers the other
      await closed.waitForFunction(() => document.querySelectorAll('.tree .part').length === 3 && !document.querySelector('.busy'), undefined, { timeout: 30000 })
      await closed.locator('.note[data-bad]', { hasText: /A part of the program did not load.*Save it to a file before you close the page/ }).waitFor({ timeout: 5000 })
      await closed.getByRole('button', { name: 'Load again' }).click()
      await closed.locator('.note[data-bad]', { hasText: /^This browser can't keep your project/ }).waitFor({ timeout: 5000 })
      assert.equal(await closed.locator('.tree .part').count(), 3)
      await closed.context().close()
    }
    // A pattern is drawn as one plain colour until its file is there. Without WebGPU it always is
    if (!webgl) {
      const plain = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
      const drawn = (): Promise<unknown> => plain.waitForFunction(() => /^\d\d+ of|Finished/.test(document.querySelector('.progress')?.textContent ?? ''), undefined, { timeout: 60000 })
      const said = plain.locator('.note[data-bad]', { hasText: 'A part of the program did not load' })
      const save = async (): Promise<void> => {
        await plain.getByRole('button', { name: 'Render' }).click()
        await plain.getByText('Draft', { exact: true }).first().click()
        await plain.getByRole('button', { name: 'Save the picture' }).click()
      }
      let asked = 0
      await plain.route(/\/runtime(-[^/]*\.js)?$/, (r) => (asked++, r.fulfill({ status: 404, contentType: 'text/html', body: '' })))
      await plain.goto(`http://127.0.0.1:${port}/`)
      await drawn()
      assert.ok(asked > 0, 'the file was asked for')
      // The sample has no pattern, so nothing is missing in it, and it can be saved. A message goes by itself after 12 seconds
      await plain.waitForTimeout(2000)
      assert.equal(await plain.locator('.note').count(), 0)
      const [first] = await Promise.all([plain.waitForEvent('download', { timeout: 120000 }), save()])
      assert.match(first.suggestedFilename(), /\.png$/)
      assert.equal(await plain.locator('.note[data-bad]').count(), 0)
      await plain.keyboard.press('Escape')
      // With a pattern it is said on the screen, and again in place of a picture that would show one plain colour
      await plain.locator('.tree .part').filter({ hasText: 'Front plate' }).first().click()
      await plain.getByPlaceholder('Find a material').fill('Checked, black and white')
      await plain.locator('.chip').first().click()
      await said.waitFor({ timeout: 30000 })
      await plain.getByRole('button', { name: 'Close this message' }).click()
      let downloads = 0
      plain.on('download', () => void downloads++)
      await save()
      await said.waitFor({ timeout: 60000 })
      await plain.waitForTimeout(3000)
      assert.equal(await plain.getByRole('button', { name: 'Stop' }).count(), 0, 'nothing is being made any more')
      assert.equal(downloads, 0)
      await plain.unrouteAll()
      const before = await plain.evaluate(() => performance.timeOrigin)
      await plain.getByRole('button', { name: 'Load again' }).click()
      await plain.waitForFunction((before) => performance.timeOrigin > before, before, { timeout: 30000 })
      await drawn()
      await plain.locator('.tree .part').filter({ hasText: 'Front plate' }).first().click()
      await plain.getByPlaceholder('Find a material').fill('Checked, black and white')
      await plain.locator('.chip[data-on]').filter({ hasText: 'Checked, black and white' }).waitFor({ timeout: 5000 })
      const [second] = await Promise.all([plain.waitForEvent('download', { timeout: 120000 }), save()])
      await second.saveAs(join(folder, 'smoke-pattern.png'))
      assert.equal(await plain.locator('.note[data-bad]').count(), 0)
      await plain.context().close()
      console.log('pattern: without the file that draws it, nothing is said about a product that has none, and no picture is saved of one that has')
    }
    console.log('missing: a file of the program that does not come is reported as that, and the page can be loaded again')
  }

  await page.goto(`http://127.0.0.1:${port}/about.html`)
  await page.locator('iframe').scrollIntoViewIfNeeded()
  const turned = page.frameLocator('iframe').getByRole('slider', { name: 'Table radio' })
  // It can be turned once its first picture is there
  await page.frameLocator('iframe').locator('[aria-valuetext]').waitFor({ timeout: 60000 })
  await turned.press('ArrowRight')
  assert.equal(await turned.getAttribute('aria-valuetext'), '15°')
  await page.waitForTimeout(500)
  await page.screenshot({ path: join(folder, `smoke${kind ?? ''}-about.png`), fullPage: true })
  assert.ok((await (await fetch(`http://127.0.0.1:${port}/licences.txt`)).text()).includes('Open CASCADE'))
  assert.deepEqual([...asked], [`127.0.0.1:${port}`], 'it asked another address for something')
  // With WebGL, MuTracer sometimes binds a table one moment before it is filled. Chrome says so, and the picture is right
  assert.deepEqual(said.filter((x) => !isKnown(x) && !(webgl && x === 'warning: WebGL: INVALID_ENUM: texImage2D: invalid format')), [])
  console.log('ok')
} catch (e) {
  console.log(said)
  await page.screenshot({ path: join(folder, `smoke${kind ?? ''}-wrong.png`) })
  throw e
} finally {
  await browser.close()
  await server.close()
}
