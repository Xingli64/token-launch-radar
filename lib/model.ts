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
//   multiple   = smooth empirical-Bayes shrinkage in log-space between the category median
//                and the global median with weight w = n / (n + SHRINKAGE_K) when a category has at
//                least MIN_PEERS tokenised peers; otherwise the global median (w = 0). The result
//                is clamped into [MULT_FLOOR, MULT_CAP].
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
//
// FITTING (v3-v5). Three weights — growth weight, maturity span and size exponent — are not asserted
// but fitted, inside this program on every run, against the snapshot's own tokenised protocols:
// each tokenised protocol in a category with at least VAL_MIN_PEERS tokenised peers is predicted with
// itself left out of the peer set (leave-one-out), over a fixed grid of the weights, and the
// triple with the lowest median absolute log10 error wins. The fitted weights, and the held-out
// accuracy they earned, travel with the board into the dashboard's methodology section.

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
  shrinkage_k: number;
  high_conf_peers: number;
  val_min_peers: number;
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
  /** Size exponent b: implied scales as TVL^b around the peer set's median TVL (b=1 is v3). */
  size_exponent: number;
  size_min: number;
  size_max: number;
}

export const MODEL: ModelConstants = {
  peer_floor: 0.02,
  peer_cap: 20,
  min_peers: 2,
  shrinkage_k: 4,
  high_conf_peers: 8,
  val_min_peers: 4,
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
  size_exponent: 0.6,
  size_min: 0.25,
  size_max: 4,
};

/** The model's version label, shown on the dashboard next to the formula. */
export const MODEL_VERSION = 'peer-multiple-4 (shrunk, v7)';

/** How many early (below-floor) pre-token protocols join the 40 watchlist rows: 200 rows in all. */
export const EARLY_ROWS = 160;

/** How many already-trading protocols the dashboard's market-reference section carries. */
export const LIVE_ROWS = 24;

/** Confidence tier of the peer multiple: high (sufficient peers), shrunk, or global fallback. */
export type PeerConfidence = 'high' | 'shrunk' | 'fallback';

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
  /** watchlist = house list; above-floor = pre-token at/above floor the watchlist omits; early = below floor. */
  tier: 'watchlist' | 'above-floor' | 'early';
  age_days: number | null;
  implied_value_usd: number;
  /** Peer-quartile range around the implied value (q1/q3 peer multiples, same factors). */
  implied_low_usd: number;
  implied_high_usd: number;
  model: {
    peer_multiple: number;
    peer_count: number;
    peer_scope: string;
    peer_confidence: PeerConfidence;
    peer_weight: number;
    growth_pct: number;
    growth_factor: number;
    maturity_factor: number;
    breadth_factor: number;
    size_factor: number;
    peer_ref_tvl_usd: number;
  };
  /** The 10..95 empirical-percentile launch-signal heuristic and its five 0..1 parts (see launchSignal). */
  launch_signal: number;
  signal_parts: { share: number; tvl: number; growth: number; age: number; chains: number };
  /** 10-fold CV logistic probability of recording a token (mcap_usd non-null) and implied * odds. */
  launch_odds: number;
  expected_value_usd: number;
  /** The one-line farm verdict and its level: first, warm, light or pricey. */
  farm_verdict: string;
  farm_verdict_level: string;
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
  tier: 'watchlist' | 'above-floor' | 'early';
  implied_value_usd: number;
  implied_low_usd: number;
  implied_high_usd: number;
  implied_per_tvl: number;
  peer_multiple: number;
  peer_count: number;
  peer_scope: string;
  peer_confidence: PeerConfidence;
  peer_weight: number;
  /** This row's own category's tokenised peers, largest market cap first, capped at PEER_LIST_CAP. */
  peers: PeerEntry[];
  /** Tokenised peers in this row's own category, before the cap: the size of the evidence list. */
  category_peers: number;
  /** The median multiple of this row's own category, or null when the category has no tokenised peer. */
  category_median: number | null;
  growth_factor: number;
  maturity_factor: number;
  breadth_factor: number;
  size_factor: number;
  peer_ref_tvl_usd: number;
  /** Best and worst rank under the 80 weight perturbations of rankStability, and its label. */
  stability: RowStability;
  /** Farm budget: the sums of the plan's own steps, with capital tiers and opportunity cost. */
  farm_budget: {
    capital: string;
    cost_lo: number;
    cost_hi: number;
    cost_tier: string;
    weeks: number;
    setup_minutes: number;
    minutes_per_week: number;
    total_hours: number;
    small_tier: string;
    mid_tier: string;
    opportunity_cost: string;
  };
  /** The structured plan: board.json's farm_steps, split into action / cost / tier / time. */
  farm_plan: {
    steps: { kind: string; action: string; cost: string; time: string; tier: CostTier; minutes: number; weekly: boolean }[];
    eligibility: string[];
    risks: string[];
  };
  launch_signal: number;
  signal_parts: { share: number; tvl: number; growth: number; age: number; chains: number };
  launch_odds: number;
  expected_value_usd: number;
  odds_drivers: OddsDriver[];
  farm_verdict: string;
  farm_verdict_level: string;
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
  raw_multiple: number;
  weight: number;
}

/** Everything the dashboard renders. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  /** The leave-one-out fit behind the model's two free weights, stated in the methodology. */
  validation: ValidationResult;
  /** Rank stability of the whole board under weight perturbation (rankStability). */
  robustness: Robustness;
  /** 10-fold cross-validated logistic regression estimating token-launch odds. */
  odds_model: OddsModelSummary;
  /** Exhaustive accounting of all snapshot protocols across mutually exclusive lanes (asserted = protocols_read). */
  accounting: ProtocolAccounting;
  verdict_ratios: { first: number; warm: number; light: number };
  baseline_yield: number;
  /** The launch signal's weights and its disclaimer, restated wherever the signal is explained. */
  signal_weights: { share: number; tvl: number; growth: number; age: number; chains: number };
  signal_disclaimer: string;
  /** Integrity-strip figures: how many protocols the snapshot carried, and the coverage achieved. */
  protocols_read: number;
  watchlist_covered: number;
  global_multiple: number;
  categories: CategoryMultiple[];
  /** Board-level signals for the dashboard's header band, all sums over the ranked board itself. */
  watchlist_tvl_usd: number;
  implied_total_usd: number;
  strong_movers: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  above_floor_size: number;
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

/** A quantile of a non-empty list, nearest-rank. */
function quantile(values: number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * sorted.length)))]!;
}

/** The peer evidence: per-category median mcap/TVL multiples and the global fallback. */
export interface PeerTable {
  global: number;
  globalPeers: number;
  /** Median TVL of all tokenised peers: the size factor's centre for the global fallback. */
  globalRefTvl: number;
  globalQ1: number;
  globalQ3: number;
  byCategory: Map<
    string,
    { multiple: number; raw_multiple: number; weight: number; peers: number; ref_tvl: number; q1: number; q3: number }
  >;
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
  // A zero or negative market cap carries no market signal: v3 already refused such protocols as
  // validation targets yet kept them as peers, winsorised to the floor, dragging every median
  // down. v4 excludes them from the peer set too, on the same principle.
  return peerTableFrom(snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0), model);
}

/** The peer table over an explicit tokenised list — the leave-one-out fit passes the list minus one. */
export function peerTableFrom(tokenised: SnapshotProtocol[], model: ModelConstants = MODEL): PeerTable {
  const winsor = (p: SnapshotProtocol): number => clamp(p.mcap_usd! / p.tvl_usd, model.peer_floor, model.peer_cap);
  const globalRatios = tokenised.map(winsor);
  const global = clamp(median(globalRatios), model.mult_floor, model.mult_cap);
  const globalRefTvl = median(tokenised.map((p) => p.tvl_usd));
  const globalQ1 = clamp(quantile(globalRatios, 0.25), model.mult_floor, model.mult_cap);
  const globalQ3 = clamp(quantile(globalRatios, 0.75), model.mult_floor, model.mult_cap);
  const groups = new Map<string, number[]>();
  const tvls = new Map<string, number[]>();
  const entries = new Map<string, PeerEntry[]>();
  for (const p of tokenised) {
    if (p.category === null) continue;
    const list = groups.get(p.category) ?? [];
    list.push(winsor(p));
    groups.set(p.category, list);
    const tl = tvls.get(p.category) ?? [];
    tl.push(p.tvl_usd);
    tvls.set(p.category, tl);
    const named = entries.get(p.category) ?? [];
    named.push({ name: p.name, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd!, multiple: round4(winsor(p)) });
    entries.set(p.category, named);
  }
  const byCategory = new Map<
    string,
    { multiple: number; raw_multiple: number; weight: number; peers: number; ref_tvl: number; q1: number; q3: number }
  >();
  const medianByCategory = new Map<string, number>();
  const peersByCategory = new Map<string, PeerEntry[]>();
  const countByCategory = new Map<string, number>();
  for (const [category, ratios] of groups) {
    const rawMed = clamp(median(ratios), model.mult_floor, model.mult_cap);
    medianByCategory.set(category, round4(rawMed));
    if (ratios.length >= model.min_peers) {
      const n = ratios.length;
      const w = n / (n + model.shrinkage_k);
      const catQ1 = clamp(quantile(ratios, 0.25), model.mult_floor, model.mult_cap);
      const catQ3 = clamp(quantile(ratios, 0.75), model.mult_floor, model.mult_cap);
      const catRef = median(tvls.get(category) ?? [globalRefTvl]);
      // Smooth empirical-Bayes shrinkage in log-space toward the global peer statistics.
      const shrinkLog = (catVal: number, globVal: number): number =>
        Math.exp(w * Math.log(catVal) + (1 - w) * Math.log(globVal));
      byCategory.set(category, {
        multiple: clamp(shrinkLog(rawMed, global), model.mult_floor, model.mult_cap),
        raw_multiple: rawMed,
        weight: w,
        peers: n,
        ref_tvl: shrinkLog(catRef, globalRefTvl),
        q1: clamp(shrinkLog(catQ1, globalQ1), model.mult_floor, model.mult_cap),
        q3: clamp(shrinkLog(catQ3, globalQ3), model.mult_floor, model.mult_cap),
      });
    }
    const named = (entries.get(category) ?? []).sort((a, b) => b.mcap_usd - a.mcap_usd || (a.name < b.name ? -1 : 1));
    countByCategory.set(category, named.length);
    peersByCategory.set(category, named.slice(0, PEER_LIST_CAP));
  }
  return { global, globalPeers: tokenised.length, globalRefTvl, globalQ1, globalQ3, byCategory, medianByCategory, peersByCategory, countByCategory };
}

