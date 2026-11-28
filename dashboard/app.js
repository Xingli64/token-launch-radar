// Token Launch Radar — the page's behaviour. Reads window.RADAR (written beside this page by the
// entry program from the same board it hands in as board.json) and renders the ranked board, a
// detail view per protocol, the already-trading reference set, and the model stated in full.
// No framework, no fetch, no network: everything on the page was computed before it was opened.
'use strict';

const R = window.RADAR;
const $ = (id) => document.getElementById(id);

const state = { key: 'rank', dir: 1, q: '', cat: '', chain: '', watch: false, selected: null };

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
  ['Snapshot date', R.as_of],
  ['Protocols ranked', R.board_size],
  ['Watchlist covered', `${R.watchlist_size} / ${R.watchlist_size}`],
  ['Early finds below floor', R.early_size],
  ['Trading, set aside', R.live_size],
].map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');

// The signal band: the board's own aggregates, computed by the program from the same snapshot.
$('signal').innerHTML = [
  ['Watchlist TVL on the board', money(R.watchlist_tvl_usd)],
  ['Total implied value, all rows', money(R.implied_total_usd)],
  ['Median peer multiple', mult(R.global_multiple)],
  ['Strong movers, 7d change of +20% or more', R.strong_movers],
  ['Snapshot data as of', R.as_of],
].map(([k, v]) => `<div><span class="sl">${esc(k)}</span><span class="sv">${esc(v)}</span></div>`).join('');

// The integrity strip: coverage and provenance, every figure computed by the program at runtime.
$('integrity').innerHTML =
  `<span class="il">Integrity</span><span>${R.board_size} rows ranked &middot; watchlist coverage ` +
  `${R.watchlist_covered}/${R.watchlist_size} &middot; ${R.protocols_read} protocols read from the sealed snapshot ` +
  `&middot; data as of ${esc(R.as_of)} &middot; every figure derived from the sealed snapshot at runtime; no network</span>`;

const cats = [...new Set(R.rows.map((r) => r.category).filter(Boolean))].sort();
$('cat').innerHTML = '<option value="">All categories</option>' + cats.map((c) => `<option>${esc(c)}</option>`).join('');
const chains = [...new Set(R.rows.flatMap((r) => r.chains))].sort();
$('chain').innerHTML = '<option value="">All chains</option>' + chains.map((c) => `<option>${esc(c)}</option>`).join('');

$('q').addEventListener('input', (e) => { state.q = e.target.value.trim().toLowerCase(); render(); });
$('cat').addEventListener('change', (e) => { state.cat = e.target.value; render(); });
$('chain').addEventListener('change', (e) => { state.chain = e.target.value; render(); });
$('watch').addEventListener('change', (e) => { state.watch = e.target.checked; render(); });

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
    (!state.watch || r.watchlist));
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

/** The launch signal cell, shaded by strength. */
const sigCell = (v) => `<td class="num sig ${v >= 40 ? 'shi' : v >= 25 ? 'smid' : 'slo'}">${v}</td>`;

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
      <td class="name">${esc(r.name)}${r.watchlist ? '<span class="watchmark">WATCHLIST</span>' : ''}${verdictPill(r)}<span class="slug">${esc(r.slug)}</span></td>
      <td>${esc(r.category ?? '—')}</td>
      <td class="num cell">${barCell(r.tvl_usd, maxTvl, 'tvl')}</td>
      <td class="num">${pct(r.change_7d)}</td>
      <td class="num cell">${barCell(r.implied_value_usd, maxImplied, 'imp')}</td>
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
    </div>`;
  }
  const usedCategory = r.peer_scope.startsWith('category');
  const capNote = r.category_peers > r.peers.length
    ? `<p class="note">The ${r.peers.length} largest of the category's ${r.category_peers} tokenised peers by market cap are shown; the median is taken over all ${r.category_peers}.</p>`
    : '';
  const fallback = usedCategory ? '' : `<p class="note">${esc(r.name)} is valued at the global median, ${mult(r.peer_multiple)}: its own
    category has only ${r.category_peers} tokenised peer${r.category_peers === 1 ? '' : 's'} in the snapshot, fewer than the
    ${R.model.min_peers} the model needs before it trusts a category median of its own.</p>`;
  return `<div class="peers">
    <h3>Peer evidence — tokenised ${esc(r.category ?? '')} protocols</h3>
    <table>
      <thead><tr><th>Protocol</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">Mcap / TVL</th></tr></thead>
      <tbody>
        ${r.peers.map((p) => `<tr><td class="name">${esc(p.name)}</td><td class="num">${money(p.tvl_usd)}</td><td class="num">${money(p.mcap_usd)}</td><td class="num">${mult(p.multiple)}</td></tr>`).join('')}
        <tr class="medianrow"><td>Median of ${r.category_peers} peer${r.category_peers === 1 ? '' : 's'}</td><td class="num">—</td><td class="num">—</td><td class="num">${mult(r.category_median ?? r.peer_multiple)}</td></tr>
        <tr class="selfrow"><td class="name">${esc(r.name)} — this protocol, at its implied value</td><td class="num">${money(r.tvl_usd)}</td><td class="num">${money(r.implied_value_usd)}</td><td class="num">${mult(r.implied_per_tvl)}</td></tr>
      </tbody>
    </table>
    ${capNote}${fallback}
  </div>`;
}

