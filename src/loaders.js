'use strict';
/* ---------- loaders: each returns one common model ---------- */
const addLabel = (L, t, k) => { t = String(t || '').trim(); if (t && !L.some((l) => l.t.toLowerCase() === t.toLowerCase())) L.push({ t, k }); };
function labelsOf(ad) {
  const labels = [];
  addLabel(labels, ad.ens_domain_name, 'ens'); addLabel(labels, ad.name, 'name'); addLabel(labels, ad.token && (ad.token.name || ad.token.symbol), 'name');
  [...(ad.public_tags || []), ...(ad.private_tags || []), ...(ad.watchlist_names || [])].forEach((x) => addLabel(labels, x.display_name || x.label, 'tag'));
  ((ad.metadata && ad.metadata.tags) || []).forEach((x) => addLabel(labels, x.name || x.slug, 'tag'));
  return labels;
}
function topCps(txs, n = 6) {
  const m = new Map();
  txs.forEach((t) => {
    if (!t.cp) return;
    const e = m.get(t.cp) || { a: t.cp, n: 0, name: t.cpName || '', val: 0, inn: 0, out: 0 };
    e.n++; e.val += Number.isFinite(t.val) ? t.val : 0; if (t.dir === 'in') e.inn++; if (t.dir === 'out') e.out++;
    if (!e.name && t.cpName) e.name = t.cpName; m.set(t.cp, e);
  });
  return [...m.values()].sort((a, b) => b.n - a.n || b.val - a.val).slice(0, n);
}
async function loadEvm(api, addr, ck) {
  const C = EVM[ck], A = '/addresses/' + addr;
  const [a, c, t, tb, net] = await Promise.allSettled([api.bs(ck, A, 'address'), api.bs(ck, A + '/counters', 'counters'), api.bs(ck, A + '/transactions', 'transactions'), api.bs(ck, A + '/token-balances', 'token balances'), netEvm(api, ck)]);
  const ad = ok(a) || {}, cn = ok(c), nw = ok(net), me = addr.toLowerCase();
  const labels = labelsOf(ad);
  const tagText = labels.map((l) => l.t).join(' | ');
  const scamTags = labels.filter((l) => RE_SCAM.test(l.t)).map((l) => l.t);
  const scam = ad.is_scam === true || String(ad.reputation || '').toLowerCase() === 'scam' || scamTags.length > 0;
  const price = nw && Number.isFinite(nw.price) ? nw.price : Number(ad.exchange_rate);
  const bal = ad.coin_balance != null ? units(ad.coin_balance, 18) : NaN;
  const txs = ((ok(t) || {}).items || []).map((i) => {
    const f = (i.from && i.from.hash) || '', tt = (i.to && i.to.hash) || (i.created_contract && i.created_contract.hash) || '';
    const out = f.toLowerCase() === me, inn = tt.toLowerCase() === me, dir = out && inn ? 'self' : out ? 'out' : 'in';
    const o = dir === 'out' ? (i.to || i.created_contract) : i.from;
    return { id: i.hash, ts: i.timestamp ? Date.parse(i.timestamp) : null, dir, cp: dir === 'out' ? tt : f, cpName: (o && (o.ens_domain_name || o.name)) || '', val: units(i.value || '0', 18), fee: dir !== 'in' && i.fee && i.fee.value ? units(i.fee.value, 18) : 0, ok: i.status === 'ok' ? true : i.status === 'error' ? false : null };
  });
  const tokens = (Array.isArray(ok(tb)) ? ok(tb) : []).filter((x) => x.token && x.token.type === 'ERC-20').map((x) => {
    const tk = x.token, dec = Number(tk.decimals || 0), amt = units(x.value, dec), px = Number(tk.exchange_rate) || 0;
    const nm = (tk.name || '') + ' ' + (tk.symbol || '');
    const sp = spamInfo(tk, amt, px); void nm;
    return { name: tk.name || 'Unknown', sym: tk.symbol || '', amt, usd: amt * px, addr: tk.address_hash || tk.address || '', icon: tk.icon_url || '', spam: sp.spam, why: sp.why, holders: Number(tk.holders_count) };
  }).sort((a, b) => (a.spam - b.spam) || (b.usd - a.usd) || (b.amt - a.amt));
  const fails = txs.filter((x) => x.ok === false).length;
  const txCount = cn ? Number(cn.transactions_count) : (ok(a) ? undefined : 0);
  return {
    fam: 'evm', ck, chain: C.name, sym: C.sym, addr, exists: !!ok(a),
    kind: ad.token ? `Token contract${ad.token.symbol ? ' · ' + ad.token.symbol : ''}` : ad.is_contract ? (ad.implementation_address || ad.implementation_name ? 'Proxy contract' : 'Smart contract') : 'Externally owned account',
    labels, verified: ad.is_contract ? ad.is_verified === true : null, isContract: !!ad.is_contract, isToken: !!ad.token, tokenIcon: (ad.token && ad.token.icon_url) || '', ensName: ad.ens_domain_name || '',
    bal, price, txCount, transfers: cn ? Number(cn.token_transfers_count) : NaN, txs, tokens, net: nw,
    feesPaid: txs.reduce((x, t2) => x + t2.fee, 0),
    links: [['Blockscout', C.bs + '/address/' + addr], ['Explorer', C.ex + '/address/' + addr]],
    sig: { scam, scamTags, mixer: RE_MIXER.test(tagText), unverifiedContract: !!ad.is_contract && ad.is_verified !== true, spamTokens: tokens.filter((x) => x.spam).length, failRate: txs.length ? fails / txs.length : 0, sampleN: txs.length, txCount, named: labels.some((l) => l.k === 'ens' || l.k === 'name'), verified: ad.is_verified === true },
    note: ok(a) ? '' : 'This address has no record on ' + C.name + ' yet.'
  };
}
async function loadBtc(api, addr) {
  const first = async (p, n) => { let e; for (const b of BTC_API) { try { return await api.jget(b + p, { name: `${new URL(b).host} ${n}` }); } catch (x) { e = x; } } throw e; };
  const [a, t, net] = await Promise.allSettled([first('/address/' + addr, 'address'), first('/address/' + addr + '/txs', 'transactions'), netBtc(api)]);
  const ad = ok(a), nw = ok(net);
  const cs = (ad && ad.chain_stats) || {}, ms = (ad && ad.mempool_stats) || {};
  const sats = ad ? (cs.funded_txo_sum - cs.spent_txo_sum) + (ms.funded_txo_sum - ms.spent_txo_sum) : NaN;
  const txs = (Array.isArray(ok(t)) ? ok(t) : []).map((x) => {
    let inn = 0, out = 0;
    x.vin.forEach((v) => { if (v.prevout && v.prevout.scriptpubkey_address === addr) inn += v.prevout.value; });
    x.vout.forEach((v) => { if (v.scriptpubkey_address === addr) out += v.value; });
    const delta = out - inn, dir = delta > 0 ? 'in' : delta < 0 ? 'out' : 'self';
    const others = dir === 'out' ? x.vout.filter((v) => v.scriptpubkey_address && v.scriptpubkey_address !== addr).sort((p, q) => q.value - p.value).map((v) => v.scriptpubkey_address) : x.vin.map((v) => v.prevout && v.prevout.scriptpubkey_address).filter((a2) => a2 && a2 !== addr);
    return { id: x.txid, ts: x.status && x.status.block_time ? x.status.block_time * 1000 : null, dir, cp: others[0] || '', all: others, cpName: others.length > 1 ? `+${others.length - 1} more` : '', val: Math.abs(delta) / 1e8, fee: inn > 0 ? x.fee / 1e8 : 0, ok: x.status && x.status.confirmed ? true : null };
  });
  let kind = 'Bitcoin address';
  if (/^bc1p/i.test(addr)) kind = 'Taproot (P2TR)'; else if (/^bc1q/i.test(addr)) kind = addr.length > 45 ? 'Native SegWit script (P2WSH)' : 'Native SegWit (P2WPKH)'; else if (addr[0] === '3') kind = 'Script hash (P2SH)'; else if (addr[0] === '1') kind = 'Legacy (P2PKH)';
  const txCount = ad ? (cs.tx_count || 0) + (ms.tx_count || 0) : undefined;
  return {
    fam: 'btc', chain: 'Bitcoin', sym: 'BTC', addr, exists: !!ad, kind, labels: [], verified: null, isContract: false,
    bal: sats / 1e8, price: nw ? nw.price : NaN, txCount, transfers: NaN, txs, tokens: [], net: nw, feesPaid: txs.reduce((x, t2) => x + t2.fee, 0),
    extra: ad ? [['Total received', nf(cs.funded_txo_sum / 1e8, 4) + ' BTC'], ['Total sent', nf(cs.spent_txo_sum / 1e8, 4) + ' BTC'], ['Unspent outputs', nf(cs.funded_txo_count - cs.spent_txo_count, 0)]] : [],
    links: [['mempool.space', 'https://mempool.space/address/' + addr]],
    sig: { scam: false, scamTags: [], mixer: false, unverifiedContract: false, spamTokens: 0, failRate: 0, sampleN: txs.length, txCount, named: false, verified: false },
    note: ad ? '' : 'The address lookup failed on every Bitcoin API. See the Details tab.'
  };
}
/* Solana token names, prices and pictures come from DexScreener pools (keyless, up to 30 mints per call) */
async function solTokenMeta(api, toks) {
  const top = toks.slice(0, 30); if (!top.length) return;
  try {
    const d = await api.jget('https://api.dexscreener.com/tokens/v1/solana/' + top.map((t) => t.mint).join(','), { name: 'DexScreener Solana tokens', quiet: true });
    const best = {};
    (Array.isArray(d) ? d : []).forEach((p) => {
      const b = p && p.baseToken; if (!b || !b.address) return;
      const liq = (p.liquidity && p.liquidity.usd) || 0;
      if (!best[b.address] || liq > best[b.address].liq) best[b.address] = { liq, name: b.name, sym: b.symbol, px: Number(p.priceUsd), icon: p.info && p.info.imageUrl };
    });
    top.forEach((t) => {
      const m = best[t.mint]; t.addr = t.mint; if (!m) return;
      t.name = m.name || t.name; t.sym = m.sym || ''; t.icon = m.icon || ''; t.usd = Number.isFinite(m.px) ? m.px * t.amt : NaN;
      const sp = spamInfo({ name: t.name, symbol: t.sym }, t.amt, m.px); t.spam = sp.spam && !(m.liq > 50000); t.why = sp.why;
    });
  } catch { /* leave mints as they are */ }
  toks.forEach((t) => { t.addr = t.mint; });
}
/* public Solana nodes differ: some return an empty or refused answer for history. Ask all of them and keep the longest list. */
async function bestSigs(api, addr) {
  const rs = await Promise.allSettled(SOL_RPC.map((u) => api.rpc([u], 'getSignaturesForAddress', [addr, { limit: 40 }], 'Solana signatures @ ' + new URL(u).host)));
  const lists = rs.filter((r) => r.status === 'fulfilled' && Array.isArray(r.value)).map((r) => r.value);
  if (!lists.length) throw (rs.find((r) => r.status === 'rejected') || {}).reason || new Error('no answer');
  const best = lists.sort((a, b) => b.length - a.length)[0];
  best.polled = rs.length; best.answered = lists.length; best.withData = lists.filter((l) => l.length).length;
  return best;
}
async function loadSol(api, addr) {
  const R = (m, p, n) => api.rpc(SOL_RPC, m, p, n);
  const [b, ai, sg, t1, t2, net, px] = await Promise.allSettled([R('getBalance', [addr], 'getBalance'), R('getAccountInfo', [addr, { encoding: 'jsonParsed' }], 'getAccountInfo'), bestSigs(api, addr), R('getTokenAccountsByOwner', [addr, { programId: TOKEN_PROGS[0] }, { encoding: 'jsonParsed' }], 'token accounts'), R('getTokenAccountsByOwner', [addr, { programId: TOKEN_PROGS[1] }, { encoding: 'jsonParsed' }], 'Token-2022 accounts'), netSol(api), api.jget('https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd', { name: 'CoinGecko SOL price' })]);
  let bal = ok(b) ? ok(b).value / 1e9 : NaN, acc = ok(ai) && ok(ai).value, sgRaw = Array.isArray(ok(sg)), hasFunds = (ok(b) && ok(b).value > 0) || (acc && acc.lamports > 0), emptyLie = sgRaw && !ok(sg).length && hasFunds, sgOk = sgRaw && !emptyLie, sigs = sgOk ? ok(sg) : [];
  let kind = 'Solana account';
  if (acc === null) kind = 'Empty address (no account on chain)';
  else if (acc) {
    const par = acc.data && acc.data.parsed;
    if (acc.executable) kind = 'Program';
    else if (acc.owner === '11111111111111111111111111111111') kind = 'Wallet (system account)';
    else if (TOKEN_PROGS.includes(acc.owner) && par) kind = par.type === 'mint' ? 'Token mint' : 'Token account';
    else kind = 'Account owned by ' + short(acc.owner, 6, 4);
  }
  let fmRows = null;
  if (!sgOk) { try { const h = await solFmHistory(api, addr); if (h.length) fmRows = h; } catch { /* no fallback */ } }
  const histOk = sgOk || !!fmRows;
  let rows = fmRows || sigs.map((s) => ({ id: s.signature, ts: s.blockTime ? s.blockTime * 1000 : null, dir: '', cp: '', cpName: '', val: NaN, fee: 0, ok: s.err ? false : true }));
  const det = rows.filter((r) => !r.dir).slice(0, 20);
  await pool(det, 4, async (r) => {
    const x = await R('getTransaction', [r.id, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 }], 'getTransaction');
    if (!x) return;
    const w = x.transaction.message.accountKeys, keys = w.map((k) => k.pubkey || k);
    const ix = keys.indexOf(addr), payer = keys[0];
    r.dir = payer === addr ? 'out' : 'in';
    r.fee = payer === addr ? x.meta.fee / 1e9 : 0;
    if (ix >= 0) r.val = Math.abs(x.meta.postBalances[ix] - x.meta.preBalances[ix]) / 1e9;
    const other = w.findIndex((k, j) => keys[j] !== addr && (k.writable || r.dir === 'in'));
    r.cp = r.dir === 'out' ? (keys[other] || '') : payer;
  });
  const toks = [...(ok(t1) ? ok(t1).value : []), ...(ok(t2) ? ok(t2).value : [])].map((x) => { const inf = x.account.data.parsed.info; return { name: short(inf.mint, 6, 4), sym: '', mint: inf.mint, amt: inf.tokenAmount.uiAmount, usd: NaN, spam: false }; }).filter((x) => x.amt > 0).sort((a, b) => b.amt - a.amt);
  await solTokenMeta(api, toks);
  const fails = rows.filter((x) => x.ok === false).length;
  const pxv = ok(px) && ok(px).solana ? ok(px).solana.usd : NaN;
  return {
    fam: 'sol', chain: 'Solana', sym: 'SOL', addr, exists: !!ok(b) || !!ok(sg), kind, labels: [], verified: null, isContract: !!(acc && acc.executable),
    bal, price: pxv, txCount: histOk ? rows.length : undefined, txCountText: !histOk ? '—' : rows.length >= 40 || (fmRows && rows.length >= 20) ? rows.length + '+' : String(rows.length), transfers: NaN, txs: rows, tokens: toks,
    tokenNote: toks.some((x) => !x.sym) ? 'Tokens with no listed pool have no public name or price, so they are shown by mint address.' : '',
    net: ok(net), feesPaid: rows.reduce((x, t) => x + t.fee, 0), feeNote: 'newest 20 transactions',
    links: [['Solscan', 'https://solscan.io/account/' + addr], ['Solana Explorer', 'https://explorer.solana.com/address/' + addr]],
    sig: { scam: false, scamTags: [], mixer: false, unverifiedContract: false, spamTokens: 0, failRate: rows.length ? fails / rows.length : 0, sampleN: rows.length, txCount: rows.length, named: false, verified: false },
    histInfo: sgRaw ? { polled: ok(sg).polled, answered: ok(sg).answered, withData: ok(sg).withData, fm: fmRows ? 'ok' : (!sgOk ? 'no rows' : '') } : null,
    noteInfo: !!(emptyLie || fmRows), txSub: fmRows ? 'latest transfers (SolanaFM)' : '',
    note: !ok(b) && !histOk ? 'The Solana RPC nodes did not answer. See the Details tab.' : fmRows ? 'The public Solana nodes returned no history for this wallet, so the list below comes from SolanaFM instead. It shows the latest transfers only.' : !sgOk ? (emptyLie ? 'This wallet holds SOL, so it has history, but the free public nodes returned an empty list (they often keep only recent data or limit browsers). Balance and tokens are real. Open Solscan or Solana Explorer for the full list.' : 'Transaction history could not be read because the public RPC nodes refused the request. Balance and tokens are shown; try again in a minute.') : ''
  };
}