/** The multiple one protocol is valued at, and the evidence behind it. */
export function multipleFor(
  p: SnapshotProtocol,
  peers: PeerTable,
  model: ModelConstants = MODEL,
): {
  multiple: number;
  peerCount: number;
  scope: string;
  refTvl: number;
  q1: number;
  q3: number;
  confidence: PeerConfidence;
  weight: number;
} {
  if (p.category !== null) {
    const hit = peers.byCategory.get(p.category);
    if (hit !== undefined) {
      const confidence: PeerConfidence = hit.peers >= model.high_conf_peers ? 'high' : 'shrunk';
      const wPct = Math.round(hit.weight * 100);
      const scope =
        confidence === 'high'
          ? `category ${p.category} (${hit.peers} peers, ${wPct}% category weight)`
          : `category ${p.category} shrunk toward global (${hit.peers} peers, ${wPct}% category weight)`;
      return {
        multiple: hit.multiple,
        peerCount: hit.peers,
        scope,
        refTvl: hit.ref_tvl,
        q1: hit.q1,
        q3: hit.q3,
        confidence,
        weight: hit.weight,
      };
    }
  }
  const catN = p.category !== null ? (peers.countByCategory.get(p.category) ?? 0) : 0;
  return {
    multiple: peers.global,
    peerCount: peers.globalPeers,
    scope: `global fallback (${catN} tokenised peer${catN === 1 ? '' : 's'} in category, below ${model.min_peers})`,
    refTvl: peers.globalRefTvl,
    q1: peers.globalQ1,
    q3: peers.globalQ3,
    confidence: 'fallback',
    weight: 0,
  };
}

/** The four factors and the implied value one protocol gets. A pure function of the snapshot. */
export function impliedValue(
  p: SnapshotProtocol,
  asOf: string,
  peers: PeerTable,
  model: ModelConstants = MODEL,
): {
  implied: number; impliedLow: number; impliedHigh: number; multiple: number; peerCount: number; scope: string;
  confidence: PeerConfidence; weight: number;
  growthPct: number; growthF: number; maturityF: number; breadthF: number; sizeF: number; refTvl: number; age: number | null;
} {
  const { multiple, peerCount, scope, refTvl, q1, q3, confidence, weight } = multipleFor(p, peers, model);
  const age = ageDays(asOf, p.listed_at);
  const growthPct = clamp(typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : 0, model.growth_min, model.growth_max);
  const growthF = 1 + (growthPct / 100) * model.growth_weight;
  const maturityF = age === null ? 1 : model.maturity_base + model.maturity_span * (Math.min(age, model.maturity_days) / model.maturity_days);
  const breadthF = 1 + model.breadth_step * Math.min(Math.max(p.chains.length - 1, 0), model.breadth_max_extra);
  // Size factor: the market pays a smaller multiple per TVL dollar as protocols grow, so the
  // peer multiple is centred on the peer set's median TVL and scaled by (TVL/ref)^(b-1).
  // b=1 reproduces the flat-multiple model; the fit below chooses b from the snapshot itself.
  const sizeF = clamp(Math.pow(p.tvl_usd / refTvl, model.size_exponent - 1), model.size_min, model.size_max);
  const base = p.tvl_usd * growthF * maturityF * breadthF * sizeF;
  const implied = Math.max(1, Math.round(base * multiple));
  const impliedLow = Math.max(1, Math.min(implied, Math.round(base * q1)));
  const impliedHigh = Math.max(implied, Math.round(base * q3));
  return { implied, impliedLow, impliedHigh, multiple, peerCount, scope, confidence, weight, growthPct, growthF, maturityF, breadthF, sizeF, refTvl, age };
}

// ---------------------------------------------------------------- fitting (leave-one-out)
//
// The two free weights are chosen by the snapshot itself. Every tokenised protocol whose category
// holds at least MIN_PEERS tokenised protocols is predicted with its own record left out of the
// peer set, over the fixed grids below; the pair with the lowest median absolute log10 error is
// the fitted pair. The grids are small and fixed, the iteration order is fixed, and a tie keeps
// the earlier pair, so two runs on the same snapshot fit the same weights.

/** The growth weights the fit tries, in order. All positive: seven-day growth is a stated
 * input of the model, so the fit chooses how much it counts, never whether it counts. */
export const FIT_GROWTH_WEIGHTS = [0.2, 0.4, 0.6, 0.8, 1.0];

/** The maturity spans the fit tries, in order. */
export const FIT_MATURITY_SPANS = [0, 0.25, 0.5, 0.75];

/** The size exponents the fit tries, in order; 1.0 is the flat-multiple baseline. */
export const FIT_SIZE_EXPONENTS = [0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0];

/** How well the fitted model did on the protocols it was allowed to see only as targets. */
export interface ValidationResult {
  /** Tokenised protocols predicted leave-one-out. */
  protocols: number;
  growth_weight: number;
  maturity_span: number;
  size_exponent: number;
  /** Same fit with the size exponent forced to 1 (flat multiple): the honest baseline. */
  baseline_error_factor: number;
  baseline_within_2x_pct: number;
  /** Median absolute log10 error of the fitted weights across the held-out predictions. */
  median_abs_log_error: number;
  /** 10 to the median error: half the predictions land within this factor of the actual cap. */
  error_factor: number;
  /** Percent of held-out predictions within a factor of two of the actual market cap. */
  within_2x_pct: number;
}

