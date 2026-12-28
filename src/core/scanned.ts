// Written by scripts/scans.ts: what it measured in the photographs.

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
  oak: { color: '#907963', level: 0.634, rough: 0.731, top: 0.805, deep: 0.32 },
  walnut: { color: '#a7886f', level: 0.649, rough: 0.645, top: 0.957, deep: 0.185 },
  'walnut-smoked': { color: '#bb9b80', level: 0.618, rough: 0.707, top: 0.824, deep: 0.488 },
  teak: { color: '#af8155', level: 0.705, rough: 0.66, top: 0.949, deep: 0.182 },
  maple: { color: '#e3d5b9', level: 0.889, rough: 0.773, top: 0.918, deep: 0.073 },
  cherry: { color: '#e0af83', level: 0.843, rough: 0.697, top: 0.773, deep: 0.165 },
  rosewood: { color: '#b37a56', level: 0.683, rough: 0.538, top: 0.711, deep: 0.155 },
  'black-wood': { color: '#56504d', level: 0.761, rough: 0.686, top: 0.797, deep: 0.234 },
  sapele: { color: '#c68159', level: 0.551, rough: 0.675, top: 0.699, deep: 0.146 },
  cumaru: { color: '#895f43', level: 0.55, rough: 0.675, top: 0.699, deep: 0.146 },
  leather: { color: '#969280', level: 0.675, rough: 0.614, top: 0.727, deep: 0.167 },
  'leather-worn': { color: '#522e11', level: 0.55, rough: 0.661, top: 0.992, deep: 0.925 },
  'leather-pebbled': { color: '#52301f', level: 0.55, rough: 0.504, top: 0.684, deep: 0.85 },
  linen: { color: '#92acce', level: 0.704, rough: 0.716, top: 0.969, deep: 0.267 },
  jute: { color: '#b0916c', level: 0.615, rough: 0.586, top: 0.859, deep: 0.46 },
  denim: { color: '#1e242e', level: 0.55, rough: 0.806, top: 0.895, deep: 0.46 },
  velvet: { color: '#ae2e47', level: 0.565, rough: 0.724, top: 0.953, deep: 0.387 },
  herringbone: { color: '#7a7671', level: 0.561, rough: 0.859, top: 0.977, deep: 0.325 },
  tweed: { color: '#ffffff', level: 1, rough: 0.654, top: 0.992, deep: 0.674 },
  teddy: { color: '#e9d3bc', level: 0.785, rough: 0.7, top: 0.996, deep: 1.286 },
  melange: { color: '#b4b0aa', level: 0.669, rough: 0.66, top: 0.875, deep: 0.22 },
  corduroy: { color: '#8d9481', level: 0.68, rough: 0.734, top: 0.988, deep: 0.428 },
  marble: { color: '#adaeb7', level: 0.702, rough: 0.063, top: 0.217, deep: 0.004 },
  'marble-black': { color: '#414443', level: 0.55, rough: 0.111, top: 0.182, deep: 0.013 },
  travertine: { color: '#dfcbac', level: 0.721, rough: 0.034, top: 0.068, deep: 0.003 },
}
