'use strict';
/* ---------- counterparties ---------- */
async function classifyCps(api, m, sanc) {
  try { await dirLoad(); } catch { /* the label snapshot is optional */ }
  const items = topCps(m.txs, 12).map((x) => ({ a: x.a, n: x.n, val: x.val, inn: x.inn, out: x.out, name: x.name, label: x.name, type: null, sub: '', conf: '' }));
  items.forEach((it) => { if (sanc.ofacOk && sanc.sets.some((s) => s.has(key(it.a, m.fam)))) it.type = 'sanctioned'; });
  const apply = (it, c) => { it.type = c.type; it.sub = c.sub || ''; it.label = c.label || it.name; it.conf = c.conf || ''; it.src = c.src || ''; it.unverified = !!c.unverified; it.where = c.where || ''; it.hint = c.hint || ''; it.ename = c.name || ''; };
  if (m.fam === 'evm') {
    await pool(items.filter((i) => !i.type), 4, async (it) => { const c = await classifyAddr(api, m.ck, it.a, sanc, { hub: true }); apply(it, c); it.soft = c.softFlag ? c.softFlag.src : ''; it.txCount = c.txCount; it.isContract = c.isContract; });
    /* an unlabeled wallet this one only SENT to, whose own payments go to one listed exchange wallet, is that exchange's deposit address */
    const cand = items.filter((i) => (i.type === 'wallet') && i.out > 0 && !i.inn && !i.isContract).slice(0, 4);
    await pool(cand, 2, async (it) => {
      const d = await depositSink(api, m.ck, it.a);
      if (d) { it.type = 'cex'; it.sub = ''; it.likely = true; it.conf = 'behaviour'; it.label = 'Likely ' + d.name + ' deposit address'; it.ename = d.name; it.hint = 'Every payment it sent went to ' + knownLabel(d) + ' and it has a short history. That is how an exchange deposit address looks, but it is inferred from where the funds went, not labeled.'; }
    });
  } else {
    items.filter((i) => !i.type).forEach((it) => { const k = knownAddr(it.a, m.fam === 'sol' ? 'sol' : m.fam === 'btc' ? 'btc' : undefined); if (k && k.kind !== 'flagged') apply(it, { type: k.type, sub: k.sub, label: knownLabel(k), conf: k.conf, src: k.src, unverified: k.unverified, name: k.name }); });
  }
  items.forEach((it) => { if (!it.type) it.type = m.fam === 'evm' ? 'wallet' : 'unknown'; });
  const breakdown = {};
  items.forEach((it) => { breakdown[it.type] = (breakdown[it.type] || 0) + it.n; });
  return { status: 'ok', items, breakdown, total: items.reduce((a, x) => a + x.n, 0) };
}
/* Where does a small wallet send what it receives? If every outgoing payment goes to one address from the exchange list, return that exchange. */
async function depositSink(api, ck, addr) {
  let d; try { d = await api.bs(ck, '/addresses/' + addr + '/transactions', 'deposit check ' + short(addr, 6, 4)); } catch { return null; }
  const me = addr.toLowerCase(), outs = ((d && d.items) || []).filter((i) => i.from && i.from.hash && i.from.hash.toLowerCase() === me && i.to && i.to.hash && units(i.value || '0', 18) > 0);
  if (!outs.length || ((d && d.items) || []).length > 30) return null;
  const sinks = new Set(outs.map((i) => i.to.hash.toLowerCase()));
  if (sinks.size !== 1) return null;
  const k = knownAddr([...sinks][0], ck);
  return k && k.kind === 'cex' ? k : null;
}
function relatedOf(m) {
  const rel = new Map();
  const add = (a, reason, w) => { const k = a.toLowerCase(); const e = rel.get(k) || { a, reasons: [], w: 0 }; if (!e.reasons.includes(reason)) { e.reasons.push(reason); e.w += w; } rel.set(k, e); };
  const f = m.x && m.x.funding;
  if (f && f.hops) f.hops.slice(1).forEach((h) => add(h.addr, (h.depth === 1 ? 'Funded this wallet' : 'Funding hop ' + h.depth) + (h.ck && h.ck !== m.ck && EVM[h.ck] ? ' on ' + EVM[h.ck].name : ''), h.depth === 1 ? 5 : 3));
  topCps(m.txs, 20).forEach((c) => {
    if (c.n >= 2) add(c.a, 'Frequent counterparty (' + c.n + ' tx)', 2);
    if (c.inn && c.out) add(c.a, 'Sent and received', 2);
  });
  return [...rel.values()].sort((a, b) => b.w - a.w).slice(0, 8);
}


/* ================= bridge resolvers =================
   Input: the transaction that delivered funds on the destination chain.
   Each resolver asks one public, keyless source who sent it and from where.
   Rules:
   - A resolver never guesses. No answer means "unresolved", and unresolved is never reported as clean.
   - Adding a bridge is one entry in BRIDGES.
   - Every call is logged in the "Data sources" list, so a failing indexer is visible.
   Result: { found, name, srcId, srcName, srcCk, fromAddr, srcTx, note, tried: [{ name, ok, hit }] }
*/
const CHAIN_NAMES = { 1: 'Ethereum', 10: 'Optimism', 56: 'BNB Chain', 100: 'Gnosis', 130: 'Unichain', 137: 'Polygon', 146: 'Sonic', 250: 'Fantom', 324: 'zkSync', 999: 'HyperEVM', 1101: 'Polygon zkEVM', 5000: 'Mantle', 8453: 'Base', 34443: 'Mode', 42161: 'Arbitrum', 42170: 'Arbitrum Nova', 42220: 'Celo', 43114: 'Avalanche', 59144: 'Linea', 80094: 'Berachain', 81457: 'Blast', 534352: 'Scroll', 7565164: 'Solana', 7777777: 'Zora' };
const SOLANA_IDS = [7565164, 1151111081099710];
const LZ_EID = { 30101: 1, 30102: 56, 30106: 43114, 30109: 137, 30110: 42161, 30111: 10, 30184: 8453, 30145: 100, 30165: 324, 30214: 534352, 30183: 59144, 30243: 81457, 30125: 42220 };
const WH_CHAIN = { 1: 7565164, 2: 1, 4: 56, 5: 137, 6: 43114, 14: 42220, 23: 42161, 24: 10, 30: 8453 };
const NAME_ID = [[/arbitrum nova/i, 42170], [/arbitrum/i, 42161], [/optimism|^op$/i, 10], [/base/i, 8453], [/polygon|matic/i, 137], [/bsc|bnb/i, 56], [/avalanche|avax/i, 43114], [/gnosis/i, 100], [/scroll/i, 534352], [/zksync/i, 324], [/blast/i, 81457], [/celo/i, 42220], [/linea/i, 59144], [/solana/i, 7565164], [/ethereum|^eth$|mainnet/i, 1]];
const chainId = (v) => {
  if (v == null || v === '') return null;
  const n = Number(v);
  if (Number.isFinite(n) && n > 0) return n;
  const hit = NAME_ID.find(([re]) => re.test(String(v)));
  return hit ? hit[1] : null;
};
const ckOfId = (id) => Object.keys(EVM).find((k) => EVM[k].id === id) || null;
const sv = (v) => (v == null ? null : typeof v === 'object' ? (v.stringValue || v.bytesValue || v.bigIntegerValue || null) : String(v));
function evmAddr(a) {
  a = String(a || '');
  if (/^0x0{24}[0-9a-f]{40}$/i.test(a)) return '0x' + a.slice(-40);
  return /^0x[0-9a-f]{40}$/i.test(a) ? a : null;
}
const lc = (x) => String(x || '').toLowerCase();