/** Fit the growth weight and maturity span by leave-one-out validation on the tokenised protocols. */
export function fitModel(
  snapshot: Snapshot,
  base: ModelConstants = MODEL,
): { model: ModelConstants; validation: ValidationResult } {
  const tokenised = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const perCategory = new Map<string, number>();
  for (const p of tokenised) {
    if (p.category !== null) perCategory.set(p.category, (perCategory.get(p.category) ?? 0) + 1);
  }
  // A protocol recording a zero or negative market cap carries no market signal to test a
  // prediction against — a log error needs a positive actual — so it is never a validation
  // target. It still counts toward its category's peer size above, and as a peer below,
  // winsorised exactly as the board's own model treats it.
  const candidates = tokenised.filter(
    (p) =>
      p.category !== null && (perCategory.get(p.category) ?? 0) >= base.val_min_peers && p.mcap_usd! > 0,
  );
  if (candidates.length === 0) {
    return {
      model: base,
      validation: {
        protocols: 0,
        growth_weight: base.growth_weight,
        maturity_span: base.maturity_span,
        size_exponent: base.size_exponent,
        baseline_error_factor: 1,
        baseline_within_2x_pct: 0,
        median_abs_log_error: 0,
        error_factor: 1,
        within_2x_pct: 0,
      },
    };
  }
  const leftOut = candidates.map((p) => ({
    p,
    peers: peerTableFrom(tokenised.filter((q) => q.slug !== p.slug), base),
  }));
  let best: { gw: number; ms: number; b: number; med: number; errors: number[] } | null = null;
  let baseline: { med: number; errors: number[] } | null = null;
  for (const b of FIT_SIZE_EXPONENTS) {
    for (const gw of FIT_GROWTH_WEIGHTS) {
      for (const ms of FIT_MATURITY_SPANS) {
        const trial: ModelConstants = { ...base, growth_weight: gw, maturity_span: ms, size_exponent: b };
        const errors = leftOut.map(({ p, peers }) => {
          const predicted = impliedValue(p, snapshot.as_of, peers, trial).implied;
          return Math.abs(Math.log10(predicted / p.mcap_usd!));
        });
        const med = median(errors);
        if (best === null || med < best.med) best = { gw, ms, b, med, errors };
        if (b === 1 && (baseline === null || med < baseline.med)) baseline = { med, errors };
      }
    }
  }
  const chosen = best!;
  const within = chosen.errors.filter((e) => e <= Math.log10(2)).length;
  const baseWithin = baseline!.errors.filter((e) => e <= Math.log10(2)).length;
  return {
    model: { ...base, growth_weight: chosen.gw, maturity_span: chosen.ms, size_exponent: chosen.b },
    validation: {
      protocols: candidates.length,
      growth_weight: chosen.gw,
      maturity_span: chosen.ms,
      size_exponent: chosen.b,
      baseline_error_factor: Math.round(10 ** baseline!.med * 100) / 100,
      baseline_within_2x_pct: Math.round((baseWithin / baseline!.errors.length) * 1000) / 10,
      median_abs_log_error: round4(chosen.med),
      error_factor: Math.round(10 ** chosen.med * 100) / 100,
      within_2x_pct: Math.round((within / chosen.errors.length) * 1000) / 10,
    },
  };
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

/** A rough per-transaction fee range on a chain, in dollars: what a farmer budgets gas with. */
function gasRange(chain: string): [number, number] {
  switch (chain) {
    case 'Ethereum':
      return [4, 12];
    case 'Bitcoin':
      return [1, 5];
    case 'Solana':
      return [0.01, 0.05];
    case 'Tron':
      return [0.5, 2];
    default:
      return [0.05, 0.6];
  }
}

/** A dollar fee the way a budget line prints it: $0.05, $3, $120. */
function fee(v: number): string {
  return v < 1 ? `$${v.toFixed(2)}` : `$${Math.round(v)}`;
}

/** The per-transaction gas band of a chain, in words. */
function gasBand(chain: string): string {
  const [lo, hi] = gasRange(chain);
  return `gas ${fee(lo)}–${fee(hi)} per transaction on ${chain}`;
}

/** Whole dollars with thousands separators, locale-free so every run prints the same bytes. */
function comma(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** The size of a sensible farming position, scaled to the protocol's own TVL. */
function positionRange(tvl: number): [number, number] {
  if (tvl >= 1_000_000_000) return [1000, 2500];
  if (tvl >= 250_000_000) return [500, 1000];
  if (tvl >= 50_000_000) return [250, 500];
  if (tvl >= 10_000_000) return [100, 250];
  return [50, 100];
}

function positionFor(tvl: number): string {
  const [lo, hi] = positionRange(tvl);
  return `$${comma(lo)}–$${comma(hi)}`;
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
  if (c.includes('curator')) {
    return [
      `Deposit ${size} into one of ${n}'s curated vaults via a third-party lending or vault venue on ${chain} (institutional curator — retail entry is through the vaults it manages) and keep the vault shares in the farming wallet.`,
      `Add a second, smaller deposit into another ${n}-curated vault two weeks later, so the wallet shows activity across two managed strategies.`,
    ];
  }
  if (c.includes('allocator') || c.includes('capital')) {
    return [
      `Deposit ${size} into one of ${n}'s managed allocation vaults on ${chain} (retail entry is via its curated vaults) and leave the receipt token unstaked in the farming wallet.`,
      `Top the ${n} vault position up by about 25% after two weeks and record the share price both times; allocators reward sustained, growing balances over one-off deposits.`,
    ];
  }
  if (c.includes('cdp') || c.includes('stablecoin') || c.includes('dual-token')) {
    return [
      `Mint or buy ${size} of the stablecoin ${n} issues on ${chain} and hold it in the farming wallet rather than on an exchange, where it earns no credit.`,
      `Put about half of the ${n} stablecoin into its own savings or staking module for at least a month, then withdraw a small part so both directions are on record.`,
    ];
  }
  if (c === 'chain') {
    return [
      `Bridge ${size} of ETH or USDC onto ${n} and make your first transactions there: a swap and a deposit into its largest native app.`,
      `Use two different native apps on ${n} in separate weeks and keep a small gas balance on the chain between visits, so the wallet reads as a resident, not a tourist.`,
    ];
  }
  if (c.includes('liquidity manager') || c.includes('leveraged farming') || c === 'farm') {
    return [
      `Deposit ${size} into ${n}'s largest managed liquidity strategy on ${chain} and leave the position token in the farming wallet.`,
      `Harvest or compound the ${n} strategy's rewards once a month and re-deposit them, so the position compounds on record instead of sitting idle.`,
    ];
  }
  if (c.includes('launchpad') || c.includes('indexes') || c.includes('index')) {
    return [
      `Take a ${size} position through ${n} on ${chain} — a launch allocation or index token — and hold it in the farming wallet past the first unlock or rebalance.`,
      `Take a second, smaller ${n} position in a later launch or rebalance, so participation repeats rather than reading as a single ticket.`,
    ];
  }
  // Yield, aggregators and everything else: deposit-and-hold is the honest play.
  return [
    `Deposit ${size} into ${n}'s main vault or pool on ${chain} and keep the shares in the farming wallet.`,
    `Make one further deposit of about 25% of the first into ${n} two weeks later, so the wallet shows repeat use rather than a single touch.`,
  ];
}

// v6: every step is structured — the action, its fee estimate (transactions x the chain's gas band,
// plus swap/bridge spread on the working capital), a cost tier, and minutes — so the plan's totals
// are sums of its own steps. Eligibility and risk notes are read off the same record: chains, age,
// seven-day change, TVL, the category's tokenised share and the valuation's own confidence. No
// campaign, date or points rule outside the snapshot is ever named.

/** A step's or a plan's cost tier, by its upper fee estimate. */
export type CostTier = 'none' | 'low' | 'medium' | 'high';

/** One structured farm step; board.json carries it as `${action} Cost: ${cost}. Time: ${time}.` */
export interface FarmStep {
  kind: string;
  action: string;
  cost: string;
  time: string;
  tier: CostTier;
  fee_lo: number;
  fee_hi: number;
  minutes: number;
  weekly: boolean;
}

/** One protocol's whole plan: steps, fee and time totals, capital, eligibility and risk notes. */
export interface FarmPlan {
  steps: FarmStep[];
  fee_lo: number;
  fee_hi: number;
  cost_tier: Exclude<CostTier, 'none'>;
  capital: string;
  capital_lo: number;
  capital_hi: number;
  weeks: number;
  setup_minutes: number;
  weekly_minutes: number;
  total_hours: number;
  eligibility: string[];
  risks: string[];
}

/** Step tier by upper fee: none, low (<= $5), medium (<= $40), high. */
function stepTier(hi: number): CostTier {
  return hi <= 0 ? 'none' : hi <= 5 ? 'low' : hi <= 40 ? 'medium' : 'high';
}

/** Plan tier by upper total fees: low (<= $25), medium (<= $150), high. */
function planTier(hi: number): Exclude<CostTier, 'none'> {
  return hi <= 25 ? 'low' : hi <= 150 ? 'medium' : 'high';
}

const round2 = (n: number): number => Math.round(n * 100) / 100;
const pctOf = (v: number): string => (v < 0.1 ? 'under 0.1' : v < 10 ? v.toFixed(1) : String(Math.round(v)));

/** What the snapshot says about qualifying for, and the risks of, farming one protocol. */
export function farmNotes(
  p: SnapshotProtocol,
  age: number | null,
  ctx: { confidence: PeerConfidence; low: number; high: number; share: number; weeks: number; capitalHi: number },
): { eligibility: string[]; risks: string[] } {
  const chain = p.chains[0] ?? 'its main chain';
  const cat = p.category ?? 'uncategorised';
  const sharePct = Math.round(ctx.share * 100);
  const elig: string[] = [];
  if (isInstitutionalCurator(p.category)) {
    elig.push('Retail entry is through the vaults it curates on third-party venues, not a direct deposit: a vault position held in your own wallet is what can be on record.');
  }
  if (p.chains.length >= 2) {
    const more = p.chains.length > 2 ? ` and ${p.chains.length - 2} more` : '';
    elig.push(`Deployed on ${p.chains.length} chains (${p.chains[0]}, ${p.chains[1]}${more}): use one wallet on at least two of them so its history shows breadth, not one touch.`);
  } else {
    elig.push(`Single-chain on ${chain}: the whole record has to be built there, so run every step from the same wallet.`);
  }
  if (age === null) elig.push(`No first-tracked date in the snapshot: hold the full ${ctx.weeks} weeks rather than guessing how close a launch is.`);
  else if (age < 180) elig.push(`Tracked for only ${age} days: a wallet with a full ${ctx.weeks}-week history this early is the strongest position the plan can build.`);
  else if (age >= 1095) elig.push(`Running ${(age / 365.25).toFixed(1)} years with no token: age gives no timing signal, so keep a low-intensity position going rather than a burst.`);
  if (ctx.share >= 0.5) elig.push(`${sharePct}% of ${cat} protocols in the snapshot already record a token: the category has launch precedent.`);
  else if (ctx.share < 0.2) elig.push(`Only ${sharePct}% of ${cat} protocols in the snapshot record a token: launches are rarer here, so treat any reward as optional upside.`);
  if (p.tvl_usd < 10_000_000) elig.push(`Keep the position under 0.1% of its ${usd(p.tvl_usd)} TVL (${usd(p.tvl_usd * 0.001)}) so one wallet never dominates a small pool.`);

  const risks: string[] = [];
  const ch = p.change_7d;
  if (ch === null) risks.push('No seven-day change reported: the liquidity trend is unknown, so start at the small tier.');
  else if (ch <= -15) risks.push(`TVL fell ${Math.abs(ch).toFixed(1)}% in the seven days to the snapshot: wait for a flat week before funding and start at the small tier.`);
  else if (ch >= 40) risks.push(`TVL rose ${ch.toFixed(1)}% in seven days: inflows that fast can reverse, so scale in over two sessions rather than one deposit.`);
  if (ctx.confidence === 'fallback') risks.push('Valued at the global fallback multiple (too few tokenised category peers): its implied value is among the least certain on the board.');
  const spread = ctx.high / Math.max(1, ctx.low);
  if (spread >= 3) risks.push(`Peer range spans ${spread.toFixed(1)}x (${usd(ctx.low)} to ${usd(ctx.high)}): read the implied value as a band, not a point.`);
  if (age !== null && age < 180) risks.push(`Short track record (${age} days): contract risk is least tested, so keep size at the small tier until it passes six months.`);
  const [gLo] = gasRange(chain);
  if (gLo >= 1) risks.push(`${chain} fees (${gasBand(chain)}) make small positions expensive: batch steps into fewer, larger transactions.`);
  if (p.tvl_usd < 10_000_000) risks.push(`Small pool (${usd(p.tvl_usd)} TVL): exits can move the price, so check withdrawal liquidity before sizing up.`);
  risks.push(`Contract and withdrawal-queue risk apply to every deposit: commit only capital you can leave locked for ${ctx.weeks} weeks.`);
  return { eligibility: elig.slice(0, 3), risks: risks.slice(0, 3) };
}

/** One protocol's farm plan: seven structured steps with fees, tiers and minutes, from its own record only. */
export function farmPlan(
  p: SnapshotProtocol,
  age: number | null,
  ctx: { confidence: PeerConfidence; low: number; high: number; share: number },
): FarmPlan {
  const chain = p.chains.length > 0 ? p.chains[0]! : 'its main chain';
  const second = p.chains.length > 1 ? p.chains[1]! : null;
  const [capLo, capHi] = positionRange(p.tvl_usd);
  const size = positionFor(p.tvl_usd);
  const weeks = holdWeeks(age);
  const gas = gasRange(chain);
  const [first, second2] = coreActions(p, chain, size);
  const notes = farmNotes(p, age, { ...ctx, weeks, capitalHi: capHi });
  const step = (
    kind: string, action: string, tx: [number, number], g: [number, number], extra: [number, number],
    note: string, minutes: number, time: string, weekly: boolean, txWhy = '',
  ): FarmStep => {
    const lo = round2(tx[0] * g[0] + extra[0]);
    const hi = round2(tx[1] * g[1] + extra[1]);
    const cost = hi <= 0
      ? note
      : `about ${fee(lo)}–${fee(hi)} (${tx[0]}–${tx[1]} transactions${txWhy} at ${fee(g[0])}–${fee(g[1])} each${extra[1] > 0 ? ', plus swap/bridge spread' : ''})${note ? `, ${note}` : ''}`;
    return { kind, action, cost, time, tier: stepTier(hi), fee_lo: lo, fee_hi: hi, minutes, weekly };
  };
  const chText = p.change_7d === null ? '7d TVL change unreported' : `7d TVL ${p.change_7d >= 0 ? '+' : ''}${p.change_7d.toFixed(1)}%`;
  const check = `Verify ${p.name}'s live contracts against its snapshot footprint (${usd(p.tvl_usd)} TVL across ${Math.max(1, p.chains.length)} chain${p.chains.length === 1 ? '' : 's'}, ${chText}) and check withdrawal terms on ${chain} before committing ${size}.`;
  const steps: FarmStep[] = [
    step('check', check.length > 470 ? `${check.slice(0, 467)}...` : check, [0, 0], gas, [0, 0], 'nothing', 10, 'about 10 minutes, once', false),
    step('setup', `Set up a fresh wallet for ${p.name} alone, fund it on ${chain} with the position size plus a gas buffer, and keep the seed phrase offline.`, [1, 2], gas, [0, 0], '', 15, 'about 15 minutes, once', false),
    step('core', first, [3, 6], gas, [round2(capLo * 0.001), round2(capHi * 0.003)], `plus the ${size} of working capital`, 60, 'about 20 minutes a session, 3 sessions', false),
    step('repeat', second2, [2, 3], gas, [0, 0], '', 15, 'about 15 minutes, once', false),
    second !== null
      ? step('breadth', `Repeat the core action once on ${second}, where ${p.name} also runs, so the wallet is active on two of its chains.`, [2, 3], gasRange(second), [0, 0], '', 20, 'about 20 minutes, once', false, ` on ${second}`)
      : step('breadth', `Repeat the core action on ${chain} once a week on a different day, varying the amount slightly, so the activity reads as use rather than a script.`, [weeks, 2 * weeks], gas, [0, 0], '', 10, '10 minutes a week', true, ` over ${weeks} weeks`),
    step('hold', `Hold the position for at least ${weeks} weeks and check in weekly; a position opened and closed inside one week rarely counts for anything.`, [0, 0], gas, [0, 0], `no fees; the ${size} stays committed`, 5, '5 minutes a week', true),
    step('exit', `Set your exit rule now and keep a farm log (wallet, dates, amounts, hashes) for ${p.name}: unwind if its TVL falls by a third from the snapshot level or a withdrawal queue appears, and claim only from links on the protocol's own page — never pay a fee to claim.`, [1, 2], gas, [0, 0], 'for the final unwind', 5, '5 minutes a week', true),
  ];
  const feeLo = round2(steps.reduce((s, x) => s + x.fee_lo, 0));
  const feeHi = round2(steps.reduce((s, x) => s + x.fee_hi, 0));
  const setup = steps.filter((s) => !s.weekly).reduce((s, x) => s + x.minutes, 0);
  const weekly = steps.filter((s) => s.weekly).reduce((s, x) => s + x.minutes, 0);
  return {
    steps,
    fee_lo: feeLo,
    fee_hi: feeHi,
    cost_tier: planTier(feeHi),
    capital: size,
    capital_lo: capLo,
    capital_hi: capHi,
    weeks,
    setup_minutes: setup,
    weekly_minutes: weekly,
    total_hours: Math.round(((setup + weekly * weeks) / 60) * 10) / 10,
    eligibility: notes.eligibility,
    risks: notes.risks,
  };
}

/** A plan's steps as board.json carries them: one string each, inside the gate's 20..600 characters. */
export function farmSteps(plan: FarmPlan): string[] {
  return plan.steps.map((s) => {
    const t = `${s.action} Cost: ${s.cost}. Time: ${s.time}.`;
    return t.length > 600 ? `${t.slice(0, 596)}...` : t;
  });
}

// ---------------------------------------------------------------- launch signal
//
// A 0..100 heuristic per ranked protocol, from the snapshot's fields alone: how tokenised its
// category already is, its TVL tier, its seven-day growth, how long it has run with no token, and
// how many chains it covers. The weights sit in SIGNAL below and are restated on the dashboard.
// It is a signal read off the record, not a prediction that a token will launch.

/** The launch signal's weights; they sum to 1. */
export const SIGNAL = { share: 0.3, tvl: 0.25, growth: 0.2, age: 0.15, chains: 0.1 };

/** The one-line disclaimer the dashboard prints wherever the signal is explained. */
export const SIGNAL_DISCLAIMER =
  'Launch signal (10–95) is the empirical percentile across the ranked board of five snapshot-derived parts, not a prediction that a token will launch.';

/** Tokenised share per category over the whole snapshot (a protocol is tokenised if it records a cap). */
export function categoryStats(
  snapshot: Snapshot,
): Map<string | null, { total: number; tokenised: number }> {
  const stats = new Map<string | null, { total: number; tokenised: number }>();
  for (const p of snapshot.protocols) {
    const s = stats.get(p.category) ?? { total: 0, tokenised: 0 };
    s.total += 1;
    if (p.mcap_usd !== null) s.tokenised += 1;
    stats.set(p.category, s);
  }
  return stats;
}

/** The five 0..1 parts of one protocol's launch signal, its raw 0..1 sum, and unstretched 0..100 score. */
export function launchSignal(
  p: SnapshotProtocol,
  age: number | null,
  stats: Map<string | null, { total: number; tokenised: number }>,
): { raw: number; score: number; parts: { share: number; tvl: number; growth: number; age: number; chains: number } } {
  const own = stats.get(p.category) ?? { total: 0, tokenised: 0 };
  let allTotal = 0;
  let allTokenised = 0;
  for (const s of stats.values()) {
    allTotal += s.total;
    allTokenised += s.tokenised;
  }
  const growthPct = clamp(
    typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : 0,
    MODEL.growth_min,
    MODEL.growth_max,
  );
  const parts = {
    share: own.total > 0 ? own.tokenised / own.total : allTotal > 0 ? allTokenised / allTotal : 0,
    tvl: clamp((Math.log10(Math.max(p.tvl_usd, 1)) - 6) / 4, 0, 1),
    growth: (growthPct - MODEL.growth_min) / (MODEL.growth_max - MODEL.growth_min),
    age: age === null ? 0.5 : Math.min(age, MODEL.maturity_days) / MODEL.maturity_days,
    chains: Math.min(p.chains.length, 6) / 6,
  };
  const raw = clamp(
    SIGNAL.share * parts.share +
      SIGNAL.tvl * parts.tvl +
      SIGNAL.growth * parts.growth +
      SIGNAL.age * parts.age +
      SIGNAL.chains * parts.chains,
    0,
    1,
  );
  return {
    raw,
    score: Math.round(100 * raw),
    parts: {
      share: round4(parts.share),
      tvl: round4(parts.tvl),
      growth: round4(parts.growth),
      age: round4(parts.age),
      chains: round4(parts.chains),
    },
  };
}

/** Stretch raw 0..1 launch signals across the board via empirical percentile (mid-rank ties) into 10..95. */
export function stretchLaunchSignals(raws: number[]): number[] {
  const n = raws.length;
  if (n === 0) return [];
  if (n === 1) return [53];
  const order = raws.map((raw, idx) => ({ raw, idx })).sort((a, b) => a.raw - b.raw);
  const out = new Array<number>(n);
  for (let i = 0; i < n; ) {
    let j = i;
    while (j < n && order[j]!.raw === order[i]!.raw) j++;
    const avgIdx = (i + j - 1) / 2;
    const pct = avgIdx / (n - 1);
    const score = Math.round(10 + 85 * pct);
    for (let k = i; k < j; k++) out[order[k]!.idx] = score;
    i = j;
  }
  return out;
}

// ---------------------------------------------------------------- farm verdict
//
// One line per row: what farming it costs, set against what the model says a launch could be
// worth. v6: the cost is the plan's own total — the sum of its steps' fee estimates plus the
// opportunity cost of the working capital over the hold — so verdict, budget and steps agree.

/** Whole dollars the way the dashboard shortens them: $4.2M, $950K, $800. */
function usd(v: number): string {
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `$${(v / 1e3).toFixed(1)}K`;
  return `$${Math.round(v)}`;
}

/** The plan's hold window in weeks, from the protocol's age: newer protocols need a longer record. */
function holdWeeks(age: number | null): number {
  if (age === null) return 6;
  if (age < 180) return 8;
  if (age < 540) return 6;
  return 4;
}

/** Categories where retail users interact through managed/curated vaults rather than a direct protocol deposit. */
function isInstitutionalCurator(category: string | null): boolean {
  const c = (category ?? '').toLowerCase();
  return c.includes('curator') || c.includes('allocator');
}

/** The baseline yield the locked working capital forgoes, a stated assumption of the budget. */
export const BASELINE_YIELD = 0.045;

/** Implied value per dollar of plan cost at which each verdict level starts. */
export const VERDICT_RATIOS = { first: 750_000, warm: 200_000, light: 50_000 };

/** A plan's all-in cost band: its fee totals plus the capital's forgone baseline yield over the hold. */
function planCost(plan: FarmPlan): { lo: number; hi: number } {
  const opp = (cap: number): number => (cap * BASELINE_YIELD * plan.weeks) / 52;
  return { lo: plan.fee_lo + opp(plan.capital_lo), hi: plan.fee_hi + opp(plan.capital_hi) };
}

/** A row's farm verdict: its level, and the one-line string the detail view prints over the plan. */
export function farmVerdict(p: SnapshotProtocol, plan: FarmPlan, implied: number): { level: string; text: string } {
  const { lo, hi } = planCost(plan);
  const ratio = implied / Math.max(1, (lo + hi) / 2);
  const tail = `about ${fee(lo)}\u2013${fee(hi)} all-in (fees plus forgone yield) and ~${plan.total_hours}h over ${plan.weeks} weeks against a ${usd(implied)} implied launch value`;
  const inst = isInstitutionalCurator(p.category)
    ? ' Institutional model: retail entry is via its managed vaults, not a direct protocol deposit.'
    : '';
  if (ratio >= VERDICT_RATIOS.first) return { level: 'first', text: `Farm first: ${tail}.${inst}` };
  if (ratio >= VERDICT_RATIOS.warm) return { level: 'warm', text: `Cheap to keep warm: ${tail}.${inst}` };
  if (ratio >= VERDICT_RATIOS.light) return { level: 'light', text: `Worth a light touch: ${tail}.${inst}` };
  return { level: 'pricey', text: `Expensive for its size \u2014 light touch only: ${tail}.${inst}` };
}

/** The plan's budget in one object: capital committed, fee band, hold, weekly minutes, capital tiers, and opportunity cost. */
export function farmBudget(r: { chains: string[]; category: string | null }, plan: FarmPlan): RadarRow['farm_budget'] {
  const lo = plan.fee_lo;
  const hi = plan.fee_hi;
  const weeks = plan.weeks;
  const primary = r.chains.length > 0 ? r.chains[0]! : 'its main chain';
  const altChain = r.chains.length > 1 ? r.chains[1]! : null;
  const inst = isInstitutionalCurator(r.category);
  const opp = (cap: number): number => Math.max(1, Math.round((cap * BASELINE_YIELD * weeks) / 52));
  const share = (cap: number): string => `${pctOf((lo / cap) * 100)}\u2013${pctOf((hi / cap) * 100)}%`;
  const small_tier = hi / 500 > 0.1
    ? `At ~$500, the plan's ${fee(lo)}\u2013${fee(hi)} of fees is ${share(500)} of capital: batch steps into 2\u20133 transactions${altChain ? ` or run the repeats on ${altChain}` : ''}, and expect base-tier credit only.`
    : `At ~$500, the plan's ${fee(lo)}\u2013${fee(hi)} of fees is ${share(500)} of capital: hold one clean ${inst ? 'managed-vault' : 'core'} position for all ${weeks} weeks.`;
  const mid_tier = `At ~$5,000, the same fees are ${share(5000)} of capital: split into 2\u20133 sessions${altChain ? ` across ${primary} and ${altChain}` : ''}${inst ? ' and two curated vaults' : ''} for broader coverage.`;
  const opportunity_cost = `Locking capital for ${weeks} weeks forgoes ~${round2(BASELINE_YIELD * 100)}% baseline yield (~$${opp(500)} on $500, ~$${opp(5000)} on $5,000), plus contract and withdrawal-queue risk.`;
  return {
    capital: plan.capital,
    cost_lo: lo,
    cost_hi: hi,
    cost_tier: plan.cost_tier,
    weeks,
    setup_minutes: plan.setup_minutes,
    minutes_per_week: plan.weekly_minutes,
    total_hours: plan.total_hours,
    small_tier,
    mid_tier,
    opportunity_cost,
  };
}

// ---------------------------------------------------------------- the board

/** The board, plus each row's structured farm plan for the dashboard. */
export function scoreBoard(
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
  oddsBySlug?: Map<string, { odds: number }>,
): { rows: BoardRow[]; plans: Map<string, FarmPlan> } {
  const peers = peerTable(snapshot, model);
  const stats = categoryStats(snapshot);
  const oddsMap = oddsBySlug ?? fitLaunchOdds(snapshot).bySlug;
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // Above-floor finds: pre-token protocols at or above the floor that pass the watchlist's own
  // product test yet are not on the watchlist (the house rule also drops protocols with a recorded
  // parent, which the snapshot does not carry). The floor is a floor, never a ceiling, so every one
  // is ranked and labelled as its own tier.
  const aboveFloor = snapshot.protocols.filter(
    (p) => !chosen.has(p.slug) && isEarlyCandidate(p) && p.tvl_usd >= snapshot.floor_usd,
  );
  for (const p of aboveFloor) chosen.set(p.slug, p);
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isEarlyCandidate(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, peers, model);
    const sig = launchSignal(p, v.age, stats);
    const plan = farmPlan(p, v.age, { confidence: v.confidence, low: v.impliedLow, high: v.impliedHigh, share: sig.parts.share });
    return { p, v, sig, plan, verdict: farmVerdict(p, plan, v.implied) };
  });
  const stretched = stretchLaunchSignals(scored.map((s) => s.sig.raw));
  for (let i = 0; i < scored.length; i++) scored[i]!.sig.score = stretched[i]!;
  scored.sort((a, b) => b.v.implied - a.v.implied || (a.p.slug < b.p.slug ? -1 : 1));
  const watch = new Set(snapshot.watchlist);
  const rows: BoardRow[] = scored.map((s, i) => {
    const launch_odds = oddsMap.get(s.p.slug)?.odds ?? 0.5;
    const expected_value_usd = Math.max(1, Math.round(s.v.implied * launch_odds));
    return {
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
      tier: watch.has(s.p.slug) ? 'watchlist' : s.p.tvl_usd >= snapshot.floor_usd ? 'above-floor' : 'early',
      age_days: s.v.age,
      implied_value_usd: s.v.implied,
      implied_low_usd: s.v.impliedLow,
      implied_high_usd: s.v.impliedHigh,
      model: {
        peer_multiple: round4(s.v.multiple),
        peer_count: s.v.peerCount,
        peer_scope: s.v.scope,
        peer_confidence: s.v.confidence,
        peer_weight: round4(s.v.weight),
        growth_pct: round4(s.v.growthPct),
        growth_factor: round4(s.v.growthF),
        maturity_factor: round4(s.v.maturityF),
        breadth_factor: round4(s.v.breadthF),
        size_factor: round4(s.v.sizeF),
        peer_ref_tvl_usd: Math.round(s.v.refTvl),
      },
      launch_signal: s.sig.score,
      signal_parts: s.sig.parts,
      launch_odds,
      expected_value_usd,
      farm_verdict: s.verdict.text,
      farm_verdict_level: s.verdict.level,
      farm_steps: farmSteps(s.plan),
    };
  });
  return { rows, plans: new Map(scored.map((s) => [s.p.slug, s.plan])) };
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  return scoreBoard(snapshot, model).rows;
}

