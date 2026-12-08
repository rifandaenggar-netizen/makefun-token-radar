// Gate check for the token-radar entry: mirrors the scorer's 7 gate rows against an /output dir.
// Usage: node gate-check.mjs <output-dir>
// Exit 0 when every row passes, 1 otherwise.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const out = process.argv[2];
if (!out) { console.error('usage: node gate-check.mjs <output-dir>'); process.exit(2); }

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures++;
};

const sha256 = (b) => createHash('sha256').update(b).digest('hex');

// --- load ---
const board = JSON.parse(readFileSync(join(out, 'board.json'), 'utf8'));
const snap = JSON.parse(readFileSync(process.argv[3] ?? '../kit-tokenradar/token-radar-01-kit/input/snapshot.json', 'utf8'));
const dataJs = readFileSync(join(out, 'data.js'), 'utf8');
const radar = JSON.parse(dataJs.replace(/^window\.RADAR=/, '').replace(/;\s*$/, ''));

// --- 1. dashboard_files ---
{
  const files = [];
  const walk = (dir, rel = '') => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(join(dir, e.name), p);
      else if (e.isFile()) files.push({ path: p, size: statSync(join(dir, e.name)).size });
    }
  };
  walk(join(out, 'dashboard'));
  const total = files.reduce((n, f) => n + f.size, 0);
  const namesOk = files.every((f) => /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(f.path.split('/').pop()));
  const noHttp = ['index.html', 'app.css', 'app.js'].every((f) => {
    const t = readFileSync(join(out, 'dashboard', f), 'utf8');
    return !/(?:src|href)\s*=\s*["']https?:\/\//i.test(t) && !/@import\s+["']https?:\/\//i.test(t) && !/https?:\/\//.test(t.replace(/\/\/[^\n]*/g, ''));
  });
  check('dashboard_files', files.length <= 400 && total <= 4 * 1024 * 1024 && namesOk && noHttp,
    `${files.length} files, ${total} bytes, names ok: ${namesOk}, no http(s) refs: ${noHttp}`);
}

// --- 2. board_file ---
{
  const rows = board.rows;
  const slugsOk = rows.every((r) => snap.protocols.some((p) => p.slug === r.slug));
  const fieldsOk = rows.every((r) =>
    typeof r.slug === 'string' && r.slug.length > 0 &&
    typeof r.name === 'string' && r.name.length > 0 &&
    Number.isSafeInteger(r.rank) && r.rank > 0 &&
    Number.isSafeInteger(r.implied_value_usd) && r.implied_value_usd > 0 && r.implied_value_usd <= 100_000_000_000_000 &&
    Array.isArray(r.farm_steps));
  const sizeOk = statSync(join(out, 'board.json')).size <= 8 * 1024 * 1024;
  check('board_file', rows.length >= 100 && rows.length <= 4000 && slugsOk && fieldsOk && sizeOk,
    `${rows.length} rows, slugs in snapshot: ${slugsOk}, fields ok: ${fieldsOk}, <=8MiB: ${sizeOk}`);
}

// --- 3. sorted_by_value ---
{
  const rows = board.rows;
  const ranksOk = rows.every((r, i) => r.rank === i + 1);
  const orderOk = rows.every((r, i) => i === 0 || r.implied_value_usd <= rows[i - 1].implied_value_usd);
  const distinctOk = rows.length < 2 || rows[0].implied_value_usd !== rows[rows.length - 1].implied_value_usd;
  check('sorted_by_value', ranksOk && orderOk && distinctOk,
    `ranks 1..N: ${ranksOk}, non-increasing: ${orderOk}, not all same: ${distinctOk}`);
}

// --- 4. coverage ---
{
  const have = new Set(board.rows.map((r) => r.slug));
  const missing = snap.watchlist.filter((s) => !have.has(s));
  check('coverage', missing.length === 0, `${snap.watchlist.length} watchlist slugs, missing: ${missing.length}${missing.length ? ' (' + missing.slice(0, 3).join(', ') + ')' : ''}`);
}

