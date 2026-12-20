/** Der Helfer (mcp/server/index.mjs): MCP über stdio, Werkzeugliste passt zum Tab */
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..', '..');
const helper = join(root, 'mcp', 'server', 'index.mjs');

function rpc(lines: object[], port: number): Promise<Record<number, { result?: any; error?: any }>> {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [helper], { env: { ...process.env, ZWIEBEL_PORT: String(port), ZWIEBEL_WAIT_MS: '2000' } });
    const out: Record<number, any> = {};
    let buf = '';
    const want = lines.filter((l: any) => l.id != null).length;
    p.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const m = JSON.parse(buf.slice(0, i));
        buf = buf.slice(i + 1);
        out[m.id] = m;
        if (Object.keys(out).length === want) {
          p.kill();
          resolve(out);
        }
      }
    });
    p.on('error', reject);
    for (const l of lines) p.stdin.write(JSON.stringify(l) + '\n');
    setTimeout(() => (p.kill(), reject(new Error('timeout'))), 8000);
  });
}

describe('Claude-Helfer', () => {
  it('beantwortet initialize, tools/list und meldet fehlenden Tab', async () => {
    const r = await rpc(
      [
        { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } },
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        { jsonrpc: '2.0', id: 2, method: 'tools/list' },
        { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'get_project', arguments: {} } },
        { jsonrpc: '2.0', id: 4, method: 'nope' },
      ],
      47901,
    );
    expect(r[1].result.protocolVersion).toBe('2025-06-18');
    expect(r[1].result.serverInfo.name).toBe('zwiebelcutter');
    const tools = r[2].result.tools;
    expect(tools.length).toBeGreaterThan(25);
    for (const t of tools) {
      expect(t.inputSchema.type).toBe('object');
      expect(t.description.length).toBeGreaterThan(10);
    }
    expect(r[3].result.isError).toBe(true);
    expect(r[3].result.content[0].text).toMatch(/not connected/);
    expect(r[4].error.code).toBe(-32601);
  });

  it('jedes Werkzeug des Helfers gibt es auch im Tab', async () => {
    const { TOOLS } = await import(/* @vite-ignore */ helper);
    const src = readFileSync(join(root, 'src', 'mcp', 'tools.ts'), 'utf8');
    const tab = new Set([...src.matchAll(/^  (\w+): \{/gm)].map((m) => m[1]));
    const de = readFileSync(join(root, 'src', 'i18n', 'de.ts'), 'utf8');
    for (const t of TOOLS as { name: string; local?: boolean }[]) {
      if (t.local) continue;
      expect(tab.has(t.name), t.name).toBe(true);
      expect(de.includes(`'claude.tool.${t.name}'`), `Beschriftung ${t.name}`).toBe(true);
    }
  });

  it('nimmt nur Verbindungen der ZwiebelCutter-Seite an', async () => {
    const { originAllowed } = await import(/* @vite-ignore */ helper);
    expect(originAllowed('https://jonizibl.github.io')).toBe(true);
    expect(originAllowed('http://localhost:5173')).toBe(true);
    expect(originAllowed('http://127.0.0.1:4173')).toBe(true);
    expect(originAllowed('https://evil.example')).toBe(false);
    expect(originAllowed('https://jonizibl.github.io.evil.example')).toBe(false);
    expect(originAllowed(undefined)).toBe(false);
  });
});