/* ---- resolvers. ctx = { api, ck, tx, from, to, ent } ---- */
/* L1 to L2 deposits made through the chain's own bridge: the deposit transaction carries the L1 sender */
async function rNative(c) {
  if (!['arb', 'op', 'base', 'uni', 'blast'].includes(c.ck)) return null;
  const t = await c.api.bs(c.ck, '/transactions/' + c.tx, 'transaction type');
  const ty = Number(t.type), types = Array.isArray(t.transaction_types) ? t.transaction_types.join(' ') : '';
  if (!([100, 105, 126].includes(ty) || /deposit/i.test(types))) return null;
  const from = evmAddr(t.from && t.from.hash);
  return from ? { name: 'Native bridge deposit', srcId: 1, fromAddr: from, srcTx: null, note: 'If the sender is a smart-contract wallet, its address on the L2 is shifted by 0x1111…1111 from the L1 address.' } : null;
}
/* Across and other intent bridges emit a fill event with originChainId and depositor. Blockscout decodes it, so no signature is hard-coded. */
async function rFillEvent(c) {
  const d = await c.api.bs(c.ck, '/transactions/' + c.tx + '/logs', 'logs');
  for (const l of d.items || []) {
    const ps = (l.decoded && l.decoded.parameters) || [];
    const g = (n) => { const p = ps.find((x) => x.name === n); return p ? String(p.value) : null; };
    const oc = g('originChainId'), dep = g('depositor');
    if (oc && dep) return { name: 'Across', srcId: chainId(oc), fromAddr: evmAddr(dep), srcTx: null };
  }
  return null;
}
async function rLayerZero(c) {
  const d = await c.api.jget('https://scan.layerzero-api.com/v1/messages/tx/' + c.tx, { name: 'LayerZero Scan', timeout: 9000 });
  const x = ((d && d.data) || []).find((m) => m && m.source && m.source.tx && m.source.tx.from);
  if (!x) return null;
  const p = x.pathway || {};
  return { name: 'LayerZero', srcId: LZ_EID[Number(p.srcEid)] || chainId(p.sender && p.sender.chain), fromAddr: evmAddr(x.source.tx.from), srcTx: x.source.tx.txHash || null };
}
async function rWormhole(c) {
  const d = await c.api.jget('https://api.wormholescan.io/api/v1/operations?page=0&pageSize=3&txHash=' + c.tx, { name: 'Wormholescan', timeout: 9000 });
  const op = ((d && d.operations) || []).find((o) => o && o.sourceChain);
  if (!op) return null;
  const sp = (op.content && op.content.standarizedProperties) || {}, from = op.sourceChain.from || sp.fromAddress;
  const srcId = WH_CHAIN[Number(op.sourceChain.chainId)] || null;
  return { name: 'Wormhole', srcId, fromAddr: evmAddr(from), srcTx: (op.sourceChain.transaction && op.sourceChain.transaction.txHash) || null, far: from && !evmAddr(from) ? String(from) : null };
}
async function rLifi(c) {
  const d = await c.api.jget('https://li.quest/v1/status?txHash=' + c.tx, { name: 'LI.FI status', timeout: 9000 });
  if (!d || !d.sending) return null;
  return { name: 'LI.FI' + (d.tool ? ' · ' + d.tool : ''), srcId: chainId(d.sending.chainId), fromAddr: evmAddr(d.fromAddress || d.sending.fromAddress), srcTx: d.sending.txHash || null };
}
async function rRelay(c) {
  const d = await c.api.jget('https://api.relay.link/requests/v2?hash=' + c.tx, { name: 'Relay requests', timeout: 9000 });
  const r = d && Array.isArray(d.requests) ? d.requests[0] : null;
  if (!r) return null;
  const inTx = r.data && Array.isArray(r.data.inTxs) ? r.data.inTxs[0] : null;
  return { name: 'Relay', srcId: chainId(inTx && inTx.chainId), fromAddr: evmAddr(r.user), srcTx: (inTx && inTx.hash) || null };
}
async function rDebridge(c) {
  const B = 'https://dln-api.debridge.finance/api/Orders';
  const list = await c.api.jget(B + '/filteredList', { name: 'deBridge DLN orders', timeout: 10000, opts: { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ filter: c.to, skip: 0, take: 20 }) } });
  const ids = ((list && list.orders) || []).map((o) => sv(o.orderId)).filter(Boolean).slice(0, 8);
  for (const id of ids) {
    const o = await c.api.jget(B + '/' + id, { name: 'deBridge DLN order', timeout: 9000 }).catch(() => null);
    if (!o) continue;
    const ful = sv(o.fulfilledDstEventMetadata && o.fulfilledDstEventMetadata.transactionHash);
    if (!ful || lc(ful) !== lc(c.tx)) continue;
    const gid = Number(sv(o.giveOfferWithMetadata && o.giveOfferWithMetadata.chainId));
    return { name: 'deBridge', srcId: SOLANA_IDS.includes(gid) ? 7565164 : gid || null, fromAddr: evmAddr(sv(o.makerSrc)), srcTx: sv(o.createdSrcEventMetadata && o.createdSrcEventMetadata.transactionHash) || sv(o.createEventTransactionHash) };
  }
  return null;
}
async function rMayan(c) {
  const d = await c.api.jget('https://explorer-api.mayan.finance/v3/swap/trx/' + c.tx, { name: 'Mayan explorer', timeout: 9000 });
  if (!d || !d.trader) return null;
  return { name: 'Mayan', srcId: WH_CHAIN[Number(d.sourceChain)] || chainId(d.sourceChain), fromAddr: evmAddr(d.trader), srcTx: d.sourceTxHash || null, far: evmAddr(d.trader) ? null : String(d.trader) };
}
/* Any decoded log that names the origin chain: CCTP (sourceDomain), LayerZero (srcEid), Hyperlane (origin), Axelar (sourceChain) and similar.
   This names the chain only. The sender stays unknown unless another resolver finds it. */
const CCTP_DOMAIN = { 0: 1, 1: 43114, 2: 10, 3: 42161, 5: 7565164, 6: 8453, 7: 137, 10: 130, 11: 59144 };
const ORIGIN_PARAMS = ['srcEid', 'sourceDomain', 'originDomain', 'origin', 'srcChainId', 'sourceChainId', 'fromChainId', 'originChainId', 'sourceChain', 'srcChain'];
async function rEventChain(c) {
  const d = await c.api.bs(c.ck, '/transactions/' + c.tx + '/logs', 'logs');
  for (const l of d.items || []) {
    const ps = (l.decoded && l.decoded.parameters) || [];
    for (const key of ORIGIN_PARAMS) {
      const p = ps.find((x) => x.name === key);
      if (!p) continue;
      const v = String(p.value);
      const id = key === 'srcEid' ? LZ_EID[Number(v)] : key === 'sourceDomain' ? CCTP_DOMAIN[Number(v)] : chainId(v);
      if (id && id !== EVM[c.ck].id) return { name: ((l.address && l.address.name) || 'Bridge message') + ' (origin ' + key + ')', srcId: id, fromAddr: null, srcTx: null };
    }
  }
  return null;
}
/* priority: exact on-chain facts first, then indexers */
const BRIDGES = [
  { id: 'native', name: 'Native L2 deposit', run: rNative },
  { id: 'fill', name: 'Fill event (Across)', run: rFillEvent },
  { id: 'lz', name: 'LayerZero Scan', run: rLayerZero },
  { id: 'wh', name: 'Wormholescan', run: rWormhole },
  { id: 'relay', name: 'Relay', run: rRelay },
  { id: 'dln', name: 'deBridge DLN', run: rDebridge },
  { id: 'lifi', name: 'LI.FI', run: rLifi },
  { id: 'mayan', name: 'Mayan', run: rMayan },
  { id: 'evchain', name: 'Event with origin chain', run: rEventChain }
];
/* what the app can and cannot see, shown in Settings > Coverage */
const BRIDGE_COVERAGE = [
  ['Across', 'sender + chain', 'read from the fill event on the destination chain'],
  ['LayerZero and Stargate', 'sender + chain', 'LayerZero Scan'],
  ['Wormhole and apps built on it', 'sender + chain', 'Wormholescan'],
  ['Relay', 'sender + chain', 'Relay requests API'],
  ['deBridge (DLN)', 'sender + chain', 'DLN order API'],
  ['LI.FI and Jumper routes', 'sender + chain', 'LI.FI status API'],
  ['Mayan', 'sender + chain', 'Mayan explorer API'],
  ['Arbitrum, Optimism, Base, Unichain and Blast deposits', 'sender', 'deposit transaction type'],
  ['Circle CCTP, Hyperlane, Axelar', 'chain only', 'origin chain read from the decoded event'],
  ['NEAR Intents', 'detected only', 'its explorer API needs a JWT, so the sender cannot be read without a key'],
  ['Hop, Synapse, Orbiter, Socket, Bungee, cBridge, Polygon PoS, OmniBridge, L2 to L1 withdrawals', 'detected by name', 'no keyless tracking API is wired in yet']
];
async function resolveBridge(api, ctx) {
  const c = { api, ...ctx };
  const rs = await Promise.allSettled(BRIDGES.map((b) => b.run(c)));
  const tried = BRIDGES.map((b, i) => ({ name: b.name, ok: rs[i].status === 'fulfilled', hit: rs[i].status === 'fulfilled' && !!rs[i].value }));
  const hits = rs.map((r) => (r.status === 'fulfilled' ? r.value : null)).filter((x) => x && (x.srcId || x.fromAddr));
  const best = hits.find((x) => x.fromAddr && x.srcId) || hits.find((x) => x.fromAddr) || hits[0];
  if (!best) return { found: false, tried };
  const srcId = best.srcId || null, ck = srcId ? ckOfId(srcId) : null;
  return { found: true, name: best.name, srcId, srcName: srcId ? (CHAIN_NAMES[srcId] || 'chain ' + srcId) : 'another chain', srcCk: ck, fromAddr: best.fromAddr || null, farAddr: best.far || null, srcTx: best.srcTx || null, note: best.note || '', tried };
}

