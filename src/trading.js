'use strict';
/* ---------- Jupiter Perps (Solana) ----------
   Jupiter documents no REST call for positions. They are accounts of the perps program, found by owner with getProgramAccounts using two memcmp
   filters: the Anchor discriminator of "Position" (sha256("account:Position")[0..8]) and the owner at offset 8. Layout from Jupiter's docs:
   owner, pool, custody, collateralCustody (32 bytes each), openTime i64, updateTime i64, side u8 (1 long, 2 short), price u64, sizeUsd u64,
   collateralUsd u64, realisedPnlUsd i64 ... ; USD amounts have 6 decimals. Many public nodes refuse getProgramAccounts: then the venue shows
   as "did not answer", never as "no positions". Unverified on live nodes. */
const JUP_PERPS = 'PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu', JUP_POS_DISC = [170, 188, 143, 228, 122, 64, 247, 208];
const JUP_MARKETS = [['SOL', 'So11111111111111111111111111111111111111112', 'solana'], ['ETH', '7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs', 'ethereum'], ['BTC', '3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh', 'bitcoin']];
const B58A = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function b58dec(s) { let n = 0n; for (const c of s) { const i = B58A.indexOf(c); if (i < 0) throw new Error('not base58'); n = n * 58n + BigInt(i); } const o = []; while (n > 0n) { o.unshift(Number(n & 255n)); n >>= 8n; } for (const c of s) { if (c === '1') o.unshift(0); else break; } return Uint8Array.from(o); }
function b58enc(b) { let n = 0n; for (const x of b) n = n * 256n + BigInt(x); let s = ''; while (n > 0n) { s = B58A[Number(n % 58n)] + s; n /= 58n; } for (const x of b) { if (x === 0) s = '1' + s; else break; } return s; }
const b64bytes = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
const hasSeq = (buf, seq) => { for (let i = 0; i + seq.length <= buf.length; i++) { let ok = true; for (let j = 0; j < seq.length; j++) if (buf[i + j] !== seq[j]) { ok = false; break; } if (ok) return true; } return false; };
function jupParse(buf, addr) {
  if (buf.length < 210) return null;
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength), me = b58dec(addr);
  if (!me.every((x, i) => buf[8 + i] === x)) return null;
  const usd6 = (o) => Number(dv.getBigUint64(o, true)) / 1e6, size = usd6(161);
  if (!(size > 0)) return null;
  return { custody: b58enc(buf.slice(72, 104)), side: buf[152] === 2 ? 'short' : 'long', open: Number(dv.getBigInt64(136, true)) * 1000, entry: usd6(153), size, coll: usd6(169), realised: Number(dv.getBigInt64(177, true)) / 1e6 };
}
async function vJupiter(api, addr) {
  const base = { id: 'jup-sol', name: 'Jupiter Perps', net: 'Solana', account: {}, closes: [], fills: [], curve: [] };
  let accs;
  try { accs = await api.rpc(SOL_RPC, 'getProgramAccounts', [JUP_PERPS, { encoding: 'base64', filters: [{ memcmp: { offset: 0, bytes: b58enc(Uint8Array.from(JUP_POS_DISC)) } }, { memcmp: { offset: 8, bytes: addr } }] }], 'Jupiter Perps positions', true); } catch (e) { throw new Error('No public Solana node answered getProgramAccounts (' + String(e.message).slice(0, 70) + ')'); }
  const list = (Array.isArray(accs) ? accs : []).map((x) => x && x.account && x.account.data && x.account.data[0] ? jupParse(b64bytes(x.account.data[0]), addr) : null).filter(Boolean);
  if (!list.length) return { ...base, status: 'empty', positions: [], note: '' };
  /* which market a custody account belongs to: look for the SOL, ETH or BTC mint inside it */
  const cust = [...new Set(list.map((p) => p.custody))], mk = {};
  try {
    const r = await api.rpc(SOL_RPC, 'getMultipleAccounts', [cust, { encoding: 'base64' }], 'Jupiter Perps custody', true);
    (r && r.value || []).forEach((v, i) => { if (!v || !v.data) return; const b = b64bytes(v.data[0]), m = JUP_MARKETS.find((x) => hasSeq(b, b58dec(x[1]))); if (m) mk[cust[i]] = m; });
  } catch { /* markets stay unnamed */ }
  let px = {}; try { const d = await api.jget('https://api.coingecko.com/api/v3/simple/price?ids=' + JUP_MARKETS.map((x) => x[2]).join(',') + '&vs_currencies=usd', { name: 'CoinGecko prices', quiet: true }); px = d || {}; } catch { /* PnL stays unknown */ }
  const positions = list.map((p) => {
    const m = mk[p.custody], mark = m && px[m[2]] ? Number(px[m[2]].usd) : NaN, dir = p.side === 'long' ? 1 : -1;
    return { venue: 'Jupiter Perps', market: m ? m[0] + '-PERP' : 'custody ' + short(p.custody, 4, 4), side: p.side, sizeUsd: p.size, entry: p.entry, mark, pnl: Number.isFinite(mark) && p.entry ? p.size * (mark / p.entry - 1) * dir : NaN, lev: p.coll > 0 ? p.size / p.coll : NaN, liq: NaN, opened: p.open };
  });
  return { ...base, status: 'ok', positions, note: 'Open positions only. PnL is price move on the size (fees and borrow excluded). Liquidation price is not computed.' };
}

