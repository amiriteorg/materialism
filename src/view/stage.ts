// The picture. It takes a project and shows it, and keeps everything that didn't change.
import { GeometryAttribute as Attribute, Engine, EnvironmentLight, Geometry, Mesh, OpenPBRMaterial, RectLight, Render, RenderLoop, Texture } from '@meimu/mutracer'
import type { CausticSettings, RenderLoopStatus } from '@meimu/mutracer'
import { fieldOfView, focusDistance, seeing, sensorHeight, standBack } from '../core/camera.ts'
import { canTouch, decalFrame, makeDecal } from '../core/decal.ts'
import type { Place } from '../core/decal.ts'
import { linear } from '../core/color.ts'
import { NEAR, forRenderer, paintedLight, panelFor, sameShine } from '../core/light.ts'
import type { Room } from '../core/light.ts'
import type { LightPicture } from '../core/light.ts'
import { add, degrees, diagonal, distance, emptyBox, identity, invert, isEmpty, multiply, normalize, radians, rotation, scale, sizeOf, sub, middle as middleOf, transform, transformBox, transformNormal, union } from '../core/math.ts'
import type { Box } from '../core/math.ts'
import { applyGrade, isNeutral } from '../core/grade.ts'
import { isUnder, sheetMatrix, sideOf, sweepSheet } from '../core/sweep.ts'
import { lightBehind } from '../core/tone.ts'
import { MISSING, isMissing } from '../core/missing.ts'
import { turnOf, turned, turnsFor } from '../core/turn.ts'
import { isOwnPiece, isPlaced, spotIn } from '../core/pattern.ts'
import type { Spot } from '../core/pattern.ts'
import { lightOf, lookOf } from '../core/project.ts'
import type { Grade, Label, Light, Mat4, Material, Part, Project, Vec3 } from '../core/types.ts'
import { boxOf } from '../io/shape.ts'
import type { Shape } from '../io/shape.ts'
import { Moves } from './moves.ts'
import { bendNothing, glassOf } from '../core/optics.ts'
import { REST, Rests } from '../core/rest.ts'
import { ShiftCamera } from './lens.ts'
import { linesAlong, linesOf } from './lines.ts'
import { Surface, labelSurface } from './surface.ts'
import type { Pictures } from './surface.ts'

declare global {
  /** Read by our patch for MuTracer, see build-patches.ts. */
  var exactBackdrops: Map<string, number[]> | undefined
  /** The same, while a picture is made without WebGPU. */
  interface InPieces {
    pieces?: Pieces | undefined
  }
  interface HTMLCanvasElement extends InPieces {}
  interface OffscreenCanvas extends InPieces {}
}

/** Without WebGPU a picture is drawn piece by piece, and each piece is waited for. */
interface Pieces {
  /** Called before each piece. How many ms the last one took, or 0 when that says nothing. */
  next: (isFirst: boolean) => number
  /** Waits until the piece is drawn. */
  drawn: () => Promise<void>
}

export interface Library extends Pictures {
  shape(id: string): Shape | undefined
  lightPicture(id: string): LightPicture | undefined
  /** Waits for the pictures of this project and of its materials that are not there yet. */
  ready(p: Project): Promise<void>
}

/** What is shown on top of the project for a moment, without being part of it. */
export interface Passing {
  /** Extra movement of parts, for the film. */
  moved?: Map<string, Mat4>
  /** How far the light has gone around the product, in degrees. */
  turned?: number
  /** A material held over a part before it is let go. */
  trying?: { parts: string[]; material: Material } | null
  /** Leaves the backdrop out, for a picture with a see-through background. */
  clear?: boolean
  /** While something is dragged: a coarser light picture that is quicker to make. */
  quick?: boolean
}

export interface PictureJob {
  width: number
  height: number
  samples: number
  transparent: boolean
  type: 'image/png' | 'image/jpeg' | 'image/webp'
  /** For JPEG and WebP, 0 to 1. */
  quality?: number
  /** Follows the light that glass and polished metal gather into bright lines. Takes longer. */
  gathers?: boolean
  /** Without the noise filter a picture takes six times as many samples. This one takes this many times instead, and stays grainy. */
  more?: number
  /** Shows this many times more than the picture, with the picture in the middle. */
  around?: number
  onProgress?: (done: number) => void
  signal?: AbortSignal
}

interface Shown {
  mesh: Mesh
  shape: string
}

interface ShownLabel {
  mesh: Mesh
  key: string
  material: OpenPBRMaterial
  last: { image?: ImageBitmap; tint?: string | null }
}

// The three curves differ in how bright they make the same light. The level brings a grey card to about the same grey.
const TONES = { film: { curve: 'aces', level: 0.8 }, true: { curve: 'linear', level: 0.7 }, soft: { curve: 'agx', level: 1 } } as const

const MORE = 6

const GAVE_UP = 'The graphics card gave up. Try it again. It can help to close other programs that need it.'
const TOO_LARGE = "It doesn't fit on the graphics card. Make a smaller picture."

/** Five minutes without a sign from the graphics card. */
const TOO_LONG = 300000

/** The ms between two moments, without the time in which the computer slept. */
const awake = (from: number, to: number): number => Math.min(to - from, 2000)

/** Goes on a few ms later. In a tab that nobody looks at, the timers of a page only run once a second or less, but those of a worker go on. */
const shortly = (): Promise<unknown> =>
  new Promise((done) => {
    if (!document.hidden) return void setTimeout(done)
    clock ??= new Worker(URL.createObjectURL(new Blob(['onmessage = (e) => setTimeout(() => e.ports[0].postMessage(0), 8)'], { type: 'text/javascript' })))
    // Everyone who waits gets an answer of their own. If one woke the other, there would soon be thousands of questions
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = (e) => {
      port1.close()
      done(e)
    }
    clock.postMessage(0, [port2])
  })
let clock: Worker | undefined

/** How many mm one unit of a part's own space has. A GLB file counts in metres, and people make a model larger or smaller. */
const unitOf = (part: Part): number => Number(Math.cbrt(sizeOf(part.matrix).reduce((a, b) => a * b, 1)).toPrecision(5)) || 1

