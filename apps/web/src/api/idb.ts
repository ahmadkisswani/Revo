/**
 * A very small key–value store on IndexedDB, for the saved copy of the app's data (ADR 0069).
 * IndexedDB, not localStorage: it doesn't block the page while it reads or writes, and it can
 * hold a few megabytes. Any failure (private mode, storage full, old browser) acts as "nothing
 * saved", so the app simply loads from the network as before.
 */
export interface KeyValueStore {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
  del(key: string): Promise<void>;
}

const DB = "revo-cache";
const STORE = "kv";

let opened: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("blocked"));
  }).catch((error) => {
    opened = null;
    throw error;
  });
  return opened;
}

function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const request = work(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(request.result);
        tx.onerror = tx.onabort = () => reject(tx.error);
      }),
  );
}

export const idbStore: KeyValueStore = {
  get: (key) =>
    run<unknown>("readonly", (store) => store.get(key)).then(
      (value) => (typeof value === "string" ? value : undefined),
      () => undefined,
    ),
  set: (key, value) => run("readwrite", (store) => store.put(value, key)).then(() => undefined),
  del: (key) =>
    run("readwrite", (store) => store.delete(key)).then(
      () => undefined,
      () => undefined,
    ),
};

/** For tests and for browsers without IndexedDB. */
export function memoryStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get: async (key) => data.get(key),
    set: async (key, value) => void data.set(key, value),
    del: async (key) => void data.delete(key),
  };
}
