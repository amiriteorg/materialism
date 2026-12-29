// Reads STEP, IGES and BREP files with OpenCascade, away from the window so that it stays quick.
/// <reference lib="webworker" />
import { arrange } from './cad.ts'
import type { CadAnswer, CadRequest, Occt } from './cad.ts'
import { MISSING } from '../core/missing.ts'

declare const self: DedicatedWorkerGlobalScope

let library: Promise<Occt> | null = null

async function load(base: string): Promise<Occt> {
  const at = (name: string): string => new URL(`cad/${name}`, base).href
  try {
    const module = (await import(/* @vite-ignore */ at('occt.js'))) as { default: (o: object) => Promise<Occt> }
    return await module.default({ locateFile: at })
  } catch (error) {
    // OpenCascade words this in its own way, and differently in each browser. So look whether its files can be had
    const there = await Promise.all(['occt.js', 'occt-import-js.wasm'].map((name) => fetch(at(name), { method: 'HEAD' }).then((r) => r.ok, () => false)))
    throw there.every(Boolean) ? error : new Error(MISSING)
  }
}

self.onmessage = async (event: MessageEvent<CadRequest>) => {
  const { bytes, kind, name, angle, base } = event.data
  try {
    library ??= load(base)
    const occt = await library
    const options = { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.0005, angularDeflection: (angle * Math.PI) / 180 }
    const read = { step: occt.ReadStepFile, iges: occt.ReadIgesFile, brep: occt.ReadBrepFile }[kind]
    const result = read.call(occt, bytes, options)
    if (!result.success) throw new Error('OpenCascade could not read this file.')
    const answer = arrange(result, name)
    if (answer.parts.length === 0) throw new Error('There are no solid parts or surfaces in this file.')
    const buffers = answer.parts.flatMap((p) => [p.shape.positions.buffer, p.shape.normals.buffer, p.shape.indices.buffer, ...(p.shape.faces ? [p.shape.faces.buffer] : [])])
    self.postMessage({ ok: true, ...answer } satisfies CadAnswer, buffers)
  } catch (error) {
    library = null // A crash can leave the library unusable
    self.postMessage({ ok: false, error: error instanceof Error ? error.message : String(error) } satisfies CadAnswer)
  }
}
