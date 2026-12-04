// Radar-2: price every pre-token protocol from its own category's live tokens.
//
// The board is one function of the snapshot. Nothing about a protocol's name matters;
// only its figures do:
//
//   comp     = the category's comp multiple: median market-cap / TVL over the
//              tokenized protocols in the same category (3 comps minimum, else the
//              global median), clamped to [0.05, 3x global]
//   base     = tvl_usd x comp
//   boost    = 1 + clamp(change_7d, -60, 120) / 100 x 0.5
//   ageMult  = 0.6 + min(age_days, 1095) / 1095 x 0.4   (age unknown: 365 days)
//   implied  = max(1, round(base x boost x ageMult))
//
// Why comps: a dollar of TVL is worth more where live tokens already trade at a high
// multiple of TVL (Dexs, Basis Trading) than where they trade low (Lending). The
// multiple is quoted to 4 decimals before it is used, so the dashboard's recomputation
// from the quoted multiple lands on the same implied value the board carries.

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface SnapshotDoc {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface Model {
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  min_comps: number;
  multiple_floor: number;
  multiple_cap_factor: number;
}

export const MODEL: Model = {
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
  min_comps: 3,
  multiple_floor: 0.05,
  multiple_cap_factor: 3,
};

export const MODEL_VERSION = 'radar-2';
export const LIVE_ROWS = 24;

export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

export interface Row {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    category_multiple: number;
    comps_n: number;
    comps_fallback: boolean;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

export interface RowLite {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  category_multiple: number;
  comps_n: number;
  growth_multiplier: number;
  maturity_multiplier: number;
}

export interface Live {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

export interface Comp {
  category: string;
  multiple: number;
  comps_n: number;
  fallback: boolean;
}

export interface Radar {
  as_of: string;
  source: string;
  floor_usd: number;
  model: Model;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  global_multiple: number;
  comps: Comp[];
  rows: RowLite[];
  live: Live[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const q4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** Clamp `v` into [`lo`, `hi`]. */
function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** A finite number, else `fallback`. */
function num(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** The median of a list of numbers. */
function median(values: number[]): number {
  const xs = values.slice().sort((a, b) => a - b);
  const n = xs.length;
  if (n === 0) return NaN;
  return n % 2 === 1 ? xs[(n - 1) / 2]! : (xs[n / 2 - 1]! + xs[n / 2]!) / 2;
}

/** Days from `listedAt` to `asOf`, at least 0; null when either date is missing or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** A name ending in a release marker is a versioned pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories the watchlist rule keeps out: exchanges and wrapped, staked or bridged products. */
const EXCLUDED = new Set(['CEX', 'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC']);

/** True when the record carries no token at all. */
export function isPreToken(p: Protocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** True when the board may rank a protocol: pre-token, not excluded, not a versioned pool. */
export function isRankable(p: Protocol): boolean {
  return isPreToken(p) && (p.category === null || !EXCLUDED.has(p.category)) && !VERSIONED.test(p.name);
}

export interface CompTable {
  global: number;
  byCategory: Map<string, { multiple: number; n: number; fallback: boolean }>;
}

/** Median market-cap / TVL per category, from the protocols whose token already trades. */
export function compMultiples(snapshot: SnapshotDoc, model: Model): CompTable {
  const perCat = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.gecko_id === null) continue;
    if (p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    all.push(ratio);
    const cat = p.category ?? 'Other';
    const list = perCat.get(cat) ?? [];
    list.push(ratio);
    perCat.set(cat, list);
  }
  const global = median(all);
  const cap = global * model.multiple_cap_factor;
  const byCategory = new Map<string, { multiple: number; n: number; fallback: boolean }>();
  for (const [cat, ratios] of perCat) {
    if (ratios.length >= model.min_comps) {
      byCategory.set(cat, { multiple: clamp(median(ratios), model.multiple_floor, cap), n: ratios.length, fallback: false });
    }
  }
  return { global, byCategory };
}

/** One category's multiple: its own comps, or the global median when it has too few. */
export function multipleFor(
  category: string | null,
  comps: CompTable,
  model: Model,
): { multiple: number; n: number; fallback: boolean } {
  const entry = category === null ? undefined : comps.byCategory.get(category);
  if (entry !== undefined) return entry;
  const cap = comps.global * model.multiple_cap_factor;
  return { multiple: clamp(comps.global, model.multiple_floor, cap), n: 0, fallback: true };
}

export interface Score {
  implied: number;
  multiple: number;
  compsN: number;
  fallback: boolean;
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  age: number | null;
}

/** One protocol's implied value and every multiplier behind it. */
export function scoreProtocol(p: Protocol, asOf: string, model: Model, comps: CompTable): Score {
  const age = ageDays(asOf, p.listed_at);
  const growthPct = clamp(num(p.change_7d, 0), model.growth_floor, model.growth_cap);
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = model.maturity_floor + (clamp(ageForModel, 0, model.maturity_days) / model.maturity_days) * model.maturity_range;
  const { multiple: raw, n, fallback } = multipleFor(p.category, comps, model);
  const multiple = q4(raw);
  const implied = Math.max(1, Math.round(p.tvl_usd * multiple * growthMult * maturityMult));
  return { implied, multiple, compsN: n, fallback, growthPct, growthMult, maturityMult, age };
}

/** A step as one string: action, cost and time, inside the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: Protocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** Capital for one farm position, from the protocol's own TVL. */
function capitalFor(p: Protocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** Hold length in days, from the protocol's age: younger protocols get a longer window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The plan's main action, by category, in words a farmer can follow. */
function mainAction(p: Protocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Put $${capital} of USDC into ${name} on ${chain} as a supply position, then borrow a little against it and pay it back.`;
  if (c.includes('dex')) return `Add $${capital} of liquidity to ${name}'s deepest pool on ${chain}, then route a $10 swap through it every week.`;
  if (c.includes('yield') || c.includes('leveraged farm') || c.includes('vault')) return `Place $${capital} in ${name}'s largest vault on ${chain} and leave the shares alone.`;
  if (c.includes('bridge')) return `Move $${capital} of USDC to ${chain} using ${name}, then put the bridged funds to work in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset via ${name} and hold on to the receipt token.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis')) return `Post $${capital} of USDC as margin on ${name} and open one small hedge, closing it a day later.`;
  if (c.includes('prediction')) return `Back one market on ${name} with $${capital}, then settle or exit the position.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('risk')) return `Put $${capital} into a ${name} vault on ${chain} and keep the shares for the whole hold.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and keep holding it.`;
  if (c.includes('rwa')) return `Mint $${capital} of ${name}'s yield-bearing asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy live.`;
  if (c.includes('liquid')) return `Deposit $${capital} of the underlying asset into ${name} on ${chain} and hold the receipt.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and leave the position open.`;
}

/** A second, category-specific qualifying action, so the plan is not one move repeated. */
function secondAction(p: Protocol, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp')) return `Take a $10 stablecoin loan from ${name} on ${chain} and pay it off within the week.`;
  if (c.includes('dex')) return `Swap $10 of USDC for another asset through ${name} on ${chain}.`;
  if (c.includes('yield') || c.includes('vault') || c.includes('curator') || c.includes('allocator') || c.includes('risk')) return `Claim or compound whatever rewards ${name} shows for your vault on ${chain}.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis')) return `Close the hedge on ${name} and open a new one at half the size.`;
  if (c.includes('bridge')) return `Send $10 back through ${name} so the round trip is on the record.`;
  if (c.includes('prediction')) return `Open a second, smaller position on a different ${name} market.`;
  if (c.includes('rwa') || c.includes('stable')) return `Add $10 to the position and check what it has earned on ${chain}.`;
  return `Vote or use one more feature of ${name}'s app on ${chain} so the wallet shows a second kind of activity.`;
}

/**
 * One protocol's farm plan: six steps, each an action with a cost and a time. The plan
 * comes from the protocol's own record (category, chains, TVL, age), never from a list
 * of names written by hand.
 */
export function planFor(p: Protocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  return [
    {
      text: `Open a fresh wallet that holds only the funds you mean to farm, and store its seed phrase offline.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: mainAction(p, capital, chain),
      cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas on ${chain}`,
      time: '15 minutes to set up',
    },
    {
      text: secondAction(p, chain),
      cost: 'about $2 of gas',
      time: '10 minutes',
    },
    {
      text: `Do one qualifying action every week, like a deposit, a borrow, a swap or a vote, for the whole hold.`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Keep the position for at least ${hold} days so the activity lands in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before withdrawing, open the protocol's own points or rewards page and claim only through the link it publishes, then log the wallet, the dates and every transaction.`,
      cost: 'no fee to check, and never pay to claim',
      time: '15 minutes',
    },
  ];
}

/** The ranked board: every watchlist slug plus every other rankable pre-token protocol. */
export function rankBoard(snapshot: SnapshotDoc, model: Model = MODEL): Row[] {
  const comps = compMultiples(snapshot, model);
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, Protocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }
  const scored = [...chosen.values()].map((p) => ({ p, s: scoreProtocol(p, snapshot.as_of, model, comps) }));
  scored.sort((a, b) => b.s.implied - a.s.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map(({ p, s }, i) => ({
    rank: i + 1,
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    mcap_usd: p.mcap_usd,
    listed_at: p.listed_at,
    gecko_id: p.gecko_id,
    symbol: p.symbol,
    token_status: 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      category_multiple: s.multiple,
      comps_n: s.compsN,
      comps_fallback: s.fallback,
      growth_pct: s.growthPct,
      growth_multiplier: q4(s.growthMult),
      maturity_multiplier: q4(s.maturityMult),
      age_days: s.age,
    },
    farm_steps: planFor(p, s.age).map(stepText),
  }));
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: SnapshotDoc): Live[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** One board row, trimmed for data.js. */
export function liteRow(row: Row): RowLite {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    category_multiple: row.model.category_multiple,
    comps_n: row.model.comps_n,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: SnapshotDoc, model: Model = MODEL): { board: Row[]; radar: Radar } {
  const board = rankBoard(snapshot, model);
  const comps = compMultiples(snapshot, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const compList: Comp[] = [...comps.byCategory.entries()]
    .map(([category, v]) => ({ category, multiple: q4(v.multiple), comps_n: v.n, fallback: false }))
    .sort((a, b) => b.multiple - a.multiple || a.category.localeCompare(b.category));
  const radar: Radar = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    global_multiple: q4(comps.global),
    comps: compList,
    rows: board.map(liteRow),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): SnapshotDoc {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: Row[], snapshot: SnapshotDoc): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: Radar): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
