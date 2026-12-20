import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { serviceWorker } from './sw-plugin';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

// Versionsnummer für „Fehler melden“: package.json + Git-Stand
const pkgVersion = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version as string;
let gitSha = '';
try {
  gitSha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
} catch {
  /* kein Git */
}

export default defineConfig({
  plugins: [react(), tailwindcss(), serviceWorker()],
  define: { __APP_VERSION__: JSON.stringify(gitSha ? `${pkgVersion}+${gitSha}` : pkgVersion) },
  worker: { format: 'es' },
  // FFmpeg.wasm startet einen eigenen Worker per import.meta.url – nicht vorbündeln
  optimizeDeps: { exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util'] },
  server: {
    // Cross-Origin-Isolation ermöglicht SharedArrayBuffer (z. B. für FFmpeg.wasm in späteren Phasen)
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
  preview: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
  // relative Pfade: läuft unter jedem Unterpfad (GitHub Pages, Artefakt-Link, lokal)
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
