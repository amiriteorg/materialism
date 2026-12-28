// A page for tests and for making our own pictures. It isn't part of the program that people get.
import { frame } from './core/camera.ts'
import * as project from './core/project.ts'
import * as materials from './core/materials.ts'
import * as light from './core/light.ts'
import type { Project } from './core/types.ts'
import { saveProject } from './io/file.ts'
import type { Image } from './io/file.ts'
import { openModel } from './io/open.ts'
import type { Shape } from './io/shape.ts'
import { chipPicture, chipShapes } from './view/chip.ts'
import { Stage } from './view/stage.ts'

const shapes = new Map<string, Shape>()
const images = new Map<string, Image>()
const bitmaps = new Map<string, ImageBitmap>()
const scans = new Map<string, ImageBitmap | null>()
const fetching: Promise<void>[] = []
const scan = (file: string): ImageBitmap | undefined => {
  if (!scans.has(file)) {
    scans.set(file, null)
    fetching.push(
      (async () => {
        const r = await fetch(`${import.meta.env.BASE_URL}scans/${file}.webp`)
        scans.set(file, await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }))
      })(),
    )
  }
  return scans.get(file) ?? undefined
}
const stage = new Stage(document.querySelector('canvas')!, { shape: (id) => shapes.get(id), image: (id) => bitmaps.get(id), lightPicture: () => undefined, scan, ready: async () => void (await Promise.all(fetching)) })

const asAddress = (blob: Blob): Promise<string> =>
  new Promise((done) => {
    const r = new FileReader()
    r.onload = () => done(r.result as string)
    r.readAsDataURL(blob)
  })

const lab = {
  stage,
  shapes,
  project,
  materials,
  light,
  frame,
  async open(url: string, name: string): Promise<Project> {
    const file = new File([await (await fetch(url)).blob()], name)
    const opened = await openModel(file)
    for (const s of opened.shapes) shapes.set(s.id, s)
    return project.addFile(project.newProject(), opened.file, opened.parts, opened.tree)
  },
  async picture(p: Project, width: number, height: number, samples: number): Promise<string> {
    return asAddress(await stage.take(p, { width, height, samples, transparent: false, type: 'image/png' }))
  },
  async image(name: string, blob: Blob): Promise<string> {
    const id = `i-${images.size + 1}`
    images.set(id, { id, name, type: blob.type, bytes: new Uint8Array(await blob.arrayBuffer()) })
    bitmaps.set(id, await createImageBitmap(blob))
    return id
  },
  async file(p: Project): Promise<string> {
    return asAddress(new Blob([(await saveProject(p, { shapes, images })) as Uint8Array<ArrayBuffer>]))
  },
  /** The photograph of a material of the library. */
  async chip(id: string, samples: number): Promise<string> {
    for (const [name, s] of chipShapes) shapes.set(name, s)
    return asAddress(await chipPicture(materials.preset(id), (p, job) => stage.take(p, { ...job, samples, type: 'image/png' })))
  },
}
export type Lab = typeof lab
Object.assign(window, { lab })
