// Keeps the open projects and the own library in the browser, on this computer only. Every tab has a project of its own.
// Its shapes and pictures never change once they are there, so after a step only the small rest has to be written.
import { newId } from '../core/id.ts'

const NAME = 'materialism'
const VERSION = 2
/** This many projects of closed tabs are kept. */
const MOST = 12

export interface Kept {
  id: string
  /** The project as plain data. */
  project: object
  /** What the shapes and pictures are called that belong to it. */
  large: string[]
  /** Whether it is saved in a file as it is. */
  filed: boolean
  sample: boolean
  /** Nobody has made anything in it yet, or it is the sample as it came. What an older version kept doesn't say it. */
  fresh?: boolean
  at: number
}

/** Stays open. A page that is being left has no time to open it first. */
let db: IDBDatabase | null = null
function open(): Promise<IDBDatabase> {
  return new Promise((done, failed) => {
    const request = indexedDB.open(NAME, VERSION)
    request.onupgradeneeded = () => {
      const stores = request.result.objectStoreNames
      for (const name of ['kept', 'projects', 'large']) if (!stores.contains(name)) request.result.createObjectStore(name)
    }
    request.onsuccess = () => {
      const opened = (db = request.result)
      const gone = (): void => void (db === opened && (db = null))
      opened.onclose = gone
      // A tab with a newer version is waiting
      opened.onversionchange = () => {
        gone()
        opened.close()
      }
      done(opened)
    }
    request.onerror = () => failed(request.error ?? new Error('The browser gave no storage'))
    request.onblocked = () => failed(new Error('Another tab still has an older Materialism open'))
  })
}

/** Everything in `work` happens, or nothing. It begins before this returns, unless nothing has been read yet. */
async function run<T>(stores: string[], mode: IDBTransactionMode, work: (store: (name: string) => IDBObjectStore, done: (value: T) => void, t: IDBTransaction) => void): Promise<T> {
  const from = db ?? (await open())
  return new Promise<T>((done, failed) => {
    const t = from.transaction(stores, mode)
    let result: T
    t.oncomplete = () => done(result)
    t.onerror = t.onabort = () => failed(t.error ?? new Error('The browser could not keep this'))
    work((name) => t.objectStore(name), (value) => (result = value), t)
  })
}

export const kept = <T>(key: string): Promise<T | undefined> =>
  run(['kept'], 'readonly', (store, done) => {
    const r = store('kept').get(key) as IDBRequest<T | undefined>
    r.onsuccess = () => done(r.result)
  })

/** Changes what is there now, which can be newer than what this tab has read. */
export const rework = <T>(key: string, change: (old: T | undefined) => T): Promise<T> =>
  run(['kept'], 'readwrite', (store, done) => {
    const r = store('kept').get(key) as IDBRequest<T | undefined>
    r.onsuccess = () => {
      const next = change(r.result)
      store('kept').put(next, key)
      done(next)
    }
  })

// Which project belongs to which tab

const lockName = (id: string): string => `${NAME} ${id}`

/** The newest date that a project here has. */
let latest = 0
const seen = (all: Kept[]): void => void (latest = Math.max(latest, ...all.map((x) => x.at)))
/** Later than all of them, also when the clock of the computer was set back. */
const later = (): number => (latest = Math.max(latest + 1, Date.now()))

/** Lets go of the project that this tab has, so that another tab can have it. */
let letGo = (): void => {}

/** True when no other tab has this project. This tab then has it until it takes another one or is closed. */
function take(id: string): Promise<boolean> {
  if (!navigator.locks) return Promise.resolve(true)
  return new Promise((done, failed) => {
    const asked = navigator.locks.request(lockName(id), { ifAvailable: true }, (lock) => {
      done(lock !== null)
      if (!lock) return
      letGo()
      return new Promise<void>((free) => (letGo = free))
    })
    asked.catch(failed)
  })
}

async function elsewhere(own: string): Promise<Set<string>> {
  const held = (await navigator.locks?.query())?.held ?? []
  return new Set(held.map((l) => l.name ?? '').filter((n) => n.startsWith(`${NAME} `) && n !== lockName(own)).map((n) => n.slice(NAME.length + 1)))
}

/** The shapes and pictures that this tab's project has in the browser already, as far as that is certain. */
let there = new Set<string>()
let turns = 0

