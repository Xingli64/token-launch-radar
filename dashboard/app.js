// Token Launch Radar v7 — client renderer reading window.RADAR offline (no network, no fetch).
'use strict';

const R = window.RADAR;
const $ = (id) => document.getElementById(id);
const $$ = (s) => document.querySelectorAll(s);

const state = { key: 'rank', dir: 1, q: '', cat: '', chain: '', verdict: '', preset: 'all', sector: '', selected: null };

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function money(v) {
  if (v === null || v === undefined) return '—';
  const a = Math.abs(v);
  if (a >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `$${(v / 1e3).toFixed(1)}K`;
  return `$${Math.round(v)}`;
}

function pct(v) {
  if (v === null || v === undefined) return '<span class="mut">—</span>';
  const cls = v > 0 ? 'pos' : v < 0 ? 'neg' : 'mut';
  return `<span class="${cls}">${v > 0 ? '+' : ''}${v.toFixed(1)}%</span>`;
}

const mult = (v) => `${v.toFixed(2)}x`;

function ageText(days) {
  if (days === null) return 'not recorded';
  if (days < 60) return `${days}d`;
  if (days < 730) return `${Math.round(days / 30.4)}mo`;
  return `${(days / 365.25).toFixed(1)}y`;
}

// --- sector color coding
const SECTORS = [
  ['curator', 'Curators & Allocators'],
  ['dex', 'DEX & Liquidity'],
  ['lend', 'Lending & CDP'],
  ['yield', 'Yield, Basis & Staking'],
  ['rwa', 'RWA & Institutional'],
  ['deriv', 'Derivatives & Markets'],
  ['infra', 'Chains, BTC & Infra'],
];

function sectorOf(cat) {
  const c = (cat ?? '').toLowerCase();
  if (c.includes('curator') || c.includes('allocator')) return 'curator';
  if (/dex|liquidity|otc|swap/.test(c)) return 'dex';
  if (/lend|cdp|collateral|stablecoin/.test(c)) return 'lend';
  if (/yield|basis|farm|stak/.test(c)) return 'yield';
  if (/rwa|cedefi|payment|card|insur|index/.test(c)) return 'rwa';
  if (/deriv|perpetual|option|prediction/.test(c)) return 'deriv';
  return 'infra';
}

const catPill = (cat) => `<span class="catpill cat-${sectorOf(cat)}" title="${esc(cat ?? 'Uncategorised')}">${esc(cat ?? 'Uncategorised')}</span>`;

// --- masthead, strip & controls
$('stats').innerHTML = [
  ['Snapshot', R.as_of],
  ['Ranked', R.board_size],
  ['Watchlist', `${R.watchlist_covered} / ${R.watchlist_size}`],
  ['Above-floor', R.above_floor_size],
  ['Early', R.early_size],
].map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');

const V = R.validation;
const ROB = R.robustness;
const ODDS = R.odds_model;
const ACCT = R.accounting;
$('evidence').innerHTML =
  `<span class="ev-tag">Cover Evidence</span>` +
  `<span>LOO median error <b>&times;/&divide;${V.error_factor}</b> &middot; within 2x <b>${V.within_2x_pct}%</b></span>` +
  `<span class="ev-sep">|</span>` +
  `<span>Odds ${ODDS.folds}-fold CV: Brier <b>${ODDS.brier.toFixed(4)}</b> &middot; AUC <b>${ODDS.auc.toFixed(4)}</b></span>` +
  `<span class="ev-sep">|</span>` +
  `<span><b>${ACCT.total}</b>/${R.protocols_read} accounted &middot; <b>${R.board_size}</b> ranked</span>` +
  `<span class="ev-sep">|</span>` +
  `<span>Watchlist <b>${R.watchlist_covered}/${R.watchlist_size}</b></span>` +
  `<span class="ev-sep">|</span>` +
  `<span>Rank stability <b>&rho; ${ROB.mean_spearman.toFixed(4)}</b></span>`;
$('strip').innerHTML =
  `<span class="il">Radar</span>` +
  `<span>Watchlist TVL <b>${money(R.watchlist_tvl_usd)}</b></span>` +
  `<span>Total implied <b>${money(R.implied_total_usd)}</b></span>` +
  `<span>Global peer mult <b>${mult(R.global_multiple)}</b></span>` +
  `<span>LOO backtest (${V.protocols} peers): <b>&times;/&divide; ${V.error_factor}</b>, <b>${V.within_2x_pct}%</b> &le;2x</span>` +
  `<span>Weight stability (&plusmn;${ROB.shift_pct}%, ${ROB.runs} runs): <b>&rho; ${ROB.mean_spearman.toFixed(4)}</b> &middot; <b>${ROB.top10_retention_pct}%</b> Top-10 kept</span>` +
  `<span>Movers +20%/7d <b>${R.strong_movers}</b></span>` +
  `<span>${R.protocols_read} read &middot; offline</span>`;

const cats = [...new Set(R.rows.map((r) => r.category).filter(Boolean))].sort();
$('cat').innerHTML = '<option value="">All categories</option>' + cats.map((c) => `<option>${esc(c)}</option>`).join('');
const chains = [...new Set(R.rows.flatMap((r) => r.chains))].sort();
$('chain').innerHTML = '<option value="">All chains</option>' + chains.map((c) => `<option>${esc(c)}</option>`).join('');

$('q').addEventListener('input', (e) => { state.q = e.target.value.trim().toLowerCase(); render(); });
$('cat').addEventListener('change', (e) => { state.cat = e.target.value; render(); });
$('chain').addEventListener('change', (e) => { state.chain = e.target.value; render(); });
$('verdict').addEventListener('change', (e) => { state.verdict = e.target.value; render(); });
$$('#presets button').forEach((btn) => {
  btn.addEventListener('click', () => applyPreset(btn.dataset.preset));
});

function applyPreset(name) {
  state.preset = name;
  if (name === 'all' || name === 'ev') state.sector = '';
  $$('#presets button').forEach((b) => b.classList.toggle('on', b.dataset.preset === name));
  if (name === 'ev') { state.key = 'expected_value_usd'; state.dir = -1; }
  else if (name === 'farm-first') { state.key = 'launch_signal'; state.dir = -1; }
  else if (name === 'movers') { state.key = 'change_7d'; state.dir = -1; }
  else { state.key = 'rank'; state.dir = 1; }
  render();
}

function resetFilters() {
  state.q = ''; state.cat = ''; state.chain = ''; state.verdict = ''; state.sector = ''; state.preset = 'all';
  state.key = 'rank'; state.dir = 1;
  $('q').value = ''; $('cat').value = ''; $('chain').value = ''; $('verdict').value = '';
  $$('#presets button').forEach((b) => b.classList.toggle('on', b.dataset.preset === 'all'));
  render();
}

$$('#board th.sortable').forEach((th) => {
  th.addEventListener('click', () => {
    const key = th.dataset.key;
    if (state.key === key) state.dir *= -1;
    else { state.key = key; state.dir = key === 'name' || key === 'category' ? 1 : -1; }
    render();
  });
});

// --- marks, legend & spotlight
const VERDICTS = { first: 'FARM FIRST', warm: 'KEEP WARM', light: 'LIGHT TOUCH', pricey: 'PRICEY' };
const TIER_LABELS = { watchlist: 'WATCHLIST', 'above-floor': 'ABOVE-FLOOR FIND', early: 'EARLY' };
const TIER_SHORT = { watchlist: 'WL', 'above-floor': 'FIND', early: 'EARLY' };
const CONF_LABELS = {
  high: `Sufficient category peers (${R.model.high_conf_peers}+)`,
  shrunk: `Shrunk toward global (${R.model.min_peers}–${R.model.high_conf_peers - 1} peers)`,
  fallback: `Global median fallback (0–${R.model.min_peers - 1} peer)`,
};
const CONF_SHORT = { high: 'high conf (8+ peers)', shrunk: 'shrunk (2–7 peers)', fallback: 'global fallback' };

const verdictPill = (r) => `<span class="vd vd-${esc(r.farm_verdict_level)}">${VERDICTS[r.farm_verdict_level] ?? ''}</span>`;
const tierPill = (r, short) => `<span class="tiermark tier-${esc(r.tier)}">${(short ? TIER_SHORT : TIER_LABELS)[r.tier] ?? ''}</span>`;
const confDot = (r) => `<i class="conf conf-${esc(r.peer_confidence)}" title="${esc(CONF_LABELS[r.peer_confidence] ?? '')}"></i>`;
const stabBadge = (r, full) => {
  const s = r.stability;
  const txt = full ? `#${s.lo}–#${s.hi} · ${s.label.toUpperCase()}` : (s.swing === 0 ? '±0' : `±${s.swing}`);
  return `<span class="stab st-${esc(s.label)}" title="Rank #${s.lo}–#${s.hi} across ${ROB.runs} weight shifts (${s.label})">${txt}</span>`;
};

function renderLegend() {
  $('legend').innerHTML =
    `<div class="legrow"><strong>Sectors (click to filter):</strong>` +
    SECTORS.map(([id, label]) => `<button type="button" class="legchip cat-${id}${state.sector === id ? ' on' : ''}" data-sector="${id}">${esc(label)}</button>`).join('') +
    `</div><div class="legrow"><strong>Multiple confidence:</strong>` +
    `<span class="legitem"><i class="conf conf-high"></i>${R.model.high_conf_peers}+ peers</span>` +
    `<span class="legitem"><i class="conf conf-shrunk"></i>${R.model.min_peers}–${R.model.high_conf_peers - 1} shrunk</span>` +
    `<span class="legitem"><i class="conf conf-fallback"></i>&lt;${R.model.min_peers} fallback</span>` +
    `<strong style="margin-left:8px">Rank stability (&plusmn;${ROB.shift_pct}% weights):</strong>` +
    `<span class="stab st-stable">stable</span><span class="stab st-moderate">moderate</span><span class="stab st-sensitive">sensitive</span>` +
    `<span class="legtip">Click any spotlight card or row for valuation charts &amp; 7-step playbook</span></div>`;
  $$('#legend .legchip').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.sector = state.sector === btn.dataset.sector ? '' : btn.dataset.sector;
      render();
    });
  });
}

