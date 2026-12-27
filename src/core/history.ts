/** One step, with what there was before and after it. */
export interface Step<T> {
  before: T
  after: T
}

/** Undo and redo. A project is never changed in place, so every step can simply keep the whole of it. */
export class History<T> {
  private past: Step<T>[] = []
  private future: Step<T>[] = []
  private now: T
  private key: string | null = null
  private readonly limit: number
  private readonly carry: (to: T, now: T, step: Step<T>) => T

  /** `carry` can take along what was changed by `replace`, for example a camera that has moved since. */
  constructor(start: T, limit = 200, carry: (to: T, now: T, step: Step<T>) => T = (to) => to) {
    this.now = start
    this.limit = limit
    this.carry = carry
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
    const last = this.past.at(-1)
    if (last && key !== null && key === this.key) last.after = next
    else {
      this.past.push({ before: this.now, after: next })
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
    const step = this.past.pop()
    if (step) {
      this.future.push(step)
      this.now = this.carry(step.before, this.now, step)
    }
    this.key = null
    return this.now
  }

  redo(): T {
    const step = this.future.pop()
    if (step) {
      this.past.push(step)
      this.now = this.carry(step.after, this.now, step)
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
