/**
 * Minimal promise wrapper over IndexedDB, shared by the encrypted vault and the
 * encrypted database image. Values use structured clone, so CryptoKey objects
 * and typed arrays are stored as they are.
 */
export interface IdbStore {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

const request = <T>(req: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed.'));
  });

const connections = new Map<string, Promise<IDBDatabase>>();

const openDatabase = (factory: IDBFactory, name: string, stores: readonly string[]) => {
  const cacheKey = `${name}:${stores.join(',')}`;
  let pending = connections.get(cacheKey);
  if (!pending) {
    pending = new Promise<IDBDatabase>((resolve, reject) => {
      const open = factory.open(name, 1);
      open.onupgradeneeded = () => {
        for (const store of stores) {
          if (!open.result.objectStoreNames.contains(store)) open.result.createObjectStore(store);
        }
      };
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error ?? new Error(`Cannot open IndexedDB "${name}".`));
      open.onblocked = () => reject(new Error(`IndexedDB "${name}" is blocked by another tab.`));
    });
    connections.set(cacheKey, pending);
    pending.catch(() => connections.delete(cacheKey));
  }
  return pending;
};

/** Opens (and creates on first use) one object store in an IndexedDB database. */
export const createIdbStore = (
  databaseName: string,
  storeName: string,
  factory: IDBFactory = globalThis.indexedDB,
): IdbStore => {
  const run = async <T>(
    mode: IDBTransactionMode,
    action: (store: IDBObjectStore) => IDBRequest<T>,
  ) => {
    const db = await openDatabase(factory, databaseName, [storeName]);
    const tx = db.transaction(storeName, mode, { durability: 'strict' });
    const result = request(action(tx.objectStore(storeName)));
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed.'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted.'));
    });
    return result;
  };
  return {
    get: <T>(key: string) => run('readonly', (store) => store.get(key)) as Promise<T | undefined>,
    put: async (key, value) => {
      await run('readwrite', (store) => store.put(value, key));
    },
    delete: async (key) => {
      await run('readwrite', (store) => store.delete(key));
    },
    keys: async () =>
      (await run('readonly', (store) => store.getAllKeys())).map((key) => String(key)),
  };
};

/** In-memory IdbStore for tests. */
export const createMemoryIdbStore = (): IdbStore => {
  const values = new Map<string, unknown>();
  return {
    get: async <T>(key: string) => values.get(key) as T | undefined,
    put: async (key, value) => {
      values.set(key, structuredClone(value));
    },
    delete: async (key) => {
      values.delete(key);
    },
    keys: async () => [...values.keys()],
  };
};
