// Model unit tests for radar-2. Run: node tests/model.test.mjs
// Uses Node's built-in test runner; imports the TypeScript model directly.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  parseSnapshot,
  calibratePeers,
  isPreToken,
  isRankable,
  impliedValue,
  buildBoard,
  buildRadar,
  boardIssue,
  farmSteps,
  MODEL,
} from '../lib/model.ts';

const SNAP = '../../kit-tokenradar/token-radar-01-kit/input/snapshot.json';
const snapshot = parseSnapshot(readFileSync(new URL(SNAP, import.meta.url), 'utf8'));

test('parseSnapshot accepts the sealed snapshot', () => {
  assert.equal(snapshot.protocols.length, 758);
  assert.equal(snapshot.watchlist.length, 40);
  assert.equal(snapshot.as_of, '2026-11-14');
  assert.equal(snapshot.floor_usd, 50_000_000);
});

test('parseSnapshot refuses bad input', () => {
  assert.throws(() => parseSnapshot('not json'), /not JSON/);
  assert.throws(() => parseSnapshot('{"as_of":"2026-11-14"}'), /no source/);
  assert.throws(() => parseSnapshot(JSON.stringify({ as_of: '2026-11-14', source: 'x', floor_usd: 1, protocols: [{ slug: 'a' }], watchlist: [] })), /lacks a slug/);
});

test('isPreToken / isRankable enforce the watchlist exclusion rule', () => {
  const pre = (over) => ({ slug: 't', name: 'Test', category: null, chains: ['Ethereum'], tvl_usd: 1e7, change_7d: null, mcap_usd: null, listed_at: null, gecko_id: null, symbol: null, ...over });
  assert.equal(isPreToken(pre({})), true);
  assert.equal(isPreToken(pre({ mcap_usd: 100 })), false);
  assert.equal(isRankable(pre({})), true);
  assert.equal(isRankable(pre({ category: 'CEX' })), false);
  assert.equal(isRankable(pre({ category: 'Bridge' })), false);
  assert.equal(isRankable(pre({ category: 'Liquid Staking' })), false);
  assert.equal(isRankable(pre({ category: 'Canonical Bridge' })), false);
  assert.equal(isRankable(pre({ name: 'Test V2' })), false);
  assert.equal(isRankable(pre({ name: 'Test v3.1' })), false);
  assert.equal(isRankable(pre({ name: 'Wrapped Test' })), false);
  assert.equal(isRankable(pre({ name: 'Staked Test' })), false);
  assert.equal(isRankable(pre({ name: 'Binance Test' })), false);
  assert.equal(isRankable(pre({ name: 'Coinbase Earn' })), false);
  // "Restaking" is one word, not the whole word "staking": it stays rankable.
  assert.equal(isRankable(pre({ name: 'Restaking Hub' })), true);
});

test('calibratePeers: global median and per-category multiples are sane', () => {
  const peers = calibratePeers(snapshot);
  assert.equal(peers.globalN, 133);
  assert.ok(peers.globalMultiple > 0.02 && peers.globalMultiple < 1.0, `global ${peers.globalMultiple}`);
  assert.ok(Math.abs(peers.globalMultiple - 0.1857) < 0.001, `global ${peers.globalMultiple}`);
  for (const [cat, v] of peers.byCategory) {
    assert.ok(v.multiple >= MODEL.peer_floor && v.multiple <= MODEL.peer_cap, `${cat}: ${v.multiple}`);
    assert.ok(v.n >= 1, `${cat}: n ${v.n}`);
  }
  // Lending has the most live peers and a low multiple; Dexs is higher.
  const lending = peers.byCategory.get('Lending');
  const dexs = peers.byCategory.get('Dexs');
  assert.equal(lending.n, 15);
  assert.equal(dexs.n, 11);
  assert.ok(lending.multiple < dexs.multiple, `lending ${lending.multiple} < dexs ${dexs.multiple}`);
  // Risk Curators has only 1 live peer: it must fall back to the global median.
  const rc = peers.byCategory.get('Risk Curators');
  assert.equal(rc.n, 1);
});

test('impliedValue: peer multiple, growth and maturity combine as documented', () => {
  const peers = calibratePeers(snapshot);
  const p = snapshot.protocols.find((x) => x.slug === 'steakhouse-financial');
  const v = impliedValue(p, snapshot.as_of, peers);
  assert.ok(Math.abs(v.peerMultiple - peers.globalMultiple) < 1e-9, 'Risk Curators uses the global median');
  assert.equal(v.peerN, 1);
  assert.ok(v.implied > 0 && Number.isSafeInteger(v.implied));
  // Recompute by hand from the documented formula.
  const growth = Math.min(100, Math.max(-50, p.change_7d ?? 0));
  const growthMult = 1 + (growth / 100) * 0.5;
  assert.equal(v.growthMult, growthMult);
  assert.ok(v.maturityMult >= 0.6 && v.maturityMult <= 1.0);
  assert.equal(v.implied, Math.max(1, Math.round(p.tvl_usd * v.peerMultiple * growthMult * v.maturityMult)));
});

test('buildBoard: 178 rows, full watchlist coverage, ranks and order', () => {
  const board = buildBoard(snapshot);
  assert.equal(board.length, 178);
  const slugs = new Set(board.map((r) => r.slug));
  for (const s of snapshot.watchlist) assert.ok(slugs.has(s), `watchlist ${s} missing`);
  board.forEach((r, i) => assert.equal(r.rank, i + 1));
  for (let i = 1; i < board.length; i++) assert.ok(board[i].implied_value_usd <= board[i - 1].implied_value_usd);
  assert.equal(new Set(board.map((r) => r.implied_value_usd)).size, board.length);
  assert.equal(board[0].slug, 'steakhouse-financial');
  assert.equal(board[0].implied_value_usd, 403911115);
  assert.equal(boardIssue(board, snapshot), null);
});

test('farmSteps: seven steps, each 20..600 chars, category-aware', () => {
  const board = buildBoard(snapshot);
  for (const r of board) {
    assert.equal(r.farm_steps.length, 7, r.slug);
    for (const s of r.farm_steps) assert.ok(s.length >= 20 && s.length <= 600, `${r.slug}: ${s.length}`);
  }
  const p = snapshot.protocols.find((x) => x.slug === 'steakhouse-financial');
  const steps = farmSteps(p, 548).map((s) => `${s.text} Cost: ${s.cost}. Time: ${s.time}.`);
  assert.match(steps[1], /audit report/);
  assert.match(steps[2], /Steakhouse Financial vault/);
  assert.match(steps[2], /\$150/);
});

test('buildRadar is deterministic', () => {
  const a = buildRadar(snapshot);
  const b = buildRadar(snapshot);
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.equal(a.radar.rows.length, 178);
  assert.equal(a.radar.live.length, 24);
  assert.equal(a.radar.peers.global_n, 133);
  assert.equal(a.radar.rows.filter((r) => r.watchlist).length, 40);
});