export class Stage {
  readonly engine: Engine
  readonly loop: RenderLoop
  private readonly library: Library
  private readonly scene = { meshes: [] as Mesh[], lights: [] as (EnvironmentLight | RectLight)[], background: [0, 0, 0, 0] as [number, number, number, number] | undefined }
  private readonly camera = new ShiftCamera({ projection: 'perspective' })
  private readonly geometries = new Map<string, Geometry>()
  private readonly surfaces = new Map<string, Surface>()
  private readonly parts = new Map<string, Shown>()
  private readonly labels = new Map<string, ShownLabel>()
  private readonly trying = new Surface()
  private readonly floor: Mesh
  private readonly sheet: Mesh
  private readonly paper = new OpenPBRMaterial()
  /** The lamps that hang in the room, with what each one was made from. */
  private readonly panels = new Map<string, { light: RectLight; key: string }>()
  private lit: { light: Light; quick: boolean; size: number; under: LightPicture | undefined } | null = null
  private wanted: { project: Project; passing: Passing } | null = null
  private taking = false
  private around = 1
  private passing: Passing = {}
  private pictureWidth = 1024
  /** The box around everything that is visible, in the scene. */
  bounds: Box = emptyBox()

  constructor(canvas: HTMLCanvasElement, library: Library) {
    this.library = library
    this.engine = new Engine({ canvas, shaderPrefetch: 'editing' })
    this.engine.scene = this.scene
    this.engine.camera = this.camera
    this.camera.metersPerUnit = 0.001
    this.loop = new RenderLoop(this.engine, { coalesceSceneUpdates: true, final: { maxSamples: 400, bounces: 10, batchSamples: true, clamping: 40, transmissiveOutputAlphaMin: 0 } })
    // Four bounces, or glass is black while it moves, and more lamps to choose from, so that there is less noise to filter
    Object.assign(this.loop.preview!, { bounces: 4, clamping: 40, directLightCandidates: 8 })
    new Moves(this.engine, this.loop)
    this.engine.on('devicelost', () => void (this.lost = true))
    this.loop.on('sample', ({ samples, isFirstFrame }) => {
      const now = performance.now()
      if (isFirstFrame || samples <= 1) this.rests.begin(samples, now)
      else if (this.rests.at(samples, now) && !this.taking && samples < this.loop.final.maxSamples) this.rest()
    })
    const floorMaterial = new OpenPBRMaterial({ shadowCatcher: true, baseColor: [0.5, 0.5, 0.5], specularRoughness: 1 })
    this.floor = new Mesh(plane(), floorMaterial)
    const s = sweepSheet()
    this.sheet = new Mesh(new Geometry({ position: new Attribute(s.positions, 3), normal: new Attribute(s.normals, 3), indices: new Attribute(s.indices, 1) }), this.paper)
    this.paper.doubleSided = true
  }

  /** Starts the graphics card, and then the picture. */
  async start(): Promise<void> {
    await this.engine.init()
    if (this.withoutFilter) {
      this.loop.final.maxSamples *= MORE
      bendNothing()
    }
    else void this.denoise(this.loop.final, 'progressive').then(() => this.denoise(this.loop.preview!, 'every-sample', 'small'))
    // Only now is it known what the graphics card can do
    if (this.wanted) this.showFinish(this.wanted.project)
    this.loop.start()
  }

  /** The noise filter needs WebGPU. Without it a picture is only clean after many more samples. */
  get withoutFilter(): boolean {
    return this.engine.backend === 'webgl'
  }

  private async denoise(render: Render, schedule: 'progressive' | 'every-sample' | 'converged', model: 'standard' | 'small' = 'standard'): Promise<void> {
    if (this.withoutFilter) return
    Object.assign(render, { onFilterError: (error: Error, times: number) => this.easier(render, error, times) })
    for (const next of [null, { type: 'jnlm', schedule }] as const) {
      try {
        return await render.setDenoiser({ type: 'oidn', model, schedule, weightsBaseUrl: new URL('weights/', document.baseURI) })
      } catch {
        // Something else may have taken its place meanwhile. Without another one in between it isn't tried again
        if (render.denoiser?.type !== 'oidn') return
        await render.setDenoiser(next)
      }
    }
  }

  /**
   * On a graphics card that has no room left the noise filter fails each time, and without this there would be no picture
   * at all. Once can be chance. After that a simpler filter takes its place, and none when that one fails too.
   */
  private easier(render: Render, error: Error, times: number): boolean {
    if (times === 1) return true
    console.warn(`The noise filter failed: ${error.message}`)
    const { denoiser } = render
    void render.setDenoiser(denoiser?.type === 'oidn' ? { type: 'jnlm', schedule: denoiser.schedule } : null)
    if (!render.denoiser && render === this.loop.final) render.maxSamples *= MORE
    return true
  }

  /** The noise filter of the large picture: a good one, a simple one, or none. */
  get filter(): 'good' | 'simple' | null {
    const type = this.loop.final.denoiser?.type
    return type ? (type === 'oidn' ? 'good' : 'simple') : null
  }

  get status(): RenderLoopStatus {
    return this.loop.status
  }

  /** How much wider and higher the canvas is than the picture. It shows what lies around it too. */
  spread = { x: 1, y: 1 }

  setSize(width: number, height: number, spread = { x: 1, y: 1 }): void {
    const { canvas } = this.engine.display
    if (canvas.width !== width || canvas.height !== height) this.engine.display.setSize(width, height)
    this.wake()
    this.spread = spread
    if (!this.wanted || this.taking) return
    this.showCamera(this.wanted.project)
    this.showFinish(this.wanted.project)
  }

  /** While pictures are being made this waits, so that nothing gets into them that came later. */
  show(project: Project, passing: Passing = {}): void {
    this.wanted = { project, passing }
    if (this.taking) return
    this.wake()
    this.put(project, passing)
  }

