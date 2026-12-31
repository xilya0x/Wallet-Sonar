'use strict';
/* ---- one check = a compact snapshot ---- */
async function snapshot(api, item) {
  const snap = { t: Date.now(), pos: {}, chains: {}, equity: NaN };
  const venues = await runVenues(api, item.fam, item.a, true);
  snap.venues = venues.map((v) => ({ id: v.id, name: v.name, status: v.status, err: v.err }));
  venues.forEach((v) => {
    if (!v || v.status === 'error') return;
    v.positions.forEach((p) => { snap.pos[v.id + '|' + p.market + '|' + p.side] = { venue: p.venue, market: p.market, side: p.side, size: p.sizeUsd, lev: p.lev, pnl: p.pnl, liq: p.liq, mark: p.mark }; });
    if (Number.isFinite(v.account.equity)) snap.equity = (Number.isFinite(snap.equity) ? snap.equity : 0) + v.account.equity;
    if (v.id.startsWith('gmx') && v.fills[0]) snap.lastFill = Math.max(snap.lastFill || 0, v.fills[0].ts);
  });
  snap.perpOk = venues.some((v) => v && v.status !== 'error');
  if (item.fam === 'evm') {
    const keys = (item.ch && item.ch.length ? item.ch : ['eth', 'base', 'arb']).filter((k) => EVM[k]).slice(0, 4);
    await pool(keys, 2, async (ck) => {
      const [a, c] = await Promise.allSettled([api.bs(ck, '/addresses/' + item.a, 'balance'), api.bs(ck, '/addresses/' + item.a + '/counters', 'counters')]);
      const ad = ok(a), cn = ok(c);
      if (ad || cn) snap.chains[ck] = { tx: cn ? Number(cn.transactions_count) : NaN, bal: ad && ad.coin_balance != null ? units(ad.coin_balance, 18) : NaN, px: ad ? Number(ad.exchange_rate) : NaN };
    });
  }
  return snap;
}
const fmtU = (n) => (Number.isFinite(n) ? usd(n) : '—');
function diff(item, prev, cur) {
  const out = [], L = item.t || short(item.a, 6, 4), mk = (type, sev, title, body) => out.push({ addr: item.a, fam: item.fam, label: L, type, sev, title, body });
  Object.keys(cur.pos).forEach((k) => {
    const c = cur.pos[k], p = prev.pos[k];
    if (!p) mk('opened', 'info', L + ' opened ' + c.side + ' ' + c.market, c.venue + ' · ' + fmtU(c.size) + (Number.isFinite(c.lev) ? ' · ' + nf(c.lev, 1) + 'x' : ''));
    else {
      if (p.size > 0 && Math.abs(c.size - p.size) / p.size >= 0.2) mk(c.size > p.size ? 'increase' : 'decrease', 'info', L + (c.size > p.size ? ' added to ' : ' reduced ') + c.market + ' ' + c.side, c.venue + ' · ' + fmtU(p.size) + ' → ' + fmtU(c.size));
      if (Number.isFinite(c.lev) && Number.isFinite(p.lev) && p.lev > 0 && c.lev / p.lev >= 1.3) mk('lev', 'warn', L + ' raised leverage on ' + c.market, c.venue + ' · ' + nf(p.lev, 1) + 'x → ' + nf(c.lev, 1) + 'x');
    }
    if (Number.isFinite(c.liq) && c.liq > 0 && Number.isFinite(c.mark) && Math.abs(c.mark - c.liq) / c.mark < 0.08 && !(p && Number.isFinite(p.liq) && Math.abs(p.mark - p.liq) / p.mark < 0.08)) mk('liq', 'bad', L + ' is near liquidation on ' + c.market, c.venue + ' · ' + nf(Math.abs(c.mark - c.liq) / c.mark * 100, 1) + '% away');
  });
  Object.keys(prev.pos).forEach((k) => { if (!cur.pos[k]) { const p = prev.pos[k]; mk('closed', Number.isFinite(p.pnl) && p.pnl < 0 ? 'warn' : 'good', L + ' closed ' + p.side + ' ' + p.market, p.venue + ' · was ' + fmtU(p.size) + (Number.isFinite(p.pnl) ? ' · last PnL ' + fmtU(p.pnl) : '')); } });
  if (cur.lastFill && prev.lastFill && cur.lastFill > prev.lastFill) mk('trade', 'info', L + ' made a new GMX trade', 'Check the Traders tab for details.');
  Object.keys(cur.chains).forEach((ck) => {
    const c = cur.chains[ck], p = prev.chains[ck]; if (!p) return;
    if (Number.isFinite(c.tx) && Number.isFinite(p.tx) && c.tx > p.tx) mk('tx', 'info', L + ': ' + (c.tx - p.tx) + ' new transaction' + (c.tx - p.tx > 1 ? 's' : '') + ' on ' + EVM[ck].name, 'Open the scanner to see what moved.');
    const d = c.bal - p.bal, px = Number.isFinite(c.px) ? c.px : 0;
    if (Number.isFinite(d) && px && Math.abs(d) * px >= WSET.minUsd) mk('bal', d > 0 ? 'good' : 'warn', L + (d > 0 ? ' received ' : ' sent ') + fmtU(Math.abs(d) * px) + ' on ' + EVM[ck].name, nf(Math.abs(d), 4) + ' ' + EVM[ck].sym);
  });
  return out;
}
async function checkItem(item) {
  W.status[item.a] = { state: 'checking', t: Date.now() };
  if (S.mode === 'watch') renderWatch();
  const api = makeApi(null);
  try {
    const cur = await snapshot(api, item), prev = snaps[item.a];
    if (prev && prev.perpOk && cur.perpOk) diff(item, prev, cur).forEach(pushAlert);
    else if (prev) diff(item, { ...prev, pos: cur.perpOk ? prev.pos : cur.pos }, cur).filter((a) => !['opened', 'closed', 'increase', 'decrease', 'lev', 'liq'].includes(a.type)).forEach(pushAlert);
    snaps[item.a] = cur; store.set('ws-snaps', snaps);
    W.status[item.a] = { state: 'ok', t: Date.now(), snap: cur, first: !prev };
  } catch (e) { W.status[item.a] = { state: 'error', t: Date.now(), err: e.message }; }
  if (S.mode === 'watch') renderWatch();
}
let wTimer;
async function watchTick(force) {
  if (W.running || !WSET.on || !navigator.onLine) return;
  const items = store.get('ws-saved', []).filter((x) => x.w !== 0 && (x.fam === 'evm' || x.fam === 'dydx')).slice(0, 25);
  const due = items.filter((x) => force || !W.status[x.a] || Date.now() - W.status[x.a].t >= WSET.every * 1000);
  if (!due.length) return;
  W.running = true;
  try { await pool(due, 2, checkItem); } finally { W.running = false; W.last = Date.now(); if (S.mode === 'watch') renderWatch(); }
}
function startWatch() { clearInterval(wTimer); wTimer = setInterval(() => watchTick(false), 5000); watchTick(false); }

/* ================= token check: should I touch this contract? ================= */
const DS_CHAIN = { ethereum: 'eth', base: 'base', arbitrum: 'arb', optimism: 'op', polygon: 'poly', gnosis: 'gno', scroll: 'scroll', zksync: 'zksync', blast: 'blast', celo: 'celo', unichain: 'uni', bsc: 'bsc', avalanche: 'avax' };
const CHAIN_ID = { eth: 1, base: 8453, arb: 42161, op: 10, poly: 137, gno: 100, scroll: 534352, zksync: 324, blast: 81457, celo: 42220, uni: 130, bsc: 56, avax: 43114 };
const CHAIN_NAME = { bsc: 'BNB Chain', avax: 'Avalanche' };
const pct = (v) => { const n = num(v); return Number.isFinite(n) ? (n <= 1 ? n * 100 : n) : NaN; };

/* If Blockscout has no token registry hit, DexScreener still tells us when an address is a traded token (EVM or Solana mint). */
async function probeToken(api, addr) {
  const a = String(addr || '').trim();
  if (!a) return null;
  try {
    const ds = await api.jget('https://api.dexscreener.com/latest/dex/tokens/' + encodeURIComponent(a), { name: 'DexScreener token probe', quiet: true, timeout: 9000 });
    const pairs = ((ds && ds.pairs) || []).filter((p) => {
      const b = p && p.baseToken && p.baseToken.address;
      return b && String(b).toLowerCase() === a.toLowerCase();
    });
    if (!pairs.length) return null;
    pairs.sort((x, y) => ((y.liquidity && y.liquidity.usd) || 0) - ((x.liquidity && x.liquidity.usd) || 0));
    const top = pairs[0], bt = top.baseToken || {};
    return { symbol: bt.symbol || '', name: bt.name || '', chainId: top.chainId || '', pair: top, n: pairs.length };
  } catch { return null; }
}

async function checkToken(api, addr, onStep) {
  const a = addr.toLowerCase();
  onStep('Looking for trading pairs…');
  const ds = await api.jget('https://api.dexscreener.com/latest/dex/tokens/' + a, { name: 'DexScreener token pairs' }).catch(() => null);
  const pairs = ((ds && ds.pairs) || []).filter((p) => p.baseToken && p.baseToken.address.toLowerCase() === a).sort((x, y) => ((y.liquidity && y.liquidity.usd) || 0) - ((x.liquidity && x.liquidity.usd) || 0));
  const top = pairs[0] || null, ck = top ? DS_CHAIN[top.chainId] : null;
  onStep('Reading security data…');
  const gpId = ck ? CHAIN_ID[ck] : 1;
  const [gp, tk, ad] = await Promise.allSettled([
    api.jget('https://api.gopluslabs.io/api/v1/token_security/' + gpId + '?contract_addresses=' + a, { name: 'GoPlus token security' }),
    ck && EVM[ck] ? api.bs(ck, '/tokens/' + addr, 'token info') : Promise.reject(new Error('n/a')),
    ck && EVM[ck] ? api.bs(ck, '/addresses/' + addr, 'contract info') : Promise.reject(new Error('n/a'))
  ]);
  const g = gp.status === 'fulfilled' && gp.value && gp.value.result ? gp.value.result[a] : null, t = ok(tk), c = ok(ad);
  const F = [], C = [], find = (sev, title, detail) => F.push({ sev, title, detail });
  let have = 0;
  const chk = (name, status, detail, w) => { C.push({ name, status, detail }); if (w && status !== 'unknown') have += w; };
  const liq = top && top.liquidity ? num(top.liquidity.usd) : NaN, ageD = top && top.pairCreatedAt ? (Date.now() - top.pairCreatedAt) / 864e5 : NaN;
  if (!top) { chk('Trading pairs (DexScreener)', 'unknown', 'No pair found for this address on supported DEXs.', 2); find('medium', 'No DEX pair found', 'Either the address is not a traded token or the pair is on an unsupported venue.'); }
  else {
    chk('Trading pairs (DexScreener)', 'pass', pairs.length + ' pair' + (pairs.length > 1 ? 's' : '') + ', best on ' + top.dexId + ' (' + top.chainId + ').', 2);
    if (liq < 25000) find('high', 'Very thin liquidity', usd(liq) + ' in the deepest pool. Exits can be impossible.');
    else if (liq < 100000) find('medium', 'Thin liquidity', usd(liq) + ' in the deepest pool.');
    if (ageD < 1) find('high', 'Pair created less than a day ago', '');
    else if (ageD < 7) find('medium', 'Pair is under a week old', Math.floor(ageD) + ' days.');
  }
  if (!g) chk('Contract security (GoPlus)', 'unknown', 'GoPlus did not answer, so honeypot and tax checks could not run.', 3);
  else {
    chk('Contract security (GoPlus)', 'pass', 'Answered for chain ' + gpId + '.', 3);
    if (g.is_honeypot === '1') find('critical', 'Honeypot', 'Buying works but selling is blocked or trapped.');
    const sell = pct(g.sell_tax), buy = pct(g.buy_tax);
    if (sell >= 30) find('critical', 'Sell tax ' + nf(sell, 0) + '%', ''); else if (sell >= 10) find('high', 'Sell tax ' + nf(sell, 0) + '%', ''); else if (sell >= 5) find('medium', 'Sell tax ' + nf(sell, 0) + '%', '');
    if (buy >= 10) find('high', 'Buy tax ' + nf(buy, 0) + '%', '');
    if (g.cannot_sell_all === '1') find('high', 'Cannot sell the full balance', '');
    if (g.hidden_owner === '1') find('high', 'Hidden owner', 'The contract hides who controls it.');
    if (g.can_take_back_ownership === '1') find('high', 'Owner can take back ownership', '');
    if (g.is_mintable === '1') find('medium', 'Owner can mint new tokens', 'Supply can be inflated.');
    if (g.transfer_pausable === '1') find('medium', 'Transfers can be paused', '');
    if (g.is_blacklisted === '1') find('medium', 'Has a blacklist function', 'The owner can block addresses from trading.');
    if (g.is_open_source === '0') find('high', 'Source code is not verified', '');
    if (g.is_proxy === '1') find('medium', 'Upgradeable proxy', 'Logic can be replaced after you buy.');
    const own = pct(g.owner_percent), cr = pct(g.creator_percent);
    if (own >= 20 || cr >= 20) find('medium', 'Owner or creator holds ' + nf(Math.max(own || 0, cr || 0), 0) + '%', '');
    const hs = Array.isArray(g.holders) ? g.holders : [];
    const topShare = hs.filter((h) => !h.is_locked && !/^0x0{10}|dead$/i.test(h.address || '')).slice(0, 10).reduce((s, h) => s + (pct(h.percent) || 0), 0);
    if (topShare >= 70) find('high', 'Top 10 wallets hold ' + nf(topShare, 0) + '%', 'Excluding locked tokens.'); else if (topShare >= 45) find('medium', 'Top 10 wallets hold ' + nf(topShare, 0) + '%', '');
    const lps = Array.isArray(g.lp_holders) ? g.lp_holders : [];
    if (lps.length) { const locked = lps.filter((l) => l.is_locked === 1 || l.is_locked === '1').reduce((s, l) => s + (pct(l.percent) || 0), 0); if (locked < 50) find('medium', 'Only ' + nf(locked, 0) + '% of liquidity is locked', 'The pool owner can pull most of it.'); }
    if (g.honeypot_with_same_creator === '1') find('high', 'Creator made honeypots before', '');
  }
  if (c) { chk('Source code (Blockscout)', c.is_verified ? 'pass' : 'warn', c.is_verified ? 'Verified.' : 'Not verified.', 1); }
  else chk('Source code (Blockscout)', 'unknown', 'No contract record on a supported chain.', 1);
  const SEVN = { critical: 80, high: 35, medium: 15, low: 5 };
  const worst = F.reduce((x, f) => Math.max(x, SEVN[f.sev]), 0);
  let score = Math.max(0, 100 - F.reduce((x, f) => x + SEVN[f.sev], 0));
  const confLabel = have >= 5 ? 'High' : have >= 3 ? 'Medium' : 'Low';
  let cap = worst >= 80 ? 10 : worst >= 35 ? 45 : worst >= 15 ? 72 : 100;
  if (confLabel === 'Low') cap = Math.min(cap, 55); else if (confLabel === 'Medium') cap = Math.min(cap, 85);
  score = Math.min(score, cap);
  const verdict = worst >= 80 ? 'Dangerous' : worst >= 35 ? 'High risk' : worst >= 15 ? 'Elevated' : confLabel === 'Low' ? 'Unverified' : score >= 90 ? 'Looks fine' : 'Low risk';
  const level = worst >= 35 ? 'bad' : worst >= 15 ? 'warn' : confLabel === 'Low' ? 'mute' : 'good';
  return { addr, ck, chain: top ? top.chainId : '', icon: (t && t.icon_url) || (top && top.info && top.info.imageUrl) || '', name: (t && t.name) || (top && top.baseToken.name) || 'Unknown token', sym: (t && t.symbol) || (top && top.baseToken.symbol) || '', top, pairs: pairs.slice(0, 5), holders: t && t.holders_count ? Number(t.holders_count) : (g ? num(g.holder_count) : NaN), supply: g ? num(g.total_supply) : NaN, liq, ageD, F: F.sort((x, y) => SEVN[y.sev] - SEVN[x.sev]), C, score, verdict, level, conf: have, confLabel, links: ck && EVM[ck] ? [['Blockscout', EVM[ck].bs + '/token/' + addr], ['Explorer', EVM[ck].ex + '/token/' + addr]] : [] };
}

const IC = {
  pass: '<svg class="ic pass" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="10" r="8"/><path d="m6.5 10.3 2.4 2.4 4.6-5"/></svg>',
  fail: '<svg class="ic fail" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10" cy="10" r="8"/><path d="m7.3 7.3 5.4 5.4M12.7 7.3l-5.4 5.4"/></svg>',
  warn: '<svg class="ic warn" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 2.5 18 16.5H2z"/><path d="M10 8v3.5M10 14v.1"/></svg>',
  unknown: '<svg class="ic unknown" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10" cy="10" r="8"/><path d="M8 8a2 2 0 1 1 3 1.7c-.7.4-1 .8-1 1.6M10 14v.1"/></svg>',
  na: '<svg class="ic na" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10" cy="10" r="8"/><path d="M6.5 10h7"/></svg>'
};
const ARROW = {
  in: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4v8h8M4 12 12 4"/></svg>',
  out: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 12V4H4m8 0L4 12"/></svg>',
  self: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 8h10"/></svg>'
};
function bars(txs) {
  const ts = txs.map((t) => t.ts).filter(Boolean);
  if (ts.length < 2) return '<p class="muted">Not enough dated transactions to chart.</p>';
  const mn = Math.min(...ts), mx = Math.max(...ts), N = 24, span = (mx - mn) || 1, bins = Array(N).fill(0);
  ts.forEach((t) => { bins[Math.min(N - 1, Math.floor((t - mn) / span * N))]++; });
  const top = Math.max(...bins), W = 600, H = 100, bw = W / N;
  const r = bins.map((c, i) => { const h = Math.max(c ? 4 : 1, c / top * (H - 6)); return `<rect x="${(i * bw + 2).toFixed(1)}" y="${(H - h).toFixed(1)}" width="${(bw - 4).toFixed(1)}" height="${h.toFixed(1)}" rx="3"><title>${c} transaction${c === 1 ? '' : 's'}</title></rect>`; }).join('');
  return `<svg class="bars" viewBox="0 0 ${W} ${H}" role="img" aria-label="Transactions over time in the sample">${r}</svg><div class="axis"><span>${dstr(mn)}</span><span>${ts.length} transactions in sample</span><span>${dstr(mx)}</span></div>`;
}
function txUrl(m, id) { return m.fam === 'evm' ? (EVM[m.ck] ? EVM[m.ck].bs : LIGHT[m.ck].ex) + '/tx/' + id : m.fam === 'btc' ? 'https://mempool.space/tx/' + id : 'https://solscan.io/tx/' + id; }
const cpBtn = (m, a, text) => m.fam === 'alt' ? `<span class="mono">${esc(text || short(a, 8, 6))}</span>` : `<button type="button" class="lnk mono" data-act="open" data-a="${esc(a)}" data-fam="${m.fam}" title="Scan ${esc(a)}">${esc(text || short(a, 8, 6))}</button>`;
function txTable(m, sanc) {
  if (!m.txs.length) return '<p class="muted">No transactions found.</p>';
  const rows = m.txs.slice(0, 25).map((t) => {
    const listed = t.cp && sanc.sets.some((s) => s.has(key(t.cp, m.fam)));
    const dirLbl = t.dir === 'in' ? 'In' : t.dir === 'out' ? 'Out' : t.dir === 'self' ? 'Self' : '—';
    const st = t.ok === true ? '<span class="st ok">Success</span>' : t.ok === false ? '<span class="st bad">Failed</span>' : '<span class="st wait">Pending</span>';
    const sign = t.dir === 'in' ? '+' : t.dir === 'out' ? '−' : '';
    return `<tr><td class="muted">${esc(ago(t.ts))}</td><td><span class="dir ${t.dir || 'self'}">${t.dir ? ARROW[t.dir] : ''}${dirLbl}</span></td>
      <td>${t.cp ? cpBtn(m, t.cp) : '—'}${t.cpName ? ` <span class="muted">${esc(t.cpName)}</span>` : ''}${listed ? ' <span class="pill bad">sanctioned</span>' : ''}</td>
      <td class="r num v-${t.dir || 'self'}">${Number.isFinite(t.val) ? sign + nf(t.val, t.val < 1 ? 5 : 3) + ' ' + esc(m.sym) : '—'}</td>
      <td class="r num muted">${t.fee ? nf(t.fee, 6) : '—'}</td><td>${st}</td><td class="mono"><a href="${esc(txUrl(m, t.id))}" target="_blank" rel="noopener noreferrer">${esc(short(t.id, 6, 4))}</a></td></tr>`;
  }).join('');
  return `<div class="tw"><table class="hov"><thead><tr><th>When</th><th>Direction</th><th>Counterparty</th><th class="r">Value</th><th class="r">Fee (${esc(m.sym)})</th><th>Status</th><th>Hash</th></tr></thead><tbody>${rows}</tbody></table></div>${m.txs.length > 25 ? `<div class="more">Showing 25 of ${m.txs.length} loaded.</div>` : ''}`;
}
function flowSvg(m) {
  const agg = (dir) => {
    const mp = new Map();
    m.txs.forEach((t) => { if (t.dir !== dir || !(t.val > 0) || !t.cp) return; const e = mp.get(t.cp) || { a: t.cp, v: 0, name: t.cpName || '' }; e.v += t.val; if (!e.name && t.cpName) e.name = t.cpName; mp.set(t.cp, e); });
    const all = [...mp.values()].sort((x, y) => y.v - x.v);
    const top = all.slice(0, 5), rest = all.slice(5);
    if (rest.length) top.push({ a: '', v: rest.reduce((s, x) => s + x.v, 0), name: rest.length + ' others' });
    return top;
  };
  const L = agg('in'), Rt = agg('out');
  const tin = L.reduce((s, x) => s + x.v, 0), tout = Rt.reduce((s, x) => s + x.v, 0);
  if (!tin && !tout) return '<p class="muted">No value moved in the loaded sample.</p>';
  const W = 560, rows = Math.max(L.length, Rt.length), H = Math.max(150, rows * 38 + 20), pad = 10, scale = (H - 2 * pad - Math.max(L.length, Rt.length) * 6) / Math.max(tin, tout);
  const lx = 130, cx = 276, rx = 422, bw = 8;
  const layout = (list, total) => { let y = pad + ((H - 2 * pad) - (list.reduce((s, x) => s + Math.max(3, x.v * scale), 0) + (list.length - 1) * 6)) / 2; return list.map((x) => { const h = Math.max(3, x.v * scale); const o = { ...x, y, h }; y += h + 6; return o; }); };
  const Ln = layout(L, tin), Rn = layout(Rt, tout);
  const ch = Math.max(tin, tout) * scale, cy0 = (H - ch) / 2;
  let ly = cy0, ry = cy0, paths = '', nodes = '';
  const link = (x1, y1a, y1b, x2, y2a, y2b, cls) => { const xm = (x1 + x2) / 2; return `<path class="fl ${cls}" d="M${x1} ${y1a}C${xm} ${y1a} ${xm} ${y2a} ${x2} ${y2a}L${x2} ${y2b}C${xm} ${y2b} ${xm} ${y1b} ${x1} ${y1b}Z"/>`; };
  const label = (x, y, anchor, n, v) => `<text class="fl-t" x="${x}" y="${y + 4}" text-anchor="${anchor}">${esc(n.name || (n.a ? short(n.a, 6, 4) : 'others'))}</text><text class="fl-v" x="${x}" y="${y + 18}" text-anchor="${anchor}">${esc(nf(v, 3) + ' ' + m.sym)}</text>`;
  Ln.forEach((n) => { const h = n.v * scale; paths += link(lx + bw, n.y, n.y + n.h, cx, ly, ly + Math.max(3, h), 'in'); nodes += `<rect class="fl-n in" x="${lx}" y="${n.y}" width="${bw}" height="${n.h}" rx="2"><title>${esc(n.a || n.name)}</title></rect>` + label(lx - 8, n.y + n.h / 2 - 8, 'end', n, n.v); ly += Math.max(3, h); });
  Rn.forEach((n) => { const h = n.v * scale; paths += link(cx + bw, ry, ry + Math.max(3, h), rx, n.y, n.y + n.h, 'out'); nodes += `<rect class="fl-n out" x="${rx}" y="${n.y}" width="${bw}" height="${n.h}" rx="2"><title>${esc(n.a || n.name)}</title></rect>` + label(rx + bw + 8, n.y + n.h / 2 - 8, 'start', n, n.v); ry += Math.max(3, h); });
  nodes += `<rect class="fl-n me" x="${cx}" y="${cy0}" width="${bw}" height="${Math.max(ch, 4)}" rx="2"/><text class="fl-t" x="${cx + bw / 2}" y="${cy0 - 6}" text-anchor="middle">This wallet</text>`;
  return `<div class="flow"><svg viewBox="0 0 ${W} ${H + 14}" role="img" aria-label="Money flow in the loaded sample: ${nf(tin, 3)} ${m.sym} in, ${nf(tout, 3)} ${m.sym} out"><g transform="translate(0 14)">${paths}${nodes}</g></svg></div><div class="axis"><span>In ${nf(tin, 3)} ${esc(m.sym)}</span><span>Out ${nf(tout, 3)} ${esc(m.sym)}</span></div>`;
}
function holdings(m) {
  const extra = (m.extra || []).length ? `<div class="kv">${m.extra.map((r) => `<div><span>${esc(r[0])}</span><span class="num">${esc(r[1])}</span></div>`).join('')}</div>` : '';
  if (!m.tokens.length) return extra || `<p class="muted">${m.fam === 'btc' ? 'Bitcoin addresses hold only BTC.' : 'No token balances found.'}</p>`;
  const spam = m.tokens.filter((t) => t.spam), rest = m.tokens.filter((t) => !t.spam), priced = rest.filter((t) => t.usd > 0), unp = rest.filter((t) => !(t.usd > 0));
  const cell = (t, px) => `<div class="tk">${tokLogo(t, px)}<div class="tkn"><b>${esc(String(t.name).slice(0, 40))}</b>${t.sym ? `<span class="muted">${esc(String(t.sym).slice(0, 16))}</span>` : ''}</div></div>`;
  const row = (t) => `<tr><td>${cell(t, 28)}</td><td class="r num">${nf(t.amt, t.amt < 1 ? 4 : 2)}</td><td class="r num">${t.usd > 0 ? usd(t.usd) : '—'}</td></tr>`;
  const tbl = (l) => `<div class="tw"><table class="hov"><thead><tr><th>Token</th><th class="r">Amount</th><th class="r">Value</th></tr></thead><tbody>${l.slice(0, 20).map(row).join('')}</tbody></table></div>${l.length > 20 ? `<div class="more">and ${l.length - 20} more.</div>` : ''}`;
  const srow = (t) => `<tr><td>${cell(t, 24)}</td><td class="why">${esc(t.why.join(' · ') || 'Several weak signals')}</td></tr>`;
  const stot = priced.reduce((a, t) => a + t.usd, 0);
  return `<div class="hsum"><span><b class="num">${priced.length}</b> priced${stot > 0 ? ' · ' + usd(stot) : ''}</span><span><b class="num">${unp.length}</b> unpriced</span><span class="${spam.length ? 'warn' : ''}"><b class="num">${spam.length}</b> airdrops hidden</span></div>`
    + (priced.length ? tbl(priced) : '<p class="muted">No tokens with a market price.</p>')
    + (unp.length ? fold('hold-unp', 'Unpriced tokens', tbl(unp), false, unp.length) : '')
    + (spam.length ? fold('hold-spam', 'Airdrops and spam, hidden', `<p class="fine">Strangers sent or minted these. They are left out of the totals and never load a picture. Do not approve, claim or swap them.</p><div class="tw"><table class="hov"><thead><tr><th>Token</th><th>Why it was hidden</th></tr></thead><tbody>${spam.slice(0, 60).map(srow).join('')}</tbody></table></div>${spam.length > 60 ? `<div class="more">and ${spam.length - 60} more.</div>` : ''}`, false, spam.length) : '')
    + (m.tokenNote ? `<p class="fine">${esc(m.tokenNote)}</p>` : '') + (extra ? `<div class="gap">${extra}</div>` : '');
}
function fold(id, title, body, openDefault, count) {
  const o = S.open[id] !== undefined ? S.open[id] : openDefault;
  return `<details class="fold" data-fold="${id}" ${o ? 'open' : ''}><summary><span>${esc(title)}</span>${count != null ? `<span class="n">${count}</span>` : ''}</summary><div class="fold-b">${body}</div></details>`;
}
const pillT = (type, sub, likely) => { const l = likely ? 'Likely exchange' : (type === 'defi' || type === 'hub') && sub && SUB_LABEL[sub] ? SUB_LABEL[sub] : CAT[type] || type; const sc = !likely && (type === 'defi' || type === 'hub') && sub && SUB_LABEL[sub] ? ' sub-' + sub.replace(/\s/g, '') : ''; return `<span class="pill cat-${type}${sc}${likely ? ' likely' : ''}">${esc(l)}</span>`; };
/* "how was this identified", so a name is never shown without its evidence */
function howHtml(e) {
  if (!e || !e.conf) return '';
  const ch = e.where ? (CHAIN_DIR.find((c) => c[0] === e.where) || [])[1] : '';
  const t = e.conf === 'list' ? (e.src || HOW_TEXT.list) : e.conf === 'elsewhere' ? HOW_TEXT.elsewhere + (ch ? ' (listed on ' + ch + ')' : '') : HOW_TEXT[e.conf] || '';
  return `<div class="how"><span class="hw ${esc(e.conf)}">${esc(t)}</span>${e.unverified ? '<span class="hw u">unverified entry</span>' : ''}</div>`;
}

