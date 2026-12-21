/**
 * Small string key-value storage for preferences such as theme or last-opened page.
 * Not for journal content: personal records belong in the database package.
 */
export interface KeyValueStore {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
  keys(): Promise<readonly string[]>;
}

/** Store backed by a Map. Used in tests and as a fallback when no persistent store exists. */
export const createMemoryStore = (): KeyValueStore => {
  const values = new Map<string, string>();
  return {
    get: async (key) => values.get(key),
    set: async (key, value) => {
      values.set(key, value);
    },
    remove: async (key) => {
      values.delete(key);
    },
    keys: async () => [...values.keys()],
  };
};

/** Store backed by a Web Storage object (window.localStorage), with all keys under a prefix. */
export const createWebStorageStore = (storage: Storage, prefix = 'daybook:'): KeyValueStore => ({
  get: async (key) => storage.getItem(prefix + key) ?? undefined,
  set: async (key, value) => storage.setItem(prefix + key, value),
  remove: async (key) => storage.removeItem(prefix + key),
  keys: async () => {
    const result: string[] = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key?.startsWith(prefix)) result.push(key.slice(prefix.length));
    }
    return result;
  },
});
