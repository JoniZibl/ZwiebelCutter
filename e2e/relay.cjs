/**
 * Winziger Nostr-Relay für Tests der Live-Zusammenarbeit (ohne Abhängigkeiten).
 * Die Browser finden sich darüber und verbinden sich dann direkt (WebRTC).
 * Start im Test: const relay = await require('../relay.cjs').startRelay(); … relay.url … relay.close()
 */
const http = require('http');
const crypto = require('crypto');

function frame(text) {
  const data = Buffer.from(text);
  const n = data.length;
  const head = n < 126 ? Buffer.from([0x81, n]) : n < 65536 ? Buffer.from([0x81, 126, n >> 8, n & 255]) : Buffer.concat([Buffer.from([0x81, 127]), (() => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(n)); return b; })()]);
  return Buffer.concat([head, data]);
}

function startRelay(port = 0) {
  const events = [];
  const clients = new Set();
  const match = (f, ev) => {
    if (f.kinds && !f.kinds.includes(ev.kind)) return false;
    if (f.since && ev.created_at < f.since) return false;
    if (f.authors && !f.authors.includes(ev.pubkey)) return false;
    for (const k in f) if (k[0] === '#') { const tag = k.slice(1); if (!ev.tags.some((t) => t[0] === tag && f[k].includes(t[1]))) return false; }
    return true;
  };
  const onMessage = (c, raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (m[0] === 'EVENT') {
      const ev = m[1];
      events.push(ev);
      if (events.length > 2000) events.shift();
      c.send(JSON.stringify(['OK', ev.id, true, '']));
      for (const o of clients) for (const [id, fs] of o.subs) if (fs.some((f) => match(f, ev))) o.send(JSON.stringify(['EVENT', id, ev]));
    } else if (m[0] === 'REQ') {
      const [, id, ...fs] = m;
      c.subs.set(id, fs);
      for (const ev of events) if (fs.some((f) => match(f, ev))) c.send(JSON.stringify(['EVENT', id, ev]));
      c.send(JSON.stringify(['EOSE', id]));
    } else if (m[0] === 'CLOSE') c.subs.delete(m[1]);
  };
  const server = http.createServer((_, res) => res.end('relay'));
  server.on('upgrade', (req, sock) => {
    const key = req.headers['sec-websocket-key'];
    const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const c = { subs: new Map(), sock, send: (t) => !sock.destroyed && sock.write(frame(t)) };
    clients.add(c);
    let buf = Buffer.alloc(0);
    let parts = [];
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        if (buf.length < 2) return;
        const fin = buf[0] & 0x80, op = buf[0] & 0x0f, masked = buf[1] & 0x80;
        let len = buf[1] & 0x7f, off = 2;
        if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
        else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
        const maskOff = off;
        if (masked) off += 4;
        if (buf.length < off + len) return;
        const payload = Buffer.from(buf.subarray(off, off + len));
        if (masked) for (let i = 0; i < len; i++) payload[i] ^= buf[maskOff + (i & 3)];
        buf = buf.subarray(off + len);
        if (op === 8) { sock.end(Buffer.from([0x88, 0])); return; }
        if (op === 9) { sock.write(Buffer.concat([Buffer.from([0x8a, payload.length]), payload])); continue; }
        if (op === 1 || op === 2 || op === 0) {
          parts.push(payload);
          if (fin) { onMessage(c, Buffer.concat(parts).toString()); parts = []; }
        }
      }
    });
    const bye = () => clients.delete(c);
    sock.on('close', bye);
    sock.on('error', bye);
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => {
    const p = server.address().port;
    resolve({ url: `ws://localhost:${p}`, close: () => { for (const c of clients) c.sock.destroy(); server.close(); } });
  }));
}

module.exports = { startRelay };
if (require.main === module) startRelay(+process.argv[2] || 7777).then((r) => console.log('relay on', r.url));
