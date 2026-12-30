'use strict';
'use strict';
/* Wallet Sonar. Keyless wallet intelligence and risk tool for EVM chains, Solana and Bitcoin.
   Every request goes from this page to a public API. Nothing is sent to a server of ours. */

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const short = (s, a = 6, b = 4) => (s && s.length > a + b + 1 ? s.slice(0, a) + '…' + s.slice(-b) : (s || ''));
/* a name that is really just an address (EVM, Solana, Bitcoin or Move style) is not a name */
const looksAddr = (x) => { x = String(x || '').trim(); return /^0x[0-9a-fA-F]{20,}$/.test(x) || /^[1-9A-HJ-NP-Za-km-z]{32,48}$/.test(x) || /^(bc1|tb1)[0-9a-z]{20,}$/i.test(x) || /^[13][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(x); };
const nf = (n, d = 2) => (Number.isFinite(n) ? n.toLocaleString('en-US', { maximumFractionDigits: d }) : '—');
const usd = (n) => (Number.isFinite(n) ? '$' + (n >= 1000 ? nf(n, 0) : nf(n, 2)) : '—');
const dstr = (ms) => (ms ? new Date(ms).toISOString().slice(0, 10) : '—');
function ago(ms) {
  if (!ms) return 'pending';
  const s = (Date.now() - ms) / 1000;
  if (s < 60) return 'just now';
  const m = s / 60; if (m < 60) return Math.floor(m) + 'm ago';
  const h = m / 60; if (h < 24) return Math.floor(h) + 'h ago';
  const d = h / 24; if (d < 45) return Math.floor(d) + 'd ago';
  const mo = d / 30.4; if (mo < 24) return Math.floor(mo) + ' mo ago';
  return (d / 365).toFixed(1) + ' y ago';
}
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } }
};
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const it = items[i++]; try { await fn(it); } catch { /* one failure does not stop the rest */ } }
  }));
}

/*PURE*/
function detect(s) {
  s = (s || '').trim();
  if (/^dydx1[02-9ac-hj-np-z]{38}$/.test(s)) return { fam: 'dydx' };
  if (/^0x[a-fA-F0-9]{40}$/.test(s)) return { fam: 'evm' };
  const bech = /^bc1[ac-hj-np-z02-9]{11,71}$/i.test(s), leg = /^[13][a-km-zA-HJ-NP-Z1-9]{25,34}$/.test(s), sol = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
  if (bech) return { fam: 'btc' };
  if (leg && sol) return { fam: 'btc', alt: 'sol' };
  if (leg) return { fam: 'btc' };
  if (sol) return { fam: 'sol' };
  return null;
}
function key(a, fam) { a = String(a || '').trim(); return (fam === 'evm' || fam === 'dydx' || /^bc1/i.test(a)) ? a.toLowerCase() : a; }
function units(v, dec) { try { return Number(BigInt(v)) / 10 ** dec; } catch { return NaN; } }
const RE_SCAM = /scam|phish|drainer|exploit|hack|rug ?pull|fraud|ponzi|stolen|blacklist/i;
const RE_MIXER = /mixer|tornado|tumbler|privacy pool/i;
const RE_SPAMTOKEN = /https?:|www\.|\.com|\.io|\.xyz|\.net|claim|airdrop|visit|reward|voucher|bonus|gift|\$\s?\d/i;
const RE_CEXN = /binance|coinbase|kraken|okx|okex|bybit|kucoin|bitfinex|huobi|htx|gate\.io|bitget|crypto\.com|gemini|bitstamp|mexc|bithumb|upbit|bitmex|poloniex|bitso|bingx|lbank|coinex|deribit|robinhood|revolut|paxos|bitpanda|bitvavo|wazirx|nobitex|wallex|ramzinex|bitpin|exir|tabdeal|bitkub|coinone|korbit|btcturk|paribu|luno|phemex|ascendex|bitrue|whitebit|bitmart|woo ?x|bitflyer|bitbank|coincheck|blockchain\.com|nexo|swissborg|backpack|ftx|alameda/i;
const RE_DEFIN = /uniswap|aave|compound|curve|1inch|lido|maker|sushi|balancer|bridge|router|swap|protocol|staking|opensea|safe|permit2|paraswap|zeroex|matcha|stargate|layerzero|across|synapse|wormhole|multichain|vault|yearn|convex|pendle|eigen|rocket pool|ether\.fi|morpho|spark|blur|seaport|odos|kyber|dydx|gmx|pancake|trader joe|aerodrome|velodrome|camelot|quickswap|dex\b|defi|jupiter|raydium|orca\b|meteora|cow ?(swap|protocol)|ambient|fluid|euler|ethena|frax|kamino|marginfi|drift|aevo|vertex|lighter|paradex|hyperliquid|gains|gtrade|synthetix|kwenta|ostium|avantis|thorchain|chainflip|metamask|universal router|zerox|0x exchange|cowswap/i;
const RE_BRIDGEN = /bridge|spoke ?pool|across|stargate|layer ?zero|\boft\b|wormhole|portal|debridge|\bdln\b|synapse|hop (protocol|bridge)|orbiter|relay|socket|bungee|li\.?fi|celer|cbridge|axelar|ccip|hyperlane|mailbox|gateway|inbox|outbox|messenger|near ?intents?|intents?|solver|filler|squid|rhino|mayan|allbridge|connext|everclear|owlto|meson|rubic|jumper|multichain|anyswap|thorchain|chainflip|cctp|polygon pos|omnibridge|native bridge|l1 ?(standard|gateway)|gas\.zip|reservoir|nitro|everclear|okx bridge/i;
function classifyLabel(t) {
  if (!t) return null;
  if (RE_MIXER.test(t)) return 'mixer';
  if (RE_CEXN.test(t)) return 'cex';
  if (RE_BRIDGEN.test(t)) return 'bridge';
  if (RE_DEFIN.test(t)) return 'defi';
  if (/exchange|hot wallet|cold wallet|deposit/i.test(t)) return 'cex';
  return null;
}
/* Airdrop and spam tokens. Several weak signals add up; a market price takes points away.
   The result is a score and the reasons, so the interface can show why a token was hidden. */
