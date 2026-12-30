// The state of the program, and what the buttons do.
import { batch, computed, effect, signal } from '@preact/signals'
import { frame, rayAt, withLens } from '../core/camera.ts'
import { brightnessOf, survey } from '../core/autolight.ts'
import { cleanProject } from '../core/clean.ts'
import { filmAt } from '../core/film.ts'
import { History } from '../core/history.ts'
import { newId } from '../core/id.ts'
import { applyGrade } from '../core/grade.ts'
import { STUDIOS, firstLight } from '../core/light.ts'
import type { LightPicture } from '../core/light.ts'
import { PRESETS } from '../core/materials.ts'
import type { Preset } from '../core/materials.ts'
import { diagonal, emptyBox, multiply, transformBox, union } from '../core/math.ts'
import type { Box } from '../core/math.ts'
import { MISSING, isMissing } from '../core/missing.ts'
import { PERFECT, gradeOf } from '../core/optics.ts'
import type { CameraStyle } from '../core/optics.ts'
import { matchParts } from '../core/parts.ts'
import { pick } from '../core/pick.ts'
import type { Target } from '../core/pick.ts'
import * as edit from '../core/project.ts'
import type { Camera, Label, Light, Material, Part, Project, Vec3 } from '../core/types.ts'
import { ENDING, imagesOf, isProject, noAssets, openProject, saveProject, usedImages, usedShapes } from '../io/file.ts'
import type { Assets, Image } from '../io/file.ts'
import { endingOf, openModel, MODELS } from '../io/open.ts'
import type { Opened } from '../io/open.ts'
import type { Shape } from '../io/shape.ts'
import type { Library, Passing, Stage } from '../view/stage.ts'
import { another, claim, keep, kept, rework } from './keep.ts'

export type Mode = 'materials' | 'light' | 'camera' | 'film'
export type Picked = { kind: 'parts'; ids: string[] } | { kind: 'label'; id: string } | { kind: 'lamp'; id: string } | { kind: 'move'; id: string } | null

const history = new History(edit.newProject(), 200, edit.whereverTheCameraIs)

export const project = signal<Project>(history.current)
export const steps = signal({ undo: false, redo: false })
export const mode = signal<Mode>('materials')
export const picked = signal<Picked>(null)
/** The part under the pointer, in the picture or in the list. */
export const hovered = signal<string | null>(null)
export const trying = signal<Passing['trying']>(null)
/** True while something is dragged that changes the light, so that it is painted coarser and quicker. */
export const quick = signal(false)
/** The film's time in seconds, or null when the film isn't shown. */
export const time = signal<number | null>(null)
export const playing = signal(false)
/** What a click in the picture does next, when it isn't choosing a part. */
export const aim = signal<'lamp' | 'focus' | 'label' | null>(null)
export const busy = signal<string | null>(null)
export const note = signal<{ text: string; bad: boolean; action?: { name: string; run: () => void } } | null>(null)
export const saving = signal(false)
export const library = signal<Material[]>([])
/** Counts up when a picture that belongs to the project has been read. */
export const arrived = signal(0)
export const pointing = signal({ samples: 0, status: 'preparing' as string })

// How one works with the picture. None of it is part of the project

/** What the mouse does in the picture. */
export type Tool = 'select' | 'move' | 'turn' | 'zoom' | 'measure'
export const tool = signal<Tool>('select')
/** The two ends of a measured distance, or the first of them. */
export const measured = signal<Vec3[]>([])
export function useTool(t: Tool): void {
  tool.value = t
  measured.value = []
  aim.value = null
}
export const guides = signal(false)
/** Shows only what will be in the picture. */
export const framed = signal(false)
export const locked = signal(false)

export type Output = 'still' | 'turntable' | 'animation'
export const output = signal<Output>('still')
export function setOutput(o: Output): void {
  output.value = o
  playing.value = false
  time.value = o === 'still' ? null : (time.value ?? 0)
  if (o !== 'animation' && picked.value?.kind === 'move') picked.value = null
  if (o === 'turntable' && project.value.film.turns === 0) change(edit.setFilm(project.value, { turns: 1 }))
}

let assets: Assets = noAssets()
/** The pictures of the materials in the own library. They stay when another project is opened. */
const mine = new Map<string, Image>()
const mineRead = new Map<string, ImageBitmap>()
const bitmaps = new Map<string, ImageBitmap>()
const lightPictures = new Map<string, LightPicture>()
let stage: Stage | null = null
export const theStage = (): Stage | null => stage
export const useStage = (s: Stage | null): void => void (stage = s)

export const shelf: Library = {
  shape: (id) => assets.shapes.get(id),
  image: (id) => bitmaps.get(id) ?? mineRead.get(id),
  lightPicture: (id) => lightPictures.get(id),
  scan: (file) => {
    if (!scans.has(file)) void fetchScan(file)
    return scans.get(file) ?? undefined
  },
  ready: async (p) => void (await Promise.all([fetched(), ...[...usedImages(p)].map((id) => reading.get(assets.images.get(id)!))])),
}

/** The photographed materials. They come from our own address, when somebody first uses them. Null is one that is on its way, or didn't come. */
const scans = new Map<string, ImageBitmap | null>()
const fetching = new Set<Promise<void>>()
export const fetched = async (): Promise<void> => void (await Promise.all(fetching))
function fetchScan(file: string): Promise<void> {
  scans.set(file, null)
  const job = (async () => {
    try {
      const r = await fetch(`${import.meta.env.BASE_URL}scans/${file}.webp`)
      if (!r.ok) throw new Error(`${r.status}`)
      scans.set(file, await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }))
      arrived.value++
    } catch {
      say('The picture of a material could not be loaded. Check your connection, then choose the material again.', true)
      // Asked for again the next time, but not at once
      setTimeout(() => scans.delete(file), 5000)
    }
  })()
  fetching.add(job)
  void job.finally(() => fetching.delete(job))
  return job
}
export const imageOf = (id: string): Image | undefined => assets.images.get(id)
export const shapeOf = (id: string): Shape | undefined => assets.shapes.get(id)

