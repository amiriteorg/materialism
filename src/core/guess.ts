// What a part may be made of, from its name and the colour that the CAD program gave it. It gives a new model a first look, and
// people change it. A wrong material is worse than none, so a word only counts when it says one thing.
import { linear } from './color.ts'
import { preset } from './materials.ts'

export interface Guess {
  /** The id of a material of ours. */
  preset: string
  /** When it takes the part's own colour: that colour, and what the material is called then. */
  tint?: { color: string; name: string }
}

/** How a name is compared: small letters, words apart, and no letters that only some languages have. */
export const wordsOf = (name: string): string =>
  name
    .normalize('NFC')
    .replace(/([a-z])(?=[A-Z])|(\d)(?=[A-Z][a-z])/g, '$& ')
    .toLowerCase()
    .replace(/æ|ä/g, 'ae')
    .replace(/ø|ö/g, 'oe')
    .replace(/å/g, 'aa')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[^a-z0-9]+/g, (x) => (/^\p{M}+$/u.test(x) ? '' : ' '))
    .trim()

/** "Slate grey" and "betongrau" are colours, and not what a thing is made of. */
const COLORS = 'grey|gray|black|white|red|blue|green|brown|yellow|beige|orange|pink'
const FARBEN = '(?:grau|graa|schwarz|sort|weiss|hvid|rot|roed|blau|blaa|gruen|groen|braun|brun|gelb|gul)(?:e[nrs]?|t)?'
/**
 * Whole words. A star at an end of one stands for more letters there, because German and Danish write words together. In such
 * a word the last part says what the thing is ("Fensterrahmen"), and the first one what it is made of ("Holzrahmen"). So a
 * star comes first in the lists of things, and last in the lists of materials. With an exclamation mark not before a colour.
 */
const of = (list: string): RegExp =>
  new RegExp(
    `\\b(?:${list
      .trim()
      .split(/\s*,\s*/)
      .map((w) => {
        const word = w.replace(/!$/, '').replace(/^\*/, '\\w*').replace(/\*$/, `(?!\\w*${FARBEN}\\b)\\w*`).replace(/ /g, ' ?')
        return w.endsWith('!') ? `${word}\\b(?! (?:${COLORS}|${FARBEN})\\b)` : word
      })
      .join('|')})\\b`,
  )

/** What comes last in a name says what the thing is: a window frame is a frame, and a screw cover is a cover. Sides and numbers don't count. */
const SIDES = /^(?:\d+|\d+x\d+|x|m\d+|v\d+|[a-d]|l|r|left|right|top|bottom|front|back|rear|upper|lower|inner|outer|links|rechts|oben|unten|vorne|hinten|venstre|hoejre|oeverst|nederst|copy|kopie|kopi)$/
/** Here the top is the thing itself. */
const TOPS = /(?:\b(?:table|desk|bench|work|counter|bottle)|^screw) top$/
function withoutSides(words: string): string {
  const all = words.split(' ')
  while (all.length > 1 && SIDES.test(all.at(-1)!) && !TOPS.test(all.join(' '))) all.pop()
  return all.join(' ')
}
const atEnd = new Map<RegExp, RegExp>()
function ends(heads: string[], list: RegExp): boolean {
  let last = atEnd.get(list)
  if (!last) atEnd.set(list, (last = new RegExp(`(?:^| )${list.source.slice(2, -2)}$`)))
  return heads.some((n) => last.test(n))
}

const POLISHED = of('polished, polish, mirror polished, *poliert*, poleret, hochglanz')
const BRUSHED = of('brushed, gebuerstet, boerstet, hairline')

/** A material by its name. `tint` is what it is called when it has the part's own colour. */
interface Rule {
  words: RegExp
  preset: string
  tint?: string
  polished?: string
  brushed?: string
  /** Not when the name ends with one of these. */
  not?: RegExp
}
const rule = (words: string, preset: string, more: Omit<Rule, 'words' | 'preset'> = {}): Rule => ({ words: of(words), preset, ...more })