function renderSpotlight(rows) {
  const isDefault = state.preset === 'all' && !state.q && !state.cat && !state.chain && !state.verdict && !state.sector;
  if (!isDefault) {
    const parts = [];
    if (state.preset !== 'all') parts.push(`preset: ${state.preset}`);
    if (state.sector) parts.push(`sector: ${SECTORS.find((s) => s[0] === state.sector)?.[1] ?? state.sector}`);
    if (state.cat) parts.push(`category: ${state.cat}`);
    if (state.chain) parts.push(`chain: ${state.chain}`);
    if (state.verdict) parts.push(`verdict: ${VERDICTS[state.verdict] ?? state.verdict}`);
    if (state.q) parts.push(`query: "${state.q}"`);
    $('spotlight').innerHTML = `<div class="spot-active"><span>Active filter (${esc(parts.join(' · '))}) &mdash; showing <strong>${rows.length}</strong> of <strong>${R.board_size}</strong> ranked protocols</span><button type="button" class="resetbtn" id="resetview">Reset view</button></div>`;
    $('resetview').addEventListener('click', resetFilters);
    return;
  }
  const top = R.rows.slice(0, 10);
  $('spotlight').innerHTML = `<div class="spot-head"><h2>Top 10 Launch Spotlight</h2><span>Highest peer-multiple implied launch values &middot; click any card for range track, peer chart &amp; farm playbook</span></div>` +
    `<div class="spot-grid">${top.map((r) =>
      `<button type="button" class="spot-card${state.selected === r.slug ? ' selected' : ''}" data-slug="${esc(r.slug)}">` +
      `<div class="spot-top"><span class="spot-rk">#${r.rank}</span><span class="spot-nm">${esc(r.name)}</span>${tierPill(r, true)}</div>` +
      `<div class="spot-mid">${catPill(r.category)}<span class="spot-val">${confDot(r)}${money(r.implied_value_usd)}</span></div>` +
      `<div class="spot-bot"><span class="spot-rng">${money(r.implied_low_usd)}–${money(r.implied_high_usd)}</span><span class="spot-bar"><i style="width:${r.launch_signal}%"></i></span><span class="spot-sig">${(r.launch_odds * 100).toFixed(0)}% · S${r.launch_signal}</span></div>` +
      `</button>`).join('')}</div>`;
  $$('#spotlight .spot-card').forEach((card) => {
    card.addEventListener('click', () => { state.selected = card.dataset.slug; render(); showDetail(); });
  });
}

// --- board table
const maxTvl = Math.max(...R.rows.map((r) => r.tvl_usd));
const maxImplied = Math.max(...R.rows.map((r) => r.implied_value_usd));
const maxEv = Math.max(...R.rows.map((r) => r.expected_value_usd));
const barW = (v, max) => Math.max(2, Math.round((100 * Math.log10(v + 1)) / Math.log10(max + 1)));
const barCell = (v, max, cls) => `<i class="cb ${cls}" style="width:${barW(v, max)}%"></i><span>${money(v)}</span>`;

function visible() {
  let rows = R.rows.filter((r) =>
    (!state.q || r.name.toLowerCase().includes(state.q) || r.slug.includes(state.q)) &&
    (!state.cat || r.category === state.cat) &&
    (!state.sector || sectorOf(r.category) === state.sector) &&
    (!state.chain || r.chains.includes(state.chain)) &&
    (!state.verdict || r.farm_verdict_level === state.verdict) &&
    (state.preset === 'all' || state.preset === 'ev' ||
      (state.preset === 'farm-first' ? r.farm_verdict_level === 'first' :
       state.preset === 'movers' ? (r.change_7d !== null && r.change_7d >= 20) :
       r.tier === state.preset)));
  const k = state.key;
  const dir = state.dir;
  return [...rows].sort((a, b) => {
    const x = a[k];
    const y = b[k];
    if (x === null || x === undefined) return 1;
    if (y === null || y === undefined) return -1;
    if (typeof x === 'string') return dir * x.localeCompare(y);
    return dir * (x - y);
  });
}

const sigCell = (v) =>
  `<td class="num sig ${v >= 70 ? 'shi' : v >= 40 ? 'smid' : 'slo'}"><span class="sigwrap"><span class="sigmini"><i style="width:${v}%"></i></span><span>${v}</span></span></td>`;

function render() {
  $$('#board th.sortable').forEach((th) => {
    const on = th.dataset.key === state.key;
    th.innerHTML = esc(th.textContent.replace(/ [▲▼]$/, '')) + (on ? ` <span class="arrow">${state.dir === 1 ? '▲' : '▼'}</span>` : '');
  });
  const rows = visible();
  renderLegend();
  renderSpotlight(rows);
  $('shown').textContent = `${rows.length} of ${R.board_size} protocols shown`;
  $('empty').hidden = rows.length > 0;
  $('rows').innerHTML = rows.map((r) =>
    `<tr data-slug="${esc(r.slug)}" class="${state.selected === r.slug ? 'selected' : ''}">` +
    `<td class="num">${r.rank}${stabBadge(r, false)}</td>` +
    `<td class="name">${esc(r.name)}${tierPill(r, false)}${verdictPill(r)}<span class="slug">${esc(r.slug)}</span></td>` +
    `<td>${catPill(r.category)}</td>` +
    `<td class="num cell">${barCell(r.tvl_usd, maxTvl, 'tvl')}</td>` +
    `<td class="num">${pct(r.change_7d)}</td>` +
    `<td class="num cell"><i class="cb imp" style="width:${barW(r.implied_value_usd, maxImplied)}%"></i><span>${confDot(r)}${money(r.implied_value_usd)}</span><span class="range">${money(r.implied_low_usd)} – ${money(r.implied_high_usd)}</span></td>` +
    `<td class="num">${(r.launch_odds * 100).toFixed(1)}%</td>` +
    `<td class="num cell">${barCell(r.expected_value_usd, maxEv, 'ev')}</td>` +
    `<td class="num">${mult(r.implied_per_tvl)}</td>` +
    `${sigCell(r.launch_signal)}` +
    `<td class="chains">${esc(r.chains.slice(0, 3).join(', '))}${r.chains.length > 3 ? ` +${r.chains.length - 3}` : ''}</td>` +
    `</tr>`).join('');
  $$('#rows tr').forEach((tr) => {
    tr.addEventListener('click', () => { state.selected = tr.dataset.slug; render(); showDetail(); });
  });
}

// --- detail visualizations
function rangeTrackSvg(r) {
  const minV = Math.min(r.implied_low_usd, r.tvl_usd, r.implied_value_usd) * 0.7;
  const maxV = Math.max(r.implied_high_usd, r.tvl_usd, r.implied_value_usd) * 1.35;
  const lMin = Math.log10(Math.max(1, minV));
  const lMax = Math.log10(Math.max(10, maxV));
  const xOf = (v) => 28 + ((Math.log10(Math.max(1, v)) - lMin) / Math.max(0.1, lMax - lMin)) * 504;
  const xQ1 = xOf(r.implied_low_usd);
  const xQ3 = xOf(r.implied_high_usd);
  const xImp = xOf(r.implied_value_usd);
  const xTvl = xOf(r.tvl_usd);
  const clampX = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const tvlAnchor = xTvl > 440 ? 'end' : xTvl < 120 ? 'start' : (xTvl >= xImp ? 'start' : 'end');
  const tvlX = clampX(xTvl + (tvlAnchor === 'start' ? 5 : -5), 32, 528);
  return `<svg class="range-svg" viewBox="0 0 560 72" role="img" aria-label="Valuation range track">` +
    `<line x1="28" y1="36" x2="532" y2="36" stroke="#243552" stroke-width="4" stroke-linecap="round"/>` +
    `<rect x="${xQ1.toFixed(1)}" y="31" width="${Math.max(4, xQ3 - xQ1).toFixed(1)}" height="10" rx="5" fill="#f5b942" fill-opacity="0.30" stroke="#f5b942" stroke-width="1"/>` +
    `<line x1="${xTvl.toFixed(1)}" y1="20" x2="${xTvl.toFixed(1)}" y2="52" stroke="#38bdf8" stroke-width="1.5" stroke-dasharray="3 2"/>` +
    `<polygon points="${xImp.toFixed(1)},27 ${(xImp + 7).toFixed(1)},36 ${xImp.toFixed(1)},45 ${(xImp - 7).toFixed(1)},36" fill="#3ddc84" stroke="#060a12" stroke-width="1.5"/>` +
    `<text class="svg-lbl" x="${clampX(xQ1, 34, 480).toFixed(1)}" y="63" text-anchor="middle">Q1 ${money(r.implied_low_usd)}</text>` +
    `<text class="svg-lbl" x="${clampX(xQ3, 80, 526).toFixed(1)}" y="63" text-anchor="middle">Q3 ${money(r.implied_high_usd)}</text>` +
    `<text class="svg-imp" x="${clampX(xImp, 64, 496).toFixed(1)}" y="16" text-anchor="middle">Implied ${money(r.implied_value_usd)}</text>` +
    `<text class="svg-val" x="${tvlX.toFixed(1)}" y="16" text-anchor="${tvlAnchor}" style="fill:#38bdf8">TVL ${money(r.tvl_usd)}</text></svg>`;
}

function peerMiniChart(r) {
  const items = [
    { label: `${r.name} (Implied)`, mult: r.implied_per_tvl, cls: 'is-self' },
    { label: `Effective peer (${r.peer_confidence})`, mult: r.peer_multiple, cls: 'is-eff' },
  ];
  if (r.peers && r.peers.length >= 2) {
    for (const p of r.peers.slice(0, 6)) items.push({ label: `${p.name} (${money(p.mcap_usd)})`, mult: p.multiple, cls: '' });
  } else {
    if (r.peers && r.peers.length === 1) items.push({ label: `${r.peers[0].name} (cat peer)`, mult: r.peers[0].multiple, cls: '' });
    for (const l of R.live.slice(0, 4)) items.push({ label: `${l.name} (mkt ref)`, mult: l.mcap_per_tvl, cls: '' });
  }
  const capMax = Math.max(0.5, ...items.map((i) => i.mult), R.global_multiple);
  const scaleMax = Math.min(capMax, Math.max(1, r.implied_per_tvl * 2.5, r.peer_multiple * 2.5, 2.5));
  const globPct = Math.min(99, Math.round((R.global_multiple / scaleMax) * 100));
  return `<div class="peer-chart">${items.map((it) => {
    const w = Math.max(3, Math.min(100, Math.round((it.mult / scaleMax) * 100)));
    return `<div class="pbar-row ${it.cls}"><span class="pbar-nm" title="${esc(it.label)}">${esc(it.label)}</span><span class="pbar-track"><i class="pbar-fill" style="width:${w}%"></i><i class="pbar-glob" style="left:${globPct}%" title="Global median ${mult(R.global_multiple)}"></i></span><span class="pbar-val">${mult(it.mult)}</span></div>`;
  }).join('')}</div><p class="mini-note">Cyan tick marks the global median (${mult(R.global_multiple)}). ${r.peers.length >= 2 ? `Showing top ${Math.min(6, r.peers.length)} of ${r.category_peers} tokenised ${esc(r.category ?? '')} peers.` : `Fallback category (&lt;${R.model.min_peers} peers): plotted against market reference leaders.`}</p>`;
}

function signalBarBox(r) {
  const SW = R.signal_weights;
  const parts = [
    ['Share', r.signal_parts.share, SW.share, '#b497ff', `${Math.round(r.signal_parts.share * 100)}%`],
    ['TVL', r.signal_parts.tvl, SW.tvl, '#3ddc84', money(r.tvl_usd)],
    ['7d', r.signal_parts.growth, SW.growth, '#38bdf8', r.change_7d === null ? 'flat' : `${r.change_7d.toFixed(1)}%`],
    ['Age', r.signal_parts.age, SW.age, '#f5b942', ageText(r.age_days)],
    ['Chains', r.signal_parts.chains, SW.chains, '#fb7185', `${r.chains.length}`],
  ];
  return `<div class="sig-head"><h3>Launch Signal (10–95 empirical percentile)</h3><span class="sig-score">${r.launch_signal} / 95</span></div>` +
    `<div class="sig-gauge"><div class="sig-gauge-fill" style="width:${r.launch_signal}%"></div></div>` +
    `<div class="sig-stack">${parts.map(([, val, wt, col]) => `<i style="width:${(val * wt * 100).toFixed(1)}%;background:${col}"></i>`).join('')}</div>` +
    `<div class="sig-legend">${parts.map(([nm, , wt, col, raw]) => `<div><span class="sig-dot" style="background:${col}"></span>${nm} (${Math.round(wt * 100)}%)<b>${esc(raw)}</b></div>`).join('')}</div>` +
    `<p class="mini-note">${esc(R.signal_disclaimer)}</p>`;
}

function factorRow(label, value, widthPct) {
  return `<div class="factor"><span>${esc(label)}</span><span class="bar"><i style="width:${Math.max(3, Math.min(100, widthPct))}%"></i></span><span class="val">${esc(value)}</span></div>`;
}

function oddsDriverBox(r) {
  const maxImp = Math.max(0.25, ...r.odds_drivers.map((d) => Math.abs(d.impact)));
  return `<h3>Launch odds &amp; drivers (${ODDS.folds}-fold CV: Brier ${ODDS.brier.toFixed(4)}, AUC ${ODDS.auc.toFixed(4)})</h3>` +
    `<p class="mini-note" style="margin:0 0 6px">Model odds: <strong style="color:var(--ink)">${(r.launch_odds * 100).toFixed(1)}%</strong> (base ${(ODDS.base_rate * 100).toFixed(1)}%) &middot; Expected value: <strong style="color:var(--sky)">${money(r.expected_value_usd)}</strong></p>` +
    r.odds_drivers.map((d) => {
      const w = Math.max(4, Math.round((Math.abs(d.impact) / maxImp) * 100));
      const pos = d.impact >= 0;
      return `<div class="drv-row"><span class="drv-lbl"><b>${esc(d.label)}</b> &middot; ${esc(d.value)}</span><span class="drv-bar ${pos ? 'pos' : 'neg'}"><i style="width:${w}%"></i></span><span class="drv-val ${pos ? 'pos' : 'neg'}">${pos ? '+' : ''}${d.impact.toFixed(2)}</span></div>`;
    }).join('') +
    `<p class="mini-note">Deterministic L2 logistic regression on ${ODDS.total} protocols without gecko_id or symbol.</p>`;
}

function peerSection(r) {
  if (!r.peers || r.peers.length === 0) {
    return `<div class="peers"><h3>Peer evidence</h3><p class="note">No protocol in ${esc(r.category ?? 'this category')} records a token in the snapshot, so this row uses the global median multiple ${mult(r.peer_multiple)} across ${r.peer_count} tokenised protocols.</p></div>`;
  }
  const capNote = r.category_peers > r.peers.length
    ? `<p class="note">Showing the ${r.peers.length} largest of ${r.category_peers} tokenised peers by market cap; the median is computed over all ${r.category_peers}.</p>` : '';
  const wPct = Math.round(r.peer_weight * 100);
  const confNote = r.peer_confidence === 'fallback'
    ? `<p class="note">${esc(r.name)} uses the global median ${mult(r.peer_multiple)}: its category has only ${r.category_peers} tokenised peer${r.category_peers === 1 ? '' : 's'}, below the ${R.model.min_peers} required for shrinkage.</p>`
    : `<p class="note">Empirical-Bayes shrinkage blends category raw median (${mult(r.category_median ?? r.peer_multiple)}, ${r.category_peers} peers, weight ${wPct}%) with global median (${mult(R.global_multiple)}) in log-space to give ${mult(r.peer_multiple)}.</p>`;
  return `<div class="peers"><h3>Peer evidence — tokenised ${esc(r.category ?? '')} protocols</h3><table><thead><tr><th>Protocol</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">Mcap / TVL</th></tr></thead><tbody>` +
    r.peers.map((p) => `<tr><td class="name">${esc(p.name)}</td><td class="num">${money(p.tvl_usd)}</td><td class="num">${money(p.mcap_usd)}</td><td class="num">${mult(p.multiple)}</td></tr>`).join('') +
    `<tr class="medianrow"><td>Raw median of ${r.category_peers} peer${r.category_peers === 1 ? '' : 's'} (shrunk to ${mult(r.peer_multiple)})</td><td class="num">—</td><td class="num">—</td><td class="num">${mult(r.category_median ?? r.peer_multiple)}</td></tr>` +
    `<tr class="selfrow"><td class="name">${esc(r.name)} — implied model valuation</td><td class="num">${money(r.tvl_usd)}</td><td class="num">${money(r.implied_value_usd)}</td><td class="num">${mult(r.implied_per_tvl)}</td></tr></tbody></table>${capNote}${confNote}</div>`;
}