// Changing the project

let changed = 0
/** Counts the steps that change the product, and what it was when the project was last a file. Looking around is no change. */
let edits = 0
let filed = 0
/** What it was when the sample came. */
let atFirst = -1
function show(p: Project): void {
  project.value = p
  steps.value = { undo: history.canUndo, redo: history.canRedo }
  changed++
  soon()
  // What is gone can't be chosen any more
  const it = picked.value
  if (it?.kind === 'parts' && it.ids.some((id) => !p.parts[id])) choose(it.ids.filter((id) => p.parts[id]))
  if (it?.kind === 'label' && !p.labels.some((l) => l.id === it.id)) picked.value = null
  if (it?.kind === 'lamp' && !edit.lightOf(p).lamps.some((l) => l.id === it.id)) picked.value = null
  if (it?.kind === 'move' && !p.film.moves.some((m) => m.id === it.id)) picked.value = null
}

/** One step that can be undone. Steps with the same key, one after the other, count as one. */
export function change(next: Project, key: string | null = null): void {
  history.push(next, key)
  edits++
  show(history.current)
}

/** Moving the camera isn't a step. */
export function look(next: Project): void {
  history.replace(next)
  project.value = next
  changed++
  soon()
}

export const rest = (): void => history.rest()

function travel(to: Project): void {
  edits++
  show(to)
}
export const undo = (): void => void (history.canUndo && travel(history.undo()))
export const redo = (): void => void (history.canRedo && travel(history.redo()))

export function say(text: string, bad = false, action?: { name: string; run: () => void }): void {
  const n = { text, bad, ...(action ? { action } : {}) }
  note.value = n
  setTimeout(
    () => {
      if (note.value === n) note.value = null
    },
    bad ? 12000 : action ? 9000 : 5000,
  )
}

/** iPhones sometimes promise a file and then don't hand it over, and the browser's own words for that help nobody. */
const LATE = "The browser didn't get the file. Choose it once more."
const reason = (e: unknown): string => (e instanceof DOMException && /^Not(Found|Readable)Error$/.test(e.name) ? LATE : e instanceof Error ? e.message : String(e))
export function sayWhy(e: unknown, before = ''): void {
  if (!isMissing(e)) return say(before + reason(e), true)
  // This takes the place of what stood there, and that can have been the warning
  say(warned ? `${MISSING} ${NOT_KEPT}` : MISSING, true, { name: 'Load again', run: () => void loadAgain() })
}

/** What is going on. Two files can be opened at once. */
const jobs: string[] = []
async function working<T>(what: string, job: () => Promise<T>): Promise<T | undefined> {
  jobs.push(what)
  busy.value = what
  try {
    return await job()
  } catch (e) {
    sayWhy(e)
    return undefined
  } finally {
    jobs.splice(jobs.indexOf(what), 1)
    busy.value = jobs.at(-1) ?? null
  }
}

// What is chosen

export const chosenParts = computed<string[]>(() => (picked.value?.kind === 'parts' ? picked.value.ids : []))
export const chosenSet = computed(() => new Set(chosenParts.value))
export const chosenMaterial = computed<Material | undefined>(() => (chosenParts.value[0] ? edit.materialOf(project.value, chosenParts.value[0]) : undefined))
export const currentLook = computed(() => edit.lookOf(project.value))
export const currentLight = computed(() => edit.lightOf(project.value))
export const hiddenParts = computed(() => new Set(currentLook.value.hidden))
export const aspect = computed(() => project.value.picture.width / project.value.picture.height)

export function choose(ids: string[], more = false): void {
  if (more && picked.value?.kind === 'parts') {
    const have = new Set(picked.value.ids)
    for (const id of ids) {
      if (have.has(id)) have.delete(id)
      else have.add(id)
    }
    picked.value = have.size > 0 ? { kind: 'parts', ids: [...have] } : null
  } else picked.value = ids.length > 0 ? { kind: 'parts', ids } : null
}

export function setMode(m: Mode): void {
  mode.value = m
  aim.value = m === 'light' && picked.value?.kind === 'lamp' ? 'lamp' : null
  if (m !== 'film') {
    playing.value = false
    time.value = null
  } else if (output.value !== 'still') time.value ??= 0
  measured.value = []
  if (tool.value === 'measure') tool.value = 'select'
  const k = picked.value?.kind
  if (k === 'lamp' && m !== 'light') picked.value = null
  if (k === 'move' && m !== 'film') picked.value = null
}

// Where things are

export function boxOf(part: Part): Box | null {
  const s = assets.shapes.get(part.shape)
  return s ? transformBox(part.matrix, s.box) : null
}
/** The boxes of the parts that can be seen, for a project as it was when a longer job began. */
export function boxesOf(p: Project): Map<string, Box> {
  const { hidden } = edit.lookOf(p)
  const out = new Map<string, Box>()
  for (const part of Object.values(p.parts)) {
    const box = hidden.includes(part.id) ? null : boxOf(part)
    if (box) out.set(part.id, box)
  }
  return out
}
export const boxes = computed<Map<string, Box>>(() => boxesOf(project.value))
export const bounds = computed<Box>(() => [...boxes.value.values()].reduce(union, emptyBox()))

