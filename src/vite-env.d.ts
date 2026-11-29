/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Origin of the API Worker for native (Capacitor) builds; empty on the web. */
  readonly VITE_API_BASE?: string
}

declare const __APP_VERSION__: string