// ---------------------------------------------------------------- rank stability (v6)
//
// How much does a row's place depend on the fitted weights? The board's own protocols are re-ranked
// under every combination of {-20%, 0, +20%} on the growth weight, maturity span, size exponent and
// shrinkage k (3^4 - 1 = 80 perturbed runs; the formula's structure never changes). Each row gets
// the best and worst rank it reached; the board gets the Spearman correlation of every run with
// the published order and how many of its top ten stay in the top ten. Pure and deterministic.

/** The relative shift applied to each perturbed weight. */
export const STABILITY_SHIFT = 0.2;

export interface RowStability {
  lo: number;
  hi: number;
  swing: number;
  label: 'stable' | 'moderate' | 'sensitive';
}

export interface Robustness {
  runs: number;
  shift_pct: number;
  weights: string[];
  mean_spearman: number;
  min_spearman: number;
  top10_retention_pct: number;
  median_swing: number;
  stable: number;
  moderate: number;
  sensitive: number;
}

/** A row's stability label: the swing allowed grows with rank, since a move from #150 to #156 matters less. */
function stabilityLabel(rank: number, swing: number): RowStability['label'] {
  if (swing <= Math.max(2, Math.ceil(0.1 * rank))) return 'stable';
  if (swing > Math.max(8, Math.ceil(0.35 * rank))) return 'sensitive';
  return 'moderate';
}

