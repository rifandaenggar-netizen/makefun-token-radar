// CDP screenshot helper: connects to a running headless Chrome on --remote-debugging-port
// and captures a screenshot of a given URL at a given window size.
// Usage: node cdp-shot.mjs <url> <out.png> <width> <height> [waitMs]
import { writeFileSync } from 'node:fs';

const [,, url, out, w = '1440', h = '900', waitMs = '3000'] = process.argv;
if (!url || !out) { console.error('usage: node cdp-shot.mjs <url> <out.png> [w] [h] [waitMs]'); process.exit(2); }

const PORT = process.env.CDP_PORT || '9222';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function getTarget() {
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const targets = await res.json();
      const page = targets.find(t => t.type === 'page');
      if (page) return page;
    } catch {}
    await sleep(500);
  }
  throw new Error('no page target found on CDP port ' + PORT);
}

const target = await getTarget();
console.log('target:', target.url);
const ws = new WebSocket(target.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const mid = ++id;
  pending.set(mid, { resolve, reject });
  ws.send(JSON.stringify({ id: mid, method, params }));
});

let loaded = false;
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(JSON.stringify(msg.error)));
    else resolve(msg.result);
  }
  if (msg.method === 'Page.loadEventFired') loaded = true;
};
await new Promise(r => ws.onopen = r);
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: +w, height: +h, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url });
for (let i = 0; i < 40 && !loaded; i++) await sleep(250);
await sleep(+waitMs);
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(out, Buffer.from(shot.data, 'base64'));
console.log('saved', out);
ws.close();
process.exit(0);