function fundingHtml(m) {
  const f = m.x && m.x.funding;
  if (!f) return '<p class="muted"><i class="ld"></i>Tracing funding origin…</p>';
  if (f.status === 'unavailable') return `<p class="muted">${esc(f.reason || 'The trace could not run.')} The Details tab shows which sources failed.</p>`;
  const hops = f.hops.slice().reverse();
  const nodeHtml = (h, i) => {
    const e = h.entity || { type: 'wallet' }, me = h.depth === 0, org = i === 0 && hops.length > 1;
    const cls = ['sanctioned', 'scam', 'mixer'].includes(e.type) ? ' bad' : '';
    const chainP = h.ck && h.ck !== m.ck && EVM[h.ck] ? ` <span class="pill chain">${icon('chain', h.ck, EVM[h.ck].name, 14)}${esc(EVM[h.ck].name)}</span>` : '';
    const br = h.bridge, brLine = br ? (br.found ? `<div class="brl ok">${icon('brand', br.name, br.name, 16)}<span>Bridge identified: <b>${esc(br.name)}</b> · from ${esc(br.srcName)}${br.farAddr ? ' · sender ' + esc(short(br.farAddr, 8, 6)) : ''}${br.note ? '. ' + esc(br.note) : ''}</span></div>` : `<div class="brl"><span>This looks like a bridge or relayer, and its other side could not be found. The sender probably paid it on another chain, and no public tracker links that payment to this transfer.</span><details class="mini"><summary>${br.tried.length} trackers asked</summary><span class="muted">${esc(br.tried.map((t) => t.name).join(', '))}</span></details></div>`) : '';
    const soft = e.softFlag ? `<div class="muted">Also on ${esc(e.softFlag.src)}, but it behaves like a busy service${Number.isFinite(e.txCount) ? ' (' + esc(nf(e.txCount, 0)) + ' tx)' : ''}, so this is a note and not a flag.</div>` : '';
    return `<li class="node${me ? ' me' : ''}${org ? ' org' : ''}${cls}">${me ? identicon(h.addr, 36) : entIcon(h.addr, e.name || e.label, 36)}<div class="nb"><div class="na">${me ? `<span class="mono">${esc(short(h.addr, 10, 8))}</span> <span class="pill acc">This wallet</span>` : cpBtn(m, h.addr, short(h.addr, 10, 8))} ${me ? '' : pillT(e.type, e.sub, e.likely)}${chainP}${org ? ' <span class="pill acc">Origin</span>' : ''}</div>${e.label ? `<div class="enm">${esc(e.label)}</div>` : ''}${me ? '' : howHtml(e)}${e.hint ? `<div class="muted">${esc(e.hint)}</div>` : ''}${soft}${brLine}</div></li>`;
  };
  const edgeHtml = (h) => {
    const x = h.fundedBy; if (!x) return '';
    if (x.crossing) {
      const link = x.tx && x.srcCk && EVM[x.srcCk] ? ` · <a href="${esc(EVM[x.srcCk].bs + '/tx/' + x.tx)}" target="_blank" rel="noopener noreferrer">${esc(short(x.tx, 6, 4))}</a>` : x.tx ? ' · ' + esc(short(x.tx, 6, 4)) : '';
      return `<li class="edge"><span class="ar">↓</span><span class="num">bridged from ${esc(x.srcName || 'another chain')}</span><span class="muted">via ${esc(x.bridge)}${link}</span></li>`;
    }
    if (m.alt) return `<li class="edge"><span class="ar">↓</span><span class="num">${Number.isFinite(x.value) ? esc(nf(x.value, 4)) + ' ' + esc(x.asset) : 'first incoming transfer'}</span><span class="muted">${esc(x.ts ? dstr(x.ts) : '')}${x.ts ? ' · first incoming transfer' : ''}</span></li>`;
    if (m.fam === 'sol') return `<li class="edge"><span class="ar">↓</span><span class="num">${esc(nf(x.value, 4))} SOL</span><span class="muted">${esc(x.ts ? dstr(x.ts) : '')} · first incoming transfer · <a href="https://solscan.io/tx/${esc(x.tx)}" target="_blank" rel="noopener noreferrer">${esc(short(x.tx, 6, 4))}</a></span></li>`;
    const C = EVM[x.ck || m.ck] || EVM[m.ck] || LIGHT[m.ck];
    return `<li class="edge"><span class="ar">↓</span><span class="num">${esc(nf(x.value, 4))} ${esc(x.asset)}</span><span class="muted">${esc(dstr(x.ts))} · first incoming transfer${x.tx ? ` · <a href="${esc((C.bs || C.ex) + '/tx/' + x.tx)}" target="_blank" rel="noopener noreferrer">${esc(short(x.tx, 6, 4))}</a>` : ''}</span></li>`;
  };
  const othHtml = (h) => {
    const x = h.fundedBy, o = x && x.others; if (!o || !o.length) return '';
    const big = o[0].total >= 5 * (Number.isFinite(x.value) ? x.value : 0) && o[0].total > 0;
    const one = (z) => `${z.name ? `<b>${esc(z.name)}</b> ` : ''}<span class="mono">${esc(short(z.from, 6, 4))}</span> ${esc(nf(z.total, 3))} ${esc(x.asset || '')} <span class="muted">(${z.n} tx)</span>`;
    return `<li class="edge oth"><span class="muted">${big ? 'A larger early sender exists: ' : 'Other early senders: '}</span><span>${o.map(one).join(' · ')}</span></li>`;
  };
  let list = '';
  hops.forEach((h, i) => { list += nodeHtml(h, i); if (i < hops.length - 1) list += edgeHtml(hops[i + 1]) + othHtml(hops[i + 1]); });
  const org = f.hops[f.hops.length - 1];
  const oe = org.entity || {}, STOP = { cex: 'Stopped at ' + entPhrase(oe) + '. An exchange holds many customers\' funds in shared wallets, so the trail ends at the custodian. Only the exchange knows who made the withdrawal.', 'cex-likely': 'Stopped at an address that behaves like an exchange hot wallet. That is a pattern, not a label, so treat it as a probable custodian where the trail ends.', mm: 'Stopped at a market maker. It moves funds for many clients, so it is not necessarily the end user.', defi: 'Stopped at ' + entPhrase(oe) + '.', contract: 'Stopped at a contract.', mixer: 'Stopped at a mixer or privacy protocol.', sanctioned: 'Stopped at a sanctioned address.', scam: 'Stopped at an address flagged as a scam.', hub: 'Stopped at a high-volume service address (exchange, relayer or solver). What is behind it is not visible from here.', bridge: 'Stopped at ' + entPhrase(oe) + '.', 'bridge-unresolved': 'Stopped at a bridge. None of the public bridge indexers could identify who sent the funds, so the origin is hidden, not cleared.', 'bridge-chain': 'The bridge and source chain are known, but the sending address could not be read.', 'bridge-far': 'The funds came from a chain this app cannot read without a key.', depth: 'Stopped at the depth limit.', deep: 'This address has thousands of transactions, too many to page back to its first funder through public nodes. What is behind it is not visible from here.', cycle: 'Stopped because the trace looped back.', 'no-incoming': f.hops.length > 1 ? 'No earlier incoming transfers were found for the origin.' : 'No incoming native transfers were found for this wallet.', error: f.reason || 'A lookup failed.', 'alt-one': 'The trace follows one hop on this network. The sender may itself have been funded by someone else.', 'nohist-alt': 'This network\'s public node does not expose incoming transfers in a form that can be read here, so the first funder could not be traced.', 'nohist-sol': 'The public Solana nodes returned no transaction history for this wallet (most of them keep only recent data), so its first funder cannot be traced from here. Solscan shows it.', window: 'This is the earliest incoming token transfer inside the scanned window only. The trail stops here because older data cannot be read without an indexer.', nohist: 'No history source answers for this chain without a key, and no token transfer was found in the scanned window, so the trace could not start.' };
  const summary = f.hops.length > 1 ? `Funded by ${cpBtn(m, org.addr, short(org.addr, 8, 6))} ${pillT(org.entity.type, org.entity.sub, org.entity.likely)}${org.entity.label && !org.entity.likely ? ' ' + esc(org.entity.label) : ''} through ${f.hops.length - 1} hop${f.hops.length > 2 ? 's' : ''}${new Set(f.hops.map((h) => h.ck).filter(Boolean)).size > 1 ? ' across ' + new Set(f.hops.map((h) => h.ck).filter(Boolean)).size + ' chains' : ''}.` : 'No funding source could be identified.';
  return `<p class="lead">${summary}</p><ol class="chain">${list}</ol>
    <p class="fine">${esc(STOP[f.stop] || '')}${f.partial ? ' Based on a limited sample of the history, so an earlier funder may exist.' : ''}${f.status === 'loading' ? ' Tracing…' : ''}</p>
    ${f.stop === 'depth' && f.status !== 'loading' ? '<button type="button" class="act" data-act="funding-more">Trace 10 more hops</button>' : ''}
    <p class="fine">The first incoming transfer is not always the true source. Intermediate wallets can belong to services, and an exchange label means the trail ends at a custodian.</p>`;
}
function approvalsHtml(m) {
  const ap = m.x && m.x.approvals;
  if (!ap) return '<p class="muted"><i class="ld"></i>Reading approvals…</p>';
  if (ap.status === 'unavailable') return `<p class="muted">${esc(ap.reason)} The Details tab shows which sources failed.</p>`;
  const s = ap.summary, C = EVM[m.ck] || LIGHT[m.ck];
  const amt = (x) => x.nftAll ? 'All NFTs' : x.unlimited ? 'Unlimited' : x.veryHigh ? 'Very high' : nf(units(x.amountRaw, x.dec), 4) + (x.sym ? ' ' + x.sym : '');
  const rows = ap.items.map((x) => `<tr><td>${esc(x.tokenName || short(x.token, 6, 4))} ${x.sym ? `<span class="muted">${esc(x.sym)}</span>` : ''}</td>
    <td><span class="ent">${entIcon(x.spender.addr, x.spender.label, 22)}${cpBtn(m, x.spender.addr)}</span> ${x.spender.type && x.spender.type !== 'wallet' && x.spender.type !== 'contract' ? pillT(x.spender.type, x.spender.sub, x.spender.likely) : ''}${x.spender.label ? ` <span class="muted">${esc(x.spender.label)}</span>` : (x.spender.known ? (x.spender.isContract ? (x.spender.verified ? ' <span class="muted">verified contract</span>' : ' <span class="muted">unverified contract</span>') : ' <span class="muted">not a contract</span>') : '')}</td>
    <td class="r num">${esc(amt(x))}${x.checked ? '' : ' <span class="muted" title="Not re-checked on chain">*</span>'}</td><td class="muted">${esc(ago(x.ts))}</td><td><span class="pill rk-${x.risk}">${x.risk}</span></td></tr>`).join('');
  return `<div class="appsum"><span class="pill ${s.cls}">Approval risk: ${esc(s.level)}</span><span class="muted">${s.total} active · ${s.unlimited} unlimited · ${s.high} high · ${s.medium} medium</span><a href="https://revoke.cash/address/${esc(m.addr)}?chainId=${C.id}" target="_blank" rel="noopener noreferrer">Manage on revoke.cash ↗</a></div>
    ${ap.items.length ? `<div class="tw"><table class="hov"><thead><tr><th>Token</th><th>Spender</th><th class="r">Allowance</th><th>Set</th><th>Risk</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="muted">No active approvals found for this wallet on ' + esc(m.chain) + '.</p>'}
    ${ap.reason ? `<p class="fine">${esc(ap.reason)}</p>` : ''}
    <p class="fine">Risk comes from public labels, source verification and sanctions lists. A spender without a flag is not proven safe. * means the allowance could not be re-read on chain and is taken from the last logged approval.</p>`;
}
/* The category bar. DeFi is split by what the platform does (DEX, aggregator, perp, lending…) so the mix is readable at a glance. */
function cpBar(c) {
  const order = ['sanctioned', 'scam', 'mixer', 'cex', 'bridge', 'hub', 'defi', 'contract', 'wallet', 'unknown'], g = new Map();
  c.items.forEach((x) => {
    const sub = (x.type === 'defi' || x.type === 'hub') && x.sub && SUB_LABEL[x.sub] ? x.sub : '', k = x.type + ':' + sub, e = g.get(k) || { t: x.type, sub, label: sub ? SUB_LABEL[sub] : CAT[x.type] || x.type, n: 0 };
    e.n += x.n; g.set(k, e);
  });
  const arr = [...g.values()].sort((a, b) => order.indexOf(a.t) - order.indexOf(b.t) || b.n - a.n), tot = arr.reduce((a, e) => a + e.n, 0) || 1, cls = (e) => 'cat-' + e.t + (e.sub ? ' sub-' + e.sub.replace(/\s/g, '') : '');
  return {
    segs: arr.map((e) => `<span class="sg ${cls(e)}" style="flex:${e.n}" title="${esc(e.label)}: ${e.n} tx"></span>`).join(''),
    legend: arr.map((e) => `<span class="lg"><i class="sw ${cls(e)}"></i>${esc(e.label)} <b class="num">${Math.round(e.n / tot * 100)}%</b></span>`).join('')
  };
}
function cpsHtml(m, sanc) {
  const c = m.x && m.x.cps;
  if (!c) return '<p class="muted"><i class="ld"></i>Classifying counterparties…</p>';
  if (!c.items.length) return '<p class="muted">No counterparties in the loaded sample.</p>';
  const { segs, legend } = cpBar(c);
  const rows = c.items.map((x) => `<tr><td><span class="ent">${entIcon(x.a, x.label, 22)}${cpBtn(m, x.a)}</span>${x.label ? ` <span class="muted">${esc(x.label)}</span>` : ''}${howHtml(x)}${x.hint ? `<div class="muted">${esc(x.hint)}</div>` : ''}</td><td>${pillT(x.type, x.sub, x.likely)}</td><td class="r num">${x.n} tx</td><td class="r num">${x.val > 0 ? nf(x.val, 3) + ' ' + esc(m.sym) : '—'}</td></tr>`).join('');
  const rel = relatedOf(m);
  const relHtml = rel.length ? `<ul class="rel">${rel.map((r) => `<li>${identicon(r.a, 26)}<div>${cpBtn(m, r.a)}<div class="muted">${esc(r.reasons.join(' · '))}</div></div></li>`).join('')}</ul>` : '<p class="muted">No related addresses stand out in this sample.</p>';
  return `<div class="stack"><div><h3>Who this wallet deals with (top ${c.items.length} by transactions)</h3><div class="sbar">${segs}</div><div class="legend">${legend}</div></div>
    <div>${fold('cp-rel', 'Related addresses', relHtml, true, rel.length)}</div>
    <div>${fold('cp-list', 'Counterparties', `<div class="tw"><table class="hov"><thead><tr><th>Address</th><th>Category</th><th class="r">Activity</th><th class="r">Volume</th></tr></thead><tbody>${rows}</tbody></table></div>`, true, c.items.length)}</div>
    <p class="fine">Categories come from public labels and name patterns. Unlabeled addresses show as Wallet or Unknown, not as safe.</p></div>`;
}
function tabsFor(m) {
  const t = [['overview', 'Overview']];
  if (m.fam === 'evm' || m.fam === 'sol') t.push(['funding', 'Funding']);
  if (m.fam === 'evm') t.push(['approvals', 'Approvals']);
  t.push(['activity', 'Activity'], ['counterparties', 'Counterparties'], ['holdings', 'Holdings'], ['details', 'Details']);
  return t;
}


/* The call log is shared by every chain of one scan. Each chain's Details shows its own calls plus the shared ones (sanction lists, prices, names). */
let CALL_RE = null;
function chainOfCall(name) {
  name = String(name || '');
  if (!CALL_RE) CALL_RE = [...Object.entries(EVM), ...Object.entries(LIGHT)].sort((a, b) => b[1].name.length - a[1].name.length).map(([k, c]) => [k, new RegExp('\\b' + c.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b'), c.id]);
  if (/binplorer/i.test(name)) return 'bsc';
  const id = /\(chain (\d+)\)/.exec(name); if (id) { const hit = CALL_RE.find((x) => x[2] === Number(id[1])); if (hit) return hit[0]; }
  const m = CALL_RE.find((x) => x[1].test(name)); return m ? m[0] : '';
}
function logFor(k) { const all = S.log || [], mine = all.filter((s) => { const c = chainOfCall(s.name); return !c || c === k; }); return { mine, hidden: all.length - mine.length }; }
function srcFold(k) {
  const { mine, hidden } = logFor(k), okN = mine.filter((s) => s.ok).length;
  return fold('src', 'Data sources for this chain', `<ul class="src">${mine.map((s) => `<li><span>${esc(s.name)}</span><span class="${s.ok ? 'ok-t' : 'bad-t'}">${s.ok ? s.ms + ' ms' : esc(s.err)}</span></li>`).join('')}</ul>${hidden ? `<p class="fine">${hidden} calls made for other chains are not listed here.</p>` : ''}`, false, `${okN} ok · ${mine.length - okN} failed`);
}

/* ================= state ================= */
const S = { mode: 'scan', scanId: 0, ctx: null, model: null, view: null, tab: 'overview', log: [], api: null, open: {}, io: null, still: false };
const T = { id: 0, addr: '', fam: '', venues: [], tab: 'positions', dex: null, sweep: null, log: [], vf: 'all', done: false, started: 0 };
const K = { id: 0, m: null };
const L = { addr: '', fam: '', isToken: false, userFacet: false, name: '', nextName: '' };
const NAVS = [
  ['scan', 'Lookup', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>'],
  ['watch', 'Watchlist', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>'],
  ['settings', 'Settings', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>']
];
/* ---- small helpers ---- */
function fmtCU(f, v) { return f === 'usd' ? usd(v) : f === 'pct' ? nf(v, 1) + '%' : f === 'x' ? nf(v, 1) + 'x' : f === 'int' ? nf(v, 0) : nf(v, 2); }
const cu = (v, f) => (Number.isFinite(v) ? `<span class="cu" data-v="${v}" data-f="${f}">${esc(fmtCU(f, v))}</span>` : '—');
const enter = (el) => { if (el) { el.classList.remove('enter'); void el.offsetWidth; el.classList.add('enter'); } };
const reduce = () => matchMedia('(prefers-reduced-motion:reduce)').matches || store.get('ws-motion', true) === false;
function runCounters(root) {
  (root || document).querySelectorAll('.cu:not([data-ran])').forEach((el) => {
    el.dataset.ran = 1; const v = Number(el.dataset.v), f = el.dataset.f;
    if (!Number.isFinite(v) || reduce()) return;
    const t0 = performance.now(), D = 800;
    const step = (t) => { const p = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - p, 3); el.textContent = fmtCU(f, v * e); if (p < 1) requestAnimationFrame(step); else el.textContent = fmtCU(f, v); };
    requestAnimationFrame(step);
  });
}
/* earlier versions could save the raw address as the wallet's name; treat that as no name */
const getSaved = () => store.get('ws-saved', []).map((x) => (x && x.t && looksAddr(x.t) ? { ...x, t: '' } : x));
const isSaved = (a) => getSaved().some((x) => x.a.toLowerCase() === a.toLowerCase());
const radar = '<div class="radar" aria-hidden="true"><i></i><i></i><i></i><b></b></div>';
const sevName = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', info: 'Note' };
const plusU = (n) => (Number.isFinite(n) ? (n > 0 ? '+' : n < 0 ? '−' : '') + usd(Math.abs(n)) : '—');
const pnlCls = (n) => (n > 0 ? 'up' : n < 0 ? 'dn' : '');
const fmtAgo = (ms) => ago(ms);

/* ================= scan view ================= */
function ring(sc, level, pending, still) {
  const r = 52, c = 2 * Math.PI * r, has = sc !== null;
  return `<svg viewBox="0 0 120 120" class="ring ${level}${pending ? ' pend' : ''}${still ? ' still' : ''}" style="--c:${c.toFixed(1)}" role="img" aria-label="${has ? 'Clean score ' + sc + ' out of 100' : 'No score'}"><circle cx="60" cy="60" r="${r}" class="ring-bg"/><circle cx="60" cy="60" r="${r}" class="ring-fg" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(has ? c * (1 - sc / 100) : c).toFixed(1)}" transform="rotate(-90 60 60)"/><text x="60" y="69" class="ring-n">${has ? sc : '—'}</text></svg>`;
}
function groupsHtml(g) {
  return `<div class="gbars">${g.map((x) => `<div class="gb ${x.value === null ? 'na' : x.bad ? 'bad' : x.value < 75 ? 'warn' : 'good'}"><span class="gl">${esc(x.label)}</span><span class="gt"><i style="width:${x.value === null ? 0 : x.value}%"></i></span><span class="gv num">${x.value === null ? '?' : x.value}</span></div>`).join('')}</div>`;
}
function scoreHtml() {
  const { model: m, view: v } = S, sc = v.sc, ap = m.x && m.x.approvals;
  let apLine = '';
  if (m.fam === 'evm') apLine = !ap ? '<div class="sub">Approvals <i class="ld"></i></div>' : ap.status === 'unavailable' ? '<div class="sub">Approvals unavailable</div>' : `<div class="sub">Approval risk <b class="lvl ${ap.summary.cls}">${esc(ap.summary.level)}</b></div>`;
  return `${ring(sc.score, sc.level, sc.pending, S.still)}<div class="sbody"><div class="verdict">${esc(sc.verdict)}</div><div class="sub">Clean score</div><div class="conf ${sc.confLabel.toLowerCase()}" title="How many independent sources answered. Without enough evidence a wallet cannot be called clean.">${sc.confLabel} confidence<span class="evid"><i style="width:${Math.min(100, sc.conf * 10)}%"></i></span></div>${sc.pending ? '<div class="sub"><i class="ld"></i>refining</div>' : ''}${apLine}</div>`;
}
function checksHtml(v) {
  const G = [...GROUPS, ['approvals', 'Approvals']];
  return G.map(([g, l]) => { const cs = v.checks.filter((c) => c.group === g); return cs.length ? `<div class="cg"><h4>${esc(l)}</h4><ul class="checks">${cs.map((c) => `<li>${IC[c.status] || IC.unknown}<div><b>${esc(c.name)}</b><div class="d">${esc(c.detail)}</div></div></li>`).join('')}</ul></div>` : ''; }).join('');
}
function coverageNote(m, sc) {
  const L = S.ctx.light || {}, extra = Object.keys(L).filter((k) => L[k] && L[k].tx > 0).map((k) => LIGHT[k].name + ' (' + L[k].tx + ' tx)');
  const bits = [];
  if (sc.confLabel === 'Low') bits.push('Too few independent sources answered, so this address cannot be called clean. A flag-free result here means "nothing found", not "safe".');
  if (extra.length) bits.push('Activity also exists on ' + extra.join(' and ') + ', where only balance and transaction count can be read without a key. That activity is not scored.');
  if (m.fam !== 'evm') bits.push('There is no keyless public label or scam-list source for ' + m.chain + ', so only sanctions and behaviour can be checked.');
  bits.push('Scores are heuristics from public data. They never prove innocence or guilt.');
  return bits.map((b) => `<p class="fine">${esc(b)}</p>`).join('');
}
function panelHtml() {
  const { model: m, view: v, ctx } = S, sanc = ctx.sanc, sc = v.sc;
  if (S.tab === 'overview') {
    const F = sc.findings;
    return `<div class="stack"><div><h3>Risk profile</h3>${groupsHtml(sc.groups)}</div>
      <div>${F.length ? `<h3>What we found</h3><ul class="finds">${F.map((f) => `<li class="sev-${f.sev}"><span class="sv">${sevName[f.sev]}</span><div><b>${esc(f.title)}</b>${f.detail ? `<div class="d">${esc(f.detail)}</div>` : ''}</div></li>`).join('')}</ul>` : `<div class="allgood"><b>${sc.pending ? 'No red flags so far' : 'No red flags found'}</b><span>${sc.confLabel === 'Low' ? 'But the evidence is thin. See the note below.' : 'Across ' + v.checks.filter((c) => ['pass', 'fail', 'warn'].includes(c.status)).length + ' checks that answered.'}</span></div>`}</div>
      ${fold('chk', 'All checks', checksHtml(v), false, v.checks.length)}
      <div>${coverageNote(m, sc)}</div></div>`;
  }
  if (S.tab === 'funding') return `<div><h3>Funded by</h3>${fundingHtml(m)}</div>`;
  if (S.tab === 'approvals') return `<div><h3>Token approvals</h3>${approvalsHtml(m)}</div>`;
  if (S.tab === 'activity') return `<div class="stack"><div><h3>Money flow in the loaded sample</h3>${flowSvg(m)}</div>${fold('act-chart', 'Activity over time', bars(m.txs), false)}<div><h3>Recent transactions</h3>${txTable(m, sanc)}</div></div>`;
  if (S.tab === 'counterparties') return cpsHtml(m, sanc);
  if (S.tab === 'holdings') return `<div><h3>${m.fam === 'btc' ? 'Totals' : 'Token holdings'}</h3>${holdings(m)}</div>`;
  const n = m.net;
  const netHtml = n ? `<div class="lv-row"><span class="dot ${n.level}"></span>${esc(n.title)} is ${esc(n.level || 'unknown')}</div><div class="kv">${n.rows.map((r) => `<div><span>${esc(r[0])}</span><span class="num">${esc(r[1])}</span></div>`).join('')}</div>` : '<p class="muted">Network data is unavailable right now.</p>';
  const hi = m.histInfo ? `<div><h3>History check</h3><div class="kv"><div><span>Nodes asked</span><span class="num">${m.histInfo.polled}</span></div><div><span>Nodes that answered</span><span class="num">${m.histInfo.answered}</span></div><div><span>Nodes with history</span><span class="num">${m.histInfo.withData}</span></div><div><span>SolanaFM fallback</span><span class="num">${esc(m.histInfo.fm || 'not needed')}</span></div></div></div>` : '';
  return `<div class="stack"><div><h3>Network conditions</h3>${netHtml}</div>${hi}${srcFold(m.ck)}</div>`;
}
function tabsHtml() {
  const m = S.model, x = m.x || {};
  const cnt = { funding: x.funding && x.funding.hops ? Math.max(0, x.funding.hops.length - 1) : null, approvals: x.approvals && x.approvals.items ? x.approvals.items.length : null, activity: m.txs.length, counterparties: x.cps ? x.cps.items.length : null, holdings: m.tokens.length };
  const loading = { funding: m.fam === 'evm' && !x.funding, approvals: m.fam === 'evm' && !x.approvals, counterparties: !x.cps };
  return tabsFor(m).map(([k, l]) => `<button type="button" role="tab" id="tab-${k}" aria-selected="${k === S.tab}" aria-controls="panel" tabindex="${k === S.tab ? 0 : -1}" data-act="tab" data-tab="${k}">${l}${loading[k] ? '<i class="ld"></i>' : (cnt[k] ? `<span class="n">${cnt[k]}</span>` : '')}</button>`).join('');
}
function renderPanel() { if (S.lite) return; $('#panel').innerHTML = panelHtml(); $('#panel').setAttribute('aria-labelledby', 'tab-' + S.tab); $('#tabs').innerHTML = tabsHtml(); }
function stickyHtml(addr, score, level, verdict, bal) {
  return `<div class="wrap st-in">${identicon(addr, 28)}<span class="mono st-a">${esc(short(addr, 8, 6))}</span>${verdict ? `<span class="pill st-s ${level === 'mute' ? '' : level}">${score === null ? '' : score + ' · '}${esc(verdict)}</span>` : ''}<span class="st-b num">${esc(bal || '')}</span><button type="button" class="act st-c" data-act="copy" data-v="${esc(addr)}">Copy</button></div>`;
}
function setSticky() {
  const { model: m, view: v } = S;
  $('#sticky').innerHTML = stickyHtml(m.addr, v.sc.score, v.sc.level, v.sc.verdict, Number.isFinite(m.bal) ? nf(m.bal, m.fam === 'btc' ? 6 : 4) + ' ' + m.sym : '');
}
function holdPills(m) {
  if (!m.tokens || !m.tokens.length) return '';
  const sp = m.tokens.filter((t) => t.spam).length, n = m.tokens.length - sp;
  return `${n ? `<button type="button" class="pill lnkp" data-act="tab" data-tab="holdings">${n} token${n === 1 ? '' : 's'}</button>` : ''}${sp ? `<button type="button" class="pill lnkp mute" data-act="tab" data-tab="holdings">${sp} airdrop${sp === 1 ? '' : 's'} hidden</button>` : ''}`;
}
function chipsInner(ctx, m) {
  const items = [...Object.keys(EVM).map((k) => ({ k, name: EVM[k].name, s: ctx.sweep[k], full: true, ext: !!EVM[k].ext })), ...Object.keys(LIGHT).map((k) => ({ k, name: LIGHT[k].name, s: (ctx.light || {})[k], full: false, ext: true }))];
  const live = (i) => i.s && !i.s.err && (i.s.tx > 0 || i.s.bal > 0);
  const shown = items.filter((i) => (!S.lite && i.k === m.ck) || i.k === S.lite || live(i));
  const rest = items.filter((i) => !shown.includes(i));
  const pend = rest.filter((i) => !i.s).length, bad = rest.filter((i) => i.s && i.s.err).length, empty = rest.length - pend - bad;
  const chip = (i) => `<button type="button" class="segb" data-act="${i.full ? 'chain' : 'lite'}" data-ck="${i.k}" aria-pressed="${i.full ? !S.lite && i.k === m.ck : S.lite === i.k}" title="${i.full ? '' : 'Public RPC view: balance, tokens, recent activity, approvals'}">${icon('chain', i.k, i.name, 18)}${esc(i.name)}<span>${!i.s ? '…' : i.s.err ? 'n/a' : i.s.tx > 0 ? nf(i.s.tx, 0) + ' tx' : i.s.bal > 0 ? nf(i.s.bal, 4) + ' ' + (i.full ? EVM[i.k].sym : LIGHT[i.k].sym) : 'empty'}</span></button>`;
  const note = pend ? `<span class="chipnote"><i class="ld"></i>checking ${pend} more chain${pend === 1 ? '' : 's'}</span>` : `<span class="chipnote">${empty} more chain${empty === 1 ? '' : 's'} checked, no activity${bad ? ' · ' + bad + ' did not answer' : ''}</span>`;
  return shown.map(chip).join('') + note;
}
let chipT = 0;
function refreshChips() {
  clearTimeout(chipT);
  chipT = setTimeout(() => { const el = $('#chips'); if (el && S.ctx && S.model && S.ctx.fam === 'evm') el.innerHTML = chipsInner(S.ctx, S.model); }, 120);
}
async function sweepExtras(api, addr, ctx, id) {
  const ek = Object.keys(EVM).filter((k) => EVM[k].ext), lk = Object.keys(LIGHT);
  await Promise.all([
    ...ek.map(async (k) => { ctx.sweep[k] = await sweepChain(api, addr, k); if (id === S.scanId) refreshChips(); }),
    ...lk.map(async (k) => { ctx.light[k] = await sweepLight(api, addr, k); if (id === S.scanId) refreshChips(); })
  ]);
}
function renderResult() {
  S.lite = '';
  const { model: m, view: v, ctx } = S;
  const labelPills = m.labels.map((l) => `<span class="pill ${RE_SCAM.test(l.t) ? 'bad' : l.k === 'ens' ? 'acc' : ''}">${esc(l.t)}</span>`).join('');
  const seg = ctx.fam === 'evm' ? `<div class="seg" id="chips" role="group" aria-label="Chains">${chipsInner(ctx, m)}</div>` : '';
  const stats = [
    ['Balance', Number.isFinite(m.bal) ? nf(m.bal, m.fam === 'btc' ? 6 : 4) + ' ' + m.sym : '—', Number.isFinite(v.usdVal) ? usd(v.usdVal) + (v.tokenUsd > 0 ? ' + ' + usd(v.tokenUsd) + ' in tokens' : '') : 'price unavailable'],
    ['Transactions', m.txCountText || (Number.isFinite(m.txCount) ? nf(m.txCount, 0) : '—'), m.fam === 'sol' ? (m.txSub || 'last 40 signatures') : m.transfers >= 0 ? nf(m.transfers, 0) + ' token transfers' : 'all time'],
    ['Last active', v.times.length ? ago(Math.max(...v.times)) : '—', v.times.length ? dstr(Math.max(...v.times)) : 'none loaded'],
    ['Fees paid', m.feesPaid > 0 ? nf(m.feesPaid, m.feesPaid < 1 ? 5 : 3) + ' ' + m.sym : '—', m.feeNote || 'in the loaded sample']
  ].map((t) => `<div class="stat"><div class="k">${t[0]}</div><div class="v num">${esc(t[1])}</div><div class="s">${esc(t[2])}</div></div>`).join('');
  $('#out').innerHTML = `<section class="res stagger">
    <div class="idrow card" id="idrow">
      <div class="idmain">
        <div class="idhead">${m.isToken ? tokLogo({ sym: (/· (.+)$/.exec(m.kind) || [])[1] || '', icon: m.tokenIcon }, 52) : avatar(m.addr, 52, m.ensName)}<div class="eyebrow">${esc(m.chain)} · ${esc(m.kind)}</div></div>
        <div class="addr">${esc(m.addr)}</div>
        <div class="pills">${m.verified === true ? '<span class="pill good">Verified source</span>' : ''}${labelPills}${holdPills(m)}</div>
        <div class="idnames" id="idn">${identHtml(m.ident)}</div>
        ${m.note ? `<p class="msg ${m.noteInfo ? 'info' : 'err'}">${esc(m.note)}</p>` : ''}
        <div class="acts">
          <button type="button" class="act" data-act="copy" data-v="${esc(m.addr)}">Copy</button>
          <button type="button" class="act" id="save" data-act="save" aria-pressed="${isSaved(m.addr)}">${isSaved(m.addr) ? 'Watching' : 'Watch'}</button>
          <button type="button" class="act" data-act="setowner" data-a="${esc(m.addr)}">Owner</button>
          <button type="button" class="act" data-act="share">Share link</button>
          <button type="button" class="act" data-act="export">Export JSON</button>
          ${m.links.map((l) => `<a class="act" href="${esc(l[1])}" target="_blank" rel="noopener noreferrer">${esc(l[0])} ↗</a>`).join('')}
        </div>
      </div>
      <div class="scorebox" id="scorebox">${scoreHtml()}</div>
    </div>
    ${seg}
    <div class="stats">${stats}</div>
    <div class="bg" id="bg" hidden></div>
    <div class="tabs" id="tabs" role="tablist" aria-label="Sections"></div>
    <div class="panel" id="panel" role="tabpanel" tabindex="0"></div>
  </section>`;
  if (!tabsFor(m).some((t) => t[0] === S.tab)) S.tab = 'overview';
  renderPanel(); renderTasks(); setSticky(); watchSticky($('#idrow'), $('#sticky')); S.still = true;
}
function renderScanHome() {
  const recent = store.get('ws-recent', []);
  const ex = (a, label, fam) => `<button type="button" class="chip" data-act="open" data-a="${a}" ${fam ? `data-fam="${fam}"` : ''}>${label}</button>`;
  const row = (x) => `<div class="row"><button type="button" class="row-main" data-act="open" data-a="${esc(x.a)}" data-fam="${esc(x.fam)}">${identicon(x.a, 22)}<span class="badge">${FAM[x.fam] || ''}</span><span class="mono">${esc(short(x.a, 10, 6))}</span>${x.t ? `<span class="muted t">${esc(x.t)}</span>` : ''}</button><button type="button" class="x" data-act="remove" data-list="recent" data-a="${esc(x.a)}" aria-label="Remove">×</button></div>`;
  $('#out').innerHTML = `<div class="home stagger"><div class="hero2"><h1>Look up any wallet, trader or token.</h1><p class="lede">One search gives you the wallet's risk, its trading record and, for contracts, a token safety check. Paste an address or type an ENS or .sol name.</p></div>
    <div class="examples">Try: <button type="button" class="chip" data-act="lookup" data-a="vitalik.eth">vitalik.eth</button> ${ex('0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', 'WETH contract')} ${ex('1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa', 'Bitcoin genesis')} ${ex('So11111111111111111111111111111111111111112', 'Wrapped SOL', 'sol')}</div>
    ${recent.length ? `<div><h3>Recent</h3>${recent.map(row).join('')}</div>` : ''}${iosHint()}</div>`;
}
function iosHint() {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (!ios || standalone || store.get('ws-ios-dismissed', false)) return '';
  return '<div class="ios"><p>Install on iPhone or iPad: tap the Share button, then Add to Home Screen.</p><button type="button" class="x" data-act="dismiss-ios" aria-label="Dismiss">×</button></div>';
}
function watchSticky(el, bar) {
  if (S.io) S.io.disconnect();
  if (!el || !bar || !('IntersectionObserver' in window)) return;
  S.io = new IntersectionObserver(([e]) => { bar.hidden = e.isIntersecting || e.boundingClientRect.top > 0; }, { threshold: 0, rootMargin: '-8px 0px 0px 0px' });
  S.io.observe(el);
}
function renderTasks() {
  const el = $('#bg'); if (!el || !S.model) return;
  const t = Object.values(S.model.tasks || {});
  el.hidden = !t.length; el.innerHTML = t.length ? '<i class="ld"></i>' + esc(t.join(' · ')) : '';
}

