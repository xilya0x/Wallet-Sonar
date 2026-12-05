'use strict';
/* ---- the same page as every other chain: score box, four stats, tabs, panel ---- */
const ALT_TABS = [['overview', 'Overview'], ['funding', 'Funding'], ['activity', 'Activity'], ['details', 'Details']];
const altKey = (m) => String(m.name || '').toLowerCase().replace(/\s+/g, '');
function altModel(m, a) {
  const hops = [{ addr: a, depth: 0, entity: { type: 'wallet', label: '' } }];
  if (m.first && m.first.from) { hops[0].fundedBy = { value: m.first.val, asset: m.sym, ts: m.first.ts, tx: '' }; hops.push({ addr: m.first.from, depth: 1, entity: { type: 'wallet', label: '' } }); }
  return { fam: 'alt', alt: true, addr: a, sym: m.sym, x: { funding: { status: 'ok', hops, stop: m.first ? 'alt-one' : 'nohist-alt', partial: !!m.first, reason: '' } } };
}
function altStats(m) {
  const usdv = Number.isFinite(m.bal) && Number.isFinite(m.price) ? m.bal * m.price : NaN, newest = Math.max(0, ...m.txs.map((t) => t.ts || 0));
  const st = [['Balance', Number.isFinite(m.bal) ? nf(m.bal, 4) + ' ' + m.sym : '—', Number.isFinite(usdv) ? usd(usdv) : 'price unavailable'],
    ['Transactions', Number.isFinite(m.nonce) ? nf(m.nonce, 0) : m.txs.length ? m.txs.length + '+' : '—', Number.isFinite(m.nonce) ? 'sent (outgoing count)' : m.txs.length ? 'newest returned by the node' : 'none returned'],
    ['Last active', newest ? ago(newest) : '—', newest ? dstr(newest) : 'none loaded'],
    ['First funder', m.first ? short(m.first.from, 6, 4) : '—', m.first ? (m.first.ts ? dstr(m.first.ts) : 'first incoming transfer') : 'not exposed by this node']];
  return st.map((t) => `<div class="stat"><div class="k">${t[0]}</div><div class="v num">${esc(t[1])}</div><div class="s">${esc(t[2])}</div></div>`).join('');
}
function altPanel(m, fm, tab) {
  if (tab === 'funding') return `<div><h3>Funded by</h3>${fundingHtml(fm)}</div>`;
  if (tab === 'activity') {
    const rows = m.txs.map((t) => `<tr><td class="muted">${esc(t.ts ? ago(t.ts) : '')}</td><td>${t.ok ? '' : '<span class="pill bad">failed</span> '}${esc(t.what || '')}</td><td class="mono r"><a href="${esc(m.link)}" target="_blank" rel="noopener noreferrer">${esc(short(t.id || '', 8, 6))}</a></td></tr>`).join('');
    return `<div><h3>Recent transactions</h3>${rows ? `<div class="tw"><table class="hov"><thead><tr><th>When</th><th>What</th><th class="r">Transaction</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="muted">The public node returned no transactions for this address.</p>'}<p class="fine">Newest first, as many as the node returns in one call. Open the explorer for the rest.</p></div>`;
  }
  if (tab === 'details') {
    return `<div class="stack"><div><h3>Where this view comes from</h3><div class="kv"><div><span>Network</span><span class="num">${esc(m.name)}</span></div><div><span>Public node</span><span class="num">${esc(m.node || '')}</span></div><div><span>Price</span><span class="num">CoinGecko</span></div><div><span>Scoring</span><span class="num">none for this network</span></div></div></div>${srcFold('')}<div class="acts"><a class="act" href="${esc(m.link)}" target="_blank" rel="noopener noreferrer">Open in an explorer ↗</a></div></div>`;
  }
  const rows = [['Network', m.name], ['Balance', Number.isFinite(m.bal) ? nf(m.bal, 4) + ' ' + m.sym : '—'], ['Recent transactions', m.txs.length ? String(m.txs.length) : 'none returned'], ['First funder', m.first ? short(m.first.from, 10, 8) : 'not exposed by this node']].concat(m.extra && m.extra.length ? [['Other assets', m.extra.join(' · ')]] : []);
  return `<div class="stack"><div class="allgood"><b>Not scored</b><span>Sanctions and scam lists do not cover ${esc(m.name)}, so no clean score is given. Only what the public node returns is shown.</span></div>
    <div><h3>Summary</h3><div class="kv">${rows.map((r) => `<div><span>${esc(r[0])}</span><span class="num">${esc(r[1])}</span></div>`).join('')}</div></div>${m.note ? `<p class="fine">${esc(m.note)}</p>` : ''}</div>`;
}
function altTabs() {
  const A = S.alt; if (!A) return; const m = A.list[A.i], fm = altModel(m, A.addr);
  const cnt = { funding: fm.x.funding.hops.length - 1, activity: m.txs.length };
  $('#tabs').innerHTML = ALT_TABS.map(([t, l]) => `<button type="button" role="tab" id="tab-${t}" aria-selected="${t === A.tab}" aria-controls="panel" tabindex="${t === A.tab ? 0 : -1}" data-act="atab" data-tab="${t}">${l}${cnt[t] ? `<span class="n">${cnt[t]}</span>` : ''}</button>`).join('');
  $('#panel').innerHTML = altPanel(m, fm, A.tab); $('#panel').setAttribute('aria-labelledby', 'tab-' + A.tab);
}
function altRender() {
  const A = S.alt; if (!A) return; const m = A.list[A.i], a = A.addr;
  const chips = A.list.length > 1 ? `<div class="seg" id="chips" role="group" aria-label="Networks">${A.list.map((x, i) => `<button type="button" class="segb" data-act="altchip" data-i="${i}" aria-pressed="${i === A.i}">${icon('chain', altKey(x), x.name, 18)}${esc(x.name)}<span>${x.txs.length ? x.txs.length + '+ tx' : Number.isFinite(x.bal) ? nf(x.bal, 4) + ' ' + x.sym : 'empty'}</span></button>`).join('')}</div>` : '';
  $('#out').innerHTML = `<section class="res stagger"><div class="idrow card" id="idrow"><div class="idmain"><div class="idhead">${identicon(a, 52)}<div class="eyebrow">${esc(m.name)} · Address</div></div><div class="addr">${esc(a)}</div><div class="pills"><span class="pill">public node</span></div>
    <div class="acts"><button type="button" class="act" data-act="copy" data-v="${esc(a)}">Copy</button><button type="button" class="act" data-act="share">Share link</button><a class="act" href="${esc(m.link)}" target="_blank" rel="noopener noreferrer">Explorer ↗</a></div></div>
    <div class="scorebox" id="scorebox">${ring(null, 'mute', false, true)}<div class="sbody"><div class="verdict">Not scored</div><div class="sub">Clean score</div><div class="sub">No risk lists cover this network.</div></div></div></div>
    ${chips}<div class="stats">${altStats(m)}</div><div class="tabs" id="tabs" role="tablist" aria-label="Sections"></div><div class="panel" id="panel" role="tabpanel" tabindex="0"></div></section>`;
  altTabs();
  $('#sticky').innerHTML = stickyHtml(a, null, '', '', Number.isFinite(m.bal) ? nf(m.bal, 4) + ' ' + m.sym : ''); watchSticky($('#idrow'), $('#sticky'));
}
function altPick(i) { if (S.alt && S.alt.list[i]) { S.alt.i = i; S.alt.tab = 'overview'; altRender(); } }
function altTab(t) { if (S.alt) { S.alt.tab = t; altTabs(); } }
async function altShow(a, d) {
  setMode('scan', true); document.body.classList.add('has-result'); renderFacets(); $('#sticky').hidden = true; L.addr = a; S.model = null; S.lite = ''; S.alt = null; S.entTok = Date.now();
  try { history.replaceState(null, '', '#s/' + a); } catch { /* ignore */ }
  $('#out').innerHTML = `<section class="res stagger"><div class="loading">${radar}<p>Reading the network…</p></div></section>`;
  S.log = []; const api = makeApi(S.log), tok = S.entTok; let res = [];
  if (d.alt === 'move') res = await Promise.all([altAptos(api, a), altSui(api, a)]);
  else if (d.alt === 'ton') res = [await altTon(api, a)];
  else if (d.alt === 'cosmos') res = [await altCosmos(api, a, d.pre)];
  else res = [await altDot(api, a, d.ksm)];
  if (tok !== S.entTok) return;
  const list = res.filter((m) => m && m.exists);
  if (!list.length) { $('#out').innerHTML = `<section class="res stagger"><div class="card idrow"><div class="idmain"><div class="eyebrow">${d.alt === 'move' ? 'Aptos or Sui address' : 'Address'}</div><div class="addr">${esc(a)}</div></div></div><div class="card empty"><b>No answer for this address</b><span>The public node returned nothing. The address may be unused, or the node refused the request. Try again in a minute.</span></div></section>`; return; }
  S.alt = { addr: a, d, list, i: 0, tab: 'overview' }; altRender();
}

