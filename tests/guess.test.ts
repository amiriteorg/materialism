import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Mesh } from 'three'
import type { MeshPhongMaterial } from 'three'
import { PLAIN_GREY, guess, isChosen, wordsOf } from '../src/core/guess.ts'
import { preset } from '../src/core/materials.ts'
import { withCopies } from '../src/core/parts.ts'
import { readScene } from '../src/io/mesh.ts'

const says = (list: [string, string | null, string?][]): void => {
  for (const [name, wanted, color] of list) assert.equal(guess(name, color)?.preset ?? null, wanted, `${name} ${color ?? ''}`)
}

test('names are compared as words, however a program writes them', () => {
  assert.equal(wordsOf('FrontPlate_ALU.001'), 'front plate alu 001')
  assert.equal(wordsOf('Håndliste, hårdttræ'), 'haandliste haardttrae')
  assert.equal(wordsOf('Tôle inoxydée'), 'tole inoxydee')
  assert.equal(wordsOf('Rohr Ø12'), 'rohr oe12')
  // macOS writes an å as an a with a ring after it
  assert.equal(wordsOf('Stålprofil'.normalize('NFD')), 'staalprofil')
})

test('a name that says the material gets it', () => {
  says([
    ['Brass insert M3', 'brass'],
    ['Bracket, stainless steel', 'steel-satin'],
    ['Cover_brushed_aluminium', 'aluminium-brushed'],
    ['Polished steel ring', 'steel-polished'],
    ['HousingABS', 'plastic-black'],
    ['Rubber foot', 'rubber-black'],
    ['Oak top', 'oak-natural'],
    ['Seat, leather', 'leather-tan'],
    ['Marble plate', 'marble-white'],
    ['Concrete slab 3', 'concrete'],
    ['Galvanised joist', 'steel-galvanised'],
    ['Fibreglass shell', 'plastic-white'],
    ['Dial glass', 'glass-clear'],
    ['Frosted glass panel', 'glass-frosted'],
    ['Carbon fibre tube', 'carbon'],
  ])
})

test('German and Danish names work too, also when words are written together', () => {
  says([
    ['Edelstahlplatte', 'steel-satin'],
    ['Glasscheibe', 'glass-clear'],
    ['Gummidichtung', 'rubber-black'],
    ['Holzgriff', 'oak-natural'],
    ['Eichenplatte', 'oak-natural'],
    ['Messingring', 'brass'],
    ['Sechskantschraube', 'steel-satin'],
    ['Gulv i hårdttræ', 'cumaru'],
    ['Ramme, varmgalvaniseret', 'steel-galvanised'],
    ['Stålprofil', 'steel-satin'],
    ['Lædersæde', 'leather-tan'],
    ['Betonkant', 'concrete'],
  ])
})

test('what holds the glass or the wood is metal', () => {
  says([
    ['Wood screw 4x40', 'steel-satin'],
    ['Glass clamp', 'steel-satin'],
    ['Glass holder left', 'steel-satin'],
    ['Leather strap buckle', 'steel-satin'],
    ['M6 x 20', 'steel-satin'],
    ['ISO 4762 - M5x12', 'steel-satin'],
    ['DIN 125 A', 'steel-satin'],
    ['Screw.014', 'steel-satin'],
    ['M4', 'steel-satin'],
  ])
})

test('the last word says what the thing is', () => {
  says([
    ['Window frame', 'aluminium-blasted'],
    ['Glass door handle', null],
    ['Screw cover', null],
    ['Pin header', null],
    ['foot_l.foot cage', null],
    ['foot_l', 'rubber-black'],
    ['Foot, rear left', 'rubber-black'],
    ['Screw, countersunk', 'steel-satin'],
    ['Hinge (door)', 'steel-satin'],
    ['Speaker grille 2', 'steel-brushed'],
    ['Oak handle', 'oak-natural'],
    ['Glass frame top', 'aluminium-blasted'],
    ['Glass seal bottom', 'rubber-black'],
    ['Glass holder back', 'steel-satin'],
    ['Wood screw top', 'steel-satin'],
    ['Frame gasket', 'rubber-black'],
  ])
})

test('a word that is only a part of the story says nothing', () => {
  says([
    // Copies, as CAD programs call them, and what is behind a mirror
    ['Mirror1', null],
    ['Body (Mirror)', null],
    ['Case_Mirrored', null],
    ['Spiegelgehäuse', null],
    ['Wall mirror', 'chrome'],
    // "Samt" is velvet, and "together with"
    ['Ramme samt plade', null],
    ['Deckel samt Boden', null],
    ['Samtbezug', 'velvet-green'],
    ['Fabricated base', null],
    ['Glasskive', 'glass-clear'],
    ['Træskive', null],
    ['Bremsscheibe', null, '#333333'],
    ['Lampenfuß', null],
    ['Part 60612', null],
    ['Plate 6061-T6', 'aluminium-blasted'],
    ['Carbon filter', null],
    ['Carbon grey cover', null],
    ['Frame, carbon', 'carbon'],
    ['Cherry MX switch', null],
    ['Top, cherry', 'cherry-solid'],
    ['Window - Frame', 'aluminium-blasted'],
    ['Lens - Cap', null],
    ['LED - Cover', null],
    // Only what holds glass is metal
    ['Oak stand', 'oak-natural'],
    ['Leather card holder', 'leather-tan'],
    ['Concrete support', 'concrete'],
    ['Oak wood', 'oak-natural', '#5f3d2a'],
    ['Eichenholz', 'oak-natural', '#5f3d2a'],
    ['Holzgriff', 'walnut', '#5f3d2a'],
  ])
})