/* ================= trader view ================= */
function curveSvg(pts) {
  if (!pts || pts.length < 2) return '<p class="muted">Not enough closed trades to draw a curve.</p>';
  const W = 600, H = 150, xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), lo = Math.min(0, ...ys), hi = Math.max(0, ...ys), rng = (hi - lo) || 1;
  const X = (t) => ((t - x0) / ((x1 - x0) || 1)) * W, Y = (v) => H - 10 - ((v - lo) / rng) * (H - 20);
  const d = pts.map((p, i) => (i ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1)).join(''), last = ys[ys.length - 1];
  return `<svg class="curve ${last >= 0 ? 'up' : 'dn'}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Cumulative PnL curve"><path class="ca" d="${d}L${W} ${Y(0).toFixed(1)}L0 ${Y(0).toFixed(1)}Z"/><line class="c0" x1="0" x2="${W}" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}"/><path class="cl" d="${d}" pathLength="1"/></svg><div class="axis"><span>${dstr(x0)}</span><span>${plusU(last)} cumulative</span><span>${dstr(x1)}</span></div>`;
}
function rpgBars(A) {
  const clamp = (v) => Math.max(0, Math.min(100, Number.isFinite(v) ? v : 0));
  const lev = clamp((A.avgLev || 0) / 50 * 100), liq = Number.isFinite(A.closestLiq) ? clamp((0.25 - A.closestLiq) / 0.25 * 100) : 0;
  const rows = [['Win rate', Number.isFinite(A.winRate) ? A.winRate * 100 : null, 'good'], ['Leverage', Number.isFinite(A.avgLev) ? lev : null, 'warn'], ['Size', clamp(Math.log10(Math.max(1, A.avgSize || A.notional || 1)) / 7 * 100), 'acc'], ['Activity', Number.isFinite(A.perDay) ? clamp(A.perDay / 20 * 100) : (A.nClosed ? clamp(A.nClosed) : null), 'acc'], ['Risk', Number.isFinite(A.avgLev) || Number.isFinite(A.closestLiq) ? clamp(lev * 0.6 + liq * 0.4) : null, 'bad']];
  return `<div class="rpg">${rows.map((r) => `<div class="rb ${r[2]}"><span>${r[0]}</span><span class="rt"><i style="width:${r[1] === null ? 0 : r[1]}%"></i></span><span class="num">${r[1] === null ? '?' : Math.round(r[1])}</span></div>`).join('')}</div>`;
}
function posCard(p) {
  const dist = Number.isFinite(p.liq) && Number.isFinite(p.mark) && p.mark ? Math.abs(p.mark - p.liq) / p.mark : NaN;
  return `<article class="pc ${p.side}"><div class="pc-h"><b>${esc(p.market)}</b><span class="pill ${p.side === 'long' ? 'good' : 'bad'}">${p.side}</span>${Number.isFinite(p.lev) ? `<span class="lev">${nf(p.lev, 1)}x</span>` : ''}<span class="muted pv nm">${icon('brand', p.venue, p.venue, 14)} ${esc(p.venue)}</span></div>
    <div class="pc-n num">${usd(p.sizeUsd)}${p.approx ? '<span class="muted" title="Estimated from collateral and leverage"> ~</span>' : ''}</div>
    <div class="pc-pnl num ${pnlCls(p.pnl)}">${Number.isFinite(p.pnl) ? plusU(p.pnl) : 'PnL n/a'}</div>
    <div class="kv sm"><div><span>Entry</span><span class="num">${Number.isFinite(p.entry) ? nf(p.entry, p.entry < 1 ? 5 : 2) : '—'}</span></div><div><span>Mark</span><span class="num">${Number.isFinite(p.mark) ? nf(p.mark, p.mark < 1 ? 5 : 2) : '—'}</span></div><div><span>Liquidation</span><span class="num">${Number.isFinite(p.liq) && p.liq > 0 ? nf(p.liq, p.liq < 1 ? 5 : 2) : '—'}</span></div></div>
    ${Number.isFinite(dist) ? `<div class="gauge ${dist < 0.08 ? 'bad' : dist < 0.2 ? 'warn' : 'good'}" title="Distance to liquidation"><i style="width:${Math.min(100, dist * 200)}%"></i><span>${nf(dist * 100, 1)}% to liq</span></div>` : ''}</article>`;
}
function histTable(A) {
  const names = [...new Set(A.fills.map((f) => f.venue))];
  const rows = A.fills.filter((f) => T.vf === 'all' || f.venue === T.vf).slice(0, 100);
  const filt = `<div class="seg">${['all', ...names].map((n) => `<button type="button" class="segb" data-act="vf" data-v="${esc(n)}" aria-pressed="${T.vf === n}">${n === 'all' ? 'All venues' : esc(n)}</button>`).join('')}</div>`;
  if (!rows.length) return filt + '<p class="muted">No trade history returned by the venues.</p>';
  const body = rows.map((f) => `<tr><td class="muted">${esc(ago(f.ts))}</td><td class="muted"><span class="nm">${icon('brand', f.venue, f.venue, 16)} ${esc(f.venue)}</span></td><td><b>${esc(f.market)}</b></td><td><span class="pill ${f.side === 'long' || f.side === 'buy' ? 'good' : f.side ? 'bad' : ''}">${esc(f.side || '—')}</span></td><td>${f.act === 'open' ? 'Open' : f.act === 'close' ? (f.liq ? 'Liquidated' : 'Close') : '—'}</td><td class="r num">${Number.isFinite(f.sizeUsd) ? usd(f.sizeUsd) : '—'}</td><td class="r num">${Number.isFinite(f.px) ? nf(f.px, f.px < 1 ? 5 : 2) : '—'}</td><td class="r num ${pnlCls(f.pnl)}">${f.act === 'close' && Number.isFinite(f.pnl) ? plusU(f.pnl) : '—'}</td></tr>`).join('');
  return `${filt}<div class="tw"><table class="hov"><thead><tr><th>When</th><th>Venue</th><th>Market</th><th>Side</th><th>Action</th><th class="r">Size</th><th class="r">Price</th><th class="r">PnL</th></tr></thead><tbody>${body}</tbody></table></div><div class="more">Latest ${rows.length} events. PnL on closes only.</div>`;
}
function perfHtml(A) {
  if (!A.nClosed && !A.curve.length) return '<p class="muted">No closed trades were returned, so there is nothing to measure yet.</p>';
  const ls = Number.isFinite(A.longShare) ? `<div class="sbar"><span class="sg cat-cex" style="flex:${A.longShare}"></span><span class="sg cat-sanctioned" style="flex:${1 - A.longShare}"></span></div><div class="legend"><span class="lg"><i class="sw cat-cex"></i>Long ${nf(A.longShare * 100, 0)}%</span><span class="lg"><i class="sw cat-sanctioned"></i>Short ${nf((1 - A.longShare) * 100, 0)}%</span></div>` : '<p class="muted">No open positions to show a bias.</p>';
  const mk = A.markets.length ? `<ul class="rel">${A.markets.map((m) => `<li><b>${esc(m[0])}</b><span class="muted">${m[1]} trades</span></li>`).join('')}</ul>` : '<p class="muted">—</p>';
  return `<div class="stack"><div><h3>Cumulative PnL</h3>${curveSvg(A.curve)}</div>
    <div class="cols"><div><h3>Trade quality</h3><div class="kv"><div><span>Closed trades measured</span><span class="num">${A.nClosed}</span></div><div><span>Average win</span><span class="num up">${Number.isFinite(A.avgWin) ? usd(A.avgWin) : '—'}</span></div><div><span>Average loss</span><span class="num dn">${Number.isFinite(A.avgLoss) ? usd(A.avgLoss) : '—'}</span></div><div><span>Best trade</span><span class="num up">${A.best ? plusU(A.best.pnl) + ' ' + esc(A.best.market) : '—'}</span></div><div><span>Worst trade</span><span class="num dn">${A.worst ? plusU(A.worst.pnl) + ' ' + esc(A.worst.market) : '—'}</span></div><div><span>Active days</span><span class="num">${A.activeDays}</span></div><div><span>Trades per day</span><span class="num">${Number.isFinite(A.perDay) ? nf(A.perDay, 1) : '—'}</span></div></div></div>
    <div><h3>Long and short exposure</h3>${ls}<h3 class="gap">Most traded markets</h3>${mk}</div></div></div>`;
}
/* what kinds of platform a list of hits covers, as small chips */
const kindChips = (list) => { const c = {}; list.forEach((x) => { const l = SUB_LABEL[x.sub] || 'Other'; c[l] = (c[l] || 0) + x.n; }); const e = Object.entries(c).sort((a, b) => b[1] - a[1]); return e.length ? `<div class="legend">${e.map(([l, n]) => `<span class="lg"><i class="sw cat-defi sub-${esc(Object.keys(SUB_LABEL).find((k) => SUB_LABEL[k] === l) || '')}"></i>${esc(l)} <b class="num">${nf(n, 0)}</b></span>`).join('')}</div>` : ''; };
const subPill = (x) => x.sub && SUB_LABEL[x.sub] ? `<span class="pill cat-${x.sub === 'bridge' ? 'bridge' : x.sub === 'exchange' ? 'cex' : 'defi'} sub-${x.sub}">${esc(SUB_LABEL[x.sub])}</span>` : '<span class="muted">—</span>';
const chainNice = (k) => (EVM[k] && EVM[k].name) || (LIGHT[k] && LIGHT[k].name) || (k === 'btc' ? 'Bitcoin' : k === 'sol' ? 'Solana' : k);
const dexName = (name, extra) => `<span class="nm">${icon('brand', name, name, 18)} <b>${esc(name)}</b>${extra || ''}</span>`;
function footHtml() {
  const sw = T.sweep ? `<div class="legend">${Object.keys(T.sweep).filter((k) => T.sweep[k] && T.sweep[k].tx > 0).map((k) => `<span class="lg">${icon('chain', k, chainNice(k), 14)} ${esc(chainNice(k))} <b class="num">${nf(T.sweep[k].tx, 0)}</b></span>`).join('') || '<span class="muted">No active chains found.</span>'}</div>` : '';
  if (T.fam === 'dydx') return '<p class="muted">DEX footprint is read from EVM, Solana and Bitcoin addresses. A dYdX account only trades on dYdX, which is already in Positions and History.</p>';
  if (T.fam === 'btc') {
    if (!T.dex) return '<p class="muted"><i class="ld"></i>Reading recent Bitcoin transactions…</p>';
    const rows = T.dex.map((x) => `<tr><td>${dexName(x.name, x.labeled ? '' : ' <span class="pill">address</span>')}</td><td>${subPill(x)}</td><td class="r num">${x.n}</td><td class="muted">${x.last ? esc(ago(x.last)) : '—'}</td></tr>`).join('');
    return `<div class="stack"><div><h3>Recent counterparties</h3>${rows ? `<div class="tw"><table class="hov"><thead><tr><th>Counterparty</th><th>Type</th><th class="r">Hits</th><th>Last</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="muted">No counterparties in the latest transactions.</p>'}<p class="fine">Bitcoin has no keyless perpetual venue in this app, so nothing is invented. Counterparties come from the latest mempool.space transactions (blockstream.info if that does not answer). A labelled name is a hint, not proof.</p></div></div>`;
  }
  if (T.fam === 'sol') {
    if (!T.dex) return '<p class="muted"><i class="ld"></i>Reading the latest transactions…</p>';
    return `<div class="stack"><div><h3>Platforms used (latest transactions)</h3>${kindChips(T.dex)}${T.dex.length ? `<div class="tw"><table class="hov"><thead><tr><th>Program</th><th>Type</th><th class="r">Hits</th><th>Last</th></tr></thead><tbody>${T.dex.map((x) => `<tr><td>${dexName(x.name)}</td><td>${subPill(x)}</td><td class="r num">${x.n}</td><td class="muted">${x.last ? esc(ago(x.last)) : '—'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">No known DEX, perp, lending or bridge programs found in the latest transactions. Public Solana nodes often return no history for older wallets, which looks the same as no activity.</p>'}<p class="fine">Detected from the program ids inside the 24 most recent transactions, matched against the built-in program list.</p></div></div>`;
  }
  if (!T.dex) return '<p class="muted"><i class="ld"></i>Reading swaps across chains…</p>';
  const rows = T.dex.length ? T.dex.map((d) => `<tr><td>${dexName(d.name, (d.labeled ? '' : ' <span class="pill">unlabeled</span>') + (d.unverified ? ' <span class="pill">unverified entry</span>' : ''))}</td><td>${subPill(d)}</td><td class="muted"><span class="nm">${d.ck ? icon('chain', d.ck, d.chain, 14) : ''} ${esc(d.chain)}</span></td><td class="r num">${d.n}</td><td class="muted">${d.last ? esc(ago(d.last)) : '—'}</td><td>${d.a && d.ck && EVM[d.ck] ? cpBtn({ fam: 'evm' }, d.a) : (d.a ? `<button type="button" class="act" data-act="copy" data-v="${esc(d.a)}">Copy</button>` : '')}</td></tr>`).join('') : '';
  return `<div class="stack"><div><h3>Active chains</h3>${sw}</div><div><h3>Platforms used (recent transactions)</h3>${kindChips(T.dex)}${rows ? `<div class="tw"><table class="hov"><thead><tr><th>Platform</th><th>Type</th><th>Chain</th><th class="r">Uses</th><th>Last</th><th>Contract</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="muted">No swap, perp, bridge or lending transactions found in the recent history.</p>'}<p class="fine">Every EVM chain Blockscout answers is checked when the wallet has activity there, including token-transfer counterparties. Avalanche uses Routescan and BNB Chain uses Binplorer, matched to known contracts and swap methods. Sonic, Cronos, Berachain and opBNB have no keyless swap index. An unlabeled router is only a method match, not a confirmed brand.</p></div></div>`;
}
/* A platform that runs on several networks is ONE card; every network is a small label underneath it. */
function venueGroups(fam, V) {
  const groups = [];
  venuesFor(fam).forEach(([id, grp, net]) => { let g = groups.find((x) => x.name === grp); if (!g) groups.push(g = { name: grp, nets: [] }); g.nets.push({ id, net, v: V.find((x) => x.id === id) }); });
  return groups;
}
const vstate = (v) => (!v ? 'wait' : v.status === 'error' ? 'err' : v.status === 'empty' ? 'empty' : 'ok');
const vmark = (st) => (st === 'wait' ? '<i class="ld"></i>' : st === 'ok' ? '✓' : st === 'err' ? '✕' : '·');
function vgroupHtml(g) {
  const sts = g.nets.map((n) => vstate(n.v)), gst = sts.includes('ok') ? 'ok' : sts.includes('wait') ? 'wait' : sts.includes('err') ? 'err' : 'empty';
    return `<div class="vg ${gst}"><div class="vg-h">${icon('brand', g.name, g.name, 22)}<b>${esc(g.name)}</b></div><div class="vnets">${g.nets.map((n, i) => `<span class="vnet ${sts[i]}" title="${esc(n.v && n.v.err ? n.v.err : '')}">${vmark(sts[i])} ${esc(n.net)}${n.v && n.v.positions.length ? ` <b>${n.v.positions.length}</b>` : ''}</span>`).join('')}</div></div>`;
}
/* platforms that are listed for this address family but have no reader yet */
function otherVenuesHtml(fam) {
  const rows = PERP_DATA.filter((p) => !p.nets.some((n) => n.reader && n.fam === fam) && p.nets.some((n) => n.fam === fam));
  if (!rows.length) return '';
  return fold('toth', 'Listed, not read yet', `<div class="vgs">${rows.map((p) => `<div class="vg idle" title="${esc(p.note || '')}"><div class="vg-h">${icon('brand', p.name, p.name, 22)}<b>${esc(p.name)}</b></div><div class="vnets">${p.nets.map((n) => `<span class="vnet ${n.fam === fam ? '' : 'dim'}">${esc(n.label)}</span>`).join('')}</div></div>`).join('')}</div><p class="fine">These platforms are known on this kind of address, but no public reader is built for them, so nothing is guessed. A reader is a small function in c-perps.js.</p>`, false, rows.length);
}
function trackHtml() {
  const list = venuesFor(T.fam), V = T.venues.filter(Boolean), A = aggregate(V), cls = A.cls, pend = list.length - V.length;
  const chips = venueGroups(T.fam, V).map(vgroupHtml).join('');
  const kpis = [
    ['Equity', Number.isFinite(A.equity) && A.equity ? cu(A.equity, 'usd') : '—', V.some((v) => v.account && Number.isFinite(v.account.equity)) ? 'Hyperliquid and dYdX' : T.fam === 'sol' ? 'not exposed by Jupiter Perps' : 'not exposed by GMX or Gains'],
    ['Open notional', cu(A.notional, 'usd'), A.nOpen + ' open position' + (A.nOpen === 1 ? '' : 's')],
    ['Unrealized PnL', Number.isFinite(A.unrealized) && A.nOpen ? `<span class="${pnlCls(A.unrealized)}">${plusU(A.unrealized)}</span>` : '—', 'open positions'],
    ['Realized PnL', A.nClosed ? `<span class="${pnlCls(A.realized)}">${plusU(A.realized)}</span>` : '—', A.nClosed + ' closed trades measured'],
    ['Win rate', Number.isFinite(A.winRate) ? cu(A.winRate * 100, 'pct') : '—', Number.isFinite(A.pf) ? 'profit factor ' + (A.pf === Infinity ? '∞' : nf(A.pf, 2)) : 'needs closed trades'],
    ['Avg leverage', Number.isFinite(A.avgLev) ? cu(A.avgLev, 'x') : '—', Number.isFinite(A.maxLev) ? 'max ' + nf(A.maxLev, 1) + 'x' : 'size weighted'],
    ['Nearest liquidation', Number.isFinite(A.closestLiq) ? `<span class="${A.closestLiq < 0.08 ? 'dn' : ''}">${nf(A.closestLiq * 100, 1)}%</span>` : '—', 'away from mark price'],
    ['Last trade', A.last ? esc(ago(A.last)) : '—', A.last ? dstr(A.last) : 'none returned']
  ].map((t) => `<div class="stat"><div class="k">${t[0]}</div><div class="v num">${t[1]}</div><div class="s">${esc(t[2])}</div></div>`).join('');
  const tabs = [['positions', 'Positions', A.nOpen], ['history', 'History', A.fills.length], ['perf', 'Performance', null], ['dex', 'DEX footprint', T.dex ? T.dex.length : null], ['src', 'Sources', null]];
  let body;
  if (T.tab === 'positions') body = A.positions.length ? `<div class="pgrid">${A.positions.sort((a, b) => b.sizeUsd - a.sizeUsd).map(posCard).join('')}</div>` : (pend ? '<p class="muted"><i class="ld"></i>Waiting for venues…</p>' : (T.fam === 'btc' ? '<p class="muted">No perpetual venue reads a Bitcoin address. Open DEX footprint for recent counterparties.</p>' : '<p class="muted">No open positions on the venues that answered.</p>'));
  else if (T.tab === 'history') body = histTable(A);
  else if (T.tab === 'perf') body = perfHtml(A);
  else if (T.tab === 'dex') body = footHtml();
  else body = `<div class="stack"><ul class="vlist">${V.map((v) => `<li class="${v.status}"><b>${esc(v.name)}</b><span class="muted">${esc(v.net)}</span><span class="vs">${v.status === 'error' ? 'failed: ' + esc(v.err) : v.status === 'empty' ? 'no activity' : 'ok'}</span>${v.note ? `<div class="fine">${esc(v.note)}</div>` : ''}</li>`).join('')}</ul>${fold('tsrc', 'Requests', `<ul class="src">${T.log.map((s) => `<li><span>${esc(s.name)}</span><span class="${s.ok ? 'ok-t' : 'bad-t'}">${s.ok ? s.ms + ' ms' : esc(s.err)}</span></li>`).join('')}</ul>`, false, T.log.length)}<p class="fine">Statistics use only what each venue returns publicly (latest fills or closed positions). They are a sample, not the full history. Classes are for fun and are not advice.</p></div>`;
  return `<section class="res${T.shown ? '' : ' stagger'}"><div class="idrow card"><div class="idmain"><div class="idhead">${avatar(T.addr, 52, /\.eth$/.test(L.name) ? L.name : '')}<div><div class="eyebrow">${T.fam === 'dydx' ? 'dYdX account' : T.fam === 'sol' ? 'Solana trader' : T.fam === 'btc' ? 'Bitcoin wallet' : 'EVM trader'} · ${V.filter((v) => v.status === 'ok').length}/${list.length} venues active</div></div></div>
    <div class="addr">${esc(T.addr)}</div>
    <div class="acts"><button type="button" class="act" data-act="copy" data-v="${esc(T.addr)}">Copy</button><button type="button" class="act" id="save" data-act="savea" data-a="${esc(T.addr)}" data-fam="${T.fam}" aria-pressed="${isSaved(T.addr)}">${isSaved(T.addr) ? 'Watching' : 'Watch'}</button><button type="button" class="act" data-act="share">Share link</button></div></div>
    <div class="player"><div class="cls ${cls.id}"><b>${esc(cls.name)}</b><span>${esc(cls.note)}</span></div>${rpgBars(A)}</div></div>
    <div class="vgs">${chips}</div>${otherVenuesHtml(T.fam)}<div class="stats">${kpis}</div>
    <div class="tabs" role="tablist" aria-label="Sections">${tabs.map(([k, l, n]) => `<button type="button" role="tab" aria-selected="${k === T.tab}" data-act="ttab" data-tab="${k}">${l}${n ? `<span class="n">${n}</span>` : ''}</button>`).join('')}</div>
    <div class="panel" role="tabpanel">${body}</div></section>`;
}
function renderTrack() {
  const el = $('#v-track'); if (!T.addr) return;
  const keepScroll = T.done ? null : null;
  el.innerHTML = trackHtml(); T.shown = true; runCounters(el); void keepScroll;
  $('#sticky').innerHTML = stickyHtml(T.addr, null, '', '', ''); watchSticky(el.querySelector('.idrow'), $('#sticky'));
}
function renderTrackHome() {
  const el = $('#v-track'), live = PERP_DATA.filter((p) => p.status === 'live'), nLisT = PERP_DATA.length - live.length;
  el.innerHTML = `<div class="home stagger"><div class="hero2"><h1>Follow any trader.</h1><p class="lede">Open positions, leverage, liquidation distance, realized PnL and win rate across perpetual venues, plus the DEXs the wallet swaps on.</p></div>
    <div class="vgrid">${live.map((p) => `<div class="vcard"><div class="vcard-h">${icon('brand', p.name, p.name, 28)}<div><b>${esc(p.name)}</b><span>${esc(p.nets.map((n) => n.label).join(' · '))}</span></div></div></div>`).join('')}<div class="vcard soft"><div class="vcard-h">${icon('brand', 'Uniswap', 'DEX', 28)}<div><b>DEX footprint</b><span>Every indexed EVM chain, Solana programs, Avalanche, BNB Chain and Bitcoin counterparties</span></div></div></div></div>
    <p class="fine">${live.length} platforms are read live. ${nLisT} more are listed with their networks (see “Listed, not read yet” after a search). Platforms with no public keyless source are never guessed.</p></div>`;
}
async function track(raw) {
  const addr = String(raw || '').trim(), d = detect(addr), id = ++T.id;
  if (!d) { msg('That does not look like an address.', true); return; }
  if (d.fam !== 'evm' && d.fam !== 'dydx' && d.fam !== 'sol' && d.fam !== 'btc') { msg('Trader tracking needs an EVM, Solana, Bitcoin or dYdX address.', true); return; }
  if (L.addr.toLowerCase() !== addr.toLowerCase()) { L.isToken = false; L.userFacet = false; L.name = ''; }
  L.addr = addr; L.fam = d.fam;
  msg(''); setMode('track', true);
  Object.assign(T, { shown: false, addr, fam: d.fam, venues: [], tab: d.fam === 'btc' ? 'dex' : 'positions', dex: null, sweep: null, vf: 'all', done: false, log: [] });
  $('#q').value = addr; updateDetect(); $('#go').disabled = true;
  try { history.replaceState(null, '', '#t/' + addr); } catch { /* ignore */ }
  document.body.classList.add('has-result'); renderTrack();
  const api = makeApi(T.log);
  const venues = runVenues(api, d.fam, addr, false, (v) => { if (id === T.id) { T.venues.push(v); renderTrack(); } });
  if (d.fam === 'evm') {
    (async () => {
      const keys = coreKeys(), ext = Object.keys(EVM).filter((k) => EVM[k].ext);
      const [sw, ex, light] = await Promise.all([
        Promise.all(keys.map((k) => sweepChain(api, addr, k))),
        Promise.all(ext.map((k) => sweepChain(api, addr, k))),
        dexFootprintLight(api, addr).catch(() => [])
      ]);
      if (id !== T.id) return;
      T.sweep = {}; keys.forEach((k, i) => { T.sweep[k] = sw[i]; }); ext.forEach((k, i) => { if (ex[i] && ex[i].tx > 0) T.sweep[k] = ex[i]; });
      let evmDex = [];
      try { evmDex = await dexFootprintEvm(api, addr, T.sweep); } catch { evmDex = []; }
      if (id !== T.id) return;
      light.forEach((e) => { if (e.ck && LIGHT[e.ck]) { const s = T.sweep[e.ck] || { tx: 0, light: 1 }; s.tx = (s.tx || 0) + (e.n || 0); s.light = 1; T.sweep[e.ck] = s; } });
      T.dex = mergeDex([evmDex, light]);
      renderTrack();
    })();
  }
  if (d.fam === 'sol') {
    (async () => { try { T.dex = await dexFootprintSol(api, addr); } catch { T.dex = []; } if (id === T.id) renderTrack(); })();
  }
  if (d.fam === 'btc') {
    (async () => { try { T.dex = await dexFootprintBtc(api, addr); } catch { T.dex = []; } if (id === T.id) renderTrack(); })();
  }
  await venues; if (id === T.id) { T.done = true; $('#go').disabled = false; renderTrack(); }
  else $('#go').disabled = false;
  if (d.fam !== 'btc' && !T.venues.some((v) => v && v.status !== 'error') && T.id === id) msg('No venue answered. Check your connection and try again.', true);
}

/* ================= watch view ================= */
function watchCard(x) {
  const st = W.status[x.a], sn = st && st.snap || snaps[x.a], able = x.fam === 'evm' || x.fam === 'dydx';
  const pos = sn ? Object.values(sn.pos) : [], notional = pos.reduce((s, p) => s + (p.size || 0), 0), pnl = pos.reduce((s, p) => s + (Number.isFinite(p.pnl) ? p.pnl : 0), 0);
  const dot = !able ? 'mute' : x.w === 0 ? 'mute' : !st ? 'wait' : st.state === 'checking' ? 'wait' : st.state === 'error' ? 'bad' : 'good';
  const txt = !able ? 'Not monitored' : x.w === 0 ? 'Paused' : !st ? 'Waiting for first check' : st.state === 'checking' ? 'Checking…' : st.state === 'error' ? 'Check failed: ' + st.err : (st.first ? 'Baseline saved · ' : '') + 'checked ' + ago(st.t);
  const chains = sn ? Object.keys(sn.chains).filter((k) => sn.chains[k].tx > 0).map((k) => EVM[k].name + ' ' + nf(sn.chains[k].tx, 0)).join(' · ') : '';
  return `<article class="wc ${dot}"><div class="wc-h">${identicon(x.a, 40)}<div class="wc-t"><button type="button" class="lnk wc-n" data-act="rename" data-a="${esc(x.a)}" title="Rename">${esc(x.t || 'Unnamed')}</button><div class="muted mono">${esc(short(x.a, 8, 6))} <span class="badge">${FAM[x.fam] || ''}</span>${worthOf(x.a) ? ` <span class="badge worth">${esc(usd(worthOf(x.a)))}</span>` : ''}</div></div><span class="sd ${dot}" title="${esc(txt)}"></span></div>
    <div class="wc-s">${pos.length ? `<div><b class="num">${pos.length}</b><span>open position${pos.length > 1 ? 's' : ''}</span></div><div><b class="num">${usd(notional)}</b><span>notional</span></div><div><b class="num ${pnlCls(pnl)}">${plusU(pnl)}</b><span>unrealized</span></div>` : `<div class="wide muted">${sn ? 'No open perp positions' : (able ? 'Waiting for data' : 'Activity alerts need an EVM or dYdX address')}</div>`}</div>
    ${chains ? `<div class="fine">${esc(chains)} tx</div>` : ''}<div class="fine">${esc(txt)}</div>
    <div class="wc-a"><button type="button" class="act pri" data-act="wscan" data-a="${esc(x.a)}" data-fam="${x.fam}">Scan</button><button type="button" class="act" data-act="wtrack" data-a="${esc(x.a)}" data-fam="${x.fam}">Traders</button></div>
    <div class="wc-m"><button type="button" class="lnk" data-act="setowner" data-a="${esc(x.a)}">${x.o ? 'Owner: ' + esc(x.o) : 'Add owner'}</button>${able ? `<button type="button" class="lnk" data-act="wpause" data-a="${esc(x.a)}">${x.w === 0 ? 'Resume' : 'Pause'}</button>` : ''}<button type="button" class="lnk bad" data-act="wdel" data-a="${esc(x.a)}">Remove</button></div></article>`;
}
function renderWatch() {
  const el = $('#v-watch'); if (!el) return;
  const saved = getSaved(), act = document.activeElement, keep = act && el.contains(act) ? act.id : '';
  el.innerHTML = `<section class="res stagger"><div class="pagehead"><div><h2>Watchlist</h2><p class="muted">${saved.length} saved address${saved.length === 1 ? '' : 'es'}. Alerts ${WSET.on ? 'on' : 'off'}, checked every ${WSET.every < 60 ? WSET.every + ' s' : WSET.every / 60 + ' min'} while the app is open.</p></div><div class="acts"><button type="button" class="act" data-act="checknow">Check now</button><button type="button" class="act" data-act="gosettings">Alert settings</button></div></div>
    <form class="addrow" id="wadd-f" autocomplete="off"><input id="w-add" placeholder="Add an address or ENS name" spellcheck="false" autocapitalize="off" autocorrect="off"><input id="w-owner" list="w-owners" placeholder="Owner (optional)" maxlength="24" autocomplete="off"><datalist id="w-owners">${ownerNames().map((n) => `<option value="${esc(n)}">`).join('')}</datalist><button class="go" type="submit">Add</button></form>
    ${saved.length ? ownerGroups(saved) : '<div class="card empty"><b>Nothing here yet</b><span>Add an address above, or tap Watch on any lookup.</span></div>'}
    <div class="card"><div class="wset-h"><h3>Alert feed</h3>${alerts.length ? '<button type="button" class="act" data-act="clearalerts">Clear</button>' : ''}</div>${alerts.length ? `<ul class="afeed">${alerts.slice(0, 40).map((a) => `<li class="a-${a.sev}"><span class="ad"></span><div><b>${esc(a.title)}</b><div class="muted">${esc(a.body)}</div></div><span class="muted at">${esc(ago(a.ts))}</span><button type="button" class="lnk" data-act="wtrack" data-a="${esc(a.addr)}" data-fam="${a.fam}">Open</button></li>`).join('')}</ul>` : '<p class="muted">Changes in positions, leverage, liquidation risk and large balance moves will appear here.</p>'}</div></section>`;
  if (keep) { const n = document.getElementById(keep); if (n) n.focus(); }
  unread = 0; renderBell();
}
/* ---- owners: one person or entity can hold many wallets, on any chain ---- */
const ownerNames = () => [...new Set(getSaved().map((x) => x.o).filter(Boolean))];
const worthMap = () => store.get('ws-worth', {});
const worthOf = (a) => { const w = worthMap()[a.toLowerCase()]; return w && Number.isFinite(w.usd) ? w.usd : 0; };
function ownerGroups(saved) {
  const names = ownerNames(), loose = saved.filter((x) => !x.o);
  const group = (n) => {
    const ws = saved.filter((x) => x.o === n), tot = ws.reduce((a, x) => a + worthOf(x.a), 0), fams = [...new Set(ws.map((x) => FAMNAME[x.fam] || x.fam))].join(' · ');
    return `<section class="owner"><div class="owner-h"><div><h3>${esc(n)}</h3><div class="muted">${ws.length} wallet${ws.length === 1 ? '' : 's'} · ${esc(fams)}${tot ? ' · about ' + esc(usd(tot)) : ''}</div></div><div class="acts"><button type="button" class="act" data-act="ownerworth" data-o="${esc(n)}">Refresh values</button><button type="button" class="act" data-act="ownerrename" data-o="${esc(n)}">Rename</button></div></div><div class="wgrid">${ws.map(watchCard).join('')}</div></section>`;
  };
  return names.map(group).join('') + (loose.length ? `${names.length ? '<h3 class="owner-l">Not grouped</h3>' : ''}<div class="wgrid">${loose.map(watchCard).join('')}</div>` : '');
}
/* a rough value for one wallet: main chains for EVM, tokens that are not spam, no history needed */
async function quickWorth(api, addr, fam) {
  if (fam === 'sol') { const m = await loadSol(api, addr); return (Number.isFinite(m.bal) && Number.isFinite(m.price) ? m.bal * m.price : 0) + m.tokens.filter((t) => !t.spam && Number.isFinite(t.usd)).reduce((a, t) => a + t.usd, 0); }
  if (fam === 'btc') { const m = await loadBtc(api, addr); return Number.isFinite(m.bal) && Number.isFinite(m.price) ? m.bal * m.price : 0; }
  if (fam !== 'evm') return NaN;
  let tot = 0;
  await Promise.all(['eth', 'base', 'arb', 'op', 'poly'].map(async (k) => {
    const [a, t] = await Promise.allSettled([api.bs(k, '/addresses/' + addr, 'address', true), api.bs(k, '/addresses/' + addr + '/token-balances', 'tokens', true)]);
    const ad = ok(a); if (ad && ad.coin_balance != null && Number(ad.exchange_rate) > 0) tot += units(ad.coin_balance, 18) * Number(ad.exchange_rate);
    (ok(t) || []).forEach((x) => { const tk = x.token || {}; const px = Number(tk.exchange_rate); if (tk.type === 'ERC-20' && px > 0) { const amt = units(x.value || '0', Number(tk.decimals) || 18); if (!spamInfo(tk, amt, px).spam) tot += amt * px; } });
  }));
  return tot;
}
async function refreshWorth(owner) {
  const api = makeApi(null), ws = getSaved().filter((x) => !owner || x.o === owner), w = worthMap();
  toast('Reading wallet values…');
  await Promise.all(ws.map(async (x) => { try { const v = await quickWorth(api, x.a, x.fam); if (Number.isFinite(v)) w[x.a.toLowerCase()] = { usd: v, ts: Date.now() }; } catch { /* keep the old value */ } }));
  store.set('ws-worth', w); renderWatch();
}
function setOwner(a, name) {
  const sv = getSaved(), i = sv.findIndex((x) => x.a.toLowerCase() === a.toLowerCase());
  if (i < 0) return; sv[i].o = String(name || '').trim().slice(0, 24) || undefined; store.set('ws-saved', sv); renderWatch();
}
async function watchAdd(raw) {
  let v = String(raw || '').trim(), label = ''; if (!v) return;
  if (RE_NAME.test(v) && !detect(v)) { try { const r = await resolveName(makeApi(null), v); v = r.addr; label = r.name; } catch (e) { toast(e.message || 'Could not resolve that name.'); return; } }
  const d = detect(v); if (!d) { toast('That does not look like an address.'); return; }
  addSaved(v, d.fam, label, []); const ow = ($('#w-owner') || {}).value; if (ow && ow.trim()) setOwner(v, ow); toast('Added to watchlist'); renderWatch();
}
function renderBell() { const b = $('#bellN'); if (b) { b.textContent = unread > 9 ? '9+' : unread; b.hidden = !unread; } }
function toastAlert(a) {
  const box = $('#toasts'); if (!box) return;
  const t = document.createElement('button'); t.type = 'button'; t.className = 'atoast a-' + a.sev;
  t.innerHTML = `<b>${esc(a.title)}</b><span>${esc(a.body)}</span>`;
  t.onclick = () => { openAddr(a.addr, 'track', a.fam); t.remove(); };
  box.prepend(t); while (box.children.length > 4) box.lastChild.remove();
  setTimeout(() => t.classList.add('out'), 7000); setTimeout(() => t.remove(), 7600);
}
function addSaved(a, fam, label, ch) {
  const sv = getSaved(); if (sv.some((x) => x.a.toLowerCase() === a.toLowerCase())) return false;
  sv.unshift({ a, fam, t: label || '', w: 1, ch: ch || [] }); store.set('ws-saved', sv.slice(0, 80)); renderSaved(); setTimeout(() => watchTick(false), 300); return true;
}
function removeSaved(a) { store.set('ws-saved', getSaved().filter((x) => x.a.toLowerCase() !== a.toLowerCase())); delete snaps[a]; store.set('ws-snaps', snaps); renderSaved(); }
function renderSaved() {
  const sv = getSaved(), el = $('#saved');
  el.hidden = !sv.length;
  el.innerHTML = sv.length ? `<span class="sl">Saved</span>${sv.map((x) => `<button type="button" class="schip" data-act="sopen" data-a="${esc(x.a)}" data-fam="${esc(x.fam)}" title="${esc(x.a)}">${identicon(x.a, 20)}<span>${esc(x.t || short(x.a, 5, 4))}</span></button>`).join('')}` : '';
}

/* ================= token view ================= */
function renderTokenHome() {
  $('#v-token').innerHTML = `<div class="home stagger"><div class="hero2"><h1>Check a token before you touch it.</h1><p class="lede">Honeypots, taxes, owner powers, holder concentration, liquidity lock and pool depth, on any EVM chain with a DEX pair.</p></div>
    <div class="examples">Try: <button type="button" class="chip" data-act="topen" data-a="0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2">WETH</button> <button type="button" class="chip" data-act="topen" data-a="0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48">USDC</button></div>
    <p class="fine">Honeypot detection relies on GoPlus. If it does not answer, the result is marked unverified and never shown as safe.</p></div>`;
}
function renderToken() {
  const m = K.m, el = $('#v-token'); if (!m) return;
  const pair = m.top;
  el.innerHTML = `<section class="res stagger"><div class="idrow card"><div class="idmain"><div class="idhead">${tokLogo({ sym: m.sym, name: m.name, icon: m.icon }, 52)}<div><div class="eyebrow">${esc(m.chain || 'unknown chain')} · token</div><div class="tname">${esc(m.name)} <span class="muted">${esc(m.sym)}</span></div></div></div><div class="addr">${esc(m.addr)}</div>
    <div class="acts"><button type="button" class="act" data-act="copy" data-v="${esc(m.addr)}">Copy</button>${m.links.map((l) => `<a class="act" href="${esc(l[1])}" target="_blank" rel="noopener noreferrer">${esc(l[0])} ↗</a>`).join('')}${pair ? `<a class="act" href="${esc(pair.url)}" target="_blank" rel="noopener noreferrer">DexScreener ↗</a>` : ''}</div></div>
    <div class="scorebox">${ring(m.score, m.level, false, false)}<div class="sbody"><div class="verdict">${esc(m.verdict)}</div><div class="sub">Token safety</div><div class="conf ${m.confLabel.toLowerCase()}">${m.confLabel} confidence<span class="evid"><i style="width:${Math.min(100, m.conf * 14)}%"></i></span></div></div></div></div>
    <div class="stats">${[['Liquidity', Number.isFinite(m.liq) ? cu(m.liq, 'usd') : '—', pair ? 'deepest pool' : 'no pool'], ['24h volume', pair && pair.volume ? cu(num(pair.volume.h24), 'usd') : '—', pair ? esc(pair.dexId) : ''], ['Pair age', Number.isFinite(m.ageD) ? (m.ageD < 1 ? '<1 day' : m.ageD < 90 ? Math.floor(m.ageD) + ' days' : nf(m.ageD / 365, 1) + ' y') : '—', 'oldest data point'], ['Holders', Number.isFinite(m.holders) ? cu(m.holders, 'int') : '—', 'reported']].map((t) => `<div class="stat"><div class="k">${t[0]}</div><div class="v num">${t[1]}</div><div class="s">${esc(t[2])}</div></div>`).join('')}</div>
    <div class="panel"><div class="stack"><div>${m.F.length ? `<h3>What we found</h3><ul class="finds">${m.F.map((f) => `<li class="sev-${f.sev}"><span class="sv">${sevName[f.sev]}</span><div><b>${esc(f.title)}</b>${f.detail ? `<div class="d">${esc(f.detail)}</div>` : ''}</div></li>`).join('')}</ul>` : '<div class="allgood"><b>No red flags found</b><span>' + (m.confLabel === 'Low' ? 'But too few sources answered to call it safe.' : 'Across the sources that answered.') + '</span></div>'}</div>
    ${fold('tchk', 'Sources', `<ul class="checks">${m.C.map((c) => `<li>${IC[c.status] || IC.unknown}<div><b>${esc(c.name)}</b><div class="d">${esc(c.detail)}</div></div></li>`).join('')}</ul>`, false, m.C.length)}
    <p class="fine">Static checks cannot catch every scam. A token can pass all of them and still be pulled by its owner. Never risk money you cannot lose.</p></div></div></section>`;
  runCounters(el);
}
async function tokenCheck(raw) {
  const addr = String(raw || '').trim(), id = ++K.id;
  if (!/^0x[a-fA-F0-9]{40}$/.test(addr)) { msg('Token checks need an EVM contract address (0x…).', true); return; }
  L.addr = addr; L.fam = 'evm'; L.isToken = true; msg(''); setMode('token', true); $('#q').value = addr; updateDetect(); $('#go').disabled = true; K.m = null;
  try { history.replaceState(null, '', '#k/' + addr); } catch { /* ignore */ }
  $('#v-token').innerHTML = `<div class="loading">${radar}<p><span id="status">Starting…</span></p></div>`;
  try {
    const m = await checkToken(makeApi([]), addr, (t) => { if (id === K.id) { const e = $('#v-token #status'); if (e) e.textContent = t; } });
    if (id !== K.id) return; K.m = m; renderToken();
  } catch (e) { if (id === K.id) { renderTokenHome(); msg('Something went wrong: ' + e.message, true); } }
  finally { if (id === K.id) $('#go').disabled = false; }
}

/* ================= shell: pages, facets, search ================= */
const msg = (t, err) => { const e = $('#msg'); e.textContent = t || ''; e.className = 'msg' + (err ? ' err' : ''); };
const loadingHtml = (t) => { $('#out').innerHTML = `<div class="loading">${radar}<p><span id="status">${esc(t)}</span></p></div>`; };
const setStatus = (t) => { const e = $('#status'); if (e) e.textContent = t; };
let toastTimer;
function toast(text, action) {
  const t = $('#toast'); clearTimeout(toastTimer); t.textContent = text;
  if (action) { const b = document.createElement('button'); b.type = 'button'; b.textContent = action.label; b.onclick = action.fn; t.appendChild(b); }
  t.hidden = false; if (!action) toastTimer = setTimeout(() => { t.hidden = true; }, 2200);
}
/* Wallet, Trading and Token are three views of the same address, so they live on one page behind one search box. */
const PAGE = { scan: 'lookup', track: 'lookup', token: 'lookup', watch: 'watch', settings: 'settings' };
function facetsFor() {
  const f = L.fam, a = [];
  if (f === 'dydx') return [['track', 'Trading']];
  if (f === 'evm' || f === 'btc' || f === 'sol') a.push(['scan', 'Wallet']);
  if ((f === 'evm' || f === 'sol' || f === 'btc') && !L.isToken) a.push(['track', 'Trading']);
  if (L.isToken) a.push(['token', 'Token']);
  return a;
}
function renderFacets() {
  const el = $('#facets'); if (!el) return;
  const list = L.addr ? facetsFor() : [];
  el.hidden = !(list.length > 1) || PAGE[S.mode] !== 'lookup';
  el.innerHTML = el.hidden ? '' : list.map(([k, l]) => `<button type="button" class="fb" data-act="facet" data-f="${k}" aria-pressed="${S.mode === k}">${l}</button>`).join('');
}
function setMode(m, quiet) {
  S.mode = m; document.body.dataset.mode = m; document.body.dataset.page = PAGE[m]; if (PAGE[m] === 'lookup') S.lastLookup = m;
  document.querySelectorAll('.view').forEach((v) => { v.hidden = v.id !== 'v-' + m; });
  const nk = PAGE[m] === 'lookup' ? 'scan' : m;
  document.querySelectorAll('[data-nav]').forEach((b) => { b.setAttribute('aria-current', b.dataset.nav === nk ? 'page' : 'false'); });
  $('#sticky').hidden = true; if (S.io) S.io.disconnect();
  if (!quiet) {
    msg('');
    if (m === 'scan' && !S.model) renderScanHome();
    if (m === 'watch') renderWatch();
    if (m === 'settings') renderSettings();
    document.body.classList.toggle('has-result', (m === 'scan' && !!S.model) || (m === 'track' && !!T.addr) || (m === 'token' && !!K.m));
    try { history.replaceState(null, '', m === 'watch' ? '#w' : m === 'settings' ? '#settings' : m === 'scan' && S.model ? '#s/' + S.model.addr : m === 'track' && T.addr ? '#t/' + T.addr : m === 'token' && K.m ? '#k/' + K.m.addr : location.pathname + location.search); } catch { /* ignore */ }
  } else document.body.classList.add('has-result');
  if (m === 'scan' && S.model && !quiet) { setSticky(); watchSticky($('#idrow'), $('#sticky')); }
  if (m === 'track' && T.addr && !quiet) renderTrack();
  renderFacets();
}
function openAddr(a, mode, fam) {
  window.scrollTo({ top: 0 });
  const d = detect(a); const f = fam || (d && d.fam);
  if (mode === 'track') { L.userFacet = true; if (f === 'evm' || f === 'dydx' || f === 'sol' || f === 'btc') { L.addr = a; L.fam = f; track(a); } else scan(a, f); }
  else if (mode === 'token') tokenCheck(a); else scan(a, fam);
}
async function lookup(raw) {
  let v = String(raw || '').trim(); if (!v) return;
  let named = '';
  if (RE_NAME.test(v) && !detect(v)) {
    msg('Resolving ' + v + '…'); $('#go').disabled = true;
    try { const r = await resolveName(makeApi(null), v); named = r.name; v = r.addr; $('#q').value = v; updateDetect(); msg(''); }
    catch (e) { msg(e.message || 'Could not resolve that name.', true); $('#go').disabled = false; return; }
    $('#go').disabled = false;
  }
  const alt = detectAlt(v); if (alt) { msg(''); altShow(v, alt); return; }
  const d = detect(v); if (!d) { msg('That does not look like an address, a token contract or a name.', true); return; }
  L.nextName = named;
  scan(v);
}
const submit = () => lookup($('#q').value);
function updateDetect() {
  const v = $('#q').value.trim(), el = $('#detect');
  if (!v) { el.textContent = ''; el.className = 'detect'; return; }
  const d = detect(v);
  if (detectAlt(v)) { el.className = 'detect'; el.textContent = ({ move: 'Aptos or Sui', ton: 'TON', cosmos: 'Cosmos network', dot: 'Polkadot or Kusama' })[detectAlt(v).alt]; return; }
  if (!d) { if (RE_NAME.test(v)) { el.className = 'detect'; el.textContent = /\.sol$/i.test(v) ? 'Solana name' : 'ENS name'; } else { el.textContent = v.length > 8 ? 'Not recognized' : ''; el.className = 'detect bad'; } return; }
  el.className = 'detect'; el.textContent = d.alt ? 'Bitcoin or Solana' : FAMNAME[d.fam];
}

/* ================= settings ================= */
const curTheme = () => { try { const t = localStorage.getItem('ws-theme'); return t === 'dark' || t === 'light' ? t : 'system'; } catch { return 'system'; } };
function setTheme(t) {
  try { if (t === 'system') localStorage.removeItem('ws-theme'); else localStorage.setItem('ws-theme', t); } catch { /* ignore */ }
  const r = document.documentElement; if (t === 'system') r.removeAttribute('data-theme'); else r.dataset.theme = t;
  applyThemeColor();
}
const motionOn = () => store.get('ws-motion', true) !== false;
const applyMotion = () => { document.documentElement.dataset.motion = motionOn() ? 'on' : 'off'; };
const ALERT_GROUPS = [['Positions opened or closed', ['opened', 'closed']], ['Position size changes', ['increase', 'decrease']], ['Leverage and liquidation risk', ['lev', 'liq']], ['New GMX trades', ['trade']], ['New wallet transactions', ['tx']], ['Large balance moves', ['bal']]];
const CEX_LIST = ['Binance', 'Coinbase', 'Kraken', 'OKX', 'Bybit', 'KuCoin', 'Bitfinex', 'HTX', 'Gate', 'Bitget', 'MEXC', 'Crypto.com', 'Gemini', 'Bitstamp', 'Upbit', 'Nobitex', 'Wallex', 'Ramzinex'];
const DEX_LIST = ['Uniswap', 'Curve', '1inch', 'Balancer', 'Sushi', 'PancakeSwap', 'CoW Swap', 'Paraswap', 'Jupiter', 'Raydium', 'Orca', 'Aerodrome', 'Aave', 'Lido', 'Morpho', 'Pendle', 'Camelot', 'Velodrome', 'Trader Joe', 'Maverick', 'Ambient', 'Fluid', 'Euler', 'Compound', 'Spark', 'Ethena', 'EigenLayer', 'Kamino', 'Marinade', 'Meteora', 'Saber', 'OpenBook', 'Pump.fun', 'Phoenix', 'Lifinity', 'Hyperliquid', 'dYdX', 'GMX', 'Gains Network', 'Lighter', 'Drift', 'Jupiter Perps'];
function renderSettings() {
  const el = $('#v-settings'); if (!el) return;
  const perm = 'Notification' in window ? Notification.permission : 'unsupported', th = curTheme();
  const tog = (id, on, label, hint) => `<div class="srow"><div><b>${label}</b>${hint ? `<div class="muted">${hint}</div>` : ''}</div><label class="sw2"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><span></span></label></div>`;
  const segb = (act, v, l, on) => `<button type="button" class="segb" data-act="${act}" data-v="${v}" aria-pressed="${on}">${l}</button>`;
  el.innerHTML = `<section class="res stagger"><div class="pagehead"><h2>Settings</h2><p class="muted">Saved in this browser only.</p></div>
    <div class="card sset"><h3>Appearance</h3>
      <div class="srow"><div><b>Theme</b></div><div class="seg nm">${segb('theme', 'system', 'System', th === 'system')}${segb('theme', 'light', 'Light', th === 'light')}${segb('theme', 'dark', 'Dark', th === 'dark')}</div></div>
      ${tog('s-motion', motionOn(), 'Animations', 'Turn off for a calmer, faster interface')}
      ${tog('s-img', imagesOn(), 'Load pictures', 'ENS avatars and token logos. Spam tokens never load an image')}</div>
    <div class="card sset"><h3>Alerts</h3>
      ${tog('w-on', WSET.on, 'Watchlist alerts', 'Checked while this app is open. Without a server a browser cannot wake a closed app')}
      ${tog('w-snd', WSET.sound, 'Sound', '<button type="button" class="lnk" data-act="testalert">Play a test</button>')}
      <div class="srow"><div><b>Desktop notifications</b><div class="muted">Shown when the tab is in the background. Some phones allow in-app alerts only</div></div><button type="button" class="act" data-act="notify">${WSET.notify && perm === 'granted' ? 'On' : 'Enable'}</button></div>
      <div class="srow"><div><b>Check every</b></div><select id="w-int">${[30, 60, 120, 300].map((x) => `<option value="${x}" ${WSET.every === x ? 'selected' : ''}>${x < 60 ? x + ' seconds' : x / 60 + ' minutes'}</option>`).join('')}</select></div>
      <div class="srow"><div><b>Balance move above</b><div class="muted">USD, per chain</div></div><input id="w-usd" type="number" min="0" step="100" value="${WSET.minUsd}"></div>
      <h4 class="gap">Tell me about</h4>
      ${ALERT_GROUPS.map((g, i) => tog('a-' + i, !g[1].some((t) => WSET.mute && WSET.mute[t]), g[0], '')).join('')}</div>
    <div class="card sset"><h3>Data</h3>
      <div class="srow"><div><b>Recent searches</b></div><button type="button" class="act" data-act="clearrecent">Clear</button></div>
      <div class="srow"><div><b>Alert feed</b></div><button type="button" class="act" data-act="clearalerts">Clear</button></div>
      <div class="srow"><div><b>Watchlist</b><div class="muted">${getSaved().length} saved</div></div><button type="button" class="act danger" data-act="clearsaved">Remove all</button></div></div>
    <p class="fine">Wallet Sonar talks straight from your browser to public APIs. There is no server and no account.</p></section>`;
}

/* ================= scan controller ================= */
function remember(m) {
  const rec = store.get('ws-recent', []).filter((x) => x.a !== m.addr);
  rec.unshift({ a: m.addr, fam: m.fam, t: (m.labels[0] && m.labels[0].t) || '' }); store.set('ws-recent', rec.slice(0, 8));
  const sv = getSaved(); const i = sv.findIndex((x) => x.a.toLowerCase() === m.addr.toLowerCase());
  if (i >= 0 && !sv[i].t && m.labels[0] && !looksAddr(m.labels[0].t)) { sv[i].t = m.labels[0].t; store.set('ws-saved', sv); renderSaved(); }
}
async function sweepChain(api, addr, ck) {
  try {
    const q = !!EVM[ck].ext;
    const [a, c] = await Promise.allSettled([q ? Promise.reject(Object.assign(new Error('skip'), { status: 0 })) : api.bs(ck, '/addresses/' + addr, 'address'), api.bs(ck, '/addresses/' + addr + '/counters', 'counters', q)]);
    const ad = ok(a), cn = ok(c);
    if (!ad && !cn) { const missing = (q ? [c] : [a, c]).every((r) => r.status === 'rejected' && r.reason.status === 404); return missing ? { tx: 0, bal: 0 } : { err: true }; }
    return { tx: cn ? Number(cn.transactions_count) : 0, bal: ad && ad.coin_balance != null ? units(ad.coin_balance, 18) : 0 };
  } catch { return { err: true }; }
}
async function sweepLight(api, addr, k) {
  const C = LIGHT[k];
  try {
    const [n, b] = await Promise.all([api.rpc(C.rpc, 'eth_getTransactionCount', [addr, 'latest'], C.name + ' nonce', true), api.rpc(C.rpc, 'eth_getBalance', [addr, 'latest'], C.name + ' balance', true)]);
    return { tx: parseInt(n, 16), bal: Number(BigInt(b)) / 1e18 };
  } catch { return { err: true }; }
}
function setTask(m, k, text) { m.tasks = m.tasks || {}; if (text) m.tasks[k] = text; else delete m.tasks[k]; if (S.model === m) renderTasks(); }
/* flagged counterparties are classified once (service or not) before they can count against the wallet */
function ensureCpClass(m) {
  const need = (m.metrics && m.metrics.needCls) || [];
  if (!need.length || !m.x) return;
  m.x.cpClass = m.x.cpClass || {}; m.x.cpBusy = m.x.cpBusy || new Set();
  need.filter((a) => !m.x.cpBusy.has(a)).slice(0, 8).forEach((a) => {
    m.x.cpBusy.add(a);
    classifyAddr(S.api, m.ck, a, S.ctx.sanc, { hub: true }).then((r) => { m.x.cpClass[a] = r; }).catch(() => { m.x.cpClass[a] = null; }).finally(() => refreshExtras(m));
  });
}
function refreshExtras(m) {
  if (S.model !== m || S.mode !== 'scan' || S.lite) return;
  S.view = analyze(m, S.ctx.sanc); ensureCpClass(m);
  $('#scorebox').innerHTML = scoreHtml(); setSticky(); renderPanel(); paintLiveLabels(m);
}
function startExtras(m) {
  if (m.x) return;
  m.x = { funding: null, approvals: null, cps: null, deep: null, gp: undefined, gpCps: null, cl: undefined, pam: undefined };
  const api = S.api, sanc = S.ctx.sanc, rk = S.ctx.rk, evm = m.fam === 'evm', R = () => refreshExtras(m);
  const run = (key, task, p, onOk, onErr) => { setTask(m, key, task); p.then(onOk).catch(onErr || (() => {})).finally(() => { setTask(m, key); R(); }); };
  if (m.fam !== 'btc' && !m.isToken) identify(api, m.addr, m.fam).then((list) => { m.ident = list; const e = S.model === m && $('#idn'); if (e) e.innerHTML = identHtml(list); if (list.length && !m.labels.length && !looksAddr(list[0].n)) { const sv = getSaved(), i = sv.findIndex((x) => x.a.toLowerCase() === m.addr.toLowerCase()); if (i >= 0 && !sv[i].t) { sv[i].t = list[0].n; store.set('ws-saved', sv); renderSaved(); } } }).catch(() => {});
  if (evm && !S.ctx.listsStarted) { S.ctx.listsStarted = true; loadLists(api, rk, R); }
  run('cps', 'Classifying counterparties…', classifyCps(api, m, sanc), (r) => {
    m.x.cps = r;
    if (evm) { const top = r.items.filter((i) => i.type === 'wallet' || i.type === 'contract').slice(0, 5); pool(top, 3, async (it) => { const hits = await goplusAddr(api, it.a, CHAIN_ID[m.ck] || 1).catch(() => null); if (hits) { (m.x.gpCps = m.x.gpCps || []).push({ a: it.a, hits }); R(); } }); }
  }, () => { m.x.cps = { status: 'unavailable', items: [], breakdown: {}, total: 0 }; });
  if (m.fam === 'sol') run('fund', 'Tracing funding origin…', traceFundingSol(api, m, null, (t) => setTask(m, 'fund', t)), (f) => { m.x.funding = f; }, (e) => { m.x.funding = { status: 'unavailable', reason: e.message, hops: [], stop: 'error' }; });
  if (CL_CHAIN[m.fam]) run('cl', 'Checking CryptoLabel…', loadCryptoLabel(api, m.addr, m.fam), (r) => { m.x.cl = r; }, () => { m.x.cl = null; });
  if (PAM_CHAIN[m.fam]) run('pam', 'Checking PublicAML…', loadPublicAml(api, m.addr, m.fam), (r) => { m.x.pam = r; }, () => { m.x.pam = null; });
  if (!evm) return;
  run('gp', 'Checking GoPlus…', loadGoplus(api, m.addr), (r) => { m.x.gp = r; }, () => { m.x.gp = null; });
  run('deep', 'Reading deeper history…', deepRows(api, m.ck, m.addr), (r) => { m.x.deep = r; }, () => { m.x.deep = { rows: m.txs.map((t) => ({ ts: t.ts, dir: t.dir, cp: (t.cp || '').toLowerCase(), val: t.val, ok: t.ok })), complete: false }; });
  run('fund', 'Tracing funding origin…', traceFunding(api, m, sanc, null, (t) => setTask(m, 'fund', t)), (f) => { m.x.funding = f; }, (e) => { m.x.funding = { status: 'unavailable', reason: e.message, hops: [], stop: 'error' }; });
  run('appr', 'Reading approvals…', loadApprovals(api, m, sanc, (t) => setTask(m, 'appr', t)), (a) => { m.x.approvals = a; }, (e) => { m.x.approvals = { status: 'unavailable', reason: e.message, items: [], summary: null }; });
}
async function scan(raw, force) {
  const addr = String(raw || '').trim(), d = detect(addr), id = ++S.scanId;
  if (!d) { msg('That does not look like a wallet address.', true); return; }
  const fam = force || d.fam;
  if (fam === 'dydx') { track(addr); return; }
  if (L.addr.toLowerCase() !== addr.toLowerCase()) { L.isToken = false; L.userFacet = false; L.name = ''; }
  L.addr = addr; L.fam = fam; if (L.nextName) { L.name = L.nextName; L.nextName = ''; }
  msg(''); setMode('scan', true);
  if (d.alt && !force) {
    const t = document.createElement('span'); t.textContent = 'Treating this as Bitcoin.';
    const b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.textContent = 'Scan as Solana'; b.onclick = () => scan(addr, 'sol'); $('#msg').append(t, b);
  }
  $('#q').value = addr; updateDetect(); $('#go').disabled = true;
  document.body.classList.add('has-result'); loadingHtml('Detecting network…');
  try { history.replaceState(null, '', '#s/' + addr); } catch { /* ignore */ }
  S.log = []; S.api = makeApi(S.log); S.tab = 'overview'; S.open = {}; S.still = false; S.model = null;
  const api = S.api;
  try {
    setStatus('Checking sanctions…');
    const sancP = sanctionsFor(api, addr, fam), ctx = { addr, fam, sweep: {}, light: {}, models: {} };
    let first;
    if (fam === 'evm') {
      const keys = coreKeys();
      setStatus('Scanning ' + keys.length + ' main EVM chains…');
      const sw = await Promise.all(keys.map((k) => sweepChain(api, addr, k)));
      if (id !== S.scanId) return;
      keys.forEach((k, i) => { ctx.sweep[k] = sw[i]; });
      let pick = 'eth';
      if (!(ctx.sweep.eth.tx > 0)) { const best = keys.filter((k) => ctx.sweep[k].tx > 0).sort((a, b) => ctx.sweep[b].tx - ctx.sweep[a].tx)[0]; if (best) pick = best; }
      setStatus('Reading wallet data on ' + EVM[pick].name + '…');
      ctx.sanc = await sancP; ctx.rk = makeRk(fam, ctx.sanc); if (id !== S.scanId) return;
      S.ctx = ctx; first = ctx.models[pick] = await loadEvm(api, addr, pick);
    } else {
      setStatus('Reading wallet data…');
      const [m, sanc, sname] = await Promise.all([fam === 'btc' ? loadBtc(api, addr) : loadSol(api, addr), sancP, fam === 'sol' ? solName(api, addr) : Promise.resolve('')]);
      if (sname) m.labels.push({ t: sname, k: 'ens' });
      ctx.sanc = sanc; ctx.rk = makeRk(fam, sanc); first = m; S.ctx = ctx;
    }
    if (id !== S.scanId) return;
    S.ctx = ctx; S.model = first;
    if (L.name && !first.labels.some((l) => l.t.toLowerCase() === L.name)) first.labels.unshift({ t: L.name, k: 'ens' });
    if (/\.eth$/.test(L.name) && !first.ensName) first.ensName = L.name;
    if (!first.ensName) { const e = first.labels.find((l) => l.k === 'ens' && /\.eth$/i.test(l.t)); if (e) first.ensName = e.t; }
    /* Blockscout only marks some contracts as tokens; DexScreener catches the rest (and Solana mints). */
    if (!first.isToken && (fam === 'evm' || fam === 'sol')) {
      setStatus('Checking if this is a token…');
      const pt = await probeToken(api, addr);
      if (id !== S.scanId) return;
      if (pt) {
        first.isToken = true;
        const label = (pt.symbol || pt.name || 'Token') + (pt.name && pt.symbol ? ' · ' + pt.name : '');
        first.kind = fam === 'sol' ? ('Token mint' + (pt.symbol ? ' · ' + pt.symbol : '')) : ('Token contract' + (pt.symbol ? ' · ' + pt.symbol : ''));
        if (label && !(first.labels || []).some((l) => String(l.t).toLowerCase() === label.toLowerCase())) first.labels = [{ t: label, k: 'name' }].concat(first.labels || []);
        first.tokenProbe = pt;
      }
    }
    L.isToken = !!first.isToken; S.view = analyze(first, ctx.sanc);
    renderResult(); remember(first); startExtras(first); renderFacets();
    if (fam === 'evm') sweepExtras(api, addr, ctx, id);
    if (L.isToken && !L.userFacet && fam === 'evm') tokenCheck(addr);
    if (S.log.length && S.log.every((s) => !s.ok)) msg('No data source answered. Check your connection and try again.', true);
    document.title = short(addr, 6, 4) + ' · Wallet Sonar';
  } catch (e) {
    if (id === S.scanId) { renderScanHome(); msg('Something went wrong: ' + e.message, true); }
  } finally { if (id === S.scanId) $('#go').disabled = false; }
}
/* chains with no keyless indexer: built from public RPC reads (balance, a block scan for token activity and approvals), a price source and GoPlus */
async function loadLite(api, addr, k) {
  const C = LIGHT[k], pad = addr.toLowerCase().replace(/^0x/, '').padStart(64, '0');
  const R = (m, p, n) => api.rpc(C.rpc, m, p, C.name + ' ' + n);
  const [bal, nonce, px, gp, ...tb] = await Promise.allSettled([R('eth_getBalance', [addr, 'latest'], 'balance'), R('eth_getTransactionCount', [addr, 'latest'], 'nonce'),
    api.jget('https://api.coingecko.com/api/v3/simple/price?ids=' + C.cg + '&vs_currencies=usd', { name: 'CoinGecko ' + C.sym }), goplusAddr(api, addr, C.id),
    ...C.tokens.map((t) => R('eth_call', [{ to: t[1], data: '0x70a08231' + pad }, 'latest'], t[0] + ' balance'))]);
  const price = ok(px) && ok(px)[C.cg] ? ok(px)[C.cg].usd : NaN;
  let toks = C.tokens.map((t, i) => ({ sym: t[0], addr: t[1], dec: t[2], stable: !!t[3], amt: ok(tb[i]) && ok(tb[i]) !== '0x' ? units(BigInt(ok(tb[i])).toString(), t[2]) : 0 })).filter((t) => t.amt > 0);
  if (toks.some((t) => !t.stable)) {
    try {
      const d = await api.jget('https://api.dexscreener.com/tokens/v1/' + C.dx + '/' + toks.filter((t) => !t.stable).map((t) => t.addr).join(','), { name: 'DexScreener ' + C.name, quiet: true });
      const best = {}; (Array.isArray(d) ? d : []).forEach((p) => { const b = p.baseToken; const l = (p.liquidity && p.liquidity.usd) || 0; if (b && (!best[b.address.toLowerCase()] || l > best[b.address.toLowerCase()].l)) best[b.address.toLowerCase()] = { l, px: Number(p.priceUsd) }; });
      toks.forEach((t) => { const b = best[t.addr.toLowerCase()]; if (b) t.px = b.px; });
    } catch { /* amounts only */ }
  }
  toks = toks.map((t) => ({ ...t, usd: t.stable ? t.amt : Number.isFinite(t.px) ? t.amt * t.px : NaN }));
  let hist = null; try { hist = await liteHistoryIdx(api, addr, k); } catch { /* no index: the archive probe below runs in the background */ }
  if (hist && hist.tokens.length) { const have = new Set(toks.map((t) => t.addr.toLowerCase())); hist.tokens.forEach((t) => { if (!have.has(t.addr.toLowerCase()) && !SPAMISH(t)) toks.push({ ...t, stable: false }); }); }
  const out = { hist, k, ok: !!ok(bal), bal: ok(bal) ? Number(BigInt(ok(bal))) / 1e18 : NaN, nonce: ok(nonce) ? parseInt(ok(nonce), 16) : NaN, price, toks, gp: gp.status === 'fulfilled' ? gp.value : null };
  if (!hist && out.ok) out.histP = liteProbeSafe(api, addr, k).then((h) => { out.hist = h; }).catch(() => {}).finally(() => { out.histDone = true; });
  return out;
}
const SPAMISH = (t) => RE_SPAMTOKEN.test(String(t.sym) + ' ' + String(t.name || ''));
async function switchChain(ck) {
  const ctx = S.ctx; if (!ctx || ctx.fam !== 'evm') return;
  const id = ++S.scanId;
  if (!ctx.models[ck]) { $('#panel').innerHTML = `<div class="loading">${radar}<p>Loading ${esc(EVM[ck].name)}…</p></div>`; ctx.models[ck] = await loadEvm(S.api, ctx.addr, ck); }
  if (id !== S.scanId) return;
  S.model = ctx.models[ck]; S.view = analyze(S.model, ctx.sanc); S.still = true; renderResult(); startExtras(S.model);
}
function exportReport() {
  const { model: m, view: v } = S; if (!m) return; const x = m.x || {};
  const rep = { tool: 'Wallet Sonar', generatedAt: new Date().toISOString(), address: m.addr, chain: m.chain, kind: m.kind, labels: m.labels.map((l) => l.t), score: v.sc.score, verdict: v.sc.verdict, confidence: v.sc.confLabel, findings: v.sc.findings, checks: v.checks, balance: { amount: m.bal, symbol: m.sym, usd: v.usdVal }, transactionCount: m.txCount ?? null, metrics: m.metrics || null, funding: x.funding ? { status: x.funding.status, stop: x.funding.stop, partial: x.funding.partial, hops: x.funding.hops } : null, approvals: x.approvals ? { status: x.approvals.status, summary: x.approvals.summary, items: x.approvals.items } : null, counterparties: x.cps ? x.cps.items : null, recentTransactions: m.txs.slice(0, 25), sources: S.log };
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(rep, null, 2)], { type: 'application/json' }));
  a.download = 'sonar-' + short(m.addr, 6, 4).replace('…', '-') + '.json'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function toggleSaveAddr(a, fam, label, ch) {
  if (isSaved(a)) { removeSaved(a); toast('Removed from watchlist'); } else { addSaved(a, fam, label, ch); toast('Watching ' + short(a, 6, 4)); }
  const b = $('#save'); if (b) { const on = isSaved(a); b.setAttribute('aria-pressed', on); b.textContent = on ? 'Watching' : 'Watch'; }
}
async function copyText(v, cb) { try { await navigator.clipboard.writeText(v); cb(true); } catch { cb(false); } }

