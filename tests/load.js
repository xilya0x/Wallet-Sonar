'use strict';
/* Loads the browser scripts into a Node vm context with a tiny DOM stub, so the pure logic can be unit-tested. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = path.join(__dirname, '..', 'src');
const FILES = ['core', 'loaders', 'resolvers', 'views', 'scoring', 'trading', 'ui', 'known-addresses'];

function stub() {
  const handler = {
    get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k in t ? t[k] : (t[k] = new Proxy(function () {}, handler))),
    apply: () => new Proxy(function () {}, handler),
    construct: () => new Proxy(function () {}, handler)
  };
  return new Proxy(function () {}, handler);
}

function loadApp() {
  const store = new Map();
  const ctx = {
    console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    URL, URLSearchParams, TextEncoder, TextDecoder, AbortController, Promise,
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    location: { search: '', hash: '', href: 'https://example.test/', origin: 'https://example.test' },
    document: stub(), navigator: { userAgent: 'node', language: 'en' }, matchMedia: () => ({ matches: false, addEventListener() {} }),
    fetch: () => Promise.reject(new Error('network disabled in tests'))
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  // Concatenate in one script so top-level const/let are shared the way they are in the browser.
  const code = FILES.map((f) => fs.readFileSync(path.join(SRC, f + '.js'), 'utf8').replace(/^'use strict';\n/, '')).join('\n');
  vm.runInContext(code + '\n;globalThis.__app = { analyze: typeof analyze === "function" ? analyze : null, liteDerive, HUB_TX: typeof HUB_TX !== "undefined" ? HUB_TX : null, makeRk: typeof makeRk === "function" ? makeRk : null, knownAddr: typeof knownAddr === "function" ? knownAddr : null, S: typeof S !== "undefined" ? S : null };', ctx, { filename: 'wallet-sonar-bundle.js' });
  return ctx.__app;
}

module.exports = { loadApp };
