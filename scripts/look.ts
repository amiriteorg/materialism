// Opens the program, does a few things and takes pictures of the window: node scripts/look.ts folder [steps.js] [width] [height]
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from 'playwright-core'
import { openPage } from './browser.ts'

const [folder, steps, width = '1440', height = '900'] = process.argv.slice(2) as [string, string | undefined, string?, string?]
mkdirSync(folder, { recursive: true })
const o = await openPage('', { width: Number(width), height: Number(height) })
const shot = async (name: string): Promise<void> => void (await o.page.screenshot({ path: join(folder, `${name}.png`) }))
try {
  await o.page.waitForFunction(() => document.querySelectorAll('.part').length > 5, undefined, { timeout: 60000 })
  const run = steps
    ? (new Function('page', 'shot', 'say', `return (async () => { ${readFileSync(steps, 'utf8')} })()`) as (p: Page, s: typeof shot, say: typeof console.log) => Promise<void>)
    : async (page: Page) => {
        await page.waitForTimeout(12000)
        await shot('first')
      }
  await run(o.page, shot, console.log)
} catch (e) {
  console.log(String(e))
  await shot('failed')
} finally {
  console.log(o.errors.slice(0, 10).join('\n'))
  await o.close()
}