/* ---------- address classification (EVM) ---------- */
/* A community list hit alone is weak evidence for a busy service: exchanges, relayers and solvers touch thousands of addresses,
   some of them scammers or their victims. Hard evidence (sanctions, mixers, explicit scam labels) is never softened. */
const HUB_TX = 20000;
async function classifyAddr(api, ck, addr, sanc, opts = {}) {
  const k = key(addr, 'evm');
  const [a, o, c] = await Promise.allSettled([api.bs(ck, '/addresses/' + addr, 'address info'), opts.oracle ? oracleCheck(api, addr) : Promise.resolve(false), opts.hub ? api.bs(ck, '/addresses/' + addr + '/counters', 'activity count') : Promise.resolve(null)]);
  const ad = ok(a), labels = labelsOf(ad || {});
  /* the built-in list and the label snapshot come first: they name the exact entity, not just a category */
  const kn = knownAddr(addr, ck), known = kn && kn.kind !== 'flagged' ? kn : null;
  if (kn && kn.kind === 'flagged') addLabel(labels, knownLabel(kn), 'list');
  const text = labels.map((l) => l.t).join(' | ');
  const sanctioned = (sanc.ofacOk && sanc.sets.some((s) => s.has(k))) || (o.status === 'fulfilled' && o.value === true);
  const rkh = (typeof S !== 'undefined' && S.ctx && S.ctx.rk) ? S.ctx.rk.hit(addr) : null;
  const cn = ok(c), txCount = cn && cn.transactions_count != null ? Number(cn.transactions_count) : NaN;
  const hub = Number.isFinite(txCount) && txCount >= HUB_TX;
  const svc = known ? known.type : classifyLabel(text), labelScam = !!(ad && ((ad.is_scam === true && !hub) || RE_SCAM.test(text)));
  let type;
  if (sanctioned || (rkh && rkh.kind === 'sanctioned')) type = 'sanctioned';
  else if ((rkh && rkh.kind === 'mixer') || svc === 'mixer') type = 'mixer';
  else if (labelScam) type = 'scam';
  else if (rkh && !svc && !hub) type = 'scam';
  else if (svc) type = svc;
  else if (hub) type = 'hub';
  else type = ad && ad.is_contract ? 'contract' : 'wallet';
  const hard = type === 'sanctioned' || type === 'mixer' || type === 'scam';
  /* how the label was found, so the interface can say it */
  const tagged = !known && svc && labels[0] ? labels[0].t : '';
  const pf = !known && !svc && !hard && type === 'contract' && ad && ad.name ? platformOf(ad.name) : null;
  if (pf) type = pf.sub === 'bridge' ? 'bridge' : 'defi';
  const sub = known ? known.sub : pf ? pf.sub : (type === 'defi' || type === 'bridge') ? subOf(text) : '';
  const hint = !known && !svc && !pf && ad && ad.is_contract && ad.name && subOf(ad.name) ? 'Named like a ' + SUB_LABEL[subOf(ad.name)] + ' contract (by its name only)' : '';
  return {
    type, sub, flag: hard ? rkh : null, softFlag: !hard && rkh ? rkh : null, txCount,
    name: known ? known.name : pf ? pf.name : tagged, role: known ? known.role : '',
    label: known ? knownLabel(known) : pf ? pf.name + ' · ' + ad.name : (labels[0] ? labels[0].t : (rkh && hard ? rkh.src : '')),
    conf: known ? known.conf : svc ? 'tag' : pf ? 'name' : '', src: known ? known.src : pf ? 'Protocol directory' : '', where: known ? known.where : '', unverified: !!(known && known.unverified), hint,
    labels, isContract: !!(ad && ad.is_contract), verified: !!(ad && ad.is_verified), known: !!ad
  };
}