/** What can be clicked, where it stands in the picture now. In the film that isn't where it stands in the product. */
export function targets({ project: p, passing }: { project: Project; passing: Passing } = shown.value): Target[] {
  return [...boxesOf(p).keys()].flatMap((id) => {
    const part = p.parts[id]!
    const s = assets.shapes.get(part.shape)
    const moved = passing.moved?.get(id)
    return s ? [{ id, matrix: moved ? multiply(moved, part.matrix) : part.matrix, box: s.box, positions: s.positions, normals: s.normals, indices: s.indices }] : []
  })
}

/** The project as the picture shows it: at the film's time, when the film is open. */
export const shown = computed<{ project: Project; passing: Passing }>(() => {
  void arrived.value
  const p = project.value
  const passing: Passing = { trying: trying.value ?? null, quick: quick.value }
  if (time.value === null) return { project: p, passing }
  const now = filmAt(p.camera, p.film, time.value, boxes.value, aspect.value)
  return { project: { ...p, camera: now.camera }, passing: { ...passing, ...now.passing } }
})

/** Says so when the camera is locked. */
export function mayMove(): boolean {
  if (locked.value) say('The camera is locked', false, { name: 'Unlock', run: () => (locked.value = false) })
  return !locked.value
}

export type HowItSees = 'perspective' | 'upright' | 'parallel'
export const howItSees = (c: Camera): HowItSees => (c.parallel ? 'parallel' : c.upright ? 'upright' : 'perspective')
export function setSeeing(how: HowItSees): void {
  const { parallel: _, upright: __, ...camera } = project.value.camera
  change({ ...project.value, camera: how === 'perspective' ? camera : { ...camera, [how]: true } })
}

/** What the row under the picture shows while one works with the camera. */
export const cameraRow = signal<'views' | 'lenses'>('views')

/** Another camera from the same side, sharp where the product is nearest in the middle of the picture. */
export function useCamera(x: CameraStyle): void {
  if (!mayMove()) return
  const p = project.value
  change({ ...p, camera: withStyle(p.camera, x), grade: gradeOf(x) })
}
export function withStyle(from: Camera, x: CameraStyle): Camera {
  const { parallel: _, optics: __, ...plain } = from
  const c = withLens(plain, x.lens ?? plain.lens, true)
  if (x.id === 'perfect') return { ...c, fstop: 0 }
  const seen = pick(rayAt(c, 0.5, 0.5, aspect.value), targets())
  return { ...c, fstop: x.fstop ?? c.fstop, focus: c.focus ?? seen?.point ?? null, optics: { ...PERFECT, ...x.optics } }
}

export function frameAll(): void {
  if (!mayMove()) return
  const p = project.value
  look({ ...p, camera: { ...frame(p.camera, bounds.value, aspect.value), focus: p.camera.focus } })
}

// Files

/** Ends for each picture when it has been read, or can't be. What is saved waits for the pictures that it uses. */
const reading = new WeakMap<Image, Promise<unknown>>()
/** One after the other. Gives the reason when a file of the program was missing for one of them. */
async function readImages(list: Iterable<Image>): Promise<unknown> {
  let last: Promise<unknown> = Promise.resolve()
  for (const i of list) {
    last = last.then(async (missing) => (await readImage(i)) ?? missing)
    reading.set(i, last)
  }
  const missing = await last
  arrived.value++
  // A picture after it can be broken, and that was said in the same place
  if (missing) sayWhy(missing)
  return missing
}

async function readImage(i: Image): Promise<unknown> {
  if (bitmaps.has(i.id) || lightPictures.has(i.id)) return
  try {
    const light = /\.(hdr|exr)$/i.test(i.name) ? await readLight(i) : null
    const bitmap = light ? null : await readPicture(i)
    // Another project can be open by now, with another picture of the same number
    if ((assets.images.get(i.id) ?? i) !== i) return
    if (light) lightPictures.set(i.id, light)
    if (bitmap) {
      bitmaps.set(i.id, bitmap)
      // A JPEG or PNG can light the product too, if only weakly
      if (project.value.lights.some((l) => l.image === i.id)) lightPictures.set(i.id, fromBitmap(bitmap))
    }
  } catch (e) {
    sayWhy(e, `${i.name} could not be read: `)
    if (isMissing(e)) return e
  }
}

async function readPicture(i: Image): Promise<ImageBitmap> {
  const blob = new Blob([i.bytes.slice()], { type: i.type })
  // The numbers of a picture that belongs to a model are used as they are, without a colour profile
  if (!/svg/.test(i.type)) return createImageBitmap(blob, i.id.startsWith('skin') ? { colorSpaceConversion: 'none', premultiplyAlpha: 'none' } : {})
  // A vector logo is drawn large, so that it stays sharp in print
  const url = URL.createObjectURL(blob)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const w = img.naturalWidth || 1000
    const h = img.naturalHeight || 1000
    const k = 2048 / Math.max(w, h)
    const c = new OffscreenCanvas(Math.round(w * k), Math.round(h * k))
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    return c.transferToImageBitmap()
  } finally {
    URL.revokeObjectURL(url)
  }
}

function fromBitmap(b: ImageBitmap): LightPicture {
  const w = Math.min(1024, b.width)
  const h = Math.round(w / 2)
  const c = new OffscreenCanvas(w, h)
  const g = c.getContext('2d')!
  g.drawImage(b, 0, 0, w, h)
  const px = g.getImageData(0, 0, w, h).data
  const data = new Float32Array(w * h * 4)
  for (let i = 0; i < px.length; i++) data[i] = (px[i]! / 255) ** 2.2
  return { width: w, height: h, data }
}