test('in a German or Danish compound the last part says what a thing is, and the first one what it is made of', () => {
  says([
    ['Fensterrahmen', 'aluminium-blasted'],
    ['Vinduesramme', 'aluminium-blasted'],
    ['Holzrahmen', 'oak-natural'],
    ['Træramme', 'oak-natural'],
    ['Trærammer', 'oak-natural'],
    ['Træprofil', 'oak-natural'],
    ['Aluprofil 40x40', 'aluminium-blasted'],
    ['Table top', 'cumaru', '#8a5f3e'],
    ['DIN 3771 O-Ring', 'rubber-black'],
    ['Rahmendichtung', 'rubber-black'],
    ['Holzschraube', 'steel-satin'],
    ['Stahlbeton', 'concrete'],
    ['Birch plywood', 'plywood'],
    ['Ceramic bearing', 'ceramic-matt'],
  ])
  const nothing = `Fenstergriff, Fensterbank, Vindueskarm, Vinduesgreb, Dichtungsflansch, Dichtungsdeckel, Pakningsflange, Deckel, Hyldeknægt, Skruedæksel, Skruetrækker, Screwdriver,
    Møtrikhætte, Scharnierkappe, Hængselsdæksel, Leuchtdiodengehäuse, Glasur, Glasierte Fliese, Glaseret kop, Glass bead blasted housing, Korkenzieher, Oberkiefer, Power brick, Rear diffuser,
    Hex socket, Spark plug, Extrusion 1, Profile 1, Profil 1, Dichtprofil, Tætningsprofil, Multiplexer IC, Cable strap, Screw top, Holzbohrer, Ruder`
  for (const name of nothing.split(/,\s+/)) for (const color of [undefined, '#8a5f3e']) assert.equal(guess(name, color), null, name)
  // Danish: a wire, a light guide and a semiconductor. "IPE" is a steel beam
  for (const name of ['Leder', 'Jordleder', 'Lysleder', 'Halvleder', 'IPE 100']) assert.equal(guess(name), null, name)
})

test('a colour with the name of a material is a colour', () => {
  for (const name of ['Slate grey cover', 'Schiefergrau Deckel', 'Skifergrå plade', 'Betongrau', 'Betongraue Platte', 'Beton grau', 'Skifer grå', 'Kupferrote Kappe', 'Kirsebærrød dæksel', 'Copper brown cap', 'Oak brown handle', 'Gold yellow cover']) assert.equal(guess(name), null, name)
  says([
    ['Rubber black foot', 'rubber-black'],
    ['Leather, brown', 'leather-tan'],
    ['Slate plate', 'slate'],
  ])
})

test('a very long name takes no time', () => {
  // The work itself, because a busy computer lets it wait
  const start = process.cpuUsage()
  for (const name of ['new '.repeat(20000) + '!', 'x' + ' 1'.repeat(20000) + ' z', 'a' + ' '.repeat(50000) + '(1)x', '1'.repeat(50000) + 'x', 'Solid '.repeat(20000)]) {
    guess(name)
    withCopies(Array.from({ length: 6 }, (_, i) => ({ id: `${i}`, name, part: `${i}`, children: [] })), () => 1)
  }
  const { user, system } = process.cpuUsage(start)
  assert.ok((user + system) / 1000 < 500, `${(user + system) / 1000} ms`)
})

test('words that only look like a material say nothing', () => {
  says([
    ['Mesh.001', null],
    ['Board 3', null],
    ['Ledge', null],
    ['Träger links', null],
    ['Light grey cover', null],
    ['Fastened plate', null],
    ['Sealed box', null],
    ['Body', null],
    ['Solid 12', null],
    ['Housing', null],
    ['Part1', null],
    ['Pinion', null],
    ['Mounting face', null],
    ['Glossy cover', null],
    ['Component1:1', null],
    ['Woodruff key', null],
    ['Water tank', null],
    ['Paper tray', null],
    ['Phone holder', null],
    ['Part nbr 5', null],
    ['Model M3 body', null],
  ])
})

