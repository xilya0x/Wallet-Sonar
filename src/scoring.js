'use strict';
/* ---------- analysis: one function turns everything known so far into checks, findings, groups and a score ---------- */
const SEV = { critical: 80, high: 35, medium: 15, low: 5, info: 0 };
const GROUPS = [['sanctions', 'Sanctions'], ['knownbad', 'Known bad'], ['behaviour', 'Behaviour'], ['exposure', 'Exposure'], ['origin', 'Origin']];
function analyze(m, sanc) {
  const rk = S.ctx.rk, x = m.x || {}, ev = { have: 0 }, C = [], F = [];
  let originHidden = false;
  const chk = (group, name, status, detail, w, sev) => { C.push({ group, name, status, detail, sev }); if (w && (status === 'pass' || status === 'fail' || status === 'warn')) ev.have += w; };
  const find = (group, sev, title, detail) => F.push({ group, sev, title, detail });
  const evm = m.fam === 'evm';
  /* A wallet with tens of thousands of transactions is infrastructure (exchange, relayer, solver, market maker).
     Lists and association heuristics hit these because many users touched them. That is not evidence about the address itself. */
  const hubSubj = evm && Number.isFinite(m.txCount) && m.txCount >= HUB_TX;
  const HUB_NOTE = 'This is a busy service address (' + nf(m.txCount, 0) + ' transactions). Community lists and association-based flags often include such addresses because many users touched them, so this is shown as a note, not as proof.';
  const ASSOC = { money_laundering: 1, financial_crime: 1, cybercrime: 1, darkweb_transactions: 1, mixer: 1, blacklist_doubt: 1, malicious_mining_activities: 1, fake_kyc: 1 };
  if (hubSubj) find('knownbad', 'info', 'Busy service address', nf(m.txCount, 0) + ' transactions. Heuristic flags carry less weight here.');
  /* sanctions */
  if (evm) {
    if (sanc.oracle === undefined) chk('sanctions', 'Chainalysis sanctions oracle', 'unknown', 'The oracle could not be reached.', 1);
    else if (sanc.oracle) { chk('sanctions', 'Chainalysis sanctions oracle', 'fail', 'Flagged by the on-chain oracle.', 1, 'critical'); find('sanctions', 'critical', 'Flagged by the Chainalysis sanctions oracle', ''); }
    else chk('sanctions', 'Chainalysis sanctions oracle', 'pass', 'Not flagged by the on-chain oracle.', 1);
  }
  if (sanc.ofacHit) { chk('sanctions', 'OFAC digital currency list', 'fail', 'The address appears on the list.', 1, 'critical'); find('sanctions', 'critical', 'On the OFAC sanctions list', ''); }
  else if (!sanc.ofacOk) chk('sanctions', 'OFAC digital currency list', 'unknown', 'The community mirror of the list could not be fully loaded.', 1);
  else chk('sanctions', 'OFAC digital currency list', 'pass', 'Not on the list.', 1);
  /* known bad */
  if (evm) {
    if (!m.exists) chk('knownbad', 'Public labels (Blockscout)', 'unknown', 'No record to read labels from.', 1);
    else if (m.sig.scam && hubSubj && !(m.sig.scamTags && m.sig.scamTags.length)) {
      /* Only the bare is_scam / reputation flag, no scam tag, on a busy service address: unconfirmed, shown as a note. */
      chk('knownbad', 'Public labels (Blockscout)', 'warn', 'Carries Blockscout\'s generic scam flag, but has no scam tag and is a busy service address. Unconfirmed.', 1, 'low');
      find('knownbad', 'low', 'Blockscout scam flag (unconfirmed, busy service address)', HUB_NOTE);
    }
    else if (m.sig.scam) { chk('knownbad', 'Public labels (Blockscout)', 'fail', m.sig.scamTags.join(', ') || 'Flagged as a scam.', 1, 'critical'); find('knownbad', 'critical', 'Labelled as scam or exploit', m.sig.scamTags.join(', ')); }
    else chk('knownbad', 'Public labels (Blockscout)', 'pass', 'No scam label.', 1);
    rk.lists.forEach((L) => {
      if (L.ok === null) chk('knownbad', L.name, 'unknown', 'Loading…', 0);
      else if (!L.ok) chk('knownbad', L.name, 'unknown', 'The list could not be loaded.', 1);
      else if (L.map.has(m.addr.toLowerCase())) {
        if (hubSubj) { chk('knownbad', L.name, 'warn', 'Listed, but see the note on busy service addresses.', 1, 'low'); find('knownbad', 'low', 'Listed on ' + L.name + ' (busy service address)', HUB_NOTE); }
        else { chk('knownbad', L.name, 'fail', 'Listed. ' + (L.map.get(m.addr.toLowerCase()) || ''), 1, 'critical'); find('knownbad', 'critical', 'Listed on ' + L.name, L.map.get(m.addr.toLowerCase()) || ''); }
      }
      else chk('knownbad', L.name, 'pass', 'Not listed.', 1);
    });
    if (TORNADO.has(m.addr.toLowerCase())) { find('knownbad', 'high', 'This is a mixer contract', 'Tornado Cash'); chk('knownbad', 'Known mixer contract', 'fail', 'Tornado Cash.', 0, 'high'); }
    const g = x.gp;
    if (g === undefined) chk('knownbad', 'GoPlus address security', 'unknown', 'Checking…', 0);
    else if (g === null) chk('knownbad', 'GoPlus address security', 'unknown', 'GoPlus did not answer.', 2);
    else if (g.hits.length) {
      const soften = (h) => (hubSubj && ASSOC[h.k || ''] ? { ...h, sev: 'low', label: h.label + ' (busy service address)' } : h);
      const hits = g.hits.map(soften);
      const real = hits.filter((h) => h.sev !== 'info'), notes = hits.filter((h) => h.sev === 'info');
      if (real.length) { const top = real.sort((a, b) => SEV[b.sev] - SEV[a.sev])[0]; chk('knownbad', 'GoPlus address security', 'fail', real.map((h) => h.label).join(', '), 2, top.sev); real.forEach((h) => find('knownbad', h.sev, 'GoPlus: ' + h.label, '')); }
      else chk('knownbad', 'GoPlus address security', 'pass', 'No malicious flags (' + g.chains + ' chain' + (g.chains > 1 ? 's' : '') + ' checked).', 2);
      notes.forEach((h) => find('knownbad', 'info', 'GoPlus note: ' + h.label, 'Receiving spam tokens can set this flag. It says nothing about what you did, so there is no penalty.'));
    }
    else chk('knownbad', 'GoPlus address security', 'pass', 'No malicious flags (' + g.chains + ' chain' + (g.chains > 1 ? 's' : '') + ' checked).', 2);
  } else if (m.fam !== 'btc' && m.fam !== 'sol') chk('knownbad', 'Public labels', 'na', 'No keyless label or scam-list source exists for ' + m.chain + '.', 0);
  const cl = x.cl;
  if (CL_CHAIN[m.fam]) {
    if (cl === undefined) chk('knownbad', 'CryptoLabel', 'unknown', 'Checking…', 0);
    else if (cl === null) chk('knownbad', 'CryptoLabel', 'unknown', 'CryptoLabel did not answer.', 1);
    else if (!cl.skip) {
      const blob = [cl.name, cl.category].concat(cl.bits || []).join(' ');
      const bad = /scam|phish|mixer|sanction|stolen|hack/i.test(blob);
      if (cl.name) noteLiveName(m, cl.name + (cl.category ? ' · ' + cl.category : ''));
      if (bad) { chk('knownbad', 'CryptoLabel', 'fail', blob, 1, 'high'); find('knownbad', 'high', 'CryptoLabel: ' + (cl.name || cl.category || 'flagged'), (cl.bits || []).join(', ')); }
      else if (cl.name) chk('knownbad', 'CryptoLabel', 'pass', cl.name + (cl.category ? ' (' + cl.category + ')' : '') + '.', 1);
      else chk('knownbad', 'CryptoLabel', 'pass', 'No entity label.', 1);
    }
  }
  const pam = x.pam;
  if (PAM_CHAIN[m.fam]) {
    if (pam === undefined) chk('knownbad', 'PublicAML', 'unknown', 'Checking…', 0);
    else if (pam === null) chk('knownbad', 'PublicAML', 'unknown', 'PublicAML did not answer.', 1);
    else if (!pam.skip) {
      if (pam.name) noteLiveName(m, pam.name);
      const sanctioned = /sanction/i.test(pam.legal) || /sanction|lazarus|tornado|mixer/i.test(pam.name);
      const lvl = String(pam.level || '').toUpperCase();
      if (sanctioned) { chk('knownbad', 'PublicAML', 'fail', (pam.name || 'Sanctioned') + (pam.legal ? ' · ' + pam.legal : ''), 1, 'critical'); find('knownbad', 'critical', 'PublicAML: ' + (pam.name || 'sanctioned address'), pam.legal || ''); }
      else if (lvl === 'CRITICAL' || lvl === 'HIGH') { chk('knownbad', 'PublicAML', 'warn', (pam.name ? pam.name + ' · ' : '') + 'risk ' + lvl + (pam.score != null ? ' (' + pam.score + ')' : ''), 1, 'medium'); find('knownbad', 'medium', 'PublicAML risk ' + lvl, pam.name || ''); }
      else chk('knownbad', 'PublicAML', 'pass', (pam.name ? pam.name + '. ' : '') + (lvl ? 'Risk ' + lvl : 'No sanction flag') + (pam.score != null ? ' · score ' + pam.score : '') + '.', 1);
      if (pam.frozen && pam.frozen.length) find('knownbad', 'info', 'Issuer freeze on this address', pam.frozen.join(', ') + '. A stablecoin issuer froze funds here. That is a compliance flag, not by itself proof of what the wallet did.');
    }
  }
  /* behaviour and exposure from the deeper sample (falls back to the first page) */
  const rows = x.deep ? x.deep.rows : m.txs.map((t) => ({ ts: t.ts, dir: t.dir, cp: (t.cp || '').toLowerCase(), val: t.val, ok: t.ok }));
  const fx = (m.fam === 'evm' || rows.length) ? forensics(m, rows, rk, x.cpClass) : { findings: [], metrics: { n: 0 } };
  m.metrics = fx.metrics;
  const deepOk = evm ? !!x.deep : true;
  if (!deepOk) { chk('behaviour', 'Behaviour patterns', 'unknown', 'Reading deeper history…', 0); chk('exposure', 'Flagged counterparties', 'unknown', 'Reading deeper history…', 0); }
  else {
    const bf = fx.findings.filter((f) => f.group === 'behaviour'), ef0 = fx.findings.filter((f) => f.group === 'exposure'), ef = ef0.filter((f) => f.sev !== 'info');
    const thin = fx.metrics.n < 5;
    chk('behaviour', 'Behaviour patterns', bf.length ? 'warn' : 'pass', bf.length ? bf.map((f) => f.title).join(', ') : (thin ? 'Too little activity to show any pattern.' : 'No suspicious pattern in ' + fx.metrics.n + ' transactions' + (x.deep && !x.deep.complete ? ' (latest only)' : '') + '.'), thin ? 0 : 1, bf[0] && bf[0].sev);
    if (fx.metrics.pendingCls && !ef.length) chk('exposure', 'Flagged counterparties', 'unknown', 'Checking whether listed counterparties are services…', 0);
    else chk('exposure', 'Flagged counterparties', ef.length ? 'fail' : (rk.sanc.ofacOk || rk.lists.some((l) => l.ok) ? 'pass' : 'unknown'), ef.length ? ef[0].detail : ef0.length ? ef0[0].title + '. No penalty.' : 'None of the ' + (fx.metrics.topCps ? 'recent' : '') + ' counterparties are on a flagged list.', 1, ef[0] && ef[0].sev);
    fx.findings.forEach((f) => F.push(f));
  }
  if (evm && x.gpCps && x.gpCps.length) {
    /* one finding per address; severity depends on direction: sending money there is serious, receiving unsolicited transfers is usually address poisoning or spam */
    let sent = false;
    x.gpCps.forEach((c) => {
      const top = c.hits.filter((h) => SEV[h.sev] >= SEV.high); if (!top.length) return;
      const cp = ((x.cps && x.cps.items) || []).find((i) => i.a.toLowerCase() === c.a.toLowerCase()) || {};
      const out = (cp.out || 0) > 0; if (out) sent = true;
      find('exposure', out ? 'high' : 'info', out ? 'You sent funds to a flagged address' : 'Received from a flagged address', short(c.a, 6, 4) + ': ' + top.map((h) => h.label).join(', ') + (out ? '' : '. Incoming only. This is typical of address poisoning or spam, so nothing was done by you. Never copy addresses from your history.'));
    });
    if (x.gpCps.some((c) => c.hits.some((h) => SEV[h.sev] >= SEV.high))) C.push({ group: 'exposure', name: 'Top counterparties (GoPlus)', status: sent ? 'fail' : 'pass', detail: sent ? 'Funds were sent to a flagged address.' : 'A flagged address sent you something. Incoming only, no penalty.', sev: sent ? 'high' : 'info' });
  }
  /* origin */
  if (evm || m.fam === 'sol') {
    const f = x.funding;
    if (!f) chk('origin', 'Funding origin', 'unknown', 'Tracing…', 0);
    else if (f.status === 'unavailable') chk('origin', 'Funding origin', 'unknown', f.reason || 'The trace could not run.', 1);
    else {
      const hops = f.hops.slice(1), bad = hops.find((h) => h.entity && ['sanctioned', 'scam'].includes(h.entity.type)), mix = hops.find((h) => h.entity && h.entity.type === 'mixer'), soft = hops.find((h) => h.entity && h.entity.softFlag);
      const onCk = (h) => (h.ck && h.ck !== m.ck && EVM[h.ck] ? ' on ' + EVM[h.ck].name : '');
      const hidden = ['hub', 'deep', 'bridge-unresolved', 'bridge-chain', 'bridge-far'].includes(f.stop);
      const last = f.hops[f.hops.length - 1];
      const via = hops.filter((h) => h.bridge && h.bridge.found).map((h) => h.bridge.name + ' from ' + h.bridge.srcName);
      if (bad) { chk('origin', 'Funding origin', 'fail', 'A flagged address is in the funding chain.', 1, 'high'); find('origin', 'high', 'Funded through a flagged address', short(bad.addr, 8, 6) + onCk(bad) + (bad.entity.flag ? ' · listed by ' + bad.entity.flag.src + (bad.entity.flag.note && bad.entity.flag.note !== 'sanctioned' ? ' (' + bad.entity.flag.note + ')' : '') : bad.entity.label ? ' (' + bad.entity.label + ')' : ' · flagged by a public label') + '. Hop ' + bad.depth + ' in the funding chain.'); }
      else if (mix) { chk('origin', 'Funding origin', 'fail', 'A mixer is in the funding chain.', 1, 'high'); find('origin', 'high', 'Funded through a mixer', short(mix.addr, 8, 6) + onCk(mix)); }
      else if (hidden) { originHidden = true; chk('origin', 'Funding origin', 'unknown', 'The trail ends at ' + (last.entity.label || (last.entity.type === 'hub' ? 'a high-volume service' : 'a bridge')) + ' (' + short(last.addr, 6, 4) + '). What is behind it could not be identified, so this is not counted as clean.', 0); }
      else chk('origin', 'Funding origin', 'pass', hops.length ? 'Traced ' + hops.length + ' hop' + (hops.length > 1 ? 's' : '') + (via.length ? ' across ' + via.join(', ') : '') + '. Nothing flagged.' : 'No earlier incoming transfers found.', 1);
      if (!bad && soft) find('origin', 'info', 'Funding passed through a busy service on a community list', short(soft.addr, 8, 6) + ' (' + (soft.entity.label || CAT[soft.entity.type] || 'service') + ') is listed by ' + soft.entity.softFlag.src + ' but has ' + (Number.isFinite(soft.entity.txCount) ? nf(soft.entity.txCount, 0) + ' transactions' : 'very high volume') + '. That is how exchanges, relayers and solvers look, so it is a note and carries no penalty.');
    }
  }
  /* contract and misc */
  if (evm && m.isContract) { if (!m.verified) find('knownbad', 'medium', 'Unverified contract', 'Source code is not published.'); chk('knownbad', 'Contract source', m.verified ? 'pass' : 'warn', m.verified ? 'Source code is verified.' : 'Source code is not verified.', 0, m.verified ? undefined : 'medium'); }
  if (evm && m.sig.spamTokens >= 3) find('behaviour', 'low', 'Many spam tokens', m.sig.spamTokens + ' look like airdrop spam. Common for any wallet.');
  /* approvals are shown on their own and kept out of the score */
  if (evm) {
    const ap = x.approvals;
    if (!ap) C.push({ group: 'approvals', name: 'Approval risk', status: 'unknown', detail: 'Reading approvals…' });
    else if (ap.status === 'unavailable') C.push({ group: 'approvals', name: 'Approval risk', status: 'unknown', detail: ap.reason });
    else C.push({ group: 'approvals', name: 'Approval risk', status: ap.summary.level === 'High' ? 'fail' : ap.summary.level === 'Medium' ? 'warn' : 'pass', detail: ap.summary.total ? ap.summary.total + ' active, ' + ap.summary.unlimited + ' unlimited, ' + ap.summary.high + ' high.' : 'No active approvals.' });
  }
  /* behaviour for non-EVM: only a thin sample exists */
  if (!evm) chk('behaviour', 'Behaviour patterns', rows.length >= 10 ? 'pass' : 'unknown', rows.length >= 10 ? 'Nothing unusual in ' + rows.length + ' recent transactions.' : 'Too little data.', rows.length >= 10 ? 1 : 0);
  /* infrastructure addresses touch millions of people: pattern and exposure findings cannot be pinned on them */
  if (hubSubj) F.forEach((f) => { if (['exposure', 'behaviour', 'origin'].includes(f.group) && SEV[f.sev] > SEV.low) { f.detail = (f.detail ? f.detail + ' ' : '') + 'Weighted down: busy service address.'; f.sev = 'low'; } });
  /* ---- score ---- */
  const conf = ev.have, confLabel = conf >= 8 ? 'High' : conf >= 5 ? 'Medium' : 'Low';
  const worst = F.reduce((a, f) => Math.max(a, SEV[f.sev]), 0);
  let score = 100 - F.reduce((a, f) => a + SEV[f.sev], 0);
  const sanctioned = F.some((f) => f.group === 'sanctions');
  if (m.txCount === 0 && !F.length) score = null;
  else {
    if (m.sig.named) score += 3; if (m.metrics && m.metrics.spanDays > 730) score += 3;
    let cap = 100;
    if (worst >= SEV.critical) cap = 10; else if (worst >= SEV.high) cap = 45; else if (worst >= SEV.medium) cap = 72;
    if (!sanc.ofacOk || (evm && sanc.oracle === undefined)) cap = Math.min(cap, 60);
    if (confLabel === 'Low') cap = Math.min(cap, 60); else if (confLabel === 'Medium') cap = Math.min(cap, 85);
    score = Math.max(0, Math.min(cap, score));
    if (sanctioned) score = 0;
  }
  let level, verdict;
  if (score === null) { level = 'mute'; verdict = 'No activity'; }
  else if (sanctioned) { level = 'bad'; verdict = 'Sanctioned'; }
  else if (worst >= SEV.critical) { level = 'bad'; verdict = 'Critical risk'; }
  else if (worst >= SEV.high) { level = 'bad'; verdict = 'High risk'; }
  else if (worst >= SEV.medium) { level = 'warn'; verdict = 'Elevated'; }
  else if (confLabel === 'Low' || !sanc.ofacOk || (evm && sanc.oracle === undefined)) { level = 'mute'; verdict = 'Unverified'; }
  else if (score >= 90 && confLabel === 'High' && !originHidden) { level = 'good'; verdict = 'Clean'; }
  else { level = 'good'; verdict = 'Low risk'; }
  /* per-group bars: 100 minus that group's findings, empty when nothing answered */
  const groups = GROUPS.filter(([g]) => g !== 'origin' || evm).map(([g, label]) => {
    const cs = C.filter((c) => c.group === g), answered = cs.some((c) => ['pass', 'fail', 'warn'].includes(c.status)), pen = F.filter((f) => f.group === g).reduce((a, f) => a + SEV[f.sev], 0);
    return { id: g, label, value: answered || pen ? Math.max(0, 100 - pen) : null, bad: pen >= SEV.high };
  });
  const usdVal = Number.isFinite(m.bal) && Number.isFinite(m.price) ? m.bal * m.price : NaN;
  const times = m.txs.map((t) => t.ts).filter(Boolean);
  const pending = evm ? (!x.funding || !x.deep || x.gp === undefined || rk.lists.some((l) => l.ok === null) || !!(m.metrics && m.metrics.pendingCls)) : false;
  return { sc: { score, level, verdict, conf, confLabel, findings: F.sort((a, b) => SEV[b.sev] - SEV[a.sev]), groups, pending }, checks: C, usdVal, tokenUsd: m.tokens.reduce((a, t) => a + (!t.spam && t.usd > 0 ? t.usd : 0), 0), times };
}