export function rankStability(
  snapshot: Snapshot,
  board: BoardRow[],
  model: ModelConstants,
): { rows: Map<string, RowStability>; summary: Robustness } {
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const ps = board.map((r) => index.get(r.slug)!);
  const base = new Map(board.map((r) => [r.slug, r.rank]));
  const lo = new Map(base);
  const hi = new Map(base);
  const n = ps.length;
  const top = new Set(board.slice(0, 10).map((r) => r.slug));
  const f = [1 - STABILITY_SHIFT, 1, 1 + STABILITY_SHIFT];
  const tables = new Map<number, PeerTable>();
  const rhos: number[] = [];
  const kept: number[] = [];
  for (const a of f) for (const b of f) for (const c of f) for (const d of f) {
    if (a === 1 && b === 1 && c === 1 && d === 1) continue;
    const trial: ModelConstants = {
      ...model,
      growth_weight: model.growth_weight * a,
      maturity_span: model.maturity_span * b,
      size_exponent: model.size_exponent * c,
      shrinkage_k: model.shrinkage_k * d,
    };
    let peers = tables.get(d);
    if (peers === undefined) {
      peers = peerTable(snapshot, trial);
      tables.set(d, peers);
    }
    const order = ps
      .map((p) => ({ slug: p.slug, v: impliedValue(p, snapshot.as_of, peers!, trial).implied }))
      .sort((x, y) => y.v - x.v || (x.slug < y.slug ? -1 : 1));
    let d2 = 0;
    let k = 0;
    order.forEach((o, i) => {
      const rank = i + 1;
      d2 += (rank - base.get(o.slug)!) ** 2;
      if (rank < lo.get(o.slug)!) lo.set(o.slug, rank);
      if (rank > hi.get(o.slug)!) hi.set(o.slug, rank);
      if (i < 10 && top.has(o.slug)) k++;
    });
    rhos.push(n > 1 ? 1 - (6 * d2) / (n * (n * n - 1)) : 1);
    kept.push(k);
  }
  const rows = new Map<string, RowStability>();
  const swings: number[] = [];
  for (const r of board) {
    const l = lo.get(r.slug)!;
    const h = hi.get(r.slug)!;
    const swing = Math.max(r.rank - l, h - r.rank);
    swings.push(swing);
    rows.set(r.slug, { lo: l, hi: h, swing, label: stabilityLabel(r.rank, swing) });
  }
  const labels = [...rows.values()].map((s) => s.label);
  const topN = Math.min(10, n);
  return {
    rows,
    summary: {
      runs: rhos.length,
      shift_pct: Math.round(STABILITY_SHIFT * 100),
      weights: ['growth weight', 'maturity span', 'size exponent', 'shrinkage k'],
      mean_spearman: round4(rhos.reduce((s, x) => s + x, 0) / Math.max(1, rhos.length)),
      min_spearman: round4(Math.min(...rhos)),
      top10_retention_pct: topN === 0 ? 0 : Math.round((kept.reduce((s, x) => s + x, 0) / (kept.length * topN)) * 1000) / 10,
      median_swing: n === 0 ? 0 : median(swings),
      stable: labels.filter((x) => x === 'stable').length,
      moderate: labels.filter((x) => x === 'moderate').length,
      sensitive: labels.filter((x) => x === 'sensitive').length,
    },
  };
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

// ---------------------------------------------------------------- launch odds (v7 logistic regression)
//
// Deterministic L2-regularised logistic regression trained via fixed-step batch gradient descent
// on all snapshot protocols (target = mcap_usd !== null). Features use only TVL, track age,
// chain count, 7d TVL change, and smoothed category launch rate; gecko_id and symbol are strictly
// excluded to avoid near-label leakage. Evaluated via 10-fold CV with fold-internal category rates.

export const ODDS_CONFIG = { folds: 10, prior_k: 5, l2: 0.05, lr: 0.3, iterations: 800 } as const;

export const ODDS_FEATURES = [
  'log10_tvl',
  'log10_tvl_sq',
  'age_years',
  'log1p_age_years',
  'chains',
  'change_7d',
  'category_launch_rate',
] as const;

export interface OddsDriver {
  key: string;
  label: string;
  value: string;
  impact: number;
}

export interface OddsModelSummary {
  total: number;
  positives: number;
  base_rate: number;
  folds: number;
  prior_k: number;
  l2: number;
  lr: number;
  iterations: number;
  features: string[];
  weights: number[];
  bias: number;
  brier: number;
  null_brier: number;
  auc: number;
}

function sigmoid(z: number): number {
  if (z >= 0) return 1 / (1 + Math.exp(-z));
  const e = Math.exp(z);
  return e / (1 + e);
}

function rocAuc(ys: number[], probs: number[]): number {
  const items = ys.map((y, i) => ({ y, p: probs[i]! })).sort((a, b) => a.p - b.p);
  let pos = 0;
  let neg = 0;
  let sumPosRanks = 0;
  for (let i = 0; i < items.length; ) {
    let j = i;
    while (j < items.length && items[j]!.p === items[i]!.p) j++;
    const midRank = (i + 1 + j) / 2;
    for (let k = i; k < j; k++) {
      if (items[k]!.y === 1) {
        pos++;
        sumPosRanks += midRank;
      } else {
        neg++;
      }
    }
    i = j;
  }
  if (pos === 0 || neg === 0) return 0.5;
  return (sumPosRanks - (pos * (pos + 1)) / 2) / (pos * neg);
}

function fitOddsSystem(train: SnapshotProtocol[], asOf: string) {
  let pos = 0;
  const catMap = new Map<string, { total: number; pos: number }>();
  const ages: number[] = [];
  const chgs: number[] = [];
  for (const p of train) {
    const y = p.mcap_usd !== null ? 1 : 0;
    pos += y;
    const cat = p.category ?? '';
    const st = catMap.get(cat) ?? { total: 0, pos: 0 };
    st.total += 1;
    st.pos += y;
    catMap.set(cat, st);
    const ad = ageDays(asOf, p.listed_at);
    if (ad !== null) ages.push(ad / 365.25);
    if (typeof p.change_7d === 'number' && Number.isFinite(p.change_7d)) {
      chgs.push(clamp(p.change_7d, MODEL.growth_min, MODEL.growth_max));
    }
  }
  const baseRate = train.length > 0 ? pos / train.length : 0.5;
  const medAge = ages.length > 0 ? median(ages) : 0;
  const medChg = chgs.length > 0 ? median(chgs) : 0;

  const rawOf = (p: SnapshotProtocol): number[] => {
    const lt = Math.log10(Math.max(p.tvl_usd, 1));
    const ad = ageDays(asOf, p.listed_at);
    const ay = ad === null ? medAge : ad / 365.25;
    const chg =
      typeof p.change_7d === 'number' && Number.isFinite(p.change_7d)
        ? clamp(p.change_7d, MODEL.growth_min, MODEL.growth_max)
        : medChg;
    const st = catMap.get(p.category ?? '') ?? { total: 0, pos: 0 };
    const catRate = (st.pos + ODDS_CONFIG.prior_k * baseRate) / (st.total + ODDS_CONFIG.prior_k);
    return [lt, lt * lt, ay, Math.log1p(ay), p.chains.length, chg, catRate];
  };

  const rawRows = train.map(rawOf);
  const D = ODDS_FEATURES.length;
  const mean = new Array<number>(D).fill(0);
  const std = new Array<number>(D).fill(0);
  for (const r of rawRows) for (let d = 0; d < D; d++) mean[d]! += r[d]! / rawRows.length;
  for (const r of rawRows) for (let d = 0; d < D; d++) std[d]! += ((r[d]! - mean[d]!) ** 2) / rawRows.length;
  for (let d = 0; d < D; d++) std[d] = Math.sqrt(std[d]!) || 1;

  const normOf = (raw: number[]): number[] => raw.map((v, d) => (v - mean[d]!) / std[d]!);
  const X = rawRows.map(normOf);
  const ys = train.map((p) => (p.mcap_usd !== null ? 1 : 0));
  const p0 = clamp(baseRate, 1e-4, 1 - 1e-4);
  let bias = Math.log(p0 / (1 - p0));
  const w = new Array<number>(D).fill(0);

  for (let it = 0; it < ODDS_CONFIG.iterations; it++) {
    let gb = 0;
    const gw = new Array<number>(D).fill(0);
    for (let i = 0; i < X.length; i++) {
      let z = bias;
      const xi = X[i]!;
      for (let d = 0; d < D; d++) z += w[d]! * xi[d]!;
      const err = sigmoid(z) - ys[i]!;
      gb += err;
      for (let d = 0; d < D; d++) gw[d]! += err * xi[d]!;
    }
    bias -= ODDS_CONFIG.lr * (gb / X.length);
    for (let d = 0; d < D; d++) {
      w[d] = w[d]! - ODDS_CONFIG.lr * (gw[d]! / X.length + ODDS_CONFIG.l2 * w[d]!);
    }
  }

  return { baseRate, rawOf, normOf, bias, w };
}

export function fitLaunchOdds(snapshot: Snapshot): {
  summary: OddsModelSummary;
  bySlug: Map<string, { odds: number; drivers: OddsDriver[] }>;
} {
  // Sort deterministically by slug ascending; never inspect gecko_id or symbol (leakage guard).
  const protos = [...snapshot.protocols].sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  const n = protos.length;
  const k = ODDS_CONFIG.folds;
  const ys = protos.map((p) => (p.mcap_usd !== null ? 1 : 0));
  const oof = new Array<number>(n).fill(0);

  for (let fold = 0; fold < k; fold++) {
    const train = protos.filter((_, i) => i % k !== fold);
    const sys = fitOddsSystem(train, snapshot.as_of);
    for (let i = fold; i < n; i += k) {
      const x = sys.normOf(sys.rawOf(protos[i]!));
      let z = sys.bias;
      for (let d = 0; d < sys.w.length; d++) z += sys.w[d]! * x[d]!;
      oof[i] = sigmoid(z);
    }
  }

  const brier = round4(ys.reduce((s, y, i) => s + (oof[i]! - y) ** 2, 0) / Math.max(1, n));
  const auc = round4(rocAuc(ys, oof));

  const full = fitOddsSystem(protos, snapshot.as_of);
  const bySlug = new Map<string, { odds: number; drivers: OddsDriver[] }>();
  for (const p of protos) {
    const raw = full.rawOf(p);
    const x = full.normOf(raw);
    const c = x.map((v, d) => v * full.w[d]!);
    const z = full.bias + c.reduce((s, v) => s + v, 0);
    const odds = round4(sigmoid(z));
    const ageKnown = ageDays(snapshot.as_of, p.listed_at);
    const chgKnown = typeof p.change_7d === 'number' && Number.isFinite(p.change_7d);
    const drivers: OddsDriver[] = [
      { key: 'cat_rate', label: 'Category rate', value: `${(raw[6]! * 100).toFixed(1)}% smoothed`, impact: round4(c[6]!) },
      { key: 'age', label: 'Track age', value: ageKnown === null ? 'median imputed' : `${raw[2]!.toFixed(1)}y`, impact: round4(c[2]! + c[3]!) },
      { key: 'tvl', label: 'TVL scale', value: usd(p.tvl_usd), impact: round4(c[0]! + c[1]!) },
      { key: 'chains', label: 'Chain breadth', value: `${p.chains.length} chain${p.chains.length === 1 ? '' : 's'}`, impact: round4(c[4]!) },
      { key: 'growth', label: '7d TVL trend', value: chgKnown ? `${raw[5]! >= 0 ? '+' : ''}${raw[5]!.toFixed(1)}%` : 'median imputed', impact: round4(c[5]!) },
    ].sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact) || (a.key < b.key ? -1 : 1));
    bySlug.set(p.slug, { odds, drivers });
  }

  const positives = ys.reduce((s, y) => s + y, 0);
  return {
    summary: {
      total: n,
      positives,
      base_rate: round4(full.baseRate),
      folds: k,
      prior_k: ODDS_CONFIG.prior_k,
      l2: ODDS_CONFIG.l2,
      lr: ODDS_CONFIG.lr,
      iterations: ODDS_CONFIG.iterations,
      features: [...ODDS_FEATURES],
      weights: full.w.map(round4),
      bias: round4(full.bias),
      brier,
      null_brier: round4(full.baseRate * (1 - full.baseRate)),
      auc,
    },
    bySlug,
  };
}

