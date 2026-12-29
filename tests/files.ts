// Files of many kinds that all hold the same block of 60 by 30 by 20 mm, lying on its largest side. Each is in the units and
// with the direction upwards that its format is known for, so that a reader which ignores them is caught.
import { strToU8, zipSync } from 'three/examples/jsm/libs/fflate.module.js'
import { BoxGeometry, DataTexture, FloatType, Mesh, MeshStandardMaterial, RGBAFormat, Scene } from 'three'
import { EXRExporter } from 'three/examples/jsm/exporters/EXRExporter.js'
import { OBJExporter } from 'three/examples/jsm/exporters/OBJExporter.js'
import { PLYExporter } from 'three/examples/jsm/exporters/PLYExporter.js'
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js'
import { USDZExporter } from 'three/examples/jsm/exporters/USDZExporter.js'

export const SIZE = [60, 30, 20]

/** Corners and squares of the block in another unit. With `z`, up is Z and the front looks along -Y. */
function block(unit: number, up: 'y' | 'z'): { corners: number[][]; squares: number[][] } {
  const [w, h, d] = SIZE.map((x) => x / unit) as [number, number, number]
  const corners = [0, 1].flatMap((z) => [0, 1].flatMap((y) => [0, 1].map((x) => [x * w, y * h, z * d])))
  const squares = [[4, 5, 7, 6], [1, 0, 2, 3], [5, 1, 3, 7], [0, 4, 6, 2], [6, 7, 3, 2], [0, 1, 5, 4]]
  return { corners: up === 'y' ? corners : corners.map(([x, y, z]) => [x!, -z!, y!]), squares }
}
const triangles = (squares: number[][]): number[][] => squares.flatMap(([a, b, c, d]) => [[a!, b!, c!], [a!, c!, d!]])

function mesh(unit: number, up: 'y' | 'z'): Mesh {
  const [w, h, d] = SIZE.map((x) => x / unit) as [number, number, number]
  const m = new Mesh(up === 'y' ? new BoxGeometry(w, h, d) : new BoxGeometry(w, d, h), new MeshStandardMaterial({ color: '#808080' }))
  m.name = 'Block'
  m.updateMatrixWorld(true)
  return m
}

function fbx(): string {
  // Counts in metres (100 times a cm), and Z is up
  const { corners, squares } = block(1000, 'z')
  return `; FBX 7.3.0 project file
FBXHeaderExtension:  {
\tFBXHeaderVersion: 1003
\tFBXVersion: 7300
}
GlobalSettings:  {
\tVersion: 1000
\tProperties70:  {
\t\tP: "UpAxis", "int", "Integer", "",2
\t\tP: "UnitScaleFactor", "double", "Number", "",100
\t}
}
Objects:  {
\tGeometry: 1001, "Geometry::Block", "Mesh" {
\t\tVertices: *${corners.length * 3} {
\t\t\ta: ${corners.flat().join(',')}
\t\t}
\t\tPolygonVertexIndex: *${squares.length * 4} {
\t\t\ta: ${squares.map(([a, b, c, d]) => [a, b, c, -d! - 1].join(',')).join(',')}
\t\t}
\t\tGeometryVersion: 124
\t}
\tModel: 1002, "Model::Block", "Mesh" {
\t\tVersion: 232
\t}
}
Connections:  {
\tC: "OO",1002,0
\tC: "OO",1001,1002
}
`
}

function dae(): string {
  // Counts in cm, and Z is up
  const { corners, squares } = block(10, 'z')
  return `<?xml version="1.0" encoding="utf-8"?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
<asset><unit name="centimeter" meter="0.01"/><up_axis>Z_UP</up_axis></asset>
<library_geometries><geometry id="g" name="Block"><mesh>
<source id="p"><float_array id="pa" count="24">${corners.flat().join(' ')}</float_array><technique_common><accessor source="#pa" count="8" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source>
<vertices id="v"><input semantic="POSITION" source="#p"/></vertices>
<triangles count="12"><input semantic="VERTEX" source="#v" offset="0"/><p>${triangles(squares).flat().join(' ')}</p></triangles>
</mesh></geometry></library_geometries>
<library_visual_scenes><visual_scene id="s"><node id="n" name="Block"><instance_geometry url="#g"/></node></visual_scene></library_visual_scenes>
<scene><instance_visual_scene url="#s"/></scene>
</COLLADA>`
}

function threeMf(unit: string): Uint8Array {
  // Counts in inches
  const { corners, squares } = block(25.4, 'z')
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'),
    '3D/3dmodel.model': strToU8(`<?xml version="1.0" encoding="UTF-8"?><model unit="${unit}" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><object id="1" name="Block" type="model"><mesh><vertices>${corners.map(([x, y, z]) => `<vertex x="${x}" y="${y}" z="${z}"/>`).join('')}</vertices><triangles>${triangles(squares).map(([a, b, c]) => `<triangle v1="${a}" v2="${b}" v3="${c}"/>`).join('')}</triangles></mesh></object></resources><build><item objectid="1"/></build></model>`),
  })
}

function usdz(): Uint8Array {
  // Doesn't say its unit. The standard says that it counts in cm then
  const { corners, squares } = block(10, 'y')
  return zipSync({
    'block.usda': [strToU8(`#usda 1.0
(
    defaultPrim = "Block"
    upAxis = "Y"
)

def Mesh "Block"
{
    int[] faceVertexCounts = [${squares.map(() => 4).join(', ')}]
    int[] faceVertexIndices = [${squares.flat().join(', ')}]
    point3f[] points = [${corners.map((c) => `(${c.join(', ')})`).join(', ')}]
    uniform token subdivisionScheme = "none"
}
`), { level: 0 }],
  })
}