/* ================= trader tracker: perpetual venues + DEX footprint =================
   Every venue is an adapter that returns the same shape, so a new venue is one function.
   venue = { id, name, net, status: 'ok'|'empty'|'error', err, account, positions[], closes[], fills[], curve[], note }
   position = { venue, market, side, sizeUsd, entry, mark, pnl, lev, liq, margin, approx }
   close    = { venue, ts, market, side, pnl, sizeUsd }
   fill     = { venue, ts, market, side, act: 'open'|'close', px, sizeUsd, pnl, fee, hash }
*/
const num = (v) => { const n = typeof v === 'string' ? parseFloat(v) : Number(v); return Number.isFinite(n) ? n : NaN; };
const usd30 = (v) => { try { const b = BigInt(v); const n = Number(b < 0n ? -b : b); const x = n > 1e20 ? n / 1e30 : n; return b < 0n ? -x : x; } catch { return num(v); } };
const HL_URL = 'https://api.hyperliquid.xyz/info';
const post = (api, url, body, name) => api.jget(url, { name, opts: { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } });

async function vHyperliquid(api, addr, light) {
  const P = (b, n) => post(api, HL_URL, b, 'Hyperliquid ' + n);
  const [st, fl, pf, sp] = await Promise.allSettled([P({ type: 'clearinghouseState', user: addr }, 'state'), light ? Promise.resolve([]) : P({ type: 'userFills', user: addr }, 'fills'), light ? Promise.resolve([]) : P({ type: 'portfolio', user: addr }, 'portfolio'), light ? Promise.resolve(null) : P({ type: 'spotClearinghouseState', user: addr }, 'spot balances')]);
  if (st.status !== 'fulfilled') throw st.reason;
  const s = st.value || {}, ms = s.marginSummary || {};
  const positions = (s.assetPositions || []).map((a) => a.position).filter(Boolean).map((p) => {
    const sz = num(p.szi), val = num(p.positionValue);
    return { venue: 'Hyperliquid', market: p.coin, side: sz >= 0 ? 'long' : 'short', sizeUsd: Math.abs(val), entry: num(p.entryPx), mark: Math.abs(sz) ? Math.abs(val) / Math.abs(sz) : NaN, pnl: num(p.unrealizedPnl), lev: p.leverage ? num(p.leverage.value) : NaN, liq: num(p.liquidationPx), margin: num(p.marginUsed) };
  });
  const fills = (fl.status === 'fulfilled' && Array.isArray(fl.value) ? fl.value : []).filter((f) => /Long|Short/.test(f.dir || '')).map((f) => {
    const m = /(Long|Short)/.exec(f.dir), px = num(f.px), sz = num(f.sz);
    return { venue: 'Hyperliquid', ts: f.time, market: f.coin, side: m[1].toLowerCase(), act: /^Open/.test(f.dir) ? 'open' : 'close', px, sizeUsd: px * sz, pnl: num(f.closedPnl), fee: num(f.fee), hash: f.hash };
  }).sort((a, b) => b.ts - a.ts);
  const closes = fills.filter((f) => f.act === 'close').map((f) => ({ venue: 'Hyperliquid', ts: f.ts, market: f.market, side: f.side, pnl: f.pnl - (f.fee || 0), sizeUsd: f.sizeUsd }));
  let curve = [];
  if (pf.status === 'fulfilled' && Array.isArray(pf.value)) {
    const all = pf.value.find((x) => x[0] === 'perpAllTime') || pf.value.find((x) => x[0] === 'allTime');
    if (all && all[1] && Array.isArray(all[1].pnlHistory)) curve = all[1].pnlHistory.map((r) => [r[0], num(r[1])]);
  }
  const spotUsd = sp.status === 'fulfilled' && sp.value && Array.isArray(sp.value.balances) ? sp.value.balances.filter((b) => b.coin === 'USDC').reduce((a, b) => a + num(b.total), 0) : 0;
  const equity = num(ms.accountValue);
  const has = positions.length || fills.length || equity > 0 || spotUsd > 0;
  return { id: 'hl', name: 'Hyperliquid', net: 'Hyperliquid L1', status: has ? 'ok' : 'empty', account: { equity, margin: num(ms.totalMarginUsed), notional: num(ms.totalNtlPos), withdrawable: num(s.withdrawable), spot: spotUsd }, positions, closes, fills: fills.slice(0, 200), curve, note: fills.length >= 2000 ? 'Latest 2000 fills.' : '' };
}