const factBox = (k, v, s) => `<div><dt>${k}</dt><dd>${v}</dd><div class="sub">${s}</div></div>`;
const statBox = (k, v) => `<div><span class="sl">${k}</span><span class="sv">${v}</span></div>`;

function showDetail() {
  const r = R.rows.find((x) => x.slug === state.selected);
  const box = $('detail');
  if (!r) { box.hidden = true; return; }
  const spread = (r.implied_high_usd / Math.max(1, r.implied_low_usd)).toFixed(1);
  const b = r.farm_budget;
  const plan = r.farm_plan;
  box.innerHTML =
    `<div class="head"><div class="title-wrap"><span class="rank">#${r.rank} / ${R.board_size}</span><h2>${esc(r.name)}</h2><span class="slug" style="font-family:var(--mono);font-size:12px;color:var(--faint)">${esc(r.slug)}</span>${catPill(r.category)}${tierPill(r, false)}${verdictPill(r)}<span class="ct-badge ct-${esc(b.cost_tier)}">${esc(b.cost_tier)} fee</span>${stabBadge(r, true)}</div>` +
    `<div style="display:flex;align-items:center;gap:10px"><span class="chains-head">Chains: ${esc(r.chains.join(', ') || 'none recorded')}</span><button class="close" id="close">Close</button></div></div>` +
    `<dl class="facts">` +
    factBox('Implied value', `${confDot(r)}${money(r.implied_value_usd)}`, esc(CONF_SHORT[r.peer_confidence])) +
    factBox('Peer band (Q1–Q3)', `${money(r.implied_low_usd)}–${money(r.implied_high_usd)}`, `${spread}x interquartile spread`) +
    factBox('Snapshot TVL', money(r.tvl_usd), `7d: ${r.change_7d === null ? 'unreported' : `${r.change_7d >= 0 ? '+' : ''}${r.change_7d.toFixed(1)}%`}`) +
    factBox('Implied / TVL', mult(r.implied_per_tvl), `shrunk peer ${mult(r.peer_multiple)}`) +
    factBox('Launch signal', `${r.launch_signal} / 95`, 'empirical percentile') +
    factBox('Launch odds', `${(r.launch_odds * 100).toFixed(1)}%`, `EV ${money(r.expected_value_usd)}`) +
    factBox(`Rank stability (&plusmn;${ROB.shift_pct}%)`, `#${r.stability.lo}–#${r.stability.hi}`, r.stability.swing === 0 ? `invariant across ${ROB.runs} runs` : `max swing &plusmn;${r.stability.swing} (${r.stability.label})`) +
    `</dl><div class="detail-grid"><div>` +
    `<div class="cardbox"><h3>Valuation range track (log scale: Q1–Q3 peer band vs TVL &amp; point estimate)</h3>${rangeTrackSvg(r)}</div>` +
    `<div class="cardbox"><h3>Peer multiple comparison (Mcap / TVL)</h3>${peerMiniChart(r)}</div>` +
    `<div class="cardbox">${oddsDriverBox(r)}</div><div class="cardbox">${signalBarBox(r)}</div>` +
    `<div class="cardbox"><h3>Model factor multipliers</h3>` +
    factorRow('Peer multiple', mult(r.peer_multiple), r.peer_multiple * 40) +
    factorRow('Growth factor', mult(r.growth_factor), (r.growth_factor - 0.6) * 100) +
    factorRow('Maturity factor', mult(r.maturity_factor), (r.maturity_factor - 0.7) * 160) +
    factorRow('Breadth factor', mult(r.breadth_factor), (r.breadth_factor - 0.98) * 500) +
    factorRow('Size factor', mult(r.size_factor), r.size_factor * 50) +
    `<p class="mini-note">implied = TVL &times; peer (${mult(r.peer_multiple)}) &times; growth (${mult(r.growth_factor)}) &times; maturity (${mult(r.maturity_factor)}) &times; breadth (${mult(r.breadth_factor)}) &times; size (${mult(r.size_factor)}). Peer ref TVL: ${money(r.peer_ref_tvl_usd)}. Across ${ROB.runs} &plusmn;${ROB.shift_pct}% weight perturbations, rank spans #${r.stability.lo}–#${r.stability.hi}.</p></div></div>` +
    `<div class="cardbox"><h3>Actionable farm playbook &mdash; ${esc(r.name)}</h3>` +
    `<p class="verdictline vl-${esc(r.farm_verdict_level)}">${esc(r.farm_verdict)}</p>` +
    `<dl class="budget"><div><dt>Working capital</dt><dd>${esc(b.capital)}</dd></div><div><dt>Est. fees</dt><dd>$${Math.round(b.cost_lo)}–$${Math.round(b.cost_hi)}<span class="ct-badge ct-${esc(b.cost_tier)}">${esc(b.cost_tier)}</span></dd></div><div><dt>Hold window</dt><dd>${b.weeks} weeks</dd></div><div><dt>Time budget</dt><dd>~${b.total_hours}h total</dd></div></dl>` +
    `<div class="budget-tiers"><div><strong>Small (~$500):</strong> ${esc(b.small_tier)}</div><div><strong>Mid (~$5,000):</strong> ${esc(b.mid_tier)}</div><div><strong>Lockup cost:</strong> ${esc(b.opportunity_cost)} (${b.setup_minutes}m setup + ${b.minutes_per_week}m/wk)</div></div>` +
    `<ol class="steps-list">${plan.steps.map((s, idx) => `<li><div class="step-top"><span class="step-num">${idx + 1}.</span><span class="step-kind">${esc(s.kind)}</span></div><div>${esc(s.action)}</div><div class="step-meta"><span class="ct-badge ct-${esc(s.tier)}">Cost: ${esc(s.cost)}</span><span class="step-time">Time: ${esc(s.time)}</span></div></li>`).join('')}</ol>` +
    `<div class="notes-grid"><div class="note-box elig"><h3>Eligibility notes (snapshot)</h3><ul>${plan.eligibility.map((e) => `<li>${esc(e)}</li>`).join('')}</ul></div><div class="note-box risk"><h3>Risk &amp; sizing flags</h3><ul>${plan.risks.map((k) => `<li>${esc(k)}</li>`).join('')}</ul></div></div></div></div>${peerSection(r)}`;
  box.hidden = false;
  $('close').addEventListener('click', () => { state.selected = null; box.hidden = true; render(); });
  box.scrollIntoView({ block: 'start' });
}