async function readLight(i: Image): Promise<LightPicture> {
  const { FloatType } = await import('three')
  const buffer = i.bytes.slice().buffer
  const loader = /\.exr$/i.test(i.name) ? new (await import('three/examples/jsm/loaders/EXRLoader.js')).EXRLoader() : new (await import('three/examples/jsm/loaders/HDRLoader.js')).HDRLoader()
  loader.setDataType(FloatType)
  const read = loader.parse(buffer) as { width: number; height: number; data: Float32Array }
  // EXR files are read from the bottom row up
  if (!/\.exr$/i.test(i.name)) return { width: read.width, height: read.height, data: read.data }
  const data = new Float32Array(read.data.length)
  const row = read.width * 4
  for (let y = 0; y < read.height; y++) data.set(read.data.subarray(y * row, (y + 1) * row), (read.height - 1 - y) * row)
  return { width: read.width, height: read.height, data }
}

/** Each project that somebody asks for has a number. The highest one that has come is open, also when an earlier one takes longer. */
let wanted = 0
let current = 0
/** Tells whether the project is still the one that was open when this was called. What is read slowly was meant for that one. */
function here(): () => boolean {
  const which = current
  return () => which === current
}
const notHere = (files: File[]): string => `${files.map((f) => f.name).join(', ')} ${files.length === 1 ? 'was' : 'were'} not opened, because another project is open now.`

export async function addImage(file: File): Promise<string> {
  const still = here()
  const image: Image = { id: newId('i'), name: file.name, type: file.type || 'application/octet-stream', bytes: new Uint8Array(await file.arrayBuffer()) }
  const missing = await readImages([image])
  if (!still()) throw new Error(notHere([file]))
  if (!bitmaps.has(image.id) && !lightPictures.has(image.id)) throw missing ?? new Error(`${file.name} is not a picture that a browser can read.`)
  assets.images.set(image.id, image)
  return image.id
}

function take(opened: Partial<Opened>): void {
  for (const s of opened.shapes ?? []) assets.shapes.set(s.id, s)
  for (const i of opened.images ?? []) assets.images.set(i.id, i)
  if (opened.images?.length) void readImages(opened.images)
}

const PICTURES = ['png', 'jpg', 'jpeg', 'webp', 'svg', 'avif', 'gif']
const LIGHTS = ['hdr', 'exr']

/** Takes whatever is dropped on the window or chosen in the dialog. */
export async function openFiles(files: File[]): Promise<void> {
  const own = files.find((f) => isProject(f.name))
  if (own) return openOwn(own)
  const models = files.filter((f) => MODELS.includes(endingOf(f.name)))
  const beside = new Map(files.map((f) => [f.name.toLowerCase(), f]))
  if (models.length > 0) {
    let wrong: typeof note.value = null
    const still = here()
    for (const [i, file] of models.entries()) {
      const known = sample.value ? undefined : project.value.files.find((f) => f.name === file.name)
      const before = note.value
      if (!(known ? await updateModel(known.id, file, beside) : await addModel(file, beside))) {
        // When a part of the program is missing, that is what has to be said
        const said = note.value !== before && note.value?.bad && note.value.action
        if (!still() && !said) say(notHere(models.slice(i)), true)
        return
      }
      if (note.value !== before && note.value?.bad && !wrong?.action) wrong = note.value
    }
    // The next file opened well, and said so in the same place
    if (wrong && wrong !== note.value) wrong.action ? sayWhy(new Error(MISSING)) : say(wrong.text, true)
    return
  }
  const light = files.find((f) => LIGHTS.includes(endingOf(f.name)))
  if (light) return openLight(light)
  const picture = files.find((f) => PICTURES.includes(endingOf(f.name)))
  if (picture) return void (await working(`Reading ${picture.name}`, () => startLabel(picture)))
  if (files.length > 0) say(`Materialism can't open ${files[0]!.name}. It opens ${MODELS.map((m) => m.toUpperCase()).join(', ')}, pictures for labels, and HDR or EXR for light.`, true)
}

/** The lights that came with a project or a first model, and that nobody chose. Every change of a light makes another one of it. */
const given = new WeakSet<Light>([edit.lightOf(project.value)])

/** Says no when the project was not left for it, or when somebody has opened another one. Then the next file has to stay away too. */
async function addModel(file: File, beside: Map<string, File>): Promise<boolean> {
  const still = here()
  if (sample.value && !(await mayLeave())) return false
  // While that was asked or saved, another project may have come
  if (!still() && !sample.value) return false
  const late = watch()
  const opened = await working(`Opening ${file.name}`, () => openModel(file, { beside }))
  // By now somebody may have changed the sample, or what the browser had kept has come back
  if (opened && sample.value && late() && !(await mayLeave())) return false
  if (!still() && !sample.value) return false
  if (!opened) return true
  await working(`Opening ${file.name}`, async () => {
    const first = Object.keys(project.value.parts).length === 0 || sample.value
    // Somebody may have hung lamps before there was a product, or opened a project that has only a light
    const untouched = sample.value || given.has(edit.lightOf(project.value))
    if (sample.value) reset(edit.newProject(), noAssets())
    const before = history.canUndo
    take(opened)
    const step = first ? 'a first model' : null
    change(edit.addFile(project.value, opened.file, opened.parts, opened.tree, opened.materials), step)
    sample.value = false
    if (first) {
      frameAll()
      let p = project.value
      if (untouched) {
        const [w, h] = [60, 60 / aspect.value]
        const seen = survey(p.camera, targets({ project: p, passing: {} }), (part) => edit.materialOf(p, part), w, h, 3)
        p = edit.useLight(p, firstLight(brightnessOf(seen) ?? 0))
        given.add(edit.lightOf(p))
      }
      // There is nothing to take back in front of a first model, unless somebody has removed the one before
      // As a new object, because the step has to know the camera too
      before ? history.push({ ...p }, step) : history.reset(p)
      rest()
      show(history.current)
      greeting.value = {}
    }
    say(`${file.name}: ${opened.parts.length} ${opened.parts.length === 1 ? 'part' : 'parts'}`)
  })
  return true
}