const COMMON_SYM = /^(usdt|usdc|dai|eth|weth|btc|wbtc|bnb|sol|busd|usde|tusd|pyusd|steth|wsteth|link|uni|aave|matic|pol|arb|op|avax)$/i;
function spamInfo(tk, amt, px) {
  const name = String(tk.name || ''), sym = String(tk.symbol || ''), why = []; let s = 0;
  const add = (n, w) => { s += n; why.push(w); };
  if (String(tk.reputation || '').toLowerCase() === 'scam') add(5, 'Marked as scam by Blockscout');
  if (RE_SPAMTOKEN.test(name + ' ' + sym)) add(3, 'Name or symbol carries a link, claim or reward');
  if (/[^\u0020-\u024F\u2000-\u206F]/.test(name + sym)) add(2, 'Unusual characters (look-alike letters or emoji)');
  if (sym.length > 12 || name.length > 40) add(1, 'Very long name or symbol');
  if (!px && COMMON_SYM.test(sym.trim())) add(3, 'Copies a well-known symbol but has no market price');
  const h = Number(tk.holders_count);
  if (!px && Number.isFinite(h) && h < 30) add(1, 'Fewer than 30 holders');
  if (!px && amt >= 1e9) add(1, 'Huge balance with no price');
  if (!px && !name.trim() && !sym.trim()) add(2, 'No name or symbol');
  if (px > 0) s -= 3;
  return { spam: s >= 3, score: s, why };
}
/*ENDPURE*/

/* ---------- identicon ---------- */
function hash32(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function identicon(addr, px = 28) {
  let h = hash32(String(addr).toLowerCase()) | 1;
  const rnd = () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; h >>>= 0; return h / 4294967296; };
  const hue = Math.floor(rnd() * 360), hue2 = (hue + 50 + Math.floor(rnd() * 80)) % 360;
  const bg = `hsl(${hue} 35% 86%)`, c1 = `hsl(${hue} 60% 38%)`, c2 = `hsl(${hue2} 65% 45%)`;
  let cells = '';
  for (let y = 0; y < 5; y++) for (let x = 0; x < 3; x++) {
    if (rnd() < 0.5) continue;
    const c = rnd() < 0.55 ? c1 : c2;
    cells += `<rect x="${x}" y="${y}" width="1" height="1" fill="${c}"/>`;
    if (x < 2) cells += `<rect x="${4 - x}" y="${y}" width="1" height="1" fill="${c}"/>`;
  }
  return `<svg class="idn" width="${px}" height="${px}" viewBox="0 0 5 5" shape-rendering="crispEdges" aria-hidden="true"><rect width="5" height="5" fill="${bg}"/>${cells}</svg>`;
}

