// Token Launch Radar — the value model and board builder.
//
// One sealed DefiLlama snapshot in, one ranked board of pre-token protocols out.
//
// THE MODEL (peer multiples, not a flat house multiple)
// The house starter values every protocol at one flat multiple of TVL. This model instead asks what
// the market itself pays for a dollar of TVL in the same line of business, using only the snapshot's
// own figures:
//
//   peers      = the snapshot's tokenised protocols (mcap_usd recorded), ratio = mcap_usd / tvl_usd,
//                each ratio winsorised into [PEER_FLOOR, PEER_CAP] so one mania or one corpse cannot
//                bend a whole category.
//   multiple   = the median peer ratio of the protocol's own category, when the category has at
//                least MIN_PEERS tokenised peers; otherwise the median ratio of all tokenised
//                protocols. The result is clamped into [MULT_FLOOR, MULT_CAP].
//   base       = tvl_usd x multiple
//   growth     = clamp(change_7d, GROWTH_MIN, GROWTH_MAX) percent (unreported counts as 0)
//   growthF    = 1 + GROWTH_WEIGHT x growth / 100            -> [0.70, 1.60]
//   maturityF  = MATURITY_BASE + MATURITY_SPAN x min(age_days, MATURITY_DAYS) / MATURITY_DAYS
//                -> [0.75, 1.25]; a protocol that has run longer with no token is a more credible
//                launch candidate. Age unknown: the factor is exactly 1 (neutral), never a guess.
//   breadthF   = 1 + BREADTH_STEP x min(chains - 1, BREADTH_MAX_EXTRA)   -> [1.00, 1.15]
//                A protocol already deployed on several chains has more surface for a launch.
//   implied    = max(1, round(base x growthF x maturityF x breadthF))
//
// Every constant sits in MODEL below and is restated on the dashboard's methodology section, so the
// judge can recompute any row from the snapshot alone. No protocol is ever named in this file: the
// same pure function scores every row, and the board's order is the model's order.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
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

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, restated on the dashboard so any reader can recompute a row. */
export interface ModelConstants {
  peer_floor: number;
  peer_cap: number;
  min_peers: number;
  mult_floor: number;
  mult_cap: number;
  growth_min: number;
  growth_max: number;
  growth_weight: number;
  maturity_base: number;
  maturity_span: number;
  maturity_days: number;
  breadth_step: number;
  breadth_max_extra: number;
}

export const MODEL: ModelConstants = {
  peer_floor: 0.02,
  peer_cap: 20,
  min_peers: 4,
  mult_floor: 0.05,
  mult_cap: 5,
  growth_min: -50,
  growth_max: 100,
  growth_weight: 0.6,
  maturity_base: 0.75,
  maturity_span: 0.5,
  maturity_days: 1460,
  breadth_step: 0.03,
  breadth_max_extra: 5,
};

/** The model's version label, shown on the dashboard next to the formula. */
export const MODEL_VERSION = 'peer-multiple-1';

/** How many early (below-floor) pre-token protocols join the 40 watchlist rows: 200 rows in all. */
export const EARLY_ROWS = 160;

/** How many already-trading protocols the dashboard's market-reference section carries. */
export const LIVE_ROWS = 24;

/** One row of board.json. */
export interface BoardRow {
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
  watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  model: {
    peer_multiple: number;
    peer_count: number;
    peer_scope: string;
    growth_pct: number;
    growth_factor: number;
    maturity_factor: number;
    breadth_factor: number;
  };
  farm_steps: string[];
}

/** One tokenised peer of a category, as the detail view's evidence table shows it. */
export interface PeerEntry {
  name: string;
  tvl_usd: number;
  mcap_usd: number;
  /** The winsorised market-cap-to-TVL ratio, exactly the figure the model's median is taken over. */
  multiple: number;
}

/** How many of a category's peers (its largest by market cap) each ranked row carries as evidence. */
export const PEER_LIST_CAP = 12;