/* ---------- Avantis (Base), Ostium (Arbitrum), Pacifica (Solana) ----------
   Written from the official docs read in Nov 2026 (Avantis history-api.md, Ostium Builder API OpenAPI, Pacifica REST docs).
   Not yet tested against a live response from a browser (CORS is unknown), so each call fails soft. */
const AVANTIS = 'https://api.avantisfi.com/v2/history/portfolio';
async function vAvantis(api, addr, light) {
  const base = { id: 'avantis', name: 'Avantis', net: 'Base', account: {}, curve: [], fills: [] };
  const pg = (kind, p) => api.jget(AVANTIS + '/' + kind + '/' + addr + '/' + p + '/20', { name: 'Avantis ' + kind + ' p' + p });
  const [a1, h1] = await Promise.allSettled([pg('all', 1), light ? Promise.resolve(null) : pg('history', 1)]);
  if (a1.status !== 'fulfilled') throw a1.reason;
  let rows = (a1.value && a1.value.portfolio) || [];
  const pc = Math.min(Number(a1.value && a1.value.pageCount) || 1, 3);
  if (pc > 1) { const more = await Promise.allSettled([2, 3].filter((p) => p <= pc).map((p) => pg('all', p))); more.forEach((m) => { if (m.status === 'fulfilled' && m.value && m.value.portfolio) rows = rows.concat(m.value.portfolio); }); }
  const pair = (t) => 'Pair #' + (t && t.pairIndex != null ? t.pairIndex : '?');
  const positions = rows.filter((r) => r.open === true).map((r) => {
    const t = r.trade || {}, col = num(r.collateral), size = num(r.positionSize);
    return { venue: 'Avantis', market: pair(t), side: t.buy === false ? 'short' : 'long', sizeUsd: size, entry: num(r.executionPrice), mark: NaN, pnl: NaN, lev: col > 0 ? size / col : NaN, liq: NaN, margin: col, approx: true };
  });
  const hist = h1 && h1.status === 'fulfilled' && h1.value && h1.value.portfolio ? h1.value.portfolio : [];
  const closes = hist.map((r) => { const e = (r.event && r.event.args) || {}, t = e.t || {}; return { venue: 'Avantis', ts: Date.parse(r.timeStamp), market: pair(t), side: t.buy === false ? 'short' : 'long', pnl: num(r._grossPnl), sizeUsd: num(e.positionSizeUSDC) }; }).filter((c) => c.ts && Number.isFinite(c.pnl));
  return { ...base, status: positions.length || closes.length ? 'ok' : 'empty', positions, closes, note: 'Open trades and the latest closed trades. Pairs show as an index (the API gives no name). Closed PnL is gross, before fees. Size is the API value.' };
}
const OSTIUM = 'https://builder.prod.bedrock.ostium.io/v1';
async function vOstium(api, addr, light) {
  const base = { id: 'ostium', name: 'Ostium', net: 'Arbitrum', account: {}, curve: [] };
  const [tr, od] = await Promise.allSettled([api.jget(OSTIUM + '/trades?trader=' + addr + '&chainId=42161&first=100', { name: 'Ostium open trades' }), light ? Promise.resolve(null) : api.jget(OSTIUM + '/orders?trader=' + addr + '&chainId=42161&first=100&isCancelled=false', { name: 'Ostium order history' })]);
  if (tr.status !== 'fulfilled') throw tr.reason;
  const pn = (p) => (p ? p.from + '-' + p.to : '?');
  const positions = ((tr.value && tr.value.trades) || []).filter((t) => t.isOpen !== false).map((t) => ({ venue: 'Ostium', market: pn(t.pair), side: t.isBuy === false ? 'short' : 'long', sizeUsd: num(t.notionalInUsd), entry: num(t.openPrice), mark: num(t.markPrice), pnl: num(t.netPnl), lev: num(t.leverage), liq: num(t.liquidationPrice), margin: num(t.collateral) }));
  const ords = od && od.status === 'fulfilled' && od.value && od.value.orders ? od.value.orders : [];
  const fills = ords.map((o) => {
    const open = o.orderAction === 'Open', fee = ['fundingFee', 'rolloverFee', 'closeFee', 'liquidationFee', 'devFee', 'vaultFee', 'oracleFee'].reduce((a, k) => a + (num(o[k]) || 0), 0);
    const col = num(o.collateral), cp = num(o.closePercent), pp = num(o.profitPercent);
    return { venue: 'Ostium', ts: num(o.executedAt) * 1000, market: pn(o.pair), side: o.isBuy === false ? 'short' : 'long', act: open ? 'open' : 'close', px: num(o.price), sizeUsd: num(o.notionalInUsd), pnl: open || !Number.isFinite(col) || !Number.isFinite(pp) ? NaN : col * ((Number.isFinite(cp) ? cp : 100) / 100) * (pp / 100), fee, hash: o.executedTx };
  }).filter((f) => f.ts).sort((a, b) => b.ts - a.ts);
  const closes = fills.filter((f) => f.act === 'close' && Number.isFinite(f.pnl)).map((f) => ({ venue: 'Ostium', ts: f.ts, market: f.market, side: f.side, pnl: f.pnl, sizeUsd: f.sizeUsd }));
  return { ...base, status: positions.length || fills.length ? 'ok' : 'empty', positions, closes, fills: fills.slice(0, 200), note: 'Open trades are valued by Ostium. Closing PnL is estimated from the percent PnL the API gives on the collateral closed.' };
}
async function vPacifica(api, addr) {
  const d = await api.jget('https://api.pacifica.fi/api/v1/positions?account=' + encodeURIComponent(addr), { name: 'Pacifica positions' });
  const rows = (d && d.data) || [];
  const positions = rows.map((p) => { const amt = Math.abs(num(p.amount)), entry = num(p.entry_price); return { venue: 'Pacifica', market: p.symbol, side: p.side === 'ask' ? 'short' : 'long', sizeUsd: amt * entry, entry, mark: NaN, pnl: NaN, lev: NaN, liq: num(p.liquidation_price) || NaN, margin: num(p.margin), approx: true }; });
  return { id: 'pacifica', name: 'Pacifica', net: 'Solana', status: positions.length ? 'ok' : 'empty', account: {}, positions, closes: [], fills: [], curve: [], note: 'Open positions only. Size is amount times entry price (no mark price in the response). Trade history is not read.' };
}
/* Readers: one function per network a venue is read on. A venue appears in the tracker when PERP_DATA (k-ents.js)
   lists a network with a matching `reader`. To add a venue: write its reader here, then add it to PERP_DATA. */
