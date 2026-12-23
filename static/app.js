{
// ---------- constants & state ----------
const OZ = 31.1034768;
const GRAMS = { g: 1, '10g': 10, oz: OZ, tola: 11.6638, sov: 8, kg: 1000 };
const UNIT_TXT = { g: 'per gram', '10g': 'per 10 g', oz: 'per oz', tola: 'per tola', sov: 'per sovereign', kg: 'per kg' };
const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const RANGES = [['1M',30],['6M',182],['YTD','ytd'],['1Y',365],['5Y',1826],['10Y',3652],['20Y',7305],['All',0]];
const $ = id => document.getElementById(id);
const DEF = { cur: 'INR', unit: '10g', purity: '1', prem: '0', range: '1Y', ma50: true, ma200: true, log: false };
let S = { ...DEF };
try { S = { ...DEF, ...JSON.parse(localStorage.getItem('goldSettings') || '{}') }; } catch {}
const save = () => { try { localStorage.setItem('goldSettings', JSON.stringify(S)); } catch {} };

let hist = null, live = null, dlog = {}, fxCache = {}, series = [], charts = {};

// ---------- helpers ----------
const iso = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const todayStr = () => iso(new Date());
const shift = (ds, days = 0, years = 0, months = 0) => { const [y,m,d] = ds.split('-').map(Number); const x = new Date(y - years, m - 1 - months, Math.min(d, 28)); x.setDate(x.getDate() + (d > 28 ? d - 28 : 0) - days); return iso(x); };
const tms = ds => { const [y,m,d] = ds.split('-').map(Number); return new Date(y, m-1, d).getTime(); };
const nice = ds => new Date(tms(ds)).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const pct = (a, b) => (b / a - 1) * 100;
const fmtPct = (x, d = 1) => (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x).toFixed(d) + '%';
const cls = x => x > 0 ? 'up' : x < 0 ? 'down' : '';
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let moneyFmt;
const money = v => moneyFmt.format(v);
function makeFmt() {
  const big = (series.length ? last().v : 0) > 10000;
  moneyFmt = new Intl.NumberFormat(S.cur === 'INR' ? 'en-IN' : undefined, { style: 'currency', currency: S.cur, maximumFractionDigits: big ? 0 : 2 });
}
const factor = () => GRAMS[S.unit] / OZ * Number(S.purity) * (1 + (Number(S.prem) || 0) / 100);
function color(v) { const p = document.createElement('i'); p.style.color = `var(${v})`; document.body.append(p); const c = getComputedStyle(p).color; p.remove(); return c; }
function alpha(c, a) { const m = c.match(/[\d.]+/g); return m ? `rgba(${m[0]},${m[1]},${m[2]},${a})` : c; }
// last index with arr[i][0] <= key (arr sorted by [0])
function idxLE(arr, key, k = 0) { let lo = 0, hi = arr.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if ((k === null ? arr[m] : arr[m][k]) <= key) { r = m; lo = m + 1; } else hi = m - 1; } return r; }

async function api(path) { const r = await fetch(path); const j = await r.json(); if (!r.ok || j.error) throw new Error(j.error || r.statusText); return j; }
async function loadFx(cur) { if (cur === 'USD' || fxCache[cur]) return; fxCache[cur] = (await api('/api/fx?cur=' + cur)).rates; }

// ---------- build the display series ----------
function build() {
  const fx = fxCache[S.cur], f = factor(), out = [];
  const firstDaily = hist.daily[0][0];
  const rows = hist.long.filter(r => r[0] < firstDaily).map(r => [r[0], r[1], false]).concat(hist.daily.map(r => [r[0], r[1], true]));
  const td = todayStr();
  if (live?.price) {
    if (rows.length && rows[rows.length-1][0] >= td) rows[rows.length-1][1] = live.price; else rows.push([td, live.price, true]);
  }
  for (const [d, usd, daily] of rows) {
    let rate = 1;
    if (S.cur !== 'USD') {
      if (d === td && live?.fx?.[S.cur]) rate = live.fx[S.cur];
      else { const i = idxLE(fx, d); if (i < 0) continue; rate = fx[i][1]; }
    }
    out.push({ d, t: tms(d), v: usd * rate * f, daily });
  }
  series = out;
}
function at(ds) { const i = idxLE(series, ds, 'd'); return i < 0 ? null : series[i]; }
const last = () => series[series.length - 1];
const dailyOnly = () => series.filter(p => p.daily);

