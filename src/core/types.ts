// What a project holds. Everything here is plain data that can be written as JSON: the picture, the undo steps and the
// saved file all come from it. Shapes and images are large, so they live beside it and are named by an id.
//
// Units: lengths are millimetres, angles are degrees, colours are sRGB in the form #rrggbb. Y points up.

export type Vec3 = [number, number, number]
/** A 4x4 matrix, column by column, as WebGPU and three.js have it. */
export type Mat4 = number[]

export interface Project {
  format: 1
  name: string
  files: ModelFile[]
  parts: Record<string, Part>
  tree: Node[]
  materials: Record<string, Material>
  labels: Label[]
  looks: Look[]
  look: string
  lights: Light[]
  light: string
  camera: Camera
  shots: Shot[]
  shot: string | null
  picture: Picture
  film: Film
  grade: Grade
  /** What the last whole set of pictures was made of, when it isn't one of ours. */
  flow?: Flow
}

/** A file that was opened. Its parts can be updated from a newer version of it. */
export interface ModelFile {
  id: string
  name: string
  /** The rotation and size that were chosen when it was opened. */
  up: 'y' | 'z'
  scale: number
}

export interface Part {
  id: string
  file: string
  name: string
  /** The names from the top of the file down to this part. It is how a newer file is matched. */
  path: string[]
  shape: string
  matrix: Mat4
  /** The colour the CAD program gave it. */
  color?: string
}

/** A row in the list of parts: a group, or a part. */
export interface Node {
  id: string
  name: string
  part?: string
  children: Node[]
}

export type Finish = 'none' | 'brushed' | 'blasted' | 'grain' | 'scratched' | 'hammered' | 'ripple' | 'knurl' | 'ribs' | 'tread' | 'perforated' | 'honeycomb' | 'leather' | 'quilted' | 'weave' | 'linen' | 'twill' | 'corduroy' | 'knit' | 'felt' | 'carbon' | 'pores' | 'wood' | 'image' | 'skin' | 'scan'

export type PatternKind = 'marble' | 'granite' | 'terrazzo' | 'concrete' | 'crackle' | 'speckle' | 'wood' | 'cork' | 'rust' | 'damascus' | 'spun' | 'flakes' | 'forged' | 'swirl' | 'patches' | 'gradient' | 'stripes' | 'checks' | 'print' | 'pearl' | 'handled'

/** A pattern that goes through the whole material. */
export interface Pattern {
  kind: PatternKind
  /** The colours after the material's own one. */
  colors: string[]
  /** In mm. */
  size: number
  /** Two settings from 0 to 1. What they do is different for each kind. */
  amount: number
  detail: number
  /** Another number gives another piece of the same material. */
  seed: number
  /** The direction in the scene that it runs along. With 'auto' it is the one that suits the part. */
  axis: 'auto' | 'x' | 'y' | 'z'
}

/** The pictures that came with a 3D file, laid on with the model's own map. The material's values are multiplied with them. */
export interface Skin {
  color?: string
  /** Green is the roughness, as glTF has it. */
  rough?: string
  /** Blue is the metal. It can be the same picture. */
  metal?: string
  relief?: string
  glow?: string
  /** The colour picture has holes in it. */
  holes?: boolean
  /** Whether the pictures begin at the bottom. In glTF they begin at the top. */
  bottomUp: boolean
  scale?: [number, number]
  offset?: [number, number]
}

export interface Material {
  id: string
  name: string
  family: string
  color: string
  metal: number
  rough: number
  ior: number
  /** A clear lacquer over it. */
  coat: number
  coatRough: number
  /** How much light passes through, 0 to 1. */
  clear: number
  /** The depth in mm at which clear material has the colour above. 0 colours only the surface. */
  depth: number
  /** Splits light into colours, 0 to 1. */
  dispersion: number
  /** Light that goes in and comes out again nearby: skin, wax, soft plastic. */
  soft: number
  softDepth: number
  /** Fine hairs that catch the light at the edges: cloth, velvet. */
  fuzz: number
  fuzzColor: string
  /** The thickness of an oil or oxide film in nanometres. 0 is none. */
  film: number
  /** Light it gives off. */
  glow: number
  /** Rounds sharp edges by this many mm, in the light only. */
  edge: number
  finish: Finish
  /** The size of the finish's pattern in mm, and how deep it looks, 0 to 1. */
  finishSize: number
  finishDepth: number
  finishAngle: number
  /** Wood and brushed metal run along the longest side of each part. Otherwise they lie the same way on all of them, as in projects from before 29 December 2026. */
  follows: boolean
  /** The relief is really there, so that one sees it from the side and it throws shadows. Otherwise only the light on it is. */
  raised: boolean
  /** Fingerprints and fine scratches in the shine, 0 to 1. */
  marks: number
  /** Which photographed material the finish 'scan' is. */
  scan?: string
  /** A picture for the finish 'image'. */
  image?: string
  /** The pictures for the finish 'skin'. */
  skin?: Skin
  /** A pattern in the colour and the shine. The finish is the relief on top of it. */
  pattern?: Pattern
  /** 'box' lays the pattern on from six sides at its real size. 'uv' uses the model's own map. */
  /** 'flat' is only for the ball that materials are shown on: its map is in mm. */
  mapping: 'box' | 'uv' | 'flat'
}

/** One version of the product: which part has which material, and which parts are left out. */
export interface Look {
  id: string
  name: string
  assign: Record<string, string>
  hidden: string[]
}