/* ================= names and pictures =================
   - ENS (and .base.eth, .eth subnames) and Solana .sol names can be typed instead of an address.
   - Wallets with an ENS avatar show it. Everyone else gets the generated identicon.
   - Token logos come from the data the explorers already return. Spam tokens never load an image,
     because an image URL chosen by the sender would tell them when and from where you looked.
   Every lookup fails soft: no answer means no name or no picture, never an error screen.
*/
const RE_NAME = /^(?!0x)[^\s/@:]+\.[a-z0-9-]{2,}$/i;
const imagesOn = () => store.get('ws-img', true) !== false;
async function resolveName(api, raw) {
  const name = String(raw).trim().toLowerCase();
  if (/\.sol$/.test(name)) {
    const d = await api.jget('https://sns-sdk-proxy.bonfida.workers.dev/resolve/' + encodeURIComponent(name.replace(/\.sol$/, '')), { name: 'Solana Name Service', timeout: 9000 });
    const a = d && typeof d === 'object' ? (d.result || d.address) : null;
    if (typeof a === 'string' && detect(a)) return { addr: a, fam: 'sol', name };
    throw new Error('That .sol name was not found.');
  }
  if (!/\.eth$/.test(name)) {
    /* .base.eth is a .eth subname; everything else (Lens, Farcaster, Linea, .bnb …) goes through web3.bio first */
    try {
      const d = await api.jget('https://api.web3.bio/profile/' + encodeURIComponent(name), { name: 'Web3.bio name lookup', timeout: 9000, quiet: true });
      const hit = (Array.isArray(d) ? d : [d]).find((x) => x && typeof x.address === 'string' && detect(x.address));
      if (hit) return { addr: hit.address, fam: detect(hit.address).fam, name };
    } catch { /* try the ENS sources */ }
  }
  let addr = null;
  try {
    const d = await api.bs('eth', '/search?q=' + encodeURIComponent(name), 'ENS search');
    const it = ((d && d.items) || []).find((x) => x && x.type === 'ens_domain' && String(x.name || '').toLowerCase() === name);
    addr = it && (it.address_hash || (it.address && it.address.hash));
  } catch { /* try the second source */ }
  if (!addr) {
    const d = await api.jget('https://api.ensideas.com/ens/resolve/' + encodeURIComponent(name), { name: 'ENS resolver', timeout: 9000 });
    addr = d && d.address;
  }
  if (!/^0x[a-fA-F0-9]{40}$/.test(addr || '')) throw new Error('That name is not registered or has no address set.');
  return { addr, fam: 'evm', name };
}
/* Solana wallets can have a primary .sol name. Optional and quiet. */
async function solName(api, addr) {
  try {
    const d = await api.jget('https://sns-sdk-proxy.bonfida.workers.dev/favorite-domain/' + addr, { name: 'Solana primary name', timeout: 8000 });
    const r = d && d.result;
    const n = r && (r.reverse || r.domain);
    return n ? (/\.sol$/.test(n) ? n : n + '.sol') : '';
  } catch { return ''; }
}
const ensAvatarUrl = (name) => 'https://metadata.ens.domains/mainnet/avatar/' + encodeURIComponent(name);
function avatar(addr, px, ens) {
  const id = identicon(addr, px);
  if (!ens || !imagesOn()) return id;
  return `<span class="av" style="width:${px}px;height:${px}px">${id}<img src="${esc(ensAvatarUrl(ens))}" alt="" width="${px}" height="${px}" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-fb="1"></span>`;
}
function tokLogo(t, px) {
  px = px || 28;
  const ch = String(t.sym || t.name || "?").trim().slice(0, 1).toUpperCase() || "?", h = hash32(String(t.sym || t.name || '')) % 360;
  const img = t.icon && !t.spam && imagesOn() && /^https:\/\//.test(t.icon) ? `<img src="${esc(t.icon)}" alt="" width="${px}" height="${px}" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-fb="1">` : '';
  return `<span class="tl" style="width:${px}px;height:${px}px;font-size:${Math.round(px * 0.42)}px;--h:${h}"><b>${esc(ch)}</b>${img}</span>`;
}
/* a broken image removes itself and the letter or identicon underneath shows */
document.addEventListener('load', (e) => { const t = e.target; if (t && t.tagName === 'IMG' && t.dataset && t.dataset.fb) t.classList.add('ok'); }, true);
document.addEventListener('error', (e) => {
  const t = e.target; if (!t || t.tagName !== 'IMG' || !t.dataset || !t.dataset.fb) return;
  const alt = (t.dataset.alt || '').split('|').filter(Boolean);
  if (alt.length) { t.src = alt.shift(); t.dataset.alt = alt.join('|'); } else t.remove();
}, true);

/* ================= icons =================
   Chains, exchanges, protocols and bridges get a small picture when a public icon exists (DefiLlama's icon CDN).
   Every icon sits on top of a coloured letter, so a missing picture never leaves a hole.
   The pictures are fetched only for names that are on screen, never for addresses. Switch them off in Settings. */
const CHAIN_TW = { eth: 'ethereum', base: 'base', op: 'optimism', arb: 'arbitrum', poly: 'polygon', gno: 'xdai', scroll: 'scroll', zksync: 'zksync', blast: 'blast', celo: 'celo', linea: 'linea', mantle: 'mantle', bsc: 'smartchain', avax: 'avalanchec', sonic: 'sonic', cronos: 'cronos', opbnb: 'opbnb', sol: 'solana', btc: 'bitcoin', nova: 'arbitrumnova', ton: 'ton', tron: 'tron' };
const CHAIN_SLUG = { eth: 'ethereum', base: 'base', op: 'optimism', arb: 'arbitrum', poly: 'polygon', gno: 'xdai', scroll: 'scroll', zksync: 'era', blast: 'blast', celo: 'celo', uni: 'unichain', linea: 'linea', mantle: 'mantle', mode: 'mode', zora: 'zora', ink: 'ink', soneium: 'soneium', world: 'wc', lisk: 'lisk', bob: 'bob', redstone: 'redstone', taiko: 'taiko', nova: 'arbitrum_nova', metis: 'metis', rsk: 'rsk', flare: 'flare', aurora: 'aurora', etherlink: 'etherlink', bsc: 'binance', avax: 'avalanche', sonic: 'sonic', cronos: 'cronos', bera: 'berachain', opbnb: 'op_bnb', moonbeam: 'moonbeam', sol: 'solana', btc: 'bitcoin', dydx: 'dydx', hl: 'hyperliquid', ton: 'ton', tron: 'tron' };
const BRAND = [
  [/binance/i, 'binance'], [/coinbase/i, 'coinbase'], [/kraken/i, 'kraken'], [/okx|okex/i, 'okx'], [/bybit/i, 'bybit'], [/kucoin/i, 'kucoin'], [/bitfinex/i, 'bitfinex'], [/huobi|\bhtx\b/i, 'htx'], [/gate\.?io/i, 'gate'], [/crypto\.com/i, 'crypto-com'], [/bitget/i, 'bitget'], [/mexc/i, 'mexc'], [/gemini/i, 'gemini'], [/bitstamp/i, 'bitstamp'], [/upbit/i, 'upbit'], [/bithumb/i, 'bithumb'], [/deribit/i, 'deribit'], [/robinhood/i, 'robinhood'], [/bitmex/i, 'bitmex'], [/nobitex/i, 'nobitex'],
  [/uniswap/i, 'uniswap'], [/1inch/i, '1inch'], [/aave/i, 'aave'], [/curve/i, 'curve'], [/maker|sky\b/i, 'makerdao'], [/lido/i, 'lido'], [/opensea|seaport/i, 'opensea'], [/sushi/i, 'sushi'], [/pancake/i, 'pancakeswap'], [/balancer/i, 'balancer'], [/compound/i, 'compound-finance'], [/cow ?(swap|protocol)/i, 'cowswap'], [/paraswap|velora/i, 'paraswap'], [/\b0x\b|matcha|zeroex/i, '0x'], [/jupiter/i, 'jupiter'], [/raydium/i, 'raydium'], [/orca/i, 'orca'], [/morpho/i, 'morpho'], [/pendle/i, 'pendle'], [/eigen/i, 'eigenlayer'], [/ether\.fi/i, 'ether.fi'], [/aerodrome/i, 'aerodrome'], [/velodrome/i, 'velodrome'], [/camelot/i, 'camelot'], [/metamask/i, 'metamask'], [/rocket pool/i, 'rocket-pool'], [/blur/i, 'blur'], [/yearn/i, 'yearn-finance'], [/convex/i, 'convex-finance'], [/safe\b/i, 'safe'],
  [/hyperliquid/i, 'hyperliquid'], [/dydx/i, 'dydx'], [/\bgmx\b/i, 'gmx'], [/gains|gtrade/i, 'gains-network'], [/synthetix/i, 'synthetix'], [/drift/i, 'drift'], [/aevo/i, 'aevo'], [/lighter/i, 'lighter'], [/paradex/i, 'paradex'], [/vertex/i, 'vertex-protocol'], [/polymarket/i, 'polymarket'],
  [/across/i, 'across'], [/stargate/i, 'stargate'], [/layer ?zero|\boft\b/i, 'layerzero'], [/wormhole|portal/i, 'wormhole'], [/debridge|\bdln\b/i, 'debridge'], [/relay/i, 'relay'], [/mayan/i, 'mayan-finance'], [/li\.?fi|jumper/i, 'lifi'], [/hop (protocol|bridge)|^hop$/i, 'hop-protocol'], [/synapse/i, 'synapse'], [/orbiter/i, 'orbiter-finance'], [/socket|bungee/i, 'socket'], [/rango/i, 'rango-exchange'], [/cctp|circle/i, 'circle'], [/axelar/i, 'axelar'], [/hyperlane/i, 'hyperlane'], [/celer|cbridge/i, 'celer-cbridge'], [/allbridge/i, 'allbridge'], [/connext|everclear/i, 'connext'], [/near ?intents?/i, 'near-intents'], [/thorchain/i, 'thorchain'], [/chainflip/i, 'chainflip'], [/squid/i, 'squid'], [/rubic/i, 'rubic'], [/owlto/i, 'owlto-finance'], [/tornado/i, 'tornado-cash'], [/ccip|chainlink/i, 'chainlink']
];
const brandSlug = (name) => { const t = String(name || ''); const b = BRAND.find((x) => x[0].test(t)); return b ? b[1] : ''; };
/* kind: 'chain' (key is a chain key) or 'brand' (key is a name) */
function icon(kind, key, name, px) {
  px = px || 20;
  const nm = String(name || key || '?'), ch = (nm.replace(/[^a-z0-9]/gi, '').charAt(0) || '?').toUpperCase(), h = hash32(nm.toLowerCase()) % 360;
  /* several sources per icon, sharpest first; a broken one hands over to the next, and the letter stays underneath */
  let srcs = [];
  if (imagesOn()) {
    if (kind === 'chain') {
      if (CHAIN_TW[key]) srcs.push('https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/' + CHAIN_TW[key] + '/info/logo.png');
      if (CHAIN_SLUG[key]) srcs.push('https://icons.llamao.fi/icons/chains/rsz_' + CHAIN_SLUG[key] + '.jpg');
    } else if (kind === 'brand') {
      const sl = brandSlug(key || name);
      if (sl) srcs.push('https://icons.llamao.fi/icons/protocols/' + sl + '?w=128&h=128', 'https://icons.llamao.fi/icons/protocols/' + sl + '-cex?w=128&h=128');
    }
  }
  const img = srcs.length ? `<img src="${esc(srcs[0])}" data-alt="${esc(srcs.slice(1).join('|'))}" alt="" width="${px}" height="${px}" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-fb="1">` : '';
  return `<span class="tl ic" style="width:${px}px;height:${px}px;font-size:${Math.round(px * 0.46)}px;--h:${h}"><b>${esc(ch)}</b>${img}</span>`;
}
/* an address with a known name shows that name's icon; anyone else gets the generated picture */
function entIcon(addr, label, px) { return brandSlug(label) ? icon('brand', label, label, px) : identicon(addr, px); }

