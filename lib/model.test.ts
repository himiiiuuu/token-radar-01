// Tests for the radar-2 model: scoring, the board gate, farm plans and the live set.
// Run with: node --test lib/model.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ageDays,
  boardIssue,
  buildRadar,
  compMultiples,
  dataScript,
  isPreToken,
  isRankable,
  MODEL,
  parseSnapshot,
  planFor,
  scoreProtocol,
} from './model.ts';

const SNAP = '/home/hatch/workspace/makefun/kits/token-radar/token-radar-01-kit/input/snapshot.json';
const snapshot = parseSnapshot(readFileSync(SNAP, 'utf8'));

function tinyDoc(): ReturnType<typeof parseSnapshot> {
  return {
    as_of: '2026-11-14',
    source: 'test',
    floor_usd: 50_000_000,
    protocols: [
      { slug: 'live-a', name: 'Live A', category: 'Dexs', chains: ['Ethereum'], tvl_usd: 100_000_000, change_7d: 10, mcap_usd: 50_000_000, listed_at: '2024-01-01', gecko_id: 'live-a', symbol: 'LA' },
      { slug: 'live-b', name: 'Live B', category: 'Dexs', chains: ['Ethereum'], tvl_usd: 200_000_000, change_7d: -5, mcap_usd: 40_000_000, listed_at: '2024-01-01', gecko_id: 'live-b', symbol: 'LB' },
      { slug: 'live-c', name: 'Live C', category: 'Dexs', chains: ['Ethereum'], tvl_usd: 50_000_000, change_7d: 0, mcap_usd: 25_000_000, listed_at: '2024-01-01', gecko_id: 'live-c', symbol: 'LC' },
      { slug: 'live-d', name: 'Live D', category: 'Lending', chains: ['Ethereum'], tvl_usd: 100_000_000, change_7d: 0, mcap_usd: 10_000_000, listed_at: '2024-01-01', gecko_id: 'live-d', symbol: 'LD' },
      { slug: 'pre-a', name: 'Pre A', category: 'Dexs', chains: ['Base'], tvl_usd: 100_000_000, change_7d: 20, mcap_usd: null, listed_at: '2025-06-01', gecko_id: null, symbol: null },
      { slug: 'pre-old', name: 'Pre Old', category: 'Lending', chains: ['Ethereum'], tvl_usd: 100_000_000, change_7d: 0, mcap_usd: null, listed_at: '2020-01-01', gecko_id: null, symbol: null },
    ],
    watchlist: ['pre-a'],
  };
}

test('ageDays counts whole days and refuses bad dates', () => {
  assert.equal(ageDays('2026-11-14', '2026-11-01'), 13);
  assert.equal(ageDays('2026-11-14', '2027-01-01'), 0);
  assert.equal(ageDays('2026-11-14', null), null);
  assert.equal(ageDays('2026-11-14', 'not-a-date'), null);
});

test('isPreToken and isRankable keep versioned pools and exchanges off the board', () => {
  const base = { slug: 'x', name: 'X', category: 'Dexs', chains: [], tvl_usd: 1, change_7d: null, mcap_usd: null, listed_at: null, gecko_id: null, symbol: null };
  assert.equal(isPreToken(base), true);
  assert.equal(isRankable(base), true);
  assert.equal(isRankable({ ...base, name: 'X V2' }), false);
  assert.equal(isRankable({ ...base, name: 'X v3.1' }), false);
  assert.equal(isRankable({ ...base, category: 'CEX' }), false);
  assert.equal(isRankable({ ...base, category: 'Liquid Staking' }), false);
  assert.equal(isRankable({ ...base, mcap_usd: 1, gecko_id: 'x' }), false);
});

test('compMultiples uses the category median and falls back to the global one', () => {
  const doc = tinyDoc();
  const comps = compMultiples(doc, MODEL);
  // Dexs: 0.5, 0.2, 0.5 -> median 0.5. Lending has one comp -> falls back.
  assert.equal(comps.byCategory.get('Dexs')?.multiple, 0.5);
  assert.equal(comps.byCategory.has('Lending'), false);
  assert.equal(comps.global, 0.35);
});

test('scoreProtocol prices TVL by comps, growth and maturity', () => {
  const doc = tinyDoc();
  const comps = compMultiples(doc, MODEL);
  const pre = doc.protocols.find((p) => p.slug === 'pre-a')!;
  const s = scoreProtocol(pre, doc.as_of, MODEL, comps);
  // TVL 100M x 0.5 x growth (1 + 20/100 x 0.5 = 1.1) x maturity (0.6 + 531/1095 x 0.4 = 0.7940)
  assert.equal(s.multiple, 0.5);
  assert.equal(s.implied, 43_668_493);
  const old = doc.protocols.find((p) => p.slug === 'pre-old')!;
  const so = scoreProtocol(old, doc.as_of, MODEL, comps);
  assert.equal(so.fallback, true); // Lending has too few comps
  assert.ok(so.maturityMult > 0.99); // old protocol, near-full maturity
  assert.equal(so.implied, 35_000_000); // 100M x global 0.35 x growth 1 x maturity 1
  assert.ok(so.implied < s.implied); // the younger Dexs protocol is worth more than the old Lending one
});

test('the real snapshot parses and the board passes its own gate', () => {
  const { board, radar } = buildRadar(snapshot, MODEL);
  assert.equal(boardIssue(board, snapshot), null);
  assert.ok(board.length >= 100 && board.length <= 4000);
  assert.equal(board.length, 203);
  assert.equal(radar.watchlist_size, 40);
  assert.equal(radar.early_size, 163);
  assert.equal(radar.live_size, 24);
  assert.equal(board[0]!.slug, 'steakhouse-financial');
  assert.equal(board[0]!.implied_value_usd, 464_917_576);
  for (let i = 1; i < board.length; i++) assert.ok(board[i]!.implied_value_usd <= board[i - 1]!.implied_value_usd);
  for (const r of board) assert.equal(r.rank, board.indexOf(r) + 1);
});

test('every farm plan has six valid steps and no protocol is named by hand', () => {
  const { board } = buildRadar(snapshot, MODEL);
  for (const r of board) {
    assert.equal(r.farm_steps.length, 6, r.slug);
    for (const s of r.farm_steps) assert.ok(s.length >= 20 && s.length <= 600, `${r.slug}: ${s.length}`);
  }
  const plan = planFor(snapshot.protocols.find((p) => p.slug === 'steakhouse-financial')!, 500).map((s) => s.text);
  assert.ok(plan.join(' ').includes('Steakhouse Financial'));
});

test('dataScript carries the same rows as the board, in the same order', () => {
  const { board, radar } = buildRadar(snapshot, MODEL);
  const js = dataScript(radar);
  const data = JSON.parse(js.replace(/^window\.RADAR\s*=\s*/, '').replace(/;\s*$/, ''));
  assert.equal(data.rows.length, board.length);
  for (let i = 0; i < board.length; i++) {
    assert.equal(data.rows[i].slug, board[i]!.slug);
    assert.equal(data.rows[i].implied_value_usd, board[i]!.implied_value_usd);
  }
});

test('parseSnapshot refuses bad shapes', () => {
  assert.throws(() => parseSnapshot('not json'), /not JSON/);
  assert.throws(() => parseSnapshot('[]'), /not a JSON object/);
  assert.throws(() => parseSnapshot(JSON.stringify({ as_of: '2026-11-14' })), /source/);
  assert.throws(() => parseSnapshot(JSON.stringify({ as_of: '2026-11-14', source: 'x', floor_usd: 1, protocols: [{ slug: 'a' }], watchlist: [] })), /protocol 0/);
});
