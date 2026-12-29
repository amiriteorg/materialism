// Finished pictures and films.
import { signal } from '@preact/signals'
import { zip } from 'three/examples/jsm/libs/fflate.module.js'
import { around } from '../core/around.ts'
import type { Around } from '../core/around.ts'
import { filmAt, frameCount } from '../core/film.ts'
import { gradeColor } from '../core/grade.ts'
import * as edit from '../core/project.ts'
import type { Picture, Project } from '../core/types.ts'
import { writeMp4 } from '../io/mp4.ts'
import type { Sample } from '../io/mp4.ts'
import { withDpi } from '../io/png.ts'
import { turningPage } from '../io/turning.ts'
import * as s from './store.ts'

export interface Job {
  title: string
  done: number
  /** Seconds that are left, once that can be told. */
  left: number | null
  preview: string | null
  cancel: () => void
}
export const job = signal<Job | null>(null)

export type Quality = 'draft' | 'good' | 'best'
export const QUALITY: Record<Quality, { name: string; samples: number; film: number }> = {
  draft: { name: 'Draft', samples: 64, film: 24 },
  good: { name: 'Good', samples: 160, film: 64 },
  best: { name: 'Best', samples: 800, film: 160 },
}

/** A draft shows quickly what will be there. Where there is no noise filter, some grain in it is better than minutes of waiting. */
export const more = (quality: Quality): { more?: number } => (quality === 'draft' ? { more: 2 } : {})

/** Does something that takes a while, and shows how far it is. Says whether it came to its end. */
export async function run(title: string, work: (signal: AbortSignal, progress: (done: number) => void, preview: (b: Blob) => void, name: (title: string) => void) => Promise<void>): Promise<boolean> {
  if (s.saving.value) {
    s.say('One at a time: wait for the picture that is being made, or stop it.', true)
    return false
  }
  const stop = new AbortController()
  const began = performance.now()
  const state: Job = { title, done: 0, left: null, preview: null, cancel: () => stop.abort() }
  job.value = state
  s.saving.value = true
  const put = (change: Partial<Job>): void => void (job.value = Object.assign({}, job.value, change))
  try {
    await work(
      stop.signal,
      (done) => {
        const gone = (performance.now() - began) / 1000
        put({ done, left: gone > 3 && done > 0.02 ? (gone / done) * (1 - done) : null })
      },
      (b) => {
        const old = job.value?.preview
        put({ preview: URL.createObjectURL(b) })
        if (old) URL.revokeObjectURL(old)
      },
      (title) => put({ title }),
    )
    return true
  } catch (e) {
    if (stop.signal.aborted) s.say('Stopped')
    else s.say(`The picture could not be made. ${e instanceof Error ? e.message : String(e)}`, true)
    return false
  } finally {
    if (job.value?.preview) URL.revokeObjectURL(job.value.preview)
    job.value = null
    s.saving.value = false
  }
}

const TYPES = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' } as const
export const ENDINGS = { png: 'png', jpeg: 'jpg', webp: 'webp' } as const

export async function dressed(blob: Blob, picture: Picture): Promise<Blob> {
  return new Blob([withDpi(new Uint8Array(await blob.arrayBuffer()), picture.dpi) as Uint8Array<ArrayBuffer>], { type: blob.type })
}

/** Pictures are small already, so they aren't packed again. */
export type Files = Record<string, [Uint8Array, { level: 0 }]>
export async function zipped(files: Files): Promise<Blob> {
  const bytes = await new Promise<Uint8Array>((done, failed) => zip(files, (e, d) => (e ? failed(e) : done(d))))
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/zip' })
}

export const jobFor = (p: Picture, samples: number) => ({ width: p.width, height: p.height, samples, transparent: p.transparent && p.format !== 'jpeg', type: TYPES[p.format] })

export function savePicture(quality: Quality): Promise<boolean> {
  // While the film is open, the picture is the one at its time
  const { project: p, passing } = s.shown.value
  const look = edit.lookOf(p)
  return run('Making the picture', async (signal, onProgress) => {
    const blob = await s.theStage()!.take(p, { ...jobFor(p.picture, QUALITY[quality].samples), ...more(quality), gathers: quality === 'best', signal, onProgress }, { ...passing, trying: null, quick: false })
    s.give(await dressed(blob, p.picture), `${p.name} - ${look.name}.${ENDINGS[p.picture.format]}`)
    s.say('The picture is in your downloads')
  })
}