/* ================= who is this wallet? =================
   Names and profiles for one address, asked of several public sources at once. Every source fails soft:
   no answer means no pill, never an error. Nothing here needs a key.
   - web3.bio: one call that merges ENS, Basenames, Linea names, Lens, Farcaster and Solana (.sol) names
   - Space ID: .bnb names
   - the built-in label snapshot: wallets that public labels attribute to an exchange, bridge, protocol or flagged service */
const IDENT_PLAT = { ens: 'ENS', basenames: 'Base', linea: 'Linea', lens: 'Lens', farcaster: 'Farcaster', sns: 'Solana', solana: 'Solana', unstoppabledomains: 'Unstoppable', dotbit: '.bit', nextid: 'Next.ID', ethereum: 'ENS', crossbell: 'Crossbell', box: '3Box', clusters: 'Clusters', sid: 'Space ID' };
async function identify(api, addr, fam) {
  await platReady(api);
  const out = [], add = (p, n, bio) => { n = String(n || '').trim(); if (n && !looksAddr(n) && n.toLowerCase() !== String(addr).toLowerCase() && !out.some((x) => x.p === p && x.n.toLowerCase() === n.toLowerCase())) out.push({ p, n, bio: bio || '' }); };
  const tasks = [
    api.jget('https://api.web3.bio/profile/' + encodeURIComponent(addr), { name: 'Web3.bio profiles', quiet: true, timeout: 9000 }).then((d) => {
      (Array.isArray(d) ? d : []).forEach((x) => { if (!x || !x.identity) return; const k = String(x.platform || '').toLowerCase(); add(k === 'ethereum' && /\.eth$/i.test(x.identity) ? 'ENS' : (IDENT_PLAT[k] || k), x.identity, x.description); });
    }),
    fam === 'evm' ? api.jget('https://nameapi.space.id/getName?chainID=56&address=' + addr, { name: 'Space ID', quiet: true, timeout: 8000 }).then((d) => { if (d && d.name) add('Space ID', d.name); }) : Promise.resolve(),
    dirLoad().then(() => { const kn = knownAddr(addr, fam === 'sol' ? 'sol' : fam === 'btc' ? 'btc' : undefined); if (kn && kn.kind !== 'flagged') { out.unshift({ p: (KNOWN_KIND[kn.kind] || {}).t || 'Known', n: knownLabel(kn), bio: 'From the built-in list of known services' + (kn.unverified ? ' (unverified entry)' : '') + '. A label is a hint, not proof.', known: true }); return; } const e = knownEntity(addr); if (e) out.unshift({ p: e.t, n: e.n + (e.label && e.label !== e.n ? ' · ' + e.label : ''), bio: 'From the built-in public label snapshot. A label is a hint, not proof.', known: true }); })
  ];
  await Promise.allSettled(tasks);
  return out;
}
function identHtml(list) {
  return (list || []).map((x) => `<span class="idp ${x.known ? 'known' : ''}" title="${esc(x.bio || '')}"><i>${esc(x.p)}</i><span class="idt">${esc(x.n)}</span></span>`).join('');
}