/* ---------- network layer ---------- */
/* One shared queue for every request: a few at a time overall and per host. Public explorers answer a burst of calls with 429, and
   that answer carries no CORS headers, so the browser reports it as "blocked or offline". Queueing plus one retry fixes most of those. */
const NETQ = { n: 0, host: {}, wait: [] };
const NET_MAX = 8, NET_HOST = 3;
function netSlot(host) {
  return new Promise((res) => {
    const go = () => {
      if (NETQ.n >= NET_MAX || (NETQ.host[host] || 0) >= NET_HOST) return false;
      NETQ.n++; NETQ.host[host] = (NETQ.host[host] || 0) + 1;
      res(() => { NETQ.n--; NETQ.host[host]--; for (let i = 0; i < NETQ.wait.length;) { if (NETQ.wait[i]()) NETQ.wait.splice(i, 1); else i++; } });
      return true;
    };
    if (!go()) NETQ.wait.push(go);
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function makeApi(log) {
  async function once(url, opts, timeout) {
    const ac = new AbortController(), to = setTimeout(() => ac.abort(), timeout);
    try {
      let r;
      try { r = await fetch(url, { ...opts, signal: ac.signal }); }
      catch (e) {
        /* blocked by the browser (CORS) or offline: retry once through the user's own Worker, if there is one */
        if (!BACKEND || e.name === 'AbortError' || !/^https:/.test(url) || url.startsWith(BACKEND)) throw e;
        r = await fetch(BACKEND + '/proxy?u=' + encodeURIComponent(url), { ...opts, signal: ac.signal });
      }
      if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { status: r.status });
      const txt = await r.text(); try { return JSON.parse(txt); } catch { return txt; }
    } finally { clearTimeout(to); }
  }
  /* `check(reply)` may return an error text for an answer that arrived over HTTP but is still a failure (a JSON-RPC error, an HTML page).
     Such answers are logged as failed, with the node's own message, instead of showing as a green "ok". */
  async function jget(url, { name, opts = {}, timeout = 12000, quiet = false, silent = false, check } = {}) {
    const t0 = performance.now();
    let host = ''; try { host = new URL(url, location.href).host; } catch { /* ignore */ }
    const release = await netSlot(host);
    let lastErr = null;
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const d = await once(url, opts, timeout);
          const bad = check ? check(d) : '';
          if (bad) throw Object.assign(new Error(String(bad).slice(0, 90)), { status: 0, rpcErr: true });
          if (log && !silent) log.push({ name: name || url, ok: true, ms: Math.round(performance.now() - t0) });
          return d;
        } catch (e) {
          lastErr = e;
          const retry = attempt === 0 && !e.rpcErr && (!e.status || e.status === 429 || e.status >= 502) && e.name !== 'AbortError';
          if (!retry) break;
          await sleep(500 + Math.random() * 400);
        }
      }
    } finally { release(); }
    const e = lastErr, err = e.rpcErr ? e.message : e.name === 'AbortError' ? 'timeout' : (e.status ? 'HTTP ' + e.status : 'blocked or offline');
    if (log && !quiet && !silent) log.push({ name: name || url, ok: false, ms: Math.round(performance.now() - t0), err });
    const x = new Error(err); x.status = e.status || 0; throw x;
  }
  async function rpc(urls, method, params, name, quiet, silent) {
    let last;
    for (const u of urls) {
      try {
        const d = await jget(u, { quiet, silent, name: `${name} @ ${new URL(u).host}`, check: (x) => (x && typeof x === 'object' ? (x.error ? (x.error.message || 'rpc error') : '') : 'not a JSON-RPC reply'), opts: { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) } });
        return d.result;
      } catch (e) { last = e; }
    }
    throw last;
  }
  const bs = (c, p, n, quiet) => jget(EVM[c].bs + '/api/v2' + p, { quiet, name: `Blockscout ${EVM[c].name} ${n}` });
  const acct = (c, params, n) => jget(EVM[c].bs + '/api?' + new URLSearchParams(params), { name: `Blockscout ${EVM[c].name} ${n}` });
  return { jget, rpc, bs, acct, log };
}
const ok = (r) => (r.status === 'fulfilled' ? r.value : null);
/* Etherscan-style responses: array on success, "No ... found" with an empty list, anything else is an error */
const okRows = (d) => (d && Array.isArray(d.result) ? d.result : (d && /no .*found/i.test(String(d.message || d.result || '')) ? [] : null));

