// Runs a file of browser code against the lab page and saves the pictures it returns:
// node scripts/run-lab.ts code.js folder
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openPage } from './browser.ts'

const [file, folder] = process.argv.slice(2) as [string, string]
mkdirSync(folder, { recursive: true })
const o = await openPage('lab.html', { width: 900, height: 600 })
await o.page.waitForFunction(() => 'lab' in window)
await o.page.exposeFunction('save', (name: string, url: string) => writeFileSync(join(folder, name), Buffer.from(url.split(',')[1]!, 'base64')))
await o.page.exposeFunction('say', (text: string) => console.log(text))
try {
  await o.page.evaluate(`(async () => { ${readFileSync(file, 'utf8')} })()`)
} finally {
  console.log(o.errors.filter((e) => !e.includes('404')).slice(0, 8).join('\n'))
  await o.close()
}