/* ================= recent-window scan through a public RPC =================
   Chains without a keyless explorer index still answer eth_getLogs. Scanning the latest blocks for the wallet's token transfers
   and Approval events gives: token activity, tokens it holds that no short list would know, and its current approvals.
   It is a WINDOW, not the full history: how far back it reaches depends on the node's range limit, and every screen says so.
   Native-coin transfers are not logged, so a chain with no history source still shows none. Shapes are read tolerantly; unverified on live nodes. */
const RS_TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', RS_APPROVAL = '0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925';
const hexAscii = (h) => (h.match(/../g) || []).map((b) => parseInt(b, 16)).filter((c) => c > 31 && c < 127).map((c) => String.fromCharCode(c)).join('').trim();
function abiStr(h) { h = String(h || '').replace(/^0x/, ''); if (!h) return ''; try { if (h.length === 64) return hexAscii(h); const n = parseInt(h.slice(64, 128), 16); return hexAscii(h.slice(128, 128 + n * 2)); } catch { return ''; } }
const tokMeta = new Map();
async function tokenMeta(api, C, addr) {
  const key = C.id + '|' + addr.toLowerCase(); if (tokMeta.has(key)) return tokMeta.get(key);
  const call = (data) => api.rpc(C.rpc, 'eth_call', [{ to: addr, data }, 'latest'], C.name + ' token info', true);
  const [s, d] = await Promise.allSettled([call('0x95d89b41'), call('0x313ce567')]);
  const m = { sym: (s.status === 'fulfilled' && abiStr(s.value)) || short(addr, 4, 4), dec: d.status === 'fulfilled' && d.value && d.value !== '0x' ? parseInt(d.value, 16) : 18 };
  if (!Number.isFinite(m.dec) || m.dec > 36) m.dec = 18;
  tokMeta.set(key, m); return m;
}
const topicAddr = (t) => '0x' + String(t || '').slice(-40);
async function rpcScan(api, k, addr, onProgress) {
  const C = LIGHT[k], pad = '0x' + addr.toLowerCase().replace(/^0x/, '').padStart(64, '0'), hx = (n) => '0x' + n.toString(16);
  const R = (m, p, q) => api.rpc(C.rpc, m, p, C.name + ' ' + m, q);
  const head = parseInt(await R('eth_blockNumber', [], true), 16);
  /* seconds per block, from two headers, so the window can be sized in days instead of blocks */
  let bt = NaN, headTs = Date.now() / 1000;
  try { const back = Math.max(1, Math.min(head, 20000)); const [h, o] = await Promise.all([R('eth_getBlockByNumber', [hx(head), false], true), R('eth_getBlockByNumber', [hx(head - back), false], true)]); headTs = parseInt(h.timestamp, 16); bt = (headTs - parseInt(o.timestamp, 16)) / back; } catch { /* sized below */ }
  if (!Number.isFinite(bt) || bt <= 0) bt = C.bt || 1;
  /* The range a node accepts is unknown: start modest, double while it keeps answering fast, halve on ANY error (nodes word their
     "range too large" differently), and stop after a fixed number of calls. */
  const target = Math.min(Math.round(7 * 86400 / bt), 4000000);
  let span = C.span || 20000, to = head, scanned = 0, fail = '', lastErr = '', calls = 0, grow = true, logs = { tin: [], tout: [], appr: [] };
  while (scanned < target && to >= 0 && calls < 24) {
    const from = Math.max(0, to - span + 1), q = (topics) => R('eth_getLogs', [{ fromBlock: hx(from), toBlock: hx(to), topics }], true), t0 = performance.now(); calls++;
    try {
      const [a, b, c] = await Promise.all([q([RS_TRANSFER, null, pad]), q([RS_TRANSFER, pad]), q([RS_APPROVAL, pad])]);
      logs.tin.push(...a); logs.tout.push(...b); logs.appr.push(...c);
      scanned += to - from + 1; to = from - 1; if (onProgress) onProgress(scanned);
      if (grow && performance.now() - t0 < 4000 && a.length + b.length + c.length < 1500) span = Math.min(span * 2, 2000000);
      if (logs.tin.length + logs.tout.length >= 300) break;
    } catch (e) {
      lastErr = e.message || 'the node refused the request'; grow = false;
      if (span <= 256) { fail = lastErr; break; }
      span = Math.max(256, Math.floor(span / 2));
    }
  }
  const tsOf = (bn) => (headTs - (head - parseInt(bn, 16)) * bt) * 1000;
  const is20 = (l) => l.topics && l.topics.length === 3;
  const rows = [], toks = new Map();
  [...logs.tin.map((l) => ['in', l]), ...logs.tout.map((l) => ['out', l])].forEach(([dir, l]) => {
    if (!is20(l)) return;
    rows.push({ dir, token: l.address, cp: topicAddr(dir === 'in' ? l.topics[1] : l.topics[2]), raw: l.data, ts: tsOf(l.blockNumber), tx: l.transactionHash });
    if (dir === 'in') toks.set(l.address.toLowerCase(), l.address);
  });
  rows.sort((x, y) => y.ts - x.ts);
  if (!scanned && !fail) fail = lastErr || 'no answer';
  /* names and decimals for the tokens that show up most */
  const freq = {}; rows.forEach((r) => { freq[r.token.toLowerCase()] = (freq[r.token.toLowerCase()] || 0) + 1; });
  const top = Object.keys(freq).sort((a, b) => freq[b] - freq[a]).slice(0, 20);
  await pool(top, 4, async (a) => { try { await tokenMeta(api, C, a); } catch { /* keep short address */ } });
  rows.forEach((r) => { const m = tokMeta.get(C.id + '|' + r.token.toLowerCase()); r.sym = m ? m.sym : short(r.token, 4, 4); r.amt = m && r.raw && r.raw !== '0x' ? Number(BigInt(r.raw)) / Math.pow(10, m.dec) : NaN; });
  /* holdings: every token it ever received in the window, if the balance is still above zero */
  const have = new Set(C.tokens.map((t) => t[1].toLowerCase()));
  const cand = [...toks.keys()].filter((a) => !have.has(a)).slice(0, 25), held = [];
  await pool(cand, 4, async (a) => {
    try {
      const b = await R('eth_call', [{ to: toks.get(a), data: '0x70a08231' + pad.slice(2) }, 'latest'], true), m = await tokenMeta(api, C, toks.get(a));
      const amt = b && b !== '0x' ? Number(BigInt(b)) / Math.pow(10, m.dec) : 0;
      if (amt > 0) held.push({ sym: m.sym, addr: toks.get(a), amt, dec: m.dec, stable: false, found: true });
    } catch { /* skip */ }
  });
  /* approvals: latest Approval per (token, spender), then ask the token what it allows today */
  const last = new Map(); logs.appr.filter(is20).forEach((l) => { last.set(l.address.toLowerCase() + '|' + topicAddr(l.topics[2]).toLowerCase(), l); });
  const appr = [];
  await pool([...last.values()].slice(-40), 4, async (l) => {
    const sp = topicAddr(l.topics[2]);
    try {
      const v = await R('eth_call', [{ to: l.address, data: '0xdd62ed3e' + pad.slice(2) + sp.slice(2).padStart(64, '0') }, 'latest'], true);
      const n = v && v !== '0x' ? BigInt(v) : 0n; if (n <= 0n) return;
      const m = await tokenMeta(api, C, l.address).catch(() => ({ sym: short(l.address, 4, 4), dec: 18 }));
      appr.push({ token: l.address, sym: m.sym, spender: sp, unlimited: n >= (1n << 200n), amt: Number(n) / Math.pow(10, m.dec), raw: n.toString(), dec: m.dec, ts: tsOf(l.blockNumber) });
    } catch { /* skip */ }
  });
  appr.sort((a, b) => (b.unlimited - a.unlimited) || b.ts - a.ts);
  const oldestIn = rows.filter((r) => r.dir === 'in').sort((x, y) => x.ts - y.ts)[0] || null;
  return { status: scanned ? 'ok' : 'fail', fail, scanned, days: scanned * bt / 86400, rows, held, appr, firstIn: oldestIn, head, calls, span, limited: !!lastErr };
}

