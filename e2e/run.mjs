/**
 * Führt die Browser-Tests nacheinander aus (Chromium über Playwright).
 * Startet bei Bedarf selbst den Vite-Entwicklungsserver auf Port 5173.
 *
 *   node e2e/run.mjs              alle Tests
 *   node e2e/run.mjs scrub mob    nur diese
 *
 * Ein Test gilt als fehlgeschlagen bei Exit-Code ≠ 0, einer Zeile „FAIL …“
 * oder einem unbehandelten Seitenfehler („[pageerror]“). Fehlgeschlagene
 * Tests werden einmal wiederholt (Zeitprobleme auf langsamen Rechnern).
 */
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const base = process.env.ZC_BASE || 'http://localhost:5173/';
const only = process.argv.slice(2);
const specs = readdirSync(join(here, 'specs'))
  .filter((f) => f.endsWith('.cjs'))
  .map((f) => f.slice(0, -4))
  .filter((n) => !only.length || only.includes(n))
  .sort();

// Lizenzliste wird sonst nur beim Bauen erzeugt (Test „legal“ braucht sie)
if (!existsSync(join(root, 'public', 'licenses.txt'))) {
  await new Promise((r) => spawn(process.execPath, [join(root, 'scripts', 'build-licenses.mjs')], { cwd: root, stdio: 'inherit' }).on('close', r));
}

if (!existsSync(join(here, '.media', 'mc', 'person.mp4'))) {
  console.error('Testmedien fehlen – zuerst: node e2e/make-media.mjs');
  process.exit(2);
}

async function up() {
  try {
    const r = await fetch(base);
    return r.ok;
  } catch {
    return false;
  }
}

let server = null;
if (!(await up())) {
  server = spawn('npx', ['vite', '--port', '5173', '--strictPort'], { cwd: root, stdio: 'ignore', detached: true });
  for (let i = 0; i < 60 && !(await up()); i++) await new Promise((r) => setTimeout(r, 500));
  if (!(await up())) {
    console.error('Entwicklungsserver startet nicht');
    process.exit(2);
  }
  // erster Aufruf lässt Vite die Abhängigkeiten vorbereiten
  await fetch(base + 'src/main.tsx').catch(() => {});
}

function run(name) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    let out = '';
    const p = spawn(process.execPath, [join(here, 'specs', name + '.cjs')], { cwd: here, env: { ...process.env, ZC_BASE: base } });
    const timer = setTimeout(() => p.kill('SIGKILL'), 400_000);
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (out += d));
    p.on('close', (code) => {
      clearTimeout(timer);
      const problems = out.split('\n').filter((l) => /^FAIL\b|\[pageerror\]/.test(l.trim()));
      resolve({ name, ok: code === 0 && !problems.length, code, problems, out, secs: ((Date.now() - t0) / 1000).toFixed(0) });
    });
  });
}

const results = [];
for (const name of specs) {
  let r = await run(name);
  if (!r.ok) {
    console.log(`↻ ${name} wiederholen …`);
    r = await run(name);
  }
  results.push(r);
  writeFileSync(join(here, '.out', `${name}.log`), r.out);
  console.log(`${r.ok ? '✓' : '✗'} ${name} (${r.secs} s)`);
  if (!r.ok) {
    // Auf GitHub das ganze Protokoll zeigen – die Artefakte sind nicht immer erreichbar
    if (process.env.CI) console.log(`::group::Protokoll ${name}\n${r.out}\n::endgroup::`);
    console.log(r.problems.length ? r.problems.join('\n') : r.out.split('\n').slice(-25).join('\n'));
  }
}
if (server) {
  try {
    process.kill(-server.pid);
  } catch {
    /* schon beendet */
  }
}
const failed = results.filter((r) => !r.ok);
writeFileSync(join(here, '.out', 'summary.txt'), results.map((r) => `${r.ok ? 'ok  ' : 'FAIL'} ${r.name} ${r.secs}s`).join('\n') + '\n');
console.log(`\n${results.length - failed.length}/${results.length} Tests bestanden`);
process.exit(failed.length ? 1 : 0);