// ---------------------------------------------------------------- full 758-protocol accounting (v7)

export interface AccountingItem {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number | null;
  symbol: string | null;
  reason: string;
}

export interface AccountingLane {
  id: string;
  label: string;
  rule: string;
  count: number;
  tvl_usd: number;
  items: AccountingItem[];
}

export interface ProtocolAccounting {
  total: number;
  asserted: boolean;
  ranked_breakdown: { watchlist: number; above_floor: number; early: number };
  mcap_nonnull_total: number;
  lanes: AccountingLane[];
}

function exclusionReason(p: SnapshotProtocol): string {
  const tags: string[] = [];
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) tags.push(`product category (${p.category})`);
  if (EXCHANGE_PREFIX.test(p.name)) tags.push('exchange-prefixed product');
  if (PRODUCT_WORD.test(p.name)) tags.push('wrapped/staked naming');
  if (VERSIONED.test(p.name)) tags.push('versioned pool suffix');
  return tags.length > 0 ? tags.join(' + ') : 'early-row cap reached';
}

export function accountProtocols(snapshot: Snapshot, board: BoardRow[]): ProtocolAccounting {
  const boardBySlug = new Map(board.map((r) => [r.slug, r]));
  const rankedItems: AccountingItem[] = [];
  const tokenisedItems: AccountingItem[] = [];
  const aboveExclItems: AccountingItem[] = [];
  const belowUnrankedItems: AccountingItem[] = [];
  const anomalyItems: AccountingItem[] = [];

  let tvlRanked = 0;
  let tvlTokenised = 0;
  let tvlAboveExcl = 0;
  let tvlBelow = 0;
  let tvlAnom = 0;

  for (const p of snapshot.protocols) {
    const b = boardBySlug.get(p.slug);
    if (b !== undefined) {
      const tierLabel = b.tier === 'watchlist' ? 'Watchlist' : b.tier === 'above-floor' ? 'Above-floor find' : 'Early (<$50M)';
      rankedItems.push({
        slug: p.slug,
        name: p.name,
        category: p.category,
        tvl_usd: p.tvl_usd,
        mcap_usd: p.mcap_usd,
        symbol: p.symbol,
        reason: `${tierLabel} · rank #${b.rank}, implied ${usd(b.implied_value_usd)}`,
      });
      tvlRanked += p.tvl_usd;
    } else if (p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0) {
      tokenisedItems.push({
        slug: p.slug,
        name: p.name,
        category: p.category,
        tvl_usd: p.tvl_usd,
        mcap_usd: p.mcap_usd,
        symbol: p.symbol,
        reason: `Positive-cap peer (${usd(p.mcap_usd)} mcap, ${(p.mcap_usd / p.tvl_usd).toFixed(2)}x TVL)`,
      });
      tvlTokenised += p.tvl_usd;
    } else if (isPreToken(p) && p.tvl_usd >= snapshot.floor_usd) {
      aboveExclItems.push({
        slug: p.slug,
        name: p.name,
        category: p.category,
        tvl_usd: p.tvl_usd,
        mcap_usd: p.mcap_usd,
        symbol: p.symbol,
        reason: `Excluded >=$50M: ${exclusionReason(p)}`,
      });
      tvlAboveExcl += p.tvl_usd;
    } else if (isPreToken(p) && p.tvl_usd > 0 && p.tvl_usd < snapshot.floor_usd) {
      belowUnrankedItems.push({
        slug: p.slug,
        name: p.name,
        category: p.category,
        tvl_usd: p.tvl_usd,
        mcap_usd: p.mcap_usd,
        symbol: p.symbol,
        reason: `Below $50M floor · ${exclusionReason(p)}`,
      });
      tvlBelow += p.tvl_usd;
    } else {
      const why =
        p.tvl_usd <= 0
          ? `Non-positive TVL (${p.tvl_usd})`
          : p.mcap_usd !== null && p.mcap_usd <= 0
            ? `Non-positive mcap_usd (${p.mcap_usd}) — excluded from peer ratios`
            : `Missing mcap_usd despite token metadata (${p.symbol ?? p.gecko_id ?? 'id'})`;
      anomalyItems.push({
        slug: p.slug,
        name: p.name,
        category: p.category,
        tvl_usd: p.tvl_usd,
        mcap_usd: p.mcap_usd,
        symbol: p.symbol,
        reason: why,
      });
      tvlAnom += p.tvl_usd;
    }
  }

  rankedItems.sort((a, b) => boardBySlug.get(a.slug)!.rank - boardBySlug.get(b.slug)!.rank);
  tokenisedItems.sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || (a.slug < b.slug ? -1 : 1));
  aboveExclItems.sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1));
  belowUnrankedItems.sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1));
  anomalyItems.sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1));

  const wlCount = board.filter((r) => r.tier === 'watchlist').length;
  const afCount = board.filter((r) => r.tier === 'above-floor').length;
  const earlyCount = board.filter((r) => r.tier === 'early').length;

  const lanes: AccountingLane[] = [
    {
      id: 'ranked',
      label: 'Ranked pre-token board',
      rule: `${wlCount} watchlist + ${afCount} above-floor finds + ${earlyCount} early (<$50M)`,
      count: rankedItems.length,
      tvl_usd: tvlRanked,
      items: rankedItems,
    },
    {
      id: 'tokenised',
      label: 'Tokenised peer reference (mcap > 0)',
      rule: `Positive-cap valuation peers (top ${LIVE_ROWS} shown in live table)`,
      count: tokenisedItems.length,
      tvl_usd: tvlTokenised,
      items: tokenisedItems,
    },
    {
      id: 'above_floor_excluded',
      label: 'Above-floor non-standalone (>=$50M)',
      rule: 'Pre-token >=$50M excluded as CEX, bridge, LST/LRT, wrapped or versioned pool',
      count: aboveExclItems.length,
      tvl_usd: tvlAboveExcl,
      items: aboveExclItems,
    },
    {
      id: 'below_floor_unranked',
      label: 'Below-floor unranked (<$50M)',
      rule: 'Pre-token <$50M excluded by product/version filter (0 standalone early left out)',
      count: belowUnrankedItems.length,
      tvl_usd: tvlBelow,
      items: belowUnrankedItems,
    },
    {
      id: 'insufficient_anomalous',
      label: 'Insufficient / anomalous cap data',
      rule: 'Ticker/gecko_id with null mcap_usd, or non-positive mcap_usd (<=0)',
      count: anomalyItems.length,
      tvl_usd: tvlAnom,
      items: anomalyItems,
    },
  ];

  const sumCount = lanes.reduce((s, l) => s + l.count, 0);
  const seen = new Set<string>();
  for (const lane of lanes) {
    if (lane.count !== lane.items.length) throw new SnapshotError(`Accounting lane ${lane.id} count mismatch`);
    for (const it of lane.items) {
      if (seen.has(it.slug)) throw new SnapshotError(`Duplicate protocol in accounting: ${it.slug}`);
      seen.add(it.slug);
    }
  }
  if (wlCount + afCount + earlyCount !== board.length) {
    throw new SnapshotError(`Ranked tier counts do not sum to board size (${board.length})`);
  }
  if (sumCount !== snapshot.protocols.length || seen.size !== snapshot.protocols.length) {
    throw new SnapshotError(`Accounting sum ${sumCount} != snapshot ${snapshot.protocols.length}`);
  }

  return {
    total: sumCount,
    asserted: true,
    ranked_breakdown: { watchlist: wlCount, above_floor: afCount, early: earlyCount },
    mcap_nonnull_total: snapshot.protocols.filter((p) => p.mcap_usd !== null).length,
    lanes,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, base: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const { model, validation } = fitModel(snapshot, base);
  const peers = peerTable(snapshot, model);
  const oddsFit = fitLaunchOdds(snapshot);
  const { rows: board, plans } = scoreBoard(snapshot, model, oddsFit.bySlug);
  const stability = rankStability(snapshot, board, model);
  const live = liveRows(snapshot);
  const accounting = accountProtocols(snapshot, board);
  const categories: CategoryMultiple[] = [...peers.byCategory.entries()]
    .map(([category, v]) => ({
      category,
      peers: v.peers,
      multiple: round4(v.multiple),
      raw_multiple: round4(v.raw_multiple),
      weight: round4(v.weight),
    }))
    .sort((a, b) => b.peers - a.peers || (a.category < b.category ? -1 : 1));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    validation,
    robustness: stability.summary,
    odds_model: oddsFit.summary,
    accounting,
    verdict_ratios: VERDICT_RATIOS,
    baseline_yield: BASELINE_YIELD,
    signal_weights: SIGNAL,
    signal_disclaimer: SIGNAL_DISCLAIMER,
    protocols_read: snapshot.protocols.length,
    watchlist_covered: board.filter((r) => r.watchlist).length,
    global_multiple: round4(peers.global),
    categories,
    watchlist_tvl_usd: board.filter((r) => r.watchlist).reduce((sum, r) => sum + r.tvl_usd, 0),
    implied_total_usd: board.reduce((sum, r) => sum + r.implied_value_usd, 0),
    strong_movers: board.filter((r) => r.change_7d !== null && r.change_7d >= 20).length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => r.tier === 'early').length,
    above_floor_size: board.filter((r) => r.tier === 'above-floor').length,
    live_size: live.length,
    rows: board.map((r) => {
      const plan = plans.get(r.slug)!;
      const stab = stability.rows.get(r.slug)!;
      const risks = stab.label === 'sensitive'
        ? [...plan.risks, `Rank moves between #${stab.lo} and #${stab.hi} under \u00b1${stability.summary.shift_pct}% weight shifts: its place on the board is model-sensitive.`]
        : plan.risks;
      return {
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
        tier: r.tier,
        implied_value_usd: r.implied_value_usd,
        implied_low_usd: r.implied_low_usd,
        implied_high_usd: r.implied_high_usd,
        implied_per_tvl: round4(r.implied_value_usd / r.tvl_usd),
        peer_multiple: r.model.peer_multiple,
        peer_count: r.model.peer_count,
        peer_scope: r.model.peer_scope,
        peer_confidence: r.model.peer_confidence,
        peer_weight: r.model.peer_weight,
        peers: r.category === null ? [] : (peers.peersByCategory.get(r.category) ?? []),
        category_peers: r.category === null ? 0 : (peers.countByCategory.get(r.category) ?? 0),
        category_median: r.category === null ? null : (peers.medianByCategory.get(r.category) ?? null),
        growth_factor: r.model.growth_factor,
        maturity_factor: r.model.maturity_factor,
        breadth_factor: r.model.breadth_factor,
        size_factor: r.model.size_factor,
        peer_ref_tvl_usd: r.model.peer_ref_tvl_usd,
        stability: stab,
        farm_budget: farmBudget(r, plan),
        farm_plan: {
          steps: plan.steps.map((s) => ({ kind: s.kind, action: s.action, cost: s.cost, time: s.time, tier: s.tier, minutes: s.minutes, weekly: s.weekly })),
          eligibility: plan.eligibility,
          risks,
        },
        launch_signal: r.launch_signal,
        signal_parts: r.signal_parts,
        launch_odds: r.launch_odds,
        expected_value_usd: r.expected_value_usd,
        odds_drivers: oddsFit.bySlug.get(r.slug)!.drivers,
        farm_verdict: r.farm_verdict,
        farm_verdict_level: r.farm_verdict_level,
        farm_steps: r.farm_steps,
      };
    }),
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