export interface Label {
  id: string
  name: string
  part: string
  image: string
  /** Where it sits on the part, in the part's own space, and the direction away from the surface. */
  at: Vec3
  normal: Vec3
  /** Turned around that direction. */
  angle: number
  /** The width in mm. The height follows from the picture. */
  width: number
  ratio: number
  metal: number
  rough: number
  coat: number
  /** Paints the shape of the picture in one colour, for a printed or stamped logo. */
  tint: string | null
  glow: number
}

export type LampShape = 'box' | 'round'

/** A lamp in the light picture around the product. */
export interface Lamp {
  id: string
  name: string
  shape: LampShape
  /** 0 is in front (+Z), 90 is to the right (+X). */
  turn: number
  /** 90 is straight above. */
  height: number
  /** How large it looks from the product, in degrees. */
  width: number
  tall: number
  /** Turns the lamp itself. */
  roll: number
  /** How far its edge fades, 0 to 1. */
  softness: number
  /** Gets weaker towards one side, 0 to 1. */
  falloff: number
  power: number
  color: string
  on: boolean
}

/** How bright parts are drawn: 'film' rolls them off, 'true' keeps every colour as it is, 'soft' is flat and gentle. */
export type Tone = 'film' | 'true' | 'soft'

/** 'sweep' is a real sheet of paper that stands behind the product and curves under it. The lamps shine on it. */
export type Backdrop = 'sweep' | 'color' | 'light' | 'none'

export interface Light {
  id: string
  name: string
  lamps: Lamp[]
  /** The light that comes from everywhere: above, and below. */
  sky: string
  ground: string
  ambient: number
  /** A light picture from a file, under the lamps. */
  image: string | null
  imageName: string
  brightness: number
  turn: number
  /** How far away the lamps are, in sizes of the product. Without it they are as far away as the sun, and shine evenly on everything. */
  near?: number
  backdrop: Backdrop
  backdropColor: string
  /** How much darker the backdrop gets away from the product, 0 to 1. A sweep does that by itself. */
  fade: number
  /** How much a sweep shines, from paper at 0 to black glass at 1. */
  gloss?: number
  shadow: number
  /** In stops: 1 is twice as bright. */
  exposure: number
  tone: Tone
}

export interface Camera {
  position: Vec3
  target: Vec3
  /** The focal length in mm on a 36 x 24 mm camera. */
  lens: number
  /** The f-number. 0 keeps everything sharp. */
  fstop: number
  /** The point that is sharp. Without one it is the target. */
  focus: Vec3 | null
  /** Without perspective: what is further away isn't smaller, as in a drawing. */
  parallel?: boolean
  /** What stands up straight stays straight in the picture, as with the shift lens that houses are photographed with. */
  upright?: boolean
  /** What this lens and film do that a perfect one wouldn't. */
  optics?: Optics
}

export interface Optics {
  /** How large the sensor or the film is, where 1 is 36 x 24 mm. A larger one blurs more at the same f-number. */
  sensor: number
  /** How many blades the aperture has. They give blurred lights their shape. 0 makes them round. */
  blades: number
  /** How round the blades are, from straight at 0 to a circle at 1. */
  round: number
  /** How wide blurred lights are for their height. 1 is round, and cinema lenses have 0.5. */
  squeeze: number
  /** How much the tube of the lens hides of the aperture towards the corners, 0 to 1, and the f-number where it is all open. */
  cat: number
  wide: number
  /** Blurred lights have a bright rim at 1 and a bright middle at -1. */
  ring: number
  /** Bends straight lines outwards. Below 0 it bends them inwards. */
  bend: number
  /** How much darker the corners get, by the law of cosines. 1 is what physics says. */
  falloff: number
  /** Coloured edges towards the corners, 0 to 1. */
  fringe: number
  grain: number
}

export interface Shot {
  id: string
  name: string
  camera: Camera
  look: string
  light: string
  /** A small JPEG as a data address, for the list of shots. */
  thumb?: string
}

export interface Picture {
  width: number
  height: number
  dpi: number
  samples: number
  format: 'png' | 'jpeg' | 'webp'
  transparent: boolean
}

/** A whole set of pictures: every side in every light, in every size. */
export interface Flow {
  views: string[]
  /** 'now', or the moods of core/autolight.ts. */
  lights: string[]
  looks: 'now' | 'all'
  sizes: string[]
  /** Without a backdrop. */
  clear: boolean
  format: 'png' | 'jpeg'
  /** Also the page that visitors turn, and also a film. */
  turning: boolean
  film: boolean
}

export interface Move {
  id: string
  name: string
  parts: string[]
  kind: 'slide' | 'spin'
  axis: Vec3
  /** mm for 'slide', degrees for 'spin'. */
  amount: number
  /** For 'spin': the point it turns around. Without one it is the middle of the parts. */
  pivot: Vec3 | null
  /** When it starts and ends, in seconds. */
  from: number
  to: number
  /** Goes there in the first half of its time and back again in the second. */
  back: boolean
}

export interface Film {
  seconds: number
  fps: number
  /** Full turns of the camera around the product. 0 keeps it still. */
  turns: number
  /** How far the parts come apart at the middle of the film, 0 to 2. */
  apart: number
  moves: Move[]
}

/** The last touch on the finished picture. 0 changes nothing. All go from -1 to 1, the last two from 0 to 1. */
export interface Grade {
  contrast: number
  highlights: number
  shadows: number
  warmth: number
  saturation: number
  /** Darker corners. */
  vignette: number
  /** Bright places shine over their edges. */
  bloom: number
}