test('the colour in the file has the last word about a thing, not about a material', () => {
  const green = '#27352a'
  const frame = guess('Frame 1', green)!
  assert.deepEqual(frame, { preset: 'powder-black', tint: { color: green, name: 'Powder coat' } })
  // Every CAD program has its own grey for parts that nobody gave a colour
  says([
    ['Frame 1', 'aluminium-blasted', '#cad1ee'],
    ['Frame 1', 'aluminium-blasted', '#c0c0c0'],
    ['Foot', 'rubber-black', '#202020'],
    ['Foot', null, green],
    ['Tread 1', 'cherry-solid', '#bb7850'],
    ['Tread 1', 'cumaru', '#8a5f3e'],
    ['Wooden top', 'walnut', '#5f3d2a'],
    ['Oak top', 'oak-natural', '#5f3d2a'],
    ['Tread 1', null, '#c0c0c0'],
    ['Board 3', 'oak-natural', '#d0a878'],
    ['Oak board', 'oak-natural', '#3050ff'],
    ['LED', 'glow-red', '#ffffff'],
  ])
  assert.deepEqual(guess('Cover ABS', '#cc2222'), { preset: 'plastic-black', tint: { color: '#cc2222', name: 'Plastic' } })
  assert.deepEqual(guess('Seat fabric', '#334466'), { preset: 'cloth-grey', tint: { color: '#334466', name: 'Woven cloth' } })
  assert.ok(isChosen('#ffffff') && isChosen('#101010') && !isChosen('#b9babb') && !isChosen(undefined))
})

test('it only names materials that there are', async () => {
  const text = await import('node:fs').then((fs) => fs.readFileSync(new URL('../src/core/guess.ts', import.meta.url), 'utf8'))
  // Every place where one can stand: after the words of a rule, by its name, at the end of a line of a list, and in the list of woods
  const ids = [...text.matchAll(/^  rule\('.*?', '(.*?)'|(?:preset|polished|brushed): '(.*?)'|, '([^',]*)'\],$/gm)].map((m) => (m[1] ?? m[2] ?? m[3])!)
  ids.push(...text.match(/WOODS = \[(.*)\]/)![1]!.split(', ').map((x) => x.slice(1, -1)))
  assert.ok(ids.length > 90, `${ids.length}`)
  for (const id of ids) assert.doesNotThrow(() => preset(id), id)
})

test('a part without a material has none, instead of a white one', async () => {
  const part = (name: string, use: string, at: number): string => `o ${name}\n${use}v 0 0 0\nv 1 0 0\nv 0 1 0\nf ${at} ${at + 1} ${at + 2}\n`
  const obj = `mtllib a.mtl\n${part('Foot', '', 1)}${part('Strap', 'usemtl Red\n', 4)}${part('Case', 'usemtl Painted\n', 7)}${part('Cap', 'usemtl Lost\n', 10)}`
  const colors = async (beside: Map<string, File>, text = obj): Promise<string[]> => {
    const all: string[] = []
    const { root } = await readScene(new File([text], 'a.obj'), 'obj', beside)
    root.traverse((o) => {
      if (o instanceof Mesh) all.push(`#${(o.material as MeshPhongMaterial).color.getHexString()}`)
    })
    return all
  }
  // The program doesn't show colours at the points of a part, so such a part has none either
  assert.deepEqual(await colors(new Map(), 'o Foot\nv 0 0 0 1 0 0\nv 1 0 0 1 0 0\nv 0 1 0 1 0 0\nf 1 2 3\n'), [PLAIN_GREY])
  // The same in a glTF file: one part without a material, and one that is white on purpose
  const points = new Uint8Array(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer)
  const gltf = {
    asset: { version: '2.0' },
    scenes: [{ nodes: [0, 1] }],
    nodes: [{ name: 'Foot', mesh: 0 }, { name: 'Case', mesh: 1 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }, { primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0 } }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }],
    bufferViews: [{ buffer: 0, byteLength: points.length }],
    buffers: [{ byteLength: points.length, uri: `data:application/octet-stream;base64,${Buffer.from(points).toString('base64')}` }],
  }
  // three.js tells how far it is with an event that only browsers have
  Object.assign(globalThis, { ProgressEvent: globalThis.ProgressEvent ?? Event })
  const { root, materials } = await readScene(new File([JSON.stringify(gltf)], 'a.gltf'), 'gltf', new Map())
  const found: [string, string, boolean][] = []
  root.traverse((o) => {
    if (o instanceof Mesh) found.push([o.name, `#${(o.material as MeshPhongMaterial).color.getHexString()}`, (o.material as MeshPhongMaterial).uuid in materials])
  })
  assert.deepEqual(found, [['Foot', PLAIN_GREY, false], ['Case', '#ffffff', true]])
  assert.deepEqual(await colors(new Map()), [PLAIN_GREY, PLAIN_GREY, PLAIN_GREY, PLAIN_GREY])
  assert.deepEqual(await colors(new Map([['a.mtl', new File(['newmtl Red\nKd 1 0 0\nnewmtl Painted\nKd 1 1 1\n'], 'a.mtl')]])), [PLAIN_GREY, '#ff0000', '#ffffff', PLAIN_GREY])
})
