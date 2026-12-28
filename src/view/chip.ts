// The scene that every material is photographed in: a ball under studio lamps. The library's own pictures were made with
// it beforehand, and materials that people change are photographed here too.
import { linear } from '../core/color.ts'
import { newLamp, studio } from '../core/light.ts'
import { fromPreset, preset } from '../core/materials.ts'
import type { Preset } from '../core/materials.ts'
import { addFile, assign, assignPreset, changeLight, lightOf, newProject } from '../core/project.ts'
import type { Lamp, Material, Project } from '../core/types.ts'
import { boxOf } from '../io/shape.ts'
import type { Shape } from '../io/shape.ts'

export const CHIP_SIZE = 224

const NONE = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
/** In mm: about a table tennis ball, so that patterns have the size that they have on a small product. */
const RADIUS = 20

function ball(id: string, radius: number, around = 128): Shape {
  const down = around / 2
  const positions = new Float32Array((around + 1) * (down + 1) * 3)
  const normals = new Float32Array(positions.length)
  const uvs = new Float32Array((positions.length / 3) * 2)
  const indices: number[] = []
  for (let y = 0, i = 0; y <= down; y++)
    for (let x = 0; x <= around; x++, i += 3) {
      const h = (y / down) * Math.PI
      const t = (x / around - 0.5) * 2 * Math.PI
      const n = [Math.sin(h) * Math.sin(t), Math.cos(h), Math.sin(h) * Math.cos(t)]
      for (let k = 0; k < 3; k++) {
        normals[i + k] = n[k]!
        positions[i + k] = n[k]! * radius
      }
      const a = y * (around + 1) + x
      // The pattern goes around the ball as cloth would, without a seam in front
      uvs[a * 2] = t * Math.sin(h) * radius
      uvs[a * 2 + 1] = (Math.PI / 2 - h) * radius
      if (y < down && x < around) indices.push(a, a + around + 1, a + 1, a + 1, a + around + 1, a + around + 2)
    }
  return { id, positions, normals, uvs, indices: new Uint32Array(indices), box: boxOf(positions) }
}

export const chipShapes = new Map<string, Shape>([['chip-ball', ball('chip-ball', RADIUS)]])

const lamp = (turn: number, height: number, width: number, tall: number, power: number, softness: number, more: Partial<Lamp> = {}): Lamp => ({ ...newLamp({ turn, height }), shape: 'box', width, tall, power, softness, ...more })

let made: Project | null = null
function scene(): Project {
  if (made) return made
  const light = {
    ...studio('softboxes').make(),
    lamps: [
      lamp(-46, 46, 58, 46, 6.5, 0.12, { falloff: 0.35 }),
      lamp(100, 12, 22, 96, 7, 0.25),
      lamp(-124, 4, 16, 100, 5, 0.3),
      lamp(8, 84, 80, 40, 2.4, 0.5),
      // A dim card, so that the front of polished metal isn't black
      lamp(40, -20, 90, 60, 0.5, 0.9, { falloff: 0.6 }),
    ],
    ambient: 0.4,
    sky: '#ffffff',
    ground: '#6b6762',
    exposure: 0.2,
    shadow: 0,
  }
  const base = addFile(newProject(), { id: 'f', name: 'chip', up: 'y', scale: 1 }, [{ id: 'chip', name: 'chip', path: ['chip'], shape: 'chip-ball', matrix: NONE }], [])
  // Exactly as large as the picture, but for a thin rim
  const camera = { ...base.camera, lens: 200, target: [0, 0, 0] as [number, number, number], position: [0, 48, 236] as [number, number, number], focus: null }
  made = { ...assignPreset(base, ['chip'], preset('paper-white')), lights: [light], light: light.id, camera }
  return made
}

/** How much of the picture's width the ball takes, from the lens and the distance above. */
const SHARE = 0.926

export async function chipPicture(m: Material | Preset, take: (p: Project, job: { width: number; height: number; transparent: boolean }) => Promise<Blob>): Promise<Blob> {
  const own: Material = { ...fromPreset(m as Preset), id: 'm-chip' }
  if (own.mapping === 'box') own.mapping = 'flat'
  // The renderer doesn't scale a picture of heights that is laid on flat
  own.raised = false
  // Such a thick ball of coloured glass would be black. Here it has its colour
  if (own.depth > 0) own.depth = Math.max(own.depth, 2 * RADIUS)
  const base = scene()
  const p = assign({ ...base, materials: { ...base.materials, [own.id]: own } }, ['chip'], own.id)
  const size = { width: CHIP_SIZE, height: CHIP_SIZE }
  if (own.clear <= 0.3) return take(p, { ...size, transparent: true })
  // Clear things show what is behind them. Without a light there they would look like nothing
  const behind = lamp(180, -14, 84, 60, Math.min(...linear(own.color)) > 0.7 ? 0.3 : 1.8, 1)
  const light = { ...lightOf(p), backdrop: 'light' as const, lamps: [...lightOf(p).lamps, behind], ...(behind.power < 1 ? { ambient: 0.16 } : {}) }
  const image = await createImageBitmap(await take(changeLight(p, light), { ...size, transparent: false }))
  const canvas = new OffscreenCanvas(CHIP_SIZE, CHIP_SIZE)
  const g = canvas.getContext('2d')!
  g.beginPath()
  g.arc(CHIP_SIZE / 2, CHIP_SIZE / 2, (CHIP_SIZE / 2) * SHARE, 0, 7)
  g.clip()
  g.drawImage(image, 0, 0)
  image.close()
  return canvas.convertToBlob({ type: 'image/png' })
}