  private put(project: Project, passing: Passing): void {
    this.hold(false)
    this.passing = passing
    this.showParts(project, passing)
    this.showLabels(project)
    this.showLight(project, passing.quick ?? false)
    this.showCamera(project)
  }

  /** Metal with fine lines needs to know which way they run at each point, so its shape carries that along. */
  private geometry(part: Part, m: Material): { geometry: Geometry; key: string; back: Mat4 | undefined } | null {
    const found = this.library.shape(part.shape)
    if (!found || found.indices.length === 0) return null
    const laid = layDown(found, part.matrix, turnsFor(m))
    const s = laid?.shape ?? found
    const lines = linesOf(m)
    const spot = lines === 'around' ? this.spot(m, part) : undefined
    const key = [part.shape, lines, laid?.key ?? '', ...(spot ? [...spot.along, ...spot.middle].map((x) => x.toFixed(4)) : [])].join()
    let geometry = this.geometries.get(key)
    if (!geometry) {
      geometry = toGeometry(s, lines ? linesAlong(s, spot && { along: normalize(spot.along.map((x, i) => x / (spot.size[i] || 1)) as Vec3), middle: spot.middle.map((x, i) => x / (spot.size[i] || 1)) as Vec3 }) : null)
      this.geometries.set(key, geometry)
    }
    return { geometry, key, back: laid?.back }
  }

  /** One for every material. A pattern that has a place in the part, such as rings around its middle, needs more of them. */
  private surface(m: Material, part: Part, used: Set<string>): Surface {
    const size = unitOf(part)
    const spot = this.spot(m, part)
    const place = !m.pattern ? [size] : !isPlaced(m.pattern) ? [size, ...(spot?.size ?? [])] : isOwnPiece(m.pattern) ? [part.id] : [part.shape, ...part.matrix.slice(0, 11).map((x) => x.toFixed(3))]
    const key = [m.id, ...place].join()
    let s = this.surfaces.get(key)
    if (!s) {
      s = new Surface()
      this.surfaces.set(key, s)
    }
    if (!used.has(key)) s.set(m, this.library, spot, size)
    used.add(key)
    return s
  }

  private spot(m: Material, part: Part | undefined): Spot | undefined {
    const shape = part && this.library.shape(part.shape)
    if (!m.pattern || !shape) return undefined
    const laid = layDown(shape, part.matrix, turnsFor(m))
    return laid ? spotIn(m.pattern, laid.shape.box, multiply(part.matrix, laid.back), part.id) : spotIn(m.pattern, shape.box, part.matrix, part.id)
  }

  private showParts(p: Project, passing: Passing): void {
    const look = lookOf(p)
    const hidden = new Set(look.hidden)
    const tried = new Set(passing.trying?.parts)
    const first = p.parts[passing.trying?.parts[0] ?? '']
    if (passing.trying) this.trying.set(passing.trying.material, this.library, this.spot(passing.trying.material, first), first ? unitOf(first) : 1)
    const used = new Set<string>()
    const turned = new Set<string>()
    const meshes: Mesh[] = []
    this.bounds = emptyBox()
    for (const part of Object.values(p.parts)) {
      const material = p.materials[look.assign[part.id] ?? '']
      const made = material && this.geometry(part, tried.has(part.id) ? passing.trying!.material : material)
      if (!made) continue
      const { geometry, key: shape, back } = made
      turned.add(shape)
      const surface = tried.has(part.id) ? this.trying : this.surface(material, part, used)
      let shown = this.parts.get(part.id)
      if (!shown) {
        shown = { mesh: new Mesh(geometry, surface.material), shape }
        this.parts.set(part.id, shown)
      }
      if (shown.shape !== shape) {
        shown.mesh.geometry = geometry
        shown.shape = shape
      }
      if (shown.mesh.materials[0] !== surface.material) shown.mesh.materials = [surface.material]
      const moved = passing.moved?.get(part.id)
      const matrix = moved ? multiply(moved, part.matrix) : part.matrix
      setMatrix(shown.mesh, back ? multiply(matrix, back) : matrix)
      shown.mesh.visible = !hidden.has(part.id)
      meshes.push(shown.mesh)
      if (shown.mesh.visible) this.bounds = union(this.bounds, transformBox(matrix, this.library.shape(part.shape)!.box))
    }
    for (const id of this.parts.keys()) if (!p.parts[id]) this.parts.delete(id)
    // What another look needs stays ready. What was made for another place or size of a part would only pile up
    const nameOf = (key: string): string => key.split(',')[0]!
    const inUse = new Set([...used].map(nameOf))
    for (const key of this.surfaces.keys()) {
      const material = p.materials[nameOf(key)]
      if (!used.has(key) && (!material || material.pattern || inUse.has(nameOf(key)))) this.surfaces.delete(key)
    }
    for (const key of this.geometries.keys()) if (!this.library.shape(nameOf(key)) || (key.split(',')[1] === 'around' && !turned.has(key))) this.geometries.delete(key)
    this.pending = meshes
  }

  private pending: Mesh[] = []

