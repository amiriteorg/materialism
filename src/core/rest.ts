// The graphics chip of a Mac can go to its slowest step in the middle of a picture and stay there for minutes, five times
// as slow. It is neither hot nor short of power then, and as soon as it had nothing to do for a moment it is fast again.
// So when samples suddenly take much longer than before, the picture waits for that moment.

/** How long the graphics chip has nothing to do, in ms. */
export const REST = 1000

/** Much longer than the fastest ones of the same picture. In the slow step it is two to six times as long. */
const SLOW = 1.8
/** Samples are counted together for so many ms, because one alone says little. */
const WINDOW = 600
const APART = { first: 3000, most: 240_000 }

export class Rests {
  private samples = 0
  private seen = 0
  private spent = 0
  private got = 0
  private best = Infinity
  private slow = 0
  private last = -Infinity
  private apart = APART.first
  /** How long a sample took before the last rest, until it is known whether that helped. */
  private before = 0

  /** Another view, of which nobody knows yet how long it takes. When the last one was slow at its end, that is how this one begins. */
  begin(samples: number, now: number): void {
    this.slow = this.slow > 0 ? 2 : 0
    this.best = Infinity
    this.before = 0
    this.again(samples, now)
    this.spent = this.got = 0
  }

  /** Goes on after a time that wasn't for samples: a rest, or what is done between two pictures of a film. */
  again(samples: number, now: number): void {
    this.samples = samples
    this.seen = now
  }

  /** So many samples are there now. Whether it is time for a rest. */
  at(samples: number, now: number): boolean {
    this.spent += now - this.seen
    this.got += samples - this.samples
    this.again(samples, now)
    if (this.spent < WINDOW || this.got <= 0) return false
    const each = this.spent / this.got
    this.spent = this.got = 0
    if (this.before > 0) {
      // Where a rest doesn't help, something else is the reason, such as another program. Then it is only tried now and then
      this.apart = each < this.before / 1.5 ? APART.first : Math.min(APART.most, this.apart * 2)
      this.before = 0
    }
    const isNew = this.best === Infinity
    if (!isNew) this.slow = each > this.best * SLOW ? this.slow + 1 : 0
    this.best = Math.min(this.best, each)
    if (this.slow < 2 || now - this.last < this.apart) return false
    this.last = now
    this.before = each
    this.slow = 0
    return true
  }
}
