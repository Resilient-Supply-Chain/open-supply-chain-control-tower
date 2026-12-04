/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Google Apps Script /exec URL for the anonymous play log; unset = no logging. */
  readonly VITE_LOG_ENDPOINT?: string;
}

/** package.json version, injected by vite.config.ts. */
declare const __APP_VERSION__: string;
