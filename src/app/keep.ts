// Keeps the open project and the own library in the browser, on this computer only.
const NAME = 'materialism'
const STORE = 'kept'

function open(): Promise<IDBDatabase> {
  return new Promise((done, failed) => {
    const request = indexedDB.open(NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => done(request.result)
    request.onerror = () => failed(request.error ?? new Error('The browser gave no storage'))
  })
}

async function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((done, failed) => {
      const t = db.transaction(STORE, mode)
      const request = work(t.objectStore(STORE))
      t.oncomplete = () => done(request.result)
      t.onerror = t.onabort = () => failed(t.error ?? new Error('The browser could not keep this'))
    })
  } finally {
    db.close()
  }
}

export const keep = (key: string, value: unknown): Promise<unknown> => run('readwrite', (s) => s.put(value, key))
export const kept = <T>(key: string): Promise<T | undefined> => run('readonly', (s) => s.get(key) as IDBRequest<T | undefined>)
export const forget = (key: string): Promise<unknown> => run('readwrite', (s) => s.delete(key))