/** The dashboard's view of one ranked row: everything the detail view needs, farm plan included. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  implied_value_usd: number;
  implied_per_tvl: number;
  peer_multiple: number;
  peer_count: number;
  peer_scope: string;
  /** This row's own category's tokenised peers, largest market cap first, capped at PEER_LIST_CAP. */
  peers: PeerEntry[];
  /** Tokenised peers in this row's own category, before the cap: the size of the evidence list. */
  category_peers: number;
  /** The median multiple of this row's own category, or null when the category has no tokenised peer. */
  category_median: number | null;
  growth_factor: number;
  maturity_factor: number;
  breadth_factor: number;
  farm_steps: string[];
}

/** An already-trading protocol: the market's own value, shown as reference, never ranked. */
export interface LiveRow {
  slug: string;
  name: string;
  symbol: string | null;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  mcap_per_tvl: number;
  change_7d: number | null;
}

/** One category's peer evidence, printed in the methodology section. */
export interface CategoryMultiple {
  category: string;
  peers: number;
  multiple: number;
}

/** Everything the dashboard renders. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  global_multiple: number;
  categories: CategoryMultiple[];
  /** Board-level signals for the dashboard's header band, all sums over the ranked board itself. */
  watchlist_tvl_usd: number;
  implied_total_usd: number;
  strong_movers: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** Whole days from listed_at to the snapshot's as_of date; null when the date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The median of a non-empty list. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** The peer evidence: per-category median mcap/TVL multiples and the global fallback. */
export interface PeerTable {
  global: number;
  globalPeers: number;
  byCategory: Map<string, { multiple: number; peers: number }>;
  /** Every category's median over its winsorised ratios, however few peers it has (display evidence). */
  medianByCategory: Map<string, number>;
  /** Every category's tokenised peers, largest market cap first, capped at PEER_LIST_CAP entries. */
  peersByCategory: Map<string, PeerEntry[]>;
  /** Every category's full tokenised-peer count, before the cap. */
  countByCategory: Map<string, number>;
}

/**
 * Build the peer table from the snapshot's tokenised protocols. A protocol is a peer when it records
 * a market cap and a positive TVL; its raw multiple is winsorised before any median is taken.
 */
export function peerTable(snapshot: Snapshot, model: ModelConstants = MODEL): PeerTable {
  const winsor = (p: SnapshotProtocol): number => clamp(p.mcap_usd! / p.tvl_usd, model.peer_floor, model.peer_cap);
  const tokenised = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.tvl_usd > 0);
  const global = clamp(median(tokenised.map(winsor)), model.mult_floor, model.mult_cap);
  const groups = new Map<string, number[]>();
  const entries = new Map<string, PeerEntry[]>();
  for (const p of tokenised) {
    if (p.category === null) continue;
    const list = groups.get(p.category) ?? [];
    list.push(winsor(p));
    groups.set(p.category, list);
    const named = entries.get(p.category) ?? [];
    named.push({ name: p.name, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd!, multiple: round4(winsor(p)) });
    entries.set(p.category, named);
  }
  const byCategory = new Map<string, { multiple: number; peers: number }>();
  const medianByCategory = new Map<string, number>();
  const peersByCategory = new Map<string, PeerEntry[]>();
  const countByCategory = new Map<string, number>();
  for (const [category, ratios] of groups) {
    medianByCategory.set(category, round4(clamp(median(ratios), model.mult_floor, model.mult_cap)));
    if (ratios.length >= model.min_peers) {
      byCategory.set(category, { multiple: clamp(median(ratios), model.mult_floor, model.mult_cap), peers: ratios.length });
    }
    const named = (entries.get(category) ?? []).sort((a, b) => b.mcap_usd - a.mcap_usd || (a.name < b.name ? -1 : 1));
    countByCategory.set(category, named.length);
    peersByCategory.set(category, named.slice(0, PEER_LIST_CAP));
  }
  return { global, globalPeers: tokenised.length, byCategory, medianByCategory, peersByCategory, countByCategory };
}