function sma(pts, n) { const o = []; let s = 0; for (let i = 0; i < pts.length; i++) { s += pts[i].v; if (i >= n) s -= pts[i-n].v; o.push(i >= n-1 ? s / n : null); } return o; }

// ---------- render: hero ----------
function renderHero() {
  const L = last(), D = dailyOnly(), P = D[D.length - 2];
  const td = todayStr();
  $('bigLbl').textContent = `24-hour spot · ${['24K','22K','18K','14K'][['1','0.9167','0.75','0.585'].indexOf(S.purity)] || ''} · ${UNIT_TXT[S.unit]}`;
  $('bigPrice').textContent = money(L.v);
  const dc = pct(P.v, L.v);
  $('bigChg').className = 'chg ' + cls(dc);
  $('bigChg').textContent = `${fmtPct(dc, 2)} (${L.v - P.v >= 0 ? '+' : '−'}${money(Math.abs(L.v - P.v))}) since ${nice(P.d)}`;
  const upd = live?.updatedAt ? new Date(live.updatedAt).toLocaleString() : 'n/a';
  $('bigMeta').textContent = `Live spot updated ${upd}` + (Number(S.prem) ? ` · includes ${S.prem}% local taxes/premium` : '');

  const periods = [['1 week', shift(td, 7)], ['1 month', shift(td, 0, 0, 1)],
    ['6 months', shift(td, 182)], ['This year', `${td.slice(0,4)}-01-01`], ['1 year', shift(td, 0, 1)], ['5 years', shift(td, 0, 5)], ['10 years', shift(td, 0, 10)], ['20 years', shift(td, 0, 20)]];
  let h = '';
  for (const [name, ds] of periods) {
    const p = name === 'This year' ? at(shift(ds, 1)) : at(ds);
    if (!p) continue;
    const c = pct(p.v, L.v);
    h += `<div class="kpi" title="${esc(money(p.v))} on ${esc(nice(p.d))}"><span>${name}</span><b class="${cls(c)}">${fmtPct(c)}</b><span>from ${esc(money(p.v))}</span></div>`;
  }
  let ath = series[0]; for (const p of series) if (p.v > ath.v) ath = p;
  const yr = series.filter(p => p.d >= shift(td, 0, 1));
  const hi = Math.max(...yr.map(p => p.v)), lo = Math.min(...yr.map(p => p.v));
  const fromAth = pct(ath.v, L.v);
  h += `<div class="kpi wide"><span>Record high</span><b>${esc(money(ath.v))}</b><span>${esc(nice(ath.d))} · now ${fmtPct(fromAth)}</span></div>`;
  h += `<div class="kpi wide"><span>52-week range</span><b>${esc(money(lo))} – ${esc(money(hi))}</b><span>now at ${Math.round((L.v - lo) / (hi - lo || 1) * 100)}% of range</span></div>`;
  $('kpis').innerHTML = h;
  const m = series.filter(p => p.d >= shift(td, 30)), gc = color('--gold');
  const so = baseOpts(); so.scales.x.ticks.maxTicksLimit = 4; so.scales.y.ticks.maxTicksLimit = 4;
  mk('sparkChart', { type: 'line', data: { datasets: [{ label: 'Price', data: m.map(p => ({ x: p.t, y: p.v })), borderColor: gc, backgroundColor: alpha(gc, 0.12), fill: true, borderWidth: 2, pointRadius: 0 }] }, options: so });

  const y1 = at(shift(td, 0, 1)), ytd = at(shift(`${td.slice(0,4)}-01-01`, 1));
  const parts = [];
  if (ytd) { const c = pct(ytd.v, L.v); parts.push(`${c >= 0 ? 'up' : 'down'} ${Math.abs(c).toFixed(1)}% this year`); }
  if (y1) { const c = pct(y1.v, L.v); parts.push(`${c >= 0 ? 'up' : 'down'} ${Math.abs(c).toFixed(1)}% on a year ago`); }
  $('headline').textContent = `Gold is ${parts.join(' and ')}, ` + (fromAth > -0.5 ? 'at a record high.' : `${Math.abs(fromAth).toFixed(1)}% below its record of ${nice(ath.d)}.`);
}