/* The network-conditions strip was removed from the top of the page. Network data still appears in Details. */
let pulseAt = 0;
function pulse() { pulseAt = Date.now(); }


/* ================= events ================= */
$('#f').addEventListener('submit', (e) => { e.preventDefault(); submit(); });
$('#q').addEventListener('input', (e) => { updateDetect(); if (e.inputType === 'insertFromPaste' && (detect($('#q').value.trim()) || RE_NAME.test($('#q').value.trim()))) submit(); });
document.addEventListener('submit', (e) => { if (e.target.id === 'wadd-f') { e.preventDefault(); watchAdd($('#w-add').value); } });
document.addEventListener('keydown', (e) => {
  const tag = (e.target.tagName || '').toLowerCase();
  if (e.key === '/' && tag !== 'input' && tag !== 'textarea' && tag !== 'select') { e.preventDefault(); $('#q').focus(); $('#q').select(); }
  if (e.key === 'Escape' && document.activeElement === $('#q')) $('#q').blur();
  if (S.mode === 'scan' && S.model && e.target.getAttribute && e.target.getAttribute('role') === 'tab' && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
    const Tb = tabsFor(S.model), i = Tb.findIndex((t) => t[0] === S.tab), n = (i + (e.key === 'ArrowRight' ? 1 : Tb.length - 1)) % Tb.length;
    S.tab = Tb[n][0]; renderPanel(); $('#tab-' + S.tab).focus();
  }
});
document.addEventListener('toggle', (e) => { const f = e.target.dataset && e.target.dataset.fold; if (f) S.open[f] = e.target.open; }, true);
document.addEventListener('change', (e) => {
  const id = e.target.id;
  if (id === 'w-on') { WSET.on = e.target.checked; saveW(); renderSettings(); if (WSET.on) watchTick(true); }
  else if (id === 'w-int') { WSET.every = Number(e.target.value); saveW(); }
  else if (id === 'w-usd') { WSET.minUsd = Math.max(0, Number(e.target.value) || 0); saveW(); }
  else if (id === 'w-snd') { WSET.sound = e.target.checked; saveW(); if (WSET.sound) chime('good'); }
  else if (id === 's-motion') { store.set('ws-motion', e.target.checked); applyMotion(); }
  else if (id === 's-img') { store.set('ws-img', e.target.checked); toast(e.target.checked ? 'Pictures on' : 'Pictures off. Reload results to see the change.'); }
  else if (/^a-\d+$/.test(id)) { const grp = ALERT_GROUPS[Number(id.slice(2))]; WSET.mute = WSET.mute || {}; grp[1].forEach((t) => { if (e.target.checked) delete WSET.mute[t]; else WSET.mute[t] = true; }); saveW(); }
});
document.addEventListener('click', (e) => {
  const nav = e.target.closest('[data-nav]');
  if (nav) {
    const k = nav.dataset.nav;
    if (k === 'scan') { if (PAGE[S.mode] === 'lookup') { $('#q').focus(); $('#q').select(); } else setMode(S.lastLookup || 'scan'); }
    else setMode(k);
    return;
  }
  const el = e.target.closest('[data-act]'); if (!el) return;
  const act = el.dataset.act, a = el.dataset.a, fam = el.dataset.fam || undefined;
  if (act === 'open') openAddr(a, 'scan', fam);
  else if (act === 'ltab') liteTab(el.dataset.tab);
  else if (act === 'atab') altTab(el.dataset.tab);
  else if (act === 'altchip') altPick(Number(el.dataset.i));
  else if (act === 'sopen') openAddr(a, PAGE[S.mode] === 'lookup' ? S.mode : 'scan', fam);
  else if (act === 'lookup') { $('#q').value = a; updateDetect(); lookup(a); }
  else if (act === 'facet') {
    const f = el.dataset.f; L.userFacet = true; window.scrollTo({ top: 0 });
    if (f === 'scan') { if (S.model && S.model.addr.toLowerCase() === L.addr.toLowerCase()) setMode('scan'); else scan(L.addr); }
    else if (f === 'track') { if (T.addr && T.addr.toLowerCase() === L.addr.toLowerCase()) setMode('track'); else track(L.addr); }
    else if (f === 'token') { if (K.m && K.m.addr.toLowerCase() === L.addr.toLowerCase()) setMode('token'); else tokenCheck(L.addr); }
  }
  else if (act === 'gosettings') setMode('settings');
  else if (act === 'theme') { setTheme(el.dataset.v); renderSettings(); }
  else if (act === 'testalert') { chime('good'); toast('This is how alerts sound'); }
  else if (act === 'clearrecent') { store.set('ws-recent', []); toast('Recent searches cleared'); }
  else if (act === 'clearsaved') { if (confirm('Remove every saved address?')) { store.set('ws-saved', []); store.set('ws-snaps', {}); Object.keys(snaps).forEach((k) => delete snaps[k]); renderSaved(); renderSettings(); } }
  else if (act === 'topen') tokenCheck(a);
  else if (act === 'tab') { S.tab = el.dataset.tab; renderPanel(); enter($('#panel')); }
  else if (act === 'ttab') { T.tab = el.dataset.tab; renderTrack(); enter($('#v-track .panel')); }
  else if (act === 'vf') { T.vf = el.dataset.v; renderTrack(); }
  else if (act === 'chain') switchChain(el.dataset.ck);
  else if (act === 'lite') showLite(el.dataset.ck);
  else if (act === 'copy') copyText(el.dataset.v, (okc) => { const old = el.textContent; el.textContent = okc ? 'Copied' : 'Press Ctrl+C'; setTimeout(() => { el.textContent = old; }, 1400); });
  else if (act === 'save') { const m = S.model; if (m) toggleSaveAddr(m.addr, m.fam, (m.labels[0] && m.labels[0].t) || '', S.ctx.fam === 'evm' ? Object.keys(S.ctx.sweep).filter((k) => S.ctx.sweep[k].tx > 0).sort((x, y) => S.ctx.sweep[y].tx - S.ctx.sweep[x].tx).slice(0, 3) : []); }
  else if (act === 'savea') toggleSaveAddr(a, fam, '', T.sweep ? Object.keys(T.sweep).filter((k) => T.sweep[k] && T.sweep[k].tx > 0).sort((x, y) => T.sweep[y].tx - T.sweep[x].tx).slice(0, 3) : []);
  else if (act === 'share') { const addr = L.addr; const url = location.origin + location.pathname + '#' + (S.mode === 'track' ? 't/' : S.mode === 'token' ? 'k/' : 's/') + addr; copyText(url, (okc) => toast(okc ? 'Link copied' : url)); }
  else if (act === 'export') exportReport();
  else if (act === 'funding-more') {
    const m = S.model, f = m.x && m.x.funding; if (!f) return;
    setTask(m, 'fund', 'Tracing further…'); refreshExtras(m);
    (m.fam === 'sol' ? traceFundingSol(S.api, m, f, (t) => setTask(m, 'fund', t)) : traceFunding(S.api, m, S.ctx.sanc, f, (t) => setTask(m, 'fund', t))).catch(() => { f.status = 'partial'; }).finally(() => { setTask(m, 'fund'); refreshExtras(m); });
  }
  else if (act === 'remove') { const k = el.dataset.list === 'saved' ? 'ws-saved' : 'ws-recent'; store.set(k, store.get(k, []).filter((x) => x.a !== a)); renderScanHome(); }
  else if (act === 'dismiss-ios') { store.set('ws-ios-dismissed', true); renderScanHome(); }
  else if (act === 'wtrack') { setMode('track', true); openAddr(a, 'track', fam); }
  else if (act === 'wscan') openAddr(a, 'scan', fam);
  else if (act === 'wdel') { removeSaved(a); renderWatch(); }
  else if (act === 'wpause') { const sv = getSaved(), i = sv.findIndex((x) => x.a === a); if (i >= 0) { sv[i].w = sv[i].w === 0 ? 1 : 0; store.set('ws-saved', sv); renderWatch(); } }
  else if (act === 'setowner') {
    const cur = (getSaved().find((x) => x.a.toLowerCase() === a.toLowerCase()) || {}).o || '', known = ownerNames();
    const n = prompt('Owner name for this wallet (empty removes it)' + (known.length ? '\nExisting: ' + known.join(', ') : ''), cur);
    if (n !== null) { if (!isSaved(a)) { const d = detect(a); addSaved(a, d ? d.fam : 'evm', '', []); } setOwner(a, n); toast(n.trim() ? 'Added to ' + n.trim() : 'Owner removed'); }
  }
  else if (act === 'ownerworth') refreshWorth(el.dataset.o);
  else if (act === 'ownerrename') { const o = el.dataset.o, n = prompt('New name for this owner', o); if (n && n.trim()) { const sv = getSaved(); sv.forEach((x) => { if (x.o === o) x.o = n.trim().slice(0, 24); }); store.set('ws-saved', sv); renderWatch(); } }
  else if (act === 'rename') { const sv = getSaved(), i = sv.findIndex((x) => x.a === a); if (i >= 0) { const n = prompt('Name for this address', sv[i].t || ''); if (n !== null) { sv[i].t = n.trim().slice(0, 30); store.set('ws-saved', sv); renderSaved(); renderWatch(); } } }
  else if (act === 'notify') askNotify().then(renderSettings);
  else if (act === 'checknow') { watchTick(true); toast('Checking now'); }
  else if (act === 'clearalerts') { alerts = []; store.set('ws-alerts', alerts); if (S.mode === 'settings') toast('Alert feed cleared'); else renderWatch(); }
  else if (act === 'bell') setMode('watch');
});

