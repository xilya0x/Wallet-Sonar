<div align="center">

# Wallet Sonar

[![CI](https://github.com/xilya0x/wallet-sonar/actions/workflows/ci.yml/badge.svg)](https://github.com/xilya0x/wallet-sonar/actions/workflows/ci.yml) [![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](LICENSE)

**Look up any wallet and see the risk in seconds.**
No server. No API keys. No sign-up. One page that talks to public APIs.

[Download](https://github.com/xilya0x/wallet-sonar/releases/latest) · [Install](#install) · [How scoring works](#how-the-score-works) · [Layout](#project-layout) · [License](#license)

<img src="docs/screenshot.svg" alt="Wallet Sonar" width="760">

</div>

<br>

## What it does

Paste an address, ENS name or `.sol` name. Wallet Sonar reads public data and returns a 0 to 100 **Clean score**, the evidence behind it, and where the money came from.

- **Risk score** from sanctions lists, scam labels, behaviour patterns and counterparty exposure
- **Funding trace** that follows the first funds into a wallet back through bridges and exchanges
- **Token approvals** read straight from chain logs, with risk levels
- **Trading record** for perp venues such as Hyperliquid, GMX, Gains, Avantis, Ostium, Lighter, dYdX, Jupiter Perps and Pacifica
- **DEX footprint**: where a wallet swaps, per chain
- **Owners view**: one person, many wallets, any chain
- **Installable**: works as a PWA and keeps a local watchlist

Covers 20+ EVM chains, Solana and Bitcoin.

## How the score works

Five groups are checked: **Sanctions**, **Known bad**, **Behaviour**, **Exposure** and **Origin**. Each finding has a severity, severe findings cap the score instead of being averaged away, and every check says plainly when a source did not answer.

One rule worth knowing: a wallet with tens of thousands of transactions is treated as *infrastructure* (an exchange, relayer or solver). Community lists often include such addresses only because many users touched them, so a bare scam flag there is shown as an unconfirmed note, not as proof. A real scam tag still counts. This is covered by a regression test.

> Scores are heuristics from public data. A clean score is not proof a wallet is safe, and a flag is not a legal finding. Nothing here is financial, compliance or legal advice.

## Data sources

Everything is requested from your browser. Nothing is sent to a server of ours.

| Purpose | Source |
| --- | --- |
| Transactions, labels, contracts | Blockscout, Routescan, public RPC nodes |
| Address security | GoPlus |
| Sanctions | Chainalysis on-chain oracle, OFAC digital currency list |
| Protocol names | DefiLlama directory, matched by contract name |
| Prices | DexScreener, CoinGecko |
| Solana, Bitcoin | Public Solana RPC, mempool.space |
| Perp venues | Each venue's own public API or on-chain accounts |

The address you search is sent to these third-party APIs, as with any explorer. An optional label snapshot from [brianleect/etherscan-labels](https://github.com/brianleect/etherscan-labels) (MIT) is embedded. See [THIRD_PARTY.md](THIRD_PARTY.md).

## Install

**Easiest: one file.** Grab the zip from the [latest release](https://github.com/xilya0x/wallet-sonar/releases/latest), unzip it and double-click `wallet-sonar.html`. It opens in your browser. No server, no install, no internet needed to open it.

**From source.** The same app is split into modules under `src/`.

```bash
git clone https://github.com/xilya0x/wallet-sonar.git
cd wallet-sonar
npm start          # serves http://localhost:8080
npm run build      # rebuilds the single file wallet-sonar.html
```

## Tests

```bash
npm test
```

The scoring logic is loaded into a Node `vm` with a small DOM stub, so it is tested with no browser and no network.

## Project layout

```
index.html            page shell (modular)
wallet-sonar.html     the whole app in one file, built from the above
scripts/              build script for the single file
src/styles.css        all styling
src/core.js           helpers, network layer, chain config, sanctions
src/loaders.js        per-chain loaders, funding trace, approvals
src/resolvers.js      counterparty resolvers, protocol directory
src/views.js          UI building blocks
src/scoring.js        analyze(): checks, findings, score
src/trading.js        perp venue readers
src/ui.js             screens, owners, helpers
src/known-addresses.js  labelled addresses (exchanges, bridges, venues)
src/lookup.js         search and entity profile
tests/                unit tests
SECURITY.md           how to report a vulnerability
THIRD_PARTY.md        third-party notices
```

## Limits

- Public APIs rate-limit and sometimes fail. The page shows "unknown" instead of guessing.
- Labels are hints from public sources and can be stale or wrong.
- Several perp venues are recognised by contract only. They have no keyless per-wallet API, so positions are not shown for them.

## License

Copyright © 2026 Wallet Sonar contributors.

Licensed under the **GNU General Public License v3.0 or later** (`GPL-3.0-or-later`). See [LICENSE](LICENSE).

Earlier commits were published under MIT. The copyright holder relicensed the project to GPL-3.0-or-later from the commit that introduced this notice. Copies already obtained under MIT stay under MIT.