/** Every chosen look in every chosen shot, in one zip. */
export function saveAll(quality: Quality, looks: string[], shots: string[]): Promise<boolean> {
  const p = s.project.value
  const list = edit.sheet(p, looks, shots)
  return run(`Making ${list.length} pictures`, async (signal, onProgress, preview) => {
    const files: Files = {}
    await s.theStage()!.takeMany(
      { ...jobFor(p.picture, QUALITY[quality].samples), ...more(quality), gathers: quality === 'best', signal, onProgress },
      list.length,
      (i) => ({ project: { ...p, look: list[i]!.look, light: list[i]!.shot.light, camera: list[i]!.shot.camera }, passing: {} }),
      async (blob, i) => {
        preview(blob)
        let name = list[i]!.name.replace(/[\\/:*?"<>|]/g, '-')
        while (files[`${name}.${ENDINGS[p.picture.format]}`]) name += ' 2'
        files[`${name}.${ENDINGS[p.picture.format]}`] = [new Uint8Array(await (await dressed(blob, p.picture)).arrayBuffer()), { level: 0 }]
      },
    )
    s.give(await zipped(files), `${p.name} - pictures.zip`)
    s.say(`${list.length} pictures are in your downloads`)
  })
}

/** H.264 needs even sides. */
export function filmSize(p: Project, height: number): { width: number; height: number } {
  const a = p.picture.width / p.picture.height
  const h = a >= 1 ? height : Math.round(height / a)
  return { width: Math.round((h * a) / 2) * 2, height: Math.round(h / 2) * 2 }
}

export const canFilm = (): boolean => typeof VideoEncoder !== 'undefined'
export const filmHeight = signal(1080)
export const filmAsPictures = signal(!canFilm())

async function codecFor(width: number, height: number, fps: number): Promise<VideoEncoderConfig> {
  const bitrate = Math.round(width * height * fps * 0.16)
  for (const codec of ['avc1.640034', 'avc1.640033', 'avc1.64002a', 'avc1.4d0034', 'avc1.42003e', 'avc1.42001f']) {
    const config: VideoEncoderConfig = { codec, width, height, framerate: fps, bitrate, avc: { format: 'avc' }, latencyMode: 'quality' }
    if ((await VideoEncoder.isConfigSupported(config).catch(() => null))?.supported) return config
  }
  throw new Error("This browser can't write H.264 films. Save the single pictures instead, or use Chrome, Edge or Safari.")
}

export function saveFilm(quality: Quality, height: number, asPictures: boolean, p = s.project.value): Promise<boolean> {
  const { film } = p
  const count = frameCount(film)
  const size = filmSize(p, height)
  const boxes = s.boxesOf(p)
  return run('Making the film', async (signal, onProgress, preview) => {
    const at = (i: number) => {
      const t = i / film.fps
      const { camera, passing } = filmAt(p.camera, film, t, boxes, p.picture.width / p.picture.height)
      return { project: { ...p, camera }, passing }
    }
    const base = { ...size, samples: QUALITY[quality].film, ...more(quality), signal, onProgress }
    if (asPictures) {
      const files: Files = {}
      await s.theStage()!.takeMany({ ...base, transparent: p.picture.transparent, type: 'image/png' }, count, at, async (blob, i) => {
        preview(blob)
        files[`${String(i + 1).padStart(4, '0')}.png`] = [new Uint8Array(await blob.arrayBuffer()), { level: 0 }]
      })
      s.give(await zipped(files), `${p.name} - film pictures.zip`)
      s.say(`${count} pictures are in your downloads`)
      return
    }
    const samples: Sample[] = []
    let avcC: Uint8Array | null = null
    let failed: Error | null = null
    const encoder = new VideoEncoder({
      output(chunk, meta) {
        const data = new Uint8Array(chunk.byteLength)
        chunk.copyTo(data)
        samples.push({ data, key: chunk.type === 'key', shown: Math.round((chunk.timestamp * film.fps) / 1e6) })
        const d = meta?.decoderConfig?.description
        if (d) avcC = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array((d as ArrayBufferView).buffer, (d as ArrayBufferView).byteOffset, (d as ArrayBufferView).byteLength).slice()
      },
      error: (e) => (failed = e),
    })
    try {
      encoder.configure(await codecFor(size.width, size.height, film.fps))
      await s.theStage()!.takeMany({ ...base, transparent: false, type: 'image/jpeg' }, count, at, async (blob, i) => {
        if (failed) throw failed
        preview(blob)
        const image = await createImageBitmap(blob)
        const frame = new VideoFrame(image, { timestamp: Math.round((i * 1e6) / film.fps), duration: Math.round(1e6 / film.fps) })
        encoder.encode(frame, { keyFrame: i % (film.fps * 2) === 0 })
        frame.close()
        image.close()
      })
      await encoder.flush()
    } finally {
      if (encoder.state !== 'closed') encoder.close()
    }
    if (failed) throw failed as Error
    if (!avcC) throw new Error('The film encoder gave no settings.')
    const bytes = writeMp4({ ...size, fps: film.fps, avcC, samples })
    s.give(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'video/mp4' }), `${p.name}.mp4`)
    s.say('The film is in your downloads')
  })
}