/* ================= public-RPC chains, drawn exactly like every other chain =================
   BNB Chain, Avalanche, Sonic, Cronos, Berachain and opBNB have no keyless explorer index. They get the SAME page as every other chain:
   score, four stats, and the tabs Overview, Funding, Approvals, Activity, Counterparties, Holdings, Details.
   What is shown comes from a public node (balance, a scan of recent blocks), an optional history source (LIGHT[k].hist) and GoPlus. */
const LITE_ORDER = [['overview', 'Overview'], ['funding', 'Funding'], ['approvals', 'Approvals'], ['activity', 'Activity'], ['counterparties', 'Counterparties'], ['holdings', 'Holdings'], ['details', 'Details']];
const ENT_TYPE = { Exchange: 'cex', Bridge: 'bridge', DEX: 'defi', DeFi: 'defi', Flagged: 'scam', 'Perp venue': 'defi' };
const entTypeOf = (a, ck) => {
  const kn = knownAddr(a, ck);
  if (kn && kn.kind !== 'flagged') return { type: kn.type, sub: kn.sub, name: kn.name, role: kn.role, label: knownLabel(kn), conf: kn.conf, src: kn.src, where: kn.where, unverified: kn.unverified };
  const e = knownEntity(a, ck); return e ? { type: ENT_TYPE[e.t] || 'wallet', label: e.n + (e.label && e.label !== e.n ? ' · ' + e.label : ''), name: e.n, conf: 'list', src: 'Label snapshot' } : { type: 'wallet', label: '' };
};
const scanLine = (L) => { const sc = L.scan; if (!sc) return '<p class="fine"><i class="ld"></i> Scanning recent blocks through a public node…</p>'; if (sc.status === 'fail') return `<p class="fine">The public node refused the block scan (${esc(sc.fail || 'no answer')}), so token activity and approvals are unavailable right now.</p>`; return `<p class="fine">Public node scan: the latest ${esc(nf(sc.scanned, 0))} blocks (about ${sc.days >= 1 ? esc(nf(sc.days, 1)) + ' days' : esc(nf(sc.days * 24, 1)) + ' hours'}). Older activity is not reachable without an indexer.${sc.limited ? ' This node caps each request at about ' + esc(nf(sc.span, 0)) + ' blocks.' : ''}${sc.fail ? ' The scan stopped early: ' + esc(sc.fail) + '.' : ''}</p>`; };
function liteTokens(L) {
  const base = L.toks.slice(), seen = new Set(base.map((t) => t.addr.toLowerCase()));
  ((L.scan && L.scan.held) || []).forEach((t) => { if (!seen.has(t.addr.toLowerCase())) base.push(t); });
  return base;
}
function liteRows(k, L) {
  const C = LIGHT[k], out = [];
  ((L.hist && L.hist.recent) || []).forEach((t) => out.push({ id: t.hash, ts: t.ts, dir: t.dir, cp: t.cp, val: t.val, sym: C.sym, kind: 'Native', ok: t.ok, fee: 0 }));
  ((L.scan && L.scan.rows) || []).forEach((r) => out.push({ id: r.tx, ts: r.ts, dir: r.dir, cp: r.cp, val: r.amt, sym: r.sym, kind: 'Token', ok: true, fee: 0 }));
  return out.sort((x, y) => y.ts - x.ts);
}
/* shape the funding result like the full trace so the same renderer draws it */
function liteFunding(k, L) {
  const C = LIGHT[k], f = L.fund; if (!f) return undefined;
  const hops = f.hops.map((h, i) => ({ addr: h.addr, depth: i, entity: i === 0 ? { type: 'wallet', label: '' } : entTypeOf(h.addr, k), fundedBy: h.by ? { value: h.by.val, asset: h.by.sym || C.sym, ts: h.by.ts, tx: '' } : undefined }));
  const last = hops[hops.length - 1], stop = f.stop === 'entity' ? (['cex', 'defi', 'bridge', 'scam', 'mixer'].includes(last.entity.type) ? last.entity.type : last.entity.sub === 'market maker' ? 'mm' : 'hub') : f.stop === 'none' ? 'no-incoming' : f.stop;
  return { status: 'ok', hops, stop, partial: f.hops.some((h) => h.by && h.by.partial), reason: '' };
}
function liteApprovals(L) {
  const sc = L.scan; if (!sc) return undefined;
  if (sc.status === 'fail') return { status: 'unavailable', reason: 'The public node refused the block scan (' + (sc.fail || 'no answer') + ').', items: [], summary: null };
  const items = sc.appr.map((x) => { const e = entTypeOf(x.spender); return { token: x.token, tokenName: x.sym, sym: x.sym, spender: { addr: x.spender, label: e.label, type: e.type, known: false }, amountRaw: x.raw, dec: x.dec, unlimited: x.unlimited, veryHigh: false, nftAll: false, checked: true, risk: x.unlimited || e.type === 'scam' ? 'high' : 'low', ts: x.ts }; });
  const c = (r) => items.filter((x) => x.risk === r).length, level = !items.length ? 'None' : c('high') ? 'High' : 'Low';
  return { status: 'ok', reason: 'Only approvals inside the scanned window are visible.', items, summary: { total: items.length, unlimited: items.filter((x) => x.unlimited).length, high: c('high'), medium: 0, low: c('low'), level, cls: level === 'High' ? 'bad' : 'good' } };
}
function liteModel(k, L) {
  const C = LIGHT[k], rows = liteRows(k, L), toks = liteTokens(L);
  return { fam: 'evm', ck: k, chain: C.name, addr: S.ctx.addr, sym: C.sym, txs: rows.filter((r) => r.kind === 'Native').map((r) => ({ ...r })), rows, extra: [],
    tokens: toks.map((t) => ({ name: t.name || t.sym, sym: t.sym, amt: t.amt, usd: t.usd, spam: false, why: [], icon: '' })), tokenNote: 'A short list of major tokens is always read. Tokens the wallet received inside the scanned window are added, and look-alike spam names are hidden.',
    x: { funding: liteFunding(k, L), approvals: liteApprovals(L) } };
}
/* the same scoring rules as the full chains, over the evidence this view has */
function liteDerive(k, L, fm) {
  const sanc = S.ctx.sanc || {}, F = [], Cs = [], ev = { have: 0 };
  const chk = (group, name, status, detail, w) => { Cs.push({ group, name, status, detail }); if (['pass', 'fail', 'warn'].includes(status)) ev.have += w || 0; };
  const hit = !!(sanc.ofacHit || sanc.oracle), blind = !hit && (!sanc.ofacOk || sanc.oracle === undefined), sOk = hit || !blind;
  chk('sanctions', 'Sanctions lists', hit ? 'fail' : sOk ? 'pass' : 'unknown', hit ? 'The address is on a sanctions list.' : sOk ? 'Not on the sanctions lists.' : 'A sanctions source could not be read.', 2);
  if (hit) F.push({ sev: 'critical', group: 'sanctions', title: 'Address is on a sanctions list', detail: '' });
  if (L.gp === null) chk('knownbad', 'GoPlus address flags', 'unknown', 'GoPlus did not answer.', 2);
  else { chk('knownbad', 'GoPlus address flags', L.gp.length ? 'fail' : 'pass', L.gp.length ? L.gp.map((h) => h.label).join(', ') : 'No malicious flags.', 2); L.gp.forEach((h) => F.push({ sev: h.sev === 'critical' ? 'critical' : h.sev === 'high' ? 'high' : 'medium', group: 'knownbad', title: h.label, detail: 'Reported by GoPlus.' })); }
  const ap = fm.x.approvals;
  if (!ap) chk('approvals', 'Approval risk', 'unknown', 'Still scanning.', 0);
  else if (ap.status === 'unavailable') chk('approvals', 'Approval risk', 'unknown', ap.reason, 0);
  else { chk('approvals', 'Approval risk', ap.summary.level === 'High' ? 'warn' : 'pass', ap.summary.total ? ap.summary.total + ' active, ' + ap.summary.unlimited + ' unlimited.' : 'No active approvals in the window.', 2); if (ap.summary.unlimited) F.push({ sev: 'medium', group: 'exposure', title: ap.summary.unlimited + ' unlimited approval' + (ap.summary.unlimited === 1 ? '' : 's'), detail: 'A spender can move all of that token. Check the Approvals tab.' }); }
  const n = fm.rows.length;
  chk('behaviour', 'Behaviour patterns', n >= 10 ? 'pass' : 'unknown', n >= 10 ? 'Nothing unusual in ' + n + ' recent transfers.' : 'Too little data.', n >= 10 ? 1 : 0);
  const fu = fm.x.funding;
  if (fu && fu.hops.length > 1) { const bad = fu.hops.slice(1).find((h) => ['scam', 'sanctioned', 'mixer'].includes(h.entity.type)); chk('origin', 'Funding origin', bad ? 'fail' : 'pass', bad ? 'Funds trace back to ' + (bad.entity.label || 'a flagged address') + '.' : 'No flagged address on the traced path.', 1); if (bad) F.push({ sev: 'high', group: 'origin', title: 'Funded from a flagged address', detail: bad.entity.label || '' }); }
  else chk('origin', 'Funding origin', 'unknown', fu ? 'No funding source could be identified.' : 'Still tracing.', 0);
  const conf = ev.have, confLabel = conf >= 8 ? 'High' : conf >= 5 ? 'Medium' : 'Low', worst = F.reduce((a, f) => Math.max(a, SEV[f.sev]), 0), sanctioned = F.some((f) => f.group === 'sanctions');
  let score = 100 - F.reduce((a, f) => a + SEV[f.sev], 0);
  if (!(L.nonce > 0) && !fm.rows.length && !F.length) score = null;
  else { let cap = 100; if (worst >= SEV.critical) cap = 10; else if (worst >= SEV.high) cap = 45; else if (worst >= SEV.medium) cap = 72; if (blind || confLabel === 'Low') cap = Math.min(cap, 60); else if (confLabel === 'Medium') cap = Math.min(cap, 85); score = Math.max(0, Math.min(cap, score)); if (sanctioned) score = 0; }
  let level, verdict;
  if (score === null) { level = 'mute'; verdict = 'No activity'; } else if (sanctioned) { level = 'bad'; verdict = 'Sanctioned'; } else if (worst >= SEV.critical) { level = 'bad'; verdict = 'Critical risk'; } else if (worst >= SEV.high) { level = 'bad'; verdict = 'High risk'; } else if (worst >= SEV.medium) { level = 'warn'; verdict = 'Elevated'; } else if (blind || confLabel === 'Low') { level = 'mute'; verdict = 'Unverified'; } else if (score >= 90 && confLabel === 'High') { level = 'good'; verdict = 'Clean'; } else { level = 'good'; verdict = 'Low risk'; }
  const groups = GROUPS.map(([g, label]) => { const cs = Cs.filter((c) => c.group === g), answered = cs.some((c) => ['pass', 'fail', 'warn'].includes(c.status)), pen = F.filter((f) => f.group === g).reduce((a, f) => a + SEV[f.sev], 0); return { id: g, label, value: answered || pen ? Math.max(0, 100 - pen) : null, bad: pen >= SEV.high }; });
  const times = fm.rows.map((r) => r.ts).filter(Boolean);
  return { sc: { score, level, verdict, conf, confLabel, findings: F.sort((a, b) => SEV[b.sev] - SEV[a.sev]), groups, pending: !L.scan || !L.fund }, checks: Cs, times };
}
function liteScoreHtml(d, fm) {
  const sc = d.sc, ap = fm.x.approvals;
  const apLine = !ap ? '<div class="sub">Approvals <i class="ld"></i></div>' : ap.status === 'unavailable' ? '<div class="sub">Approvals unavailable</div>' : `<div class="sub">Approval risk <b class="lvl ${ap.summary.cls}">${esc(ap.summary.level)}</b></div>`;
  return `${ring(sc.score, sc.level, sc.pending, true)}<div class="sbody"><div class="verdict">${esc(sc.verdict)}</div><div class="sub">Clean score</div><div class="conf ${sc.confLabel.toLowerCase()}" title="How many independent sources answered. Without enough evidence a wallet cannot be called clean.">${sc.confLabel} confidence<span class="evid"><i style="width:${Math.min(100, sc.conf * 10)}%"></i></span></div>${sc.pending ? '<div class="sub"><i class="ld"></i>refining</div>' : ''}${apLine}</div>`;
}
function liteActTable(k, rows, sanc) {
  if (!rows.length) return '<p class="muted">No transactions found in what could be read.</p>';
  const C = LIGHT[k];
  const tr = rows.slice(0, 25).map((t) => {
    const listed = t.cp && (sanc.sets || []).some((s) => s.has(key(t.cp, 'evm'))), sign = t.dir === 'in' ? '+' : '−';
    return `<tr><td class="muted">${esc(ago(t.ts))}</td><td><span class="dir ${t.dir}">${ARROW[t.dir]}${t.dir === 'in' ? 'In' : 'Out'}</span></td><td>${t.cp ? cpBtn({ fam: 'evm' }, t.cp) : '—'}${listed ? ' <span class="pill bad">sanctioned</span>' : ''}</td><td class="r num v-${t.dir}">${Number.isFinite(t.val) ? sign + nf(t.val, t.val < 1 ? 5 : 3) + ' ' + esc(t.sym) : '—'}</td><td class="muted">${esc(t.kind)}</td><td class="mono">${t.id ? `<a href="${esc(C.ex + '/tx/' + t.id)}" target="_blank" rel="noopener noreferrer">${esc(short(t.id, 6, 4))}</a>` : '—'}</td></tr>`;
  }).join('');
  return `<div class="tw"><table class="hov"><thead><tr><th>When</th><th>Direction</th><th>Counterparty</th><th class="r">Value</th><th>Type</th><th>Hash</th></tr></thead><tbody>${tr}</tbody></table></div>${rows.length > 25 ? `<div class="more">Showing 25 of ${rows.length} loaded.</div>` : ''}`;
}
function liteCps(fm) {
  const mp = new Map(); fm.rows.forEach((r) => { if (!r.cp) return; const e = mp.get(r.cp.toLowerCase()) || { a: r.cp, n: 0, ...entTypeOf(r.cp) }; e.n++; mp.set(r.cp.toLowerCase(), e); });
  const items = [...mp.values()].sort((a, b) => b.n - a.n).slice(0, 20), br = {}; items.forEach((x) => { br[x.type] = (br[x.type] || 0) + x.n; });
  return { items, breakdown: br, total: items.reduce((a, x) => a + x.n, 0) };
}
function litePanel(k, L, d, fm, tab) {
  const C = LIGHT[k], sanc = S.ctx.sanc || {}, sc = d.sc;
  if (tab === 'overview') {
    const F = sc.findings;
    return `<div class="stack"><div><h3>Risk profile</h3>${groupsHtml(sc.groups)}</div>
      <div>${F.length ? `<h3>What we found</h3><ul class="finds">${F.map((f) => `<li class="sev-${f.sev}"><span class="sv">${sevName[f.sev]}</span><div><b>${esc(f.title)}</b>${f.detail ? `<div class="d">${esc(f.detail)}</div>` : ''}</div></li>`).join('')}</ul>` : `<div class="allgood"><b>${sc.pending ? 'No red flags so far' : 'No red flags found'}</b><span>${sc.confLabel === 'Low' ? 'But the evidence is thin. See the note below.' : 'Across ' + d.checks.filter((c) => ['pass', 'fail', 'warn'].includes(c.status)).length + ' checks that answered.'}</span></div>`}</div>
      ${fold('chk', 'All checks', checksHtml(d), false, d.checks.length)}
      <div>${sc.confLabel === 'Low' ? '<p class="fine">Too few independent sources answered, so this address cannot be called clean. A flag-free result here means "nothing found", not "safe".</p>' : ''}<p class="fine">${esc(C.name)} has no keyless explorer index. What is shown comes from a public node, a scan of its recent blocks and GoPlus; labels for counterparties come from the built-in snapshot only.</p>${scanLine(L)}<p class="fine">Scores are heuristics from public data. They never prove innocence or guilt.</p></div></div>`;
  }
  if (tab === 'funding') return `<div><h3>Funded by</h3>${fundingHtml(fm)}</div>`;
  if (tab === 'approvals') return `<div><h3>Token approvals</h3>${approvalsHtml(fm)}${scanLine(L)}</div>`;
  if (tab === 'activity') return `<div class="stack"><div><h3>Money flow in the loaded sample</h3>${fm.txs.length ? flowSvg(fm) : `<p class="muted">${esc(C.name)} native-coin transfers are not logged by public nodes, so only token transfers are listed below.</p>`}</div>${fold('act-chart', 'Activity over time', bars(fm.rows), false)}<div><h3>Recent transactions</h3>${liteActTable(k, fm.rows, sanc)}</div>${scanLine(L)}</div>`;
  if (tab === 'counterparties') {
    const c = liteCps(fm); if (!c.items.length) return '<p class="muted">No counterparties in the loaded sample.</p>';
    const { segs, legend } = cpBar(c);
    const rows = c.items.map((x) => `<tr><td><span class="ent">${entIcon(x.a, x.label, 22)}${cpBtn({ fam: 'evm' }, x.a)}</span>${x.label ? ` <span class="muted">${esc(x.label)}</span>` : ''}${howHtml(x)}</td><td>${pillT(x.type, x.sub, x.likely)}</td><td class="r num">${x.n} tx</td></tr>`).join('');
    return `<div class="stack"><div><h3>Who this wallet deals with (top ${c.items.length} by transfers)</h3><div class="sbar">${segs}</div><div class="legend">${legend}</div></div><div>${fold('cp-list', 'Counterparties', `<div class="tw"><table class="hov"><thead><tr><th>Address</th><th>Category</th><th class="r">Activity</th></tr></thead><tbody>${rows}</tbody></table></div>`, true, c.items.length)}</div><p class="fine">Categories come from the built-in label snapshot only. Unlabeled addresses show as Wallet, not as safe.</p></div>`;
  }
  if (tab === 'holdings') return `<div><h3>Token holdings</h3>${holdings(fm)}${scanLine(L)}</div>`;
  const sc2 = L.scan, hs = L.hist ? L.hist.source + (L.hist.probe ? ' (outgoing transactions and first funding only)' : '') : L.histP && !L.histDone ? 'looking…' : probeNote[k] ? 'unavailable: ' + probeNote[k] : 'none without a key';
  const nodes = C.rpc.map((u) => new URL(u).host).join(', ');
  return `<div class="stack"><div><h3>Where this view comes from</h3><div class="kv"><div><span>Chain</span><span class="num">${esc(C.name)} (id ${C.id})</span></div><div><span>Public nodes</span><span class="num">${esc(nodes)}</span></div><div><span>Native history</span><span class="num">${esc(hs)}</span></div><div><span>Block scan</span><span class="num">${sc2 && sc2.status === 'ok' ? esc(nf(sc2.scanned, 0)) + ' blocks · ' + (sc2.calls || 0) + ' calls' : sc2 ? 'failed: ' + esc(String(sc2.fail || '').slice(0, 70)) : 'running'}</span></div></div></div>${srcFold(k)}<div class="acts"><a class="act" href="${esc(C.ex + '/address/' + S.ctx.addr)}" target="_blank" rel="noopener noreferrer">Open on ${esc(new URL(C.ex).host)} ↗</a></div></div>`;
}
function liteRender() {
  const k = S.lite, L = S.liteL; if (!k || !L) return;
  const C = LIGHT[k], fm = liteModel(k, L), d = liteDerive(k, L, fm), tab = S.liteTab || 'overview';
  const sb = $('#scorebox'); if (sb) sb.innerHTML = liteScoreHtml(d, fm);
  const eb = $('#idrow .eyebrow'); if (eb) eb.textContent = C.name + ' · Address';
  /* the pills and links under the address belong to the chain that was open before; make them describe this chain */
  const pl = $('#idrow .pills'); if (pl) { pl.querySelectorAll('.lnkp, .litep').forEach((e) => e.remove()); const nt = liteTokens(L).length; if (nt) pl.insertAdjacentHTML('beforeend', `<span class="pill litep">${nt} token${nt === 1 ? '' : 's'}</span>`); }
  const stk = $('#sticky'); if (stk) stk.innerHTML = stickyHtml(S.ctx.addr, d.sc.score, d.sc.level, d.sc.verdict, Number.isFinite(L.bal) ? nf(L.bal, 4) + ' ' + C.sym : '');
  const ac = $('#idrow .acts'); if (ac) { ac.querySelectorAll('a.act').forEach((e) => e.remove()); ac.insertAdjacentHTML('beforeend', `<a class="act" href="${esc(C.ex + '/address/' + S.ctx.addr)}" target="_blank" rel="noopener noreferrer">${esc(new URL(C.ex).host.replace(/^www\./, ''))} ↗</a>`); }
  const toks = liteTokens(L), worth = (Number.isFinite(L.bal) && Number.isFinite(L.price) ? L.bal * L.price : 0) + toks.reduce((a, t) => a + (Number.isFinite(t.usd) ? t.usd : 0), 0), tokUsd = toks.reduce((a, t) => a + (Number.isFinite(t.usd) ? t.usd : 0), 0);
  const stats = [['Balance', Number.isFinite(L.bal) ? nf(L.bal, 4) + ' ' + C.sym : '—', Number.isFinite(L.bal * L.price) ? usd(L.bal * L.price) + (tokUsd > 0 ? ' + ' + usd(tokUsd) + ' in tokens' : '') : 'price unavailable'], ['Transactions', Number.isFinite(L.nonce) ? nf(L.nonce, 0) : '—', 'sent (outgoing count)'], ['Last active', d.times.length ? ago(Math.max(...d.times)) : '—', d.times.length ? dstr(Math.max(...d.times)) : 'none loaded'], ['Fees paid', '—', 'not read on this chain']];
  void worth;
  const st = $('#out .stats'); if (st) { st.hidden = false; st.innerHTML = stats.map((t) => `<div class="stat"><div class="k">${t[0]}</div><div class="v num">${esc(t[1])}</div><div class="s">${esc(t[2])}</div></div>`).join(''); }
  const cnt = { funding: fm.x.funding ? Math.max(0, fm.x.funding.hops.length - 1) : null, approvals: fm.x.approvals && fm.x.approvals.items ? fm.x.approvals.items.length : null, activity: fm.rows.length, counterparties: liteCps(fm).items.length, holdings: fm.tokens.length };
  const loading = { funding: !fm.x.funding, approvals: !fm.x.approvals, counterparties: !L.scan && !L.hist };
  const tb = $('#tabs'); if (tb) { tb.hidden = false; tb.innerHTML = LITE_ORDER.map(([t, l]) => `<button type="button" role="tab" id="tab-${t}" aria-selected="${t === tab}" aria-controls="panel" tabindex="${t === tab ? 0 : -1}" data-act="ltab" data-tab="${t}">${l}${loading[t] ? '<i class="ld"></i>' : (cnt[t] ? `<span class="n">${cnt[t]}</span>` : '')}</button>`).join(''); }
  const p = $('#panel'); p.innerHTML = litePanel(k, L, d, fm, tab); p.setAttribute('aria-labelledby', 'tab-' + tab);
}
async function priceFound(api, C, held) {
  if (!held.length) return;
  try {
    const d = await api.jget('https://api.dexscreener.com/tokens/v1/' + C.dx + '/' + held.map((t) => t.addr).slice(0, 30).join(','), { name: 'DexScreener ' + C.name, quiet: true });
    const best = {}; (Array.isArray(d) ? d : []).forEach((p) => { const b = p.baseToken, l = (p.liquidity && p.liquidity.usd) || 0; if (b && (!best[b.address.toLowerCase()] || l > best[b.address.toLowerCase()].l)) best[b.address.toLowerCase()] = { l, px: Number(p.priceUsd), name: b.name }; });
    held.forEach((t) => { const b = best[t.addr.toLowerCase()]; if (b) { t.px = b.px; t.usd = t.amt * b.px; t.name = b.name; t.liq = b.l; } });
  } catch { /* amounts only */ }
}
async function showLite(k) {
  const ctx = S.ctx; if (!ctx || ctx.fam !== 'evm' || !LIGHT[k]) return;
  S.lite = k; const tok = S.liteTok = (S.liteTok || 0) + 1; S.liteL = null;
  const c = $('#chips'); if (c) c.innerHTML = chipsInner(ctx, S.model);
  const sb = $('#scorebox'); if (sb) sb.innerHTML = `${ring(null, 'mute', true, false)}<div class="sbody"><div class="verdict">Reading…</div><div class="sub">${esc(LIGHT[k].name)}</div></div>`;
  const stk0 = $('#sticky'); if (stk0) stk0.innerHTML = stickyHtml(ctx.addr, null, '', '', '');
  ['.stats', '#tabs', '#bg'].forEach((q) => { const e = $('#out ' + q); if (e) e.hidden = true; });
  $('#panel').innerHTML = `<div class="loading">${radar}<p>Reading ${esc(LIGHT[k].name)}…</p></div>`;
  const L = await loadLite(S.api, ctx.addr, k);
  if (S.liteTok !== tok || S.lite !== k) return;
  S.liteL = L; S.liteTab = 'overview'; liteRender();
  const again = () => { if (S.liteTok === tok && S.lite === k && S.liteL === L) liteRender(); };
  L.scanP = rpcScan(S.api, k, ctx.addr, () => {}).then(async (r) => { r.held = r.held.filter((t) => !SPAMISH(t)); await priceFound(S.api, LIGHT[k], r.held); r.held = r.held.filter((t) => !SPAMISH(t)); L.scan = r; }).catch((e) => { L.scan = { status: 'fail', fail: e.message, rows: [], held: [], appr: [], scanned: 0, days: 0 }; }).finally(again);
  if (L.histP) L.histP.finally(again);
  L.fundP = liteFund(S.api, ctx.addr, k, L).then((f) => { L.fund = f; }).catch(() => { L.fund = { hops: [{ addr: ctx.addr }], stop: 'error' }; }).finally(again);
}
function liteTab(t) { if (!S.lite || !S.liteL) return; S.liteTab = t; liteRender(); }