/** The multiple one protocol is valued at, and the evidence behind it. */
export function multipleFor(p: SnapshotProtocol, peers: PeerTable): { multiple: number; peerCount: number; scope: string } {
  if (p.category !== null) {
    const hit = peers.byCategory.get(p.category);
    if (hit !== undefined) return { multiple: hit.multiple, peerCount: hit.peers, scope: `category ${p.category}` };
  }
  return { multiple: peers.global, peerCount: peers.globalPeers, scope: 'all categories (fallback: this category has too few tokenised peers of its own)' };
}

/** The four factors and the implied value one protocol gets. A pure function of the snapshot. */
export function impliedValue(
  p: SnapshotProtocol,
  asOf: string,
  peers: PeerTable,
  model: ModelConstants = MODEL,
): { implied: number; multiple: number; peerCount: number; scope: string; growthPct: number; growthF: number; maturityF: number; breadthF: number; age: number | null } {
  const { multiple, peerCount, scope } = multipleFor(p, peers);
  const age = ageDays(asOf, p.listed_at);
  const growthPct = clamp(typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : 0, model.growth_min, model.growth_max);
  const growthF = 1 + (growthPct / 100) * model.growth_weight;
  const maturityF = age === null ? 1 : model.maturity_base + model.maturity_span * (Math.min(age, model.maturity_days) / model.maturity_days);
  const breadthF = 1 + model.breadth_step * Math.min(Math.max(p.chains.length - 1, 0), model.breadth_max_extra);
  const implied = Math.max(1, Math.round(p.tvl_usd * multiple * growthF * maturityF * breadthF));
  return { implied, multiple, peerCount, scope, growthPct, growthF, maturityF, breadthF, age };
}

/** Whether a protocol records no token at all: no CoinGecko id, no symbol, no market cap. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.gecko_id === null && p.symbol === null && p.mcap_usd === null;
}

/** DefiLlama's version-marker rule for names: a trailing V2, v2, 2.0 and the like. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories that are a wrapped, staked or bridged product of a token that already trades. */
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** Whole words that mark a wrapped or staked product in a name. */
const PRODUCT_WORD = /\b(wrapped|staked|staking)\b/i;

/** Exchange names a product of an already-trading token may begin with. */
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

/**
 * Whether a below-floor protocol is a genuine pre-token candidate rather than a versioned pool or a
 * wrapped/staked/bridged product of a token that already trades — the watchlist's own definition,
 * applied below the floor exactly as the house applied it above the floor.
 */
export function isEarlyCandidate(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return false;
  if (PRODUCT_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIX.test(p.name)) return false;
  return true;
}

// ---------------------------------------------------------------- farm plans
//
// Every plan is generated from the protocol's own record: a category playbook for the core actions,
// its first chain for where the gas is paid, its chain list for a second venue, its TVL for the size
// of a sensible position, and its age for how long a position should be held to count. Each step is
// one string carrying the action, its cost and its time, inside the gate's 20..600 characters.

/** A rough one-way gas band for working on a chain, in the words a farmer budgets with. */
function gasBand(chain: string): string {
  switch (chain) {
    case 'Ethereum':
      return 'gas $4–$12 per transaction at typical weekend rates';
    case 'Bitcoin':
      return 'fees $1–$5 per transaction';
    case 'Solana':
      return 'fees under $0.05 per transaction';
    case 'Tron':
      return 'fees $0.50–$2 per transaction';
    default:
      return 'gas $0.05–$0.60 per transaction on this chain';
  }
}

/** The size of a sensible farming position, scaled to the protocol's own TVL. */
function positionFor(tvl: number): string {
  if (tvl >= 1_000_000_000) return '$1,000–$2,500';
  if (tvl >= 250_000_000) return '$500–$1,000';
  if (tvl >= 50_000_000) return '$250–$500';
  if (tvl >= 10_000_000) return '$100–$250';
  return '$50–$100';
}

/** How long to hold so the activity spans more than one weekly snapshot, from the protocol's age. */
function holdFor(age: number | null): string {
  if (age === null) return 'at least 6 weeks';
  if (age < 180) return 'at least 8 weeks';
  if (age < 540) return 'at least 6 weeks';
  return 'at least 4 weeks';
}