const DYDX = 'https://indexer.dydx.trade/v4';
async function vDydx(api, addr, light) {
  const g = (p, n) => api.jget(DYDX + p, { name: 'dYdX ' + n });
  const [ad, mk, cl, fl] = await Promise.allSettled([g('/addresses/' + addr, 'account'), light ? Promise.resolve(null) : g('/perpetualMarkets', 'markets'), light ? Promise.resolve(null) : g('/perpetualPositions?address=' + addr + '&subaccountNumber=0&status=CLOSED&limit=100', 'closed positions'), light ? Promise.resolve(null) : g('/fills?address=' + addr + '&subaccountNumber=0&limit=100&marketType=PERPETUAL', 'fills')]);
  if (ad.status !== 'fulfilled') { if (ad.reason.status === 404) return { id: 'dydx', name: 'dYdX v4', net: 'dYdX Chain', status: 'empty', account: {}, positions: [], closes: [], fills: [], curve: [] }; throw ad.reason; }
  const subs = ad.value.subaccounts || [], oracle = {};
  if (mk.status === 'fulfilled' && mk.value && mk.value.markets) Object.keys(mk.value.markets).forEach((k) => { oracle[k] = num(mk.value.markets[k].oraclePrice); });
  const equity = subs.reduce((a, s) => a + num(s.equity), 0);
  const positions = [];
  subs.forEach((s) => Object.values(s.openPerpetualPositions || {}).forEach((p) => {
    const sz = Math.abs(num(p.size)), mark = oracle[p.market] || NaN, entry = num(p.entryPrice), side = String(p.side).toLowerCase();
    const notional = Number.isFinite(mark) ? sz * mark : sz * entry;
    positions.push({ venue: 'dYdX v4', market: String(p.market).replace('-USD', ''), side, sizeUsd: notional, entry, mark, pnl: num(p.unrealizedPnl), lev: equity > 0 ? notional / equity : NaN, liq: NaN, margin: NaN });
  }));
  const closes = (cl.status === 'fulfilled' && cl.value && cl.value.positions ? cl.value.positions : []).map((p) => ({ venue: 'dYdX v4', ts: Date.parse(p.closedAt || p.createdAt || p.closed_at || p.created_at), market: String(p.market).replace('-USD', ''), side: String(p.side).toLowerCase(), pnl: num(p.realizedPnl), sizeUsd: num(p.maxSize) * num(p.entryPrice) })).filter((c) => Number.isFinite(c.pnl));
  const fills = (fl.status === 'fulfilled' && fl.value && fl.value.fills ? fl.value.fills : []).map((f) => ({ venue: 'dYdX v4', ts: Date.parse(f.createdAt || f.created_at), market: String(f.market).replace('-USD', ''), side: f.side === 'BUY' ? 'buy' : 'sell', act: '', px: num(f.price), sizeUsd: num(f.price) * num(f.size), pnl: NaN, fee: num(f.fee), hash: f.id }));
  return { id: 'dydx', name: 'dYdX v4', net: 'dYdX Chain', status: positions.length || closes.length || equity > 0 ? 'ok' : 'empty', account: { equity, free: subs.reduce((a, s) => a + num(s.freeCollateral), 0) }, positions, closes, fills, curve: [], note: 'Latest 100 closed positions and fills. Liquidation prices are not provided by the public indexer.' };
}