/* ---------- chain config ---------- */
const EVM = {
  eth: { name: 'Ethereum', id: 1, bs: 'https://eth.blockscout.com', sym: 'ETH', ex: 'https://etherscan.io', rpc: ['https://ethereum-rpc.publicnode.com', 'https://eth.llamarpc.com'] },
  base: { name: 'Base', id: 8453, bs: 'https://base.blockscout.com', sym: 'ETH', ex: 'https://basescan.org', rpc: ['https://base-rpc.publicnode.com'] },
  op: { name: 'Optimism', id: 10, bs: 'https://optimism.blockscout.com', sym: 'ETH', ex: 'https://optimistic.etherscan.io', rpc: ['https://optimism-rpc.publicnode.com'] },
  arb: { name: 'Arbitrum', id: 42161, bs: 'https://arbitrum.blockscout.com', sym: 'ETH', ex: 'https://arbiscan.io', rpc: ['https://arbitrum-one-rpc.publicnode.com'] },
  poly: { name: 'Polygon', id: 137, bs: 'https://polygon.blockscout.com', sym: 'POL', ex: 'https://polygonscan.com', rpc: ['https://polygon-bor-rpc.publicnode.com'] },
  gno: { name: 'Gnosis', id: 100, bs: 'https://gnosis.blockscout.com', sym: 'xDAI', ex: 'https://gnosisscan.io', rpc: ['https://gnosis-rpc.publicnode.com'] },
  scroll: { name: 'Scroll', id: 534352, bs: 'https://scroll.blockscout.com', sym: 'ETH', ex: 'https://scrollscan.com' },
  zksync: { name: 'zkSync', id: 324, bs: 'https://zksync.blockscout.com', sym: 'ETH', ex: 'https://explorer.zksync.io' },
  blast: { name: 'Blast', id: 81457, bs: 'https://blast.blockscout.com', sym: 'ETH', ex: 'https://blastscan.io' },
  celo: { name: 'Celo', id: 42220, bs: 'https://celo.blockscout.com', sym: 'CELO', ex: 'https://celoscan.io' },
  uni: { name: 'Unichain', id: 130, bs: 'https://unichain.blockscout.com', sym: 'ETH', ex: 'https://uniscan.xyz' },
  /* ext: checked quietly in the background, shown only when the wallet has activity there */
  linea: { ext: 1, name: 'Linea', id: 59144, bs: 'https://explorer.linea.build', sym: 'ETH', ex: 'https://lineascan.build' },
  mantle: { ext: 1, name: 'Mantle', id: 5000, bs: 'https://explorer.mantle.xyz', sym: 'MNT', ex: 'https://explorer.mantle.xyz' },
  ink: { ext: 1, name: 'Ink', id: 57073, bs: 'https://explorer.inkonchain.com', sym: 'ETH', ex: 'https://explorer.inkonchain.com' },
  soneium: { ext: 1, name: 'Soneium', id: 1868, bs: 'https://soneium.blockscout.com', sym: 'ETH', ex: 'https://soneium.blockscout.com' },
  world: { ext: 1, name: 'World Chain', id: 480, bs: 'https://worldchain-mainnet.explorer.alchemy.com', sym: 'ETH', ex: 'https://worldscan.org' },
  nova: { ext: 1, name: 'Arbitrum Nova', id: 42170, bs: 'https://arbitrum-nova.blockscout.com', sym: 'ETH', ex: 'https://nova.arbiscan.io' }
};
const coreKeys = () => Object.keys(EVM).filter((k) => !EVM[k].ext);
/* chains without a keyless indexer: only balance and nonce through a public RPC */
const LIGHT = {
  bsc: { name: 'BNB Chain', id: 56, sym: 'BNB', rpc: ['https://bsc-rpc.publicnode.com', 'https://bsc-dataseed.bnbchain.org', 'https://bsc.drpc.org', 'https://1rpc.io/bnb', 'https://bsc-dataseed1.binance.org'], ex: 'https://bscscan.com', cg: 'binancecoin', dx: 'bsc', hist: { kind: 'binplorer' }, tokens: [['USDT', '0x55d398326f99059fF775485246999027B3197955', 18, 1], ['USDC', '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', 18, 1], ['FDUSD', '0xc5f0f7b66764F6ec8C8Dff7BA683102295E16409', 18, 1], ['BUSD', '0xe9e7CEA3DedcA5984780Bafc599bD69ADd087D56', 18, 1], ['WBNB', '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c', 18], ['ETH', '0x2170Ed0880ac9A755fd29B2688956BD959F933F8', 18], ['BTCB', '0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c', 18]] },
  avax: { name: 'Avalanche', id: 43114, sym: 'AVAX', rpc: ['https://avalanche-c-chain-rpc.publicnode.com', 'https://api.avax.network/ext/bc/C/rpc', 'https://avalanche.drpc.org', 'https://1rpc.io/avax/c'], ex: 'https://snowtrace.io', cg: 'avalanche-2', dx: 'avalanche', hist: { kind: 'routescan', id: 43114 }, tokens: [['USDC', '0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E', 6, 1], ['USDT', '0x9702230A8Ea53601f5cD2dc00fDBc13d4dF4A8c7', 6, 1], ['WAVAX', '0xB31f66AA3C1e785363F0875A1B74E27b85FD66c7', 18], ['WETH.e', '0x49D5c2BdFfac6CE2BFdB6640F4F80f226bc10bAB', 18]] },
  sonic: { name: 'Sonic', id: 146, sym: 'S', rpc: ['https://sonic-rpc.publicnode.com', 'https://rpc.soniclabs.com', 'https://sonic.drpc.org'], ex: 'https://sonicscan.org', cg: 'sonic-3', dx: 'sonic', tokens: [['USDC.e', '0x29219dd400f2Bf60E5a23d13Be72B486D4038894', 6, 1], ['wS', '0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38', 18], ['WETH', '0x50c42dEAcD8Fc9773493ED674b675bE577f2634b', 18]] },
  cronos: { name: 'Cronos', id: 25, sym: 'CRO', rpc: ['https://cronos-evm-rpc.publicnode.com', 'https://evm.cronos.org', 'https://cronos.drpc.org', 'https://1rpc.io/cro'], ex: 'https://cronoscan.com', cg: 'crypto-com-chain', dx: 'cronos', tokens: [['USDC', '0xc21223249CA28397B4B6541dfFaEcC539BfF0c59', 6, 1], ['USDT', '0x66e428c3f67a68878562e79A0234c1F83c208770', 6, 1], ['WCRO', '0x5C7F8A570d578ED84E63fdFA7b1eE72dEae1AE23', 18]] },
  bera: { name: 'Berachain', id: 80094, sym: 'BERA', rpc: ['https://berachain-rpc.publicnode.com', 'https://rpc.berachain.com', 'https://berachain.drpc.org', 'https://1rpc.io/berachain'], ex: 'https://berascan.com', cg: 'berachain-bera', dx: 'berachain', tokens: [] },
  opbnb: { name: 'opBNB', id: 204, sym: 'BNB', rpc: ['https://opbnb-rpc.publicnode.com', 'https://opbnb-mainnet-rpc.bnbchain.org', 'https://opbnb.drpc.org', 'https://1rpc.io/opbnb'], ex: 'https://opbnb.bscscan.com', cg: 'binancecoin', dx: 'opbnb', tokens: [['USDT', '0x9e5AAC1Ba1a2e6aEd6b32689DFcF62A509Ca96f3', 18, 1]] }
};
const ORACLE = '0x40C57923924B5c5c5455c48D93317139ADDaC8fb';
const BTC_API = ['https://mempool.space/api', 'https://blockstream.info/api'];
const SOL_RPC = ['https://api.mainnet.solana.com', 'https://api.mainnet-beta.solana.com', 'https://solana-rpc.publicnode.com', 'https://solana.drpc.org', 'https://solana.api.onfinality.io/public', 'https://endpoints.omniatech.io/v1/sol/mainnet/public', 'https://public.rpc.solanavibestation.com', 'https://solana-mainnet.rpc.extrnode.com', 'https://1rpc.io/sol', 'https://solana.blockpi.network/v1/rpc/public'];
const TOKEN_PROGS = ['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'];
const OFAC_BASE = 'https://raw.githubusercontent.com/0xB10C/ofac-sanctioned-digital-currency-addresses/lists/sanctioned_addresses_';
/* same lists through a second host, tried when raw.githubusercontent.com does not answer (the CDN can lag the source by a few hours) */
const OFAC_BASE2 = 'https://cdn.jsdelivr.net/gh/0xB10C/ofac-sanctioned-digital-currency-addresses@lists/sanctioned_addresses_';
const OFAC_TICKERS = { evm: ['ETH', 'ARB', 'BSC', 'USDC', 'USDT'], btc: ['XBT'], sol: ['SOL'] };
const FAM = { evm: 'EVM', btc: 'BTC', sol: 'SOL', dydx: 'dYdX' };
const FAMNAME = { evm: 'EVM', btc: 'Bitcoin', sol: 'Solana', dydx: 'dYdX' };
const CAT = { cex: 'Exchange', bridge: 'Bridge', hub: 'Service', defi: 'DeFi', mixer: 'Mixer', sanctioned: 'Sanctioned', scam: 'Flagged', contract: 'Contract', wallet: 'Wallet', unknown: 'Unknown' };