// ---------- render: main chart ----------
function baseOpts(extra = {}) {
  const ink = color('--mute'), grid = alpha(color('--rule'), 0.7);
  return {
    responsive: true, maintainAspectRatio: false, animation: false, parsing: false, normalized: true,
    interaction: { mode: 'index', intersect: false },
    plugins: { legend: { display: false }, decimation: { enabled: true, algorithm: 'lttb', samples: 900 },
      tooltip: { callbacks: { label: c => `${c.dataset.label}: ${money(c.parsed.y)}` } } },
    scales: {
      x: { type: 'time', time: { tooltipFormat: 'd MMM yyyy' }, ticks: { color: ink, maxTicksLimit: 8, maxRotation: 0 }, grid: { display: false } },
      y: { ticks: { color: ink, callback: v => money(v) }, grid: { color: grid }, border: { display: false } }
    }, ...extra };
}
function mk(id, cfg) { charts[id]?.destroy(); charts[id] = new Chart($(id), cfg); }

function rangeStart() {
  const r = RANGES.find(x => x[0] === S.range) || RANGES[3], td = todayStr();
  if (r[1] === 'ytd') return `${td.slice(0,4)}-01-01`;
  return r[1] ? shift(td, r[1]) : '0000';
}
function renderMain() {
  $('ranges').innerHTML = RANGES.map(([k]) => `<button type="button" data-r="${k}" aria-pressed="${k === S.range}">${k}</button>`).join('');
  const from = rangeStart();
  const D = dailyOnly(), m50 = sma(D, 50), m200 = sma(D, 200);
  const pts = series.filter(p => p.d >= from);
  const gold = color('--gold');
  const ds = [{ label: 'Price', data: pts.map(p => ({ x: p.t, y: p.v })), borderColor: gold, backgroundColor: alpha(gold, 0.12), fill: true, borderWidth: 2, pointRadius: 0, tension: 0 }];
  const ma = (arr, label, c) => ({ label, data: D.map((p, i) => ({ x: p.t, y: arr[i] })).filter((p, i) => arr[i] != null && D[i].d >= from), borderColor: c, borderWidth: 1.5, pointRadius: 0, borderDash: [5, 4] });
  if (S.ma50) ds.push(ma(m50, '50-day avg', color('--slate')));
  if (S.ma200) ds.push(ma(m200, '200-day avg', color('--red')));
  const o = baseOpts();
  o.scales.y.type = S.log ? 'logarithmic' : 'linear';
  mk('mainChart', { type: 'line', data: { datasets: ds }, options: o });
  const first = pts[0], L = last();
  if (first) {
    const c = pct(first.v, L.v);
    $('chartTitle').textContent = `${fmtPct(c)} since ${nice(first.d)}`;
    $('chartTitle').className = cls(c);
  }
  $('chartNote').textContent = (from < hist.daily[0][0] ? 'Before Sept 2000 the line uses monthly (1960 onward) and annual averages, so short swings are smoothed. ' : '') +
    (S.cur !== 'USD' ? `${S.cur} history starts where exchange-rate history is available (${nice(fxCache[S.cur][0][0])}).` : '');
}

