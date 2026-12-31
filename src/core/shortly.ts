declare global {
  /** Read by our patches for MuTracer and its noise filter, see build-patches.ts. */
  var shortly: ((ms?: number) => Promise<unknown>) | undefined
}

/** Goes on a few ms later. In a tab that nobody looks at, the timers of a page only run once a second or less, but those of a worker go on. */
export const shortly = (ms = 0): Promise<unknown> =>
  new Promise((done) => {
    // Also in a hidden tab, where it is late: a worker may never start on a computer that has no room left
    const timer = setTimeout(done, ms)
    if (!document.hidden) return
    try {
      clock ??= new Worker(URL.createObjectURL(new Blob(['onmessage = (e) => setTimeout(() => e.ports[0].postMessage(0), e.data)'], { type: 'text/javascript' })))
      // Everyone who waits gets an answer of their own. If one woke the other, there would soon be thousands of questions
      const { port1, port2 } = new MessageChannel()
      port1.onmessage = (e) => {
        port1.close()
        clearTimeout(timer)
        done(e)
      }
      clock.postMessage(Math.max(8, ms), [port2])
    } catch {
      // The timer comes
    }
  })
let clock: Worker | undefined

globalThis.shortly = shortly
