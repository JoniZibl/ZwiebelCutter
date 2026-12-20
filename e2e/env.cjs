/** Gemeinsame Pfade für die Browser-Tests (siehe e2e/README.md) */
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..') + '/';
const MEDIA = path.join(__dirname, '.media') + '/';
const OUT = path.join(__dirname, '.out') + '/';
fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.ZC_BASE || 'http://localhost:5173/';
/** Zeitfaktor für Wartezeiten: GitHub-Runner sind etwa 3–4× langsamer */
const SLOW = Number(process.env.ZC_SLOW || (process.env.CI ? 4 : 1));
module.exports = { ROOT, MEDIA, OUT, BASE, SLOW };
