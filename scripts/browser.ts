// Opens a page of the development server in the Chrome that is on this computer, on its real graphics card.
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import type { Browser, Page } from 'playwright-core'
import { createServer } from 'vite'
import type { ViteDevServer } from 'vite'

export interface Open {
  page: Page
  browser: Browser
  server: ViteDevServer
  errors: string[]
  close(): Promise<void>
}

/** Which browser the tests use, such as BROWSER=msedge. A Windows laptop with two graphics cards needs BROWSER_FLAGS=--force-high-performance-gpu for the faster one. */
export const LAUNCH = { channel: process.env.BROWSER ?? 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', ...(process.env.BROWSER_FLAGS?.split(' ').filter(Boolean) ?? [])] }
/** What Chrome says about every program on Windows that asks for the faster graphics card. */
export const isKnown = (said: string): boolean => said.includes('The powerPreference option is currently ignored')

export async function openPage(path: string, size = { width: 1440, height: 900 }, scale = 1): Promise<Open> {
  const server = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), server: { port: 0, host: '127.0.0.1', hmr: false, watch: null }, logLevel: 'error' })
  await server.listen()
  const { port } = server.httpServer!.address() as { port: number }
  const browser = await chromium.launch(LAUNCH)
  const page = await (await browser.newContext({ viewport: size, deviceScaleFactor: scale })).newPage()
  const errors: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`)
  })
  page.on('pageerror', (e) => errors.push(`error: ${e.message}`))
  await page.goto(`http://127.0.0.1:${port}/${path}`)
  return {
    page,
    browser,
    server,
    errors,
    async close() {
      await browser.close()
      await server.close()
    },
  }
}
