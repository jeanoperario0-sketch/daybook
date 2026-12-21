/**
 * Whether a new version of Daybook is waiting to take over. The service worker
 * never swaps versions under an open page: the person chooses when to reload.
 */
type Listener = () => void;

let ready = false;
let dismissed = false;
let apply: () => Promise<void> = async () => undefined;
const listeners = new Set<Listener>();

const notify = () => {
  for (const listener of listeners) listener();
};

export const updateState = {
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  /** True while an update is waiting and the person has not chosen "Later". */
  visible(): boolean {
    return ready && !dismissed;
  },
  /** Called by the registration when the new version has finished downloading. */
  offer(reload: () => Promise<void>): void {
    apply = reload;
    ready = true;
    dismissed = false;
    notify();
  },
  /** Activates the waiting version and reloads the page into it. */
  async reload(): Promise<void> {
    await apply();
  },
  /** Hides the notice. The new version starts the next time Daybook is opened. */
  later(): void {
    dismissed = true;
    notify();
  },
};