// --- 5. farm_steps ---
{
  let bad = null;
  for (const r of board.rows) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) { bad = `${r.slug}: ${r.farm_steps.length} steps`; break; }
    for (const s of r.farm_steps) {
      if (s.length < 20 || s.length > 600) { bad = `${r.slug}: step ${s.length} chars`; break; }
    }
    if (bad) break;
  }
  check('farm_steps', bad === null, bad ?? `${board.rows.length} rows x ${board.rows[0].farm_steps.length} steps, all 20..600 chars`);
}

// --- 6. screenshots ---
{
  const dir = join(out, 'screenshots');
  const names = existsSync(dir) ? readdirSync(dir).filter((n) => !n.startsWith('.')).sort() : [];
  let ok = names.length >= 3 && names.length <= 4;
  let detail = `${names.length} images`;
  for (const n of names) {
    const buf = readFileSync(join(dir, n));
    const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    // PNG dimensions: bytes 16..24 (width, height, big-endian)
    let w = 0, h = 0;
    if (isPng) { w = buf.readUInt32BE(16); h = buf.readUInt32BE(20); }
    const sizeOk = buf.length <= 524_288;
    const dimOk = isPng ? (Math.max(w, h) <= 1440 && Math.min(w, h) >= 800) : true;
    if (!(isPng || isJpeg) || !sizeOk || !dimOk) ok = false;
    detail += ` | ${n}: ${isPng ? 'PNG' : isJpeg ? 'JPEG' : '?'}` + (isPng ? ` ${w}x${h}` : '') + ` ${buf.length}B`;
  }
  check('screenshots', ok, detail);
}

// --- 7. dossier_matches ---
{
  // Rebuild the dossier with the vendored library and compare bytes.
  const { buildDossier } = await import('../vendor/makefun-board.ts');
  const rebuilt = buildDossier(out, { text_max_bytes: 65536, screenshots: { max: 4, max_bytes: 524288 }, dashboard: { max_files: 400, max_bytes: 4194304 } });
  const stored = readFileSync(join(out, 'dossier.json'));
  const match = sha256(Buffer.from(rebuilt)) === sha256(stored);
  check('dossier_matches', match, `stored ${stored.length}B, rebuilt ${rebuilt.length}B, sha256 ${match ? 'equal' : 'DIFFER'}`);
  // Dossier text cap: dashboard source must fit whole in 65,536 bytes.
  const doc = JSON.parse(stored.toString('utf8'));
  const textBytes = Buffer.byteLength(doc.text, 'utf8');
  const cut = doc.text.includes('[Cut at 65536 bytes');
  check('dossier_text_whole', !cut, `text ${textBytes}B of 65536, cut: ${cut}`);
  // token-radar-01's own gate cap (RULES.txt / kit check): a dossier over 1,572,864 bytes is refused.
  check('dossier_size_cap', stored.length <= 1572864, `dossier ${stored.length}B, cap 1572864B`);
  console.log(`      dossier: ${doc.images.length} images, cover ${doc.images[0]?.name}, total ${stored.length}B`);
}

// --- extra: data.js agrees with board.json (page recompute sanity) ---
{
  const bySlug = new Map(board.rows.map((r) => [r.slug, r]));
  let mismatches = 0;
  for (const r of radar.rows) {
    const b = bySlug.get(r.slug);
    if (!b || b.implied_value_usd !== r.implied_value_usd || b.rank !== r.rank) mismatches++;
  }
  check('data_agrees_with_board', mismatches === 0 && radar.rows.length === board.rows.length,
    `${radar.rows.length} data rows vs ${board.rows.length} board rows, mismatches: ${mismatches}`);
  check('data_watchlist_flag', radar.rows.filter((r) => r.watchlist).length === snap.watchlist.length,
    `${radar.rows.filter((r) => r.watchlist).length} watchlist flags`);
}

console.log(failures === 0 ? '\nALL GATE ROWS PASS' : `\n${failures} GATE ROW(S) FAIL`);
process.exit(failures === 0 ? 0 : 1);
