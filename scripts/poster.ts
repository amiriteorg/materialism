// Makes the finished picture that covers the sample until the real one is as clean: node scripts/poster.ts
// It shows half as much again as the saved picture, because the window does so too.
import { writeFileSync } from 'node:fs'
import { openPage } from './browser.ts'

const o = await openPage('')
await o.page.waitForFunction(() => document.querySelectorAll('.part').length > 5, undefined, { timeout: 60000 })
const data = (await o.page.evaluate(`import('/src/app/store.ts').then(async (s) => {
  const blob = await s.theStage().take(s.project.value, { width: 2400, height: 1600, around: 1.5, samples: 800, transparent: false, type: 'image/webp', quality: 0.82 })
  return new Promise((done) => { const r = new FileReader(); r.onload = () => done(r.result); r.readAsDataURL(blob) })
})`)) as string
await o.close()
const bytes = Buffer.from(data.split(',')[1]!, 'base64')
writeFileSync(new URL('../public/samples/radio.webp', import.meta.url), bytes)
console.log(`${Math.round(bytes.length / 1000)} kB`)
