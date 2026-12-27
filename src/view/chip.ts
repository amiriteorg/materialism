// The scene that every material chip is photographed in: a rounded plate with a dome and a hole, under four lamps.
// The library's own chips were made with it beforehand, and materials that people change are photographed here too.
import { frame } from '../core/camera.ts'
import { newLamp, STUDIOS } from '../core/light.ts'
import { transformBox } from '../core/math.ts'
import { addFile, assign, assignPreset, newProject } from '../core/project.ts'
import { fromPreset, preset } from '../core/materials.ts'
import type { Preset } from '../core/materials.ts'
import type { Lamp, Material, Project } from '../core/types.ts'
import { boxOf } from '../io/shape.ts'
import type { Shape } from '../io/shape.ts'

export const CHIP_SIZE = 224

const NONE = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

/** A flat card that faces the camera. Clear chips lie on a light card with a dark stripe, or they'd look like nothing. */
function card(id: string, x0: number, x1: number, high: number, round: number, z: number): Shape {
  const rim: number[] = []
  const corner = (x: number, y: number, from: number): void => {
    for (let i = 0; i <= 8; i++) {
      const a = ((from + (i * 90) / 8) * Math.PI) / 180
      rim.push(x + Math.cos(a) * round, y + Math.sin(a) * round, z)
    }
  }
  corner(x1 - round, high - round, 0)
  corner(x0 + round, high - round, 90)
  corner(x0 + round, round - high, 180)
  corner(x1 - round, round - high, 270)
  const n = rim.length / 3
  const positions = new Float32Array(rim)
  const normals = new Float32Array(n * 3).map((_, i) => (i % 3 === 2 ? 1 : 0))
  const indices = new Uint32Array((n - 2) * 3).map((_, i) => (i % 3 === 0 ? 0 : Math.floor(i / 3) + (i % 3)))
  return { id, positions, normals, indices, box: boxOf(positions) }
}

export function chipScene(chip: Shape): { shapes: Map<string, Shape>; project: (m: Material | Preset) => Project } {
  const shapes = new Map<string, Shape>([
    ['chip', { ...chip, id: 'chip' }],
    ['light', card('light', -21, 21, 21, 9, -9)],
    ['dark', card('dark', 3, 11, 20.9, 0.5, -8.8)],
  ])
  const light = STUDIOS[1]!.make()
  const lamp = (turn: number, height: number, width: number, tall: number, power: number, softness: number, more: Partial<Lamp> = {}): Lamp => ({ ...newLamp({ turn, height }), shape: 'box', width, tall, power, softness, ...more })
  light.lamps = [
    lamp(-40, 46, 40, 40, 5.5, 0.1, { falloff: 0.55 }),
    lamp(70, 14, 34, 76, 2.6, 0.25, { falloff: 0.7, roll: 90 }),
    lamp(150, 40, 70, 40, 9, 0.15),
    lamp(-125, 10, 30, 90, 8, 0.15),
    // A dim card in front, so that the flat side of polished metal isn't black
    lamp(14, -14, 60, 50, 0.55, 0.9, { falloff: 0.6 }),
  ]
  light.ambient = 0.12
  light.shadow = 0
  const names = ['chip', 'light', 'dark']
  let base = addFile(
    newProject(),
    { id: 'f', name: 'chip', up: 'y', scale: 1 },
    names.map((id) => ({ id, name: id, path: [id], shape: id, matrix: NONE })),
    [],
  )
  base = assignPreset(base, ['light'], preset('paper-white'))
  base = assignPreset(base, ['dark'], preset('plastic-black'))
  const camera = frame({ ...base.camera, lens: 100, position: [-60, 60, 300], target: [0, 0, 6] }, transformBox(NONE, chip.box), 1, 0.98)
  base = { ...base, lights: [light], light: light.id, camera }
  return {
    shapes,
    project(m) {
      const own = { ...fromPreset(m as Preset), id: 'm-chip' }
      const p = assign({ ...base, materials: { ...base.materials, [own.id]: own } }, ['chip'], own.id)
      const clear = (m.clear ?? 0) > 0.3
      return { ...p, looks: p.looks.map((l) => ({ ...l, hidden: clear ? [] : ['light', 'dark'] })) }
    },
  }
}