// These say what something is made of. In "steel screw" and "rubber foot" the material counts, not the thing.
const MADE_OF: Rule[] = [
  rule('stahlbeton*, spannbeton*, reinforced concrete, armeret beton', 'concrete'),
  rule('fib* glass, fiberglass*, fibreglass*, glass fib*, glasfaser*, glasfiber*, gfk, gfrp', 'plastic-white', { tint: 'Fibreglass' }),
  rule('alumina, aluminium oxide, zirconia, ceramic, ceramics, keramik*, stoneware', 'ceramic-matt'),
  rule('corten, cor ten, rusty, rusted, rostig*, rusten', 'steel-rusty'),
  rule('galvanis*, galvaniz*, verzinkt*, feuerverzinkt*, varmgalvaniseret, *forzinket, zinc plated, zincato', 'steel-galvanised'),
  rule('chrome, chromed, chrome plated, verchromt*, forkromet, krom', 'chrome'),
  rule('nickel, nickel plated, vernickelt*, forniklet', 'nickel'),
  rule('rose gold, rosegold', 'gold-rose'),
  rule('gold!, gold plated, vergoldet*, forgyldt', 'gold'),
  rule('silver plated, sterling*, sterling silver, solid silver, versilbert*, forsoelvet', 'silver'),
  rule('brass, messing*!, laiton, laton, ottone, cuzn*, ms58', 'brass', { polished: 'brass-polished' }),
  rule('bronze!, cusn*, rotguss', 'bronze'),
  rule('copper!, kupfer*!, kobber*!, cuivre, cobre', 'copper'),
  rule('titanium!, ti6al4v, titan grade*', 'titanium'),
  rule('cast iron, wrought iron, gusseisen, *gusseisen, stoebejern', 'iron-cast'),
  rule('perforated steel, perforated sheet, perforated plate, lochblech', 'steel-perforated'),
  rule('checker plate, chequer plate, diamond plate, tread plate, riffelblech, doerkplade', 'steel-tread'),
  rule('stainless, *steel, *stahl*, *staal, staal*, rustfri*, inox, acier, acero, acciaio, sus304, 1 4301, 1 4404, 316l, s235*, s355*', 'steel-satin', { polished: 'steel-polished', brushed: 'steel-brushed' }),
  rule('anodi*, eloxiert*, eloxal*, eloxeret', 'anodised-graphite', { tint: 'Anodised aluminium' }),
  rule('aluminium*, aluminum*, alu, alu*, aluminio, alluminio, almg*, 6061 t\\d*, 6082 t\\d*, 7075 t\\d*', 'aluminium-blasted', { polished: 'aluminium-polished', brushed: 'aluminium-brushed' }),
  rule('carbon fib*, forged carbon, carbon(?! \\w), cfk, cfrp, kohlefaser*, kulfiber*', 'carbon'),
  rule('powder coat*, powdercoat*, pulverbeschichtet*, pulverlak*', 'powder-black', { tint: 'Powder coat' }),
  rule('acrylic*, plexi*, pmma, perspex, akryl*, polycarbonat*, lexan', 'acrylic'),
  rule('silicone, silikon*', 'silicone-white', { tint: 'Silicone' }),
  rule('rubber*, gummi*, *gummi, epdm, tpu, tpe, neopren*, viton, fkm, caoutchouc', 'rubber-black', { tint: 'Rubber' }),
  rule('ptfe, teflon, uhmw*', 'plastic-white'),
  rule('3d print*, 3dprint*, pla, petg', 'plastic-printed', { tint: '3D print' }),
  rule('abs, asa, pom, pom c, delrin, pa6, pa66, pa12, nylon*, hdpe, ldpe, polypropylen*, polyethylen*, polyamid*, pvc, plastic*, plastik*, plast, kunststoff*, bakelit*', 'plastic-black', { tint: 'Plastic' }),
]