/* ================= EIP-55 checksum (keccak-256) =================
   Some indexers store addresses with mixed-case letters and match them exactly, so a lower-case query finds nothing. */
const K_RC = [0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n, 0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n, 0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an, 0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n, 0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an, 0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n];
const K_ROT = [0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14];
const M64 = (1n << 64n) - 1n;
const rol64 = (v, n) => (n ? ((v << BigInt(n)) | (v >> BigInt(64 - n))) & M64 : v);
function keccakF(s) {
  for (let r = 0; r < 24; r++) {
    const C = [], D = [];
    for (let x = 0; x < 5; x++) C[x] = s[x] ^ s[x + 5] ^ s[x + 10] ^ s[x + 15] ^ s[x + 20];
    for (let x = 0; x < 5; x++) D[x] = C[(x + 4) % 5] ^ rol64(C[(x + 1) % 5], 1);
    for (let i = 0; i < 25; i++) s[i] ^= D[i % 5];
    const B = new Array(25);
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) B[y + 5 * ((2 * x + 3 * y) % 5)] = rol64(s[x + 5 * y], K_ROT[x + 5 * y]);
    for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) s[x + 5 * y] = B[x + 5 * y] ^ ((~B[(x + 1) % 5 + 5 * y] & M64) & B[(x + 2) % 5 + 5 * y]);
    s[0] ^= K_RC[r];
  }
}
function keccak256hex(inp) {
  const rate = 136, n = inp.length, pl = n + (rate - (n % rate)), p = new Uint8Array(pl);
  p.set(inp); p[n] ^= 1; p[pl - 1] ^= 0x80;
  const s = new Array(25).fill(0n);
  for (let o = 0; o < pl; o += rate) {
    for (let i = 0; i < rate / 8; i++) { let v = 0n; for (let b = 7; b >= 0; b--) v = (v << 8n) | BigInt(p[o + i * 8 + b]); s[i] ^= v; }
    keccakF(s);
  }
  let out = '';
  for (let i = 0; i < 4; i++) { let v = s[i]; for (let b = 0; b < 8; b++) { out += Number(v & 0xffn).toString(16).padStart(2, '0'); v >>= 8n; } }
  return out;
}
function checksumAddr(a) {
  const l = String(a).toLowerCase().replace(/^0x/, '');
  if (!/^[0-9a-f]{40}$/.test(l)) return a;
  const h = keccak256hex(new TextEncoder().encode(l));
  return '0x' + l.split('').map((c, i) => (parseInt(h[i], 16) >= 8 ? c.toUpperCase() : c)).join('');
}

/* ================= Solana funding trace =================
   Public RPC nodes have no "who sent the first transfer" call, so this pages back through the signature list
   (up to 4,000 entries) to find the oldest transaction, then reads who paid this wallet in it.
   An address with more history than that, or a source with 1,000+ recent transactions, is treated as a busy service and the trail stops there. */
const SOL_PAGES = 4;
/* One page of signatures, asked of every node at once; the longest answer wins. Nodes differ a lot: some return an empty list for a wallet that has history. */
async function solSigPage(api, addr, p, only) {
  const urls = only ? [only] : SOL_RPC;
  const rs = await Promise.allSettled(urls.map((u) => api.rpc([u], 'getSignaturesForAddress', [addr, p], 'Solana signatures @ ' + new URL(u).host, true)));
  let best = null, ans = 0; rs.forEach((r, i) => { if (r.status === 'fulfilled' && Array.isArray(r.value)) { ans++; if (!best || r.value.length > best.r.length) best = { r: r.value, node: urls[i] }; } });
  return { r: best ? best.r : [], node: best && best.r.length ? best.node : '', answered: ans, polled: urls.length };
}
async function solOldestRows(api, addr) {
  let before, rows = [], partial = false, node = '', first = null;
  for (let page = 0; page < SOL_PAGES; page++) {
    const p = { limit: 1000 }; if (before) p.before = before;
    const x = await solSigPage(api, addr, p, node);
    if (!first) first = x;
    if (!x.r.length) break;
    node = node || x.node; rows = x.r; before = x.r[x.r.length - 1].signature;
    if (x.r.length < 1000) return { rows: rows.slice().reverse(), partial: false };
    if (page === SOL_PAGES - 1) partial = true;
  }
  return { rows: rows.slice().reverse(), partial, answered: first ? first.answered : 0, polled: first ? first.polled : 0, empty: !rows.length && !!first && first.answered > 0 };
}
async function solFunderOf(api, addr, sig) {
  const x = await api.rpc(SOL_RPC, 'getTransaction', [sig, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 }], 'Solana transaction');
  if (!x || !x.meta || !x.transaction) return null;
  const keys = x.transaction.message.accountKeys.map((k) => k.pubkey || k), i = keys.indexOf(addr);
  if (i < 0) return null;
  const gain = x.meta.postBalances[i] - x.meta.preBalances[i];
  if (gain <= 0) return null;
  let src = -1, best = 0;
  keys.forEach((k, j) => { if (j === i) return; const d = x.meta.preBalances[j] - x.meta.postBalances[j]; if (d > best) { best = d; src = j; } });
  return src < 0 ? null : { from: keys[src], value: gain / 1e9, ts: x.blockTime ? x.blockTime * 1000 : null, tx: sig };
}
async function traceFundingSol(api, m, fund, progress) {
  fund = fund || { status: 'loading', hops: [{ addr: m.addr, depth: 0, entity: { type: 'wallet', label: '' } }], seen: [m.addr], partial: false, reason: '', stop: null, limit: 0 };
  fund.status = 'loading'; fund.stop = null; fund.limit += 8;
  while (true) {
    const cur = fund.hops[fund.hops.length - 1];
    if (cur.depth >= fund.limit) { fund.stop = 'depth'; break; }
    progress('Tracing funding origin… hop ' + (cur.depth + 1));
    let o = null, errd = false, fi = null;
    try { o = await solOldestRows(api, cur.addr); } catch { errd = true; }
    if (o && o.partial) { fund.stop = 'deep'; fund.partial = true; break; }
    if (o && o.rows.length) { try { for (const r of o.rows.slice(0, 6)) { fi = await solFunderOf(api, cur.addr, r.signature); if (fi) break; } } catch { /* fall through */ } }
    if (!fi && (errd || !o || !o.rows.length)) { try { fi = await solFmFirst(api, cur.addr); if (fi) fund.via = 'SolanaFM'; } catch { /* no fallback either */ } }
    if (!fi && o && o.empty && (cur.depth > 0 || m.bal > 0 || (m.tokens || []).length)) { fund.stop = 'nohist-sol'; break; }
    if (!fi) { if (errd && fund.hops.length === 1) { fund.stop = 'error'; fund.reason = 'The Solana nodes did not answer.'; } else if (errd) { fund.stop = 'error'; fund.reason = 'Lookup failed at hop ' + (cur.depth + 1) + '.'; } else fund.stop = 'no-incoming'; break; }
    cur.fundedBy = { ts: fi.ts, value: fi.value, asset: 'SOL', tx: fi.tx };
    if (fund.seen.includes(fi.from)) { fund.stop = 'cycle'; break; }
    fund.seen.push(fi.from);
    /* an address from the built-in list ends the trace with a name; otherwise a very busy one is treated as a service */
    const kn = knownAddr(fi.from, 'sol');
    if (kn && kn.kind !== 'flagged') {
      fund.hops.push({ addr: fi.from, depth: cur.depth + 1, entity: { type: kn.type, sub: kn.sub, name: kn.name, role: kn.role, label: knownLabel(kn), conf: kn.conf, src: kn.src, unverified: kn.unverified } });
      fund.stop = kn.type === 'hub' && kn.sub === 'market maker' ? 'mm' : kn.type; break;
    }
    let busy = false;
    try { const s = await api.rpc(SOL_RPC, 'getSignaturesForAddress', [fi.from, { limit: 1000 }], 'Solana signatures'); busy = Array.isArray(s) && s.length >= 1000; } catch { /* unknown, treat as a normal wallet */ }
    fund.hops.push({ addr: fi.from, depth: cur.depth + 1, entity: { type: busy ? 'hub' : 'wallet', label: busy ? 'Busy address (1,000+ recent transactions)' : '', conf: busy ? 'behaviour' : '', hint: busy ? 'More than 1,000 transactions in its recent history, which is how exchange wallets and other services look. It is not on the built-in list, so it is not named.' : '' } });
    if (busy) { fund.stop = 'hub'; break; }
  }
  fund.status = (fund.stop === 'error' && fund.hops.length === 1) ? 'unavailable' : (fund.partial || fund.stop === 'depth' || fund.stop === 'error') ? 'partial' : 'ok';
  return fund;
}

