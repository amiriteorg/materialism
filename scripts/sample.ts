// Makes the project that the program opens with: node scripts/sample.ts [folder for test pictures]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Lab } from '../src/lab.ts'
import type { Project, Vec3 } from '../src/core/types.ts'
import { openPage } from './browser.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const pictures = process.argv[2]
const bytes = (url: string): Buffer => Buffer.from(url.split(',')[1]!, 'base64')
const o = await openPage('lab.html', { width: 900, height: 600 })
await o.page.waitForFunction(() => 'lab' in window)
const font = readFileSync(join(root, 'node_modules/@fontsource-variable/instrument-sans/files/instrument-sans-latin-wdth-normal.woff2')).toString('base64')
const step = readFileSync(join(root, 'samples/radio.step')).toString('base64')

const made = await o.page.evaluate(
  async ({ font, step }) => {
    const { lab } = window as unknown as { lab: Lab }
    const edit = lab.project
    let p: Project = await lab.open(`data:application/step;base64,${step}`, 'Table radio.step')
    p = { ...p, name: 'Table radio', files: p.files.map((f) => ({ ...f, name: 'radio.step' })) }
    const by = (re: RegExp): string[] => Object.values(p.parts).filter((x) => re.test(x.name)).map((x) => x.id)
    const put = (re: RegExp, id: string): void => void (p = edit.assignPreset(p, by(re), lab.materials.preset(id)))
    const dress = (list: [RegExp, string][]): void => list.forEach(([re, id]) => put(re, id))
    dress([
      [/^Case$/, 'oak-natural'], [/^Front plate$/, 'aluminium-brushed'], [/^Grille$/, 'plastic-black'], [/ring$/, 'steel-polished'], [/^Speaker/, 'plastic-black'],
      [/^Dial plate/, 'plastic-white'], [/^Dial marks/, 'plastic-black'], [/^Dial pointer/, 'plastic-red'], [/^Dial glass/, 'glass-clear'], [/^Knob/, 'aluminium-brushed'],
      [/^Button left/, 'plastic-red'], [/^Button middle/, 'anodised-blue'], [/^Button right/, 'plastic-black'], [/^Strap$/, 'leather-tan'], [/mount/, 'steel-polished'],
      [/^Foot/, 'rubber-black'], [/^Screw/, 'steel-polished'], [/^Socket/, 'plastic-black'], [/^Lamp/, 'glow-red'],
    ])
    p = edit.renameLook(p, p.look, 'Oak and aluminium')
    const oak = p.look
    p = edit.addLook(p, 'Graphite')
    dress([
      [/^Case$/, 'ebony'], [/^Front plate$/, 'anodised-graphite'], [/^Grille$/, 'plastic-black'], [/ring$/, 'brass'], [/^Dial plate/, 'plastic-black'], [/^Dial marks/, 'plastic-white'],
      [/^Dial pointer/, 'plastic-yellow'], [/^Knob/, 'brass'], [/^Button left/, 'brass'], [/^Button (middle|right)/, 'anodised-black'], [/^Strap$/, 'leather-black'], [/mount/, 'brass'],
    ])
    p = edit.addLook(p, 'Clay')
    dress([
      [/^Case$/, 'powder-clay'], [/^Front plate$/, 'plastic-white'], [/^Grille$/, 'plastic-white'], [/ring$/, 'powder-clay'], [/^Speaker/, 'powder-clay'], [/^Dial plate/, 'plastic-white'], [/^Dial marks/, 'plastic-black'],
      [/^Dial pointer/, 'plastic-red'], [/^Knob/, 'powder-clay'], [/^Button left/, 'powder-clay'], [/^Button (middle|right)/, 'plastic-white'], [/^Strap$/, 'cloth-oat'], [/mount/, 'plastic-white'],
    ])
    p = { ...p, look: oak }

    // The name on the front plate, drawn with our own font
    const face = await new FontFace('Name', `url(data:font/woff2;base64,${font})`, { stretch: '75% 100%', weight: '400 700' }).load()
    document.fonts.add(face)
    const c = document.createElement('canvas')
    c.width = 1024
    c.height = 200
    const g = c.getContext('2d')!
    g.font = '600 168px Name'
    g.textBaseline = 'middle'
    g.textAlign = 'center'
    g.fontStretch = 'semi-condensed'
    g.fillStyle = '#1d1e20'
    g.fillText('Materialism', 512, 104)
    const image = await lab.image('Materialism.png', await new Promise<Blob>((done) => c.toBlob((b) => done(b!), 'image/png')))
    const plate = by(/^Front plate$/)[0]!
    const box = lab.shapes.get(p.parts[plate]!.shape)!.box
    const at: Vec3 = [box.min[0] + 0.5 * (box.max[0] - box.min[0]) + 44.2, box.min[1] + 11, box.max[2]]
    p = edit.addLabel(p, { id: 'name', name: 'Materialism', part: plate, image, at, normal: [0, 0, 1], angle: 0, width: 30, ratio: 1024 / 200, metal: 0.4, rough: 0.35, coat: 0, tint: '#6d6e70', glow: 0 })

    lab.stage.show(p)
    const bounds = lab.stage.bounds
    const from = (position: Vec3, more: Partial<Project['camera']> = {}, space = 1.06): Project['camera'] => ({ ...lab.frame({ ...p.camera, position, target: [0, 0, 0], lens: 85 }, bounds, 1.5, space), ...more })
    const light = lab.light.studio('soft').make()
    p = { ...edit.useLight(p, light), camera: from([-190, 90, 430]) }
    p = edit.addShot(p, 'Hero')
    p = { ...p, camera: from([330, 210, 300]) }
    p = edit.addShot(p, 'From above')
    const knob = lab.shapes.get(p.parts[by(/^Knob$/)[0]!]!.shape)!.box
    const spot: Vec3 = [(knob.min[0] + knob.max[0]) / 2, (knob.min[1] + knob.max[1]) / 2 - 6, knob.max[2]]
    p = { ...p, camera: { position: [spot[0] - 95, spot[1] + 62, spot[2] + 210], target: [spot[0] - 4, spot[1] - 4, spot[2] - 6], lens: 100, fstop: 5.6, focus: spot } }
    p = edit.addShot(p, 'Dial')
    const dark = lab.light.studio('rim').make()
    dark.lamps = dark.lamps.map((l) => (l.name === 'Front' ? { ...l, power: 1.2 } : l))
    p = { ...edit.useLight({ ...p, look: p.looks[1]!.id }, dark), camera: from([-250, 60, 380]) }
    p = edit.addShot(p, 'Night')

    // The film: one turn, while the knob is turned and a button is pressed
    p = edit.setFilm(p, {
      seconds: 8,
      turns: 0,
      apart: 1,
      moves: [],
    })
    const pictures: [string, string][] = []
    for (const shot of p.shots) {
      const q = edit.openShot(p, shot.id)
      const url = await lab.picture(q, 900, 600, 160)
      pictures.push([shot.name, url])
      const img = await createImageBitmap(await (await fetch(url)).blob())
      const t = document.createElement('canvas')
      t.width = 336
      t.height = 224
      t.getContext('2d')!.drawImage(img, 0, 0, 336, 224)
      const thumb = t.toDataURL('image/jpeg', 0.82)
      p = { ...p, shots: p.shots.map((s) => (s.id === shot.id ? { ...s, thumb } : s)) }
    }
    const clay = { ...edit.openShot(p, p.shots[0]!.id), look: p.looks[2]!.id }
    pictures.push(['Clay', await lab.picture(clay, 900, 600, 160)])
    p = edit.openShot(p, p.shots[0]!.id)
    return { file: await lab.file(p), pictures }
  },
  { font, step },
)
mkdirSync(join(root, 'public/samples'), { recursive: true })
writeFileSync(join(root, 'public/samples/radio.materialism'), bytes(made.file))
if (pictures) {
  mkdirSync(pictures, { recursive: true })
  for (const [name, url] of made.pictures) writeFileSync(join(pictures, `${name}.png`), bytes(url))
}
console.log(`${(bytes(made.file).length / 1e6).toFixed(1)} MB`)
console.log(o.errors.filter((e) => !e.includes('404')).slice(0, 5).join('\n'))
await o.close()