// Small metal things. They come before the next list, because a wood screw isn't wood and a glass clamp isn't glass.
const HARDWARE = of(
  `screw, screws, *screw, *screws, bolt, bolts, nut, nuts, washer, washers, rivet, rivets, nail, nails, threaded rod, threaded insert, thread insert, standoff, standoffs,
  bearing, bearings, circlip, circlips, hinge, hinges, bracket, brackets, clamp, clamps, shank, buckle, buckles, spring, springs, pin, pins, padlock,
  *schraube, *schrauben, *mutter, *muttern, unterlegscheibe, unterlegscheiben, niete, nieten, *scharnier, *scharniere,
  *skrue, *skruer, *moetrik, *moetrikker, *beslag, *haengsel, *haengsler, fjeder, nitte, nitter, spaendskive, spaendskiver, underlagsskive, underlagsskiver,
  ecrou, rondelle, tornillo, tuerca, arandela, rondella`,
)
const NORM = of('m\\d+ x \\d+, iso \\d\\d\\d\\d+, din \\d+')
/** On their own these can be anything. With glass in their name, they are what holds it. */
const HOLDERS = of('holder, holders, *halter, *holder, support, supports, stand, fitting, fittings')

const ANY_WOOD = of('wood, wooden, *wood, holz(?!bohrer|kohle|leim)*, *holz, timber*, trae, traegulv*, traeramme, traerammer, traedoer, traeplade*, traebord*, traeliste*, traebjaelke*, traegitter, traeprofil, *trae, bois, madera, legno, veneer*')

const ALSO_MADE_OF: Rule[] = [
  rule('mirror glass, mirrored glass, spiegelglas*, spejlglas*', 'chrome'),
  rule('frosted glass, frosted acrylic, opal glass, milchglas, matglas, light diffuser, lamp diffuser, led diffuser', 'glass-frosted'),
  rule('smoked glass, tinted glass, rauchglas', 'glass-smoke'),
  rule('glass(?! (?:bead|blast)), *glas, glasscheibe*, glasplatte*, glastuer, glasdach, glastisch, glasboden, glaswand, glaspanel, glasplade*, glasskive*, glasdoer*, glashylde*, glasvaeg, verre, vidrio, vetro', 'glass-clear', {
    not: of('handle, handles, knob, frame, frames, rim, rail, edge, trim, post, posts, profile, seal, seals, gasket, gaskets, *griff, *rahmen, *ramme, *profil, *greb, *liste, *dichtung, *pakning'),
  }),
  rule('plywood, sperrholz*, krydsfiner*, multiplex, multiplexplatte*', 'plywood'),
  rule('walnut!, nussbaum*, valnoed, valnoeddetrae*', 'walnut'),
  rule('cherry(?! (?:mx|switch|red)), cherrywood, kirschbaum*, kirsebaertrae*', 'cherry-solid'),
  rule('beech!, beechwood, buche, buchen*, boegetrae*', 'beech'),
  rule('ash wood, ashwood, solid ash, esche, eschen*, asketrae*', 'ash'),
  rule('pine!, pinewood, kiefern*, fichte, fichten*, spruce, fyrretrae*', 'pine-solid'),
  rule('teak*', 'teak-solid'),
  rule('cumaru*, ipe wood, hardwood, haardttrae*, hartholz*', 'cumaru'),
  rule('mahogany!, mahagoni*, sapele*', 'sapele-veneer'),
  rule('maple!, maplewood, ahorn*, birch!, birchwood, birke, birken*, birketrae*', 'maple-veneer'),
  rule('rosewood, palisander*', 'rosewood-veneer'),
  rule('ebony, ebenholz', 'black-veneer'),
  rule('cork, kork, korkplatte*, korkboden, korkplade*, korkgulv', 'cork'),
  rule('oak!, oakwood, eiche!, eichen*!, egetrae*', 'oak-natural'),
  { words: ANY_WOOD, preset: 'oak-natural' },
  // "Leder" is leather in German, and in Danish a wire
  rule('leather*, echtleder, kunstleder, wildleder, lederbezug*, ledersitz*, lederriemen, ledergriff*, *laeder, laeder*, cuir, cuero, cuoio', 'leather-tan', { tint: 'Leather' }),
  rule('denim!', 'denim'),
  rule('felt, filz*, filt', 'felt-grey', { tint: 'Felt' }),
  rule('velvet!, samtstoff*, samtbezug*, floejl*', 'velvet-green', { tint: 'Velvet' }),
  rule('linen!, leinen, leinenstoff*', 'linen', { tint: 'Linen' }),
  rule('knit*, wool*, wolle*', 'knit-cream', { tint: 'Knit' }),
  rule('fabric, fabrics, textil*, cloth, stoff*, moebelstof, canvas, upholster*, polster*, cushion*, hynde*, tissu, tessuto', 'cloth-grey', { tint: 'Woven cloth' }),
  rule('black marble, nero marquina', 'marble-black'),
  rule('marble*, marmor*, marbre, marmo', 'marble-white'),
  rule('granit*!', 'granite-grey'),
  rule('terrazzo*', 'terrazzo-white'),
  rule('concrete!, beton*!, *beton!, cement, hormigon, calcestruzzo', 'concrete'),
  rule('slate!, schiefer!, schieferplatte*, skifer!, skiferplade*', 'slate'),
  rule('travertin*', 'travertine'),
  rule('sandstone!, sandstein*!, sandsten*!', 'sandstone'),
  rule('terracotta!, bricks, brick wall, brickwork, ziegel*, mursten*', 'terracotta'),
  rule('porcelain, porzellan*, porcelaen*', 'porcelain'),
  rule('cardboard, karton*, pappe, kraft paper', 'card-kraft'),
]