// ---------- render: past years ----------
function renderYears() {
  const L = last(), td = todayStr();
  const valid = [1,2,3,5,7,10,15,20,25,30,40,50].map(n => ({ n, p: at(shift(td, 0, n)) })).filter(r => r.p && Math.abs(tms(r.p.d) - tms(shift(td, 0, r.n))) < 400 * 864e5);
  const max = Math.max(L.v, ...valid.map(r => r.p.v));
  let h = `<div class="brow"><span><b>Today</b></span><div class="track"><div class="fill" style="width:${L.v / max * 100}%"></div></div><span class="v">${esc(money(L.v))}</span></div>`;
  for (const { n, p } of valid) {
    const c = pct(p.v, L.v), cagr = (Math.pow(L.v / p.v, 1 / n) - 1) * 100;
    h += `<div class="brow" title="${esc(money(p.v))} on ${esc(nice(p.d))}"><span>${n} year${n > 1 ? 's' : ''} ago<br><span class="then">${esc(money(p.v))}</span></span>` +
      `<div class="track"><div class="fill" style="width:${p.v / max * 100}%;opacity:.55"></div></div>` +
      `<span class="v ${cls(c)}">${fmtPct(c, 0)}<br><span class="then">${fmtPct(cagr)} a year</span></span></div>`;
  }
  $('yearsBars').innerHTML = h;
  const ten = valid.find(r => r.n === 10);
  if (ten) $('yearsTitle').textContent = `Gold is worth ${(L.v / ten.p.v).toFixed(1)}× what it was ten years ago`;
}

// ---------- monthly table from series ----------
function monthEnds() {
  const m = new Map();
  for (const p of series) m.set(p.d.slice(0, 7), p);
  return m; // 'YYYY-MM' -> last point in that month (long-run data gives one point per month)
}
function renderAnnual() {
  const me = monthEnds(), years = {};
  const ye = {}; for (const [k, p] of me) ye[k.slice(0, 4)] = p; // year -> last point
  const ys = Object.keys(ye).sort().filter(y => y >= '1971');
  const data = [];
  for (const y of ys) { const prev = ye[String(y - 1)]; if (prev) data.push({ y, r: pct(prev.v, ye[y].v) }); }
  const up = color('--up'), dn = color('--down');
  const o = baseOpts({ parsing: true });
  o.scales.x = { type: 'category', ticks: { color: color('--mute'), autoSkip: true, maxRotation: 0 }, grid: { display: false } };
  o.scales.y.ticks.callback = v => v + '%';
  o.plugins.tooltip.callbacks.label = c => `${c.label}: ${fmtPct(c.parsed.y)}${c.label === todayStr().slice(0,4) ? ' (so far)' : ''}`;
  o.plugins.decimation.enabled = false;
  mk('annualChart', { type: 'bar', data: { labels: data.map(d => d.y), datasets: [{ data: data.map(d => d.r), backgroundColor: data.map(d => d.r >= 0 ? up : dn) }] }, options: o });
  const pos = data.filter(d => d.r > 0).length, best = data.reduce((a, b) => b.r > a.r ? b : a, data[0]);
  if (data.length) $('annualTitle').textContent = `Gold rose in ${pos} of the last ${data.length} years; best was ${best.y} (${fmtPct(best.r, 0)})`;
}

