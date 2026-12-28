// Takes the picture of a changed material.
import { effect } from '@preact/signals'
import type { Preset } from '../core/materials.ts'
import type { Material } from '../core/types.ts'
import { CHIP_SIZE, chipPicture } from '../view/chip.ts'
import { sidePicture } from './side.ts'
import { saving, shelf } from './store.ts'

/** A picture that is being saved has the graphics card to itself. */
const free = (): Promise<void> =>
  new Promise((ok) => {
    const off = effect(() => {
      if (saving.value) return
      ok()
      queueMicrotask(() => off())
    })
  })

export async function photograph(m: Material | Preset): Promise<string> {
  // The pictures of a model only fit that model. Its colours are what one knows it by
  if (m.finish === 'skin') return colours(m)
  await free()
  return URL.createObjectURL(await chipPicture(m, async (p, job) => (await sidePicture(() => p, { ...job, samples: 96 }))!))
}

async function colours(m: Material | Preset): Promise<string> {
  const image = m.skin?.color ? shelf.image(m.skin.color) : undefined
  if (!image) throw new Error('The picture has not been read yet.')
  const c = new OffscreenCanvas(CHIP_SIZE, CHIP_SIZE)
  const g = c.getContext('2d')!
  g.beginPath()
  g.arc(CHIP_SIZE / 2, CHIP_SIZE / 2, CHIP_SIZE * 0.47, 0, 7)
  g.clip()
  g.drawImage(image, 0, 0, CHIP_SIZE, CHIP_SIZE)
  g.globalCompositeOperation = 'multiply'
  g.fillStyle = m.color ?? '#ffffff'
  g.fillRect(0, 0, CHIP_SIZE, CHIP_SIZE)
  return URL.createObjectURL(await c.convertToBlob({ type: 'image/png' }))
}
