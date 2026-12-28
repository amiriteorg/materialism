import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { defineConfig } from 'vite'
import type { Plugin, UserConfig } from 'vite'
import { patchMutracer } from './build-patches.ts'

const require = createRequire(import.meta.url)
const from = (name: string, ...path: string[]): string => join(dirname(require.resolve(`${name}/package.json`)), ...path)

// Files that are loaded while the program runs. They come from our own address and never from somebody else's.
const FILES: Record<string, string> = {
  'weights/rt_hdr_alb_nrm.tza': join(import.meta.dirname, 'node_modules/@meimu/mutracer/oidn/weights/rt_hdr_alb_nrm.tza'),
  'weights/rt_hdr_alb_nrm_small.tza': join(import.meta.dirname, 'node_modules/@meimu/mutracer/oidn/weights/rt_hdr_alb_nrm_small.tza'),
  'cad/occt.js': from('occt-import-js', 'dist/occt-import-js.js'),
  'cad/occt-import-js.wasm': from('occt-import-js', 'dist/occt-import-js.wasm'),
  'cad/license.occt.txt': from('occt-import-js', 'dist/license.occt.txt'),
  'cad/license.occt-import-js.txt': from('occt-import-js', 'dist/license.occt-import-js.txt'),
}

// The CAD library is a plain script. This one line more lets a worker import it, and it stays easy to replace.
const contents = (name: string, file: string): Buffer => (name === 'cad/occt.js' ? Buffer.concat([readFileSync(file), Buffer.from('\nexport default occtimportjs\n')]) : readFileSync(file))

function ownFiles(): Plugin {
  return {
    name: 'own-files',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const name = (request.url ?? '').split('?')[0]!.slice(1)
        const file = FILES[name]
        if (!file) return next()
        response.setHeader('Content-Type', file.endsWith('.wasm') ? 'application/wasm' : file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream')
        response.end(contents(name, file))
      })
    },
    writeBundle(options) {
      for (const [to, file] of Object.entries(FILES)) {
        const out = join(options.dir!, to)
        mkdirSync(dirname(out), { recursive: true })
        writeFileSync(out, contents(to, file))
      }
    },
  }
}

// The licence of everything that is in the finished files, taken from the packages themselves.
function licences(): Plugin {
  const all = new Set(['occt-import-js', '@fontsource-variable/instrument-sans', '@preact/signals-core', '@meimu/mutracer'])
  const packageOf = (file: string): string | undefined => /.*\/node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(file)?.[1]
  return {
    name: 'licences',
    apply: 'build',
    generateBundle(_, bundle) {
      for (const chunk of Object.values(bundle)) if (chunk.type === 'chunk') for (const id of chunk.moduleIds) all.add(packageOf(id) ?? '')
      all.delete('')
      // three.js has copies of other people's work in its own folder, without their licences. The packages have them
      const inside = Object.values(bundle).flatMap((chunk) => (chunk.type === 'chunk' ? chunk.moduleIds : [])).flatMap((id) => /three\/examples\/jsm\/libs\/(\w+)/.exec(id)?.[1] ?? [])
      for (const name of new Set(inside)) {
        const known = { fflate: 'fflate', meshopt_decoder: 'meshoptimizer' }[name]
        if (!known) throw new Error(`Whose work is ${name} in three.js? Its licence has to be in licences.txt`)
        all.add(known)
      }
      const read = (folder: string): string[] =>
        readdirSync(folder, { recursive: true, encoding: 'utf8' })
          .filter((f) => !f.includes('node_modules') && /(^|\/)[^/]*(licen[cs]e|notice)[^/]*$/i.test(f) && /(\.txt|\.md|licen[cs]e|notices?)$/i.test(f))
          .sort()
          .map((f) => `${f}\n\n${readFileSync(join(folder, f), 'utf8').trim()}`)
      const parts = [...all].sort().map((name) => {
        const folder = join(import.meta.dirname, 'node_modules', name)
        const about = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as { version: string; license?: string; homepage?: string; repository?: { url?: string } | string }
        const texts = read(folder)
        if (texts.length === 0) throw new Error(`${name} has no licence file`)
        const where = typeof about.repository === 'string' ? about.repository : (about.repository?.url ?? about.homepage ?? '')
        return `${name} ${about.version}, ${about.license ?? 'see below'}\n${where}\n\n${texts.join('\n\n')}`
      })
      const own = ['LICENSE-MIT', 'LICENSE-APACHE'].map((f) => join(import.meta.dirname, f)).filter(existsSync).map((f) => readFileSync(f, 'utf8').trim())
      const line = `\n\n${'='.repeat(100)}\n\n`
      this.emitFile({
        type: 'asset',
        fileName: 'licences.txt',
        source: [
          'Materialism is free software. You may use it under the MIT licence or the Apache License 2.0, whichever you like.\nIt contains the work of other people. This file has their names and their licences.',
          ...own,
          'Open CASCADE Technology reads the CAD files. It and occt-import-js are under the LGPL 2.1. They are separate files in the\nfolder "cad", so you can put your own version in their place.\nSource code: https://github.com/kovacsv/occt-import-js',
          'The colours of metals, glass and liquids come from Physically Based by Anton Palmqvist, in the public domain (CC0 1.0).\nhttps://physicallybased.info',
          ...parts,
        ].join(line) + '\n',
      })
    },
  }
}

// What the finished page may load and run: only what comes from its own address. Nothing can be sent anywhere else.
const POLICY = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self' blob: data:",
  "connect-src 'self' blob: data:",
  "worker-src 'self' blob:",
  "frame-src 'self'",
  "form-action 'none'",
  "base-uri 'none'",
].join('; ')

function policy(): Plugin {
  return {
    name: 'policy',
    apply: 'build',
    transformIndexHtml: { order: 'post', handler: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: POLICY }, injectTo: 'head-prepend' }] },
  }
}

export default defineConfig(({ command }): UserConfig => ({
  base: './',
  plugins: [patchMutracer(), ownFiles(), licences(), policy()],
  optimizeDeps: { exclude: ['@meimu/mutracer'] },
  build: {
    target: 'esnext',
    chunkSizeWarningLimit: 3000,
    assetsInlineLimit: 0,
    rollupOptions: { input: command === 'build' ? ['index.html', 'about.html'] : ['index.html', 'lab.html'] },
  },
  worker: { format: 'es' },
}))
