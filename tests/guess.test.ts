import assert from 'node:assert/strict'
import { test } from 'node:test'
import { guess, isChosen, wordsOf } from '../src/core/guess.ts'
import { preset } from '../src/core/materials.ts'

const says = (list: [string, string | null, string?][]): void => {
  for (const [name, wanted, color] of list) assert.equal(guess(name, color)?.preset ?? null, wanted, `${name} ${color ?? ''}`)
}

test('names are compared as words, however a program writes them', () => {
  assert.equal(wordsOf('FrontPlate_ALU.001'), 'front plate alu 001')
  assert.equal(wordsOf('Håndliste, hårdttræ'), 'haandliste haardttrae')
  assert.equal(wordsOf('Tôle inoxydée'), 'tole inoxydee')
  assert.equal(wordsOf('Rohr Ø12'), 'rohr oe12')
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
    ['Frame gasket', 'rubber-black'],
  ])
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
  const ids = [...text.matchAll(/'([a-z0-9]+-[a-z-]+|brass|gold|silver|bronze|copper|titanium|chrome|nickel|carbon|acrylic|walnut|beech|ash|cumaru|cork|plywood|denim|linen|concrete|slate|travertine|sandstone|terracotta|porcelain|water)'/g)].map((m) => m[1]!)
  assert.ok(ids.length > 60, `${ids.length}`)
  for (const id of ids) assert.doesNotThrow(() => preset(id), id)
})