/** The files that were chosen for an update: the model, and what belongs to it. */
export async function updateWith(id: string, files: File[]): Promise<void> {
  const model = files.find((f) => MODELS.includes(endingOf(f.name)))
  if (!model) return say(`Materialism can't open ${files[0]?.name ?? 'this'} as a 3D model.`, true)
  await updateModel(id, model, new Map(files.map((f) => [f.name.toLowerCase(), f])))
}

/** Puts a newer version of a file in place of the old one, and keeps the materials. Says no when somebody has opened another project. */
export async function updateModel(id: string, file: File, beside = new Map<string, File>()): Promise<boolean> {
  const still = here()
  await working(`Updating ${file.name}`, async () => {
    const opened = await openModel(file, { beside })
    if (!still()) return say(notHere([file]), true)
    // What somebody changed while the file was being read has to stay
    const p = project.value
    if (!p.files.some((f) => f.id === id)) return say(`${file.name} was not updated, because it is not in this project any more.`, true)
    const old = Object.values(p.parts).filter((part) => part.file === id)
    const incoming = opened.parts.map((part) => {
      const s = opened.shapes.find((x) => x.id === part.shape)!
      return { name: part.name, path: part.path, box: transformBox(part.matrix, s.box), triangles: s.indices.length / 3 }
    })
    const known = old.map((part) => {
      const s = assets.shapes.get(part.shape)!
      return { id: part.id, name: part.name, path: part.path, box: transformBox(part.matrix, s.box), triangles: s.indices.length / 3 }
    })
    const match = matchParts(known, incoming)
    take(opened)
    change(edit.updateFile(p, id, opened.parts, opened.tree, match, opened.materials))
    const fresh = match.ids.filter((x) => x === null).length
    const kept = match.ids.length - fresh
    const news = [`${kept} ${kept === 1 ? 'part keeps its' : 'parts keep their'} material`, ...(fresh ? [`${fresh} new`] : []), ...(match.gone.length ? [`${match.gone.length} gone`] : []), ...(match.renamed.length ? [`${match.renamed.length} renamed`] : [])]
    say(`${file.name}: ${news.join(', ')}`, false, { name: 'Undo', run: undo })
    picked.value = null
  })
  return still()
}

/** What a person can do at once with a file of their own that was just opened. Null when there is nothing left to say. */
export const greeting = signal<{ lit?: boolean } | null>(null)
/** The parts whose material is still our guess. */
export const guesses = computed(() => edit.guessed(project.value))
export function likeTheFile(): void {
  const p = project.value
  const next = edit.asInFile(p, guesses.value)
  if (next === p) return
  change(next)
  say("The parts have the file's colours", false, { name: 'Undo', run: undo })
}

/** Whether the sample is open. The first file of one's own takes its place. */
export const sample = signal(false)
/** A finished picture of the sample, over the real one until that is as clean. It goes at once when anything changes. */
export const poster = signal<'loading' | 'on' | 'fading' | 'off'>('off')

let resets = 0
function reset(p: Project, a: Assets): void {
  resets++
  // All at once: nothing may see the old project with the new shapes
  batch(() => {
    assets = a
    bitmaps.clear()
    lightPictures.clear()
    picked.value = null
    hovered.value = null
    trying.value = null
    time.value = null
    playing.value = false
    mode.value = 'materials'
    aim.value = null
    waitingLabel.value = null
    plain.value = null
    greeting.value = null
    measured.value = []
    locked.value = false
    output.value = 'still'
    history.reset(p)
    show(p)
  })
  void readImages(a.images.values())
}

/** The sample or the new project as it came, before anybody did something. */
let came: Project | null = project.value
/** What a person can make without a product: all but the parts, what belongs to them, what is chosen and where the camera is. */
const withoutProduct = (p: Project): object => ({ ...p, files: 0, parts: 0, tree: 0, materials: 0, labels: 0, looks: p.looks.map((l) => l.name), look: 0, light: 0, shot: 0, camera: { ...p.camera, position: 0, target: 0, focus: 0 } })
/** Nobody has made anything yet. */
const isUntouched = (p = project.value): boolean => Object.keys(p.parts).length === 0 && !!came && edit.sameValue(withoutProduct(p), withoutProduct(came))

/** Asks before another project takes the place of one that is only in this browser. */
export const leaving = signal<((answer: 'save' | 'drop' | 'stay') => void) | null>(null)
let asked: Promise<unknown> = Promise.resolve()
/**
 * One question at a time. The next one waits until the project of the one before is there, as then there may be nothing to
 * ask. With `begun` nobody has asked for the other project, so it doesn't come any more when something was done since then.
 */
function mayLeave(begun?: () => boolean): Promise<boolean> {
  const answer = asked.then(() => !begun?.() && ask())
  asked = answer.catch(() => {}).then(() => new Promise((next) => setTimeout(next)))
  return answer
}
/** The pictures that are being made still need the shapes of the project. */
function making(): boolean {
  if (saving.value) say('Wait for the picture that is being made, or stop it. Then you can open something else.', true)
  return saving.value
}
async function ask(): Promise<boolean> {
  if (making()) return false
  if (edits === filed || isUntouched()) return true
  const answer = await new Promise<'save' | 'drop' | 'stay'>((done) => (leaving.value = done))
  leaving.value = null
  if (answer === 'stay') return false
  if (answer === 'save') await download()
  // While it was being saved, somebody may have begun a picture or changed something
  return !making() && (answer === 'drop' || edits === filed)
}

