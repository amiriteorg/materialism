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
  // The pictures of a model only fit that model. Its colours are what one knows it by
  if (m.finish === 'skin') return colours(m)
  studio ??= open()
  const { stage, project } = await studio
  const blob = await stage.take(project(m), { width: CHIP_SIZE, height: CHIP_SIZE, samples: 96, transparent: true, type: 'image/webp' })
  return URL.createObjectURL(blob)
}

async function colours(m: Material | Preset): Promise<string> {
  const image = m.skin?.color ? shelf.image(m.skin.color) : undefined
  if (!image) throw new Error('The picture has not been read yet.')
  const c = new OffscreenCanvas(CHIP_SIZE, CHIP_SIZE)
  const g = c.getContext('2d')!
  const edge = CHIP_SIZE * 0.05
  g.beginPath()
  g.roundRect(edge, edge, CHIP_SIZE - 2 * edge, CHIP_SIZE - 2 * edge, CHIP_SIZE * 0.2)
  g.clip()
  g.drawImage(image, edge, edge, CHIP_SIZE - 2 * edge, CHIP_SIZE - 2 * edge)
  g.globalCompositeOperation = 'multiply'
  g.fillStyle = m.color ?? '#ffffff'
  g.fillRect(0, 0, CHIP_SIZE, CHIP_SIZE)
  return URL.createObjectURL(await c.convertToBlob({ type: 'image/png' }))
}