/** A project as it is now. Until this tab had it, another one may have changed it. */
const newest = (id: string): Promise<Kept | undefined> =>
  run(['projects'], 'readonly', (store, done) => {
    const r = store('projects').get(id) as IDBRequest<Kept | undefined>
    r.onsuccess = () => done(r.result)
  })

/** The project that this tab had before it was loaded again, or else the newest one that isn't open in another tab. */
export async function claim(): Promise<{ id: string; last: (Kept & { get: <T>(name: string) => T | undefined }) | null }> {
  const all = await run<Kept[]>(['projects'], 'readonly', (store, done) => {
    const r = store('projects').getAll() as IDBRequest<Kept[]>
    r.onsuccess = () => done(r.result)
  })
  seen(all)
  const mine = sessionStorage.getItem(NAME)
  let found: Kept | undefined
  if (mine && all.some((x) => x.id === mine)) {
    // The page before this one may take a moment to let go of it. A copy of the tab never will
    for (let i = 0; i < 10; i++) {
      if (await take(mine)) {
        found = await newest(mine)
        break
      }
      await new Promise((done) => setTimeout(done, 100))
    }
  }
  for (const x of all.sort((a, b) => b.at - a.at)) {
    if (found) break
    if (await take(x.id)) found = await newest(x.id)
  }
  const id = found?.id ?? newId('p')
  if (!found) await take(id)
  sessionStorage.setItem(NAME, id)
  if (!found) return { id, last: null }
  const names = found.large
  there = new Set(names)
  const large = new Map<string, unknown>()
  await run<void>(['large'], 'readonly', (store) => {
    for (const name of names) {
      const r = store('large').get(name)
      r.onsuccess = () => void large.set(name, r.result)
    }
  })
  return { id, last: { ...found, get: <T>(name: string) => large.get(name) as T | undefined } }
}

/** Gives this tab a project of its own in place of the one that it has claimed. */
export async function another(): Promise<string> {
  const before = sessionStorage.getItem(NAME)
  // That one was open until now. Of the projects of closed tabs the oldest go first, so it counts as the newest
  if (before) {
    await run<void>(['projects'], 'readwrite', (store) => {
      const r = store('projects').getAll() as IDBRequest<Kept[]>
      r.onsuccess = () => {
        seen(r.result)
        const own = r.result.find((x) => x.id === before)
        if (own) store('projects').put({ ...own, at: later() } satisfies Kept, before)
      }
    }).catch(() => {
      // As the oldest one it would go first. So this tab holds on to it for as long as it is open
      letGo = () => {}
    })
  }
  const id = newId('p')
  await take(id)
  sessionStorage.setItem(NAME, id)
  there = new Set()
  return id
}

/** Writes a project, and those of its shapes and pictures that aren't there yet. */
export async function keep(project: Omit<Kept, 'at' | 'large'>, large: Map<string, unknown>): Promise<void> {
  const names = [...large.keys()]
  const turn = ++turns
  await run<void>(['projects', 'large'], 'readwrite', (store, _, t) => {
    store('projects').put({ ...project, large: names, at: later() } satisfies Kept, project.id)
    for (const [name, value] of large) if (!there.has(name)) store('large').put(value, name)
    // Without waiting for an answer, because the page may be gone by then
    t.commit()
  })
  // A later one can be on its way already, with other shapes. Then the next one writes them all again
  there = new Set(turn === turns ? names : [])
  await tidy(project.id)
}

/** What no project needs any more goes. So do the projects of closed tabs that are saved in a file, or very old. */
async function tidy(own: string): Promise<void> {
  const busy = await elsewhere(own)
  await run<void>(['projects', 'large'], 'readwrite', (store) => {
    const all = store('projects').getAll() as IDBRequest<Kept[]>
    all.onsuccess = () => {
      seen(all.result)
      const others = all.result.filter((x) => x.id !== own).sort((a, b) => b.at - a.at)
      // Those that are open in other tabs don't count
      let closed = 0
      const stay = others.filter((x) => busy.has(x.id) || (!x.filed && closed++ < MOST))
      for (const x of others) if (!stay.includes(x)) store('projects').delete(x.id)
      const needed = new Set(all.result.filter((x) => x.id === own || stay.includes(x)).flatMap((x) => x.large))
      const keys = store('large').getAllKeys() as IDBRequest<string[]>
      keys.onsuccess = () => {
        for (const name of keys.result) if (!needed.has(name)) store('large').delete(name)
      }
    }
  })
}
