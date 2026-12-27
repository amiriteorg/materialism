// Takes the picture of a changed material, on a small renderer of its own, so that the large picture isn't disturbed.
import type { Preset } from '../core/materials.ts'
import type { Material } from '../core/types.ts'
import { readShape } from '../io/file.ts'
import { CHIP_SIZE, chipScene } from '../view/chip.ts'
import { Stage } from '../view/stage.ts'
import { shelf } from './store.ts'

interface Studio {
  stage: Stage
  project: ReturnType<typeof chipScene>['project']
}

let studio: Promise<Studio> | null = null

async function open(): Promise<Studio> {
  const answer = await fetch(new URL('samples/chip.bin', document.baseURI))
  if (!answer.ok) throw new Error('The chip could not be loaded.')
  const { shapes, project } = chipScene(readShape('chip', new Uint8Array(await answer.arrayBuffer())))
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = CHIP_SIZE
  const stage = new Stage(canvas, { shape: (id) => shapes.get(id), image: shelf.image, lightPicture: () => undefined })
  stage.keepsGoing = false
  await stage.engine.init()
  return { stage, project }
}

export async function photograph(m: Material | Preset): Promise<string> {
  studio ??= open()
  const { stage, project } = await studio
  const blob = await stage.take(project(m), { width: CHIP_SIZE, height: CHIP_SIZE, samples: 96, transparent: true, type: 'image/webp' })
  return URL.createObjectURL(blob)
}