/** Three plates of 40 by 40 mm that share one shape: on the left, on the right, and a mirrored one below. All face the front. */
export function twins(): Uint8Array {
  const positions = [-0.02, -0.02, 0, 0.02, -0.02, 0, 0.02, 0.02, 0, -0.02, 0.02, 0]
  const buffer = Buffer.concat([Buffer.from(new Float32Array([...positions, ...[0, 1, 2, 3].flatMap(() => [0, 0, 1])]).buffer), Buffer.from(new Uint16Array([0, 1, 2, 0, 2, 3]).buffer)])
  return strToU8(JSON.stringify({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0, 1, 2] }],
    nodes: [{ name: 'Left', mesh: 0, translation: [-0.04, 0, 0] }, { name: 'Right side, no. 2', mesh: 0, translation: [0.04, 0, 0] }, { name: 'Mirrored', mesh: 0, translation: [0, -0.05, 0], scale: [-1, 1, 1] }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2 }] }],
    buffers: [{ byteLength: buffer.length, uri: `data:application/octet-stream;base64,${buffer.toString('base64')}` }],
    bufferViews: [{ buffer: 0, byteLength: 96 }, { buffer: 0, byteOffset: 96, byteLength: 12 }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 4, type: 'VEC3', min: [-0.02, -0.02, 0], max: [0.02, 0.02, 0] },
      { bufferView: 0, byteOffset: 48, componentType: 5126, count: 4, type: 'VEC3' },
      { bufferView: 1, componentType: 5123, count: 6, type: 'SCALAR' },
    ],
  }))
}

/** An OBJ file without normals: a block, a ball of 24 mm around `BALL`, and a bent sheet that has no thickness. All face outwards and to the front, or all the other way. */
export const BALL = [90, 24, 20] as const
export function threeParts(inwards: boolean): string {
  const on = (i: number, j: number): number[] => {
    const [a, b] = [(i / 32) * 2 * Math.PI, (j / 16) * Math.PI]
    return [BALL[0] + 24 * Math.sin(b) * Math.sin(a), BALL[1] - 24 * Math.cos(b), BALL[2] + 24 * Math.sin(b) * Math.cos(a)]
  }
  const corner = (i: number): number[] => [i & 1 ? 40 : 0, i & 2 ? 40 : 0, i & 4 ? 40 : 0]
  const parts = {
    Block: [[4, 5, 7, 6], [1, 0, 2, 3], [5, 1, 3, 7], [0, 4, 6, 2], [6, 7, 3, 2], [0, 1, 5, 4]].map((square) => square.map(corner)),
    Ball: Array.from({ length: 32 * 16 }, (_, n) => [n % 32, Math.floor(n / 32)] as const).map(([i, j]) => [on(i, j), on(i + 1, j), on(i + 1, j + 1), on(i, j + 1)]),
    Sheet: [[[130, 0, 40], [180, 0, 40], [180, 0, 0], [130, 0, 0]], [[130, 0, 0], [180, 0, 0], [180, 40, 0], [130, 40, 0]]],
  }
  let n = 1
  const face = (square: number[][]): string => {
    const f = [n, n + 1, n + 2, n + 3]
    n += 4
    return `${square.map((v) => `v ${v.join(' ')}`).join('\n')}\nf ${(inwards ? f.reverse() : f).join(' ')}\n`
  }
  return Object.entries(parts).map(([name, squares]) => `o ${name}\n${squares.map(face).join('')}`).join('')
}

export async function blocks(): Promise<Record<string, Uint8Array>> {
  const bytes = (v: DataView): Uint8Array => new Uint8Array(v.buffer, v.byteOffset, v.byteLength)
  const scene = new Scene()
  scene.add(mesh(1000, 'y'))
  const ply = new PLYExporter().parse(mesh(1, 'z'), undefined as never, { binary: true, littleEndian: true }) as unknown as ArrayBuffer
  return {
    'block.stl': bytes(new STLExporter().parse(mesh(1, 'z'), { binary: true })),
    'block.ply': new Uint8Array(ply),
    'block.obj': strToU8(new OBJExporter().parse(mesh(1, 'y'))),
    'block.usdz': await new USDZExporter().parseAsync(scene),
    'no unit.usdz': usdz(),
    'block.3mf': threeMf('inch'),
    'loud.3mf': threeMf('INCH'),
    'block.fbx': strToU8(fbx()),
    'block.dae': strToU8(dae()),
  }
}

/** A picture of the light around the product that is dark, with one bright field on one side. */
function lightPicture(side: 'left' | 'right'): { width: number; height: number; at: (x: number, y: number) => number } {
  return { width: 64, height: 32, at: (x, y) => (Math.abs(x - (side === 'left' ? 16 : 48)) < 5 && Math.abs(y - 12) < 6 ? 6 : 0.02) }
}

export async function exr(side: 'left' | 'right'): Promise<Uint8Array> {
  const { width, height, at } = lightPicture(side)
  const data = new Float32Array(width * height * 4)
  // The first row of the numbers is the lowest one of the picture
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set([at(x, y), at(x, y), at(x, y), 1], ((height - 1 - y) * width + x) * 4)
  const texture = new DataTexture(data, width, height, RGBAFormat, FloatType)
  return new EXRExporter().parse(texture, { type: FloatType })
}

export function hdr(side: 'left' | 'right'): Uint8Array {
  const { width, height, at } = lightPicture(side)
  const out = [...strToU8(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${height} +X ${width}\n`)]
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const v = at(x, y)
      const e = Math.floor(Math.log2(v)) + 1
      const m = Math.min(255, Math.floor((v / 2 ** e) * 256))
      out.push(m, m, m, e + 128)
    }
  return Uint8Array.from(out)
}