  private showLabels(p: Project): void {
    const look = lookOf(p)
    const meshes = this.pending
    const lying: (Place & { part: string; lift: number })[] = []
    // Light goes on a little above or under what it met. How much depends on how far that is from the zero point, and on
    // how far away the camera is: see ui() in build-patches.ts. A label has to lie higher than that. In steps, so that it
    // isn't made again for every millimetre
    const far = (v: Vec3): number => Math.max(...v.map(Math.abs))
    const least = isEmpty(this.bounds) ? 0 : Math.max(0.01, 1.5 * 2 ** Math.ceil(Math.log2(Math.max(far(this.bounds.min) / 65536, far(this.bounds.max) / 65536, far(p.camera.position) / 2097152))))
    for (const label of p.labels) {
      const part = p.parts[label.part]
      const image = this.library.image(label.image)
      const shape = part && this.library.shape(part.shape)
      if (!part || !image || !shape) continue
      // Where labels can touch, later ones lie on top of earlier ones, also a small one on a large one
      const place = { at: transform(part.matrix, label.at), normal: transformNormal(invert(part.matrix), label.normal), width: label.width, height: label.width / label.ratio }
      const under = lying.filter((l) => l.part === part.id && canTouch(l, place))
      const lift = Math.max(0, ...under.map((l) => l.lift)) + Math.max(least, label.width * 0.0004)
      lying.push({ ...place, part: part.id, lift })
      const key = JSON.stringify([part.shape, label.at, label.normal, label.angle, label.width, label.ratio, lift, part.matrix])
      let shown = this.labels.get(label.id)
      if (shown?.key !== key) {
        const geometry = this.labelGeometry(label, shape, part.matrix, lift)
        if (!geometry) continue
        const material = shown?.material ?? new OpenPBRMaterial()
        if (shown) shown.mesh.geometry = geometry
        shown = { mesh: shown?.mesh ?? new Mesh(geometry, material), key, material, last: shown?.last ?? {} }
        this.labels.set(label.id, shown)
      }
      labelSurface(shown.material, label, image, shown.last)
      setMatrix(shown.mesh, this.passing.moved?.get(part.id) ?? identity())
      shown.mesh.visible = !look.hidden.includes(part.id)
      meshes.push(shown.mesh)
    }
    const kept = new Set(p.labels.map((l) => l.id))
    for (const id of this.labels.keys()) if (!kept.has(id)) this.labels.delete(id)
    const light = lightOf(p)
    if (this.hasSweep(p)) {
      this.showSweep(p)
      meshes.push(this.sheet)
    } else if (light.shadow > 0 && light.backdrop !== 'light' && !isEmpty(this.bounds)) {
      // So large that its far edge, a line that nobody wants to see, is nearly at the horizon
      const size = diagonal(this.bounds) * 200
      setMatrix(this.floor, [size, 0, 0, 0, 0, 1, 0, 0, 0, 0, size, 0, (this.bounds.min[0] + this.bounds.max[0]) / 2, this.floorHeight(p) - size * 2e-7, (this.bounds.min[2] + this.bounds.max[2]) / 2, 1])
      meshes.push(this.floor)
    }
    const now = this.scene.meshes
    if (now.length !== meshes.length || meshes.some((m, i) => m !== now[i])) this.scene.meshes = meshes
  }

  /** From below one would only see the back of the paper, and a picture that can be seen through has none. */
  private hasSweep(p: Project): boolean {
    return lightOf(p).backdrop === 'sweep' && !this.passing.clear && !isEmpty(this.bounds) && !isUnder(p.camera, this.floorHeight(p))
  }

  private showSweep(p: Project): void {
    const light = lightOf(p)
    const gloss = light.gloss ?? 0
    const o = this.paper
    o.baseColor = linear(light.backdropColor)
    o.specularRoughness = gloss > 0 ? 0.5 * (1 - gloss) ** 1.5 + 0.02 : 0.9
    o.specularWeight = gloss > 0 ? 1 : 0.4
    setMatrix(this.sheet, this.paperAt(p)!)
  }

  /** Where the sheet of paper lies, or nothing when there is none. Lamps that hang further away push its wall back, so that they stay in front of it. */
  paperAt(p: Project): Mat4 | null {
    if (!this.hasSweep(p)) return null
    const { middle, size } = this.room(p)
    return sheetMatrix([middle[0], this.floorHeight(p) - size * 2e-6, middle[2]], size * Math.max(1, (lightOf(p).near ?? 0) / NEAR), sideOf(p.camera))
  }

  /** Where lamps hang that are in the room. It is the product as it stands when nothing moves and nothing is hidden, so that they stay where they are. */
  room(p: Project): Room & { size: number } {
    let all = emptyBox()
    for (const part of Object.values(p.parts)) {
      const s = this.library.shape(part.shape)
      if (s) all = union(all, transformBox(part.matrix, s.box))
    }
    const size = isEmpty(all) ? 1 : diagonal(all)
    return { middle: isEmpty(all) ? [0, 0, 0] : middleOf(all), size, away: size * (lightOf(p).near ?? 0) }
  }

  /** The product stands still while its parts move in the film, so the floor doesn't follow them. */
  private floorHeight(p: Project): number {
    if (!this.passing.moved) return this.bounds.min[1]
    let low = Infinity
    const hidden = new Set(lookOf(p).hidden)
    for (const part of Object.values(p.parts)) {
      const s = this.library.shape(part.shape)
      if (s && !hidden.has(part.id)) low = Math.min(low, transformBox(part.matrix, s.box).min[1])
    }
    return Math.min(low, this.bounds.min[1])
  }

  private labelGeometry(label: Label, shape: Shape, matrix: Mat4, lift: number): Geometry | null {
    const frame = decalFrame(transformNormal(invert(matrix), label.normal), label.angle)
    const d = makeDecal(shape, matrix, transform(matrix, label.at), frame, label.width, label.width / label.ratio, lift)
    if (d.indices.length === 0) return null
    return new Geometry({ position: new Attribute(d.positions, 3), normal: new Attribute(d.normals, 3), uv: new Attribute(d.uvs, 2), indices: new Attribute(d.indices, 1) })
  }

  private showLight(p: Project, quick: boolean): void {
    const light = lightOf(p)
    // Lamps in the room are things of their own, and make no difference to what is painted
    const shine = light.near ? { ...light, lamps: [] } : light
    const under = light.image ? this.library.lightPicture(light.image) : undefined
    const size = quick ? 512 : this.pictureWidth
    const last = this.lit
    const same =
      last &&
      last.quick === quick &&
      last.size === size &&
      last.under === under &&
      sameShine(last.light, shine)
    if (!same) {
      const painted = forRenderer(paintedLight(shine, size, size / 2, under))
      const map = new Texture({ data: painted.data, width: painted.width, height: painted.height })
      if (this.surroundings) this.surroundings.map = map
      else this.surroundings = new EnvironmentLight({ map })
    }
    setMatrix(this.surroundings!, rotation([0, 1, 0], this.passing.turned ?? 0))
    const lights = [this.surroundings!, ...this.showPanels(p)]
    if (lights.length !== this.scene.lights.length || lights.some((l, i) => l !== this.scene.lights[i])) this.scene.lights = lights
    this.lit = { light: shine, quick, size, under }
    const display = this.engine.display
    const tone = TONES[light.tone]
    display.toneMapping = tone.curve
    display.toneMappingExposure = 2 ** light.exposure * tone.level
    const behind: [number, number, number, number] | undefined = light.backdrop === 'light' && !this.passing.clear ? undefined : [0, 0, 0, 0]
    if (behind && light.backdrop === 'color' && !this.passing.clear) {
      const exact = linear(light.backdropColor)
      behind.splice(0, 4, ...lightBehind(light.tone, exact, display.toneMappingExposure), 1)
      // By the light it goes with, because more than one stage can be at work
      globalThis.exactBackdrops = new Map([...(globalThis.exactBackdrops ?? [])].slice(-40)).set(behind.slice(0, 3).join(), exact)
    }
    // A new list with the same numbers would begin the picture again
    if (behind?.join() !== this.scene.background?.join()) this.scene.background = behind
    this.showFinish(p)
  }

