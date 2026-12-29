// Materials that somebody photographed: real leather, veneer, cloth and stone. scripts/scans.ts makes the pictures in
// public/scans/ from the ones of Poly Haven (https://polyhaven.com) and ambientCG (https://ambientcg.com), who gave them away
// under CC0. ambientCG doesn't say how large its marbles are, so their size is a guess.

export interface Scan {
  name: string
  /** What it is called there. ambientCG's names begin with a capital. */
  source: string
  /** How many mm our picture shows. Less than the source, so that it stays sharp from close by. */
  size: number
  /** Wood: its grain runs sideways in our picture. */
  wood?: boolean
  /** Turned by a quarter, so that wood runs sideways like our own. */
  turned?: boolean
  /** Has colours of its own, that stay as they are. */
  coloured?: boolean
  /** The pores and the grain are the source's, the colours are ours: see scripts/cumaru.ts. */
  dyed?: 'cumaru'
  /** Has a picture of its heights too, for relief that one can see from the side. */
  deep?: boolean
}

export const SCANS = {
  oak: { name: 'Oak veneer', source: 'white_oak_veneer', size: 500, wood: true, turned: true },
  walnut: { name: 'Walnut veneer', source: 'walnut_veneer_02', size: 500, wood: true },
  'walnut-smoked': { name: 'Smoked walnut veneer', source: 'smoked_walnut_veneer', size: 500, wood: true },
  teak: { name: 'Teak veneer', source: 'teak_veneer', size: 500, wood: true },
  maple: { name: 'Maple veneer', source: 'white_maple_veneer', size: 500, wood: true },
  cherry: { name: 'Cherry veneer', source: 'cherry_veneer', size: 500, wood: true },
  rosewood: { name: 'Rosewood veneer', source: 'rosewood_veneer_02', size: 500, wood: true },
  'black-wood': { name: 'Black veneer', source: 'flamed_black_veneer', size: 500, wood: true },
  sapele: { name: 'Sapele veneer', source: 'sapele_veneer', size: 500, wood: true, turned: true },
  cumaru: { name: 'Cumaru', source: 'sapele_veneer', size: 500, wood: true, turned: true, dyed: 'cumaru' },
  leather: { name: 'Leather, fine grain', source: 'leather_white', size: 300 },
  'leather-worn': { name: 'Leather, worn', source: 'brown_leather', size: 300, deep: true },
  'leather-pebbled': { name: 'Leather, pebbled', source: 'leather_red_02', size: 300, deep: true },
  linen: { name: 'Rough linen', source: 'rough_linen', size: 270, deep: true },
  jute: { name: 'Jute', source: 'hessian_380', size: 270, deep: true },
  denim: { name: 'Denim, dark', source: 'denim_fabric_06', size: 250 },
  velvet: { name: 'Velour', source: 'velour_velvet', size: 240, deep: true },
  herringbone: { name: 'Herringbone wool', source: 'poly_wool_herringbone', size: 270, deep: true },
  tweed: { name: 'Tweed, checked', source: 'wool_boucle', size: 315, deep: true, coloured: true },
  teddy: { name: 'Teddy', source: 'curly_teddy_natural', size: 290, deep: true },
  melange: { name: 'Jersey, melange', source: 'jogging_melange', size: 270 },
  corduroy: { name: 'Ribbed corduroy', source: 'ribbed_corduroy', size: 266, deep: true },
  marble: { name: 'Marble, white and grey', source: 'Marble012', size: 600 },
  'marble-black': { name: 'Marble, black', source: 'Marble016', size: 600 },
  travertine: { name: 'Travertine', source: 'Travertine009', size: 600 },
} as const satisfies Record<string, Scan>
export type ScanId = keyof typeof SCANS
/** The pictures of each, by name. */
export const SCAN_PICTURES = ['color', 'relief', 'rough', 'height'] as const
export const hasHeights = (id: string | undefined): boolean => isScan(id) && !!(SCANS[id] as Scan).deep
export const isScan = (id: unknown): id is ScanId => typeof id === 'string' && Object.hasOwn(SCANS, id)

/** The picture with fingerprints and fine scratches, and how many mm it shows. It is made from ambientCG's Fingerprints009 and Scratches005 (CC0). */
export const WEAR = { file: 'wear', size: 150 }
