/** Undo and redo. A project is never changed in place, so every step can simply keep the whole of it. */
export class History<T> {
  private past: T[] = []
  private future: T[] = []
  private now: T
  private key: string | null = null
  private readonly limit: number

  constructor(start: T, limit = 200) {
    this.now = start
    this.limit = limit
  }

  get current(): T {
    return this.now
  }

  get canUndo(): boolean {
    return this.past.length > 0
  }

  get canRedo(): boolean {
    return this.future.length > 0
  }

  /** `key` names a movement such as dragging one slider. Steps with the same key count as one, until `rest`. */
  push(next: T, key: string | null = null): void {
    if (next === this.now) return
    if (key === null || key !== this.key) {
      this.past.push(this.now)
      if (this.past.length > this.limit) this.past.shift()
    }
    this.key = key
    this.now = next
    this.future = []
  }

  /** Changes what is shown without a step to undo, for example while the camera moves. */
  replace(next: T): void {
    this.now = next
  }

  rest(): void {
    this.key = null
  }

  undo(): T {
    const last = this.past.pop()
    if (last !== undefined) {
      this.future.push(this.now)
      this.now = last
    }
    this.key = null
    return this.now
  }

  redo(): T {
    const next = this.future.pop()
    if (next !== undefined) {
      this.past.push(this.now)
      this.now = next
    }
    this.key = null
    return this.now
  }

  reset(start: T): void {
    this.past = []
    this.future = []
    this.key = null
    this.now = start
  }
}