// The whole name. A paper tray isn't paper, and a water tank isn't water. "Mirror1" is what CAD programs call a copy.
const NAMES: [RegExp, string][] = [
  [/^(water|wasser|vand)( \d+)?$/, 'water'],
  [/^(paper|sheet of paper|papier|papir)( \d+)?$/, 'paper-white'],
  [/^(iron|eisen|jern)( \d+)?$/, 'iron-cast'],
  [/^m\d+$/, 'steel-satin'],
  [/^(?:(?:wall|rear|side|round|bathroom) )?mirror$|^(?:wand|rueck)?spiegel$|^(?:vaeg)?spejl$/, 'chrome'],
]

// These only say what something is. The colour in the file can say that it is something else.
type Kind = 'metal' | 'rubber' | 'glass' | 'wood' | 'plastic' | 'leather' | 'light'
const THINGS: [RegExp, Kind, string][] = [
  [of('led, leds, leuchtdiode, leuchtdioden, lysdiode, lysdioder'), 'light', 'glow-red'],
  [of('bulb, light bulb, gluehbirne, gluehlampe, elpaere, gloedepaere'), 'light', 'glow-warm'],
  [of('lens, lenses, linse, window, windows, windscreen, wind screen, windshield, fenster, fensterscheibe, frontscheibe, windschutzscheibe, vindue, vinduer, rude, glazing'), 'glass', 'glass-clear'],
  [of('foot, feet, gasket, gaskets, o ring, o rings, seal, seals, tyre, tyres, tire, tires, grommet, grommets, *dichtung, *dichtungen, reifen, *pakning, *pakninger, bildaek, cykeldaek, fuss, fuesse'), 'rubber', 'rubber-black'],
  [of('(?<!\\w )strap, (?<!\\w )straps, watch strap, wrist strap, shoulder strap, carrying strap'), 'leather', 'leather-tan'],
  [of('grille, grilles, grille ring, grill, wire mesh, *gitter'), 'metal', 'steel-brushed'],
  [of('knob, knobs, axle, axles, shaft, shafts, spindle, spindles, chassis, frame, frames, heat sink, heat sinks, kuehlkoerper, welle, wellen, aksel, aksler, *rahmen, *ramme, *rammer'), 'metal', 'aluminium-blasted'],
  [of('display, touch screen, lcd screen, bildschirm'), 'plastic', 'plastic-black-gloss'],
  [of('cable, cables, *kabel, *kabler, speaker cone'), 'plastic', 'plastic-black'],
  [of('table top, worktop, countertop, tischplatte, bordplade, shelf, shelves, tread, treads, plank, planks, deck, decks, decking, floorboard, floorboards, handrail, board, boards, slat, slats, stufe, stufen, *diele, *dielen, trin, hylde, hylder'), 'wood', 'oak-natural'],
]

