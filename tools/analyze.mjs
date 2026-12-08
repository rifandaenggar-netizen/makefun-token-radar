// Analysis: verify the radar-2 design against the sealed snapshot.
// - clean rankable set (watchlist exclusion logic applied to ALL pre-token protocols)
// - peer multiples from live protocols (winsorized mcap/TVL, shrinkage toward global median)
// Usage: node analyze.mjs <snapshot.json>
import { readFileSync } from 'node:fs';

const snap = JSON.parse(readFileSync(process.argv[2] ?? '', 'utf8'));
const DAY_MS = 86_400_000;
const asOf = Date.parse(`${snap.as_of}T00:00:00Z`);

const isPreToken = (p) => p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const EXCLUDED_CAT = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

function isCleanPreToken(p) {
  if (!isPreToken(p)) return false;
  if (EXCLUDED_CAT.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIX.test(p.name)) return false;
  return true;
}

const protocols = snap.protocols;
const pre = protocols.filter(isPreToken);
const live = protocols.filter((p) => !isPreToken(p));
const watchlist = new Set(snap.watchlist);
const watchRows = protocols.filter((p) => watchlist.has(p.slug));
const cleanBelow = protocols.filter((p) => !watchlist.has(p.slug) && isCleanPreToken(p));
const cleanAll = protocols.filter(isCleanPreToken);
const watchClean = watchRows.filter(isCleanPreToken);
const watchNotClean = watchRows.filter((p) => !isCleanPreToken(p));

console.log('total protocols:', protocols.length);
console.log('pre-token:', pre.length, '| live-token:', live.length);
console.log('watchlist size:', snap.watchlist.length, '| watchlist rows found:', watchRows.length);
console.log('watchlist rows passing clean test:', watchClean.length);
console.log('watchlist rows FAILING clean test:', watchNotClean.length, watchNotClean.map((p) => `${p.slug} [${p.category}] "${p.name}"`).join(' ; '));
console.log('clean below floor (not watchlist):', cleanBelow.length);
console.log('clean total (all pre-token passing):', cleanAll.length);
console.log('BOARD SIZE = watchlist + cleanBelow =', watchRows.length + cleanBelow.length);

// --- peer multiples ---
const ratios = live
  .filter((p) => p.mcap_usd !== null && p.tvl_usd > 0)
  .map((p) => ({ slug: p.slug, cat: p.category ?? 'Other', ratio: p.mcap_usd / p.tvl_usd }));
const wins = (r) => Math.min(5.0, Math.max(0.005, r));
const sorted = [...ratios.map((r) => wins(r.ratio))].sort((a, b) => a - b);
const median = (arr) => {
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const globalMedian = median(ratios.map((r) => wins(r.ratio)));
console.log('\nlive with mcap/TVL ratio:', ratios.length, '| global winsorized median:', globalMedian.toFixed(4));

// per-category medians (n>=3 get own multiple via shrinkage; n<3 use global)
const byCat = new Map();
for (const r of ratios) {
  const c = r.cat;
  if (!byCat.has(c)) byCat.set(c, []);
  byCat.get(c).push(wins(r.ratio));
}
const PRIOR = 5;
console.log('\ncategory | n | catMedian | multiple (shrinkage) | capped [0.02,1.0]');
const multiples = new Map();
for (const [cat, arr] of [...byCat.entries()].sort((a, b) => b[1].length - a[1].length)) {
  const n = arr.length;
  const med = median(arr);
  const mult = n >= 3 ? (n * med + PRIOR * globalMedian) / (n + PRIOR) : globalMedian;
  const capped = Math.min(1.0, Math.max(0.02, mult));
  multiples.set(cat, capped);
  console.log(`${cat} | ${n} | ${med.toFixed(4)} | ${mult.toFixed(4)} | ${capped.toFixed(4)}`);
}
console.log('\ncategories with <3 peers (use global median):', [...byCat.entries()].filter(([, a]) => a.length < 3).map(([c, a]) => `${c}(${a.length})`).join(', '));

// --- implied values with radar-2 model ---
const ageDays = (p) => {
  if (!p.listed_at) return null;
  const b = Date.parse(`${p.listed_at}T00:00:00Z`);
  if (!Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((asOf - b) / DAY_MS));
};
const implied = (p) => {
  const cat = p.category ?? 'Other';
  const mult = multiples.has(cat) ? multiples.get(cat) : globalMedian;
  const cappedMult = Math.min(1.0, Math.max(0.02, mult));
  const growth = Math.min(100, Math.max(-50, p.change_7d ?? 0));
  const growthMult = 1 + (growth / 100) * 0.5;
  const age = ageDays(p) ?? 365;
  const maturity = 0.6 + (Math.min(Math.max(age, 0), 1095) / 1095) * 0.4;
  return { implied: Math.max(1, Math.round(p.tvl_usd * cappedMult * growthMult * maturity)), mult: cappedMult, growthMult, maturity, age };
};

const board = [...watchRows, ...cleanBelow]
  .map((p) => ({ p, ...implied(p) }))
  .sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : 1));
console.log('\nTOP 15 by implied value (radar-2):');
board.slice(0, 15).forEach((r, i) => {
  console.log(`${String(i + 1).padStart(2)}. ${r.p.name} [${r.p.category}] TVL $${(r.p.tvl_usd / 1e9).toFixed(2)}B x${r.mult.toFixed(3)} x${r.growthMult.toFixed(3)} x${r.maturity.toFixed(3)} = $${r.implied.toLocaleString()}`);
});
console.log('\nBOTTOM 5:');
board.slice(-5).forEach((r, i) => {
  console.log(`${board.length - 4 + i}. ${r.p.name} [${r.p.category}] TVL $${r.p.tvl_usd.toLocaleString()} -> $${r.implied.toLocaleString()}`);
});
const vals = board.map((r) => r.implied);
console.log('\nimplied range: $' + Math.min(...vals).toLocaleString() + ' .. $' + Math.max(...vals).toLocaleString());
console.log('all distinct?', new Set(vals).size, 'distinct of', vals.length);
console.log('sorted desc?', vals.every((v, i) => i === 0 || v <= vals[i - 1]));

// watchlist coverage check
const boardSlugs = new Set(board.map((r) => r.p.slug));
const missing = snap.watchlist.filter((s) => !boardSlugs.has(s));
console.log('watchlist missing from board:', missing.length, missing);
