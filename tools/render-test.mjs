// Dashboard render test: loads the built dashboard in headless Chrome via CDP and checks
// it renders without JS errors, with the right row counts, working tabs, filter and detail.
// Usage: node render-test.mjs <dashboard-dir>   (dashboard-dir holds index.html, app.css, app.js, ../data.js)
import { readFileSync } from 'node:fs';

const dir = process.argv[2];
if (!dir) { console.error('usage: node render-test.mjs <dashboard-dir>'); process.exit(2); }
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
  throw new Error('no page target on CDP port ' + PORT);
}

const target = await getTarget();
const ws = new WebSocket(target.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const errors = [];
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
  if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails?.text + ' ' + (msg.params.exceptionDetails?.exception?.description ?? ''));
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push('console.error: ' + JSON.stringify(msg.params.args));
};
await new Promise(r => ws.onopen = r);
await send('Runtime.enable');
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: `file://${dir}/index.html` });
for (let i = 0; i < 40 && !loaded; i++) await sleep(250);
await sleep(1500);

const evalJs = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
  if (r.exceptionDetails) throw new Error('eval failed: ' + JSON.stringify(r.exceptionDetails));
  return r.result.value;
};

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures++;
};

check('no JS errors', errors.length === 0, errors.join(' | ') || 'clean');
check('RADAR data loaded', await evalJs('!!window.RADAR && window.RADAR.rows.length === 178'), 'rows: ' + await evalJs('window.RADAR.rows.length'));
check('board renders 178 rows', await evalJs('document.querySelectorAll("table:not(.peer-table) tbody tr").length === 178'), 'tr: ' + await evalJs('document.querySelectorAll("tbody tr").length'));
check('watchlist badges present', await evalJs('document.querySelectorAll(".watch").length === 40'), 'badges: ' + await evalJs('document.querySelectorAll(".watch").length'));
check('peer strip chips', await evalJs('document.querySelectorAll(".chip").length === 6'), 'chips: ' + await evalJs('document.querySelectorAll(".chip").length'));
check('peer table rows', await evalJs('document.querySelectorAll(".peer-table tbody tr").length === 30'), 'peer rows: ' + await evalJs('document.querySelectorAll(".peer-table tbody tr").length'));
check('model formula shown', await evalJs('document.querySelector(".formula").textContent.includes("peer_multiple")'), '');

// Live tab
await evalJs(`[...document.querySelectorAll(".tabs button")].find(b => b.textContent === "Live token").click()`);
await sleep(500);
check('live tab renders 24 rows', await evalJs('document.querySelectorAll("table:not(.peer-table) tbody tr").length === 24'), 'tr: ' + await evalJs('document.querySelectorAll("tbody tr").length'));
check('live ratio column shown', await evalJs('[...document.querySelectorAll("th")].some(th => th.textContent.includes("Mcap / TVL"))'), '');

// Back to pre-token, then filter to Risk Curators
await evalJs(`[...document.querySelectorAll(".tabs button")].find(b => b.textContent === "Pre-token").click()`);
await sleep(300);
await evalJs(`const s = document.querySelector("#category"); s.value = "Risk Curators"; s.dispatchEvent(new Event("change", {bubbles:true}))`);
await sleep(500);
check('category filter: 33 Risk Curators rows', await evalJs('document.querySelectorAll("table:not(.peer-table) tbody tr").length === 33'), 'tr: ' + await evalJs('document.querySelectorAll("tbody tr").length'));
check('filter count label', await evalJs('document.querySelector(".count").textContent === "33 rows shown"'), await evalJs('document.querySelector(".count").textContent'));

// Detail dialog via hash reload
loaded = false;
await send('Page.navigate', { url: `file://${dir}/index.html?shot=detail#p=steakhouse-financial` });
for (let i = 0; i < 40 && !loaded; i++) await sleep(250);
await sleep(1200);
check('detail dialog opens', await evalJs('document.querySelector("dialog.detail").open === true'), '');
check('detail shows rank 1 + name', await evalJs('document.querySelector("#detail-title").textContent === "Steakhouse Financial"'), '');
check('detail recompute agrees', await evalJs('document.querySelector(".detail-section .sub").textContent.includes("the same number board.json carries") || [...document.querySelectorAll(".detail-section .sub")].some(e => e.textContent.includes("the same number board.json carries"))'), '');
check('detail farm plan has 7 steps', await evalJs('document.querySelectorAll(".steps li").length === 7'), 'steps: ' + await evalJs('document.querySelectorAll(".steps li").length'));

// Search
loaded = false;
await send('Page.navigate', { url: `file://${dir}/index.html` });
for (let i = 0; i < 40 && !loaded; i++) await sleep(250);
await sleep(800);
await evalJs(`const q = document.querySelector("#q"); q.value = "veda"; q.dispatchEvent(new Event("input", {bubbles:true}))`);
await sleep(500);
check('search "veda" finds 1 row', await evalJs('document.querySelectorAll("table:not(.peer-table) tbody tr").length === 1'), 'tr: ' + await evalJs('document.querySelectorAll("tbody tr").length'));

console.log(failures === 0 ? '\nALL RENDER CHECKS PASS' : `\n${failures} RENDER CHECK(S) FAIL`);
ws.close();
process.exit(failures === 0 ? 0 : 1);