  private surroundings: EnvironmentLight | null = null

  private showPanels(p: Project): RectLight[] {
    const light = lightOf(p)
    if (!light.near) {
      this.panels.clear()
      this.places.clear()
      return []
    }
    const room = this.room(p)
    const turn = rotation([0, 1, 0], this.passing.turned ?? 0, room.middle)
    const on = light.lamps.filter((l) => l.on && l.power > 0)
    for (const id of this.panels.keys())
      if (!on.some((l) => l.id === id)) {
        this.panels.delete(id)
        this.places.delete(id)
      }
    return on.map((l) => {
      const key = JSON.stringify([{ ...l, name: '' }, room.middle, room.away])
      let shown = this.panels.get(l.id)
      if (shown?.key !== key) {
        const panel = panelFor(l, room)
        // How a lamp glows doesn't depend on its size, its place or its power. A new picture on the graphics card takes most of a
        // second, so while somebody drags its softness it keeps the one it has
        const like = [l.shape, l.softness, l.falloff].join()
        const late = !!this.passing.quick && !!shown && !this.glows.has(like)
        if (!late && !this.glows.has(like)) {
          if (this.glows.size > 60) this.glows.clear()
          this.glows.set(like, new Texture({ data: panel.glow, width: 64, height: 64 }))
        }
        const made = shown?.light ?? new RectLight()
        made.size = panel.size
        made.color = panel.color
        if (!late) made.texture = this.glows.get(like)!
        shown = { light: made, key: late ? '' : key }
        this.panels.set(l.id, shown)
        this.places.set(l.id, panel.matrix)
      }
      setMatrix(shown.light, multiply(turn, this.places.get(l.id)!))
      return shown.light
    })
  }

  private readonly places = new Map<string, Mat4>()
  private readonly glows = new Map<string, Texture>()

  /** What only needs the picture put together again: the shadow, the bloom and how the backdrop fades. */
  private showFinish(p: Project): void {
    const { display } = this.engine
    const light = lightOf(p)
    const { bloom } = p.grade
    const { fringe = 0, grain = 0 } = p.camera.optics ?? {}
    // Both in one number: the grain in thousandths, and the coloured edges behind the point
    const film = this.engine.backend === 'webgpu' ? Math.round(grain * 1000) + (p.camera.parallel ? 0 : Math.min(0.999, fringe)) : 0
    const { x, y } = this.taking ? { x: this.around, y: this.around } : this.spread
    const fade = this.engine.backend === 'webgpu' && light.backdrop === 'color' ? light.fade : 0
    if (display.shadowCatcherAlpha !== light.shadow || display.bloomIntensity !== bloom || display.tint !== fade || display.temperature !== film || ((fade > 0 || film > 0) && (display.contrast !== x || display.saturation !== y))) {
      display.shadowCatcherAlpha = light.shadow
      display.bloomIntensity = bloom
      // Not what their names say: see build-patches.ts
      display.tint = fade
      display.temperature = film
      if (this.engine.backend === 'webgpu') {
        display.contrast = x
        display.saturation = y
      }
      this.composeAgain()
    }
  }

  /** New light waits, or it would be in the way. While the quick picture is shown, that one changes by itself. */
  private composeAgain(): void {
    if (this.taking || !this.keepsGoing || this.loop.final.samples === 0 || this.loop.status === 'previewing') return
    this.wake()
    this.loop.stop()
    this.hold(true)
    this.engine.display.present(this.loop.final)
    clearTimeout(this.waiting)
    this.waiting = setTimeout(() => {
      if (!this.taking && !this.paused) this.goOn()
      const wait = (): void => {
        this.waiting = setTimeout(() => (this.loop.final.denoising ? wait() : this.hold(false)), 60)
      }
      wait()
    }, 150)
  }

  /**
   * While the noise filter runs again over a changed picture, the loop would show the blurred one that it has for camera
   * moves. Without that one it stays with the picture that is there.
   */
  private hold(on: boolean): void {
    const { final } = this.loop
    if (on) {
      this.blurred ??= final.fallback
      final.fallback = null
    } else if (this.blurred) {
      final.fallback = this.blurred
      this.blurred = null
    }
  }

  private blurred: Render | null = null

  private readonly rests = new Rests()

  private resting: ReturnType<typeof setTimeout> | undefined

  /** The graphics chip gets nothing to do for a moment, see src/core/rest.ts. Any change of the scene ends that. */
  private rest(): void {
    if (this.taking || this.paused || !this.keepsGoing || this.resting !== undefined) return
    this.loop.stop()
    this.resting = setTimeout(() => this.wake(), REST)
  }

  private wake(): void {
    if (this.resting === undefined) return
    clearTimeout(this.resting)
    this.resting = undefined
    if (!this.taking) this.goOn()
  }

  /** The time until now wasn't for samples, so it says nothing about how long one takes. */
  private goOn(): void {
    this.rests.again(this.loop.final.samples, performance.now())
    this.loop.start()
  }

  private paused = false

