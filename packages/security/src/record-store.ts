import type { IdbStore } from '@daybook/storage';

/** Persists the device-sealed key vault as one opaque string. */
export interface SecretRecordStore {
  read(): Promise<string | undefined>;
  write(value: string): Promise<void>;
  clear(): Promise<void>;
}

export const createIdbRecordStore = (store: IdbStore, key = 'vault'): SecretRecordStore => ({
  read: () => store.get<string>(key),
  write: (value) => store.put(key, value),
  clear: () => store.delete(key),
});

export const createMemoryRecordStore = (): SecretRecordStore & { peek(): string | undefined } => {
  let value: string | undefined;
  return {
    read: async () => value,
    write: async (next) => {
      value = next;
    },
    clear: async () => {
      value = undefined;
    },
    peek: () => value,
  };
};
