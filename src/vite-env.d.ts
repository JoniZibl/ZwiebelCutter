/** Versionsnummer (package.json + Git-Stand), von vite.config.ts eingesetzt */
declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  /** OAuth-Client-ID für die Google-Drive-Synchronisierung (öffentlich, kein Geheimnis) */
  readonly VITE_GOOGLE_CLIENT_ID?: string;
}