/** What a part gets that nobody gave a colour. */
export const PLAIN_GREY = '#b9babb'
/** The greys that CAD programs give to everything say nothing. */
export function isChosen(color: string | undefined): color is string {
  if (!color) return false
  const n = numbers(color)
  const [low, high] = [Math.min(...n), Math.max(...n)]
  return !((high - low) / Math.max(high, 1e-6) < 0.17 && high > 0.45 && high < 0.96)
}

function looks(color: string): { grey: boolean; dark: boolean; brown: boolean } {
  const [r, g, b] = linear(color)
  const high = Math.max(r, g, b)
  const low = Math.min(r, g, b)
  const strong = high === 0 ? 0 : (high - low) / high
  // Red the most, blue the least, and green in between
  return { grey: strong < 0.35, dark: high < 0.12, brown: strong > 0.35 && r > g * 1.15 && g > b * 1.1 && r < 0.75 }
}

const numbers = (color: string): number[] => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255)
/** The wood that comes closest to a brown. */
const WOODS = ['oak-natural', 'pine-solid', 'teak-solid', 'cherry-solid', 'cumaru', 'walnut']
function woodLike(color: string): string {
  const away = (id: string): number => Math.hypot(...numbers(preset(id).color!).map((x, i) => x - numbers(color)[i]!))
  return WOODS.reduce((best, id) => (away(id) < away(best) ? id : best))
}

/** Null when nothing says what it is. Then it stays as plain as it came, in its own colour. */
export function guess(name: string, color?: string): Guess | null {
  // That isn't a name
  if (name.length > 200) return null
  const words = wordsOf(name)
  // "Screw, countersunk" and "Hinge (door)" have it at the front
  const heads = [words, wordsOf(name.split(/[,(;]/)[0]!)].map(withoutSides)
  const own = isChosen(color) ? color : null
  const made = (r: Rule): Guess => {
    if (r.tint && own) return { preset: r.preset, tint: { color: own, name: r.tint } }
    return { preset: (POLISHED.test(words) && r.polished) || (BRUSHED.test(words) && r.brushed) || r.preset }
  }
  // Metal that has a colour of its own, or is black, was painted
  const metal = (preset: string): Guess => (own && (!looks(own).grey || looks(own).dark) ? { preset: 'powder-black', tint: { color: own, name: 'Powder coat' } } : { preset })

  const first = MADE_OF.find((r) => r.words.test(words))
  if (first) return made(first)
  const thing = THINGS.find(([w]) => ends(heads, w))
  if (ends(heads, HARDWARE) || (NORM.test(words) && !thing)) return metal('steel-satin')
  const second = ALSO_MADE_OF.find((r) => r.words.test(words) && !(r.not && ends(heads, r.not)))
  if (second?.preset.startsWith('glass') && ends(heads, HOLDERS)) return metal('steel-satin')
  // Wood that has no name can be any wood
  if (second) return own && looks(own).brown && second.words === ANY_WOOD ? { preset: woodLike(own) } : made(second)
  const whole = NAMES.find(([w]) => w.test(words))
  if (whole) return { preset: whole[1] }

  if (!thing) return null
  const [, kind, preset] = thing
  if (kind === 'metal') return metal(preset)
  if (kind === 'light' || kind === 'glass') return { preset }
  if (kind === 'wood') return own && looks(own).brown ? { preset: woodLike(own) } : null
  if (!own) return { preset }
  if (kind === 'leather') return looks(own).brown || looks(own).dark ? { preset, tint: { color: own, name: 'Leather' } } : null
  // Rubber and the small black parts are black. In another colour they are something else
  return looks(own).grey && looks(own).dark ? { preset } : null
}