/* GMX v2 */
const GMXN = {
  arb: { name: 'GMX v2 Arbitrum', net: 'Arbitrum', gql: 'https://gmx.squids.live/gmx-synthetics-arbitrum:prod/api/graphql', rest: ['https://arbitrum.gmxapi.io/v1', 'https://arbitrum.gmxapi.ai/v1'], oracle: ['https://arbitrum-api.gmxinfra.io', 'https://arbitrum-api.gmxinfra2.io'] },
  avax: { name: 'GMX v2 Avalanche', net: 'Avalanche', gql: 'https://gmx.squids.live/gmx-synthetics-avalanche:prod/api/graphql', rest: ['https://avalanche.gmxapi.io/v1', 'https://avalanche.gmxapi.ai/v1'], oracle: ['https://avalanche-api.gmxinfra.io', 'https://avalanche-api.gmxinfra2.io'] }
};
/* GMX publishes peer hosts. Try each in turn: 402, 429 and server errors move on to the next one, a 400 or 404 is a real answer. */
async function firstHost(api, hosts, path, name) {
  let last;
  for (const h of hosts) {
    try { return await api.jget(h + path, { name: name + ' @ ' + new URL(h).host }); } catch (e) { last = e; if (e.status === 400 || e.status === 404) throw e; }
  }
  throw last;
}
const whyFailed = (e) => (!e ? '' : e.status === 402 ? 'HTTP 402, the host now asks for payment or a key' : e.status === 429 ? 'rate limited (HTTP 429)' : e.status === 403 ? 'blocked (HTTP 403)' : e.message || 'failed');
const gmxMaps = {};
async function gmxMarketNames(api, n) {
  if (gmxMaps[n]) return gmxMaps[n];
  const C = GMXN[n];
  gmxMaps[n] = (async () => {
    const [m, t] = await Promise.all([firstHost(api, C.oracle, '/markets', C.name + ' markets'), firstHost(api, C.oracle, '/tokens', C.name + ' tokens')]);
    const sym = {}; (t.tokens || t || []).forEach((x) => { if (x.address) sym[x.address.toLowerCase()] = x.symbol; });
    const out = {}; (m.markets || m || []).forEach((x) => { out[(x.marketToken || '').toLowerCase()] = (sym[(x.indexToken || '').toLowerCase()] || 'SWAP').replace(/^W(ETH|BTC|AVAX)$/, '$1').replace('BTC.b', 'BTC'); });
    return out;
  })();
  gmxMaps[n].catch(() => { delete gmxMaps[n]; });
  return gmxMaps[n];
}
function gmxPos(p, names, v) {
  const sz = usd30(p.sizeInUsd ?? p.sizeUsd ?? p.size);
  if (!Number.isFinite(sz)) return null;
  const col = usd30(p.collateralUsd ?? p.collateralAmountUsd ?? p.collateral);
  return { venue: v, market: names[(p.market || p.marketAddress || '').toLowerCase()] || short(p.market || '', 6, 4), side: (p.isLong ?? p.is_long) === false ? 'short' : 'long', sizeUsd: sz, entry: usd30(p.entryPrice ?? p.avgEntryPrice), mark: NaN, pnl: usd30(p.unrealizedPnl ?? p.pnl), lev: Number.isFinite(col) && col > 0 ? sz / col : num(p.leverage), liq: usd30(p.liquidationPrice), margin: col };
}
/* the positions endpoint may match the address case-sensitively: try lower case, then the checksum form when the first answer is empty */
async function gmxPositions(api, C, a, cs) {
  const first = await firstHost(api, C.rest, '/positions?address=' + a, C.name + ' positions');
  const rows = (v) => (Array.isArray(v) ? v : (v && (v.positions || v.data)) || []);
  if (rows(first).length || cs === a) return first;
  try { const second = await firstHost(api, C.rest, '/positions?address=' + cs, C.name + ' positions (checksum)'); return rows(second).length ? second : first; } catch { return first; }
}
async function vGmx(api, addr, light, n) {
  const C = GMXN[n], a = addr.toLowerCase(), cs = checksumAddr(a);
  const gq = async (query, name) => {
    const d = await post(api, C.gql, { query, variables: { a, b: cs } }, C.name + ' ' + name);
    if (d.errors) throw new Error(d.errors[0].message || 'graphql error');
    return d.data;
  };
  const rich = 'query($a:String!,$b:String!){tradeActions(where:{account_in:[$a,$b]},orderBy:timestamp_DESC,limit:' + (light ? 15 : 200) + '){eventName orderType sizeDeltaUsd pnlUsd timestamp transactionHash isLong marketAddress executionPrice}}';
  const lean = 'query($a:String!,$b:String!){tradeActions(where:{account_in:[$a,$b]},orderBy:timestamp_DESC,limit:' + (light ? 15 : 200) + '){eventName orderType sizeDeltaUsd pnlUsd timestamp transactionHash}}';
  const [ta, ps, nm] = await Promise.allSettled([gq(rich, 'history').catch(() => gq(lean, 'history (basic)')), gmxPositions(api, C, a, cs), gmxMarketNames(api, n)]);
  if (ta.status !== 'fulfilled' && ps.status !== 'fulfilled') { const st = [ta.reason, ps.reason].map((x) => x && x.status).find((x) => x === 402 || x === 429 || x === 403) || ta.reason.status; throw Object.assign(new Error('Both GMX data sources refused: history ' + whyFailed(ta.reason) + '; positions ' + whyFailed(ps.reason) + '.'), { status: st }); }
  const names = nm.status === 'fulfilled' ? nm.value : {};
  let positions = [], note = '';
  if (ps.status === 'fulfilled') {
    const arr = Array.isArray(ps.value) ? ps.value : (ps.value && (ps.value.positions || ps.value.data)) || [];
    positions = arr.map((p) => gmxPos(p, names, C.name)).filter(Boolean).filter((p) => p.sizeUsd > 0);
  } else note = 'Open positions could not be read (' + whyFailed(ps.reason) + ').';
  if (ta.status !== 'fulfilled') note += ' Trade history is unavailable (' + whyFailed(ta.reason) + ').';
  else if (!ta.value.tradeActions.length) note += ' GMX history answered with no trades for this address (lower case and checksum forms both tried).';
  const acts = (ta.status === 'fulfilled' ? ta.value.tradeActions : []).filter((t) => t.eventName === 'OrderExecuted' && [2, 3, 4, 5, 6, 7, 8].includes(Number(t.orderType)));
  const fills = acts.map((t) => {
    const ot = Number(t.orderType), open = ot === 2 || ot === 3 || ot === 8;
    return { venue: C.name, ts: Number(t.timestamp) * (Number(t.timestamp) < 1e12 ? 1000 : 1), market: names[(t.marketAddress || '').toLowerCase()] || (t.marketAddress ? short(t.marketAddress, 6, 4) : '—'), side: t.isLong === false ? 'short' : t.isLong === true ? 'long' : '', act: open ? 'open' : 'close', px: usd30(t.executionPrice), sizeUsd: Math.abs(usd30(t.sizeDeltaUsd)), pnl: open ? NaN : usd30(t.pnlUsd), fee: NaN, hash: t.transactionHash, liq: ot === 7 };
  });
  const closes = fills.filter((f) => f.act === 'close' && Number.isFinite(f.pnl)).map((f) => ({ venue: C.name, ts: f.ts, market: f.market, side: f.side, pnl: f.pnl, sizeUsd: f.sizeUsd }));
  return { id: 'gmx-' + n, name: C.name, net: C.net, status: positions.length || fills.length ? 'ok' : 'empty', account: {}, positions, closes, fills, curve: [], note: (note + ' PnL excludes funding and fees.').trim() };
}

