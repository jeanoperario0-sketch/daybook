// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { createMemoryStore, createWebStorageStore, type KeyValueStore } from './key-value-store';

const contract = (name: string, make: () => KeyValueStore) => {
  describe(name, () => {
    let store: KeyValueStore;
    beforeEach(() => {
      window.localStorage.clear();
      store = make();
    });

    it('stores, reads and removes values', async () => {
      await store.set('theme', 'dark');
      expect(await store.get('theme')).toBe('dark');
      expect(await store.keys()).toEqual(['theme']);
      await store.remove('theme');
      expect(await store.get('theme')).toBeUndefined();
    });
  });
};

contract('memory store', createMemoryStore);
contract('web storage store', () => createWebStorageStore(window.localStorage));

describe('web storage store prefix', () => {
  it('ignores keys owned by other apps', async () => {
    window.localStorage.clear();
    window.localStorage.setItem('other', 'x');
    const store = createWebStorageStore(window.localStorage);
    await store.set('a', '1');
    expect(await store.keys()).toEqual(['a']);
  });
});