export async function openOwn(file: File): Promise<void> {
  const turn = ++wanted
  if (!(await mayLeave())) return
  const late = watch()
  const opened = await working(`Opening ${file.name}`, async () => openProject(new Uint8Array(await file.arrayBuffer())))
  // By now somebody may have made something, or what the browser had kept has come back
  if (!opened || (turn > current && late() && !(await mayLeave()))) return
  if (turn < current) return say(notHere([file]), true)
  current = turn
  sample.value = false
  came = null
  reset(opened.project, opened.assets)
  filed = edits
}

export async function startNew(): Promise<void> {
  const turn = ++wanted
  if (!(await mayLeave())) return
  current = turn
  sample.value = false
  const p = edit.newProject()
  given.add(edit.lightOf(p))
  came = p
  reset(p, noAssets())
  filed = edits
}

/**
 * Tells whether somebody has opened or changed something since this was called, or is making a picture, which still needs the
 * shapes. Moving the camera doesn't count.
 */
function watch(): () => boolean {
  const [mark, which] = [edits, resets]
  return () => edits !== mark || resets !== which || saving.value
}

export async function openSample(begun?: () => boolean): Promise<void> {
  const turn = begun ? 0 : ++wanted
  if (!(await mayLeave(begun))) return
  // Over nothing it can be there at once. Over another project it has to wait until that one is gone
  if (Object.keys(project.value.parts).length === 0) poster.value = 'loading'
  const late = watch()
  const done = await working('Opening the sample', async () => {
    const read = async (): ReturnType<typeof openProject> => {
      // The sample is a file of the program too
      const bytes = await fetch(new URL('samples/radio.materialism', document.baseURI)).then((answer) => (answer.ok ? answer.arrayBuffer() : null)).catch(() => null)
      if (!bytes) throw new Error(MISSING)
      return openProject(new Uint8Array(bytes))
    }
    // With a slow connection somebody may have something of their own by now. Then nobody misses the sample
    const found = await read().catch((e) => {
      if (late()) return null
      throw e
    })
    if (!found || late()) return false
    const { project: p, assets: a } = found
    came = p
    // The one that comes by itself is no other project: nothing was open before
    if (!begun) current = turn
    reset(p, a)
    filed = atFirst = edits
    sample.value = true
    poster.value = 'loading'
    return true
  })
  if (!done) return void (poster.value = 'off')
  const opened = project.value
  // For a moment the count of samples is still that of the picture before
  requestAnimationFrame(() => requestAnimationFrame(() => poster.value === 'loading' && (poster.value = 'on')))
  const stop = effect(() => {
    if (!sample.value || project.value !== opened || trying.value || time.value !== null) poster.value = 'off'
    if (poster.value === 'off') queueMicrotask(() => stop())
  })
}

export async function download(): Promise<void> {
  await working('Saving', async () => {
    // What a person changes while the file is being written isn't in it
    const [p, mark, which] = [project.value, edits, resets]
    const bytes = await saveProject(p, assets)
    // It is a zip, but when Safari is told so, an iPhone adds .zip to the name
    give(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/octet-stream' }), `${p.name}${ENDING}`)
    // Another project may be there by now
    if (which !== resets) return
    filed = mark
    changed++
    soon()
  })
}

export function give(blob: Blob, name: string): void {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name.replace(/[\\/:*?"<>|]/g, '-')
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}

// The browser keeps the project, so that closing the tab loses nothing

let tab = ''
let claimed = false
let nowKnown = (): void => {}
/** Comes when it is known which project this tab has. */
const known = new Promise<void>((done) => (nowKnown = done))
let timer: ReturnType<typeof setTimeout> | undefined
let written = 0
let writing: Promise<void> | null = null
function soon(): void {
  clearTimeout(timer)
  timer = setTimeout(() => void keepNow(), 600)
}
/** What a person made since the browser last kept it. */
const unkept = (): boolean => changed !== written && edits !== filed

const NOT_KEPT = "This browser can't keep your project. Save it to a file before you close the page."
let warned = false
/** Once is enough, as long as it goes on. Saving to a file still works. */
function cannotKeep(): void {
  // What stands there can be the reason why somebody wants to load the page again
  const now = note.value?.bad && note.value.action ? note.value : null
  if (!warned) say(now ? `${now.text.replace(` ${NOT_KEPT}`, '')} ${NOT_KEPT}` : NOT_KEPT, true, now?.action)
  warned = true
}
/** It could be kept after all. What else was said stays. */
function canKeep(): void {
  warned = false
  const now = note.value
  if (!now?.text.endsWith(NOT_KEPT)) return
  const rest = now.text.slice(0, -NOT_KEPT.length).trim()
  if (rest) say(rest, true, now.action)
  else note.value = null
}

/** With `leaving` it doesn't wait for anything, because the page can be gone a moment later. */
async function keepNow(leaving = false): Promise<void> {
  clearTimeout(timer)
  if (writing && !leaving) await writing
  // The sample as it comes doesn't have to be kept, but it takes the place of what this tab has kept before
  const asItCame = sample.value && edits === atFirst
  if (changed === written || (asItCame && written === 0)) return
  // Not before it is known which project this tab has. begin() asks again then
  if (!claimed) return
  if (!tab) return cannotKeep()
  const mark = changed
  const p = project.value
  const fresh = asItCame || isUntouched(p)
  const large = new Map<string, unknown>()
  if (!fresh) for (const id of usedShapes(p)) if (assets.shapes.has(id)) large.set(`shape ${id}`, assets.shapes.get(id))
  if (!fresh) for (const id of usedImages(p)) if (assets.images.has(id)) large.set(`image ${id}`, assets.images.get(id))
  writing = keep({ id: tab, project: p, filed: edits === filed, sample: sample.value, fresh }, large).then(
    () => {
      written = Math.max(written, mark)
      // A later one can have failed in the meantime
      if (mark === changed) canKeep()
    },
    // A full disk or a private window
    cannotKeep,
  )
  await writing
  writing = null
}

/** Loads the page again, but not before the browser has what a person made. If it can't keep that, they have to save it to a file first. */
export async function loadAgain(): Promise<void> {
  warned = false
  // A picture that is being made already is given up with the page, but not one that somebody begins while they are waiting
  let givenUp = saving.value
  const stop = saving.subscribe((now) => void (givenUp &&= now))
  await working('Loading the page again', async () => {
    // It can take a moment until it is known where to keep it. If that doesn't come at all, it can't be kept
    if (changed !== written) await Promise.race([known, new Promise((r) => setTimeout(r, 10000))])
    // Somebody can change something while it is being written
    for (let mark = -1; mark !== changed && !warned; ) {
      mark = changed
      await keepNow()
    }
    if (unkept()) cannotKeep()
  })
  stop()
  if (unkept()) return
  if (saving.value && !givenUp) return say('Wait for the picture that is being made, or stop it. Then load the page again.', true, { name: 'Load again', run: () => void loadAgain() })
  location.reload()
}

/** False until it is known what to begin with. */
export const ready = signal(false)

export async function start(): Promise<void> {
  void readLibrary()
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) void keepNow(true)
    else void readLibrary()
  })
  window.addEventListener('beforeunload', (e) => {
    if (!unkept()) return
    void keepNow(true)
    e.preventDefault()
  })
  await begin()
  ready.value = true
}