/* ---- fallback when the public RPC nodes return no history: SolanaFM's public transfers list (no key on its free tier; shape read tolerantly, unverified in a browser) ---- */
const SOL_WRAPPED = 'So11111111111111111111111111111111111111112';
async function solFmPage(api, addr, page) {
  const d = await api.jget('https://api.solana.fm/v0/accounts/' + addr + '/transfers?page=' + page, { name: 'SolanaFM transfers', quiet: true, timeout: 10000 });
  const r = d && d.result; return { data: (r && Array.isArray(r.data) ? r.data : []), pages: Number(r && r.pagination && (r.pagination.totalPages || r.pagination.pages)) || 1 };
}
const solFmRow = (x, addr) => { const out = x.source === addr, nat = !x.token || x.token === SOL_WRAPPED; return { id: x.transactionHash || x.signature, ts: Number(x.timestamp) ? Number(x.timestamp) * 1000 : null, dir: out ? 'out' : 'in', cp: (out ? x.destination : x.source) || '', cpName: '', val: nat && Number.isFinite(Number(x.amount)) ? Number(x.amount) / 1e9 : NaN, fee: 0, ok: x.status ? String(x.status).toLowerCase() !== 'failed' : true, tokenTransfer: !nat }; };
async function solFmHistory(api, addr) {
  const p = await solFmPage(api, addr, 1);
  return p.data.map((x) => solFmRow(x, addr)).filter((r) => r.id);
}
async function solFmFirst(api, addr) {
  const p1 = await solFmPage(api, addr, 1), last = p1.pages > 1 ? await solFmPage(api, addr, p1.pages) : p1;
  const rows = last.data.map((x) => solFmRow(x, addr)).filter((r) => r.id && r.dir === 'in' && !r.tokenTransfer && r.cp && r.val > 0);
  if (!rows.length) return null;
  const o = rows.reduce((a, r) => ((r.ts || 0) < (a.ts || 0) ? r : a));
  return { from: o.cp, value: o.val, ts: o.ts, tx: o.id };
}

/* ---------- optional backend (Cloudflare Worker, see wallet-sonar-backend/) ----------
   Open the app once with ?backend=https://your-worker.workers.dev to switch it on; it is remembered in this browser.
   With it, a public API that the browser blocks (CORS) is retried through the Worker, and unknown Solana programs get names.
   Without it nothing changes. Wallet addresses you scan are sent to your own Worker only for those retries. */
const BACKEND = (() => {
  try {
    const q = new URLSearchParams(location.search).get('backend');
    if (q === 'off') localStorage.removeItem('ws.backend');
    else if (q && /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(q.replace(/\/$/, ''))) localStorage.setItem('ws.backend', q.replace(/\/$/, ''));
    return localStorage.getItem('ws.backend') || '';
  } catch { return ''; }
})();
/* ---------- protocol directory: every protocol DefiLlama lists, matched by contract name ----------
   Loaded once (cached in the browser for a day). A contract named "GMX Exchange Router", "VertexClearinghouse" or "Gains Diamond"
   is recognised through the directory, so new platforms are picked up without a code change. It only ever adds a name and a category;
   a built-in or explorer label always wins. If the directory cannot be loaded, nothing changes. */
