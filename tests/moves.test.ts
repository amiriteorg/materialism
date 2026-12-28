import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { Render, RenderLoop } from '@meimu/mutracer'
import type { Engine } from '@meimu/mutracer'
import { AREA } from '../src/core/pace.ts'
import { Moves } from '../src/view/moves.ts'

// The renderer's own loop, with a made-up graphics card and a clock that these tests move
const real = performance.now.bind(performance)
let clock = 0
afterEach(() => void (performance.now = real))

const HZ = 60
type Card = (area: number) => number

/** A picture that is there after as long as the card needs for its size. */
class Picture {
  engine: unknown = null
  resolutionScale = 1
  adaptiveResolution: unknown = null
  denoiser: unknown = {}
  fallback: Picture | null = null
  maxSamples = 400
  batchSamples = false
  aovs = []
  made = -1
  size = 0
  ready = Infinity
  readonly world: World
  readonly card: Card
  constructor(world: World, card: Card) {
    this.world = world
    this.card = card
  }
  get area(): number {
    return this.world.canvas.width * this.world.canvas.height * this.resolutionScale ** 2
  }
  get width(): number {
    return this.world.canvas.width
  }
  get height(): number {
    return this.world.canvas.height
  }
  get current(): boolean {
    return this.made === this.world.revision
  }
  get samples(): number {
    return this.current ? 1 : 0
  }
  get denoising(): boolean {
    return this.current && clock < this.ready
  }
  get status(): string {
    return this.current && !this.denoising ? 'finished' : 'converging'
  }
  _completeFor(): boolean {
    return this.current
  }
  refine(): string {
    if (this.fallback && !this.current && !this.fallback.current) this.fallback.refine()
    if (!this.current) {
      this.made = this.world.revision
      this.size = this.area
      this.ready = clock + this.card(this.area)
      this.world.began.push(this)
    }
    return this.status
  }
  async _refineUntil(): Promise<void> {
    this.refine()
  }
  on(): () => void {
    return () => {}
  }
  dispose(): void {}
}
Object.setPrototypeOf(Picture.prototype, Render.prototype)

class World {
  canvas = { width: 1440, height: 900 }
  revision = 0
  touched = false
  began: Picture[] = []
  readonly quick: Picture
  readonly slow: Picture
  readonly loop: RenderLoop
  readonly moves: Moves

  constructor(card: Card) {
    clock = 1000
    performance.now = () => clock
    this.quick = new Picture(this, card)
    this.quick.resolutionScale = 0.5
    this.slow = new Picture(this, (area) => 3 * card(area))
    this.slow.fallback = this.quick
    const engine = {
      display: { canvas: this.canvas, present: (r: Picture) => (r.current && !r.denoising ? r : r.fallback?.current && !r.fallback.denoising ? r.fallback : undefined) },
      update: () => {
        const { touched } = this
        this.touched = false
        if (touched) this.revision++
        return touched
      },
    } as unknown as Engine
    this.quick.engine = this.slow.engine = engine
    this.loop = new RenderLoop(engine, { coalesceSceneUpdates: true, preview: this.quick as unknown as Render, final: this.slow as unknown as Render })
    this.moves = new Moves(engine, this.loop)
    this.rest(500)
  }

  private step(): void {
    this.loop.tick()
    assert.ifError(this.loop.lastError)
    clock += 1000 / HZ
  }

  /** Something changes in every step of the screen. */
  move(ms: number, also?: (part: number) => void): void {
    const from = clock
    while (clock < from + ms) {
      also?.((clock - from) / ms)
      this.touched = true
      this.step()
    }
  }

  rest(ms: number): void {
    const to = clock + ms
    while (clock < to) this.step()
  }
}

/** Fast enough for the eye, or as small as it may get. */
const keepsUp = (w: World): boolean => w.quick.card(w.quick.area) <= 41 || w.quick.area < AREA.least * 1.02

const card = (at250k: number): Card => (area) => 8 + ((at250k - 8) * area) / 250_000

test('on a slow graphics card the quick picture gets smaller until it keeps up', () => {
  for (const ms of [60, 90, 120, 160]) {
    const w = new World(card(ms))
    for (let i = 0; i < 4; i++) {
      w.move(1000)
      w.rest(700)
    }
    assert.ok(keepsUp(w), `${ms} ms: it still takes ${w.quick.card(w.quick.area).toFixed(0)} ms`)
  }
})

test('also in the middle of a long movement, and the slow picture stays out of its way', () => {
  for (const ms of [75, 160]) {
    const w = new World(card(ms))
    w.move(2000)
    w.began = []
    w.move(1000)
    assert.ok(keepsUp(w), `${ms} ms: it still takes ${w.quick.card(w.quick.area).toFixed(0)} ms`)
    assert.ok(w.began.every((p) => p === w.quick), `${ms} ms: the slow picture began too`)
  }
})

test('many short movements count as much as a long one', () => {
  const w = new World(card(65))
  for (let i = 0; i < 12; i++) {
    w.move(120)
    w.rest(600)
  }
  assert.ok(keepsUp(w), `it still takes ${w.quick.card(w.quick.area).toFixed(0)} ms`)
})

test('while the window grows the quick picture keeps its size', () => {
  const w = new World(card(30))
  w.canvas.width = 800
  w.canvas.height = 600
  w.rest(300)
  let most = 0
  w.move(2000, (part) => {
    w.canvas.width = Math.round(800 + 1600 * part)
    w.canvas.height = Math.round(600 + 750 * part)
    most = Math.max(most, w.quick.size)
  })
  assert.ok(most < AREA.first * 1.05, `${Math.round(most)} pixels`)
  w.rest(500)
  assert.ok(Math.abs(w.quick.area / AREA.first - 1) < 0.02, `${Math.round(w.quick.area)} pixels afterwards`)
})

test('one change alone is no movement', () => {
  const w = new World(card(30))
  for (let i = 0; i < 5; i++) {
    w.touched = true
    w.rest(400)
    assert.equal(w.moves.active, false)
    assert.equal(w.slow.current, true)
  }
})
