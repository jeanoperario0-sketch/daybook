/**
 * Holds an exclusive Web Lock for as long as the database is open, so a second
 * tab cannot load its own copy and overwrite the first tab's changes.
 * Resolves to a release function, or null when another tab holds the lock.
 */
export const acquireExclusiveWebLock =
  (name = 'daybook-database') =>
  (): Promise<(() => void) | null> =>
    new Promise((resolve, reject) => {
      const locks = (globalThis.navigator as Navigator | undefined)?.locks;
      if (!locks) {
        reject(
          new Error(
            'This browser does not support Web Locks, which Daybook needs to protect your data.',
          ),
        );
        return;
      }
      locks
        .request(name, { mode: 'exclusive', ifAvailable: true }, (lock) => {
          if (!lock) {
            resolve(null);
            return undefined;
          }
          return new Promise<void>((release) => resolve(release));
        })
        .catch(reject);
    });
