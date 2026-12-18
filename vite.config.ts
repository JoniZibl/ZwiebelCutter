import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  worker: { format: 'es' },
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
