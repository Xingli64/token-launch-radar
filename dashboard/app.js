// Token Launch Radar — the page's behaviour. Reads window.RADAR (written beside this page by the
// entry program from the same board it hands in as board.json) and renders the ranked board, a
// detail view per protocol, the already-trading reference set, and the model stated in full.
// No framework, no fetch, no network: everything on the page was computed before it was opened.
'use strict';

const R = window.RADAR;
const $ = (id) => document.getElementById(id);

const state = { key: 'rank', dir: 1, q: '', cat: '', chain: '', verdict: '', preset: 'all', selected: null };

/** Escape a snapshot string for HTML text. */
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Whole dollars as $1.23B / $45.6M / $789K / $950. */
function money(v) {
  if (v === null || v === undefined) return '—';
  const a = Math.abs(v);
  if (a >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `$${(v / 1e3).toFixed(1)}K`;
  return `$${v}`;
}

/** A signed percent, coloured by direction; an em dash when the snapshot reports none. */
function pct(v) {
  if (v === null || v === undefined) return '<span class="mut">—</span>';
  const cls = v > 0 ? 'pos' : v < 0 ? 'neg' : 'mut';
  return `<span class="${cls}">${v > 0 ? '+' : ''}${v.toFixed(1)}%</span>`;
}

const mult = (v) => `${v.toFixed(2)}x`;

/** Age in days as a human span. */
function ageText(days) {
  if (days === null) return 'not recorded';
  if (days < 60) return `${days} days`;
  if (days < 730) return `${Math.round(days / 30.4)} months`;
  return `${(days / 365.25).toFixed(1)} years`;
}

// ---------------------------------------------------------------- masthead + controls

$('stats').innerHTML = [
  ['Snapshot', R.as_of],
  ['Ranked', R.board_size],
  ['Watchlist', `${R.watchlist_covered} / ${R.watchlist_size}`],
  ['Above-floor finds', R.above_floor_size],
  ['Early below floor', R.early_size],
].map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');

// One strip: the board's aggregates, the model's held-out accuracy, and coverage — no figure
// repeated from the masthead. Every number was computed by the program from the sealed snapshot.
$('strip').innerHTML =
  `<span class="il">Radar</span>` +
  `<span>Watchlist TVL <b>${money(R.watchlist_tvl_usd)}</b></span>` +
  `<span>Total implied <b>${money(R.implied_total_usd)}</b></span>` +
  `<span>Median peer multiple <b>${mult(R.global_multiple)}</b></span>` +
  `<span>Backtest (leave-one-out, ${R.validation.protocols} tokenised): median error <b>&times;/&divide; ${R.validation.error_factor}</b>, <b>${R.validation.within_2x_pct}%</b> within 2x</span>` +
  `<span>Strong movers +20%/7d <b>${R.strong_movers}</b></span>` +
  `<span>${R.protocols_read} protocols read &middot; no network</span>`;

const cats = [...new Set(R.rows.map((r) => r.category).filter(Boolean))].sort();
$('cat').innerHTML = '<option value="">All categories</option>' + cats.map((c) => `<option>${esc(c)}</option>`).join('');
const chains = [...new Set(R.rows.flatMap((r) => r.chains))].sort();
$('chain').innerHTML = '<option value="">All chains</option>' + chains.map((c) => `<option>${esc(c)}</option>`).join('');

$('q').addEventListener('input', (e) => { state.q = e.target.value.trim().toLowerCase(); render(); });
$('cat').addEventListener('change', (e) => { state.cat = e.target.value; render(); });
$('chain').addEventListener('change', (e) => { state.chain = e.target.value; render(); });
$('verdict').addEventListener('change', (e) => { state.verdict = e.target.value; render(); });
document.querySelectorAll('#presets button').forEach((btn) => {
  btn.addEventListener('click', () => applyPreset(btn.dataset.preset));
});

/** A preset is a named view of the same board: a tier filter, or a verdict/sort pairing. */
function applyPreset(name) {
  state.preset = name;
  document.querySelectorAll('#presets button').forEach((b) => b.classList.toggle('on', b.dataset.preset === name));
  if (name === 'farm-first') { state.key = 'launch_signal'; state.dir = -1; }
  else if (name === 'movers') { state.key = 'change_7d'; state.dir = -1; }
  else { state.key = 'rank'; state.dir = 1; }
  render();

}

document.querySelectorAll('#board th.sortable').forEach((th) => {
  th.addEventListener('click', () => {
    const key = th.dataset.key;
    if (state.key === key) state.dir *= -1;
    else { state.key = key; state.dir = key === 'name' || key === 'category' ? 1 : -1; }
    render();
  });
});

// ---------------------------------------------------------------- the board

// Relative bars behind the two money columns: log-scaled against the board's own maxima, so a
// $12B row and a $6M row both read at a glance without the small one vanishing.
const maxTvl = Math.max(...R.rows.map((r) => r.tvl_usd));
const maxImplied = Math.max(...R.rows.map((r) => r.implied_value_usd));
const barW = (v, max) => Math.max(2, Math.round((100 * Math.log10(v + 1)) / Math.log10(max + 1)));
const barCell = (v, max, cls) => `<i class="cb ${cls}" style="width:${barW(v, max)}%"></i><span>${money(v)}</span>`;

function visible() {
  let rows = R.rows.filter((r) =>
    (!state.q || r.name.toLowerCase().includes(state.q) || r.slug.includes(state.q)) &&
    (!state.cat || r.category === state.cat) &&
    (!state.chain || r.chains.includes(state.chain)) &&
    (!state.verdict || r.farm_verdict_level === state.verdict) &&
    (state.preset === 'all' ||
      (state.preset === 'farm-first' ? r.farm_verdict_level === 'first' :
       state.preset === 'movers' ? (r.change_7d !== null && r.change_7d >= 20) :
       r.tier === state.preset)));
  const k = state.key;
  const dir = state.dir;
  rows = [...rows].sort((a, b) => {
    const x = a[k];
    const y = b[k];
    if (x === null || x === undefined) return 1;
    if (y === null || y === undefined) return -1;
    if (typeof x === 'string') return dir * x.localeCompare(y);
    return dir * (x - y);
  });
  return rows;
}

/** The farm verdict as a compact board marker; the full sentence sits over the detail farm plan. */
const VERDICTS = { first: 'FARM FIRST', warm: 'KEEP WARM', light: 'LIGHT TOUCH', pricey: 'PRICEY' };
const verdictPill = (r) => `<span class="vd vd-${esc(r.farm_verdict_level)}">${VERDICTS[r.farm_verdict_level] ?? ''}</span>`;
const TIER_LABELS = { watchlist: 'WATCHLIST', 'above-floor': 'ABOVE-FLOOR FIND', early: 'EARLY' };
const tierPill = (r) => `<span class="tiermark tier-${esc(r.tier)}">${TIER_LABELS[r.tier] ?? ''}</span>`;
const CONF_LABELS = {
  high: `Sufficient category peers (${R.model.high_conf_peers}+)`,
  shrunk: `Shrunk toward global (${R.model.min_peers}–${R.model.high_conf_peers - 1} peers)`,
  fallback: `Global median fallback (0–${R.model.min_peers - 1} peer)`,
};
const confDot = (r) => `<i class="conf conf-${esc(r.peer_confidence)}" title="${esc(CONF_LABELS[r.peer_confidence] ?? '')}"></i>`;
const confLegendHtml =
  `<div class="legend"><strong>Multiple confidence:</strong>` +
  `<span><i class="conf conf-high"></i>Sufficient category peers (${R.model.high_conf_peers}+)</span>` +
  `<span><i class="conf conf-shrunk"></i>Shrunk toward global (${R.model.min_peers}–${R.model.high_conf_peers - 1} peers)</span>` +
  `<span><i class="conf conf-fallback"></i>Global fallback (&lt;${R.model.min_peers} peers)</span></div>`;

const boardLegend = document.createElement('div');
boardLegend.innerHTML = confLegendHtml;
$('board').parentNode.insertBefore(boardLegend.firstChild, $('board'));

/** The launch signal cell, shaded by strength on the 10–95 stretched scale. */
const sigCell = (v) => `<td class="num sig ${v >= 70 ? 'shi' : v >= 40 ? 'smid' : 'slo'}">${v}</td>`;

function render() {
  document.querySelectorAll('#board th.sortable').forEach((th) => {
    const on = th.dataset.key === state.key;
    th.innerHTML = esc(th.textContent.replace(/ [▲▼]$/, '')) + (on ? ` <span class="arrow">${state.dir === 1 ? '▲' : '▼'}</span>` : '');
  });
  const rows = visible();
  $('shown').textContent = `${rows.length} of ${R.board_size} protocols shown`;
  $('empty').hidden = rows.length > 0;
  $('rows').innerHTML = rows.map((r) => `
    <tr data-slug="${esc(r.slug)}" class="${state.selected === r.slug ? 'selected' : ''}">
      <td class="num">${r.rank}</td>
      <td class="name">${esc(r.name)}${tierPill(r)}${verdictPill(r)}<span class="slug">${esc(r.slug)}</span></td>
      <td>${esc(r.category ?? '—')}</td>
      <td class="num cell">${barCell(r.tvl_usd, maxTvl, 'tvl')}</td>
      <td class="num">${pct(r.change_7d)}</td>
      <td class="num cell"><i class="cb imp" style="width:${barW(r.implied_value_usd, maxImplied)}%"></i><span>${confDot(r)}${money(r.implied_value_usd)}</span><span class="range">${money(r.implied_low_usd)} – ${money(r.implied_high_usd)}</span></td>
      <td class="num">${mult(r.implied_per_tvl)}</td>
      ${sigCell(r.launch_signal)}
      <td class="chains">${esc(r.chains.slice(0, 3).join(', '))}${r.chains.length > 3 ? ` +${r.chains.length - 3}` : ''}</td>
    </tr>`).join('');
  document.querySelectorAll('#rows tr').forEach((tr) => {
    tr.addEventListener('click', () => { state.selected = tr.dataset.slug; render(); showDetail(); });
  });
}

// ---------------------------------------------------------------- detail view

function factor(label, value, widthPct, why) {
  return `<div class="factor"><span>${esc(label)}</span><span class="bar"><i style="width:${Math.max(2, Math.min(100, widthPct))}%"></i></span><span class="val">${esc(value)}</span><span class="why">${esc(why)}</span></div>`;
}

/** The model's evidence, laid out: the category's tokenised peers, their median, and this row against them. */
function peerSection(r) {
  if (!r.peers || r.peers.length === 0) {
    return `<div class="peers">
      <h3>Peer evidence</h3>
      <p class="note">No protocol in ${esc(r.category ?? 'this category')} records a token in the snapshot, so there is no
      category evidence to show: this row is valued at the global median multiple, ${mult(r.peer_multiple)}, taken from
      ${r.peer_count} tokenised protocols across all categories.</p>
      ${confLegendHtml}
    </div>`;
  }
  const capNote = r.category_peers > r.peers.length
    ? `<p class="note">The ${r.peers.length} largest of the category's ${r.category_peers} tokenised peers by market cap are shown; the median is taken over all ${r.category_peers}.</p>`
    : '';
  const weightPct = Math.round(r.peer_weight * 100);
  const confNote = r.peer_confidence === 'fallback'
    ? `<p class="note">${esc(r.name)} uses the global median ${mult(r.peer_multiple)}: its category has only ${r.category_peers} tokenised peer${r.category_peers === 1 ? '' : 's'}, fewer than the ${R.model.min_peers} minimum required for shrinkage.</p>`
    : `<p class="note">Empirical-Bayes shrinkage blends this category's raw median (${mult(r.category_median ?? r.peer_multiple)}, ${r.category_peers} peers, weight ${weightPct}%) with the global median (${mult(R.global_multiple)}) in log-space to produce ${mult(r.peer_multiple)}.</p>`;
  return `<div class="peers">
    <h3>Peer evidence — tokenised ${esc(r.category ?? '')} protocols</h3>
    <table>
      <thead><tr><th>Protocol</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">Mcap / TVL</th></tr></thead>
      <tbody>
        ${r.peers.map((p) => `<tr><td class="name">${esc(p.name)}</td><td class="num">${money(p.tvl_usd)}</td><td class="num">${money(p.mcap_usd)}</td><td class="num">${mult(p.multiple)}</td></tr>`).join('')}
        <tr class="medianrow"><td>Raw median of ${r.category_peers} peer${r.category_peers === 1 ? '' : 's'} (shrunk to ${mult(r.peer_multiple)})</td><td class="num">—</td><td class="num">—</td><td class="num">${mult(r.category_median ?? r.peer_multiple)}</td></tr>
        <tr class="selfrow"><td class="name">${esc(r.name)} — this protocol, at its implied value</td><td class="num">${money(r.tvl_usd)}</td><td class="num">${money(r.implied_value_usd)}</td><td class="num">${mult(r.implied_per_tvl)}</td></tr>
      </tbody>
    </table>
    ${capNote}${confNote}${confLegendHtml}
  </div>`;
}

function showDetail() {
  const r = R.rows.find((x) => x.slug === state.selected);
  const box = $('detail');
  if (!r) { box.hidden = true; return; }
  const multWhy = r.peer_confidence === 'fallback'
    ? `Global median across ${r.peer_count} tokenised protocols (${r.peer_scope}); base value is TVL x this multiple.`
    : `${Math.round(r.peer_weight * 100)}% category weight (${r.peer_count} peers, raw median ${mult(r.category_median ?? r.peer_multiple)}) shrunk toward global ${mult(R.global_multiple)}; base value is TVL x this multiple.`;
  box.innerHTML = `
    <div class="head">
      <h2>${esc(r.name)} <span class="rank">#${r.rank} of ${R.board_size}</span></h2>
      <button class="close" id="close">Close</button>
    </div>
    <dl class="facts">
      <div><dt>Implied value</dt><dd>${confDot(r)}${money(r.implied_value_usd)}</dd></div>
      <div><dt>Peer range (q1–q3)</dt><dd>${money(r.implied_low_usd)} – ${money(r.implied_high_usd)}</dd></div>
      <div><dt>TVL (snapshot)</dt><dd>${money(r.tvl_usd)}</dd></div>
      <div><dt>Implied / TVL</dt><dd>${mult(r.implied_per_tvl)}</dd></div>
      <div><dt>Launch signal</dt><dd>${r.launch_signal} <span style="color:var(--faint);font-size:12px">(10–95)</span></dd></div>
      <div><dt>7d TVL change</dt><dd>${r.change_7d === null ? 'not reported' : `${r.change_7d.toFixed(1)}%`}</dd></div>
      <div><dt>Category</dt><dd style="font-family:var(--sans);font-size:14px">${esc(r.category ?? 'none recorded')}</dd></div>
      <div><dt>Running, no token</dt><dd>${ageText(r.age_days)}</dd></div>
      <div><dt>First tracked</dt><dd>${esc(r.listed_at ?? 'not recorded')}</dd></div>
      <div><dt>Tier</dt><dd style="font-family:var(--sans);font-size:14px">${r.tier === 'watchlist' ? 'Watchlist — house list, above the $50M floor' : r.tier === 'above-floor' ? 'Above-floor find — pre-token above the floor, omitted by the watchlist rule' : 'Early — below the $50M floor'}</dd></div>
    </dl>
    <div class="plan">
      <h3>Farm plan for ${esc(r.name)}</h3>
      <p class="verdictline vl-${esc(r.farm_verdict_level)}">${esc(r.farm_verdict)}</p>
      <dl class="budget">
        <div><dt>Working capital</dt><dd>${esc(r.farm_budget.capital)}</dd></div>
        <div><dt>Out-of-pocket cost</dt><dd>$${r.farm_budget.cost_lo}–$${r.farm_budget.cost_hi}</dd></div>
        <div><dt>Hold</dt><dd>${r.farm_budget.weeks} weeks</dd></div>
        <div><dt>Time</dt><dd>~${r.farm_budget.minutes_per_week} min / week</dd></div>
      </dl>
      <div class="budget-tiers">
        <div><strong>Small (~$500):</strong> ${esc(r.farm_budget.small_tier)}</div>
        <div><strong>Mid (~$5,000):</strong> ${esc(r.farm_budget.mid_tier)}</div>
        <div><strong>Opportunity cost:</strong> ${esc(r.farm_budget.opportunity_cost)}</div>
      </div>
      <ol>${r.farm_steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
    </div>
    <div class="factors">
      <h3>How the model got this value</h3>
      ${factor('Peer multiple', mult(r.peer_multiple), r.peer_multiple * 40, multWhy)}
      ${factor('Growth factor', mult(r.growth_factor), (r.growth_factor - 0.6) * 100, `Seven-day TVL change of ${r.change_7d === null ? '0% (unreported counts as flat)' : `${r.change_7d.toFixed(1)}%`}, clamped to [-50%, +100%] and weighted at ${R.model.growth_weight} — the fitted weight, see Methodology.`)}
      ${factor('Maturity factor', mult(r.maturity_factor), (r.maturity_factor - 0.7) * 160, r.age_days === null ? 'First-tracked date not recorded, so this factor is neutral at 1.00x.' : `${ageText(r.age_days)} running with no token, on a scale that tops out at 4 years.`)}
      ${factor('Breadth factor', mult(r.breadth_factor), (r.breadth_factor - 0.98) * 500, `Live on ${r.chains.length} chain${r.chains.length === 1 ? '' : 's'}: ${esc(r.chains.join(', ') || 'none recorded')}. Each extra chain past the first adds 3%, up to five.`)}
      ${factor('Size factor', mult(r.size_factor), r.size_factor * 50, `TVL ${money(r.tvl_usd)} against the peer set's median TVL ${money(r.peer_ref_tvl_usd)}, scaled by (TVL / peer median TVL) to the power ${R.model.size_exponent} − 1: the market pays less per TVL dollar as protocols grow, and the exponent is fitted, not asserted.`)}
      <p class="note">Implied value = TVL x peer multiple x growth x maturity x breadth x size factor. The peer range above re-runs the same formula at the peer set's first and third quartile multiples, so the uncertainty is the peers' own spread. Every input is a field of the sealed snapshot; no protocol is named anywhere in the model.</p>
    </div>
    <div class="factors">
      <h3>Launch signal — ${r.launch_signal} (10–95 empirical percentile)</h3>
      ${factor('Category tokenised share', `${Math.round(r.signal_parts.share * 100)}%`, r.signal_parts.share * 100, `Share of ${esc(r.category ?? 'all')} protocols in the snapshot that already record a token; weighted ${R.signal_weights.share}.`)}
      ${factor('TVL tier', money(r.tvl_usd), r.signal_parts.tvl * 100, `TVL on a log scale from $1M to $10B; weighted ${R.signal_weights.tvl}.`)}
      ${factor('7d growth', r.change_7d === null ? 'not reported' : `${r.change_7d.toFixed(1)}%`, r.signal_parts.growth * 100, `Seven-day TVL change on the model's clamped scale; weighted ${R.signal_weights.growth}.`)}
      ${factor('Tokenless age', ageText(r.age_days), r.signal_parts.age * 100, r.age_days === null ? `First-tracked date not recorded, so this part is neutral at half credit; weighted ${R.signal_weights.age}.` : `Running with no token against a four-year scale; weighted ${R.signal_weights.age}.`)}
      ${factor('Chain count', `${r.chains.length}`, r.signal_parts.chains * 100, `Chains the protocol is deployed on, against a six-chain scale; weighted ${R.signal_weights.chains}.`)}
      <p class="note">${esc(R.signal_disclaimer)}</p>
    </div>
    ${peerSection(r)}
`;
  box.hidden = false;
  $('close').addEventListener('click', () => { state.selected = null; box.hidden = true; render(); });
  box.scrollIntoView({ block: 'start' });
}

// ---------------------------------------------------------------- live reference

$('liverows').innerHTML = R.live.map((r) => `
  <tr>
    <td class="name">${esc(r.name)}<span class="slug">${esc(r.slug)}</span></td>
    <td>${esc(r.symbol ?? '—')}</td>
    <td>${esc(r.category ?? '—')}</td>
    <td class="num">${money(r.tvl_usd)}</td>
    <td class="num">${money(r.mcap_usd)}</td>
    <td class="num">${mult(r.mcap_per_tvl)}</td>
    <td class="num">${pct(r.change_7d)}</td>
  </tr>`).join('');

// ---------------------------------------------------------------- methodology

const M = R.model;
const V = R.validation;
const SW = R.signal_weights;
const maxCatMult = Math.max(...R.categories.map((c) => c.multiple));
$('method').innerHTML = `
  <h2>Methodology — model ${esc(R.model_version)}</h2>
  <p>The starter model for this bounty values every protocol at one flat multiple of its TVL. This radar
  instead asks what the market itself pays for a dollar of TVL in the same line of business, at this
  protocol's size, using only figures inside the sealed snapshot:</p>
  <p class="formula">implied = TVL x peer multiple x growth x maturity x breadth x size factor</p>
  <ul>
    <li><strong>Peer multiple (smooth shrinkage).</strong> For every protocol in the snapshot that already records a positive
    market cap, take market cap / TVL, winsorised into [${M.peer_floor}, ${M.peer_cap}] so one mania or one dead token cannot
    bend a category. Categories with at least ${M.min_peers} tokenised peers use empirical-Bayes shrinkage in log-space toward
    the global median (<strong>${mult(R.global_multiple)}</strong>) with weight w = n / (n + ${M.shrinkage_k}): multiple = cat<sup>w</sup> &times;
    global<sup>1 &minus; w</sup>, clamped into [${M.mult_floor}, ${M.mult_cap}]. Categories with fewer than ${M.min_peers} peers
    fall back to the global median (w = 0). Quartile multiples and peer median TVLs are shrunk the same way to keep ranges consistent.</li>
    <li><strong>Confidence tags.</strong> Every row's implied value carries a coloured dot showing peer-multiple source:
    <i class="conf conf-high"></i>green = ${M.high_conf_peers}+ peers (high category weight),
    <i class="conf conf-shrunk"></i>amber = ${M.min_peers}–${M.high_conf_peers - 1} peers (shrunk toward global),
    <i class="conf conf-fallback"></i>grey = 0–${M.min_peers - 1} peers (global median fallback).</li>
    <li><strong>Size factor.</strong> (TVL / peer set's median TVL)<sup>${M.size_exponent} − 1</sup>, clamped into
    [${M.size_min}, ${M.size_max}]. Market cap grows slower than TVL — a $3B protocol does not trade at ten times a
    $300M peer's cap — so the multiple is centred on the peers' own median size and discounted as a
    protocol outgrows it. An exponent of 1 would be the flat multiple; the fitted exponent is
    ${M.size_exponent}.</li>
    <li><strong>Growth factor.</strong> 1 + ${M.growth_weight} x (7-day TVL change clamped to [${M.growth_min}%, +${M.growth_max}%]) / 100.
    An unreported change counts as flat.</li>
    <li><strong>Maturity factor.</strong> ${M.maturity_base} + ${M.maturity_span} x min(days tracked, ${M.maturity_days}) / ${M.maturity_days}: a protocol that has run
    longer with no token is the more credible launch candidate. When the first-tracked date is not recorded
    the factor is exactly 1.00 — neutral, never a guessed age.</li>
    <li><strong>Breadth factor.</strong> 1 + ${M.breadth_step} per chain past the first, up to ${M.breadth_max_extra} extra chains: more deployed
    surface for a launch to land on.</li>
    <li><strong>Launch signal (10–95 empirical percentile).</strong> A separate heuristic per row, not an input to the value above:
    the five snapshot parts — category tokenised share (${SW.share}), TVL on a $1M–$10B log scale (${SW.tvl}), 7-day growth (${SW.growth}),
    tokenless age (${SW.age}) and chain count (${SW.chains}) — are summed and stretched by empirical percentile across the ranked
    board via 10 + 85 &times; percentile (mid-rank for ties). ${esc(R.signal_disclaimer)}</li>
  </ul>
  <h3 style="margin-top:18px">Fitted and backtested on the snapshot itself</h3>
  <p>The growth weight, maturity span and size exponent above were not asserted. Before ranking anything,
  the program fits them against the snapshot's own tokenised protocols: every tokenised protocol in a category
  with at least ${M.val_min_peers} tokenised peers is valued by this same shrunk-multiple model with <strong>itself left out of the peer
  set</strong> (leave-one-out), over a grid of growth weights (0.2 to 1.0), maturity spans (0 to 0.75) and size
  exponents (0.4 to 1.0), and the triple with the lowest median absolute log<sub>10</sub> error against the protocols'
  actual market caps is the one the board is then ranked with. The same fit with the exponent forced to 1 —
  the flat-multiple model — is shown beside it as the baseline this model had to beat. The held-out result:</p>
  <div class="signalband valband">
    <div><span class="sl">Fitted growth weight</span><span class="sv">${V.growth_weight}</span></div>
    <div><span class="sl">Fitted maturity span</span><span class="sv">${V.maturity_span}</span></div>
    <div><span class="sl">Fitted size exponent</span><span class="sv">${V.size_exponent}</span></div>
    <div><span class="sl">Protocols validated, leave-one-out</span><span class="sv">${V.protocols}</span></div>
    <div><span class="sl">Median error, actual vs predicted</span><span class="sv">&times;/&divide; ${V.error_factor}</span></div>
    <div><span class="sl">Predictions within 2x of actual</span><span class="sv">${V.within_2x_pct}%</span></div>
  </div>
  <p>Read plainly: half of the held-out predictions land within a factor of ${V.error_factor} of the market cap the
  market itself set, against &times;/&divide; ${V.baseline_error_factor} and ${V.baseline_within_2x_pct}% within 2x for the
  flat-multiple baseline fitted the same way. That is the honest accuracy of a TVL-multiple model on this
  snapshot — the radar shows its working, and each row's peer range, rather than quoting a precision it
  does not have.</p>
  <p><strong>Who is ranked.</strong> Every one of the ${R.watchlist_size} watchlist protocols (pre-token, at or above the
  $${(R.floor_usd / 1e6).toFixed(0)}M floor); every pre-token protocol above that floor which passes the watchlist's own
  product test yet is omitted by the house rule (${R.above_floor_size} above-floor finds — the rule also drops
  protocols with a recorded parent, a field the snapshot does not carry, and the floor is a floor, never a
  ceiling); plus the ${R.early_size} pre-token protocols below the floor passing the same test: not a versioned pool,
  not a wrapped, staked or bridged product of a token that already trades, not an exchange's own listing.
  Each row is labelled with its tier. Protocols whose token already trades are never ranked; the top
  ${R.live_size} of them sit in the reference table above at the market's own values. The same function scores
  every row — no protocol is named in the model, and the board's order is the model's order.</p>
  <h3 style="margin-top:18px">Peer multiples by category (shrunk toward global ${mult(R.global_multiple)}, k = ${M.shrinkage_k})</h3>
  <table>
    <thead><tr><th>Category</th><th>Effective multiple, relative to richest</th><th class="num">Peers</th><th class="num">Raw median</th><th class="num">Weight</th><th class="num">Shrunk mult</th></tr></thead>
    <tbody>${R.categories.map((c) => `<tr><td>${esc(c.category)}</td><td class="catcell"><span class="catbar"><i style="width:${Math.max(2, Math.round((100 * c.multiple) / maxCatMult))}%"></i></span></td><td class="num">${c.peers}</td><td class="num">${mult(c.raw_multiple)}</td><td class="num">${Math.round(c.weight * 100)}%</td><td class="num">${mult(c.multiple)}</td></tr>`).join('')}</tbody>
  </table>`;

$('provenance').textContent = `Data: ${R.source}. The board, the farm plans and this page were generated by the entry program from that one sealed snapshot; nothing was fetched when you opened it.`;

render();

// Deep links: #detail=<slug>, #preset=<name>, #view=method|live open the page in that state,
// so a reader can share a protocol or a view. Unknown values are ignored.
(function fromHash() {
  const params = new URLSearchParams(location.hash.replace(/^#/, '') || location.search.replace(/^\?/, ''));
  const preset = params.get('preset');
  if (preset && document.querySelector(`#presets button[data-preset="${preset}"]`)) applyPreset(preset);
  const slug = params.get('detail');
  if (slug && R.rows.some((r) => r.slug === slug)) {
    state.selected = slug;
    render();
    showDetail();
    document.getElementById('detail').scrollIntoView();
  }
  const view = params.get('view');
  if (view === 'method') document.getElementById('method').scrollIntoView();
  if (view === 'live') document.querySelector('.live').scrollIntoView();
})();