const READERS = {
  hl: (a, api, l) => vHyperliquid(api, a, l), lighter: (a, api) => vLighter(api, a),
  'gmx-arb': (a, api, l) => vGmx(api, a, l, 'arb'), 'gmx-avax': (a, api, l) => vGmx(api, a, l, 'avax'),
  'gains-arb': (a, api, l) => vGains(api, a, l, 'arb'), 'gains-base': (a, api, l) => vGains(api, a, l, 'base'), 'gains-poly': (a, api, l) => vGains(api, a, l, 'poly'),
  dydx: (a, api, l) => vDydx(api, a, l), 'jup-sol': (a, api) => vJupiter(api, a),
  polymarket: (a, api) => vPolymarket(api, a),
  avantis: (a, api, l) => vAvantis(api, a, l), ostium: (a, api, l) => vOstium(api, a, l), pacifica: (a, api) => vPacifica(api, a)
};
/* Polymarket publishes positions without a key. These are outcome shares, not perpetual futures. */
async function vPolymarket(api, addr) {
  const d = await api.jget('https://data-api.polymarket.com/v2/positions?user=' + encodeURIComponent(addr) + '&limit=80', { name: 'Polymarket positions' });
  const rows = (d && (d.data || d.positions)) || (Array.isArray(d) ? d : []);
  const positions = [], closes = [];
  rows.forEach((r) => {
    const outcome = String(r.outcome || '');
    const title = (r.title || r.name || 'Market') + (outcome ? ' · ' + outcome : '');
    const side = /no/i.test(outcome) ? 'short' : 'long';
    const size = num(r.current_value ?? r.currentValue), qty = num(r.current_size ?? r.currentSize);
    const ts = Date.parse(r.last_event_at || r.end_date || '') || 0;
    if (qty > 0 && size > 0.5 && !r.redeemable) positions.push({ venue: 'Polymarket', market: title, side, sizeUsd: size, entry: num(r.avg_price ?? r.avgPrice), mark: num(r.current_price ?? r.currentPrice), pnl: num(r.unrealized_pnl ?? r.unrealizedPnl), lev: NaN, liq: NaN, margin: num(r.total_cost_usdc ?? r.entry_cost_usdc) });
    const rp = num(r.realized_pnl ?? r.realizedPnl ?? r.total_pnl);
    if (Number.isFinite(rp) && Math.abs(rp) >= 0.01) closes.push({ venue: 'Polymarket', ts: ts || Date.now(), market: title, side, pnl: rp, sizeUsd: num(r.total_cost_usdc) || size });
  });
  closes.sort((a, b) => b.ts - a.ts);
  return { id: 'polymarket', name: 'Polymarket', net: 'Polygon', status: positions.length || closes.length ? 'ok' : 'empty', account: {}, positions, closes: closes.slice(0, 80), fills: [], curve: [], note: 'Prediction-market shares from the public data API. Size is current value in USD. This is not a perpetual future.' };
}
/* readable venues for one address family: [reader id, platform, network label, function] */
function venuesFor(fam) {
  const out = [];
  PERP_DATA.forEach((p) => p.nets.forEach((n) => { if (n.reader && READERS[n.reader] && n.fam === fam) out.push([n.reader, p.name, n.label, READERS[n.reader]]); }));
  return out;
}
async function runVenues(api, fam, addr, light, onVenue) {
  const list = venuesFor(fam), out = [];
  await Promise.all(list.map(async ([id, grp, net, fn]) => {
    let v;
    try { v = await fn(addr, api, light); } catch (e) { v = { id, name: grp + ' ' + net, net: '', status: 'error', err: e.status === 402 ? 'HTTP 402: this data host now asks for payment or a key, so it is skipped. ' + (e.message || '') : e.status === 429 ? 'Rate limited (HTTP 429). Try again in a minute.' : e.message || 'failed', account: {}, positions: [], closes: [], fills: [], curve: [] }; }
    out.push(v); if (onVenue) onVenue(v, list.length);
  }));
  return list.map(([id]) => out.find((v) => v.id === id));
}