// ---------------------------------------------------------------- live reference
$('liverows').innerHTML = R.live.map((r) => `<tr><td class="name">${esc(r.name)}<span class="slug">${esc(r.slug)}</span></td><td>${esc(r.symbol ?? '—')}</td><td>${catPill(r.category)}</td><td class="num">${money(r.tvl_usd)}</td><td class="num">${money(r.mcap_usd)}</td><td class="num">${mult(r.mcap_per_tvl)}</td><td class="num">${pct(r.change_7d)}</td></tr>`).join('');

// methodology
const M = R.model;
const SW = R.signal_weights;
const maxCatMult = Math.max(...R.categories.map((c) => c.multiple));
const catRows = (list) => list.map((c) => `<tr><td>${catPill(c.category)}</td><td class="catcell"><span class="catbar"><i style="width:${Math.max(2, Math.round((100 * c.multiple) / maxCatMult))}%"></i></span></td><td class="num">${c.peers}</td><td class="num">${mult(c.raw_multiple)}</td><td class="num">${Math.round(c.weight * 100)}%</td><td class="num">${mult(c.multiple)}</td></tr>`).join('');
const half = Math.ceil(R.categories.length / 2);
const catTable = (list) => `<table><thead><tr><th>Category</th><th>Effective mult</th><th class="num">Peers</th><th class="num">Raw</th><th class="num">Wt</th><th class="num">Shrunk</th></tr></thead><tbody>${catRows(list)}</tbody></table>`;
$('method').innerHTML = `<h2>Methodology &mdash; model ${esc(R.model_version)}</h2><div class="method-grid"><div>` +
  `<p>Instead of a flat TVL multiple, this radar derives each category's multiple from the snapshot's own tokenised peers (winsorised <code>mcap_usd / tvl_usd</code> in [${M.peer_floor}, ${M.peer_cap}], positive caps only), shrinks sparse categories toward the global median (<strong>${mult(R.global_multiple)}</strong>) in log-space with weight <code>w = n / (n + ${M.shrinkage_k})</code>, and scales every factor from the snapshot alone:</p>` +
  `<p class="formula">implied = TVL &times; peer multiple &times; growth &times; maturity &times; breadth &times; size factor</p><ul>` +
  `<li><strong>Peer multiple &amp; confidence.</strong> Categories with &ge;${M.min_peers} peers shrink via <code>cat^w &times; global^(1-w)</code>, clamped to [${M.mult_floor}, ${M.mult_cap}]; &lt;${M.min_peers} peers use the global median. Dots mark confidence: <i class="conf conf-high"></i>${M.high_conf_peers}+ peers, <i class="conf conf-shrunk"></i>${M.min_peers}–${M.high_conf_peers - 1} shrunk, <i class="conf conf-fallback"></i>&lt;${M.min_peers} fallback.</li>` +
  `<li><strong>Size, growth, maturity, breadth.</strong> Size <code>(TVL / peer median TVL)^(${M.size_exponent} - 1)</code> in [${M.size_min}, ${M.size_max}]; growth <code>1 + ${M.growth_weight} &times; change_7d/100</code> clamped to [${M.growth_min}%, +${M.growth_max}%]; maturity <code>${M.maturity_base} + ${M.maturity_span} &times; min(age, ${M.maturity_days})/${M.maturity_days}</code> (1.00 when unlisted); breadth <code>1 + ${M.breadth_step} &times; min(chains - 1, ${M.breadth_max_extra})</code>.</li>` +
  `<li><strong>Launch signal (10–95).</strong> Weighted snapshot parts (share ${SW.share}, TVL ${SW.tvl}, growth ${SW.growth}, age ${SW.age}, chains ${SW.chains}) stretched by empirical percentile across the ${R.board_size} ranked rows. ${esc(R.signal_disclaimer)}</li>` +
  `<li><strong>Launch odds (${ODDS.folds}-fold CV).</strong> Deterministic L2 logistic regression (${ODDS.iterations} GD steps, k=${ODDS.prior_k} fold-internal category rate smoothing, L2=${ODDS.l2}) over TVL (log10 &amp; sq), age (years &amp; log1p), chains, and 7d change; gecko_id/symbol excluded to prevent leakage. Expected value = implied &times; odds.</li>` +
  `</ul></div><div>` +
  `<h3>Leave-one-out backtest on ${V.protocols} tokenised peers (&ge;${M.val_min_peers} category peers)</h3><div class="valband">` +
  statBox('Fitted growth weight', V.growth_weight) + statBox('Fitted maturity span', V.maturity_span) + statBox('Fitted size exponent', V.size_exponent) +
  statBox('Median error (LOO)', `&times;/&divide; ${V.error_factor}`) + statBox('Within 2x of actual', `${V.within_2x_pct}%`) + statBox('Flat baseline (b=1)', `&times;/&divide; ${V.baseline_error_factor} (${V.baseline_within_2x_pct}%)`) + `</div>` +
  `<h3>Model robustness &amp; rank stability (${ROB.runs} runs, &plusmn;${ROB.shift_pct}% weight shifts)</h3>` +
  `<p style="margin:3px 0 6px;font-size:12px">Simultaneous &plusmn;${ROB.shift_pct}% perturbations across growth weight, maturity span, size exponent and shrinkage k without changing formula structure:</p><div class="valband robband">` +
  statBox('Perturbed runs', `${ROB.runs} (&plusmn;${ROB.shift_pct}%)`) + statBox('Mean Spearman <span style="text-transform:none">&rho;</span>', ROB.mean_spearman.toFixed(4)) + statBox('Min Spearman <span style="text-transform:none">&rho;</span>', ROB.min_spearman.toFixed(4)) +
  statBox('Top-10 retention', `${ROB.top10_retention_pct}%`) + statBox('Stable rows', `${ROB.stable} / ${R.board_size}`) + statBox('Moderate / Sensitive', `${ROB.moderate} / ${ROB.sensitive}`) + `</div>` +
  `<h3>Launch-odds logistic regression (${ODDS.folds}-fold CV on ${ODDS.total} protocols)</h3><div class="valband oddsband">` +
  statBox('CV Brier score', ODDS.brier.toFixed(4)) + statBox('Null base-rate Brier', ODDS.null_brier.toFixed(4)) + statBox('CV ROC-AUC', ODDS.auc.toFixed(4)) +
  statBox('Snapshot token rate', `${(ODDS.base_rate * 100).toFixed(1)}% (${ODDS.positives}/${ODDS.total})`) + statBox('Cat prior k / L2', `k=${ODDS.prior_k} / ${ODDS.l2}`) + statBox('Deterministic GD', `${ODDS.iterations} steps`) + `</div>` +
  `</div></div><h3>Peer multiples by category (${R.categories.length} shrunk categories toward global ${mult(R.global_multiple)}, k = ${M.shrinkage_k})</h3><div class="cat-tables">${catTable(R.categories.slice(0, half))}${catTable(R.categories.slice(half))}</div>`;