  /** For work elsewhere that needs the whole graphics chip, until `resume`. */
  pause(): void {
    this.paused = true
    clearTimeout(this.resting)
    this.resting = undefined
    this.loop.stop()
  }

  resume(): void {
    this.paused = false
    if (!this.taking && this.keepsGoing) this.goOn()
  }

  private waiting: ReturnType<typeof setTimeout> | undefined

  private showCamera(p: Project): void {
    const c = p.camera
    const aspect = p.picture.width / p.picture.height
    const { x, y } = this.taking ? { x: this.around, y: this.around } : this.spread
    const t = this.camera
    const far = distance(c.position, c.target)
    const half = Math.tan(radians(fieldOfView(c.lens, aspect)) / 2) * y
    t.projection = c.parallel ? 'orthographic' : 'perspective'
    if (c.parallel) {
      const { position, room } = standBack(c, this.bounds)
      t.position = position
      t.top = half * far
      t.right = (t.top * aspect * x) / y
      t.bottom = -t.top
      t.left = -t.right
      t.near = 0.001 * room
      t.far = 1000 * (far + distance(position, c.target) + room)
      t.lookAt(add(position, sub(c.target, c.position)))
    } else {
      t.position = [...c.position]
      t.fov = degrees(2 * Math.atan(half))
      t.aspect = (aspect * x) / y
      t.sensorHeight = sensorHeight(aspect) * y * (c.optics?.sensor ?? 1)
      t.near = far / 1000
      t.far = far * 1000
      const { ahead, shift } = seeing(c)
      t.shift = shift
      t.lookAt(add(c.position, scale(ahead, far)))
    }
    const glass = glassOf(c, aspect, { x, y }, lightOf(p).backdrop === 'sweep' || lightOf(p).backdrop === 'light')
    if (glass.join() !== (t.glass ?? []).join()) t.glass = glass.length > 0 ? glass : undefined
    t.fStop = c.fstop
    t.focusDistance = focusDistance(c)
  }

  /** The graphics card stopped since the last picture was begun. */
  private lost = false

  private get gl(): WebGL2RenderingContext {
    return this.engine.display.canvas.getContext('webgl2') as WebGL2RenderingContext
  }

  /** After the graphics card has stopped, it takes a moment until it is there again and is known. */
  private async known(signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted()
    if (this.engine.info) return
    let timer
    try {
      await Promise.race([
        this.engine.init(),
        new Promise((_, no) => {
          timer = setTimeout(() => no(new Error(GAVE_UP)), 20000)
          signal?.addEventListener('abort', () => no(signal.reason), { once: true })
        }),
      ])
    } finally {
      clearTimeout(timer)
    }
  }

  /** Waits until the graphics card has drawn all that it was given. Only for WebGL: with WebGPU, MuTracer waits by itself. */
  private async drawn(signal?: AbortSignal): Promise<void> {
    const { gl } = this
    const end = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
    gl.flush()
    try {
      for (let waited = 0, from = performance.now(); waited < TOO_LONG; ) {
        await shortly()
        signal?.throwIfAborted()
        const state = end ? gl.clientWaitSync(end, 0, 0) : gl.WAIT_FAILED
        if (state === gl.WAIT_FAILED || gl.isContextLost()) break
        if (state !== gl.TIMEOUT_EXPIRED) return
        waited += awake(from, (from = performance.now()))
      }
      throw new Error(GAVE_UP)
    } finally {
      gl.deleteSync(end)
    }
  }

  private pieces(signal?: AbortSignal): Pieces {
    let from = performance.now()
    let idle = 0
    let ms = 0
    let wasFirst = true
    return {
      next: (isFirst) => {
        // With the first one, the model also goes to the graphics card
        const took = wasFirst ? 0 : ms
        wasFirst = isFirst
        idle = 0
        return took
      },
      drawn: async () => {
        await this.drawn(signal)
        const now = performance.now()
        idle += awake(from, now)
        ms = now - from
        from = now
        if (idle > TOO_LONG) throw new Error("The graphics card doesn't get ready for it.")
      },
    }
  }

  /** How often the graphics card refused something. With WebGPU that throws no error. And how many noise filters are at work. */
  private get card(): { faults: number; filtering: number } {
    return this.engine as unknown as { faults: number; filtering: number }
  }

  private faults = 0

  /** What is refused to a noise filter doesn't count: there are others. */
  private fits(): void {
    if (!this.card.filtering && this.card.faults !== this.faults) throw new Error(TOO_LARGE)
  }

  /** From a graphics card that stopped, or that has no room left, comes an empty picture and no error. */
  private async picture(render: Render): Promise<Blob> {
    const picture = await this.engine.display.toBlob(render)
    if (this.withoutFilter) {
      await this.drawn()
      const { gl } = this
      for (let e = gl.getError(); e; e = gl.getError()) if (e === gl.OUT_OF_MEMORY || e === gl.INVALID_FRAMEBUFFER_OPERATION) throw new Error(TOO_LARGE)
    }
    if (this.lost) throw new Error(GAVE_UP)
    this.fits()
    return picture
  }

  /** Makes a finished picture of its own size, beside the one on the screen. */
  async take(project: Project, job: PictureJob, passing: Passing = {}): Promise<Blob> {
    let out: Blob | null = null
    await this.takeMany(job, 1, () => ({ project, passing }), async (blob) => void (out = blob))
    return out!
  }

  /** Several pictures of the same size, one after the other: the frames of a film. */
  async takeMany(job: PictureJob, count: number, at: (index: number) => { project: Project; passing: Passing }, use: (picture: Blob, index: number) => Promise<void>): Promise<void> {
    await this.draw(job, count, at, async (render, project, i) => use(await finish(await this.picture(render), job, lightOf(project), project.grade, (project.camera.optics?.grain ?? 0) > 0), i))
  }

