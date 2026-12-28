// How large the quick picture is that you see while something moves. It has to be ready about 30 times a second, and how
// large it can be for that depends on the graphics card.

/** Pixels to begin with, and never fewer than the least. */
export const AREA = { first: 250_000, least: 60_000 }

/** The next number of pixels, from the time in milliseconds that each of the last pictures took. */
export function nextArea(area: number, times: readonly number[]): number {
  if (times.length < 5) return area
  const usual = [...times].sort((a, b) => a - b)[times.length >> 1]!
  if (usual > 40) return Math.max(AREA.least, area * Math.max(0.3, 30 / usual))
  // Screens show a picture every 17 or 8 ms, so with a little more it may at once take twice as long
  return usual < 20 ? area * 1.25 : area
}