const DIR_URL = 'https://api.llama.fi/lite/protocols2?b=2';
const DIR_SUB = { Derivatives: 'perp', Dexs: 'dex', 'DEX Aggregator': 'aggregator', Aggregator: 'aggregator', Bridge: 'bridge', 'Cross Chain Bridge': 'bridge', Lending: 'lending', CDP: 'lending', 'Liquid Staking': 'staking', 'Liquid Restaking': 'staking', Restaking: 'staking', Staking: 'staking', 'NFT Marketplace': 'nft', 'Perps': 'perp', 'Options': 'protocol', 'Yield': 'protocol', 'Yield Aggregator': 'protocol', 'Leveraged Farming': 'lending', 'Prediction Market': 'protocol', 'Synthetics': 'perp' };
const DIR_STOP = new Set(['router', 'vault', 'pool', 'pools', 'swap', 'token', 'proxy', 'finance', 'protocol', 'network', 'bridge', 'exchange', 'market', 'markets', 'money', 'labs', 'dao', 'defi', 'coin', 'cash', 'trade', 'trading', 'perp', 'perps', 'lend', 'lending', 'farm', 'stake', 'staking', 'base', 'one', 'liquid', 'multi', 'cross', 'chain', 'yield', 'smart', 'wallet', 'factory', 'manager', 'core', 'main', 'mainnet', 'open', 'omni', 'super', 'fund', 'funds', 'gold', 'dollar', 'stable', 'usd', 'node', 'nodes', 'pay', 'fi', 'dex', 'amm', 'gateway', 'messenger', 'relay', 'oracle', 'staked', 'wrapped', 'delegate', 'treasury', 'distributor', 'airdrop', 'claim', 'rewards', 'reward', 'governance', 'timelock', 'multisig', 'implementation', 'impl', 'logic', 'registry', 'controller', 'comptroller']);
let PLAT = null, platP = null;
function platBuild(rows) {
  const m = new Map();
  rows.slice().sort((a, b) => (b[2] || 0) - (a[2] || 0)).forEach(([name, cat]) => {
    const sub = DIR_SUB[cat]; if (!sub) return;
    const toks = String(name).replace(/([a-z])([A-Z0-9])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    if (!toks.length) return;
    const val = { name: String(name).replace(/\s+(v?\d+(\.\d+)?|evm|finance|protocol|network)$/i, ''), sub, cat };
    const full = toks.join('');
    if (full.length >= 3 && !m.has(full)) m.set(full, val);
    if (toks[0].length >= 3 && !DIR_STOP.has(toks[0]) && !/^\d+$/.test(toks[0]) && !m.has(toks[0])) m.set(toks[0], val);
    if (toks.length > 1) { const two = toks.slice(0, 2).join(''); if (two.length >= 5 && !m.has(two)) m.set(two, val); }
  });
  return m;
}
function platLoad(api) {
  if (platP) return platP;
  platP = (async () => {
    let rows = null;
    try { const c = JSON.parse(localStorage.getItem('ws.plat.v1') || 'null'); if (c && Date.now() - c.t < 864e5 && Array.isArray(c.r)) rows = c.r; } catch { /* no browser storage */ }
    if (!rows) {
      const d = await api.jget(BACKEND ? BACKEND + '/dir' : DIR_URL, { name: 'Protocol directory', quiet: true, timeout: 25000 });
      rows = ((d && d.protocols) || []).filter((p) => p && p.name && DIR_SUB[p.category]).map((p) => [p.name, p.category, Math.round(Number(p.tvl) || 0)]);
      if (rows.length < 50) throw new Error('directory too small');
      try { localStorage.setItem('ws.plat.v1', JSON.stringify({ t: Date.now(), r: rows })); } catch { /* storage full or blocked */ }
    }
    PLAT = platBuild(rows);
  })().catch(() => { PLAT = null; platP = null; });
  return platP;
}
/* wait for the directory, but never hold a scan for long */
const platReady = (api) => Promise.race([platLoad(api), new Promise((r) => setTimeout(r, 9000))]);
function platformOf(nm) {
  if (!PLAT || !nm) return null;
  const toks = String(nm).replace(/([a-z])([A-Z0-9])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  for (let k = Math.min(3, toks.length); k >= 1; k--) { const hit = PLAT.get(toks.slice(0, k).join('')); if (hit) return hit; }
  return null;
}
/* behaviour: method names that only perpetual-futures contracts have */
const PERPM = /opentrade|closetrade|openmarkettrade|closetrademarket|openposition|closeposition|increaseposition|decreaseposition|createincreaseorder|createdecreaseorder|modifyposition|updatetp|updatesl|addmargin|removemargin|liquidateposition|openlong|openshort|closelong|closeshort|settlepnl|increasemargin|decreasemargin|openmarketorder|closemarketorder|setleverage|changeleverage|updateleverage/i;

/* ================= who is this address? =================
   One place that turns "an address on a chain" into an entity description, from the strongest evidence to the weakest:
     1. the built-in list (k-known.js) and the public label snapshot (k-labels.js)         conf 'list' / 'elsewhere'
     2. explorer tags and names                                                           conf 'tag' / 'name'
     3. behaviour: a busy wallet that pays many different wallets looks like an exchange   conf 'behaviour'
   An entity is { type, sub, name, label, conf, src, unverified, likely, hint, behaviour }.
   A behaviour result is shown as "likely", never as a label. */
const RE_SUBS = [
  ['perp', /perp|futures|leverage|margin trading|\bgmx\b|gains ?network|gtrade|vertex|synthetix|hyperliquid|dydx|aevo|drift|avantis|ostium|kwenta|lighter|paradex|position ?(manager|router)/i],
  ['nft', /seaport|opensea|blur|looksrare|x2y2|nft (market|exchange)|marketplace|magic ?eden|tensor/i],
  ['lending', /lend|borrow|aave|compound|morpho|spark|euler|fluid|radiant|venus|comet|silo|moonwell|benqi/i],
  ['staking', /stak|lido|rocket ?pool|eigen|restak|ether\.fi|swell|beacon deposit|validator/i],
  ['dex', /swap|\bdex\b|router|\bpair\b|\bpool\b|\bamm\b|uniswap|sushi|pancake|curve|balancer|aerodrome|velodrome|camelot|aggregat|settler|augustus|exchange proxy|1inch|paraswap|kyber|odos|\bcow\b/i]
];
const subOf = (t) => { t = String(t || ''); for (const [s, re] of RE_SUBS) if (re.test(t)) return s; return ''; };

/* Behaviour of a wallet from its latest transactions (one explorer call). Looks at WHO it pays and WHAT it is paying:
   an exchange hot wallet sends many separate payouts to many different wallets; a router or bot mostly calls contracts. */
async function behaviourProbe(api, ck, addr) {
  let d; try { d = await api.bs(ck, '/addresses/' + addr + '/transactions', 'behaviour check ' + short(addr, 6, 4)); } catch { return null; }
  const items = (d && d.items) || [], me = addr.toLowerCase();
  let out = 0, inn = 0, pay = 0, ctr = 0, eoa = 0, nat = 0; const tos = new Set(), froms = new Set(), ts = [];
  items.forEach((i) => {
    const f = i.from && i.from.hash ? i.from.hash.toLowerCase() : '', t = i.to && i.to.hash ? i.to.hash.toLowerCase() : '';
    if (i.timestamp) { const x = Date.parse(i.timestamp); if (Number.isFinite(x)) ts.push(x); }
    if (f === me) {
      out++;
      const isNat = units(i.value || '0', 18) > 0, dec = i.decoded_input, mc = String((dec && dec.method_call) || i.method || ''), isTr = /^transfer\b/i.test(mc);
      let rcpt = t;
      if (isTr && dec && dec.parameters && dec.parameters[0]) rcpt = String(dec.parameters[0].value || '').toLowerCase();
      if (isNat || isTr) { pay++; if (rcpt) tos.add(rcpt); }
      if (isNat) { nat++; if (i.to && i.to.is_contract === false) eoa++; else if (i.to && i.to.is_contract) ctr++; }
      else if (!isTr && i.to && i.to.is_contract) ctr++;
    } else if (t === me) { inn++; if (f) froms.add(f); }
  });
  const r = { n: items.length, out, inn, pay, uniqTo: tos.size, uniqFrom: froms.size, spanH: ts.length > 1 ? (Math.max(...ts) - Math.min(...ts)) / 36e5 : 0, verdict: 'unclear', strength: '' };
  const payout = out >= 12 && pay / out >= 0.85 && tos.size / pay >= 0.85 && (nat === 0 || eoa / nat >= 0.8);
  const collect = inn >= 12 && froms.size / inn >= 0.8;
  if (payout) { r.verdict = 'payout'; r.strength = collect ? 'strong' : 'moderate'; }
  else if (out >= 12 && ctr / out >= 0.6) r.verdict = 'contracts';
  return r;
}
const behaveLine = (b) => b ? 'Latest ' + b.n + ' transactions: ' + b.out + ' sent' + (b.uniqTo ? ' to ' + b.uniqTo + ' different wallets' : '') + ', ' + b.inn + ' received' + (b.uniqFrom ? ' from ' + b.uniqFrom + ' wallets' : '') + '.' : '';

/* A funder that is a busy ordinary wallet gets a second look: does it behave like an exchange? */
async function refineEntity(api, ck, ent, addr) {
  if (!ent || ent.isContract || (ent.type !== 'wallet' && ent.type !== 'hub')) return ent;
  if (!(ent.txCount >= 300)) return ent;
  const b = await behaviourProbe(api, ck, addr);
  if (!b) return ent;
  ent.behaviour = b;
  if (b.verdict === 'payout') { ent.type = 'cex'; ent.sub = ''; ent.likely = true; ent.conf = 'behaviour'; ent.src = ''; ent.label = 'Behaves like an exchange hot wallet'; ent.hint = behaveLine(b) + ' This is a pattern, not a label. Faucets and payout bots look the same.'; }
  else if (b.verdict === 'contracts' && ent.type === 'hub') { ent.hint = 'Mostly calls contracts, so it is more likely a bot, relayer or solver than an exchange.'; }
  return ent;
}

/* Describe an entity in a short phrase for sentences such as "Stopped at …" */
function entPhrase(e) {
  if (!e) return 'an address';
  const nm = e.name ? ' (' + e.name + (e.role ? ' · ' + e.role : '') + ')' : '';
  if (e.likely) return 'an address that behaves like an exchange hot wallet';
  if (e.type === 'cex') return (e.name ? e.name : 'an exchange') + (e.role ? ' · ' + e.role : '');
  if (e.type === 'defi') return 'a ' + (SUB_LABEL[e.sub] || 'DeFi protocol') + nm;
  if (e.type === 'bridge') return 'a bridge' + nm;
  if (e.type === 'hub' && e.sub === 'market maker') return 'a market maker' + nm;
  return CAT[e.type] ? 'a ' + CAT[e.type].toLowerCase() + nm : 'an address';
}

/* The sender list of the earliest incoming transfers, largest first. The trace follows the FIRST sender; these are shown beside it. */
function senderSummary(cands, first, ck) {
  const m = new Map();
  cands.forEach((c) => { if (!c.from) return; const k = c.from.toLowerCase(), e = m.get(k) || { from: c.from, total: 0, n: 0 }; e.total += c.value; e.n++; m.set(k, e); });
  const all = [...m.values()].sort((a, b) => b.total - a.total);
  return all.filter((s) => s.from.toLowerCase() !== String(first).toLowerCase()).slice(0, 3).map((s) => { const kn = knownAddr(s.from, ck); return { ...s, name: kn && kn.kind !== 'flagged' ? kn.name : '', type: kn && kn.kind !== 'flagged' ? kn.type : '' }; });
}

/* Extra history for public-RPC chains, from keyless public indexes. A chain opts in with `hist` in LIGHT (a-core.js):
     {kind:'routescan', id:43114}      Routescan's Etherscan-compatible API (free tier needs no key; only some chains)
     {kind:'etherscan', base:'https://…/api'}   any Etherscan-compatible endpoint that answers without a key
     {kind:'blockscout', base:'https://…/api/v2'}   any Blockscout instance
     {kind:'binplorer'}                Binplorer's public "freekey" endpoints (BNB Chain, small daily quota)
   Shapes are read tolerantly and every step fails soft. Adding a chain is a data change. */
const esMap = (me) => (t) => { const out = String(t.from).toLowerCase() === me; return { hash: t.hash, ts: Number(t.timeStamp) * 1000, dir: out ? 'out' : 'in', cp: out ? t.to : t.from, val: Number(t.value) / 1e18, ok: t.isError !== '1' }; };
async function liteHistoryIdx(api, addr, k) {
  const me = addr.toLowerCase(), h = LIGHT[k] && LIGHT[k].hist; if (!h) return null;
  if (h.kind === 'routescan' || h.kind === 'etherscan') {
    const root = h.kind === 'routescan' ? 'https://api.routescan.io/v2/network/mainnet/evm/' + h.id + '/etherscan/api' : h.base;
    const base = root + '?' + new URLSearchParams({ module: 'account', action: 'txlist', address: addr, startblock: 0, endblock: 99999999, page: 1, offset: 25 }).toString();
    const [rec, old] = await Promise.allSettled([api.jget(base + '&sort=desc', { name: LIGHT[k].name + ' recent txs', quiet: true }), api.jget(base + '&sort=asc', { name: LIGHT[k].name + ' first txs', quiet: true })]);
    const rows = (r) => (r.status === 'fulfilled' && r.value && Array.isArray(r.value.result) ? r.value.result : null);
    const map = esMap(me), recent = rows(rec); if (!recent) return null;
    const first = rows(old) ? rows(old).map(map).find((t) => t.dir === 'in' && t.cp && t.val > 0) : null;
    return { source: h.kind === 'routescan' ? 'Routescan' : new URL(root).host, recent: recent.map(map), first, tokens: [] };
  }
  if (h.kind === 'blockscout') {
    const [rec, old] = await Promise.allSettled([api.jget(h.base + '/addresses/' + addr + '/transactions', { name: LIGHT[k].name + ' Blockscout txs', quiet: true }), api.jget(h.base + '/addresses/' + addr + '/transactions?sort=block_number&order=asc', { name: LIGHT[k].name + ' first txs', quiet: true })]);
    const items = (r) => (r.status === 'fulfilled' && r.value && Array.isArray(r.value.items) ? r.value.items : null);
    const map = (t) => { const f = ((t.from && t.from.hash) || '').toLowerCase(), out = f === me, to = (t.to && t.to.hash) || ''; return { hash: t.hash, ts: Date.parse(t.timestamp), dir: out ? 'out' : 'in', cp: out ? to : (t.from && t.from.hash) || '', val: Number(t.value) / 1e18, ok: t.status !== 'error' && t.result !== 'error' }; };
    const recent = items(rec); if (!recent) return null;
    const first = items(old) ? items(old).map(map).find((t) => t.dir === 'in' && t.cp && t.val > 0) : null;
    return { source: new URL(h.base).host, recent: recent.map(map), first, tokens: [] };
  }
  if (h.kind === 'binplorer') {
    const H = 'https://api.binplorer.com', q = '?apiKey=freekey';
    const [tx, info] = await Promise.allSettled([api.jget(H + '/getAddressTransactions/' + addr + q + '&limit=100', { name: 'Binplorer transactions', quiet: true }), api.jget(H + '/getAddressInfo/' + addr + q, { name: 'Binplorer address', quiet: true })]);
    const arr = tx.status === 'fulfilled' && Array.isArray(tx.value) ? tx.value : null; if (!arr) return null;
    const recent = arr.map((t) => { const out = String(t.from).toLowerCase() === me; return { hash: t.hash, ts: Number(t.timestamp) * 1000, dir: out ? 'out' : 'in', cp: out ? t.to : t.from, val: Number(t.value), ok: t.success !== false }; });
    const d = info.status === 'fulfilled' ? info.value : null;
    const tokens = ((d && d.tokens) || []).map((t) => { const ti = t.tokenInfo || {}, dec = Number(ti.decimals), amt = Number(t.rawBalance ?? t.balance) / Math.pow(10, Number.isFinite(dec) ? dec : 18), rate = ti.price && Number(ti.price.rate); return { sym: ti.symbol || 'token', addr: ti.address, amt, usd: Number.isFinite(rate) ? amt * rate : NaN, name: ti.name }; }).filter((t) => t.amt > 0 && t.addr);
    const first = recent.slice().sort((a, b) => a.ts - b.ts).find((t) => t.dir === 'in' && t.cp && t.val > 0) || null;
    return { source: 'Binplorer', recent: recent.slice().sort((a, b) => b.ts - a.ts), first, partial: recent.length >= 100 || (Number(d && d.countTxs) > recent.length), tokens, count: d && Number(d.countTxs) };
  }
  return null;
}

/* ---------- archive-state probing: history without an index ----------
   An archive node can answer "what was this wallet's nonce / balance at block N". Nonce only ever grows, so a search over block numbers finds the
   exact block of the wallet's first and latest outgoing transactions; the first block where the balance is above zero is where it was funded, and
   that block's transactions name the sender. About 40 small calls per search, no key, but only archive nodes can answer old state: when the node
   cannot, this returns nothing and the screens say so. Incoming transfers after the first are NOT visible this way. */
const probeNote = {};
async function firstTrue(pred, lo, hi, ways = 3) {
  while (lo < hi) {
    const n = Math.min(ways, hi - lo), pts = []; for (let i = 1; i <= n; i++) pts.push(lo + Math.floor((hi - lo) * i / (n + 1)));
    const u = [...new Set(pts)].filter((x) => x >= lo && x < hi), res = await Promise.all(u.map((x) => pred(x))), i = res.indexOf(true);
    if (i < 0) lo = u[u.length - 1] + 1; else { hi = u[i]; if (i > 0) lo = u[i - 1] + 1; }
  }
  return lo;
}
async function liteProbe(api, addr, k, opt = {}) {
  const C = LIGHT[k], me = addr.toLowerCase(), hx = (n) => '0x' + n.toString(16), cache = new Map();
  let calls = 0; const t0 = performance.now();
  const R = (m, p) => { calls++; return api.rpc(C.rpc, m, p, C.name + ' ' + m, true, true); };
  const memo = (key, fn) => { if (!cache.has(key)) cache.set(key, fn()); return cache.get(key); };
  const head = parseInt(await R('eth_blockNumber', []), 16), tag = (b) => (b >= head ? 'latest' : hx(b));
  const nonceAt = (b) => memo('n' + b, async () => parseInt(await R('eth_getTransactionCount', [addr, tag(b)]), 16));
  const balAt = (b) => memo('b' + b, async () => BigInt(await R('eth_getBalance', [addr, tag(b)])));
  const nowN = await nonceAt(head);
  const done = (ok) => { if (api.log) api.log.push({ name: C.name + ' archive probe (' + calls + ' small calls)', ok, ms: Math.round(performance.now() - t0), err: ok ? '' : 'node has no old state' }); };
  try { await nonceAt(Math.max(1, Math.floor(head / 2))); } catch (e) { done(false); return { fail: 'the node does not keep old state (' + String(e.message).slice(0, 60) + ')' }; }
  const blk = async (b) => (await R('eth_getBlockByNumber', [hx(b), true])) || { transactions: [], timestamp: '0x0' };
  const tsOf = (x) => parseInt(x.timestamp, 16) * 1000;
  const out = { source: 'Archive node probe', recent: [], first: null, partial: true, tokens: [], probe: true, count: nowN };
  const fundSearch = async () => {
    let hi = head;
    if (nowN > 0) hi = await firstTrue(async (b) => (await nonceAt(b)) >= 1, 0, head);
    if ((await balAt(hi)) <= 0n) { if ((await balAt(head)) <= 0n) return; hi = head; }
    const fb = await firstTrue(async (b) => (await balAt(b)) > 0n, 0, hi), x = await blk(fb);
    const tx = x.transactions.find((t) => String(t.to || '').toLowerCase() === me && t.value && BigInt(t.value) > 0n);
    if (tx) { out.first = { hash: tx.hash, ts: tsOf(x), dir: 'in', cp: tx.from, val: Number(BigInt(tx.value)) / 1e18, ok: true }; return; }
    try {
      const lg = await R('eth_getLogs', [{ fromBlock: hx(fb), toBlock: hx(fb), topics: [RS_TRANSFER, null, '0x' + me.replace(/^0x/, '').padStart(64, '0')] }]), l = (lg || []).find((z) => z.topics && z.topics.length === 3);
      if (l) { const m = await tokenMeta(api, C, l.address).catch(() => ({ sym: short(l.address, 4, 4), dec: 18 })); out.first = { hash: l.transactionHash, ts: tsOf(x), dir: 'in', cp: topicAddr(l.topics[1]), val: l.data && l.data !== '0x' ? Number(BigInt(l.data)) / Math.pow(10, m.dec) : NaN, sym: m.sym, ok: true }; return; }
    } catch { /* block only */ }
    out.firstSeen = { block: fb, ts: tsOf(x) };
  };
  const lastTx = async (j) => {
    const n = nowN - j; if (n < 1) return;
    const b = await firstTrue(async (z) => (await nonceAt(z)) >= n, 0, head), x = await blk(b);
    const tx = x.transactions.find((t) => String(t.from || '').toLowerCase() === me && parseInt(t.nonce, 16) === n - 1); if (!tx) return;
    let ok = true; try { const rc = await R('eth_getTransactionReceipt', [tx.hash]); ok = !rc || rc.status !== '0x0'; } catch { /* assume it went through */ }
    out.recent.push({ hash: tx.hash, ts: tsOf(x), dir: 'out', cp: tx.to || '', val: tx.value ? Number(BigInt(tx.value)) / 1e18 : 0, ok });
  };
  await Promise.allSettled([fundSearch(), ...(opt.firstOnly ? [] : [0, 1, 2].map(lastTx))]);
  out.recent.sort((a, b) => b.ts - a.ts); done(true);
  return out;
}
async function liteProbeSafe(api, addr, k, opt) {
  try { const r = await Promise.race([liteProbe(api, addr, k, opt), new Promise((_, rej) => setTimeout(() => rej(new Error('timed out')), 60000))]); if (r && r.fail) { probeNote[k] = r.fail; return null; } delete probeNote[k]; return r; } catch (e) { probeNote[k] = String(e.message || 'failed').slice(0, 80); return null; }
}
/* an index when the chain has one, else the archive probe */
async function liteHistory(api, addr, k, opt = {}) {
  let r = null; try { r = await liteHistoryIdx(api, addr, k); } catch { /* fall through to the probe */ }
  return r || (opt.noProbe ? null : liteProbeSafe(api, addr, k, opt));
}

/* Funding trace for public-RPC chains: follow the first incoming transfer back, up to 5 hops, stopping at a labelled service.
   Without a history source the first hop falls back to the earliest incoming token transfer inside the scanned window. */
async function liteFund(api, addr, k, L) {
  await dirLoad(); try { await L.scanP; } catch { /* scan is optional */ } try { await L.histP; } catch { /* probe is optional */ }
  const hops = [{ addr }], seen = new Set([addr.toLowerCase()]); let stop = '', cur = addr;
  for (let d = 0; d < 5; d++) {
    let hh = null;
    try { hh = d === 0 ? L.hist : await liteHistory(api, cur, k, { firstOnly: true }); } catch { /* handled below */ }
    let f = hh && hh.first, partial = !!(hh && hh.partial), win = false;
    if (!f && d === 0 && L.scan && L.scan.firstIn) { const r = L.scan.firstIn; f = { val: r.amt, ts: r.ts, cp: r.cp, sym: r.sym }; partial = true; win = true; }
    if (!hh && !f) { stop = d === 0 ? 'nohist' : 'error'; break; }
    if (!f) { stop = 'none'; break; }
    hops[hops.length - 1].by = { val: f.val, ts: f.ts, partial, sym: f.sym };
    const key = f.cp.toLowerCase(); if (seen.has(key)) { stop = 'cycle'; break; } seen.add(key);
    const kn = knownAddr(f.cp, k), ent = kn && kn.kind !== 'flagged' ? kn : knownEntity(f.cp, k); hops.push({ addr: f.cp, ent });
    if (ent) { stop = 'entity'; break; }
    if (win) { stop = 'window'; break; }
    cur = f.cp;
  }
  return { hops, stop: stop || 'depth' };
}

/* ================= other networks: Aptos, Sui, TON, Cosmos family, Polkadot and Kusama =================
   Keyless public endpoints. The reply shapes were not verified against live data, so every field is read tolerantly and a failure shows as "no answer". */
const ALT_COSMOS = { cosmos: ['Cosmos Hub', 'ATOM', 'https://rest.cosmos.directory/cosmoshub', 'uatom', 6, 'cosmos', 'cosmos'], osmo: ['Osmosis', 'OSMO', 'https://lcd.osmosis.zone', 'uosmo', 6, 'osmosis', 'osmosis'], juno: ['Juno', 'JUNO', 'https://rest.cosmos.directory/juno', 'ujuno', 6, 'juno-network', 'juno'], celestia: ['Celestia', 'TIA', 'https://rest.cosmos.directory/celestia', 'utia', 6, 'celestia', 'celestia'], inj: ['Injective', 'INJ', 'https://rest.cosmos.directory/injective', 'inj', 18, 'injective-protocol', 'injective'] };
function detectAlt(s) {
  s = String(s || '').trim();
  if (/^0x[0-9a-fA-F]{64}$/.test(s)) return { alt: 'move' };
  if (/^(EQ|UQ|kQ|0Q)[A-Za-z0-9_-]{46}$/.test(s) || /^-?[01]:[0-9a-fA-F]{64}$/.test(s)) return { alt: 'ton' };
  const m = /^(cosmos|osmo|juno|celestia|inj)1[02-9ac-hj-np-z]{38}$/.exec(s); if (m) return { alt: 'cosmos', pre: m[1] };
  if (/^[1-9A-HJ-NP-Za-km-z]{47,48}$/.test(s)) return { alt: 'dot', ksm: !s.startsWith('1') };
  return null;
}
const altIso = (t) => { const x = Date.parse(t); return Number.isFinite(x) ? x : null; };
async function altPrice(api, id) { try { const d = await api.jget('https://api.coingecko.com/api/v3/simple/price?ids=' + id + '&vs_currencies=usd', { name: 'CoinGecko' }); return d && d[id] ? d[id].usd : NaN; } catch { return NaN; } }
async function altAptos(api, a) {
  const B = 'https://api.mainnet.aptoslabs.com/v1';
  const [bal, tx, px] = await Promise.allSettled([api.jget(B + '/accounts/' + a + '/balance/0x1::aptos_coin::AptosCoin', { name: 'Aptos balance' }), api.jget(B + '/accounts/' + a + '/transactions?limit=15', { name: 'Aptos transactions' }), altPrice(api, 'aptos')]);
  if (bal.status !== 'fulfilled' && tx.status !== 'fulfilled') return null;
  const txs = tx.status === 'fulfilled' && Array.isArray(tx.value) ? tx.value.map((t) => ({ id: t.hash, ts: t.timestamp ? Number(t.timestamp) / 1000 : null, what: String((t.payload && t.payload.function) || t.type || '').split('::').slice(-2).join('::'), ok: t.success !== false })).reverse() : [];
  const b = bal.status === 'fulfilled' ? Number(bal.value) / 1e8 : NaN;
  return { name: 'Aptos', sym: 'APT', bal: b, price: px.value, txs, node: 'api.mainnet.aptoslabs.com', link: 'https://explorer.aptoslabs.com/account/' + a + '?network=mainnet', exists: Number.isFinite(b) || txs.length > 0 };
}
async function altSui(api, a) {
  const q = 'query($a:SuiAddress!){address(address:$a){balance{totalBalance} transactionBlocks(last:15){nodes{digest effects{status timestamp}}}}}';
  const [r, px] = await Promise.allSettled([api.jget('https://graphql.mainnet.sui.io/graphql', { name: 'Sui GraphQL', opts: { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: q, variables: { a } }) } }), altPrice(api, 'sui')]);
  const ad = r.status === 'fulfilled' && r.value && r.value.data && r.value.data.address; if (!ad) return null;
  const b = ad.balance && ad.balance.totalBalance != null ? Number(ad.balance.totalBalance) / 1e9 : NaN;
  const txs = ((ad.transactionBlocks && ad.transactionBlocks.nodes) || []).map((n) => ({ id: n.digest, ts: n.effects && altIso(n.effects.timestamp), what: '', ok: !(n.effects && /fail/i.test(n.effects.status || '')) })).reverse();
  return { name: 'Sui', sym: 'SUI', bal: b, price: px.value, txs, node: 'graphql.mainnet.sui.io', link: 'https://suivision.xyz/account/' + a, exists: (Number.isFinite(b) && b > 0) || txs.length > 0 };
}
async function altTon(api, a) {
  const B = 'https://toncenter.com/api/v3';
  const st = await api.jget(B + '/accountStates?address=' + encodeURIComponent(a) + '&include_boc=false', { name: 'TON account' }).catch(() => null);
  await sleep(1100);   // one request per second without a key
  const tx = await api.jget(B + '/transactions?account=' + encodeURIComponent(a) + '&limit=15&sort=desc', { name: 'TON transactions' }).catch(() => null);
  const acc = st && Array.isArray(st.accounts) && st.accounts[0], list = tx && Array.isArray(tx.transactions) ? tx.transactions : null;
  if (!acc && !list) return null;
  await sleep(1100);
  const f1 = await api.jget(B + '/transactions?account=' + encodeURIComponent(a) + '&limit=1&sort=asc', { name: 'TON first transaction' }).catch(() => null);
  const ft = f1 && Array.isArray(f1.transactions) && f1.transactions[0], fm = ft && ft.in_msg, first = fm && fm.source ? { from: String(fm.source), ts: ft.now ? Number(ft.now) * 1000 : null, val: fm.value != null ? Number(fm.value) / 1e9 : NaN } : null;
  const px = await altPrice(api, 'the-open-network');
  const txs = (list || []).map((t) => { const m = t.in_msg || {}; return { id: t.hash, ts: t.now ? Number(t.now) * 1000 : null, what: m.source ? 'From ' + short(String(m.source), 6, 4) : 'Outgoing', ok: !(t.description && t.description.aborted) }; });
  const b = acc && acc.balance != null ? Number(acc.balance) / 1e9 : NaN;
  return { name: 'TON', sym: 'TON', bal: b, price: px, first, txs, node: 'toncenter.com', link: 'https://tonviewer.com/' + a, exists: Number.isFinite(b) || txs.length > 0 };
}
async function altCosmos(api, a, pre) {
  const C = ALT_COSMOS[pre], B = C[2];
  const [bal, tx, px] = await Promise.allSettled([api.jget(B + '/cosmos/bank/v1beta1/balances/' + a, { name: C[0] + ' balances' }), api.jget(B + '/cosmos/tx/v1beta1/txs?' + new URLSearchParams({ events: "message.sender='" + a + "'", order_by: 'ORDER_BY_DESC', limit: 15 }).toString(), { name: C[0] + ' transactions' }), altPrice(api, C[5])]);
  if (bal.status !== 'fulfilled' && tx.status !== 'fulfilled') return null;
  let first = null;
  try { const f = await api.jget(B + '/cosmos/tx/v1beta1/txs?' + new URLSearchParams({ events: "transfer.recipient='" + a + "'", order_by: 'ORDER_BY_ASC', limit: 1 }).toString(), { name: C[0] + ' first incoming' }); const t = f && f.tx_responses && f.tx_responses[0], mm = f && f.txs && f.txs[0] && f.txs[0].body && f.txs[0].body.messages; const send = mm && mm.find((x) => x.from_address); if (t && send) first = { from: send.from_address, ts: altIso(t.timestamp), val: NaN }; } catch { /* not exposed */ }
  const bs = bal.status === 'fulfilled' && Array.isArray(bal.value.balances) ? bal.value.balances : [];
  const nat = bs.find((x) => x.denom === C[3]), other = bs.filter((x) => x.denom !== C[3]).slice(0, 12);
  const txs = tx.status === 'fulfilled' && Array.isArray(tx.value.tx_responses) ? tx.value.tx_responses.map((t) => ({ id: t.txhash, ts: altIso(t.timestamp), what: 'Height ' + t.height, ok: !t.code })) : [];
  return { name: C[0], sym: C[1], bal: nat ? Number(nat.amount) / Math.pow(10, C[4]) : 0, price: px.value, first, txs, extra: other.map((x) => short(x.denom, 10, 6) + ': ' + x.amount), node: new URL(C[2]).host, link: 'https://www.mintscan.io/' + C[6] + '/address/' + a, exists: bs.length > 0 || txs.length > 0 };
}
async function altDot(api, a, ksm) {
  const B = ksm ? 'https://kusama-public-sidecar.parity-chains.parity.io' : 'https://polkadot-public-sidecar.parity-chains.parity.io';
  const [r, px] = await Promise.allSettled([api.jget(B + '/accounts/' + a + '/balance-info', { name: (ksm ? 'Kusama' : 'Polkadot') + ' balance' }), altPrice(api, ksm ? 'kusama' : 'polkadot')]);
  if (r.status !== 'fulfilled' || !r.value) return null;
  const dec = ksm ? 12 : 10, f = Number(r.value.free) / Math.pow(10, dec), rs = Number(r.value.reserved) / Math.pow(10, dec);
  return { name: ksm ? 'Kusama' : 'Polkadot', sym: ksm ? 'KSM' : 'DOT', bal: f + (Number.isFinite(rs) ? rs : 0), price: px.value, txs: [], note: Number.isFinite(rs) && rs > 0 ? 'Includes ' + nf(rs, 4) + ' reserved.' : '', nonce: Number(r.value.nonce), node: new URL(B).host, link: (ksm ? 'https://kusama' : 'https://polkadot') + '.subscan.io/account/' + a, exists: true };
}
