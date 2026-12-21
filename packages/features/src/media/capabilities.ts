/** Browsers that can show a live camera inside the page. */
export const canUseLiveCamera = (): boolean =>
  typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function';
