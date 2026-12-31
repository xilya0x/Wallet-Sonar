'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load.js');

const app = loadApp();
const ADDR = '0x2CfF890f0378a11913B6129B2E97417a2c302680';

/* A minimal EVM wallet model: everything the scorer reads, nothing it does not. */
function model(over = {}) {
  const base = {
    fam: 'evm', ck: 'eth', chain: 'Ethereum', addr: ADDR, exists: true, isContract: false, verified: false,
    txCount: 50, txs: [], tokens: [], labels: [], bal: 0, balUsd: 0,
    sig: { scam: false, scamTags: [], spamTokens: 0, named: false },
    x: { gp: { hits: [], chains: 1 }, deep: { rows: [] }, funding: { status: 'ok', hops: [{ addr: ADDR }], stop: 'cex' }, approvals: { status: 'ok', summary: { level: 'Low', total: 0 } } }
  };
  const m = { ...base, ...over, sig: { ...base.sig, ...(over.sig || {}) }, x: { ...base.x, ...(over.x || {}) } };
  return m;
}
const sanc = { oracle: false, ofacOk: true, ofacHit: false, sets: [] };
function run(m) {
  app.S.ctx = { rk: app.makeRk('evm', sanc) };
  return app.analyze(m, sanc);
}
const check = (r, name) => r.checks.find((c) => c.name === name);

test('a plain wallet with no flags is not critical', () => {
  const r = run(model());
  assert.notEqual(r.sc.level, 'bad');
});

test('a lone Blockscout scam flag on a normal wallet is critical', () => {
  const r = run(model({ sig: { scam: true, scamTags: ['scam'] } }));
  assert.equal(check(r, 'Public labels (Blockscout)').status, 'fail');
  assert.ok(r.sc.findings.some((f) => f.sev === 'critical'));
});

test('regression: a bare scam flag on a busy service address (NEAR Intents relayer) is only a note', () => {
  const r = run(model({ txCount: 2180000, sig: { scam: true, scamTags: [] } }));
  const c = check(r, 'Public labels (Blockscout)');
  assert.equal(c.status, 'warn');
  assert.ok(!r.sc.findings.some((f) => f.sev === 'critical'), 'must not produce a critical finding');
  assert.ok(r.sc.score > 50, 'score should not collapse, got ' + r.sc.score);
});

test('a scam TAG on a busy address still counts', () => {
  const r = run(model({ txCount: 2180000, sig: { scam: true, scamTags: ['phishing'] } }));
  assert.equal(check(r, 'Public labels (Blockscout)').status, 'fail');
});

test('a sanctions hit always zeroes the score', () => {
  const r = app.analyze(model(), { oracle: true, ofacOk: true, ofacHit: false, sets: [] });
  assert.equal(r.sc.score, 0);
});

test('hub threshold is exposed and sane', () => {
  assert.equal(app.HUB_TX, 20000);
});

for (const [name, broken] of [['OFAC list', { ofacOk: false }], ['sanctions oracle', { oracle: undefined }]]) {
  test('fail closed: no good verdict when the ' + name + ' could not be read', () => {
    const r = app.analyze(model(), { ...sanc, ...broken });
    assert.equal(r.sc.verdict, 'Unverified');
    assert.ok(r.sc.score <= 60);
  });
}

test('a hit from a partially loaded OFAC list still counts', () => {
  const r = app.analyze(model(), { ...sanc, ofacOk: false, ofacHit: true });
  assert.equal(r.sc.verdict, 'Sanctioned');
});

test('fail closed on the lighter networks too', () => {
  const L = { gp: [], nonce: 5, scan: true, fund: true };
  const fm = { x: { approvals: { status: 'ok', summary: { level: 'Low', total: 0, unlimited: 0 } } }, rows: Array.from({ length: 12 }, () => ({ ts: 1 })) };
  app.S.ctx = { sanc: { ...sanc, oracle: undefined } };
  assert.equal(app.liteDerive('bsc', L, fm).sc.verdict, 'Unverified');
  app.S.ctx = { sanc };
  assert.notEqual(app.liteDerive('bsc', L, fm).sc.verdict, 'Unverified');
});