/* ---------- statistics over whatever the venues returned ---------- */
function aggregate(venues) {
  const V = venues.filter(Boolean), P = V.flatMap((v) => v.positions), C = V.flatMap((v) => v.closes).filter((c) => Number.isFinite(c.pnl)).sort((a, b) => a.ts - b.ts), F = V.flatMap((v) => v.fills).sort((a, b) => b.ts - a.ts);
  const sum = (a, f) => a.reduce((s, x) => s + (Number.isFinite(f(x)) ? f(x) : 0), 0);
  const wins = C.filter((c) => c.pnl > 0), losses = C.filter((c) => c.pnl < 0);
  const notional = sum(P, (p) => p.sizeUsd), longN = sum(P.filter((p) => p.side === 'long'), (p) => p.sizeUsd);
  const levP = P.filter((p) => Number.isFinite(p.lev) && p.sizeUsd > 0);
  const avgLev = levP.length ? sum(levP, (p) => p.lev * p.sizeUsd) / sum(levP, (p) => p.sizeUsd) : NaN;
  const dist = P.filter((p) => Number.isFinite(p.liq) && p.liq > 0 && Number.isFinite(p.mark)).map((p) => Math.abs(p.mark - p.liq) / p.mark);
  const mk = {}; [...C, ...F].forEach((x) => { if (x.market && x.market !== '—') mk[x.market] = (mk[x.market] || 0) + 1; });
  const days = new Set(C.map((c) => new Date(c.ts).toISOString().slice(0, 10)));
  const span = C.length > 1 ? Math.max(1, (C[C.length - 1].ts - C[0].ts) / 864e5) : 0;
  const gross = sum(wins, (c) => c.pnl), loss = Math.abs(sum(losses, (c) => c.pnl));
  const equity = sum(V.map((v) => v.account), (a) => a.equity);
  let curve = []; const hl = V.find((v) => v.curve && v.curve.length > 1);
  if (hl && V.filter((v) => v.closes.length).length <= 1) curve = hl.curve; else { let r = 0; curve = C.map((c) => [c.ts, (r += c.pnl)]); }
  const s = { positions: P, closes: C, fills: F, equity, notional, unrealized: sum(P, (p) => p.pnl), nOpen: P.length, longShare: notional ? longN / notional : NaN, avgLev, maxLev: levP.length ? Math.max(...levP.map((p) => p.lev)) : NaN,
    closestLiq: dist.length ? Math.min(...dist) : NaN, nClosed: C.length, wins: wins.length, winRate: C.length ? wins.length / C.length : NaN, realized: sum(C, (c) => c.pnl), avgWin: wins.length ? gross / wins.length : NaN, avgLoss: losses.length ? loss / losses.length : NaN,
    pf: loss ? gross / loss : (gross ? Infinity : NaN), best: C.length ? C.reduce((a, c) => (c.pnl > a.pnl ? c : a)) : null, worst: C.length ? C.reduce((a, c) => (c.pnl < a.pnl ? c : a)) : null,
    markets: Object.entries(mk).sort((a, b) => b[1] - a[1]).slice(0, 6), activeDays: days.size, perDay: span ? C.length / span : NaN, avgSize: C.length ? sum(C, (c) => c.sizeUsd) / C.length : NaN, last: F.length ? F[0].ts : (C.length ? C[C.length - 1].ts : null), curve };
  s.cls = traderClass(s);
  return s;
}
function traderClass(s) {
  if (!s.nOpen && !s.nClosed) return { id: 'newbie', name: 'Observer', note: 'No perp activity found' };
  if (s.notional >= 1e6 || s.avgSize >= 250000) return { id: 'whale', name: 'Whale', note: 'Large positions' };
  if (s.avgLev >= 20) return { id: 'degen', name: 'Degen', note: 'Very high leverage' };
  if (s.perDay >= 15) return { id: 'scalper', name: 'Scalper', note: 'Trades constantly' };
  if (s.nClosed >= 20 && s.winRate >= 0.6 && s.pf >= 1.5) return { id: 'sniper', name: 'Sniper', note: 'High win rate with edge' };
  if (s.avgLev && s.avgLev <= 3) return { id: 'tank', name: 'Steady', note: 'Low leverage' };
  return { id: 'trader', name: 'Trader', note: 'Balanced profile' };
}
/* ---------- DEX footprint: where this wallet swaps, per chain ---------- */
const SWAPM = /swap|exactinput|exactoutput|multicall|execute|trade|fill|aggregate|route/i;
const SWAP_SEL = { '0x38ed1739': 'swapExactTokensForTokens', '0x7ff36ab5': 'swapExactETHForTokens', '0x18cbafe5': 'swapExactTokensForETH', '0x5c11d795': 'swapExactTokensForTokens', '0xb6f9de95': 'swapExactETHForTokens', '0x791ac947': 'swapExactTokensForETH', '0x04e45aaf': 'exactInputSingle', '0x414bf389': 'exactInputSingle', '0xc04b8d59': 'exactInput', '0x3593564c': 'execute', '0xac9650d8': 'multicall', '0x5ae401dc': 'multicall', '0x12aa3caf': 'swap', '0xe3ead59e': 'swap', '0x5f575529': 'swap' };
function dexConsider(tally, o) {
  const addr = o.addr; if (!addr || /^0x0{40}$/i.test(String(addr))) return;
  let kn = knownAddr(addr, o.ck);
  if (kn && (kn.kind === 'flagged' || kn.kind === 'sanctioned' || kn.kind === 'scam' || kn.type === 'wallet' || kn.type === 'sanctioned' || kn.type === 'scam')) kn = null;
  const nm = o.name || '', method = o.method || '';
  const pf = !kn && !RE_CEXN.test(nm) ? platformOf(nm) : null, perpish = !kn && !pf && PERPM.test(method);
  const dexish = RE_DEFIN.test(nm) || RE_BRIDGEN.test(nm) || !!pf, swapish = SWAPM.test(method), cexName = RE_CEXN.test(nm);
  if (!kn && !dexish && !perpish && !(swapish && !cexName)) return;
  const kind = kn ? (kn.type === 'bridge' ? 'bridge' : kn.type === 'cex' ? 'exchange' : kn.sub || 'protocol') : pf ? pf.sub : perpish ? 'perp' : (RE_BRIDGEN.test(nm) ? 'bridge' : subOf(nm) || (swapish ? 'dex' : 'protocol'));
  const label = kn ? knownLabel(kn) : pf ? (nm && platformOf(nm) && nm.toLowerCase().replace(/[^a-z0-9]/g, '').includes(pf.name.toLowerCase().replace(/[^a-z0-9]/g, '')) ? nm : pf.name + (nm ? ' · ' + nm : '')) : (nm || (perpish ? 'Perp contract ' + short(addr, 6, 4) : 'Router ' + short(addr, 6, 4)));
  const key2 = (o.ck || o.chain || '') + '|' + String(addr).toLowerCase();
  let e = tally.get(key2);
  if (!e) { e = { chain: o.chain, ck: o.ck || '', name: label, sub: kind, a: addr, n: 0, last: 0, labeled: !!(kn || pf || (nm && !perpish)), unverified: !!(kn && kn.unverified) }; tally.set(key2, e); }
  e.n++; e.last = Math.max(e.last || 0, o.ts || 0);
}
async function dexFromBlockscout(api, tally, ck, addr) {
  const C = EVM[ck]; if (!C) return;
  const me = addr.toLowerCase();
  const [tx, tok] = await Promise.allSettled([
    api.bs(ck, '/addresses/' + addr + '/transactions', 'swaps on ' + C.name),
    api.bs(ck, '/addresses/' + addr + '/token-transfers?type=ERC-20', 'token moves on ' + C.name, true)
  ]);
  if (tx.status === 'fulfilled') (tx.value.items || []).forEach((i) => {
    const to = i.to; if (!to || !to.hash) return;
    if (i.from && i.from.hash && i.from.hash.toLowerCase() !== me) return;
    dexConsider(tally, { ck, chain: C.name, addr: to.hash, name: to.name || '', method: i.method || '', ts: i.timestamp ? Date.parse(i.timestamp) : 0 });
  });
  if (tok.status === 'fulfilled') ((tok.value && tok.value.items) || []).slice(0, 60).forEach((i) => {
    const from = i.from && i.from.hash, to = i.to && i.to.hash; if (!from || !to) return;
    const cp = from.toLowerCase() === me ? to : (to.toLowerCase() === me ? from : '');
    if (!cp) return;
    const named = String(from).toLowerCase() === cp.toLowerCase() ? i.from : i.to;
    dexConsider(tally, { ck, chain: C.name, addr: cp, name: (named && named.name) || '', method: '', ts: i.timestamp ? Date.parse(i.timestamp) : 0 });
  });
}
async function dexFootprintEvm(api, addr, sweep) {
  await platReady(api);
  const ranked = Object.keys(sweep || {}).filter((k) => EVM[k] && sweep[k] && sweep[k].tx > 0).sort((a, b) => (sweep[b].tx || 0) - (sweep[a].tx || 0)).slice(0, 14);
  const tally = new Map();
  await pool(ranked, 3, async (ck) => { try { await dexFromBlockscout(api, tally, ck, addr); } catch { /* this chain did not answer */ } });
  return [...tally.values()].sort((a, b) => b.n - a.n);
}
/* Avalanche via Routescan, BNB Chain via Binplorer. Other LIGHT chains have no keyless swap index. */
async function dexFootprintLight(api, addr) {
  await platReady(api);
  const tally = new Map(), me = addr.toLowerCase();
  await pool(Object.keys(LIGHT), 3, async (k) => {
    const C = LIGHT[k], h = C.hist; if (!h) return;
    try {
      if (h.kind === 'routescan') {
        const root = 'https://api.routescan.io/v2/network/mainnet/evm/' + h.id + '/etherscan/api?';
        const qs = (action) => new URLSearchParams({ module: 'account', action, address: addr, startblock: '0', endblock: '99999999', page: '1', offset: '40', sort: 'desc' }).toString();
        const d = await api.jget(root + qs('txlist'), { name: C.name + ' DEX txs', quiet: true });
        (d && Array.isArray(d.result) ? d.result : []).forEach((row) => {
          if (String(row.from || '').toLowerCase() !== me || !row.to) return;
          const sel = String(row.methodId || '').toLowerCase();
          dexConsider(tally, { ck: k, chain: C.name, addr: row.to, name: '', method: row.functionName || SWAP_SEL[sel] || '', ts: Number(row.timeStamp) * 1000 });
        });
        const dt = await api.jget(root + qs('tokentx'), { name: C.name + ' token txs', quiet: true });
        (dt && Array.isArray(dt.result) ? dt.result : []).forEach((row) => {
          const from = String(row.from || ''), to = String(row.to || '');
          const cp = from.toLowerCase() === me ? to : (to.toLowerCase() === me ? from : '');
          if (!cp) return;
          dexConsider(tally, { ck: k, chain: C.name, addr: cp, name: '', method: '', ts: Number(row.timeStamp) * 1000 });
        });
      } else if (h.kind === 'binplorer') {
        const arr = await api.jget('https://api.binplorer.com/getAddressTransactions/' + addr + '?apiKey=freekey&limit=80', { name: 'Binplorer DEX', quiet: true });
        (Array.isArray(arr) ? arr : []).forEach((row) => {
          if (String(row.from || '').toLowerCase() !== me || !row.to) return;
          dexConsider(tally, { ck: k, chain: C.name, addr: row.to, name: '', method: '', ts: Number(row.timestamp) * 1000 });
        });
      }
    } catch { /* index missed; the chain stays in the wallet view */ }
  });
  return [...tally.values()];
}
function mergeDex(lists) {
  const m = new Map();
  lists.flat().forEach((e) => {
    if (!e) return;
    const id = (e.ck || e.chain || '') + '|' + String(e.a || '').toLowerCase();
    const p = m.get(id);
    if (!p) m.set(id, { ...e }); else { p.n += e.n || 0; p.last = Math.max(p.last || 0, e.last || 0); if (!p.labeled && e.labeled) { p.name = e.name; p.sub = e.sub; p.labeled = true; } }
  });
  return [...m.values()].sort((a, b) => b.n - a.n);
}
/* Solana programs come from the built-in list (SOL_PROG_MAP); plumbing programs are never reported */
const SOL_INFRA = new Set(['11111111111111111111111111111111', 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb', 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL', 'ComputeBudget111111111111111111111111111111', 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr', 'Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo']);
async function dexFootprintSol(api, addr) {
  const sigs = await api.rpc(SOL_RPC, 'getSignaturesForAddress', [addr, { limit: 40 }], 'getSignaturesForAddress'), tally = new Map(), unk = new Map();
  await pool((sigs || []).slice(0, 24), 4, async (s) => {
    const x = await api.rpc(SOL_RPC, 'getTransaction', [s.signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 }], 'getTransaction');
    if (!x) return;
    const ids = new Set([...(x.transaction.message.instructions || []), ...((x.meta && x.meta.innerInstructions) || []).flatMap((i) => i.instructions)].map((i) => i.programId).filter(Boolean));
    ids.forEach((id) => {
      const pr = SOL_PROG_MAP[id];
      if (pr) { const e = tally.get(id) || { chain: 'Solana', name: pr.name, sub: pr.sub, kind: pr.kind, a: id, n: 0, last: 0, labeled: true }; e.n++; e.last = Math.max(e.last, (x.blockTime || 0) * 1000); tally.set(id, e); }
      else if (!SOL_INFRA.has(id)) { const u = unk.get(id) || { n: 0, last: 0 }; u.n++; u.last = Math.max(u.last, (x.blockTime || 0) * 1000); unk.set(id, u); }
    });
  });
  /* programs the built-in list does not know: ask the Worker (OtterSec verified-build repos, plus Jupiter and Solscan labels if you set keys) */
  if (BACKEND && unk.size) {
    try {
      const ids = [...unk.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 12).map((e) => e[0]);
      const d = await api.jget(BACKEND + '/sol/program?ids=' + ids.join(','), { name: 'Solana program names', quiet: true, timeout: 15000 });
      const P = (d && d.programs) || {};
      ids.forEach((id) => { const p = P[id]; if (p && p.name) tally.set(id, { chain: 'Solana', name: p.name, sub: p.sub || 'protocol', kind: p.sub || 'protocol', a: id, n: unk.get(id).n, last: unk.get(id).last, labeled: true, unverified: !p.verified }); });
    } catch { /* the Worker did not answer; the programs stay unnamed */ }
  }
  return [...tally.values()].sort((a, b) => b.n - a.n);
}
async function dexFootprintBtc(api, addr) {
  let txs = null, last;
  for (const base of BTC_API) {
    try { const d = await api.jget(base + '/address/' + encodeURIComponent(addr) + '/txs', { name: 'Bitcoin transactions @ ' + new URL(base).host, quiet: true }); if (Array.isArray(d)) { txs = d; break; } } catch (e) { last = e; }
  }
  if (!txs) throw last || new Error('Bitcoin history did not answer');
  const tally = new Map();
  txs.slice(0, 25).forEach((tx) => {
    const ts = tx.status && tx.status.block_time ? tx.status.block_time * 1000 : 0;
    const vins = (tx.vin || []).map((v) => v.prevout && v.prevout.scriptpubkey_address).filter(Boolean);
    const vouts = (tx.vout || []).map((v) => v.scriptpubkey_address).filter(Boolean);
    const spent = vins.includes(addr);
    const cps = (spent ? vouts : vins).filter((a) => a && a !== addr);
    cps.forEach((a) => {
      const kn = knownAddr(a, 'btc');
      const bad = kn && (kn.kind === 'flagged' || kn.kind === 'sanctioned' || kn.kind === 'scam');
      const e = tally.get(a) || { chain: 'Bitcoin', ck: 'btc', name: kn && !bad ? knownLabel(kn) : short(a, 8, 6), sub: kn && !bad ? (kn.type === 'cex' ? 'exchange' : kn.type === 'bridge' ? 'bridge' : kn.sub || '') : '', a, n: 0, last: 0, labeled: !!(kn && !bad) };
      e.n++; e.last = Math.max(e.last, ts); tally.set(a, e);
    });
  });
  return [...tally.values()].sort((a, b) => b.n - a.n).slice(0, 24);
}

/* ================= watchlist engine =================
   Saved addresses are the watchlist. While the app is open (or in a background tab) each one is
   re-checked on a timer and compared with the last snapshot. Nothing runs when the app is closed:
   without a server there is no way to wake a browser, and this app has none by design. */
const WSET = { on: true, every: 60, sound: true, notify: false, minUsd: 1000, mute: {}, ...store.get('ws-wset', {}) };
const snaps = store.get('ws-snaps', {});
let alerts = store.get('ws-alerts', []);
let unread = 0;
const W = { running: false, status: {}, last: 0 };
const saveW = () => store.set('ws-wset', WSET);
function pushAlert(a) {
  if (WSET.mute && WSET.mute[a.type]) return;
  a.id = Date.now() + '-' + Math.random().toString(36).slice(2, 6); a.ts = Date.now();
  alerts.unshift(a); alerts = alerts.slice(0, 100); store.set('ws-alerts', alerts); unread++;
  deliver(a); renderBell(); if (S.mode === 'watch') renderWatch();
}
let audioCtx;
function chime(kind) {
  if (!WSET.sound) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const t = audioCtx.currentTime, notes = kind === 'bad' ? [330, 247] : kind === 'good' ? [523, 659, 784] : [660, 880];
    notes.forEach((f, i) => { const o = audioCtx.createOscillator(), g = audioCtx.createGain(); o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t + i * 0.11); g.gain.exponentialRampToValueAtTime(0.12, t + i * 0.11 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.11 + 0.22); o.connect(g); g.connect(audioCtx.destination); o.start(t + i * 0.11); o.stop(t + i * 0.11 + 0.25); });
  } catch { /* audio blocked until the first tap */ }
}
let titleTimer;
function deliver(a) {
  toastAlert(a); chime(a.sev);
  try { if (navigator.vibrate) navigator.vibrate(a.sev === 'bad' ? [120, 60, 120] : 60); } catch { /* ignore */ }
  if (WSET.notify && 'Notification' in window && Notification.permission === 'granted' && document.hidden) {
    try { const n = new Notification(a.title, { body: a.body, tag: a.id, icon: document.querySelector('link[rel=apple-touch-icon]')?.href }); n.onclick = () => { window.focus(); openAddr(a.addr, 'track'); n.close(); }; } catch { /* some mobile browsers only allow notifications from a service worker */ }
  }
  if (document.hidden) {
    clearInterval(titleTimer); const base = 'Wallet Sonar'; let on = false;
    titleTimer = setInterval(() => { document.title = on ? base : '(' + unread + ') ' + a.title; on = !on; if (!document.hidden) { clearInterval(titleTimer); document.title = base; } }, 1000);
  }
}
async function askNotify() {
  if (!('Notification' in window)) { toast('This browser has no notification support. In-app alerts still work.'); return false; }
  const p = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  WSET.notify = p === 'granted'; saveW();
  toast(p === 'granted' ? 'Desktop notifications on' : 'Notifications blocked. In-app alerts still work.');
  return WSET.notify;
}