/* ---------- funding trace (EVM) ---------- */
const NATIVE_DUST = 1e-4;
async function firstIncoming(api, ck, addr) {
  const me = addr.toLowerCase(), sym = EVM[ck].sym;
  const base = { module: 'account', sort: 'asc', page: '1', offset: '25', address: addr };
  const [e, i] = await Promise.allSettled([api.acct(ck, { ...base, action: 'txlist', filter_by: 'to' }, 'earliest incoming'), api.acct(ck, { ...base, action: 'txlistinternal' }, 'earliest internal')]);
  const er = e.status === 'fulfilled' ? okRows(e.value) : null, ir = i.status === 'fulfilled' ? okRows(i.value) : null;
  if (er === null && ir === null) return { err: true };
  const cands = [];
  (er || []).forEach((t) => { const v = units(t.value || '0', 18); if ((t.to || '').toLowerCase() === me && t.isError !== '1' && v >= NATIVE_DUST) cands.push({ tx: t.hash, ts: Number(t.timeStamp) * 1000, block: Number(t.blockNumber), idx: Number(t.transactionIndex || 0), from: t.from, value: v, asset: sym, kind: 'external' }); });
  (ir || []).forEach((t) => { const v = units(t.value || '0', 18); if ((t.to || '').toLowerCase() === me && t.isError !== '1' && v >= NATIVE_DUST) cands.push({ tx: t.transactionHash, ts: Number(t.timeStamp) * 1000, block: Number(t.blockNumber), idx: Number(t.index || 0), from: t.from, value: v, asset: sym, kind: 'internal' }); });
  cands.sort((a, b) => a.block - b.block || a.idx - b.idx);
  const partial = (er && er.length >= 25) || (ir && ir.length >= 25) || er === null || ir === null;
  if (cands.length) return { fi: cands[0], partial: false, senders: senderSummary(cands, cands[0].from, ck), seen: cands.length };
  try {
    const tk = okRows(await api.acct(ck, { ...base, action: 'tokentx' }, 'earliest token transfer')) || [];
    const t = tk.find((x) => (x.to || '').toLowerCase() === me && !RE_SPAMTOKEN.test((x.tokenName || '') + ' ' + (x.tokenSymbol || '')) && (() => { try { return BigInt(x.value) > 0n; } catch { return false; } })());
    if (t) return { fi: { tx: t.hash, ts: Number(t.timeStamp) * 1000, block: Number(t.blockNumber), from: t.from, value: units(t.value, Number(t.tokenDecimal || 0)), asset: t.tokenSymbol || 'token', kind: 'token' }, partial: false };
  } catch { /* token list unavailable */ }
  return { fi: null, partial };
}
async function firstIncomingV2(api, ck, addr) {
  const me = addr.toLowerCase();
  let params = null, all = [], more = false;
  for (let p = 0; p < 6; p++) {
    const d = await api.bs(ck, '/addresses/' + addr + '/transactions?filter=to' + (params ? '&' + new URLSearchParams(params) : ''), 'funding fallback page ' + (p + 1));
    all.push(...(d.items || [])); more = !!d.next_page_params; if (!more) break; params = d.next_page_params;
  }
  const c = all.filter((i) => i.to && i.to.hash.toLowerCase() === me && i.status === 'ok' && units(i.value || '0', 18) >= NATIVE_DUST).sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp))[0];
  return { fi: c ? { tx: c.hash, ts: Date.parse(c.timestamp), block: c.block_number, from: c.from.hash, value: units(c.value, 18), asset: EVM[ck].sym, kind: 'external' } : null, partial: more, fallback: true };
}
const SERVICE_STOP = ['sanctioned', 'scam', 'mixer', 'cex', 'defi', 'contract'];
async function traceFunding(api, m, sanc, fund, progress) {
  fund = fund || { status: 'loading', hops: [{ addr: m.addr, ck: m.ck, depth: 0, entity: { type: m.isContract ? 'contract' : 'wallet', label: '' } }], seen: [m.ck + '|' + m.addr.toLowerCase()], partial: false, reason: '', stop: null, limit: 0 };
  fund.status = 'loading'; fund.stop = null; fund.limit += 10;
  try { await dirLoad(); } catch { /* the label snapshot is optional */ }
  while (true) {
    const cur = fund.hops[fund.hops.length - 1], cck = cur.ck || m.ck;
    if (cur.depth >= fund.limit) { fund.stop = 'depth'; break; }
    progress('Tracing funding origin… hop ' + (cur.depth + 1));
    let r = await firstIncoming(api, cck, cur.addr);
    if (r.err) { try { r = await firstIncomingV2(api, cck, cur.addr); } catch { r = { err: true }; } }
    if (r.err) { fund.stop = 'error'; fund.reason = fund.hops.length === 1 ? 'The funding endpoints did not answer.' : 'Lookup failed at hop ' + (cur.depth + 1) + '.'; break; }
    if (r.partial) fund.partial = true;
    if (!r.fi) { fund.stop = 'no-incoming'; break; }
    cur.fundedBy = { ...r.fi, ck: cck, others: r.senders || [], seen: r.seen || 0 };
    const f = r.fi.from, fk = cck + '|' + f.toLowerCase();
    if (fund.seen.includes(fk)) { fund.stop = 'cycle'; break; }
    fund.seen.push(fk);
    progress('Tracing funding origin… identifying hop ' + (cur.depth + 1));
    let ent = await classifyAddr(api, cck, f, sanc, { oracle: true, hub: true });
    try { ent = await refineEntity(api, cck, ent, f); } catch { /* the pattern check is optional */ }
    const hop = { addr: f, ck: cck, depth: cur.depth + 1, entity: ent };
    fund.hops.push(hop);
    if (ent.type === 'hub' && ent.sub === 'market maker') { fund.stop = 'mm'; break; }
    if (ent.type === 'bridge' || ent.type === 'hub') {
      progress('Tracing funding origin… asking bridge indexers');
      const br = await resolveBridge(api, { ck: cck, tx: r.fi.tx, from: f, to: cur.addr, ent });
      hop.bridge = br;
      if (!br.found) { fund.stop = ent.type === 'bridge' ? 'bridge-unresolved' : 'hub'; break; }
      hop.fundedBy = { crossing: true, bridge: br.name, srcName: br.srcName, srcCk: br.srcCk, tx: br.srcTx, ck: br.srcCk || cck, note: br.note };
      if (!br.fromAddr) { fund.stop = 'bridge-chain'; break; }
      if (!br.srcCk) { fund.stop = 'bridge-far'; hop.farAddr = br.fromAddr; break; }
      const sk = br.srcCk + '|' + br.fromAddr.toLowerCase();
      if (fund.seen.includes(sk)) { fund.stop = 'cycle'; break; }
      fund.seen.push(sk);
      let se = await classifyAddr(api, br.srcCk, br.fromAddr, sanc, { oracle: true, hub: true });
      try { se = await refineEntity(api, br.srcCk, se, br.fromAddr); } catch { /* optional */ }
      fund.hops.push({ addr: br.fromAddr, ck: br.srcCk, depth: hop.depth + 1, entity: se, crossed: { bridge: br.name, from: cck } });
      if (se.type !== 'wallet') { fund.stop = se.likely ? 'cex-likely' : se.type; break; }
      continue;
    }
    if (ent.type !== 'wallet') { fund.stop = ent.likely ? 'cex-likely' : ent.type; break; }
  }
  fund.status = (fund.stop === 'error' && fund.hops.length === 1) ? 'unavailable' : (fund.partial || fund.stop === 'depth' || fund.stop === 'error') ? 'partial' : 'ok';
  return fund;
}