async function begin(): Promise<void> {
  const late = watch()
  try {
    const { id, last } = await claim()
    // Somebody was quicker and has something else already. Then what was kept stays as it is, for another tab
    tab = last && late() ? await another() : id
    if (last && !late()) {
      const a = noAssets()
      for (const name of last.large) {
        const [kind, key] = name.split(' ') as [string, string]
        if (kind === 'shape') a.shapes.set(key, last.get<Shape>(name)!)
        else a.images.set(key, last.get<Image>(name)!)
      }
      const p = cleanProject(last.project, (x) => !!a.shapes.get(x), (x) => !!a.images.get(x))
      // Somebody may have set up the light before there was a product. An older version didn't say so, and then only a product counts
      if (!(last.fresh ?? Object.keys(p.parts).length === 0)) {
        came = null
        atFirst = -1
        reset(p, a)
        filed = last.filed ? edits : -1
        written = changed
        sample.value = last.sample
        return
      }
    }
  } catch {
    // Nothing can be kept here, or it can't be read any more: begin with the sample, and say so at the first change
  } finally {
    claimed = true
    nowKnown()
    soon()
  }
  if (!late()) await openSample(late)
}

// Materials

export const allPresets = computed<Preset[]>(() => [...library.value.map((m) => ({ ...m, family: 'Mine' })), ...PRESETS])

export function give_(p: Preset, parts: string[]): void {
  if (parts.length === 0) return
  // A material from the library brings its pictures along into the project
  for (const id of imagesOf(p as Material)) {
    const image = mine.get(id)
    if (image && !assets.images.has(id)) take({ images: [image] })
  }
  change(edit.assignPreset(project.value, parts, p))
}

async function showLibrary(all: Material[], images: Image[]): Promise<void> {
  for (const i of images) {
    if (mineRead.has(i.id)) continue
    mine.set(i.id, i)
    await readPicture(i).then((b) => mineRead.set(i.id, b), () => undefined)
  }
  // What was kept before a setting existed gets it now, and keeps its look
  library.value = all.map(edit.cleanMaterial)
}

async function readLibrary(): Promise<void> {
  const all = await kept<Material[]>('library').catch(() => undefined)
  if (all && all.length + library.value.length > 0) await showLibrary(all, (await kept<Image[]>('library pictures').catch(() => undefined)) ?? [])
}

/** Another tab may have put something into it too, so what is there now is changed, and not what this tab knows of. */
async function changeLibrary(what: (all: Material[]) => Material[], images: Image[] = []): Promise<void> {
  try {
    const all = await rework<Material[]>('library', (old) => what(old ?? library.value))
    const used = new Set(all.flatMap(imagesOf))
    const pictures = await rework<Image[]>('library pictures', (old) => [...new Map([...(old ?? []), ...images].map((i) => [i.id, i])).values()].filter((i) => used.has(i.id)))
    await showLibrary(all, pictures)
  } catch {
    await showLibrary(what(library.value), images)
    say('This browser could not keep the material. Save the project to keep it.', true)
  }
}

export async function keepMaterial(m: Material): Promise<void> {
  const images = imagesOf(m).flatMap((id) => assets.images.get(id) ?? [])
  let name = m.name
  await changeLibrary((all) => {
    name = edit.nextName(m.name, all.map((x) => x.name))
    return [{ ...m, id: newId('mine'), name }, ...all]
  }, images)
  if (!note.value?.bad) say(`${name} is in your library`)
}

export function forgetMaterial(id: string): void {
  void changeLibrary((all) => all.filter((m) => m.id !== id))
}

// Labels

/** The label that the next click puts somewhere: a new picture, or one that is there already and moves. */
export const waitingLabel = signal<{ image: string } | { label: string } | null>(null)