/* =====================================================================================
   DATA. Everything the search, the entity pages and the Trading tab list comes from this file.
   Edit or extend it freely; no code change is needed. The rules are in DATA.md.
   - A name alone is enough:  'Binance'
   - A full entry:  {name:'Binance', aliases:['BNB Exchange'], site:'https://binance.com', note:'…',
                     wallets:[{chain:'eth', addr:'0x…', label:'Hot wallet'}]}
   - chain keys for wallets: see CHAIN_DIR below (eth, bsc, poly, op, arb, ftm, avax, base, linea, scroll, zksync, sol, btc …)
   - status for perp venues: 'live' (a reader exists in c-perps.js) or 'listed' (name and networks only).
   - Anything not confirmed from a primary source must say so in its note ("unverified").
   ===================================================================================== */
const CHAIN_DIR = [['eth', 'Ethereum', 'evm'], ['bsc', 'BNB Chain', 'evm'], ['poly', 'Polygon', 'evm'], ['op', 'Optimism', 'evm'], ['arb', 'Arbitrum', 'evm'], ['ftm', 'Fantom', 'evm'], ['avax', 'Avalanche', 'evm'],
  ['base', 'Base', 'evm'], ['linea', 'Linea', 'evm'], ['scroll', 'Scroll', 'evm'], ['zksync', 'zkSync Era', 'evm'], ['mantle', 'Mantle', 'evm'], ['blast', 'Blast', 'evm'], ['gno', 'Gnosis', 'evm'], ['celo', 'Celo', 'evm'], ['sonic', 'Sonic', 'evm'], ['sol', 'Solana', 'sol'], ['btc', 'Bitcoin', 'btc'], ['tron', 'TRON', 'other'], ['ton', 'TON', 'other'], ['sui', 'Sui', 'other'], ['aptos', 'Aptos', 'other'], ['cosmos', 'Cosmos', 'other']];
