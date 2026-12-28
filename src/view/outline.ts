// Draws a line around chosen parts, over the picture. It is an ordinary quick drawing, so it follows the pointer while
// the picture behind it is still being calculated.
import { BufferAttribute, BufferGeometry, Color, DoubleSide, Matrix4, Mesh, MeshBasicMaterial, OrthographicCamera, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial, WebGLRenderTarget, WebGLRenderer, Vector2, Vector4 } from 'three'
import { fieldOfView, seeing } from '../core/camera.ts'
import { add, degrees, distance, radians } from '../core/math.ts'
import { bendOf, halves } from '../core/optics.ts'
import type { Camera, Mat4 } from '../core/types.ts'
import type { Shape } from '../io/shape.ts'

export interface Outlined {
  shape: Shape
  matrix: Mat4
  /** Chosen parts get the accent, the one under the pointer a thin white line. */
  chosen: boolean
}

const EDGE = `
uniform sampler2D mask;
uniform vec2 step;
uniform vec3 accent;
uniform vec4 lens;
varying vec2 place;
void main() {
  // The lens bends lines. This is where they would be without it
  vec2 at = 0.5 + (place - 0.5) * (1.0 + lens.z * dot((place - 0.5) * lens.xy, (place - 0.5) * lens.xy));
  vec2 here = texture2D(mask, at).rg;
  vec2 most = here;
  for (int i = 0; i < 12; i++) {
    float a = float(i) * 0.5235988;
    most = max(most, texture2D(mask, at + vec2(cos(a), sin(a)) * step * 1.6).rg);
  }
  vec2 line = most - here;
  // A small hole that only shows the inside of the part isn't worth a line
  vec2 around = vec2(1.0);
  for (int i = 0; i < 12; i++) {
    float a = float(i) * 0.5235988;
    around = min(around, texture2D(mask, at + vec2(cos(a), sin(a)) * step * 26.0).rg);
  }
  line *= 1.0 - around;
  if (line.r > 0.4) gl_FragColor = vec4(accent, line.r);
  else if (line.g > 0.4) gl_FragColor = vec4(vec3(1.0), line.g * 0.75);
  else discard;
}`

export class Outline {
  private readonly renderer: WebGLRenderer
  private readonly target = new WebGLRenderTarget(1, 1, { samples: 4 })
  private readonly scene = new Scene()
  private readonly camera = new PerspectiveCamera()
  private readonly parallel = new OrthographicCamera()
  private readonly edges: Mesh<PlaneGeometry, ShaderMaterial>
  private readonly flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly shapes = new Map<Shape, BufferGeometry>()
  private readonly chosen = new MeshBasicMaterial({ color: new Color(1, 0, 0), side: DoubleSide })
  private readonly under = new MeshBasicMaterial({ color: new Color(0, 1, 0), side: DoubleSide })

  constructor(canvas: HTMLCanvasElement, accent: string) {
    this.renderer = new WebGLRenderer({ canvas, alpha: true, antialias: false, premultipliedAlpha: false })
    this.renderer.setClearColor(0, 0)
    this.edges = new Mesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
        uniforms: { mask: { value: this.target.texture }, step: { value: new Vector2() }, lens: { value: new Vector4() }, accent: { value: new Color(accent).convertLinearToSRGB() } },
        vertexShader: 'varying vec2 place; void main() { place = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: EDGE,
        transparent: true,
        depthTest: false,
      }),
    )
    this.edges.frustumCulled = false
  }

  setSize(width: number, height: number, ratio: number): void {
    this.renderer.setPixelRatio(ratio)
    this.renderer.setSize(width, height, false)
    this.target.setSize(Math.round(width * ratio), Math.round(height * ratio))
    this.edges.material.uniforms.step!.value.set(ratio / (width * ratio), ratio / (height * ratio))
  }

  /** `spread` says how much wider and higher the canvas is than the picture. */
  draw(list: Outlined[], c: Camera, aspect: number, spread = { x: 1, y: 1 }): void {
    this.scene.clear()
    // Parts come and go. What was drawn long ago leaves the graphics card
    if (this.shapes.size > 200) {
      const now = new Set(list.map((x) => x.shape))
      for (const [s, g] of this.shapes) if (!now.has(s)) this.forget(s, g)
    }
    for (const { shape, matrix, chosen } of list) {
      const mesh = new Mesh(this.geometry(shape), chosen ? this.chosen : this.under)
      mesh.matrixAutoUpdate = false
      mesh.matrix.copy(new Matrix4().fromArray(matrix))
      mesh.renderOrder = chosen ? 1 : 0
      this.scene.add(mesh)
    }
    this.chosen.depthTest = this.under.depthTest = false
    const far = distance(c.position, c.target)
    const half = Math.tan(radians(fieldOfView(c.lens, aspect)) / 2) * spread.y
    const camera = c.parallel ? this.parallel : this.camera
    this.camera.fov = degrees(2 * Math.atan(half))
    this.camera.aspect = (aspect * spread.x) / spread.y
    this.parallel.top = half * far
    this.parallel.bottom = -this.parallel.top
    this.parallel.right = this.parallel.top * this.camera.aspect
    this.parallel.left = -this.parallel.right
    // Nothing hides anything here, so a parallel camera may also look backwards
    camera.near = c.parallel ? -far * 200 : far / 200
    camera.far = far * 200
    const { ahead, shift } = seeing(c)
    camera.position.set(...c.position)
    camera.lookAt(...(add(c.position, ahead) as [number, number, number]))
    camera.updateProjectionMatrix()
    if (shift !== 0) camera.projectionMatrix.elements[9] = shift * camera.projectionMatrix.elements[5]!
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
    const [a, b] = halves(aspect)
    this.edges.material.uniforms.lens!.value.set(2 * a * spread.x, 2 * b * spread.y, bendOf(c), 0)
    this.renderer.setRenderTarget(this.target)
    this.renderer.clear()
    if (list.length > 0) this.renderer.render(this.scene, camera)
    this.renderer.setRenderTarget(null)
    this.renderer.clear()
    if (list.length > 0) this.renderer.render(this.edges, this.flat)
  }

  private geometry(s: Shape): BufferGeometry {
    let g = this.shapes.get(s)
    if (!g) {
      g = new BufferGeometry()
      g.setAttribute('position', new BufferAttribute(s.positions, 3))
      g.setIndex(new BufferAttribute(s.indices, 1))
      this.shapes.set(s, g)
    }
    return g
  }

  private forget(s: Shape, g: BufferGeometry): void {
    g.dispose()
    this.shapes.delete(s)
  }

  dispose(): void {
    for (const [s, g] of this.shapes) this.forget(s, g)
    this.edges.geometry.dispose()
    for (const m of [this.edges.material, this.chosen, this.under]) m.dispose()
    this.renderer.dispose()
    this.target.dispose()
  }
}