/* ---------- approvals (EVM) ---------- */
const T_APPROVAL = '0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925';
const T_APPALL = '0x17307eab39ab6107e8899845ad3d59bd9653f200f220920489ca2b5937696c31';
const U255 = 1n << 255n, U128 = 1n << 128n;
const pad32 = (a) => a.toLowerCase().replace('0x', '').padStart(64, '0');
async function ethCall(api, ck, to, data) {
  const C = EVM[ck];
  if (C.rpc) { try { return await api.rpc(C.rpc, 'eth_call', [{ to, data }, 'latest'], 'eth_call @ ' + C.name); } catch { /* try the explorer proxy */ } }
  const d = await api.acct(ck, { module: 'proxy', action: 'eth_call', to, data, tag: 'latest' }, 'eth_call (explorer proxy)');
  if (d && typeof d.result === 'string' && d.result.startsWith('0x')) return d.result;
  throw new Error('no result');
}
function approvalRisk(it) {
  const t = it.spender.type, unl = it.unlimited || it.nftAll;
  if (t === 'sanctioned' || t === 'scam' || t === 'mixer') return 'high';
  if (t === 'defi' || t === 'cex' || t === 'bridge' || t === 'hub') return 'low';
  if (!it.spender.known) return unl ? 'medium' : 'low';
  if (!it.spender.isContract) return unl ? 'high' : 'medium';
  if (!it.spender.verified) return unl ? 'high' : 'medium';
  return unl ? 'medium' : 'low';
}
async function loadApprovals(api, m, sanc, progress) {
  const ck = m.ck, owner = '0x' + pad32(m.addr);
  const q = (topic0, n, from = '0', to = 'latest') => api.acct(ck, { module: 'logs', action: 'getLogs', fromBlock: String(from), toBlock: String(to), topic0, topic1: owner, topic0_1_opr: 'and' }, n);
  const rows = (r) => (r.status === 'fulfilled' ? okRows(r.value) : null);
  let [a, b] = await Promise.allSettled([q(T_APPROVAL, 'approval logs'), q(T_APPALL, 'approval-for-all logs')]);
  let ra = rows(a), rb = rows(b), chunked = false;
  /* A single query over the whole chain can time out for a very active address. Retry once, then read it in block ranges. */
  if (ra === null || rb === null) {
    await sleep(700);
    if (ra === null) ra = rows(await Promise.allSettled([q(T_APPROVAL, 'approval logs (retry)')]).then((x) => x[0]));
    if (rb === null) rb = rows(await Promise.allSettled([q(T_APPALL, 'approval-for-all logs (retry)')]).then((x) => x[0]));
  }
  if (ra === null || rb === null) {
    try {
      const h = await api.acct(ck, { module: 'block', action: 'eth_block_number' }, 'latest block');
      const top = parseInt(String(h && h.result), 16);
      if (Number.isFinite(top) && top > 0) {
        const N = 8, step = Math.ceil((top + 1) / N), spans = [];
        for (let i = 0; i < N; i++) spans.push([i * step, Math.min(top, (i + 1) * step - 1)]);
        const grab = async (topic0, nm) => {
          const out = []; let fails = 0;
          await pool(spans, 3, async ([f, t]) => { const r = rows((await Promise.allSettled([q(topic0, nm + ' ' + f, f, t)]))[0]); if (r === null) fails++; else out.push(...r); });
          return fails === spans.length ? null : { out, fails };
        };
        if (ra === null) { const g = await grab(T_APPROVAL, 'approval logs range'); if (g) { ra = g.out; chunked = chunked || g.fails > 0; } }
        if (rb === null) { const g = await grab(T_APPALL, 'approval-for-all logs range'); if (g) { rb = g.out; chunked = chunked || g.fails > 0; } }
      }
    } catch { /* fall through to unavailable */ }
  }
  if (ra === null && rb === null) return { status: 'unavailable', reason: 'The explorer log endpoint did not answer (it may be rate-limited or the address has too much history). Try again in a minute.', items: [], summary: null };
  const partial = chunked || (ra && ra.length >= 1000) || (rb && rb.length >= 1000) || ra === null || rb === null;
  const latest = new Map();
  const seq = (l) => Number(l.blockNumber) * 1e6 + Number(l.logIndex || 0);
  const take = (l, nft) => {
    const t = l.topics || [];
    if (!t[2]) return;
    if (!nft && t[3]) return; /* ERC-721 single-token approval, not an allowance */
    const spender = '0x' + String(t[2]).slice(-40).toLowerCase(), token = String(l.address).toLowerCase();
    let amount = 0n; try { amount = BigInt(l.data && l.data !== '0x' ? l.data : '0x0'); } catch { /* keep 0 */ }
    const k = (nft ? 'n|' : 'e|') + token + '|' + spender, prev = latest.get(k);
    if (!prev || seq(l) >= prev.seq) latest.set(k, { seq: seq(l), nft, token, spender, amount, ts: Number(l.timeStamp) * 1000 });
  };
  (ra || []).forEach((l) => take(l, false)); (rb || []).forEach((l) => take(l, true));
  let items = [...latest.values()].filter((x) => x.amount > 0n).sort((x, y) => y.seq - x.seq).slice(0, 40);
  progress('Reading approvals… checking ' + items.length + ' allowances');
  await pool(items, 6, async (it) => {
    try {
      const data = it.nft ? '0xe985e9c5' + pad32(m.addr) + pad32(it.spender) : '0xdd62ed3e' + pad32(m.addr) + pad32(it.spender);
      const r = await ethCall(api, ck, it.token, data);
      it.amount = BigInt(r); it.checked = true;
    } catch { it.checked = false; }
  });
  items = items.filter((x) => x.amount > 0n);
  const tokens = [...new Set(items.map((x) => x.token))].slice(0, 25), spenders = [...new Set(items.map((x) => x.spender))].slice(0, 25);
  const tinfo = {}, sinfo = {};
  progress('Reading approvals… identifying contracts');
  await Promise.all([
    pool(tokens, 5, async (t) => { const d = await api.bs(ck, '/tokens/' + t, 'token info'); tinfo[t] = { name: d.name || '', sym: d.symbol || '', dec: Number(d.decimals || 0) }; }),
    pool(spenders, 5, async (s) => { sinfo[s] = await classifyAddr(api, ck, s, sanc); })
  ]);
  const out = items.map((x) => {
    const ti = tinfo[x.token] || { name: '', sym: '', dec: 18 };
    const unl = !x.nft && x.amount >= U255;
    const it = { token: x.token, tokenName: ti.name, sym: ti.sym, dec: ti.dec, nftAll: x.nft, spender: { addr: x.spender, ...(sinfo[x.spender] || { type: 'unknown', label: '', labels: [], isContract: false, verified: false, known: false }) }, amountRaw: x.amount.toString(), unlimited: unl, veryHigh: !x.nft && !unl && x.amount >= U128, ts: x.ts, checked: x.checked !== false && x.checked !== undefined };
    it.risk = approvalRisk(it);
    return it;
  });
  const rank = { high: 0, medium: 1, low: 2 };
  out.sort((x, y) => rank[x.risk] - rank[y.risk] || y.ts - x.ts);
  const c = (r) => out.filter((x) => x.risk === r).length;
  const level = !out.length ? 'None' : c('high') ? 'High' : c('medium') ? 'Medium' : 'Low';
  return { status: partial ? 'partial' : 'ok', reason: partial ? 'Only part of the approval history could be read.' : '', items: out, summary: { total: out.length, unlimited: out.filter((x) => x.unlimited || x.nftAll).length, high: c('high'), medium: c('medium'), low: c('low'), level, cls: level === 'High' ? 'bad' : level === 'Medium' ? 'warn' : 'good' } };
}