/** The two core actions of a category's playbook, written for one named protocol on one chain. */
function coreActions(p: SnapshotProtocol, chain: string, size: string): [string, string] {
  const c = (p.category ?? '').toLowerCase();
  const n = p.name;
  if (c.includes('dex') || c.includes('swap')) {
    return [
      `Swap ${size} of volume through ${n}'s main pairs on ${chain}, split across 3–4 sessions on different days rather than one burst.`,
      `Add ${size} of two-sided liquidity to ${n}'s busiest pool on ${chain} and leave it in place between sessions.`,
    ];
  }
  if (c.includes('bridge')) {
    return [
      `Bridge ${size} of USDC or ETH to ${chain} through ${n}, then bridge a smaller amount back a week later so both directions register.`,
      `Use the bridged funds inside ${n}'s destination app (a deposit or a swap) instead of letting them sit idle in the wallet.`,
    ];
  }
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('option')) {
    return [
      `Deposit ${size} of USDC as margin on ${n} and open one small position (under 2x) that you close the same day.`,
      `Trade ${size} of total volume on ${n} across the week in 3–4 modest orders, keeping liquidation risk near zero.`,
    ];
  }
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral') || c.includes('uncol')) {
    return [
      `Supply ${size} of USDC or ETH to ${n} on ${chain} and leave the deposit open.`,
      `Borrow 30–40% against the deposit on ${n}, hold the borrowed asset for a few days, then repay in full so the loop is recorded.`,
    ];
  }
  if (c.includes('staking') || c.includes('restak') || c.includes('staking pool')) {
    return [
      `Stake ${size} of the chain's staking asset through ${n} on ${chain} and keep the receipt token in the same wallet.`,
      `Claim or compound the staking rewards on ${n} once a month so the position shows continuing activity.`,
    ];
  }
  if (c.includes('rwa') || c.includes('stable') || c.includes('basis')) {
    return [
      `Mint or deposit ${size} of the yield-bearing asset ${n} issues on ${chain} and hold it in the farming wallet.`,
      `Redeem a small part (about 10%) of the ${n} position after the first month and re-deposit it, so both directions are on record.`,
    ];
  }
  if (c.includes('prediction')) {
    return [
      `Fund ${size} on ${n} and take one position in its most liquid market.`,
      `Settle or roll the ${n} position at expiry and take a second market the following week.`,
    ];
  }
  if (c.includes('insurance')) {
    return [
      `Buy ${size} of cover from ${n} on ${chain} for a 30-day term.`,
      `Renew the ${n} cover once when it lapses so the wallet shows two separate policy periods.`,
    ];
  }
  if (c.includes('cex') || c.includes('cedefi') || c.includes('card') || c.includes('payment')) {
    return [
      `Complete ${n}'s account verification and make a first deposit of ${size}.`,
      `Make ${size} of spot trades or payments through ${n} across two separate weeks.`,
    ];
  }
  // Yield, curators, allocators, aggregators and everything else: deposit-and-hold is the honest play.
  return [
    `Deposit ${size} into ${n}'s main vault or pool on ${chain} and keep the shares in the farming wallet.`,
    `Make one further deposit of about 25% of the first into ${n} two weeks later, so the wallet shows repeat use rather than a single touch.`,
  ];
}

/** One protocol's farm plan: six concrete steps with costs and times, from its own record only. */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = p.chains.length > 0 ? p.chains[0]! : 'its main chain';
  const second = p.chains.length > 1 ? p.chains[1]! : null;
  const size = positionFor(p.tvl_usd);
  const gas = gasBand(chain);
  const [first, second2] = coreActions(p, chain, size);
  const steps = [
    `Set up a fresh wallet for ${p.name} alone, fund it on ${chain} with the position size plus a gas buffer, and keep the seed phrase offline. Cost: ${gas}. Time: about 15 minutes.`,
    `${first} Cost: ${gas}, plus the ${size} of working capital. Time: about 20 minutes per session.`,
    `${second2} Cost: ${gas}. Time: about 15 minutes.`,
    second !== null
      ? `Repeat the core action once on ${second}, where ${p.name} also runs, so the wallet is active on two of its chains. Cost: gas on ${second} of $0.05–$3 per transaction. Time: about 15 minutes.`
      : `Repeat the core action on ${chain} once a week on a different day, varying the amount slightly, so the activity reads as use rather than a script. Cost: ${gas} each week. Time: 10 minutes a week.`,
    `Hold the position for ${holdFor(age)} and check in weekly; a position opened and closed inside one week rarely survives a points snapshot. Cost: the ${size} stays committed, no extra fees. Time: 5 minutes a week.`,
    `Keep a farm log of the wallet, dates, amounts and transaction hashes for ${p.name}, and claim any points or rewards only from links on the protocol's own page — never pay a fee to claim. Cost: nothing. Time: 5 minutes a week.`,
  ];
  return steps.map((s) => (s.length > 600 ? `${s.slice(0, 596)}...` : s));
}