/* ================= risk engine v2 =================
   Principles
   1. A score never says "clean" because nothing was found. It needs evidence: independent sources that actually answered.
   2. Severe findings cap the score. They are never averaged away by good signs.
   3. Every source is one entry in a registry, so adding a list or API later is one object.
*/
const TORNADO = new Set(['0x12d66f87a04a9e220743712ce6d9bb1b5616b8fc', '0x47ce0c6ed5b0ce3d3a51fdb1c52dc66a7c3c2936', '0x910cbd523d972eb0a6f4cae4618ad62622b39dbf', '0xa160cdab225685da1d56aa342ad8841c3b53f291', '0xd90e2f925da726b50c4ed8d0fb90ad053324f31b']);
/* community address lists published as raw files on GitHub (keyless). kind: what a hit means */
const FLAGLISTS = [
  { id: 'mew', name: 'MyEtherWallet darklist', url: 'https://raw.githubusercontent.com/MyEtherWallet/ethereum-lists/master/src/addresses/addresses-darklist.json', kind: 'scam' },
  { id: 'ss', name: 'ScamSniffer blacklist', url: 'https://raw.githubusercontent.com/scamsniffer/scam-database/main/blacklist/address.json', kind: 'scam', big: true }
];
/* GoPlus address-security flags. sev is how much a hit matters */
const GP_FLAGS = {
  sanctioned: ['critical', 'Sanctioned'], stealing_attack: ['critical', 'Stealing attacks'], phishing_activities: ['critical', 'Phishing'], cybercrime: ['critical', 'Cybercrime'],
  money_laundering: ['critical', 'Money laundering'], financial_crime: ['critical', 'Financial crime'], blackmail_activities: ['critical', 'Blackmail'],
  darkweb_transactions: ['high', 'Darkweb transactions'], mixer: ['high', 'Mixer use'], honeypot_related_address: ['info', 'Touched honeypot tokens (spam airdrops cause this)'], blacklist_doubt: ['high', 'Blacklisted'],
  malicious_mining_activities: ['high', 'Malicious mining'], fake_kyc: ['high', 'Fake KYC'], gas_abuse: ['medium', 'Gas abuse'], fake_token: ['medium', 'Fake token creator'], fake_standard_interface: ['medium', 'Fake interface']
};
const flagCache = {};
function parseFlagList(d) {
  const m = new Map(), put = (a, c) => { if (typeof a === 'string' && /^0x[a-f0-9]{40}$/i.test(a)) m.set(a.toLowerCase(), c || ''); };
  if (Array.isArray(d)) d.forEach((x) => (typeof x === 'string' ? put(x) : x && put(x.address || x.addr, x.comment || x.name || x.category)));
  else if (d && typeof d === 'object') Object.keys(d).forEach((k) => put(k, typeof d[k] === 'string' ? d[k] : ''));
  if (!m.size) throw new Error('unexpected format');
  return m;
}
function flagList(api, L) {
  const c = flagCache[L.id];
  if (c && Date.now() - c.t < 6 * 3600e3) { if (api.log) api.log.push({ name: L.name + ' (cached)', ok: true, ms: 0 }); return c.p; }
  const p = api.jget(L.url, { name: L.name, timeout: 30000 }).then((d) => parseFlagList(typeof d === 'string' ? JSON.parse(d) : d));
  flagCache[L.id] = { t: Date.now(), p };
  p.catch(() => { delete flagCache[L.id]; });
  return p;
}
/* rk: the shared lookup used everywhere (funding trace, counterparties, token checks). Lists fill in as they arrive. */
function makeRk(fam, sanc) {
  const rk = { fam, sanc, lists: [], hit(a) {
    if (!a) return null;
    const k = key(a, fam);
    if (sanc && sanc.ofacOk && sanc.sets.some((s) => s.has(k))) return { src: 'OFAC list', kind: 'sanctioned', note: 'sanctioned' };
    if (fam === 'evm') {
      if (TORNADO.has(k)) return { src: 'Tornado Cash contract', kind: 'mixer', note: 'privacy mixer' };
      for (const L of rk.lists) if (L.ok && L.map.has(k)) return { src: L.name, kind: L.kind, note: L.map.get(k) || '' };
    }
    return null;
  } };
  if (fam === 'evm') {
    const skip = typeof navigator !== 'undefined' && navigator.connection && navigator.connection.saveData;
    FLAGLISTS.filter((L) => !(skip && L.big)).forEach((L) => rk.lists.push({ ...L, ok: null, map: null }));
  }
  return rk;
}
function loadLists(api, rk, done) {
  rk.lists.forEach((L) => flagList(api, L).then((m) => { L.ok = true; L.map = m; }).catch(() => { L.ok = false; }).finally(done));
}
async function goplusAddr(api, addr, chainId) {
  const d = await api.jget('https://api.gopluslabs.io/api/v1/address_security/' + addr + '?chain_id=' + chainId, { name: 'GoPlus address security (chain ' + chainId + ')', timeout: 10000 });
  if (!d || d.code !== 1 || !d.result) throw new Error('no result');
  const hits = [];
  Object.keys(GP_FLAGS).forEach((k) => { if (String(d.result[k]) === '1') hits.push({ k, sev: GP_FLAGS[k][0], label: GP_FLAGS[k][1] }); });
  if (Number(d.result.number_of_malicious_contracts_created) > 0) hits.push({ k: 'mal_contracts', sev: 'high', label: 'Created ' + d.result.number_of_malicious_contracts_created + ' malicious contracts' });
  return hits;
}
async function loadGoplus(api, addr) {
  const ids = [1, 56, 137, 42161, 10, 8453, 43114];
  const rs = await Promise.allSettled(ids.map((id) => goplusAddr(api, addr, id)));
  const okR = rs.filter((r) => r.status === 'fulfilled');
  if (!okR.length) throw new Error('GoPlus did not answer');
  const seen = new Set(), hits = [];
  okR.forEach((r) => r.value.forEach((h) => { if (!seen.has(h.k)) { seen.add(h.k); hits.push(h); } }));
  return { hits, chains: okR.length };
}
/* Live label APIs. Both fail soft: no answer is an unknown check, never a broken page. */
const CL_CHAIN = { evm: 'ethereum', btc: 'bitcoin' };
const PAM_CHAIN = { evm: 'ETH', btc: 'BTC', sol: 'SOL' };
async function loadCryptoLabel(api, addr, fam) {
  const chain = CL_CHAIN[fam];
  if (!chain) return { skip: true };
  const d = await api.jget('https://cryptolabel.io/api/v1/address/' + chain + '/' + encodeURIComponent(addr), { name: 'CryptoLabel', timeout: 10000, opts: { headers: { Accept: 'application/json' } } });
  const ent = (d && d.entity) || {};
  const labels = Array.isArray(d && d.labels) ? d.labels : [];
  const bits = labels.map((l) => (l && (l.type || l.name)) || '').filter(Boolean);
  return { skip: false, name: ent.name || '', category: ent.category || '', bits };
}
async function loadPublicAml(api, addr, fam) {
  const chain = PAM_CHAIN[fam];
  if (!chain) return { skip: true };
  const d = await api.jget('https://intelapi.publicaml.org/v2/enrich', { name: 'PublicAML', timeout: 12000, opts: { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ addresses: [{ wallet_address: addr, chain }] }) } });
  const e = d && Array.isArray(d.entities) ? d.entities[0] : null;
  if (!e) return { skip: false, name: '', legal: '', level: '', score: null, frozen: [] };
  const axes = e.axes || {};
  const legal = (axes.legal_status && axes.legal_status.category) || '';
  const risk = e.risk || {};
  const assets = (axes.asset_control && axes.asset_control.assets) || [];
  const frozen = assets.filter((a) => a && a.state === 'frozen').map((a) => a.token).filter(Boolean);
  return { skip: false, name: e.label || '', legal, level: String(risk.level || ''), score: Number.isFinite(Number(risk.score)) ? Number(risk.score) : null, frozen: [...new Set(frozen)] };
}
function noteLiveName(m, text) {
  text = String(text || '').replace(/\s+/g, ' ').trim();
  if (!text || looksAddr(text)) return;
  m.liveLabels = m.liveLabels || [];
  if (!m.labels.some((l) => String(l.t).toLowerCase() === text.toLowerCase())) m.labels.push({ t: text, k: 'name' });
  if (!m.liveLabels.some((t) => t.toLowerCase() === text.toLowerCase())) m.liveLabels.push(text);
}
function paintLiveLabels(m) {
  const box = document.querySelector('#out .pills');
  if (!box || !m.liveLabels) return;
  const have = new Set([...box.querySelectorAll('.pill')].map((p) => p.textContent));
  m.liveLabels.forEach((t) => {
    if (have.has(t)) return;
    const s = document.createElement('span');
    s.className = 'pill' + (RE_SCAM.test(t) || /sanction|mixer|tornado/i.test(t) ? ' bad' : '');
    s.textContent = t;
    box.appendChild(s);
  });
}
/* deeper history for behaviour analysis: up to 4 pages of native transactions */
async function deepRows(api, ck, addr, pages = 4) {
  const me = addr.toLowerCase(); let params = null; const items = [];
  for (let p = 0; p < pages; p++) {
    const d = await api.bs(ck, '/addresses/' + addr + '/transactions' + (params ? '?' + new URLSearchParams(params) : ''), 'history page ' + (p + 1));
    items.push(...(d.items || []));
    if (!d.next_page_params) return { rows: mapRows(items, me), complete: true };
    params = d.next_page_params;
  }
  return { rows: mapRows(items, me), complete: false };
}
function mapRows(items, me) {
  return items.map((i) => {
    const f = ((i.from && i.from.hash) || '').toLowerCase(), t = ((i.to && i.to.hash) || (i.created_contract && i.created_contract.hash) || '').toLowerCase();
    const out = f === me, inn = t === me, dir = out && inn ? 'self' : out ? 'out' : 'in';
    return { ts: i.timestamp ? Date.parse(i.timestamp) : null, dir, cp: dir === 'out' ? t : f, val: units(i.value || '0', 18), ok: i.status === 'ok' ? true : i.status === 'error' ? false : null, method: i.method || '' };
  });
}
/* behaviour: patterns only, never proof */
function forensics(m, rows, rk, cls) {
  cls = cls || {};
  const F = [], M = { n: rows.length }, price = Number.isFinite(m.price) ? m.price : 0;
  const ts = rows.map((r) => r.ts).filter(Boolean).sort((a, b) => a - b);
  M.spanDays = ts.length > 1 ? (ts[ts.length - 1] - ts[0]) / 864e5 : 0;
  let inV = 0, outV = 0, fails = 0; const outs = [], cps = new Map();
  rows.forEach((r) => {
    if (r.dir === 'in') inV += r.val || 0; else if (r.dir === 'out') { outV += r.val || 0; outs.push(r.cp); }
    if (r.ok === false) fails++;
    if (r.cp) { const e = cps.get(r.cp) || { a: r.cp, n: 0, v: 0, o: 0 }; e.n++; e.v += r.val || 0; if (r.dir === 'out') e.o++; cps.set(r.cp, e); }
  });
  Object.assign(M, { inV, outV, uniqOut: new Set(outs).size, fails, usdIn: inV * price, usdOut: outV * price });
  M.ratio = Math.max(inV, outV) > 0 ? Math.min(inV, outV) / Math.max(inV, outV) : 0;
  M.retention = inV > 0 ? (Number.isFinite(m.bal) ? m.bal : 0) / inV : null;
  const anon = !m.isContract && !m.labels.some((l) => l.k === 'name' || l.k === 'ens');
  /* 1. counterparties that sit on a flagged list.
     Sanctions and mixers always count. A community-list hit on a busy service (exchange, bridge, relayer) is only a note. */
  const flagged = [], svcFlagged = [], needCls = [];
  cps.forEach((e) => {
    const h = rk.hit(e.a); if (!h) return;
    if (h.kind === 'sanctioned' || h.kind === 'mixer') { flagged.push({ ...e, h }); return; }
    const c = cls[e.a];
    if (c === undefined) { needCls.push(e.a); return; }
    if (c && ['bridge', 'hub', 'cex', 'defi'].includes(c.type)) svcFlagged.push({ ...e, h, c }); else flagged.push({ ...e, h });
  });
  M.flagged = flagged; M.svcFlagged = svcFlagged; M.needCls = needCls; M.pendingCls = needCls.length > 0;
  const sevOf = (h, e) => (e.o > 0 ? 'high' : h.kind === 'sanctioned' ? 'medium' : 'info');
  if (flagged.length) {
    const top = flagged.sort((a, b) => b.v - a.v)[0];
    F.push({ id: 'flagcp', group: 'exposure', sev: sevOf(top.h, top), title: flagged.length + ' flagged counterpart' + (flagged.length > 1 ? 'ies' : 'y') + (top.o > 0 ? '' : ' (incoming only)'), detail: flagged.slice(0, 3).map((x) => short(x.a, 6, 4) + ' (' + x.h.src + ')').join(', ') + (top.o > 0 ? '' : '. Incoming only, so you did nothing. Spam and address poisoning look like this.') });
  }
  if (svcFlagged.length) F.push({ id: 'svcflag', group: 'exposure', sev: 'info', title: 'Used a busy service that is on a community list', detail: svcFlagged.slice(0, 3).map((x) => short(x.a, 6, 4) + ' (' + (x.c.label || CAT[x.c.type]) + ', listed by ' + x.h.src + ')').join(', ') + '. Large services touch many addresses, so a list hit alone says little about you. No penalty.' });
  /* 2. large pass-through: money arrives and leaves, almost nothing stays */
  const big = price ? Math.min(inV, outV) * price : (Math.min(inV, outV) >= 100 ? 1e6 : 0);
  if (anon && M.ratio >= 0.9 && M.retention !== null && M.retention < 0.05 && M.uniqOut >= 3 && big >= 25000) {
    F.push({ id: 'passthrough', group: 'behaviour', sev: big >= 1e6 ? 'high' : 'medium', title: 'Large pass-through volume', detail: (price ? usd(big) : nf(Math.min(inV, outV), 0) + ' ' + m.sym) + ' moved through in this sample and almost nothing stayed. Common for laundering hops, but also for services and bots.' });
  }
  /* 3. fan-out to many unique recipients */
  if (anon && outs.length >= 25 && M.uniqOut / outs.length >= 0.8) F.push({ id: 'fanout', group: 'behaviour', sev: 'medium', title: 'Sends to many unique addresses', detail: M.uniqOut + ' different recipients in ' + outs.length + ' outgoing transfers. Seen in airdrops and in dispersal after thefts.' });
  /* 4. burst: most activity inside two days */
  if (ts.length >= 20) {
    let best = 0, j = 0;
    for (let i = 0; i < ts.length; i++) { while (ts[i] - ts[j] > 172800000) j++; best = Math.max(best, i - j + 1); }
    M.burst = best / ts.length;
    if (M.burst >= 0.7 && M.spanDays > 7) F.push({ id: 'burst', group: 'behaviour', sev: 'low', title: 'Burst activity', detail: Math.round(M.burst * 100) + '% of the sampled transactions happened within 48 hours.' });
  }
  /* 5. failures */
  if (rows.length >= 10 && fails / rows.length > 0.4) F.push({ id: 'fails', group: 'behaviour', sev: 'low', title: 'Many failed transactions', detail: Math.round(fails / rows.length * 100) + '% of the sample failed.' });
  M.topCps = [...cps.values()].sort((a, b) => b.v - a.v || b.n - a.n).slice(0, 5);
  return { findings: F, metrics: M };
}