/* Gains Network (gTrade) */
const GAINS_CHAIN = { arb: 42161, base: 8453, poly: 137 };
/* the history routes moved: the global backend takes a chain id. The old per-chain route is kept as a fallback. */
async function gainsHistory(api, base, addr, chainId, name) {
  try { return await api.jget('https://backend-global.gains.trade/api/personal-trading-history/' + addr + '?chainId=' + chainId + '&limit=100', { name: name + ' history' }); }
  catch (e) { try { return await api.jget(base + '/personal-trading-history-table/' + addr, { name: name + ' history (old route)', quiet: true }); } catch { throw e; } }
}
const GAINSN = { arb: ['Gains Arbitrum', 'Arbitrum', 'arbitrum'], base: ['Gains Base', 'Base', 'base'], poly: ['Gains Polygon', 'Polygon', 'polygon'] };
const gainsPairs = {};
async function gainsPairNames(api, net) {
  if (gainsPairs[net]) return gainsPairs[net];
  gainsPairs[net] = api.jget('https://backend-' + net + '.gains.trade/trading-variables/pairs', { name: 'Gains ' + net + ' pairs' }).then((d) => {
    const arr = Array.isArray(d) ? d : (d && (d.pairs || Object.values(d).find(Array.isArray))) || [];
    return arr.map((p) => (p && p.from ? p.from + (p.to && p.to !== 'USD' ? '/' + p.to : '') : '?'));
  });
  gainsPairs[net].catch(() => { delete gainsPairs[net]; });
  return gainsPairs[net];
}
async function vGains(api, addr, light, k) {
  const [name, nice, net] = GAINSN[k], base = 'https://backend-' + net + '.gains.trade';
  const [op, hs, pr] = await Promise.allSettled([api.jget(base + '/open-trades/' + addr, { name: name + ' open trades' }), light ? Promise.resolve([]) : gainsHistory(api, base, addr, GAINS_CHAIN[k], name), gainsPairNames(api, net)]);
  if (op.status !== 'fulfilled' && hs.status !== 'fulfilled') throw op.reason;
  const pairs = pr.status === 'fulfilled' ? pr.value : [];
  const arr = op.status === 'fulfilled' ? (Array.isArray(op.value) ? op.value : (op.value && (op.value.trades || op.value.openTrades)) || []) : [];
  const positions = arr.map((x) => {
    const t = x.trade || x, lev = num(t.leverage) / (num(t.leverage) > 1000 ? 1000 : 1), price = num(t.openPrice) / (num(t.openPrice) > 1e8 ? 1e10 : 1);
    const colRaw = num(t.collateralAmount), col = colRaw > 1e15 ? colRaw / 1e18 : colRaw / 1e6;
    return { venue: name, market: pairs[Number(t.pairIndex)] || '#' + t.pairIndex, side: t.long === false ? 'short' : 'long', sizeUsd: col * lev, entry: price, mark: NaN, pnl: NaN, lev, liq: NaN, margin: col, approx: true };
  });
  const hist = hs.status === 'fulfilled' ? (Array.isArray(hs.value) ? hs.value : (hs.value && (hs.value.history || hs.value.data || hs.value.trades || hs.value.items)) || []) : [];
  const fills = hist.map((r) => {
    const kind = String(r.action || r.type || r.orderType || r.event || '');
    const act = /clos|liq|tp|sl|market_close|decrease/i.test(kind) ? 'close' : /open|increase/i.test(kind) ? 'open' : (r.pnl_net != null || r.pnlNet != null || r.pnl != null) ? 'close' : '';
    const dv = r.date ?? r.timestamp ?? r.time ?? r.closeDate ?? r.openDate;
    const ts = typeof dv === 'string' && !/^\d+$/.test(dv) ? Date.parse(dv) : num(dv) * (num(dv) < 1e12 ? 1000 : 1);
    return { venue: name, ts, market: r.pair || r.pairName || r.market || pairs[Number(r.pairIndex)] || '—', side: r.long === false || r.buy === false || r.isLong === false ? 'short' : 'long', act, px: num(r.price ?? r.closePrice ?? r.executionPrice), sizeUsd: num(r.size ?? r.positionSizeUsd ?? r.sizeUsd), pnl: num(r.pnl_net ?? r.pnlNet ?? r.pnl ?? r.realizedPnl), fee: NaN, hash: r.tx || r.txHash || r.hash || '' };
  }).filter((f) => f.ts).sort((a, b) => b.ts - a.ts);
  const closes = fills.filter((f) => f.act === 'close' && Number.isFinite(f.pnl)).map((f) => ({ venue: name, ts: f.ts, market: f.market, side: f.side, pnl: f.pnl, sizeUsd: f.sizeUsd }));
  return { id: 'gains-' + k, name, net: nice, status: positions.length || fills.length ? 'ok' : 'empty', account: {}, positions, closes, fills: fills.slice(0, 200), curve: [], note: 'Open-position size is estimated from collateral and leverage. Mark price and PnL are not provided by the public endpoint.' };
}

