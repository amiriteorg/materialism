// Does the jobs of README.md in the real program, with mouse and keyboard, in the Chrome on this computer:
// npm run test:window [-- folder [job ...]]. It needs a graphics card, so it isn't part of `npm test`.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { crc32, deflateSync } from 'node:zlib'
import { join } from 'node:path'
import type { Download, Page } from 'playwright-core'
import { openPage } from '../scripts/browser.ts'

const [folder = join(tmpdir(), 'materialism'), ...only] = process.argv.slice(2)
mkdirSync(folder, { recursive: true })
const root = new URL('..', import.meta.url).pathname
const step = readFileSync(join(root, 'samples/radio.step'), 'utf8')

const o = await openPage('', { width: 1440, height: 900 })
const page: Page = o.page
const shot = (name: string): Promise<unknown> => page.screenshot({ path: join(folder, `${name}.png`) })
const button = (name: string | RegExp, exact = true) => page.getByRole('button', { name, exact })
const mode = (name: string): Promise<void> => page.locator('.modes').getByRole('button', { name }).click()
const store = <T>(run: string): Promise<T> => page.evaluate(`import('/src/app/store.ts').then((s) => { ${run} })`) as Promise<T>
const settle = async (samples = 40): Promise<void> => {
  await page.waitForTimeout(300)
  await page.waitForFunction((n) => { const m = /^(\d+) of|Finished/.exec(document.querySelector('.progress')?.textContent ?? ''); return !!m && (!m[1] || Number(m[1]) >= n) }, samples, { timeout: 90000 })
}
async function give(open: () => Promise<unknown>, files: { name: string; mimeType: string; buffer: Buffer }[]): Promise<void> {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), open()])
  await chooser.setFiles(files)
}
async function saved(start: () => Promise<unknown>, timeout = 240000): Promise<{ name: string; path: string; bytes: Buffer }> {
  const [d] = await Promise.all([page.waitForEvent('download', { timeout }) as Promise<Download>, start()])
  const path = join(folder, d.suggestedFilename())
  await d.saveAs(path)
  return { name: d.suggestedFilename(), path, bytes: readFileSync(path) }
}
const at = async (x: number, y: number): Promise<[number, number]> => {
  const b = (await page.locator('.picture').boundingBox())!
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
      for (let y = 0.02; y < 1; y += 0.02) for (let x = 0.02; x < 1; x += 0.0133) if (k.pick(c.rayAt(v.camera, x, y, s.aspect.value), targets)?.id === part.id) hits.push([x, y])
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
  await page.locator('.mark').click()
  await page.getByRole('menuitem', { name: item }).click()
  await page.waitForTimeout(200)
  if (answer && (await page.getByRole('button', { name: answer, exact: true }).last().isVisible())) await page.getByRole('button', { name: answer, exact: true }).last().click()
}
const sampleAgain = async (): Promise<void> => {
  await menu('Open the sample')
  await page.waitForFunction(() => !!document.querySelector('.sample') && document.querySelectorAll('.part').length > 5, undefined, { timeout: 60000 })
}
const chip = async (name: string): Promise<[number, number]> => {
  await page.getByPlaceholder('Find a material').fill(name)
  const b = (await page.locator('.chip').first().boundingBox())!
  return [b.x + b.width / 2, b.y + 40]
}
const materialOf = (name: string): Promise<string> => store(`const p = s.project.value; const part = Object.values(p.parts).find((x) => x.name === ${JSON.stringify(name)}); return p.materials[s.currentLook.value.assign[part.id]].name`)
const slide = async (label: string, value: string): Promise<void> => {
  const field = page.getByRole('textbox', { name: new RegExp(`^${label}(,|$)`) })
  await field.fill(value)
  await field.press('Enter')
}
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
    'open: a STEP file with its parts, and a newer version of it that keeps the materials',
    async () => {
      await give(() => button('Open').click(), [{ name: 'radio.step', mimeType: 'application/step', buffer: Buffer.from(step) }])
      await page.waitForFunction(() => /26/.test(document.querySelector('.tree header .quiet')?.textContent ?? '') && !document.querySelector('.sample'), undefined, { timeout: 60000 })
      await settle()
      await drag(await chip('Oak'), await find('Case'))
      await drag(await chip('Copper'), await find('Knob'))
      assert.equal(await materialOf('Case'), 'Oak, oiled')
      // The newer file: one part has another name, one has another colour
      const newer = step.replaceAll("'Knob'", "'Volume knob'").replaceAll("'Socket'", "'USB socket'")
      assert.notEqual(newer, step)
      await page.keyboard.press('Escape')
      await give(() => button('Update').click(), [{ name: 'radio-v2.step', mimeType: 'application/step', buffer: Buffer.from(newer) }])
      await page.waitForFunction(() => /renamed/.test(document.querySelector('.note')?.textContent ?? ''), undefined, { timeout: 60000 })
      assert.match((await page.locator('.note p').textContent())!, /26 parts keep their material, 2 renamed/)
      assert.equal(await materialOf('Case'), 'Oak, oiled')
      assert.equal(await materialOf('Volume knob'), 'Copper')
      await settle()
      await shot('1-open')
    },
  ],
  [
    'mesh: an OBJ file without normals or units, beside the first file',
    async () => {
      const box = (n: number, x: number): string => `o Box ${n}\n${[0, 1].flatMap((a) => [0, 1].flatMap((b) => [0, 1].map((c) => `v ${x + a * 0.05} ${b * 0.05} ${c * 0.05}`))).join('\n')}\n${['1 2 4 3', '5 7 8 6', '1 5 6 2', '3 4 8 7', '1 3 7 5', '2 6 8 4'].map((f) => `f ${f.split(' ').map((i) => Number(i) + (n - 1) * 8).join(' ')}`).join('\n')}\n`
      await menu('New project')
      await give(() => button('Open').click(), [{ name: 'boxes.obj', mimeType: 'text/plain', buffer: Buffer.from(box(1, 0) + box(2, 0.1)) }])
      await page.waitForFunction(() => document.querySelectorAll('.part').length === 2, undefined, { timeout: 30000 })
      const size = await store<number[]>('const b = s.bounds.value; return b.max.map((x, i) => x - b.min[i])')
      assert.ok(size[0]! > 5, `The boxes are ${size} mm`)
      await settle()
      await shot('1-mesh')
      await sampleAgain()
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
      const text = (name: string, content: string) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(content) })
      for (const [kind, files] of [
        ['obj', [text('plate.obj', obj), text('plate.mtl', 'newmtl Enamel\nKd 1 1 1\nmap_Kd plate.png\n'), { name: 'plate.png', mimeType: 'image/png', buffer: color }]],
        ['glb', [{ name: 'plate.glb', mimeType: 'model/gltf-binary', buffer: glb }]],
      ] as const) {
        await menu('New project')
        await give(() => button('Open').click(), [...files])
        await page.waitForFunction(() => document.querySelectorAll('.part').length === 1, undefined, { timeout: 30000 })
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
        await button('Save picture').click()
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
      const kept = await saved(() => button('Save project').click())
      await menu('New project')
      await give(() => button('Open').click(), [{ name: kept.name, mimeType: 'application/zip', buffer: kept.bytes }])
      await page.waitForFunction(() => document.querySelectorAll('.part').length === 1, undefined, { timeout: 30000 })
      const pictures = await store<string>("return new Promise((ok) => setTimeout(() => { const k = Object.values(s.project.value.materials)[0].skin; ok(['color', 'rough', 'metal', 'relief'].map((x) => s.shelf.image(k[x])?.width).join()) }, 500))")
      assert.equal(pictures, '256,256,256,256')
      await sampleAgain()
    },
  ],
  [
    'drag: a material goes onto a part, and its changes show on every part that shares it',
    async () => {
      await settle()
      const [x, y] = await find('Front plate')
      const from = await chip('Anodised orange')
      await page.mouse.move(...from)
      await page.mouse.down()
      await page.mouse.move(x, y, { steps: 10 })
      await page.waitForTimeout(1500)
      assert.notEqual(await materialOf('Front plate'), 'Anodised orange', 'nothing changes before the button is let go')
      await shot('2-trying')
      await page.mouse.up()
      assert.equal(await materialOf('Front plate'), 'Anodised orange')
      assert.equal(await materialOf('Case'), 'Oak, oiled', 'only the part under the pointer changes')
      await click('Button left')
      await click('Button right', ['Shift'])
      await page.mouse.click(...(await chip('Anodised orange')))
      assert.equal(await materialOf('Button right'), 'Anodised orange')
      await click('Front plate')
      await slide('Roughness', '80')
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
      const t0 = Date.now()
      await drag(await at(0.05, 0.1), await at(0.35, 0.2))
      const after = await store<number[]>('return s.project.value.camera.position')
      assert.ok(Math.hypot(...before.map((x, i) => x - after[i]!)) > 50)
      await settle(4)
      const first = Date.now() - t0
      await settle(100)
      console.log(`    a picture ${((first) / 1000).toFixed(1)} s after the movement began, 100 samples after ${((Date.now() - t0) / 1000).toFixed(1)} s`)
      await shot('3-turned')
      await button('Show all of the product').click()
    },
  ],
  [
    'light: a lamp lands where the click should shine',
    async () => {
      await sampleAgain()
      await mode('Light')
      await button('Dark with edges of light').click()
      await settle()
      await button('Add a lamp').click()
      const spot = await find('Case')
      await page.mouse.click(...spot)
      await settle(60)
      const angle = await store<number>(`
        return Promise.all([import('/src/core/light.ts'), import('/src/core/camera.ts'), import('/src/core/pick.ts'), import('/src/core/math.ts')]).then(([l, c, k, m]) => {
          const v = s.project.value; const b = document.querySelector('.picture').getBoundingClientRect()
          const hit = k.pick(c.rayAt(v.camera, (${spot[0]} - b.left) / b.width, (${spot[1]} - b.top) / b.height, s.aspect.value), s.targets())
          const lamp = s.currentLight.value.lamps.at(-1); const d = l.toDirection(lamp.turn, lamp.height)
          const eye = m.normalize(m.sub(v.camera.position, hit.point)); const half = m.normalize(m.add(d, eye))
          return Math.acos(Math.min(1, Math.abs(m.dot(half, m.normalize(hit.normal))))) * 180 / Math.PI
        })`)
      assert.ok(angle < 0.1, `The highlight misses the spot by ${angle} degrees`)
      await slide('Brightness', '30')
      await settle(60)
      await shot('4-lamp')
      // A lamp can be moved in the picture of the light too
      const lamp = page.locator('.lamp[data-on]')
      const b = (await lamp.boundingBox())!
      const was = await store<number>('return s.currentLight.value.lamps.at(-1).turn')
      await drag([b.x + b.width / 2, b.y + b.height / 2], [b.x + b.width / 2 + 30, b.y + b.height / 2 + 10])
      assert.notEqual(await store<number>('return s.currentLight.value.lamps.at(-1).turn'), was)
    },
  ],
  [
    'camera: a lens, a sharp spot, and a kept view',
    async () => {
      await sampleAgain()
      await mode('Camera')
      await button('Three-quarter').click()
      await button('50').click()
      await page.getByRole('switch', { name: /Blur/ }).check()
      await slide('Aperture', '1.4')
      await button('Click what should be sharp').click()
      await page.mouse.click(...(await find('Knob')))
      const camera = await store<{ lens: number; fstop: number; focus: number[] | null }>('return s.project.value.camera')
      assert.equal(camera.lens, 50)
      assert.ok(camera.focus && camera.focus[2]! > 30)
      await settle(80)
      await button('Keep this view').click()
      assert.equal(await page.locator('.shots li img').count(), 5)
      await shot('5-camera')
      await button(/^Open Front/, false).click()
      assert.notEqual(await store<number>('return s.project.value.camera.lens'), 50)
      await page.getByRole('button', { name: 'Open Shot 1' }).click()
      assert.equal(await store<number>('return s.project.value.camera.lens'), 50)
    },
  ],
  [
    'save: a clean picture at print size, with and without a background',
    async () => {
      await sampleAgain()
      await settle(8)
      await button('Save picture').click()
      await button('A5').click()
      const t0 = Date.now()
      const full = await saved(() => button('Save the picture').click())
      console.log(`    A5 at 300 points an inch in ${((Date.now() - t0) / 1000).toFixed(0)} s, ${(full.bytes.length / 1e6).toFixed(1)} MB`)
      const a = await look(full.bytes, [[0, 0], [1, 0], [0.5, 0.02]])
      assert.deepEqual([a.width, a.height], [2480, 1653])
      for (const c of a.colors) assert.deepEqual(c, [0xb9, 0xb7, 0xb2, 255], 'the backdrop has exactly its colour')
      assert.equal(full.bytes.readUInt32BE(full.bytes.indexOf('pHYs') + 4), 11811)
      await button('Save picture').click()
      await button('Web').click()
      await page.getByRole('switch', { name: /See-through/ }).check()
      const clear = await saved(() => button('Save the picture').click())
      const [corner, middle] = (await look(clear.bytes, [[0, 0], [0.5, 0.5]])).colors
      assert.equal(corner![3], 0)
      assert.equal(middle![3], 255)
    },
  ],
  [
    'label: a logo on a part, with a material of its own',
    async () => {
      await sampleAgain()
      await settle(8)
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><circle cx="100" cy="100" r="96" fill="#d9381e"/><path d="M60 140 100 50l40 90" fill="none" stroke="#fff" stroke-width="22"/></svg>'
      await give(() => button('Add a label or logo').click(), [{ name: 'badge.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) }])
      await page.waitForSelector('.aim')
      const b = (await page.locator('.picture').boundingBox())!
      const [x, y] = await find('Case')
      await page.mouse.click(x, y)
      assert.equal(await store<number>('return s.project.value.labels.length'), 2)
      void b
      await slide('Width', '26')
      await slide('Metal', '100')
      const l = await store<{ width: number; metal: number; ratio: number }>('return s.project.value.labels.at(-1)')
      assert.deepEqual([l.width, l.metal, l.ratio], [26, 1, 1])
      await settle(80)
      await shot('7-label')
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
      await slide('Roughness', '20')
      await page.getByLabel('Pattern').selectOption('hammered')
      await slide('Size', '30')
      await page.waitForFunction(() => document.querySelector<HTMLImageElement>('.subject img')?.src.startsWith('blob:'), undefined, { timeout: 60000 })
      await button('Keep in my library').click()
      await settle(60)
      await shot('8-library')
      await page.waitForTimeout(500)
      await page.reload()
      await page.waitForFunction(() => document.querySelectorAll('.part').length > 5, undefined, { timeout: 60000 })
      await page.locator('.tabs').getByRole('button', { name: 'Mine' }).click()
      await drag(await (async () => { const b = (await page.locator('.chip').first().boundingBox())!; return [b.x + 44, b.y + 40] as [number, number] })(), await find('Front plate'))
      const m = await store<{ color: string; rough: number; finish: string; finishSize: number }>(`const p = s.project.value; const part = Object.values(p.parts).find((x) => x.name === 'Front plate'); return p.materials[s.currentLook.value.assign[part.id]]`)
      assert.deepEqual([m.color, m.rough, m.finish, m.finishSize], ['#2f6f62', 0.2, 'hammered', 30])
    },
  ],
  [
    'sheet: all looks in all shots at once',
    async () => {
      await sampleAgain()
      await settle(8)
      await store(`return import('/src/core/project.ts').then((e) => s.change(e.setPicture(s.project.value, { width: 600, height: 400 })))`)
      await button('Save picture').click()
      await page.getByRole('radio', { name: 'All looks and shots' }).click()
      await page.getByRole('radio', { name: 'Draft' }).click()
      await shot('9-all')
      const t0 = Date.now()
      const zip = await saved(() => button('Save all pictures').click(), 400000)
      const names = [...zip.bytes.toString('latin1').matchAll(/PK\x01\x02[\s\S]{42}(Table radio - [^\x00-\x1f]+?\.png)/g)].map((m) => m[1])
      assert.equal(new Set(names).size, 12)
      console.log(`    12 pictures in ${((Date.now() - t0) / 1000).toFixed(0)} s`)
    },
  ],
  [
    'film: a product that comes apart while the camera goes around it',
    async () => {
      await sampleAgain()
      await mode('Film')
      await page.getByRole('radio', { name: 'Turntable' }).click()
      await slide('Seconds', '2')
      await page.getByRole('radio', { name: '24', exact: true }).click()
      const ruler = (await page.locator('.ruler').boundingBox())!
      await page.mouse.click(ruler.x + ruler.width / 2, ruler.y + 10)
      await settle(40)
      await shot('10-apart')
      await button('Save film').click()
      await page.getByRole('radio', { name: '720p' }).click()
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
        for (const t of [0.02, 1]) {
          video.currentTime = t
          await new Promise((ok) => (video.onseeked = ok))
          const c = new OffscreenCanvas(video.videoWidth, video.videoHeight)
          const g = c.getContext('2d', { willReadFrequently: true })!
          g.drawImage(video, 0, 0)
          colors.push([...g.getImageData(10, 10, 1, 1).data])
        }
        return { width: video.videoWidth, height: video.videoHeight, seconds: video.duration, colors }
      }, film.bytes.toString('base64'))
      assert.deepEqual([v.width, v.height, v.seconds], [1080, 720, 2])
      for (const c of v.colors) for (const [i, x] of [0xb9, 0xb7, 0xb2].entries()) assert.ok(Math.abs(c[i]! - x) <= 3, `the backdrop is ${c}`)
    },
  ],
  [
    'menu: nothing is lost when another project takes the place of this one',
    async () => {
      await menu('New project')
      await page.getByText('Drop a CAD or 3D file here').waitFor()
      await shot('9-new')
      await give(() => page.locator('.nothing').getByRole('button', { name: 'Open a file' }).click(), [{ name: 'radio.step', mimeType: 'application/step', buffer: Buffer.from(step) }])
      await page.waitForFunction(() => document.querySelectorAll('.part').length === 26, undefined, { timeout: 60000 })
      const name = await store<string>('return s.project.value.name')
      const question = page.getByRole('heading', { name: `Save ${name} first?` })
      await menu('New project', null)
      await question.waitFor()
      await shot('9-question')
      await page.keyboard.press('Escape')
      await question.waitFor({ state: 'hidden' })
      assert.equal(await page.locator('.part').count(), 26, 'Escape must keep the project')
      await menu('New project', null)
      const file = await saved(() => page.locator('dialog[open]').getByRole('button', { name: 'Save project' }).click())
      assert.equal(file.name, `${name}.materialism`)
      await page.getByText('Drop a CAD or 3D file here').waitFor()
      // From the saved file: only looking around doesn't make it a changed project
      await give(() => button('Open').click(), [{ name: file.name, mimeType: 'application/zip', buffer: file.bytes }])
      await page.waitForFunction(() => document.querySelectorAll('.part').length === 26, undefined, { timeout: 60000 })
      await drag(await at(0.05, 0.05), await at(0.2, 0.1))
      await menu('Open the sample', null)
      await page.waitForFunction(() => !!document.querySelector('.sample'), undefined, { timeout: 60000 })
    },
  ],
  [
    'project: saved to a file, opened again, and still there after closing the tab',
    async () => {
      await sampleAgain()
      const file = await saved(() => button('Save project').click())
      assert.equal(file.name, 'Table radio.materialism')
      const before = await store<string>('return JSON.stringify(s.project.value)')
      await menu('New project')
      await give(() => button('Open').click(), [{ name: file.name, mimeType: 'application/zip', buffer: file.bytes }])
      await page.waitForFunction(() => document.querySelectorAll('.part').length > 5)
      assert.deepEqual(JSON.parse(await store<string>('return JSON.stringify(s.project.value)')), JSON.parse(before))
      await button('Graphite').click()
      await page.waitForTimeout(4000)
      await page.reload()
      await page.waitForFunction(() => document.querySelectorAll('.part').length > 5, undefined, { timeout: 60000 })
      assert.equal(await store<string>('return s.currentLook.value.name'), 'Graphite')
      await store(`return new Promise((ok) => { const r = indexedDB.deleteDatabase('materialism'); r.onsuccess = r.onerror = r.onblocked = ok })`)
    },
  ],
]

let failed = 0
await page.waitForFunction(() => document.querySelectorAll('.part').length > 5, undefined, { timeout: 60000 })
for (const [name, run] of jobs) {
  if (only.length > 0 && !only.some((x) => name.startsWith(x))) continue
  const t0 = Date.now()
  const errors = o.errors.length
  try {
    await run()
    assert.deepEqual(o.errors.slice(errors).filter((e) => !e.includes('404')), [], 'the browser reported errors')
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