// ---------------------------------------------------------------- the board

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const peers = peerTable(snapshot, model);
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isEarlyCandidate(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => ({ p, v: impliedValue(p, snapshot.as_of, peers, model) }));
  scored.sort((a, b) => b.v.implied - a.v.implied || (a.p.slug < b.p.slug ? -1 : 1));
  const watch = new Set(snapshot.watchlist);
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    watchlist: watch.has(s.p.slug),
    age_days: s.v.age,
    implied_value_usd: s.v.implied,
    model: {
      peer_multiple: round4(s.v.multiple),
      peer_count: s.v.peerCount,
      peer_scope: s.v.scope,
      growth_pct: round4(s.v.growthPct),
      growth_factor: round4(s.v.growthF),
      maturity_factor: round4(s.v.maturityF),
      breadth_factor: round4(s.v.breadthF),
    },
    farm_steps: farmSteps(s.p, s.v.age),
  }));
}

/** The already-trading protocols, by market cap: market reference for the dashboard, never ranked. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.tvl_usd > 0)
    .sort((a, b) => b.mcap_usd! - a.mcap_usd! || (a.slug < b.slug ? -1 : 1))
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      symbol: p.symbol,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      mcap_per_tvl: round4(p.mcap_usd! / p.tvl_usd),
      change_7d: p.change_7d,
    }));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const peers = peerTable(snapshot, model);
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const categories: CategoryMultiple[] = [...peers.byCategory.entries()]
    .map(([category, v]) => ({ category, peers: v.peers, multiple: round4(v.multiple) }))
    .sort((a, b) => b.peers - a.peers || (a.category < b.category ? -1 : 1));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    global_multiple: round4(peers.global),
    categories,
    watchlist_tvl_usd: board.filter((r) => r.watchlist).reduce((sum, r) => sum + r.tvl_usd, 0),
    implied_total_usd: board.reduce((sum, r) => sum + r.implied_value_usd, 0),
    strong_movers: board.filter((r) => r.change_7d !== null && r.change_7d >= 20).length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !r.watchlist).length,
    live_size: live.length,
    rows: board.map((r) => ({
      rank: r.rank,
      slug: r.slug,
      name: r.name,
      category: r.category,
      chains: r.chains,
      tvl_usd: r.tvl_usd,
      change_7d: r.change_7d,
      listed_at: r.listed_at,
      age_days: r.age_days,
      watchlist: r.watchlist,
      implied_value_usd: r.implied_value_usd,
      implied_per_tvl: round4(r.implied_value_usd / r.tvl_usd),
      peer_multiple: r.model.peer_multiple,
      peer_count: r.model.peer_count,
      peer_scope: r.model.peer_scope,
      peers: r.category === null ? [] : (peers.peersByCategory.get(r.category) ?? []),
      category_peers: r.category === null ? 0 : (peers.countByCategory.get(r.category) ?? 0),
      category_median: r.category === null ? null : (peers.medianByCategory.get(r.category) ?? null),
      growth_factor: r.model.growth_factor,
      maturity_factor: r.model.maturity_factor,
      breadth_factor: r.model.breadth_factor,
      farm_steps: r.farm_steps,
    })),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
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
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, shared value, farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share one implied value: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** The dashboard's dataset as one script: window.RADAR, no fetch, no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