/* ---------- sanctions ---------- */
const listCache = {};
function ofacList(api, tick, fam) {
  const c = listCache[tick];
  if (c && Date.now() - c.t < 6 * 3600e3) { if (api.log) api.log.push({ name: 'OFAC list ' + tick + ' (cached)', ok: true, ms: 0 }); return c.p; }
  const p = api.jget(OFAC_BASE + tick + '.txt', { name: 'OFAC list ' + tick }).catch(() => api.jget(OFAC_BASE2 + tick + '.txt', { name: 'OFAC list ' + tick + ' (mirror 2)' })).then((t) => {
    if (typeof t !== 'string') throw new Error('unexpected format');
    return new Set(t.split(/\s+/).map((x) => x.trim()).filter(Boolean).map((x) => key(x, fam)));
  });
  listCache[tick] = { t: Date.now(), p };
  p.catch(() => { delete listCache[tick]; });
  return p;
}
async function ofacSets(api, fam) {
  const rs = await Promise.allSettled(OFAC_TICKERS[fam].map((t) => ofacList(api, t, fam)));
  const sets = rs.map(ok).filter(Boolean);
  // "Not on the list" is only true when every list loaded; a partial set can still prove a hit.
  return { sets, ok: sets.length === rs.length };
}
async function oracleCheck(api, addr) {
  const data = '0xdf592f7d' + addr.toLowerCase().replace('0x', '').padStart(64, '0');
  const r = await api.rpc(EVM.eth.rpc, 'eth_call', [{ to: ORACLE, data }, 'latest'], 'Chainalysis sanctions oracle');
  return BigInt(r) === 1n;
}
async function sanctionsFor(api, addr, fam) {
  const [o, l] = await Promise.allSettled([fam === 'evm' ? oracleCheck(api, addr) : Promise.resolve(null), ofacSets(api, fam)]);
  const sets = ok(l) || { sets: [], ok: false };
  const k = key(addr, fam);
  return { oracle: (fam === 'evm' && o.status === 'fulfilled') ? o.value : undefined, ofacOk: sets.ok, ofacHit: sets.sets.some((s) => s.has(k)), sets: sets.sets, fam };
}
function exposureOf(sanc, addrs) {
  return [...new Set(addrs)].filter((a) => a && sanc.sets.some((s) => s.has(key(a, sanc.fam))));
}

