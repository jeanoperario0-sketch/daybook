import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(() => cleanup());

// Screens load data asynchronously through the encrypted database; allow for a slow machine.
configure({ asyncUtilTimeout: 3000 });

// jsdom has no matchMedia; platform detection and responsive code read it.
if (!window.matchMedia) {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
}

// jsdom does not implement scrolling.
window.scrollTo = () => {};

// Attachments are shown through object URLs. jsdom has none, and Vitest's stand-in
// cannot read jsdom Blobs, so tests get plain placeholders.
let nextObjectUrl = 0;
URL.createObjectURL = () => `blob:daybook-test/${(nextObjectUrl += 1)}`;
URL.revokeObjectURL = () => undefined;