/* Lighter (zkLighter): account index from the L1 address, then positions. Shapes are from memory of the public API, so every step fails soft. */
async function vLighter(api, addr) {
  const H = 'https://mainnet.zklighter.elliot.ai/api/v1';
  let d1; try { d1 = await api.jget(H + '/accountsByL1Address?l1_address=' + addr, { name: 'Lighter account lookup' }); } catch (e) { if (e.status === 400 || e.status === 404) return { id: 'lighter', name: 'Lighter', net: 'Lighter L2', status: 'empty', account: {}, positions: [], closes: [], fills: [], curve: [], note: '' }; throw e; }
  const subs = (d1 && (d1.sub_accounts || d1.accounts)) || [];
  const idx = subs.map((x) => x.index ?? x.account_index).filter((x) => x != null);
  if (!idx.length) return { id: 'lighter', name: 'Lighter', net: 'Lighter L2', status: 'empty', account: {}, positions: [], closes: [], fills: [], curve: [], note: '' };
  const accs = await Promise.all(idx.slice(0, 4).map((i) => api.jget(H + '/account?by=index&value=' + i, { name: 'Lighter account ' + i }).then((d) => (d.accounts && d.accounts[0]) || d, () => null)));
  const positions = [];
  let equity = 0;
  accs.filter(Boolean).forEach((a) => {
    equity += num(a.total_asset_value ?? a.collateral) || 0;
    (a.positions || []).forEach((p) => {
      const sz = num(p.position); if (!Number.isFinite(sz) || sz === 0) return;
      const val = Math.abs(num(p.position_value));
      positions.push({ venue: 'Lighter', market: p.symbol || '#' + p.market_id, side: Number(p.sign) < 0 ? 'short' : 'long', sizeUsd: val, entry: num(p.avg_entry_price), mark: NaN, pnl: num(p.unrealized_pnl), lev: NaN, liq: num(p.liquidation_price) || NaN, margin: NaN });
    });
  });
  return { id: 'lighter', name: 'Lighter', net: 'Lighter L2', status: positions.length || equity > 0 ? 'ok' : 'empty', account: { equity }, positions, closes: [], fills: [], curve: [], note: 'Open positions only. Trade history needs a signed request.' };
}