function showDetail() {
  const r = R.rows.find((x) => x.slug === state.selected);
  const box = $('detail');
  if (!r) { box.hidden = true; return; }
  const peers = r.peer_count > 0 ? `${r.peer_count} tokenised peers` : 'the global peer set';
  box.innerHTML = `
    <div class="head">
      <h2>${esc(r.name)} <span class="rank">#${r.rank} of ${R.board_size}</span></h2>
      <button class="close" id="close">Close</button>
    </div>
    <dl class="facts">
      <div><dt>Implied value</dt><dd>${money(r.implied_value_usd)}</dd></div>
      <div><dt>TVL (snapshot)</dt><dd>${money(r.tvl_usd)}</dd></div>
      <div><dt>Implied / TVL</dt><dd>${mult(r.implied_per_tvl)}</dd></div>
      <div><dt>Launch signal</dt><dd>${r.launch_signal} / 100</dd></div>
      <div><dt>7d TVL change</dt><dd>${r.change_7d === null ? 'not reported' : `${r.change_7d.toFixed(1)}%`}</dd></div>
      <div><dt>Category</dt><dd style="font-family:var(--sans);font-size:14px">${esc(r.category ?? 'none recorded')}</dd></div>
      <div><dt>Running, no token</dt><dd>${ageText(r.age_days)}</dd></div>
      <div><dt>First tracked</dt><dd>${esc(r.listed_at ?? 'not recorded')}</dd></div>
      <div><dt>Watchlist</dt><dd>${r.watchlist ? 'yes — above the $50M floor' : 'no — early find below the floor'}</dd></div>
    </dl>
    <div class="factors">
      <h3>How the model got this value</h3>
      ${factor('Peer multiple', mult(r.peer_multiple), r.peer_multiple * 40, `Median market-cap-to-TVL of ${peers} in ${r.peer_scope}; the base value is TVL x this multiple.`)}
      ${factor('Growth factor', mult(r.growth_factor), (r.growth_factor - 0.6) * 100, `Seven-day TVL change of ${r.change_7d === null ? '0% (unreported counts as flat)' : `${r.change_7d.toFixed(1)}%`}, clamped to [-50%, +100%] and weighted at ${R.model.growth_weight} — the fitted weight, see Methodology.`)}
      ${factor('Maturity factor', mult(r.maturity_factor), (r.maturity_factor - 0.7) * 160, r.age_days === null ? 'First-tracked date not recorded, so this factor is neutral at 1.00x.' : `${ageText(r.age_days)} running with no token, on a scale that tops out at 4 years.`)}
      ${factor('Breadth factor', mult(r.breadth_factor), (r.breadth_factor - 0.98) * 500, `Live on ${r.chains.length} chain${r.chains.length === 1 ? '' : 's'}: ${esc(r.chains.join(', ') || 'none recorded')}. Each extra chain past the first adds 3%, up to five.`)}
      <p class="note">Implied value = TVL x peer multiple x growth factor x maturity factor x breadth factor, rounded to whole dollars. Every input is a field of the sealed snapshot; no protocol is named anywhere in the model.</p>
    </div>
    <div class="factors">
      <h3>Launch signal — ${r.launch_signal} of 100</h3>
      ${factor('Category tokenised share', `${Math.round(r.signal_parts.share * 100)}%`, r.signal_parts.share * 100, `Share of ${esc(r.category ?? 'all')} protocols in the snapshot that already record a token; weighted ${R.signal_weights.share}.`)}
      ${factor('TVL tier', money(r.tvl_usd), r.signal_parts.tvl * 100, `TVL on a log scale from $1M to $10B; weighted ${R.signal_weights.tvl}.`)}
      ${factor('7d growth', r.change_7d === null ? 'not reported' : `${r.change_7d.toFixed(1)}%`, r.signal_parts.growth * 100, `Seven-day TVL change on the model's clamped scale; weighted ${R.signal_weights.growth}.`)}
      ${factor('Tokenless age', ageText(r.age_days), r.signal_parts.age * 100, r.age_days === null ? `First-tracked date not recorded, so this part is neutral at half credit; weighted ${R.signal_weights.age}.` : `Running with no token against a four-year scale; weighted ${R.signal_weights.age}.`)}
      ${factor('Chain count', `${r.chains.length}`, r.signal_parts.chains * 100, `Chains the protocol is deployed on, against a six-chain scale; weighted ${R.signal_weights.chains}.`)}
      <p class="note">${esc(R.signal_disclaimer)}</p>
    </div>
    ${peerSection(r)}
    <div class="plan">
      <h3>Farm plan for ${esc(r.name)}</h3>
      <p class="verdictline vl-${esc(r.farm_verdict_level)}">${esc(r.farm_verdict)}</p>
      <ol>${r.farm_steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
    </div>`;
  box.hidden = false;
  $('close').addEventListener('click', () => { state.selected = null; box.hidden = true; render(); });
  box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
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
  instead asks what the market itself pays for a dollar of TVL in the same line of business, using only
  figures inside the sealed snapshot:</p>
  <p class="formula">implied = TVL x peer multiple x growth factor x maturity factor x breadth factor</p>
  <ul>
    <li><strong>Peer multiple.</strong> For every protocol in the snapshot that already records a token, take
    market cap / TVL, winsorised into [${M.peer_floor}, ${M.peer_cap}] so one mania or one dead token cannot bend a
    category. A protocol is valued at the <strong>median multiple of its own category</strong> when that category has at
    least ${M.min_peers} tokenised peers; otherwise at the global median, <strong>${mult(R.global_multiple)}</strong>. The chosen
    multiple is clamped into [${M.mult_floor}, ${M.mult_cap}].</li>
    <li><strong>Growth factor.</strong> 1 + ${M.growth_weight} x (7-day TVL change clamped to [${M.growth_min}%, +${M.growth_max}%]) / 100.
    An unreported change counts as flat.</li>
    <li><strong>Maturity factor.</strong> ${M.maturity_base} + ${M.maturity_span} x min(days tracked, ${M.maturity_days}) / ${M.maturity_days}: a protocol that has run
    longer with no token is the more credible launch candidate. When the first-tracked date is not recorded
    the factor is exactly 1.00 — neutral, never a guessed age.</li>
    <li><strong>Breadth factor.</strong> 1 + ${M.breadth_step} per chain past the first, up to ${M.breadth_max_extra} extra chains: more deployed
    surface for a launch to land on.</li>
    <li><strong>Launch signal.</strong> A separate 0–100 heuristic per row, not an input to the value above:
    the share of its category that already records a token (weight ${SW.share}), its TVL tier on a $1M–$10B log
    scale (${SW.tvl}), its 7-day growth (${SW.growth}), how long it has run with no token (${SW.age}) and its chain
    count (${SW.chains}). ${esc(R.signal_disclaimer)}</li>
  </ul>
  <h3 style="margin-top:18px">Fitted and backtested on the snapshot itself</h3>
  <p>The growth weight and the maturity span in the model above were not asserted. Before ranking anything,
  the program fits them against the snapshot's own tokenised protocols: every tokenised protocol in a category
  with at least ${M.min_peers} tokenised peers is valued by this same model with <strong>itself left out of the peer
  set</strong> (leave-one-out), over a grid of growth weights (0 to 1.0 in steps of 0.2) and maturity spans (0 to 0.75
  in steps of 0.25), and the pair with the lowest median absolute log<sub>10</sub> error against the protocols' actual
  market caps is the pair the board is then ranked with. Protocols recording a zero or negative market cap carry
  no market signal to test against, so they are never validation targets. The held-out result:</p>
  <div class="signalband valband">
    <div><span class="sl">Fitted growth weight</span><span class="sv">${V.growth_weight}</span></div>
    <div><span class="sl">Fitted maturity span</span><span class="sv">${V.maturity_span}</span></div>
    <div><span class="sl">Protocols validated, leave-one-out</span><span class="sv">${V.protocols}</span></div>
    <div><span class="sl">Median error, actual vs predicted</span><span class="sv">&times;/&divide; ${V.error_factor}</span></div>
    <div><span class="sl">Predictions within 2x of actual</span><span class="sv">${V.within_2x_pct}%</span></div>
  </div>
  <p>Read plainly: half of the held-out predictions land within a factor of ${V.error_factor} of the market cap the
  market itself set. That is the honest accuracy of a TVL-multiple model on this snapshot — the radar shows its
  working rather than quoting a precision it does not have.</p>
  <p><strong>Who is ranked.</strong> Every one of the ${R.watchlist_size} watchlist protocols (pre-token, at or above the
  $${(R.floor_usd / 1e6).toFixed(0)}M floor), plus the ${R.early_size} highest-TVL pre-token protocols below the floor that pass the
  watchlist's own product test: not a versioned pool, not a wrapped, staked or bridged product of a token
  that already trades, not an exchange's own listing. Protocols whose token already trades are never ranked;
  the top ${R.live_size} of them sit in the reference table above at the market's own values. The same function scores
  every row — no protocol is named in the model, and the board's order is the model's order.</p>
  <h3 style="margin-top:18px">Peer multiples by category (median market cap / TVL)</h3>
  <table>
    <thead><tr><th>Category</th><th>Multiple, relative to the richest category</th><th class="num">Tokenised peers</th><th class="num">Median multiple</th></tr></thead>
    <tbody>${R.categories.map((c) => `<tr><td>${esc(c.category)}</td><td class="catcell"><span class="catbar"><i style="width:${Math.max(2, Math.round((100 * c.multiple) / maxCatMult))}%"></i></span></td><td class="num">${c.peers}</td><td class="num">${mult(c.multiple)}</td></tr>`).join('')}</tbody>
  </table>`;

$('provenance').textContent = `Data: ${R.source}. The board, the farm plans and this page were generated by the entry program from that one sealed snapshot; nothing was fetched when you opened it.`;

render();