$('provenance').textContent = `Data: ${R.source}. Board, 7-step farm playbooks, launch-odds CV, 758-protocol accounting, rank-stability audit and this offline page were generated from that sealed snapshot.`;

// 758 full accounting
(function renderAccounting() {
  const A = R.accounting;
  const totalTvl = A.lanes.reduce((s, l) => s + l.tvl_usd, 0);
  const pctShare = (c) => `${((c / A.total) * 100).toFixed(1)}%`;
  const rowHtml = (it) => `<tr><td class="name">${esc(it.name)}<span class="slug">${esc(it.slug)}</span></td><td>${catPill(it.category)}</td><td class="num">${money(it.tvl_usd)}</td><td class="num">${it.mcap_usd !== null ? money(it.mcap_usd) : esc(it.symbol ?? '—')}</td><td>${esc(it.reason)}</td></tr>`;
  $('accounting').innerHTML = `<h2 id="acct-title">Full snapshot accounting &mdash; ${A.total} / ${R.protocols_read} protocols</h2>` +
    `<p class="note">Every protocol in the sealed snapshot lands in one mutually exclusive lane (${A.ranked_breakdown.watchlist} watchlist + ${A.ranked_breakdown.above_floor} above-floor finds + ${A.ranked_breakdown.early} early = ${R.board_size} ranked; ${A.mcap_nonnull_total} record non-null mcap_usd, of which ${A.lanes[1].count} have positive caps). Expand any lane below to inspect its roster.</p>` +
    `<table class="acct-sum"><thead><tr><th>Lane</th><th>Inclusion / exclusion rule</th><th class="num">Protocols</th><th class="num">Share</th><th class="num">Total TVL</th></tr></thead>` +
    `<tbody>${A.lanes.map((l) => `<tr><td><strong>${esc(l.label)}</strong></td><td>${esc(l.rule)}</td><td class="num">${l.count}</td><td class="num">${pctShare(l.count)}</td><td class="num">${money(l.tvl_usd)}</td></tr>`).join('')}</tbody>` +
    `<tfoot><tr><td>Total accounted (program-asserted)</td><td>Mutually exclusive partition</td><td class="num">${A.total} / ${R.protocols_read}</td><td class="num">100.0%</td><td class="num">${money(totalTvl)}</td></tr></tfoot></table>` +
    `<div class="acct-lanes">${A.lanes.map((l) => `<details class="acct-lane" data-lane="${esc(l.id)}"><summary><span>${esc(l.label)}</span><span class="acct-cnt">${l.count} protocols</span></summary><div class="acct-body"><table><thead><tr><th>Protocol</th><th>Category</th><th class="num">TVL</th><th class="num">Mcap / Ticker</th><th>Accounting reason</th></tr></thead><tbody>${l.items.slice(0, 50).map(rowHtml).join('')}</tbody></table>${l.items.length > 50 ? `<button type="button" class="acct-more" data-lane="${esc(l.id)}">Showing first 50 of ${l.count} &mdash; show all ${l.count}</button>` : ''}</div></details>`).join('')}</div>`;
  $$('#accounting .acct-more').forEach((btn) => {
    btn.addEventListener('click', () => {
      const lane = A.lanes.find((l) => l.id === btn.dataset.lane);
      if (!lane) return;
      btn.previousElementSibling.querySelector('tbody').innerHTML = lane.items.map(rowHtml).join('');
      btn.remove();
    });
  });
})();

render();

(function fromHash() {
  const params = new URLSearchParams(location.hash.replace(/^#/, '') || location.search.replace(/^\?/, ''));
  const preset = params.get('preset');
  if (preset && document.querySelector(`#presets button[data-preset="${preset}"]`)) applyPreset(preset);
  const slug = params.get('detail');
  if (slug && R.rows.some((r) => r.slug === slug)) {
    state.selected = slug;
    render();
    showDetail();
    $('detail').scrollIntoView();
  }
  const view = params.get('view');
  if (view === 'accounting') $('accounting').scrollIntoView();
  if (view === 'method') $('method').scrollIntoView();
  if (view === 'live') document.querySelector('.live').scrollIntoView();
})();
