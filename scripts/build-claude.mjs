#!/usr/bin/env node
/**
 * Baut den Helfer für die Claude-Steuerung in public/claude/:
 *  - zwiebelcutter-mcp.mjs  (für Claude Code und andere MCP-Programme)
 *  - zwiebelcutter.mcpb     (Erweiterung für Claude Desktop: Doppelklick → Installieren)
 * Ohne Abhängigkeiten: das ZIP wird hier selbst geschrieben (unkomprimiert, mit CRC-32).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'claude');
mkdirSync(out, { recursive: true });

const server = readFileSync(join(root, 'mcp', 'server', 'index.mjs'));
const { VERSION, TOOLS } = await import(new URL('../mcp/server/index.mjs', import.meta.url).href);

const manifest = {
  manifest_version: '0.3',
  name: 'zwiebelcutter',
  display_name: 'ZwiebelCutter',
  version: VERSION,
  description: 'Claude bedient den Videoeditor ZwiebelCutter im Browser: schneiden, Untertitel, Musik, Export.',
  long_description:
    'Verbindet Claude mit dem ZwiebelCutter-Tab (https://jonizibl.github.io/ZwiebelCutter/), der auf diesem Computer offen ist. ' +
    'Claude kann dann das Projekt lesen, über Text schneiden, Pausen und Füllwörter entfernen, Untertitel und Zooms setzen, Musik anpassen, Dateien importieren und Videos exportieren. ' +
    'Der Helfer läuft nur lokal (127.0.0.1) und nimmt nur Verbindungen der ZwiebelCutter-Seite an. Im ZwiebelCutter unter Hilfe → Claude-Steuerung einschalten.',
  author: { name: 'Jonathan Zibler', url: 'https://github.com/JoniZibl' },
  homepage: 'https://jonizibl.github.io/ZwiebelCutter/',
  repository: { type: 'git', url: 'https://github.com/JoniZibl/ZwiebelCutter.git' },
  icon: 'icon.png',
  server: {
    type: 'node',
    entry_point: 'server/index.mjs',
    mcp_config: { command: 'node', args: ['${__dirname}/server/index.mjs'], env: { ZWIEBEL_CLIENT: 'Claude Desktop' } },
  },
  tools: TOOLS.map((t) => ({ name: t.name, description: t.description.split('. ')[0].replace(/\.$/, '') + '.' })),
  keywords: ['video', 'editor', 'schnitt', 'untertitel', 'zwiebelcutter'],
  license: 'GPL-3.0-or-later',
  compatibility: { platforms: ['darwin', 'win32', 'linux'], runtimes: { node: '>=18.0.0' } },
};

// ---------------------------------------------------------------- ZIP (store)

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zip(files) {
  const parts = [];
  const central = [];
  let offset = 0;
  // feste Zeit (1.1.2025), damit der Build reproduzierbar ist
  const time = 0,
    date = ((2025 - 1980) << 9) | (1 << 5) | 1;
  for (const [name, data] of files) {
    const nb = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8-Namen
    local.writeUInt16LE(0, 8); // store
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nb.length, 26);
    local.writeUInt16LE(0, 28);
    parts.push(local, nb, data);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(0x031e, 4); // Unix, 3.0
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0x0800, 8);
    cen.writeUInt16LE(0, 10);
    cen.writeUInt16LE(time, 12);
    cen.writeUInt16LE(date, 14);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(data.length, 20);
    cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(nb.length, 28);
    cen.writeUInt32LE((0o100644 << 16) >>> 0, 38); // -rw-r--r--
    cen.writeUInt32LE(offset, 42);
    central.push(cen, nb);
    offset += 30 + nb.length + data.length;
  }
  const cenBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cenBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cenBuf, end]);
}

const icon = readFileSync(join(root, 'public', 'icons', 'icon-512.png'));
const mcpb = zip([
  ['manifest.json', Buffer.from(JSON.stringify(manifest, null, 2) + '\n')],
  ['server/index.mjs', server],
  ['icon.png', icon],
]);
writeFileSync(join(out, 'zwiebelcutter.mcpb'), mcpb);
writeFileSync(join(out, 'zwiebelcutter-mcp.mjs'), server);
writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`Claude-Helfer ${VERSION}: public/claude/zwiebelcutter.mcpb (${(mcpb.length / 1024).toFixed(0)} KB), ${TOOLS.length} Werkzeuge`);