/* ---------- network conditions ---------- */
async function netEvm(api, ck) {
  const s = await api.bs(ck, '/stats', 'network stats');
  const g = s.gas_prices || {}, u = Number(s.network_utilization_percentage);
  const level = u >= 85 ? 'congested' : u >= 55 ? 'busy' : 'calm';
  const gw = (x) => (x == null ? '—' : nf(Number(x), Number(x) < 10 ? 2 : 1));
  return {
    title: EVM[ck].name, level, head: g.average != null ? gw(g.average) + ' gwei' : '—',
    sub: Number.isFinite(u) ? nf(u, 0) + '% of block space used' : 'gas price', price: Number(s.coin_price),
    rows: [['Gas, slow / avg / fast', [g.slow, g.average, g.fast].map(gw).join(' · ') + ' gwei'], ['Block space used', Number.isFinite(u) ? nf(u, 1) + '%' : '—'], ['Average block time', s.average_block_time ? nf(s.average_block_time / 1000, 1) + ' s' : '—'], ['Transactions today', s.transactions_today ? nf(Number(s.transactions_today), 0) : '—'], ['Total transactions', s.total_transactions ? nf(Number(s.total_transactions), 0) : '—']]
  };
}
async function netBtc(api) {
  const B = BTC_API[0];
  const [f, m, d, p, h] = await Promise.allSettled([api.jget(B + '/v1/fees/recommended', { name: 'mempool.space fees' }), api.jget(B + '/mempool', { name: 'mempool.space mempool' }), api.jget(B + '/v1/difficulty-adjustment', { name: 'mempool.space difficulty' }), api.jget(B + '/v1/prices', { name: 'mempool.space price' }), api.jget(B + '/blocks/tip/height', { name: 'mempool.space tip' })]);
  let fees = ok(f);
  if (!fees) { try { const e = await api.jget(BTC_API[1] + '/fee-estimates', { name: 'blockstream.info fees' }); fees = { fastestFee: e['1'], halfHourFee: e['3'], hourFee: e['6'], economyFee: e['144'] }; } catch { /* no fee source answered */ } }
  const mp = ok(m), da = ok(d), px = ok(p), tip = ok(h);
  const backlog = mp ? mp.vsize / 1e6 : NaN;
  const level = !mp ? '' : backlog >= 4 ? 'congested' : backlog >= 1.5 ? 'busy' : 'calm';
  return {
    title: 'Bitcoin', level, head: fees ? nf(fees.fastestFee, 0) + ' sat/vB' : '—',
    sub: mp ? nf(mp.count, 0) + ' waiting · ~' + nf(backlog, 1) + ' blocks of backlog' : 'fastest fee', price: px ? px.USD : NaN,
    rows: [['Fee, next block', fees ? nf(fees.fastestFee, 0) + ' sat/vB' : '—'], ['Fee, ~30 min / 1 h / economy', fees ? [fees.halfHourFee, fees.hourFee, fees.economyFee].map((x) => nf(x, 0)).join(' · ') + ' sat/vB' : '—'], ['Mempool', mp ? nf(mp.count, 0) + ' tx · ' + nf(mp.vsize / 1e6, 2) + ' MvB' : '—'], ['Block height', tip ? nf(tip, 0) : '—'], ['Difficulty retarget', da ? nf(da.progressPercent, 0) + '% done · ' + (da.difficultyChange >= 0 ? '+' : '') + nf(da.difficultyChange, 1) + '% expected' : '—']]
  };
}
async function netSol(api) {
  const R = (m, p, n) => api.rpc(SOL_RPC, m, p, n);
  const [pf, fe, ep] = await Promise.allSettled([R('getRecentPerformanceSamples', [8], 'performance samples'), R('getRecentPrioritizationFees', [], 'priority fees'), R('getEpochInfo', [], 'epoch info')]);
  const samples = ok(pf) || [], fees = (ok(fe) || []).map((x) => x.prioritizationFee).sort((a, b) => a - b);
  const secs = samples.reduce((a, x) => a + x.samplePeriodSecs, 0);
  const nv = samples.length > 0 && samples.every((x) => x.numNonVoteTransactions != null);
  const tps = secs ? samples.reduce((a, x) => a + (nv ? x.numNonVoteTransactions : x.numTransactions), 0) / secs : NaN;
  const q = (p) => (fees.length ? fees[Math.min(fees.length - 1, Math.floor(p * fees.length))] : NaN);
  const p50 = q(0.5), p75 = q(0.75);
  const level = !fees.length ? '' : p75 >= 100000 ? 'congested' : p75 >= 1000 ? 'busy' : 'calm';
  const e = ok(ep);
  return {
    title: 'Solana', level, head: Number.isFinite(tps) ? nf(tps, 0) + ' TPS' : '—',
    sub: fees.length ? 'priority fee p75 ' + nf(p75, 0) + ' µlamports/CU' : 'throughput', price: NaN,
    rows: [[nv ? 'Throughput, non-vote' : 'Throughput, incl. votes', Number.isFinite(tps) ? nf(tps, 0) + ' tx/s' : '—'], ['Priority fee, median / p75', fees.length ? nf(p50, 0) + ' · ' + nf(p75, 0) + ' µlamports/CU' : '—'], ['Epoch', e ? nf(e.epoch, 0) + ' · ' + nf(e.slotIndex / e.slotsInEpoch * 100, 0) + '% done' : '—'], ['Slot', e ? nf(e.absoluteSlot, 0) : '—']]
  };
}

