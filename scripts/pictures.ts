// Makes the pictures of the README, of the about page and of links to it, in the real program: node scripts/pictures.ts [studio|strips|looks|card|turning ...]
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Page } from 'playwright-core'
import { openPage } from './browser.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const only = process.argv.slice(2)
const wanted = (name: string): boolean => only.length === 0 || only.includes(name)
const about = join(root, 'public/about')
mkdirSync(about, { recursive: true })
/** A PNG as WebP, or as JPEG for readers that know nothing else. */
function keep(png: Buffer, to: string, width: number, quality = 84): void {
  const from = join(tmpdir(), 'materialism-picture.png')
  writeFileSync(from, png)
  if (to.endsWith('.webp')) execFileSync('cwebp', ['-quiet', '-q', String(quality), '-resize', String(width), '0', from, '-o', to])
  else execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', String(quality), '--resampleWidth', String(width), from, '--out', to], { stdio: 'ignore' })
  unlinkSync(from)
  console.log(to.slice(root.length))
}
const store = <T>(page: Page, run: string): Promise<T> => page.evaluate(`import('/src/app/store.ts').then(async (s) => { const e = await import('/src/core/project.ts'); ${run} })`) as Promise<T>
async function program(width: number, height: number, scale: number): Promise<{ page: Page; close: () => Promise<void> }> {
  const o = await openPage('', { width, height }, scale)
  await o.page.waitForFunction(() => document.querySelectorAll('.tree .part').length > 5, undefined, { timeout: 60000 })
  return o
}
const finished = (page: Page): Promise<unknown> => page.waitForFunction(() => document.querySelector('.progress')?.textContent?.startsWith('Finished'), undefined, { timeout: 240000 })
const mode = (page: Page, name: string): Promise<void> => page.locator('.modes').getByRole('button', { name }).click()
const picture = (page: Page, change: string, width: number, height: number): Promise<Buffer> =>
  store<string>(page, `let p = s.project.value; ${change}
    const blob = await s.theStage().take(p, { width: ${width}, height: ${height}, samples: 600, transparent: false, type: 'image/png' })
    return new Promise((done) => { const r = new FileReader(); r.onload = () => done(r.result); r.readAsDataURL(blob) })`).then((x) => Buffer.from(x.split(',')[1]!, 'base64'))

if (wanted('studio')) {
  const { page, close } = await program(1440, 900, 2)
  await page.locator('.tree .part .row', { hasText: 'Case' }).click()
  await page.mouse.move(720, 26)
  await page.waitForTimeout(1500)
  await finished(page)
  const png = await page.screenshot()
  keep(png, join(root, 'docs/studio.jpg'), 1600)
  keep(png, join(about, 'studio.webp'), 2000)
  await close()
}
if (wanted('strips')) {
  const { page, close } = await program(1120, 900, 2)
  const strip = async (name: string): Promise<void> => {
    await page.mouse.move(560, 26)
    await page.waitForTimeout(500)
    keep(await page.locator('.tray').screenshot(), join(about, `${name}.webp`), 1680)
  }
  const tiles = (): Promise<unknown> => page.waitForFunction(() => { const all = [...document.querySelectorAll<HTMLImageElement>('.tile img')]; return all.length === document.querySelectorAll('.tile').length && all.every((x) => x.naturalWidth > 0) }, undefined, { timeout: 90000 })
  await page.locator('.tree .part .row', { hasText: 'Case' }).click()
  await finished(page)
  await strip('materials')
  for (const [name, as] of [['Light', 'light'], ['Camera', 'camera'], ['Film', 'film']] as const) {
    await mode(page, name)
    // Until the tiles of the mode before are gone
    await page.waitForTimeout(400)
    await tiles()
    await strip(as)
  }
  await close()
}
if (wanted('looks')) {
  const { page, close } = await program(1440, 900, 1)
  const all: string[] = []
  for (const shot of [0, 2]) for (const look of [0, 1, 2]) all.push((await picture(page, `p = { ...e.openShot(p, p.shots[${shot}].id), look: p.looks[${look}].id }`, 1068, 800)).toString('base64'))
  const sheet = await page.evaluate(async (all) => {
    const [w, h, gap] = [534, 400, 6]
    const c = new OffscreenCanvas(3 * w + 2 * gap, 2 * h + gap)
    const g = c.getContext('2d')!
    g.fillStyle = '#202020'
    g.fillRect(0, 0, c.width, c.height)
    g.imageSmoothingQuality = 'high'
    for (const [i, x] of all.entries()) {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${x}`)).blob())
      // The middle of the picture, in the shape of a field
      const wide = (image.height * w) / h
      g.drawImage(image, (image.width - wide) / 2, 0, wide, image.height, (i % 3) * (w + gap), Math.floor(i / 3) * (h + gap), w, h)
    }
    const bytes = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer())
    return btoa(Array.from(bytes, (x) => String.fromCharCode(x)).join(''))
  }, all)
  keep(Buffer.from(sheet, 'base64'), join(root, 'docs/looks.jpg'), 1614)
  await close()
}
if (wanted('card')) {
  const { page, close } = await program(1440, 900, 1)
  keep(await picture(page, `const c = await import('/src/core/camera.ts'); p = e.setPicture(p, { width: 1200, height: 630 }); p = { ...p, camera: c.frame(p.camera, s.bounds.value, 1200 / 630, 1.02) }`, 2400, 1260), join(root, 'public/card.jpg'), 1200)
  await close()
}
if (wanted('turning')) {
  const { page, close } = await program(1440, 900, 1)
  await page.getByRole('button', { name: 'Render', exact: true }).click()
  await page.getByRole('radio', { name: 'Website' }).click()
  await page.getByRole('combobox', { name: 'Pictures in one turn' }).selectOption('24')
  await page.getByRole('combobox', { name: 'Width in pixels' }).selectOption('800')
  await page.getByRole('radio', { name: 'Good' }).click()
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 900000 }), page.getByRole('button', { name: 'Save the page' }).click()])
  copyFileSync((await file.path())!, join(root, 'public/samples/turning.html'))
  console.log('public/samples/turning.html')
  await close()
}