function renderSeason() {
  const me = monthEnds(), keys = [...me.keys()].sort().filter(k => k >= '1971-01');
  const ret = {}; // 'YYYY-MM' -> % return over that month
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i-1], b = keys[i];
    const [ya, ma] = a.split('-').map(Number), [yb, mb] = b.split('-').map(Number);
    if ((yb * 12 + mb) - (ya * 12 + ma) !== 1) continue;
    ret[b] = pct(me.get(a).v, me.get(b).v);
  }
  const cur = todayStr().slice(0, 7);
  const avg = MONTHS.map((_, m) => { const v = Object.entries(ret).filter(([k]) => +k.slice(5) === m + 1 && k !== cur).map(e => e[1]); return { a: v.reduce((s, x) => s + x, 0) / (v.length || 1), up: v.filter(x => x > 0).length / (v.length || 1) * 100, n: v.length }; });
  const up = color('--up'), dn = color('--down');
  const o = baseOpts({ parsing: true });
  o.scales.x = { type: 'category', ticks: { color: color('--mute') }, grid: { display: false } };
  o.scales.y.ticks.callback = v => v + '%';
  o.plugins.decimation.enabled = false;
  o.plugins.tooltip.callbacks.label = c => `Average ${fmtPct(c.parsed.y, 2)} · rose in ${avg[c.dataIndex].up.toFixed(0)}% of ${avg[c.dataIndex].n} years`;
  mk('seasonChart', { type: 'bar', data: { labels: MONTHS, datasets: [{ data: avg.map(x => x.a), backgroundColor: avg.map(x => x.a >= 0 ? up : dn) }] }, options: o });
  const best = avg.reduce((b, x, i) => x.a > avg[b].a ? i : b, 0), worst = avg.reduce((b, x, i) => x.a < avg[b].a ? i : b, 0);
  $('seasonTitle').textContent = `${MONTHS[best]} has been gold's strongest month on average, ${MONTHS[worst]} its weakest`;

  const years = [...new Set(Object.keys(ret).map(k => k.slice(0, 4)))].sort().reverse().slice(0, 30);
  let h = '<thead><tr><th>Year</th>' + MONTHS.map(m => `<th>${m}</th>`).join('') + '</tr></thead><tbody>';
  for (const y of years) {
    h += `<tr><td class="y">${y}</td>` + MONTHS.map((_, m) => {
      const k = `${y}-${String(m + 1).padStart(2, '0')}`, r = ret[k];
      if (r == null) return '<td></td>';
      const a = Math.min(Math.abs(r) / 8, 1) * 0.75 + 0.08;
      return `<td title="${MONTHS[m]} ${y}: ${fmtPct(r, 2)}" style="background:${alpha(r >= 0 ? up : dn, a)}">${r.toFixed(1)}</td>`;
    }).join('') + '</tr>';
  }
  $('heat').innerHTML = h + '</tbody>';
}