  /** How bright each point of small pictures is, as light and not as a colour on the screen: 1 is white paper in full light. */
  async measure(job: Pick<PictureJob, 'width' | 'height' | 'samples' | 'signal'>, projects: Project[], use: (light: Float32Array, index: number) => void): Promise<void> {
    // Many points are taken together later, so grain makes no difference
    await this.draw({ ...job, transparent: false, type: 'image/png', more: 1 }, projects.length, (i) => ({ project: projects[i]!, passing: {} }), async (render, _, i) => {
      const light = new Float32Array(job.width * job.height * 3)
      // A picture has 256 steps. The dark one is for what is too bright in the other
      for (const [level, dark] of [[1, false], [1 / 24, true]] as const) {
        const display = this.engine.display
        display.toneMapping = 'linear'
        display.toneMappingExposure = level
        const image = await createImageBitmap(await this.picture(render))
        const g = new OffscreenCanvas(job.width, job.height).getContext('2d', { willReadFrequently: true })!
        g.drawImage(image, 0, 0)
        image.close()
        const px = g.getImageData(0, 0, job.width, job.height).data
        for (let k = 0; k < light.length; k++) {
          const v = px[Math.floor(k / 3) * 4 + (k % 3)]! / 255
          if (!dark || light[k]! > 0.9) light[k] = (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4) / level
        }
      }
      use(light, i)
    })
  }

  private async draw(job: PictureJob, count: number, at: (index: number) => { project: Project; passing: Passing }, use: (render: Render, project: Project, index: number) => Promise<void>): Promise<void> {
    if (this.taking) throw new Error('Another picture is being made.')
    this.taking = true
    this.lost = false
    this.wake()
    this.loop.stop()
    const { canvas } = this.engine.display
    let render: Render | undefined
    try {
      await this.known(job.signal)
      const inPieces = this.withoutFilter
      const wanted = (): number => job.samples * (inPieces || (render && !render.denoiser) ? (job.more ?? MORE) : 1)
      let samples = wanted()
      // The time is for the slowest piece
      render = new Render(this.engine, { width: job.width, height: job.height, bounces: 12, clamping: 60, maxSamples: samples, transmissiveOutputAlphaMin: 0, ...(inPieces ? { timeBudgetMs: 120 } : {}) })
      this.pictureWidth = 2048
      this.around = job.around ?? 1
      await this.denoise(render, 'converged')
      const rests = new Rests()
      for (let i = 0; i < count; i++) {
        job.signal?.throwIfAborted()
        if (inPieces) {
          canvas.pieces = this.pieces(job.signal)
          while (this.gl.getError());
        }
        this.faults = this.card.faults
        const { project, passing } = at(i)
        const put = (): void => this.put({ ...project, picture: { ...project.picture, width: job.width, height: job.height } }, { ...passing, quick: false, clear: job.transparent })
        put()
        if (job.gathers && !inPieces) render.caustics = gathering(project)
        // A photographed material that nothing has shown yet is only fetched now, and the project may have been opened a moment ago
        await orStopped(this.library.ready(project), job.signal)
        put()
        this.engine.update()
        await this.patterns(render, job.signal)
        const longer: { rest(samples: number): Promise<void> } = {
          rest: async (done) => {
            if (!rests.at(done, performance.now())) return
            await orStopped(new Promise((r) => setTimeout(r, REST)), job.signal)
            rests.again(done, performance.now())
          },
        }
        for (;;) {
          rests.again(0, performance.now())
          await render.converge({
            ...longer,
            samples,
            // A large picture on a slow computer takes as long as it takes
            timeoutMs: Infinity,
            // It handed eight samples at a time to the graphics card: seconds of work that nobody can stop, and too much for a weak one
            targetBatchTimeMs: 250,
            ...(job.signal ? { signal: job.signal } : {}),
            onProgress: (e) => {
              // Not after minutes of work, when there was no room for the picture at the very beginning
              this.fits()
              job.onProgress?.((i + (e.stage === 'denoising' ? 0.99 : (0.98 * e.samples) / e.targetSamples)) / count)
            },
          })
          if (samples >= wanted()) break
          // Every noise filter failed at the end of this picture. Without one it needs more samples
          render.maxSamples = samples = wanted()
        }
        await canvas.pieces?.drawn()
        await use(render, project, i)
      }
    } catch (e) {
      // With WebGPU, the reason can come a moment after the error
      await shortly()
      const { device } = this.engine
      if (e instanceof Error && e.message === TOO_LARGE && device) {
        // What the graphics card refused would be missing in the next picture as well. So everything begins anew
        device.destroy()
        await device.lost
        await shortly()
        throw e
      }
      throw this.lost && !job.signal?.aborted ? new Error(GAVE_UP) : e
    } finally {
      canvas.pieces = undefined
      render?.dispose()
      this.pictureWidth = 1024
      this.taking = false
      if (this.wanted) {
        this.put(this.wanted.project, this.wanted.passing)
        // A quick picture that was still being made would go on, and show what was only for the saved picture
        this.engine.update()
      }
      if (this.keepsGoing && !this.paused) this.goOn()
    }
  }

  /** Whether something that can be seen has a pattern that the graphics card calculates. */
  get patterned(): boolean {
    return !this.withoutFilter && this.scene.meshes.some((m) => m.visible && m.materials.some((o) => !!o.graph))
  }

  /**
   * Until a new pattern is ready the renderer shows one plain colour. It only looks whether one is ready when it draws,
   * so while nothing else draws, waiting alone would never end.
   */
  private async patterns(render: Render, signal?: AbortSignal): Promise<void> {
    const patterned = this.patterned
    // Not before it draws does it see that there is a new pattern. Until then it says that none is missing
    while (patterned && /preparing|compiling/.test(render.refine())) {
      signal?.throwIfAborted()
      await new Promise((r) => setTimeout(r, 16))
    }
    let waiting = true
    let missing = false
    const ready = this.engine.waitForMaterialGraphs(signal ? { signal } : {}).then(({ state }) => {
      waiting = false
      missing = state.diagnostics.some((d) => isMissing(d.message))
    })
    for (let going = true; waiting && going; ) {
      going = render.refine() !== 'error'
      await this.engine.display.canvas.pieces?.drawn()
      await Promise.race([ready, new Promise((r) => setTimeout(r, 16))])
    }
    signal?.throwIfAborted()
    // A picture with one plain colour in place of the pattern is not what somebody wanted to save
    if (patterned && missing) throw new Error(MISSING)
  }