/** The size of the pictures that visitors turn. */
export function turningSize(p: Project, long: number): { width: number; height: number } {
  const a = p.picture.width / p.picture.height
  return a >= 1 ? { width: long, height: Math.round(long / a) } : { width: Math.round(long * a), height: long }
}

/** Not every browser can write WebP. The ones that can't give a PNG instead. */
async function writesWebp(): Promise<boolean> {
  const canvas = new OffscreenCanvas(1, 1)
  canvas.getContext('2d')
  return (await canvas.convertToBlob({ type: 'image/webp' })).type === 'image/webp'
}

const base64 = (blob: Blob): Promise<string> =>
  new Promise((done, failed) => {
    const r = new FileReader()
    r.onload = () => done((r.result as string).split(',')[1]!)
    r.onerror = () => failed(r.error)
    r.readAsDataURL(blob)
  })

/** A name that also works as an address: no # and no %. */
export const turningName = (p: Project): string => `${p.name.replace(/[\\/:*?"<>|#%]/g, '-').replace(/^[.\s]+/, '').trim() || 'product'}.html`

/** The product from all around in every chosen look, as one page that visitors can turn. */
export function saveTurning(quality: Quality, looks: string[], long: number, way: Around, from = s.project.value): Promise<boolean> {
  // Darker corners would show where the picture ends and the website begins
  const p = edit.changeLight(edit.setGrade(from, { vignette: 0 }), { fade: 0 })
  const size = turningSize(p, long)
  const { transparent } = p.picture
  const light = edit.lightOf(p)
  const chosen = p.looks.filter((l) => looks.includes(l.id))
  // A part that is left out in one look mustn't change where the camera stands: all looks lie exactly on top of each other
  const seen = Object.values(p.parts).filter((x) => chosen.some((l) => !l.hidden.includes(x.id))).flatMap((x) => s.boxOf(x) ?? [])
  const views = around(p.camera, seen, size.width / size.height, way, s.boxesOf(p).values())
  const rows = views.length / way.steps
  // Without a backdrop the picture is as see-through as with that choice
  const clear = transparent || light.backdrop === 'none'
  return run(`Making ${chosen.length * views.length} pictures`, async (signal, onProgress, preview) => {
    const type = (await writesWebp()) ? 'image/webp' : clear ? 'image/png' : 'image/jpeg'
    const pictures: string[] = []
    await s.theStage()!.takeMany(
      { ...size, samples: QUALITY[quality].film, ...more(quality), transparent, type, quality: 0.85, signal, onProgress },
      chosen.length * views.length,
      (i) => {
        const { camera, turned } = views[i % views.length]!
        return { project: { ...p, look: chosen[Math.floor(i / views.length)]!.id, camera }, passing: { turned } }
      },
      async (blob) => {
        preview(blob)
        pictures.push(await base64(blob))
      },
    )
    const page = turningPage({
      name: p.name,
      language: navigator.language,
      ...size,
      background: transparent || light.backdrop !== 'color' ? null : gradeColor(light.backdropColor, p.grade),
      soft: transparent || (light.backdrop !== 'light' && light.backdrop !== 'sweep'),
      steps: way.steps,
      rows,
      type,
      looks: chosen.map((l, i) => ({ name: l.name, pictures: pictures.slice(i * views.length, (i + 1) * views.length) })),
    })
    s.give(new Blob([page], { type: 'text/html' }), turningName(p))
    s.say('The page is in your downloads. Open it and drag the product')
  })
}
