// Makes the pictures in public/scans/: node scripts/scans.ts folder [id ...]
// They come from Poly Haven and ambientCG, who gave them away under CC0. Downloads go into the folder and are used again.
// It cuts a piece out of each one that repeats without a seam, and turns wood so that it runs sideways like our own. The
// colour picture becomes how much darker or lighter each point is than the mean, so that a material can have any colour.
// What it measures (mean colour, roughness, how deep the relief is) goes into src/core/scanned.ts.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SCANNED } from '../src/core/scanned.ts'
import type { Scanned } from '../src/core/scanned.ts'
import { SCANS } from '../src/core/scans.ts'
import type { Scan, ScanId } from '../src/core/scans.ts'
import { openPage } from './browser.ts'

const [folder, ...only] = process.argv.slice(2)
if (!folder) throw new Error('Which folder may the downloads go into?')
mkdirSync(folder, { recursive: true })
const root = fileURLToPath(new URL('..', import.meta.url))
const out = join(root, 'public/scans')
mkdirSync(out, { recursive: true })
const get = async (url: string): Promise<Response> => {
  const r = await fetch(url, { headers: { 'User-Agent': 'scans-script' } })
  if (!r.ok) throw new Error(`${url}: ${r.status}`)
  return r
}
const keep = async (name: string, url: () => string): Promise<string> => {
  const path = join(folder, name)
  if (!existsSync(path)) writeFileSync(path, Buffer.from(await (await get(url())).arrayBuffer()))
  return readFileSync(path).toString('base64')
}
/** One picture out of a package of ambientCG's. */
const zipped = async (id: string, size: string, what: string): Promise<string> => {
  const name = `${id}_${size}-JPG`
  await keep(`${name}.zip`, () => `https://ambientcg.com/get?file=${name}.zip`)
  return execFileSync('unzip', ['-p', join(folder, `${name}.zip`), `${name}_${what}.jpg`], { maxBuffer: 1 << 28 }).toString('base64')
}
/** How many mm ambientCG's pictures show, where it says so. */
const LARGE: Record<string, number> = { Travertine009: 1200 }
const o = await openPage('lab.html', { width: 900, height: 600 })
// These run in the page
await o.page.evaluate(`
  window.pixels = async (data, n, share, turned, relief) => {
    const image = await createImageBitmap(await (await fetch('data:image/jpeg;base64,' + data)).blob(), { colorSpaceConversion: 'none' })
    // A tenth more than is needed. It fades into the opposite side, so that the piece repeats
    const more = share < 0.9 ? Math.round(n * 0.1) : 0
    const w = n + more
    const g = new OffscreenCanvas(w, w).getContext('2d', { willReadFrequently: true })
    g.imageSmoothingQuality = 'high'
    const wide = image.width * (more ? (share * w) / n : 1)
    g.drawImage(image, 0, 0, wide, wide, 0, 0, w, w)
    const px = g.getImageData(0, 0, w, w).data
    const row = (x, y, k) => { const a = px[(y * w + x) * 4 + k]; return x < more ? a * (x / more) + px[(y * w + x + n) * 4 + k] * (1 - x / more) : a }
    const at = (x, y, k) => (y < more ? row(x, y, k) * (y / more) + row(x, y + n, k) * (1 - y / more) : row(x, y, k))
    const done = new Float32Array(n * n * 3)
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const [u, v] = turned ? [n - 1 - y, x] : [x, y]
      const i = (y * n + x) * 3
      for (let k = 0; k < 3; k++) done[i + k] = at(u, v, k) / 255
      // With the picture, the direction that the relief leans in turns too
      if (turned && relief) [done[i], done[i + 1]] = [1 - done[i + 1], done[i]]
    }
    return done
  }
  window.png = async (n, at) => {
    const c = new OffscreenCanvas(n, n)
    const d = new ImageData(n, n)
    for (let i = 0; i < n * n; i++) { const p = at(i); d.data[i * 4] = p[0] * 255 + 0.5; d.data[i * 4 + 1] = p[1] * 255 + 0.5; d.data[i * 4 + 2] = p[2] * 255 + 0.5; d.data[i * 4 + 3] = 255 }
    c.getContext('2d').putImageData(d, 0, 0)
    const blob = await c.convertToBlob({ type: 'image/png' })
    return new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result.split(',')[1]); f.readAsDataURL(blob) })
  }
  window.linear = (x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
  window.srgb = (x) => (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055)
  // The value that all but one in 'few' points are below
  window.nearTop = (n, at, few) => { const h = new Uint32Array(4096); for (let i = 0; i < n; i++) h[Math.min(4095, Math.floor(at(i) * 512))]++; let left = n / few; let i = 4095; while (i > 0 && (left -= h[i]) > 0) i--; return (i + 1) / 512 }
`)
const write = (name: string, png: string, quality: number): void => {
  const path = join(folder, `${name}.png`)
  writeFileSync(path, Buffer.from(png, 'base64'))
  execFileSync('cwebp', ['-quiet', '-m', '6', '-sharp_yuv', '-q', `${quality}`, path, '-o', join(out, `${name}.webp`)])
  unlinkSync(path)
}
const measured: Record<string, Scanned> = { ...SCANNED }
const all = (await (await get('https://api.polyhaven.com/assets?type=textures')).json()) as Record<string, { dimensions: [number, number] }>
for (const id of (only.length ? only.filter((x) => x !== 'wear') : Object.keys(SCANS)) as ScanId[]) {
  const s: Scan = SCANS[id]
  const other = /^[A-Z]/.test(s.source)
  const files = other ? {} : ((await (await get(`https://api.polyhaven.com/files/${s.source}`)).json()) as Record<string, Record<string, Record<string, { url: string }>>>)
  const from = (...names: string[]) => (): string => names.map((n) => files[n]?.['4k']?.jpg?.url).find(Boolean) ?? ''
  const share = other ? (LARGE[s.source] ? s.size / LARGE[s.source]! : 1) : Math.min(1, s.size / Math.round(all[s.source]!.dimensions[0]))
  const data = other ? { color: await zipped(s.source, '4K', 'Color'), relief: await zipped(s.source, '4K', 'NormalGL'), rough: await zipped(s.source, '4K', 'Roughness'), height: await zipped(s.source, '4K', 'Displacement') } : {
    color: await keep(`${s.source}-color.jpg`, from('Diffuse', 'coll1', 'col_01', 'col1')),
    relief: await keep(`${s.source}-relief.jpg`, from('nor_gl')),
    rough: await keep(`${s.source}-rough.jpg`, from('Rough')),
    height: await keep(`${s.source}-height.jpg`, from('Displacement')),
  }
  const made = (await o.page.evaluate(
    `(async ({ data, share, turned, size, coloured, dyed }) => {
      let color = (await pixels(data.color, 2048, share, turned)).map(linear)
      if (dyed) color = (await import('/scripts/' + dyed + '.ts'))[dyed](color, 2048, size)
      const n = 2048 * 2048
      const mean = [0, 0, 0]
      for (let i = 0; i < color.length; i++) mean[i % 3] += color[i] / n
      // What has colours of its own is multiplied with white
      if (coloured) mean.fill(1)
      const level = coloured ? 1 : Math.min(0.92, Math.max(0.55, 1 / nearTop(n * 3, (i) => color[i] / mean[i % 3], 500)))
      const rough = await pixels(data.rough, 1024, share, turned)
      let r = 0
      for (let i = 0; i < rough.length; i += 3) r += rough[i] / 1048576
      const top = Math.min(1, nearTop(1048576, (i) => rough[i * 3], 1000))
      const relief = await pixels(data.relief, 2048, share, turned, true)
      const height = await pixels(data.height, 2048, share, turned)
      // The heights have no unit. The relief says how steep they are, and that says how high they must be
      let [a, b, low, high] = [0, 0, 1, 0]
      const at = (x, y) => height[(((y + 2048) % 2048) * 2048 + ((x + 2048) % 2048)) * 3]
      for (let y = 0; y < 2048; y += 3) for (let x = 0; x < 2048; x += 3) {
        const i = (y * 2048 + x) * 3
        const z = Math.max(0.2, relief[i + 2] * 2 - 1)
        const [sx, sy] = [-(relief[i] * 2 - 1) / z, (relief[i + 1] * 2 - 1) / z]
        const [dx, dy] = [(at(x + 2, y) - at(x - 2, y)) * 512, (at(x, y + 2) - at(x, y - 2)) * 512]
        a += dx * sx + dy * sy
        b += dx * dx + dy * dy
        low = Math.min(low, height[i]); high = Math.max(high, height[i])
      }
      const most = nearTop(n, (i) => height[i * 3], 2000)
      return {
        color: await png(2048, (i) => [0, 1, 2].map((k) => srgb(Math.min(1, (color[i * 3 + k] / mean[k]) * level)))),
        rough: await png(1024, (i) => Array(3).fill(Math.min(1, rough[i * 3] / top))),
        relief: await png(2048, (i) => [relief[i * 3], relief[i * 3 + 1], relief[i * 3 + 2]]),
        height: await png(2048, (i) => Array(3).fill(Math.min(1, Math.max(0, (height[i * 3] - low) / (most - low))))),
        mean: '#' + mean.map((x) => Math.round(srgb(x) * 255).toString(16).padStart(2, '0')).join(''),
        level: Number(level.toFixed(3)), rough_: Number(r.toFixed(3)), top: Number(top.toFixed(3)), deep: Number(((a / b) * (most - low) * size).toFixed(3)),
      }
    })(${JSON.stringify({ data, share, turned: !!s.turned, size: s.size, coloured: !!s.coloured, dyed: s.dyed })})`,
  )) as { color: string; rough: string; relief: string; height: string; mean: string; level: number; rough_: number; top: number; deep: number }
  write(`${id}-color`, made.color, 76)
  write(`${id}-rough`, made.rough, 72)
  write(`${id}-relief`, made.relief, 74)
  if (s.deep) write(`${id}-height`, made.height, 66)
  measured[id] = { color: made.mean, level: made.level, rough: made.rough_, top: made.top, deep: made.deep }
  console.log(id, JSON.stringify(measured[id]))
}
// Fingerprints and fine scratches for everything that shines: how much duller each point is
if (only.length === 0 || only.includes('wear')) {
  const data = { prints: await zipped('Fingerprints009', '2K', 'Opacity'), lines: await zipped('Scratches005', '2K', 'Opacity') }
  const png = await o.page.evaluate(
    `(async ({ prints, lines }) => {
      const a = await pixels(prints, 2048, 1)
      const b = await pixels(lines, 2048, 1)
      return png(2048, (i) => Array(3).fill(Math.min(1, a[i * 3] * 1.35 + b[i * 3] * 0.9)))
    })(${JSON.stringify(data)})`,
  )
  write('wear', png as string, 76)
}
await o.close()
const lines = Object.keys(SCANS).flatMap((id) => (measured[id] ? [`  ${/-/.test(id) ? `'${id}'` : id}: { color: '${measured[id].color}', level: ${measured[id].level}, rough: ${measured[id].rough}, top: ${measured[id].top}, deep: ${measured[id].deep} },`] : []))
writeFileSync(
  join(root, 'src/core/scanned.ts'),
  `// Written by scripts/scans.ts: what it measured in the photographs.

export interface Scanned {
  /** The mean colour. */
  color: string
  /** How bright a point of the mean colour is in our picture, 0 to 1. */
  level: number
  /** The mean roughness, and the most there is. Our picture is 1 where it is most. */
  rough: number
  top: number
  /** How many mm there are between the lowest and the highest point. */
  deep: number
}

export const SCANNED: Record<string, Scanned> = {
${lines.join('\n')}
}
`,
)
