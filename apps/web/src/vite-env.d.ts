/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
  /** The app's version from package.json; undefined in unit tests. */
  readonly APP_VERSION?: string;
  readonly APP_BUILD?: number;
}
