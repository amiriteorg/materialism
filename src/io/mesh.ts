// The readers for 3D files. They are only downloaded when somebody opens such a file.
import { Group, LoadingManager, Mesh, MeshStandardMaterial } from 'three'
import type { Object3D } from 'three'

export interface Read {
  root: Object3D
  /** How many mm one unit of the file is. */
  unit: number
  up: 'y' | 'z'
}

const one = (geometry: import('three').BufferGeometry, name: string): Object3D => {
  const mesh = new Mesh(geometry, new MeshStandardMaterial({ color: '#b9babb' }))
  mesh.name = name.replace(/\.[^.]+$/, '')
  return mesh
}

export async function readScene(file: File, ending: string, beside: Map<string, File>): Promise<Read> {
  const buffer = await file.arrayBuffer()
  // Files that a model names are taken from the ones that were dropped with it, never from the network
  const urls = new Map<string, string>()
  const manager = new LoadingManager()
  manager.setURLModifier((url) => {
    if (/^(data|blob):/.test(url)) return url
    const name = decodeURIComponent(url).split(/[\\/]/).pop()!.toLowerCase()
    const found = beside.get(name)
    if (!found) return 'data:,'
    let made = urls.get(name)
    if (!made) {
      made = URL.createObjectURL(found)
      urls.set(name, made)
    }
    return made
  })
  try {
    switch (ending) {
      case 'glb':
      case 'gltf': {
        const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js')
        const { MeshoptDecoder } = await import('three/examples/jsm/libs/meshopt_decoder.module.js')
        const loader = new GLTFLoader(manager)
        loader.setMeshoptDecoder(MeshoptDecoder)
        const gltf = await loader.parseAsync(buffer, '')
        return { root: gltf.scene, unit: 1000, up: 'y' }
      }
      case 'obj': {
        const { OBJLoader } = await import('three/examples/jsm/loaders/OBJLoader.js')
        return { root: new OBJLoader(manager).parse(new TextDecoder().decode(buffer)), unit: 1, up: 'y' }
      }
      case 'stl': {
        const { STLLoader } = await import('three/examples/jsm/loaders/STLLoader.js')
        const g = new STLLoader(manager).parse(buffer)
        g.deleteAttribute('normal') // One normal per triangle: ours are smooth where the surface is
        return { root: one(g, file.name), unit: 1, up: 'z' }
      }
      case 'ply': {
        const { PLYLoader } = await import('three/examples/jsm/loaders/PLYLoader.js')
        return { root: one(new PLYLoader(manager).parse(buffer), file.name), unit: 1, up: 'z' }
      }
      case '3mf': {
        const { ThreeMFLoader } = await import('three/examples/jsm/loaders/3MFLoader.js')
        return { root: new ThreeMFLoader(manager).parse(buffer), unit: 1, up: 'z' }
      }
      case 'fbx': {
        const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js')
        return { root: new FBXLoader(manager).parse(buffer, ''), unit: 10, up: 'y' }
      }
      case 'usdz': {
        const { USDLoader } = await import('three/examples/jsm/loaders/USDLoader.js')
        return { root: new USDLoader(manager).parse(buffer) as Object3D, unit: 1000, up: 'y' }
      }
      case 'dae': {
        const { ColladaLoader } = await import('three/examples/jsm/loaders/ColladaLoader.js')
        const read = new ColladaLoader(manager).parse(new TextDecoder().decode(buffer), '')
        return { root: read?.scene ?? new Group(), unit: 1000, up: 'y' }
      }
      default:
        throw new Error(`There is no reader for .${ending}`)
    }
  } finally {
    for (const url of urls.values()) URL.revokeObjectURL(url)
  }
}