// ---------- trend signals ----------
function renderTrend() {
  const D = dailyOnly(), n = D.length, L = D[n - 1];
  const m50 = sma(D, 50), m200 = sma(D, 200);
  // last crossover
  let since = null, golden = m50[n-1] > m200[n-1];
  for (let i = n - 1; i > 200; i--) if ((m50[i] > m200[i]) !== (m50[i-1] > m200[i-1])) { since = D[i].d; break; }
  // RSI 14 (Wilder)
  let g = 0, l = 0;
  for (let i = 1; i <= 14; i++) { const ch = D[i].v - D[i-1].v; ch > 0 ? g += ch : l -= ch; }
  g /= 14; l /= 14;
  for (let i = 15; i < n; i++) { const ch = D[i].v - D[i-1].v; g = (g * 13 + Math.max(ch, 0)) / 14; l = (l * 13 + Math.max(-ch, 0)) / 14; }
  const rsi = 100 - 100 / (1 + g / (l || 1e-9));
  // volatility
  const lr = D.map((p, i) => i ? Math.log(p.v / D[i-1].v) : 0);
  const vol = D.map((p, i) => { if (i < 30) return null; const s = lr.slice(i - 29, i + 1), m = s.reduce((a, b) => a + b, 0) / 30; return Math.sqrt(s.reduce((a, b) => a + (b - m) ** 2, 0) / 29) * Math.sqrt(252) * 100; });
  const vNow = vol[n-1], v5 = vol.slice(-1260).filter(x => x != null), vAvg = v5.reduce((a, b) => a + b, 0) / v5.length;
  const vs200 = pct(m200[n-1], L.v);
  const sig = [
    ['Long-term trend', golden ? 'Uptrend' : 'Downtrend', `50-day average is ${golden ? 'above' : 'below'} the 200-day${since ? ' since ' + nice(since) : ''} (${golden ? '“golden cross”' : '“death cross”'})`, golden ? 'up' : 'down'],
    ['Price vs 200-day average', fmtPct(vs200), `200-day average: ${money(m200[n-1])}`, cls(vs200)],
    ['Momentum (RSI 14)', rsi.toFixed(0), rsi > 70 ? 'Overbought: rallies this stretched often pause' : rsi < 30 ? 'Oversold: selling this heavy often eases' : 'Neutral range (30–70)', rsi > 70 ? 'down' : rsi < 30 ? 'up' : ''],
    ['Volatility (30 days)', vNow.toFixed(1) + '%', `${vNow > vAvg ? 'Above' : 'Below'} its 5-year average of ${vAvg.toFixed(1)}%`, '']
  ];
  $('signals').innerHTML = sig.map(([a, b, c, k]) => `<div class="sig"><span>${a}</span><b class="${k}">${esc(b)}</b><span>${esc(c)}</span></div>`).join('');
  $('trendTitle').textContent = `Trend signals: ${golden ? 'the long-term trend is up' : 'the long-term trend is down'}, momentum is ${rsi > 70 ? 'stretched' : rsi < 30 ? 'washed out' : 'neutral'}`;

  const from = shift(todayStr(), 0, 10);
  let peak = 0; const dd = [];
  for (const p of D) { peak = Math.max(peak, p.v); if (p.d >= from) dd.push({ x: p.t, y: (p.v / peak - 1) * 100 }); }
  const dn = color('--down'), sl = color('--slate');
  const o1 = baseOpts(); o1.scales.y.ticks.callback = v => v + '%'; o1.plugins.tooltip.callbacks.label = c => `${c.parsed.y.toFixed(1)}% below the high`;
  mk('ddChart', { type: 'line', data: { datasets: [{ label: 'Drawdown', data: dd, borderColor: dn, backgroundColor: alpha(dn, 0.15), fill: true, borderWidth: 1.5, pointRadius: 0 }] }, options: o1 });
  const vf = shift(todayStr(), 0, 5);
  const o2 = baseOpts(); o2.scales.y.ticks.callback = v => v + '%'; o2.plugins.tooltip.callbacks.label = c => `${c.parsed.y.toFixed(1)}% annualised`;
  mk('volChart', { type: 'line', data: { datasets: [{ label: 'Volatility', data: D.map((p, i) => ({ x: p.t, y: vol[i] })).filter((p, i) => vol[i] != null && D[i].d >= vf), borderColor: sl, borderWidth: 1.5, pointRadius: 0 }] }, options: o2 });
}

// ---------- compare tool ----------
function renderCompare() {
  const d1 = $('d1').value, d2 = $('d2').value, amt = Number($('amt').value) || 0;
  const a = at(d1), b = at(d2);
  if (!a || !b) { $('cmpOut').innerHTML = `<div class="sig"><span>No data</span><b>Pick dates from ${esc(nice(series[0].d))} onward</b></div>`; return; }
  const c = pct(a.v, b.v), yrs = (b.t - a.t) / (365.25 * 864e5), cagr = yrs > 0.05 ? (Math.pow(b.v / a.v, 1 / yrs) - 1) * 100 : null;
  const grams = amt / a.v * GRAMS[S.unit];
  const card = (k, v, s, cl = '') => `<div class="sig"><span>${k}</span><b class="${cl}">${esc(v)}</b><span>${esc(s)}</span></div>`;
  $('cmpOut').innerHTML = card('Price then', money(a.v), nice(a.d)) + card('Price at end', money(b.v), nice(b.d)) +
    card('Change', fmtPct(c), cagr == null ? '' : `${fmtPct(cagr)} a year over ${yrs.toFixed(1)} years`, cls(c)) +
    card(`${money(amt)} invested`, money(amt * b.v / a.v), `would buy about ${grams.toFixed(2)} g at your purity`, cls(c));
}