  /** Off for a stage that only takes pictures and never shows one. */
  keepsGoing = true

  dispose(): void {
    // A trial of the lamps that is still running would start it again at its end
    this.keepsGoing = false
    clearTimeout(this.waiting)
    clearTimeout(this.resting)
    this.loop.dispose()
    this.engine.dispose()
  }
}

/** Waits for something that can take long, but not after Stop. */
function orStopped<T>(job: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return job
  return new Promise((yes, no) => {
    const stop = (): void => no(signal.reason)
    if (signal.aborted) stop()
    signal.addEventListener('abort', stop, { once: true })
    void job.then(yes, no).finally(() => signal.removeEventListener('abort', stop))
  })
}

/**
 * The last touch. The noise filter can shift an even backdrop by one step in 255, and "pure white" has to be pure white in
 * print, so those points get the exact colour back. Then come contrast, warmth and the rest of the grade. JPEG has no
 * see-through parts and gets white behind them.
 */
async function finish(blob: Blob, job: PictureJob, light: Light, grade: Grade, grain: boolean): Promise<Blob> {
  const flat = light.backdrop === 'color' && light.fade === 0 && !job.transparent && !grain
  const plain = isNeutral(grade) && grade.vignette === 0
  if (!flat && plain && job.type === 'image/png') return blob
  const image = await createImageBitmap(blob)
  const canvas = new OffscreenCanvas(image.width, image.height)
  const g = canvas.getContext('2d', { willReadFrequently: true })!
  if (!flat && job.type === 'image/jpeg') {
    g.fillStyle = '#ffffff'
    g.fillRect(0, 0, canvas.width, canvas.height)
  }
  g.drawImage(image, 0, 0)
  image.close()
  if (flat || !plain) {
    const n = parseInt(light.backdropColor.slice(1), 16)
    const rows = 512
    for (let y = 0; y < canvas.height; y += rows) {
      const px = g.getImageData(0, y, canvas.width, Math.min(rows, canvas.height - y))
      if (flat) snap(px.data, canvas.width, [(n >> 16) & 255, (n >> 8) & 255, n & 255], (row) => y + row === 0 || y + row === canvas.height - 1)
      applyGrade(px.data, canvas.width, canvas.height, grade, y)
      g.putImageData(px, 0, y)
    }
  }
  return canvas.convertToBlob({ type: job.type, quality: job.quality ?? 0.94 })
}

/**
 * What follows light through clear glass, and off polished metal, to the bright lines on the table. Rays from the camera hardly
 * ever find those ways. Only what is smooth makes such lines, and nothing is lost when a product has none of it.
 */
function gathering(p: Project): CausticSettings | undefined {
  const look = lookOf(p)
  const used = new Set(Object.keys(p.parts).filter((id) => !look.hidden.includes(id)).map((id) => look.assign[id]))
  const clear = Object.values(p.materials).some((m) => used.has(m.id) && m.clear > 0.5 && m.rough <= 0.1 && !m.pattern)
  if (!clear) return undefined
  // The quicker way knows only a perfect lens
  const o = p.camera.optics
  return { photonMapping: true, lightTracing: !o || (o.bend === 0 && p.camera.fstop === 0) }
}

/** At the very edge of the picture the filter can be off by a few steps, so that row gets more leeway. */
export function snap(px: Uint8ClampedArray, width: number, [r, g, b]: [number, number, number], isEdge: (row: number) => boolean): void {
  for (let i = 0, x = 0, row = 0; i < px.length; i += 4) {
    const by = x === 0 || x === width - 1 || isEdge(row) ? 4 : 1
    if (Math.abs(px[i]! - r) <= by && Math.abs(px[i + 1]! - g) <= by && Math.abs(px[i + 2]! - b) <= by) {
      px[i] = r
      px[i + 1] = g
      px[i + 2] = b
    }
    if (++x === width) {
      x = 0
      row++
    }
  }
}

/** A shape with its longest side along x, and the way back to where it was. */
interface Laid {
  shape: Shape
  back: Mat4
  key: string
}
const lying = new WeakMap<Shape, Map<string, Laid | null>>()
function layDown(s: Shape, matrix: Mat4, which: 'all' | 'slanted' | null): Laid | null {
  if (!which) return null
  const size = sizeOf(matrix)
  const parts = size.map((x) => Number((x / Math.max(...size)).toPrecision(4))) as Vec3
  const key = `${which} ${parts.join(' ')}`
  const known = lying.get(s) ?? new Map<string, Laid | null>()
  lying.set(s, known)
  let found = known.get(key)
  if (found === undefined) {
    const turn = turnOf(s, parts, which)
    const positions = turn && turned(turn, s.positions)
    found = positions && { shape: { ...s, positions, normals: turned(turn, s.normals), box: boxOf(positions) }, back: invert(turn), key }
    known.set(key, found)
  }
  return found
}

function toGeometry(s: Shape, tangents?: Float32Array | null): Geometry {
  return new Geometry({
    position: new Attribute(s.positions, 3),
    normal: new Attribute(s.normals, 3),
    indices: new Attribute(s.indices, 1),
    ...(s.uvs ? { uv: new Attribute(s.uvs, 2) } : {}),
    ...(tangents ? { tangent: new Attribute(tangents, 4) } : {}),
  })
}

function plane(): Geometry {
  return new Geometry({
    position: new Attribute(new Float32Array([-1, 0, -1, -1, 0, 1, 1, 0, 1, 1, 0, -1]), 3),
    normal: new Attribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3),
    uv: new Attribute(new Float32Array([0, 0, 0, 1, 1, 1, 1, 0]), 2),
    indices: new Attribute(new Uint32Array([0, 1, 2, 0, 2, 3]), 1),
  })
}

function setMatrix(it: Mesh | EnvironmentLight | RectLight, m: Mat4): void {
  const t = it.transform as unknown as number[]
  for (let i = 0; i < 16; i++) t[i] = m[i]!
}

