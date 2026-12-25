import type { Page } from "./model";

type CachedEntry = {
  key: string;
  version: number;
  page: Page;
  at: number;
};

const DB_NAME = "yarnomancy-pages-v1";
const STORE_NAME = "pages";
const MAX_MEM = 500;

const mem = new Map<string, CachedEntry>();
let dbPromise: Promise<IDBDatabase | null> | undefined;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  if (typeof indexedDB === "undefined") {
    dbPromise = Promise.resolve(null);
    return dbPromise;
  }
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "key" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

export function cacheKey(
  editionKey: string,
  frozen: boolean,
  id: string,
  isLibrary: boolean,
): string {
  if (isLibrary) {
    return frozen ? `frozen:${editionKey}:${id}` : `library:${id}`;
  }
  return `edition:${editionKey}:${id}`;
}

function touchMem(entry: CachedEntry) {
  mem.delete(entry.key);
  mem.set(entry.key, entry);
  if (mem.size > MAX_MEM) {
    const oldest = mem.keys().next().value;
    if (oldest) mem.delete(oldest);
  }
}

export function getCachedSync(key: string, version: number): Page | undefined {
  const hit = mem.get(key);
  if (!hit || hit.version !== version) return undefined;
  touchMem(hit);
  return hit.page;
}

export async function getManyCached(
  items: { key: string; version: number }[],
): Promise<Map<string, Page>> {
  const out = new Map<string, Page>();
  const needIdb: { key: string; version: number }[] = [];
  for (const item of items) {
    const hit = getCachedSync(item.key, item.version);
    if (hit) out.set(item.key, hit);
    else needIdb.push(item);
  }
  if (!needIdb.length) return out;
  const db = await openDb();
  if (!db) return out;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      let left = needIdb.length;
      for (const item of needIdb) {
        const req = store.get(item.key);
        req.onsuccess = () => {
          const rec = req.result as CachedEntry | undefined;
          if (rec && rec.version === item.version && rec.page) {
            const entry: CachedEntry = {
              key: item.key,
              version: rec.version,
              page: { ...rec.page, loaded: true },
              at: Date.now(),
            };
            touchMem(entry);
            out.set(item.key, entry.page);
          }
          if (--left === 0) resolve(out);
        };
        req.onerror = () => {
          if (--left === 0) resolve(out);
        };
      }
      tx.onerror = () => resolve(out);
      tx.onabort = () => resolve(out);
    } catch {
      resolve(out);
    }
  });
}

export function putCached(
  entries: { key: string; version: number; page: Page }[],
): void {
  if (!entries.length) return;
  const now = Date.now();
  const records: CachedEntry[] = entries.map((e) => {
    const rec: CachedEntry = {
      key: e.key,
      version: e.version,
      page: { ...e.page, loaded: true },
      at: now,
    };
    touchMem(rec);
    return rec;
  });
  void openDb().then((db) => {
    if (!db) return;
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      for (const rec of records) store.put(rec);
    } catch {
      // Cache persistence is best-effort; memory cache still serves the session.
    }
  });
}