// ---------- daily log ----------
function renderLog() {
  const days = Object.keys(dlog).sort().reverse();
  if (!days.length) { $('logTbl').innerHTML = '<tr><td>Nothing logged yet. Keep the server running and a row is added each day.</td></tr>'; return; }
  const f = factor();
  const rate = e => S.cur === 'USD' ? 1 : (e.fx?.[S.cur] || live?.fx?.[S.cur] || 1);
  let h = `<thead><tr><th>Date</th><th>Open</th><th>High</th><th>Low</th><th>Last</th><th>Change</th></tr></thead><tbody>`;
  days.forEach((d, i) => {
    const e = dlog[d], r = rate(e) * f, prev = dlog[days[i + 1]];
    const c = prev ? pct(prev.last * rate(prev) * f, e.last * r) : null;
    h += `<tr><td>${esc(nice(d))}</td><td>${esc(money(e.open * r))}</td><td>${esc(money(e.high * r))}</td><td>${esc(money(e.low * r))}</td><td>${esc(money(e.last * r))}</td><td class="${c == null ? '' : cls(c)}">${c == null ? '—' : fmtPct(c, 2)}</td></tr>`;
  });
  $('logTbl').innerHTML = h + '</tbody>';
}

// ---------- orchestration ----------
function renderAll() {
  if (!hist) return;
  build(); makeFmt();
  if (series.length < 30) return;
  const steps = [renderHero, renderMain, renderYears, renderAnnual, renderSeason, renderTrend, renderCompare, renderLog];
  for (const s of steps) { try { s(); } catch (e) { console.error(s.name, e); } }
}
function syncControls() {
  $('cur').value = S.cur; $('unit').value = S.unit; $('purity').value = S.purity; $('prem').value = S.prem;
  $('ma50').checked = S.ma50; $('ma200').checked = S.ma200; $('logScale').checked = S.log;
}
async function onSetting() {
  S.cur = $('cur').value; S.unit = $('unit').value; S.purity = $('purity').value; S.prem = $('prem').value;
  S.ma50 = $('ma50').checked; S.ma200 = $('ma200').checked; S.log = $('logScale').checked;
  save();
  try { await loadFx(S.cur); } catch (e) { $('headline').innerHTML = `<span class="err">Could not load ${esc(S.cur)} exchange rates: ${esc(e.message)}</span>`; return; }
  renderAll();
}

async function init() {
  const cs = await api('/api/currencies').catch(() => ['USD', 'INR']);
  $('cur').innerHTML = cs.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
  syncControls();
  ['cur', 'unit', 'purity', 'ma50', 'ma200', 'logScale'].forEach(id => $(id).addEventListener('change', onSetting));
  $('prem').addEventListener('input', onSetting);
  $('indiaPreset').addEventListener('click', () => { $('prem').value = '9.2'; if ($('cur').value === 'USD') $('cur').value = 'INR'; onSetting(); });
  $('ranges').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S.range = b.dataset.r; save(); renderMain(); });
  const td = todayStr(); $('d1').value = shift(td, 0, 1); $('d2').value = td; $('d2').max = td; $('d1').max = td;
  $('cmpForm').addEventListener('input', renderCompare);
  $('cmpForm').addEventListener('submit', e => e.preventDefault());
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', renderAll);

  try {
    [hist, live, dlog] = await Promise.all([api('/api/history'), api('/api/live').catch(() => null), api('/api/log').catch(() => ({}))]);
    await loadFx(S.cur);
  } catch (e) {
    $('headline').innerHTML = `<span class="err">Could not load gold data: ${esc(e.message)}. Is the server running and online?</span>`;
    return;
  }
  renderAll();
  // keep today's rate fresh
  setInterval(async () => {
    try { live = await api('/api/live'); dlog = await api('/api/log'); build(); makeFmt(); renderHero(); renderLog(); } catch {}
  }, 120000);
}
init();
}
