// A page for tests and for making our own pictures. It isn't part of the program that people get.
import { frame } from './core/camera.ts'
import * as project from './core/project.ts'
import * as materials from './core/materials.ts'
import * as light from './core/light.ts'
import type { Project } from './core/types.ts'
import { saveProject, writeShape } from './io/file.ts'
import type { Image } from './io/file.ts'
import { openModel } from './io/open.ts'
import type { Shape } from './io/shape.ts'
import { CHIP_SIZE, chipScene } from './view/chip.ts'
import { Stage } from './view/stage.ts'

const shapes = new Map<string, Shape>()
const images = new Map<string, Image>()
const bitmaps = new Map<string, ImageBitmap>()
const stage = new Stage(document.querySelector('canvas')!, { shape: (id) => shapes.get(id), image: (id) => bitmaps.get(id), lightPicture: () => undefined })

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
  /** Everything the chip photographs need: the scene, and a way to take one. */
  async chips(url: string) {
    const p = await lab.open(url, 'chip.step')
    const shape = shapes.get(Object.values(p.parts)[0]!.shape)!
    const scene = chipScene(shape)
    for (const [id, s] of scene.shapes) shapes.set(id, s)
    return {
      shape: () => asAddress(new Blob([writeShape(shape) as Uint8Array<ArrayBuffer>])),
      async take(id: string, samples: number): Promise<string> {
        return asAddress(await stage.take(scene.project(materials.preset(id)), { width: CHIP_SIZE, height: CHIP_SIZE, samples, transparent: true, type: 'image/png' }))
      },
    }
  },
}
export type Lab = typeof lab
Object.assign(window, { lab })