// Something else can happen before that click, such as another studio or a deleted label
effect(() => {
  const w = waitingLabel.value
  if (w && 'label' in w && !project.value.labels.some((l) => l.id === w.label)) waitingLabel.value = null
  if (aim.value === 'label' && !waitingLabel.value) aim.value = null
  if (aim.value === 'lamp' && picked.value?.kind !== 'lamp') aim.value = null
})

export async function startLabel(file: File): Promise<void> {
  const image = await addImage(file)
  waitingLabel.value = { image }
  aim.value = 'label'
  mode.value = 'materials'
  say('Click the place on the product where it belongs')
}

export function placeLabel(part: string, at: Vec3, normal: Vec3): void {
  const w = waitingLabel.value
  waitingLabel.value = null
  aim.value = null
  if (!w) return
  if ('label' in w) return change(edit.changeLabel(project.value, w.label, { part, at, normal }))
  const bitmap = bitmaps.get(w.image)
  const on = project.value.parts[part]
  const shape = on && assets.shapes.get(on.shape)
  if (!bitmap || !shape) return
  const label: Label = {
    id: newId('l'),
    name: assets.images.get(w.image)!.name.replace(/\.[^.]+$/, ''),
    part,
    image: w.image,
    at,
    normal,
    angle: 0,
    width: Math.max(2, Math.round(diagonal(transformBox(on.matrix, shape.box)) * 0.16 * 10) / 10),
    ratio: bitmap.width / bitmap.height,
    metal: 0,
    rough: 0.4,
    coat: 0,
    tint: null,
    glow: 0,
  }
  change(edit.addLabel(project.value, label))
  picked.value = { kind: 'label', id: label.id }
}

// Light

export async function lightFrom(file: File): Promise<void> {
  const image = await addImage(file)
  const bitmap = bitmaps.get(image)
  if (bitmap && !lightPictures.has(image)) lightPictures.set(image, fromBitmap(bitmap))
  // Paper would stand in front of everything behind the product, and a light picture shines from all sides
  const backdrop = currentLight.value.backdrop === 'sweep' ? 'color' : currentLight.value.backdrop
  change(edit.changeLight(project.value, { image, imageName: file.name, brightness: 1, ambient: 0, lamps: [], backdrop, near: undefined, name: file.name.replace(/\.[^.]+$/, '') }))
  mode.value = 'light'
  arrived.value++
}

export async function openLight(file: File): Promise<void> {
  await working(`Reading ${file.name}`, () => lightFrom(file))
}

export function useStudio(id: string): void {
  const s = STUDIOS.find((x) => x.id === id)
  if (s) takeLight(s.make())
}
export function takeLight(light: Light): void {
  change(edit.useLight(project.value, { ...light, id: newId('light') }))
  picked.value = null
}

// Shots

/** The picture as it is now, small, and without what lies around it. The canvas itself is empty again as soon as it has been shown. */
async function smallPicture(width: number, behind: string | null): Promise<HTMLCanvasElement | undefined> {
  // A picture that is being made has the renderer to itself
  if (!stage || saving.value) return undefined
  try {
    const { x, y } = stage.spread
    const image = await createImageBitmap(await stage.engine.display.toBlob(stage.loop.final))
    const [w, h] = [image.width / x, image.height / y]
    const c = document.createElement('canvas')
    c.width = width
    c.height = Math.round(width / (w / h))
    const g = c.getContext('2d', { willReadFrequently: true })!
    if (behind) {
      g.fillStyle = behind
      g.fillRect(0, 0, c.width, c.height)
    }
    g.imageSmoothingQuality = 'high'
    g.drawImage(image, (image.width - w) / 2, (image.height - h) / 2, w, h, 0, 0, c.width, c.height)
    image.close()
    return c
  } catch {
    // There is no picture yet
    return undefined
  }
}

async function thumbnail(): Promise<string | undefined> {
  const light = currentLight.value
  const c = await smallPicture(168, light.backdrop === 'color' ? light.backdropColor : '#222222')
  if (!c) return undefined
  const g = c.getContext('2d')!
  const px = g.getImageData(0, 0, c.width, c.height)
  applyGrade(px.data, c.width, c.height, project.value.grade)
  g.putImageData(px, 0, 0)
  return c.toDataURL('image/jpeg', 0.8)
}

/** The picture before contrast, warmth and the rest, small: for the styles and the curve of its brightness. */
export const plain = signal<{ url: string; px: ImageData } | null>(null)
export async function readPlain(): Promise<void> {
  const light = currentLight.value
  const c = await smallPicture(256, light.backdrop === 'color' ? light.backdropColor : null)
  // What nothing stands on has no brightness, and a WebP picture can say so
  if (c) plain.value = { url: c.toDataURL('image/webp', 0.85), px: c.getContext('2d')!.getImageData(0, 0, c.width, c.height) }
}

const withThumb = (p: Project, id: string, thumb: string | undefined): Project => (thumb ? { ...p, shots: p.shots.map((s) => (s.id === id ? { ...s, thumb } : s)) } : p)
const NO_VIEW = 'The view was not kept, because another project is open now.'
export async function addShot(): Promise<void> {
  const still = here()
  const thumb = await thumbnail()
  if (!still()) return say(NO_VIEW, true)
  const p = edit.addShot(project.value)
  change(withThumb(p, p.shot!, thumb))
}
export async function updateShot(id: string): Promise<void> {
  const still = here()
  const thumb = await thumbnail()
  if (!still()) return say(NO_VIEW, true)
  change(withThumb(edit.updateShot(project.value, id), id, thumb))
}
export function openShot(id: string): void {
  if (!mayMove()) return
  change(edit.openShot(project.value, id))
}

export type { Part }