const ENT_DATA = {
  exchange: ['Binance', 'Binance US', 'Coinbase', 'Kraken', 'OKX', 'Bybit', 'KuCoin', 'Bitfinex', 'HTX', 'Gate.io', 'Bitget', 'MEXC', 'Crypto.com', 'Gemini', 'Bitstamp', 'Upbit', 'Bithumb', 'Coinone', 'Korbit', 'Deribit', 'Bitvavo', 'Luno', 'Independent Reserve', 'Poloniex', 'BitMart', 'LBank', 'HitBTC', 'Bittrex', 'BingX', 'WhiteBIT', 'Phemex', 'CoinEx', 'Bitpanda', 'Bitso', 'Mercado Bitcoin', 'WazirX', 'CoinDCX', 'Zaif', 'bitFlyer', 'BTCTurk', 'Paribu', 'Nobitex', 'Wallex', 'Ramzinex', 'Exir', 'Tabdeal', 'OKCoin', 'Bitkub', 'Indodax', 'Tokocrypto', 'Coincheck', 'bitbank', 'Swyftx', 'CoinSpot', 'AscendEX', 'ProBit', 'Bitrue', 'BitMEX', 'Blockchain.com', 'Robinhood', 'Delta Exchange', 'CoinW', 'DigiFinex', 'XT.com', 'Pionex', 'BTSE', 'Bullish', 'Bit2Me', 'Uphold', 'eToro', 'CEX.IO', 'Coinhako', 'Foxbit', 'NovaDAX', 'Ripio', 'Nexo', 'Celsius'],
  dex: ['Uniswap', 'Curve', '1inch', 'Balancer', 'SushiSwap', 'PancakeSwap', 'CoW Swap', 'ParaSwap', 'Velora', 'KyberSwap', 'Odos', 'OpenOcean', '0x', 'Matcha', 'Bebop', 'DEX Screener', 'Jupiter', 'Raydium', 'Orca', 'Meteora', 'Phoenix', 'Lifinity', 'Saber', 'OpenBook', 'Pump.fun', 'Aerodrome', 'Velodrome', 'Camelot', 'Trader Joe', 'Maverick', 'Ambient', 'Osmosis', 'Bancor', 'DODO', 'Ref Finance', 'STON.fi', 'DeDust', 'Cetus', 'Aftermath', 'Hyperswap'],
  bridge: [{name:'Across', note:'Bridge API needs a key for production.'}, {name:'Relay', note:'Bridge quotes need a key; Solana swaps are keyless.'}, {name:'Stargate', note:'On chain only; no keyless REST.'}, {name:'Wormhole', note:'On chain only; no keyless REST.'}, 'Axelar', {name:'LayerZero', note:'On chain only; no keyless REST.'}, 'Chainlink CCIP', {name:'deBridge', note:'API needs a key for production.'}, 'Socket', 'LI.FI', 'Hop Protocol', 'Connext', 'Synapse', 'Orbiter', 'Owlto', 'Meson', 'Squid', 'IBC', 'THORChain', 'Mayan', 'Circle CCTP', 'NEAR Intents', 'Multichain', 'Celer cBridge'],
  defi: ['Aave', 'Compound', 'Lido', 'Morpho', 'Pendle', 'Maker', 'Spark', 'Euler', 'Fluid', 'Ethena', 'EigenLayer', 'Kamino', 'Marinade', 'Rocket Pool', 'Yearn', 'Convex', 'Synthetix', 'Chainlink', 'Pyth', 'The Graph', 'Safe', 'OpenSea', 'Blur', 'Permit2', 'ENS', 'Gnosis', 'Tornado Cash']
};
/* perp venues: one entry per platform, one item per network it runs on (each network gets its own label). */
const PERP_DATA = [
  {name:'Hyperliquid', nets:[{label:'Hyperliquid L1', fam:'evm', reader:'hl'}], note:'Positions, fills, funding, PnL. Fully public. Request and response fields checked against the official info-endpoint docs (Nov 2026).', status:'live'},
  {name:'dYdX v4', nets:[{label:'dYdX Chain', fam:'dydx', reader:'dydx'}], note:'Positions, fills, PnL via the public indexer. Routes, params and the main response fields (equity, freeCollateral, openPerpetualPositions, position and fill fields) match the official docs (Nov 2026); not yet run against the live indexer.', status:'live'},
  {name:'GMX v2', nets:[{label:'Arbitrum', fam:'evm', reader:'gmx-arb'}, {label:'Avalanche', fam:'evm', reader:'gmx-avax'}], note:'Positions and trade history through public REST and GraphQL. API hosts and the GraphQL URLs match the official GMX docs (Nov 2026); trade-action field names are only partly confirmed.', status:'live'},
  {name:'Gains Network', nets:[{label:'Arbitrum', fam:'evm', reader:'gains-arb'}, {label:'Base', fam:'evm', reader:'gains-base'}, {label:'Polygon', fam:'evm', reader:'gains-poly'}], note:'Open trades and wallet history from the public backend. The history route (backend-global, chainId, data and pagination envelope) matches the official migration guide (Nov 2026); item field names are unverified.', status:'live'},
  {name:'Lighter', nets:[{label:'Lighter L2', fam:'evm', reader:'lighter'}], note:'Open positions only. The /api/v1/account route and its position fields match the official docs (Nov 2026); the accountsByL1Address lookup is per the docs index and was not re-read. History needs a signed request.', status:'live'},
  {name:'Drift', nets:[{label:'Solana', fam:'sol'}], note:'Its docs now redirect to velocity.exchange (Drift appears to have been renamed). No verified keyless reader yet; program use is still detected on the Trading tab.', status:'listed'},
  {name:'Jupiter Perps', nets:[{label:'Solana', fam:'sol', reader:'jup-sol'}], note:'Open positions are read from the perps program accounts. The Position field order and types match Jupiter\'s official docs (Nov 2026); the program ID was not on that page and many public nodes refuse getProgramAccounts.', status:'live'},
  {name:'Aevo', nets:[{label:'Aevo L2', fam:'other'}], note:'No keyless per-wallet API: /positions and /trade-history are private (key and secret). Public market data only.', status:'listed'},
  {name:'Synthetix', nets:[{label:'Ethereum', fam:'evm'}, {label:'Optimism', fam:'evm'}, {label:'Base', fam:'evm'}], note:'Public market data only. No keyless per-wallet endpoint could be confirmed (unverified).', status:'listed'},
  {name:'Aster', nets:[{label:'Off-chain matching', fam:'other'}], note:'No keyless per-wallet API: user position and trade endpoints need API authentication (per official docs as summarised by Perplexity, not re-read).', status:'listed'},
  {name:'Variational', nets:[{label:'Arbitrum', fam:'evm'}], note:'No keyless per-wallet API: the REST API needs an API key and secret (per official docs as summarised by Perplexity, not re-read).', status:'listed'},
  {name:'GRVT', nets:[{label:'GRVT L2', fam:'other'}], note:'No keyless per-wallet API: position queries are Trading API calls, and public trade history is market-level (per Perplexity summary of the official docs, not re-read).', status:'listed'},
  {name:'Antarctic', nets:[{label:'Off-chain matching', fam:'other'}], note:'No keyless per-wallet API found (unverified).', status:'listed'},
  {name:'SoDEX', nets:[{label:'ValueChain', fam:'other'}], note:'Readable on chain only (unverified).', status:'listed'},
  {name:'edgeX', nets:[{label:'edgeX L1', fam:'other'}], note:'No keyless per-wallet API: account and position endpoints are Private API (per Perplexity summary of the official docs, not re-read).', status:'listed'},
  {name:'Arcus', nets:[{label:'Robinhood Chain', fam:'evm'}], note:'Readable on chain only (unverified).', status:'listed'},
  {name:'Polymarket', nets:[{label:'Polygon', fam:'evm', reader:'polymarket'}], note:'Outcome shares from the public data API. Route /v2/positions, the data envelope and the field names match the official docs (Nov 2026). Not perpetual futures.', status:'live'},
  {name:'Extended', nets:[{label:'Starknet', fam:'stark'}], note:'No keyless per-wallet API: the positions endpoints are Private API (per Perplexity summary of the official docs, not re-read).', status:'listed'},
  {name:'Vest', nets:[{label:'Off-chain matching', fam:'other'}], note:'Official API docs were marked coming soon; no keyless per-wallet endpoint found (unverified).', status:'listed'},
  {name:'Derive', nets:[{label:'Ethereum', fam:'evm'}], note:'No keyless per-wallet API: get_positions and get_trade_history are private endpoints (per Perplexity summary of the official docs, not re-read).', status:'listed'},
  {name:'PopDEX', nets:[{label:'Morph', fam:'evm'}], note:'Readable on chain only (unverified).', status:'listed'},
  {name:'ApeX Omni', nets:[{label:'Arbitrum', fam:'evm'}, {label:'Ethereum', fam:'evm'}], note:'No official developer docs or keyless per-wallet endpoint could be found (unverified).', status:'listed'},
  {name:'Pacifica', nets:[{label:'Solana', fam:'sol', reader:'pacifica'}], note:'Open positions from the official Pacifica REST API (mainnet base URL and response shape confirmed in the docs, Nov 2026). Not yet tested on a live response.', status:'live'},
  {name:'Orderly', nets:[{label:'Orderly Network', fam:'other'}], note:'No keyless per-wallet API: positions need signed account headers (per Perplexity summary of the official docs, not re-read).', status:'listed'},
  {name:'Avantis', nets:[{label:'Base', fam:'evm', reader:'avantis'}], note:'Open trades and recent closed trades from the official Avantis history API. Coded from the official repo docs (Nov 2026); not yet tested on a live response.', status:'live'},
  {name:'TxFlow', nets:[{label:'TxFlow', fam:'other'}], note:'Readable on chain only (unverified).', status:'listed'},
  {name:'RISEx', nets:[{label:'RISE', fam:'other'}], note:'Readable on chain only (unverified).', status:'listed'},
  {name:'Nado', nets:[{label:'Ink', fam:'evm'}], note:'Readable on chain only (unverified).', status:'listed'},
  {name:'Bullbit', nets:[{label:'Base', fam:'evm'}], note:'Readable on chain only (unverified).', status:'listed'},
  {name:'Phoenix Perps', nets:[{label:'Solana', fam:'sol'}], note:'Readable on chain only (unverified).', status:'listed'},
  {name:'BULK', nets:[{label:'BULK', fam:'other'}], note:'Readable on chain only (unverified).', status:'listed'},
  {name:'Ostium', nets:[{label:'Arbitrum', fam:'evm', reader:'ostium'}], note:'Open trades and order history from the official Ostium Builder API. Coded from the official OpenAPI file (Nov 2026); not yet tested on a live response.', status:'live'},
  {name:'Gate Perp DEX', nets:[{label:'Gate Layer', fam:'evm'}], note:'Readable on chain only (unverified).', status:'listed'},
  {name:'SunX', nets:[{label:'TRON', fam:'tron'}], note:'Readable on chain only (unverified).', status:'listed'},
  {name:'Paradex', nets:[{label:'Starknet', fam:'stark'}], note:'Account data needs a signed login (unverified).', status:'listed'},
  {name:'Bullet', nets:[{label:'Solana', fam:'sol'}], note:'Readable on chain only (unverified).', status:'listed'},
  {name:'Decibel', nets:[{label:'Aptos', fam:'move'}], note:'Readable on chain only (unverified).', status:'listed'},
  {name:'Injective Helix', nets:[{label:'Injective', fam:'cosmos'}], note:'Readable on chain only (unverified).', status:'listed'},
  {name:'StandX', nets:[{label:'StandX', fam:'other'}], note:'Readable on chain only (unverified).', status:'listed'},
  {name:'Hibachi', nets:[{label:'Hibachi', fam:'other'}], note:'Readable on chain only (unverified).', status:'listed'},
  {name:'Perpl', nets:[{label:'Monad', fam:'evm'}], note:'Readable on chain only (unverified).', status:'listed'},
  {name:'DipCoin', nets:[{label:'Sui', fam:'move'}], note:'Readable on chain only (unverified).', status:'listed'},
  {name:'Bluefin', nets:[{label:'Sui', fam:'move'}], note:'Readable on chain only (unverified).', status:'listed'},
  {name:'Aftermath Perps', nets:[{label:'Sui', fam:'move'}], note:'Readable on chain only (unverified).', status:'listed'},
  {name:'Katana Perps', nets:[{label:'Katana', fam:'evm'}], note:'Readable on chain only (unverified).', status:'listed'},
  {name:'SynFutures', nets:[{label:'Base', fam:'evm'}, {label:'Blast', fam:'evm'}], note:'Readable on chain only (unverified).', status:'listed'},
  {name:'Storm Trade', nets:[{label:'TON', fam:'ton'}], note:'Readable on chain only (unverified).', status:'listed'},
  {name:'Meridian', nets:[{label:'Robinhood Chain', fam:'evm'}], note:'Readable on chain only (unverified).', status:'listed'},
  {name:'Astros', nets:[{label:'Sui-based', fam:'move'}], note:'No keyless per-wallet API found (unverified).', status:'listed'},
  {name:'Primit', nets:[{label:'Avalanche', fam:'evm'}], note:'Readable on chain only (unverified).', status:'listed'},
  {name:'Zeta', nets:[{label:'Solana', fam:'sol'}], note:'Readable on chain only (unverified).', status:'listed'},
  {name:'Adrena', nets:[{label:'Solana', fam:'sol'}], note:'Readable on chain only (unverified).', status:'listed'},
  {name:'Flash Trade', nets:[{label:'Solana', fam:'sol'}], note:'Readable on chain only (unverified).', status:'listed'},
  {name:'Vertex', nets:[{label:'Arbitrum', fam:'evm'}, {label:'Base', fam:'evm'}, {label:'Blast', fam:'evm'}], note:'Public GraphQL for market data; status unverified.', status:'listed'},
  {name:'MUX', nets:[{label:'Arbitrum', fam:'evm'}, {label:'BNB Chain', fam:'evm'}, {label:'Optimism', fam:'evm'}], note:'Readable on chain only (unverified).', status:'listed'},
  {name:'SparkDEX Perps', nets:[{label:'Flare', fam:'evm'}], note:'Readable on chain only (unverified).', status:'listed'},
  {name:'Perpetual Protocol', nets:[{label:'Optimism', fam:'evm'}], note:'Readable on chain only. The v2 ClearingHouse proxy on Optimism was matched by its contract name on the explorer; the venue label and its current activity are unverified.', status:'listed'},
  {name:'Kwenta', nets:[{label:'Optimism (legacy)', fam:'evm'}], note:'Deprecated; moved into Synthetix.', status:'listed'},
  {name:'Level Finance', nets:[{label:'BNB Chain', fam:'evm'}], note:'Needs a key (unverified).', status:'listed'},
  {name:'Perennial', nets:[{label:'Arbitrum', fam:'evm'}], note:'Added from general knowledge. Not verified; fill in with a current source.', status:'listed'},
  {name:'Vela Exchange', nets:[{label:'Arbitrum', fam:'evm'}, {label:'Base', fam:'evm'}], note:'Added from general knowledge. Not verified; fill in with a current source.', status:'listed'},
  {name:'HMX', nets:[{label:'Arbitrum', fam:'evm'}, {label:'Blast', fam:'evm'}], note:'Added from general knowledge. Not verified; fill in with a current source.', status:'listed'},
  {name:'KiloEx', nets:[{label:'Base', fam:'evm'}, {label:'BNB Chain', fam:'evm'}, {label:'opBNB', fam:'evm'}, {label:'Taiko', fam:'evm'}], note:'Added from general knowledge. Not verified; fill in with a current source.', status:'listed'},
  {name:'MYX Finance', nets:[{label:'Linea', fam:'evm'}, {label:'Arbitrum', fam:'evm'}, {label:'BNB Chain', fam:'evm'}], note:'Added from general knowledge. Not verified; fill in with a current source.', status:'listed'},
  {name:'Elfi Protocol', nets:[{label:'Arbitrum', fam:'evm'}], note:'Added from general knowledge. Not verified; fill in with a current source.', status:'listed'},
  {name:'Contango', nets:[{label:'Arbitrum', fam:'evm'}, {label:'Ethereum', fam:'evm'}], note:'Added from general knowledge. Not verified; fill in with a current source.', status:'listed'},
  {name:'Kinetix', nets:[{label:'Kava', fam:'evm'}, {label:'Base', fam:'evm'}], note:'Added from general knowledge. Not verified; fill in with a current source.', status:'listed'},
  {name:'Unidex', nets:[{label:'Arbitrum', fam:'evm'}], note:'Added from general knowledge. Not verified; fill in with a current source.', status:'listed'},
  {name:'Aark', nets:[{label:'Blast', fam:'evm'}], note:'Added from general knowledge. Not verified; fill in with a current source.', status:'listed'},
  {name:'Holdstation', nets:[{label:'zkSync', fam:'evm'}, {label:'Berachain', fam:'evm'}], note:'Added from general knowledge. Not verified; fill in with a current source.', status:'listed'},
  {name:'Moonlander', nets:[{label:'Cronos', fam:'evm'}], note:'Added from general knowledge. Not verified; fill in with a current source.', status:'listed'},
  {name:'Equation', nets:[{label:'Arbitrum', fam:'evm'}], note:'Added from general knowledge. Not verified; fill in with a current source.', status:'listed'},
  {name:'Polynomial', nets:[{label:'Polynomial Chain', fam:'evm'}], note:'Added from general knowledge. Not verified; fill in with a current source.', status:'listed'},
  {name:'RabbitX', nets:[{label:'RabbitX L3', fam:'other'}], note:'Added from general knowledge. Not verified; fill in with a current source.', status:'listed'},
  {name:'Pear Protocol', nets:[{label:'Arbitrum', fam:'evm'}], note:'Added from general knowledge. Not verified; fill in with a current source.', status:'listed'},
  {name:'Hyperdrive Perps', nets:[{label:'HyperEVM', fam:'evm'}], note:'Added from general knowledge. Not verified; fill in with a current source.', status:'listed'},
  {name:'Mars Perps', nets:[{label:'Neutron', fam:'tron'}], note:'Added from general knowledge. Not verified; fill in with a current source.', status:'listed'}
];
