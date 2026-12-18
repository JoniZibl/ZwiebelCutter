/**
 * Erzeugt beim Build den Service Worker (dist/sw.js): kleine Dateien werden
 * vorab gespeichert, große (WebAssembly, Modelle) beim ersten Gebrauch.
 */
import { createHash } from 'node:crypto';
import type { Plugin } from 'vite';

const PUBLIC_FILES = ['./', 'logo.svg', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png', 'icons/icon.svg'];
const MAX_PRECACHE = 2.5 * 1024 * 1024;

export function serviceWorker(): Plugin {
  return {
    name: 'zc-service-worker',
    apply: 'build',
    generateBundle(_opts, bundle) {
      const pre: string[] = [];
      for (const [name, out] of Object.entries(bundle)) {
        if (/\.(map|tflite)$/.test(name) || name.endsWith('.wasm')) continue;
        const size = out.type === 'chunk' ? out.code.length : typeof out.source === 'string' ? out.source.length : out.source.byteLength;
        if (size <= MAX_PRECACHE) pre.push(name);
      }
      pre.sort();
      const version = createHash('sha1').update(Object.keys(bundle).sort().join('|')).digest('hex').slice(0, 10);
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: swSource(version, [...PUBLIC_FILES, ...pre]) });
    },
  };
}

function swSource(version: string, precache: string[]) {
  return `// ZwiebelCutter Service Worker – automatisch erzeugt
const CACHE = 'zc-${version}';
const PRECACHE = ${JSON.stringify(precache)};
const scoped = (p) => new URL(p, self.registration.scope).href;

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.all(PRECACHE.map((p) => c.add(scoped(p)).catch(() => {}))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('zc-') && k !== CACHE && k !== 'zc-share').map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Teilen an ZwiebelCutter (Android): Dateien zwischenspeichern, dann die App öffnen
async function receiveShare(req) {
  try {
    const fd = await req.formData();
    const c = await caches.open('zc-share');
    let i = 0;
    for (const f of fd.getAll('media')) {
      if (typeof f === 'string') continue;
      await c.put(scoped('__share/' + Date.now() + '-' + i++), new Response(f, { headers: { 'content-type': f.type || 'application/octet-stream', 'x-name': encodeURIComponent(f.name || 'geteilt') } }));
    }
  } catch (e) {}
  return Response.redirect(scoped('./?shared=1'), 303);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method === 'POST' && url.pathname.endsWith('/share-target')) {
    e.respondWith(receiveShare(req));
    return;
  }
  if (req.method !== 'GET' || url.origin !== self.location.origin || req.headers.has('range')) return;
  // Seite: zuerst Netz (Updates), offline aus dem Speicher
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((r) => {
          if (r.ok) {
            const copy = r.clone();
            caches.open(CACHE).then((c) => c.put(scoped('./'), copy));
          }
          return r;
        })
        .catch(() => caches.match(scoped('./'), { ignoreVary: true }).then((r) => r || Response.error())),
    );
    return;
  }
  // Programmdateien: aus dem Speicher, sonst laden und merken
  e.respondWith(
    caches.match(req, { ignoreVary: true }).then(
      (hit) =>
        hit ||
        fetch(req).then((r) => {
          if (r.ok && r.type === 'basic') {
            const copy = r.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return r;
        }),
    ),
  );
});
`;
}
