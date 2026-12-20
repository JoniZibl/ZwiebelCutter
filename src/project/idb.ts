/** Minimaler Promise-Wrapper für IndexedDB (keine externe Abhängigkeit) */

const DB_NAME = 'zwiebelcutter';
const DB_VERSION = 2;
export type StoreName = 'projects' | 'handles' | 'thumbs' | 'waveforms' | 'meta' | 'fonts';

let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB nicht verfügbar'));
    // Manche abgesicherten Rahmen antworten nie – dann nach 4 s aufgeben
    const timer = setTimeout(() => reject(new Error('IndexedDB antwortet nicht')), 4000);
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of ['projects', 'handles', 'thumbs', 'waveforms', 'meta', 'fonts']) {
        if (!db.objectStoreNames.contains(s)) db.createObjectStore(s);
      }
    };
    req.onsuccess = () => (clearTimeout(timer), resolve(req.result));
    req.onerror = () => (clearTimeout(timer), reject(req.error));
  });
  return dbPromise;
}

function wrap<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function idbGet<T>(store: StoreName, key: string): Promise<T | undefined> {
  const db = await open();
  return wrap(db.transaction(store).objectStore(store).get(key));
}

export async function idbPut(store: StoreName, key: string, value: unknown): Promise<void> {
  const db = await open();
  await wrap(db.transaction(store, 'readwrite').objectStore(store).put(value, key));
}

export async function idbDel(store: StoreName, key: string): Promise<void> {
  const db = await open();
  await wrap(db.transaction(store, 'readwrite').objectStore(store).delete(key));
}

export async function idbKeys(store: StoreName): Promise<string[]> {
  const db = await open();
  return (await wrap(db.transaction(store).objectStore(store).getAllKeys())) as string[];
}
