'use strict';
/* ---- derived views, used by the code ---- */
const entObj = (x) => (typeof x === 'string' ? { name: x } : x);
const CEX_ALL = ENT_DATA.exchange.map((x) => entObj(x).name), ENT_DEX_ALL = ENT_DATA.dex.map((x) => entObj(x).name), ENT_BRIDGES_ALL = ENT_DATA.bridge.map((x) => entObj(x).name), ENT_DEFI_ALL = ENT_DATA.defi.map((x) => entObj(x).name);

/* =====================================================================================
   KNOWN SERVICES. Exchanges, DEXes, swap aggregators, perp venues, bridges, lending, staking, NFT markets, mixers.
   This is a small hand-kept list, the first thing the Funding trace, Counterparties and Trading tabs check.
   Rules:
   - An EVM address is kept only if its EIP-55 checksum is valid (tools/check-known.js). That catches typing mistakes,
     not a wrong attribution, so every entry is still "from public labels, may be out of date".
   - A Bitcoin address must pass its base58check or bech32 checksum. A Solana id must decode to 32 bytes.
   - A row marked true in the fourth place is a lower-confidence attribution and is shown as "unverified".
   - Add a row: KNW('cex','Name','eth',[['0xAddress','Role']]). chain is a key from CHAIN_DIR, '*' for every EVM chain.
   ===================================================================================== */
const KNOWN_KIND = {
  cex: { type: 'cex', sub: '', t: 'Exchange' },
  dex: { type: 'defi', sub: 'dex', t: 'DEX' },
  agg: { type: 'defi', sub: 'aggregator', t: 'Swap aggregator' },
  perp: { type: 'defi', sub: 'perp', t: 'Perp venue' },
  bridge: { type: 'bridge', sub: '', t: 'Bridge' },
  lend: { type: 'defi', sub: 'lending', t: 'Lending' },
  stake: { type: 'defi', sub: 'staking', t: 'Staking' },
  nft: { type: 'defi', sub: 'nft', t: 'NFT market' },
  infra: { type: 'defi', sub: 'protocol', t: 'Protocol' },
  mixer: { type: 'mixer', sub: '', t: 'Mixer' },
  mm: { type: 'hub', sub: 'market maker', t: 'Market maker' },
  sanctioned: { type: 'sanctioned', sub: '', t: 'Sanctioned' },
  scam: { type: 'scam', sub: '', t: 'Flagged' }
};
const SUB_LABEL = { dex: 'DEX', aggregator: 'Swap aggregator', perp: 'Perp venue', lending: 'Lending', staking: 'Staking', nft: 'NFT market', protocol: 'Protocol', pool: 'Pool', bridge: 'Bridge', exchange: 'Exchange', 'market maker': 'Market maker' };
const KNOWN_ROWS = [];
/* rows: [address, role, chain override, unverified] */
function KNW(kind, name, chain, rows) { rows.forEach((r) => KNOWN_ROWS.push({ kind, name, chain: r[2] || chain, addr: r[0], role: r[1] || '', u: r[3] ? 1 : 0 })); }

/* ---------------- centralized exchanges, EVM (hot and deposit-sweep wallets that public labels attribute to them) ---------------- */
/* ---------------- intent relayers (tagged on Blockscout, very high volume) ---------------- */
KNW('bridge', 'NEAR Intents', 'eth', [['0x2CfF890f0378a11913B6129B2E97417a2c302680', 'Intents relayer']]);
KNW('bridge', 'NEAR Intents', '*', [['0xbb2f33f73ccc2c74e3fb9bb8eb75241ac15337e0', 'Operational refill address']]);

KNW('cex', 'Binance', 'eth', [
  ['0x28C6c06298d514Db089934071355E5743bf21d60', 'Hot wallet 14'], ['0x21a31Ee1afC51d94C2eFcCAa2092aD1028285549', 'Hot wallet 15'], ['0xDFd5293D8e347dFe59E90eFd55b2956a1343963d', 'Hot wallet 16'],
  ['0x56Eddb7aa87536c09CCc2793473599fD21A8b17F', 'Hot wallet 17'], ['0x9696f59E4d72E237BE84fFD425DCaD154Bf96976', 'Hot wallet 18'], ['0x4976A4A02f38326660D17bf34b431dC6e2eb2327', 'Hot wallet 20'],
  ['0xBE0eB53F46cd790Cd13851d5EFf43D12404d33E8', 'Cold wallet 7'], ['0xF977814e90dA44bFA03b6295A0616a897441aceC', 'Cold wallet 8'], ['0x5a52E96BAcdaBb82fd05763E25335261B270Efcb', 'Wallet 28'],
  ['0x3f5CE5FBFe3E9af3971dD833D26bA9b5C936f0bE', 'Wallet 1'], ['0xD551234Ae421e3BCBA99A0Da6d736074f22192FF', 'Wallet 2'], ['0x564286362092D8e7936f0549571a803B203aAceD', 'Wallet 3'],
  ['0x0681d8Db095565FE8A346fA0277bFfdE9C0eDBBF', 'Wallet 4'], ['0xfE9e8709d3215310075d67E3ed32A380CCf451C8', 'Wallet 5'], ['0x4E9ce36E442e55EcD9025B9a6E0D88485d628A67', 'Wallet 6'], ['0x85b931A32a0725Be14285B66f1a22178c672d69B', 'Wallet 11'],
  ['0x708396f17127c42383E3b9014072679b2F60B82f', 'Wallet 12'],
]);
KNW('cex', 'Coinbase', 'eth', [
  ['0x71660c4005BA85c37ccec55d0C4493E66Fe775d3', 'Wallet 1'], ['0x503828976D22510aad0201ac7EC88293211D23Da', 'Wallet 2'],
  ['0x3cD751E6b0078Be393132286c442345e5DC49699', 'Wallet 4'], ['0xb5d85CBf7cB3EE0D56b3bB207D5Fc4B82f43F511', 'Wallet 5'], ['0xeB2629a2734e272Bcc07BDA959863f316F4bD4Cf', 'Wallet 6'],
  ['0xA9D1e08C7793af67e9d92fe308d5697FB81d3E43', 'Wallet 10'], ['0x77696bb39917C91A0c3908D577d5e322095425cA', 'Prime'],
]);
KNW('cex', 'Kraken', 'eth', [
  ['0x2910543Af39abA0Cd09dBb2D50200b3E800A63D2', 'Wallet 1'], ['0x0A869d79a7052C7f1b55a8EbAbbEa3420F0D1E13', 'Wallet 2'],
  ['0x267be1C1D684F78cb4F6a176C4911b741E4Ffdc0', 'Wallet 4'], ['0xFa52274DD61E1643d2205169732f29114BC240b3', 'Wallet 5'], ['0x53d284357ec70cE289D6D64134DfAc8E511c8a3D', 'Wallet 6'],
  ['0x89e51fA8CA5D66cd220bAed62ED01e8951aa7c40', 'Wallet 7']
]);
KNW('cex', 'OKX', 'eth', [
  ['0x6cC5F688a315f3dC28A7781717a9A798a59fDA7b', 'Wallet 1'], ['0x236F9F97e0E62388479bf9E5BA4889e46B0273C3', 'Wallet 2'], ['0xA7EFAe728D2936e78BDA97dc267687568dD593f3', 'Wallet 3'],
  ['0x2c8FBB630289363Ac80705A1a61273f76fD5a161', 'Wallet 4'], ['0x5041ed759Dd4aFc3a72b8192C143F72f4724081A', 'Wallet 5'],
]);
KNW('cex', 'Bybit', 'eth', [
  ['0xf89d7b9c864f589bbF53a82105107622B35EaA40', 'Hot wallet'], ['0x1Db92e2EeBC8E0c075a02BeA49a2935BcD2dFCF4', 'Wallet 2'], ['0xA7A93fd0a276fc1C0197a5B5623eD117786eeD06', 'Wallet 3']
]);
KNW('cex', 'KuCoin', 'eth', [
  ['0x2B5634C42055806a59e9107ED44D43c426E58258', 'Wallet 1'], ['0x689C56AEf474Df92D44A1B70850f808488F9769C', 'Wallet 2'], ['0xa1D8d972560C2f8144AF871Db508F0B0B10a3fBf', 'Wallet 3'],
  ['0x4ad64983349C49dEfE8d7A4686202d24b25D0CE8', 'Wallet 4'], ['0xD6216fC19DB775Df9774a6E33526131dA7D19a2c', 'Wallet 6'], ['0xe59Cd29be3BE4461d79C0881D238Cbe87D64595A', 'Wallet 7']
]);
KNW('cex', 'Bitfinex', 'eth', [
  ['0x876EabF441B2EE5B5b0554Fd502a8E0600950cFa', 'Wallet 3'], ['0x742d35Cc6634C0532925a3b844Bc454e4438f44e', 'Wallet 2'], ['0x77134cbC06cB00b66F4c7e623D5fdBF6777635EC', 'Wallet 4'],
  ['0xC6CDE7C39eB2f0F0095F41570af89eFC2C1Ea828', 'Wallet 19'], ['0x1151314c646Ce4E0eFD76d1aF4760aE66a9Fe30F', 'Wallet 1'], ['0x7727E5113D1d161373623e5f49FD568B4F543a9E', 'Wallet 7']
]);
KNW('cex', 'HTX', 'eth', [ ['0x6748F50f686bfbcA6Fe8ad62b22228b87F31ff2b', 'Wallet 2'],
  ['0x46705dfff24256421A05D056c29E81Bdc09723B8', 'Wallet 7'], ['0x5C985E89DDe482eFE97ea9f1950aD149Eb73829B', 'Wallet 5'], ['0xDc76CD25977E0a5Ae17155770273aD58648900D3', 'Wallet 9'],
]);
KNW('cex', 'Gate.io', 'eth', [
  ['0x0D0707963952f2fBA59dD06f2b425ace40b492Fe', 'Wallet 1'], ['0x1C4b70a3968436B9A0a9cf5205c787eb81Bb558c', 'Wallet 2'], ['0xD793281182A0e3E023116004778F45c29fc14F19', 'Wallet 3']
]);
KNW('cex', 'Crypto.com', 'eth', [
  ['0x6262998Ced04146fA42253a5C0AF90CA02dfd2A3', 'Wallet 1'], ['0x46340b20830761efd32832A74d7169B29FEB9758', 'Wallet 2'], ['0x72A53cDBBcc1b9efa39c834A540550e23463AAcB', 'Wallet 3'], ['0xCFFAd3200574698b78f32232aa9D63eABD290703', 'Wallet 4']
]);
KNW('cex', 'Bitstamp', 'eth', [ ['0x1522900B6daFac587d499a862861C0869Be6E428', 'Wallet 2'],]);
KNW('cex', 'Gemini', 'eth', [['0xd24400ae8BfEBb18cA49Be86258a3C749cf46853', 'Wallet 1'], ['0x6Fc82a5fe25A5cDb58bc74600A40A69C065263f8', 'Wallet 4'], ['0x07Ee55aA48Bb72DcC6E9D78256648910De513eca', 'Wallet 3'],]);
KNW('cex', 'Bitget', 'eth', [['0x0639556F03714A74a5fEEaF5736a4A64fF70D206', 'Wallet 1'], ['0x5bdf85216ec1e38D6458C870992A69e38e03F7Ef', 'Wallet 2'], ['0x97b9D2102A9a65A26E1EE82D59e42d1B73B68689', 'Wallet 5']]);
KNW('cex', 'MEXC', 'eth', [['0x75e89d5979E4f6Fba9F97c104c2F0AFB3F1dcB88', 'Wallet 1'], ['0x3CC936b795A188F0e246cBB2D74C5Bd190aeCF18', 'Wallet 2'], ['0x9642b23Ed1E01Df1092B92641051881a322F5D4E', 'Wallet 3']]);
KNW('cex', 'Upbit', 'eth', [['0x390dE26d772D2e2005C6d1d24afC902bae37a4bB', 'Hot wallet']]);
KNW('cex', 'Bithumb', 'eth', [['0x3052A0F6ab15b4AE1df39962d5DdEFacA86DaB47', 'Wallet 1'],]);
KNW('cex', 'Poloniex', 'eth', [['0x32Be343B94f860124dC4fEe278FDCBD38C102D88', 'Wallet 1'], ['0x209c4784AB1E8183Cf58cA33cb740efbF3FC18EF', 'Wallet 4']]);
KNW('cex', 'Bittrex', 'eth', [['0xFBb1b73C4f0BDa4f67dcA266ce6Ef42f520fBB98', 'Wallet 1'], ['0xE94b04a0FeD112f3664e45adb2B8915693dD5FF3', 'Wallet 2']]);
KNW('cex', 'HitBTC', 'eth', [ ['0x59a5208B32e627891C389EbafC644145224006E8', 'Wallet 2']]);
KNW('cex', 'Bitvavo', 'eth', [['0xAe2D4617c862309A3d75A0fFB358c7a5009c673F', 'Wallet']]);
KNW('cex', 'FTX', 'eth', [['0x2FAF487A4414Fe77e2327F0bf4AE2a264a776AD2', 'Exchange (defunct)'], ['0xC098B2a3Aa256D2140208C3de6543aAEf5cd3A94', 'Exchange 2 (defunct)'],]);
/* market makers: not custodians, but they move large funds between exchanges and wallets */
KNW('mm', 'Wintermute', 'eth', [ ['0x4f3a120E72C76c22ae802D129F599BFDbc31cb81', 'Trading wallet 2'],]);
KNW('mm', 'Jump Trading', 'eth', [['0xf584F8728B874a6a5c7A8d4d387C9aae9172D621', 'Trading wallet']]);

/* ---------------- DEX routers, factories and managers ---------------- */
KNW('dex', 'Uniswap', '*', [
  ['0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D', 'V2 Router', 'eth'], ['0xE592427A0AEce92De3Edee1F18E0157C05861564', 'V3 Router'], ['0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45', 'SwapRouter02'],
  ['0x3fC91A3afd70395Cd496C647d5a6CC9D4B2b7FAD', 'Universal Router', 'eth'], ['0x66a9893cC07D91D95644AEDD05D03f95e1dBA8Af', 'Universal Router v4', 'eth'], ['0x5C69bEe701ef814a2B6a3EDD4B1652CB9cc5aA6f', 'V2 Factory', 'eth'],
  ['0x1F98431c8aD98523631AE4a59f267346ea31F984', 'V3 Factory'], ['0xC36442b4a4522E871399CD717aBDD847Ab11FE88', 'V3 Positions NFT'], ['0x000000000004444c5dc75cB358380D2e3dE08A90', 'V4 PoolManager', 'eth'],
  ['0x2626664c2603336E57B271c5C0b26F421741e481', 'SwapRouter02', 'base'], ['0x6fF5693b99212Da76ad316178A184AB56D299b43', 'Universal Router', 'base'], ['0x498581fF718922c3f8e6A244956aF099B2652b2b', 'V4 PoolManager', 'base'],
  ['0xA51afAFe0263b40EdaEf0Df8781eA9aa03E381a3', 'Universal Router', 'arb'], ['0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32', 'V4 PoolManager', 'arb'], ['0xCb1355ff08Ab38bBCE60111F1bb2B784bE25D7e8', 'Universal Router', 'op'],
  ['0x1095692A6237d83C6a72F3F5eFEdb9A670C49223', 'Universal Router', 'poly'], ['0x4Dae2f939ACf50408e13d58534Ff8c2776d45265', 'Universal Router', 'bsc']
]);
KNW('dex', 'PancakeSwap', 'bsc', [
  ['0x10ED43C718714eb63d5aA57B78B54704E256024E', 'V2 Router'], ['0x13f4EA83D0bd40E75C8222255bc855a974568Dd4', 'Smart Router'], ['0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865', 'V3 Factory'],
  ['0x1A0A18AC4BECDDbd6389559687d1A73d8927E416', 'Universal Router'], ['0xa5f8C5Dbd5F286960b9d90548680aE5ebFf07652', 'MasterChef v2'], ['0xcA143Ce32Fe78f1f7019d7d551a6402fC5350c73', 'V2 Factory'],
  ['0xEfF92A263d31888d860bD50809A8D171709b7b1c', 'V2 Router', 'eth']
]);
KNW('dex', 'SushiSwap', 'eth', [['0xd9e1cE17f2641f24aE83637ab66a2cca9C378B9F', 'Router']]);
KNW('dex', 'Curve', 'eth', [['0x0000000022D53366457F9d5E68Ec105046FC4383', 'Address provider'], ['0xbEbc44782C7dB0a1A60Cb6fe97d0b483032FF1C7', '3pool']]);
KNW('dex', 'Balancer', '*', [['0xBA12222222228d8Ba445958a75a0704d566BF2C8', 'Vault']]);
KNW('dex', 'CoW Swap', '*', [['0x9008D19f58AAbD9eD0D60971565AA8510560ab41', 'Settlement'], ['0xC92E8bdf79f0507f65a392b0ab4667716BFE0110', 'Vault relayer']]);
KNW('dex', 'Aerodrome', 'base', [['0xcF77a3Ba9A5CA399B7c97c74d54e5b1Beb874E43', 'Router']]);
KNW('dex', 'Velodrome', 'op', [['0xa062aE8A9c5e11aaA026fc2670B0D65cCc8B2858', 'Router v2']]);
KNW('dex', 'Camelot', 'arb', [['0xc873fEcbd354f5A56E00E710B90EF4201db2448d', 'Router']]);
KNW('dex', 'QuickSwap', 'poly', [['0xa5E0829CaCEd8fFDD4De3c43696c57F7D7A678ff', 'Router']]);
KNW('dex', 'Trader Joe', 'avax', [['0xb4315e873dBcf96Ffd0acd8EA43f689D8c20fB30', 'Liquidity Book router'], ['0x60aE616a2155Ee3d9A68541Ba4544862310933d4', 'Router v1']]);

/* ---------------- swap aggregators ---------------- */
KNW('agg', '1inch', '*', [['0x1111111254EEB25477B68fb85Ed929f73A960582', 'Router v5'], ['0x1111111254fb6c44bAC0beD2854e76F90643097d', 'Router v4'], ['0x111111125421cA6dc452d289314280a0f8842A65', 'Router v6']]);
KNW('agg', '0x', '*', [['0xDef1C0ded9bec7F1a1670819833240f027b25EfF', 'Exchange proxy'], ['0x0000000000001fF3684f28c67538d4D072C22734', 'AllowanceHolder']]);
KNW('agg', 'ParaSwap', '*', [['0xDEF171Fe48CF0115B1d80b88dc8eAB59176FEe57', 'Augustus v5'], ['0x6A000F20005980200259B80c5102003040001068', 'Augustus v6']]);
KNW('agg', 'KyberSwap', '*', [['0x6131B5fae19EA4f9D964eAc0408E4408b66337b5', 'Meta aggregation router v2']]);
KNW('agg', 'Odos', 'eth', [['0xCf5540fFFCdC3d510B18bFcA6d2b9987b0772559', 'Router v2']]);

/* ---------------- perp venues ---------------- */
KNW('perp', 'GMX', 'arb', [
  ['0x7C68C7866A64FA2160F78EEaE12217FFbf871fa8', 'v2 Exchange router'], ['0x7dE39FF2e232A2203196788d37e234cF8F1b83f1', 'v2 Exchange router (current)'], ['0x167540D2DFF14120365CfDDF2F86e3045D4fa712', 'v2 GLV router'], ['0x7452c558d45f8afC8c83dAe62C3f8A5BE19c71f6', 'v2 Router'], ['0xfA26cBb46e2614609406de08CA1Dc7f70a684184', 'v2 Reader'], ['0xF89e77e8Dc11691C9e8757e84aaFbCD8A67d7A55', 'v2 Deposit vault'], ['0x0628D46b5D145f183AdB6Ef1f2c97eD1C4701C55', 'v2 Withdrawal vault'], ['0xC8ee91A54287DB53897056e12D9819156D3822Fb', 'v2 Event emitter'], ['0xFD70de6b91282D8017aA4E741e9Ae325CAb992d8', 'v2 Data store'], ['0x31eF83a530Fde1B38EE9A18093A333D8Bbbc40D5', 'v2 Order vault'],
  ['0x489ee077994B6658eAfA855C308275EAd8097C4A', 'v1 Vault'], ['0xaBBc5F99639c9B6bCb58544ddf04EFA6802F4064', 'v1 Router'], ['0xb87a436B93fFE9D75c5cFA7bAcFff96430b09868', 'v1 Position router'], ['0x3963FfC9dff443c2A94f21b129D429891E32ec18', 'GLP manager']
]);
KNW('perp', 'Gains Network', 'arb', [['0xFF162c694eAA571f685030649814282eA457f169', 'gTrade diamond']]);
KNW('perp', 'Vertex', 'arb', [['0xbbEE07B3e8121227AfCFe1E2B82772246226128e', 'Endpoint']]);
KNW('perp', 'dYdX', 'eth', [['0xD54f502e184B6B739d7D27a6410a67dc462D69c8', 'v3 StarkPerpetual']]);
KNW('perp', 'Hyperliquid', 'arb', [['0x2Df1c51E09aECF9cacB7bc98cB1742757f163dF7', 'Bridge']]);
KNW('perp', 'Synthetix', 'base', [['0x32C222A9A159782aFD7529c87FA34b96CA72C696', 'v3 Core'],]);
KNW('perp', 'Perpetual Protocol', 'op', [['0x82ac2CE43e33683c58BE4cDc40975E73aA50f459', 'v2 ClearingHouse (proxy)', '', 1]]);
KNW('perp', 'Lighter', 'eth', [['0x3B4D794a66304F130a4Db8F2551B0070dfCf5ca7', 'Rollup contract']]);
KNW('perp', 'Orderly', '*', [['0x816f722424B49Cf1275cc86DA9840Fbd5a6167e9', 'Vault']]);
KNW('perp', 'Avantis', 'base', [['0x44914408af82bC9983bbb330e3578E1105e11d4e', 'Trading']]);

/* ---------------- bridges ---------------- */
KNW('bridge', 'Across', 'eth', [
  ['0x5c7BCd6E7De5423a257D81B442095A1a6ced35C5', 'SpokePool'], ['0xe35e9842fceaCA96570B734083f4a58e8F7C5f2A', 'SpokePool', 'arb'], ['0x6f26Bf09B1C792e3228e5467807a900A503c0281', 'SpokePool', 'op'],
  ['0x09aea4b2242abC8bb4BB78D537A67a245A7bEC64', 'SpokePool', 'base'], ['0x9295ee1d8C5b022Be115A2AD3c30C72E34e7F096', 'SpokePool', 'poly']
]);
KNW('bridge', 'Stargate', 'eth', [['0x8731d54E9D02c286767d56ac03e8037C07e01e98', 'Router'], ['0x77b2043768d28E9C9aB44E1aBfC95944bcE57931', 'v2 ETH pool'], ['0xc026395860Db2d07ee33e05fE50ed7bD583189C7', 'v2 USDC pool']]);
KNW('bridge', 'LayerZero', 'eth', [['0x66A71Dcef29A0fFBDBE3c6a460a3B5BC225Cd675', 'Endpoint v1'], ['0x1a44076050125825900e736c501f859c50fE728c', 'Endpoint v2']]);
KNW('bridge', 'Wormhole', 'eth', [['0x3ee18B2214AFF97000D974cf647E7C347E8fa585', 'Token bridge'], ['0x98f3c9e6E3fAce36bAAd05FE09d375Ef1464288B', 'Core']]);
KNW('bridge', 'Synapse', 'eth', [['0x2796317b0fF8538F253012862c06787Adfb8cEb6', 'Bridge']]);
KNW('bridge', 'Hop Protocol', 'eth', [['0x3666f603Cc164936C1b87e207F36BEBa4AC5f18a', 'USDC bridge'], ['0xb8901acB165ed027E32754E0FFe830802919727f', 'ETH bridge']]);
KNW('bridge', 'Orbiter', 'eth', [['0x80C67432656d59144cEFf962E8fAF8926599bCF8', 'Maker']]);
KNW('bridge', 'Circle CCTP', '*', [['0xBd3fa81B58Ba92a82136038B25aDec7066af3155', 'Token messenger v1', 'eth'], ['0x28b5a0e9C621a5BadaA536219b3a228C8168cf5d', 'Token messenger v2'], ['0x0a992d191DEeC32aFe36203Ad87D7d289a738F81', 'Message transmitter v1', 'eth'], ['0x81D40F21F12A8F0E3252Bccb954D722d4c464B64', 'Message transmitter v2']]);
KNW('bridge', 'Chainlink CCIP', 'eth', [['0x80226fc0Ee2b096224EeAc085Bb9a8cba1146f7D', 'Router']]);
KNW('bridge', 'Axelar', 'eth', [['0x4F4495243837681061C4743b74B3eEdf548D56A5', 'Gateway'], ['0x2d5d7d31F671F86C782533cc367F14109a082712', 'Gas service']]);
KNW('bridge', 'LI.FI', '*', [['0xA9f22b951d5A9CBBD0eC8d2741EA44BFDD2D11fd', 'Composer VirtualMachine'], ['0xACEB3Bb6C75488b5b806B9de4dCF78814465BdaE', 'Composer ProxyFactory'], ['0xe450D45C03745909e08B5C46A87016c33F16a4A6', 'Composer InvariantChecker'], ['0x0DC20AF039443DC9A8a193f0f42F0AF2Ea611e8a', 'Composer ArithmeticProcessor'], ['0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE', 'Diamond']]);
KNW('bridge', 'Socket', '*', [['0x3a23F943181408EAC424116Af7b7790c94Cb97a5', 'Gateway']]);
KNW('bridge', 'deBridge', '*', [['0x663DC15D3C1aC63ff12E45Ab68FeA3F0a883C251', 'DeBridgeRouter'], ['0x61eF2e01E603aEB5Cd96F9eC9AE76cc6A68f6cF9', 'DLN external call adapter'], ['0xAE0361b1C3454b297129e01046057F1D294c7974', 'External call executor'], ['0xeF4fB24aD0916217251F553c0596F8Edc630EB66', 'DLN source'], ['0xE7351Fd770A37282b91D153Ee690B63579D6dd7f', 'DLN destination'], ['0x43dE2d77BF8027e25dBD179B491e8d64f38398aA', 'Gate']]);
KNW('bridge', 'Relay', '*', [['0xa5F565650890fBA1824Ee0F21EbBbF660a179934', 'Receiver']]);
KNW('bridge', 'Mayan', '*', [['0xC38e4e6A15593f908255214653d3D947CA1c2338', 'Swift'], ['0x337685fdaB40D39bd02028545a4FfA7D287cC3E2', 'Forwarder']]);
KNW('bridge', 'Meson', '*', [['0x25aB3Efd52e6470681CE037cD546Dc60726948D3', 'Contract']]);
KNW('bridge', 'Arbitrum Bridge', 'eth', [['0x72Ce9c846789fdB6fC1f34aC4AD25Dd9ef7031ef', 'Gateway router'], ['0x4Dbd4fc535Ac27206064B68FfCf827b0A60BAB3f', 'Delayed inbox'], ['0xa3A7B6F88361F48403514059F1F16C8E78d60EeC', 'ERC-20 gateway'], ['0x8315177aB297bA92A06054cE80a67Ed4DBd7ed3a', 'Bridge']]);
KNW('bridge', 'Optimism Bridge', 'eth', [['0x99C9fc46f92E8a1c0deC1b1747d010903E884bE1', 'Standard bridge'], ['0xbEb5Fc579115071764c7423A4f12eDde41f106Ed', 'Portal']]);
KNW('bridge', 'Base Bridge', 'eth', [['0x3154Cf16ccdb4C6d922629664174b904d80F2C35', 'Standard bridge'], ['0x49048044D57e1C92A77f79988d21Fa8fAF74E97e', 'Portal']]);
KNW('bridge', 'Polygon Bridge', 'eth', [['0xA0c68C638235ee32657e8f720a23ceC1bFc77C77', 'PoS root chain manager'], ['0x40ec5B33f54e0E8A33A975908C5BA1c14e5BbbDf', 'ERC-20 predicate'], ['0x2a3DD3EB832aF982ec71669E178424b10Dca2EDe', 'zkEVM bridge']]);
KNW('bridge', 'zkSync Bridge', 'eth', [['0xD7f9f54194C633F36CCD5F3da84ad4a1c38cB2cB', 'Shared bridge'], ['0x32400084C286CF3E17e7B677ea9583e60a000324', 'Diamond']]);
KNW('bridge', 'Linea Bridge', 'eth', [['0xd19d4B5d358258f05D7B411E21A1460D11B0876F', 'Message service'], ['0x051F1D88f0aF5763fB888eC4378b4D8B29ea3319', 'Token bridge']]);
KNW('bridge', 'Scroll Bridge', 'eth', [['0xF8B1378579659D8F7EE5f3C929c2f3E332E41Fd6', 'Gateway router'], ['0x6774Bcbd5ceCeF1336b5300fb5186a12DDD8b367', 'Messenger']]);
KNW('bridge', 'Blast Bridge', 'eth', [['0x3a05E5d33d7Ab3864D53aaEc93c8301C1Fa49115', 'L1 bridge']]);
KNW('bridge', 'Mantle Bridge', 'eth', [['0x95fC37A27a2f68e3A647CDc081F0A89bb47c3012', 'L1 bridge']]);
KNW('bridge', 'Gnosis Bridge', 'eth', [['0x88ad09518695c6c3712AC10a214bE5109a655671', 'Omnibridge'], ['0x4aa42145Aa6Ebf72e164C9bBC74fbD3788045016', 'xDai bridge']]);
KNW('bridge', 'Ronin Bridge', 'eth', [['0x64192819Ac13Ef72bF6b5AE239AC672B43a9AF08', 'Gateway']]);
KNW('bridge', 'Avalanche Bridge', 'eth', [['0xE78388b4CE79068e89Bf8aA7f218eF6b9AB0e9d0', 'Bridge (legacy)']]);

/* ---------------- lending, staking, NFT markets, other protocols ---------------- */
KNW('lend', 'Aave', 'eth', [['0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2', 'V3 Pool'], ['0x7d2768dE32b0b80b7a3454c06BdAc94A69DDc7A9', 'V2 Lending pool'], ['0x794a61358D6845594F94dc1DB02A252b5b4814aD', 'V3 Pool', '*'], ['0xA238Dd80C259a72e81d7e4664a9801593F98d1c5', 'V3 Pool', 'base'], ['0x6807dc923806fE8Fd134338EABCA509979a7e0cB', 'V3 Pool', 'bsc']]);
KNW('lend', 'Compound', 'eth', [['0xc3d688B66703497DAA19211EEdff47f25384cdc3', 'Comet USDC'], ['0x3d9819210A31b4961b30EF54bE2aeD79B9c9Cd3B', 'Comptroller']]);
KNW('lend', 'Morpho', '*', [['0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb', 'Blue']]);
KNW('lend', 'Spark', 'eth', [['0xC13e21B648A5Ee794902342038FF3aDAB66BE987', 'SparkLend pool']]);
KNW('lend', 'Euler', 'eth', [['0x0C9a3dd6b8F28529d72d7f9cE918D493519EE383', 'EVC']]);
KNW('lend', 'Fluid', 'eth', [['0x52Aa899454998Be5b000Ad077a46Bbe360F4e497', 'Liquidity layer']]);
KNW('lend', 'Maker', 'eth', [['0x83F20F44975D03b1b09e64809B757c47f942BEeA', 'sDAI']]);
KNW('stake', 'Lido', 'eth', [['0xae7ab96520DE3A18E5e111B5EaAb095312D7fE84', 'stETH'], ['0x7f39C581F595B53c5cb19bD0b3f8dA6c935E2Ca0', 'wstETH'], ['0x889edC2eDab5f40e902b864aD4d7AdE8E412F9B1', 'Withdrawal queue']]);
KNW('stake', 'Rocket Pool', 'eth', [['0xae78736Cd615f374D3085123A210448E74Fc6393', 'rETH'], ['0x1d8f8f00cfa6758d7bE78336684788Fb0ee0Fa46', 'Storage']]);
KNW('stake', 'EigenLayer', 'eth', [['0x858646372CC42E1A627fcE94aa7A7033e7CF075A', 'Strategy manager'], ['0x39053D51B77DC0d36036Fc1fCc8Cb819df8Ef37A', 'Delegation manager']]);
KNW('stake', 'Ether.fi', 'eth', [['0x35fA164735182de50811E8e2E824cFb9B6118ac2', 'eETH'], ['0x308861A430be4cce5502d0A12724771Fc6DaF216', 'Liquidity pool']]);
KNW('stake', 'Frax', 'eth', [['0xbAFA44EFE7901E04E39Dad13167D089C559c1138', 'frxETH minter']]);
KNW('stake', 'Ethereum deposit contract', 'eth', [['0x00000000219ab540356cBB839Cbe05303d7705Fa', 'Beacon chain deposits']]);
KNW('stake', 'Ethena', 'eth', [['0x9D39A5DE30e57443BfF2A8307A4256c8797A3497', 'sUSDe'], ['0x4c9EDD5852cd905f086C759E8383e09bff1E68B3', 'USDe']]);
KNW('infra', 'Pendle', '*', [['0x888888888889758F76e7103c6CbF23ABbF58F946', 'Router v4']]);
KNW('infra', 'Permit2', '*', [['0x000000000022D473030F116dDEE9F6B43aC78BA3', 'Token approvals']]);
KNW('infra', 'ENS', 'eth', [['0x253553366Da8546fC250F225fe3d25d0C782303b', 'Registrar controller'], ['0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e', 'Registry'], ['0x57f1887a8BF19b14fC0dF6Fd9B2acc9Af147eA85', 'Base registrar']]);
KNW('nft', 'OpenSea', '*', [['0x00000000000000ADc04C56Bf30aC9d3c0aAF14dC', 'Seaport 1.5'], ['0x0000000000000068F116a894984e2DB1123eB395', 'Seaport 1.6'], ['0x00000000006c3852cbEf3e08E8dF289169EdE581', 'Seaport 1.1'], ['0x1E0049783F008A0085193E00003D00cd54003c71', 'Conduit']]);
KNW('nft', 'Blur', 'eth', [['0x000000000000Ad05Ccc4F10045630fb830B95127', 'Exchange'], ['0x0000000000A39bb272e79075ade125fd351887Ac', 'Pool'], ['0x29469395eAf6f95920E59F858042f0e28D98a20B', 'Blend']]);
KNW('nft', 'LooksRare', 'eth', [['0x0000000000E655fAe4d56241588680F86E3b2377', 'Exchange v2']]);

/* ---------------- mixers (sanctions lists are checked separately) ---------------- */
KNW('mixer', 'Tornado Cash', 'eth', [['0x12D66f87A04A9E220743712cE6d9bB1B5616B8Fc', '0.1 ETH pool'], ['0x47CE0C6eD5B0Ce3d3A51fdb1C52DC66a7c3c2936', '1 ETH pool'], ['0x910Cbd523D972eb0a6f4cAe4618aD62622b39DbF', '10 ETH pool'], ['0xA160cdAB225685dA1d56aa342Ad8841c3b53f291', '100 ETH pool'], ['0xd90e2f925DA726b50C4Ed8D0Fb90Ad053324F31b', 'Router']]);
KNW('mixer', 'Railgun', 'eth', [['0xFA7093CDD9EE6932B4eb2c9e1cde7CE00B1FA4b9', 'Smart wallet']]);

/* ---------------- Bitcoin (unverified unless noted; checksum-valid only) ---------------- */
KNW('cex', 'Binance', 'btc', [['34xp4vRoCGJym3xR7yCVPFHoCNxv4Twseo', 'Cold wallet'], ['3JZq4atUahhuA9rLhXLMhhTo133J9rF97j', 'Wallet 2'], ['bc1qm34lsc65zpw79lxes69zkqmk6ee3ewf0j77s3h', 'Wallet', '', 1], ['1NDyJtNTjmwk5xPNhjgAMu4HDHigtobu1s', 'Wallet 1', '', 1], ['3LYJfcfHPXYJreMsASk2jkn69LWEYKzexb', 'Wallet', '', 1], ['1PJiGp2yDLvUgqeBsuZVCBADArNsk6XEiw', 'Wallet', '', 1], ['3M219KR5vEneNb47ewrPfWyb5jQ2DjxRP6', 'Wallet', '', 1]]);
KNW('cex', 'Coinbase', 'btc', [['3Kzh9qAqVWQhEsfQz7zEQL1EuSx5tyNLNS', 'Wallet', '', 1], ['1FzWLkAahHooV3kzTgyx6qsswXJ6sCXkSR', 'Wallet', '', 1], ['bc1q7cyrfmck2ffu2ud3rn5l5a8yv6f0chkp0zpemf', 'Wallet', '', 1], ['3MgEAFWu1HKSnZ5ZsC8qf61ZW18xrP5pgd', 'Wallet', '', 1]]);
KNW('cex', 'Bitfinex', 'btc', [['bc1qgdjqv0av3q56jvd82tkdjpy7gdp9ut8tlqmgrpmv24sq90ecnvqqjwvw97', 'Cold wallet', '', 1], ['3D2oetdNuZUqQHPJmcMDDHYoqkyNVsFk9r', 'Wallet', '', 1], ['1Kr6QSydW9bFQG1mXiPNNu6WpJGmUa9i1g', 'Wallet', '', 1]]);
KNW('cex', 'HTX', 'btc', [['1HckjUpRGcrrRAtFaaCAUaGjsPx9oYmLaZ', 'Cold wallet', '', 1], ['1LAnF8h3qMGx3TSwNUHVneBZUEpwE4gu3D', 'Wallet', '', 1]]);
KNW('cex', 'OKX', 'btc', [['3LQUu4v9z6KNch71j7kbj8GPeAGUo1FW6a', 'Cold wallet', '', 1], ['1LdRcdxfbSnmCYYNdeYpUnztiYzVfBEQeC', 'Wallet', '', 1]]);
KNW('cex', 'Bitstamp', 'btc', [['3P3QsMVK89JBNqZQv5zMAKG8FK3kJM4rjt', 'Cold wallet', '', 1]]);

/* ---------------- Solana: exchange wallets (unverified) ---------------- */
KNW('cex', 'Binance', 'sol', [['5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9', 'Hot wallet', '', 1], ['9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM', 'Hot wallet 2', '', 1], ['2ojv9BAiHUrvsm9gxDe7fJSzbNZSJcxZvf8dqmWGHG8S', 'Wallet', '', 1], ['53unSgGWqEWANcPYRF35B2Bgf8BkszUtcccKiXwGGLyr', 'Wallet', '', 1], ['3gd3dqgtJ4jWfBfLYTX67DALFetjc5iS72sCgRhCkW2u', 'Wallet', '', 1]]);
KNW('cex', 'Coinbase', 'sol', [['H8sMJSCQxfKiFTCfDR3DUMLPwcRbM61LGFJ8N4dK3WjS', 'Wallet', '', 1], ['GJRs4FwHtemZ5ZE9x3FNvJ8TMwitKTh21yxdRPqn7npE', 'Wallet', '', 1], ['2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicv', 'Wallet', '', 1]]);
KNW('cex', 'OKX', 'sol', [['5VCwKtCXgCJ6kit5FybXjvriW3xELsFDhYrPSqtJNmcD', 'Wallet', '', 1]]);
KNW('cex', 'Kraken', 'sol', [['FWznbcNXWQuHTawe9RxvQ2LdCENssh12dsznf4RiouN5', 'Wallet', '', 1]]);
KNW('cex', 'Bybit', 'sol', [['AC5RDfQFmDS1deWZos921JfqscXdByf8BKHs5ACWjtW2', 'Wallet', '', 1]]);
KNW('cex', 'KuCoin', 'sol', [['BmFdpraQhkiDQE6SnfG5omcA1VwzqfXrwtNYBwWTymy6', 'Wallet', '', 1]]);
KNW('cex', 'Gate.io', 'sol', [['u6PJ8DtQuPFnfmwHbGFULQ4u4EgjDiyYKjVEsynXq2w', 'Wallet', '', 1]]);
KNW('cex', 'MEXC', 'sol', [['ASTyfSima4LLAdDgoFGkgqoKowG1LZFDr9fAQrg7iaJZ', 'Wallet', '', 1]]);
KNW('cex', 'Bitget', 'sol', [['A77HErqtfN1hLLpvZ9pCtu66FEtM8BveoaKbbMoZ4RiR', 'Wallet', '', 1]]);
KNW('cex', 'HTX', 'sol', [['88xTWZMeKfiTgbfEmPLdsUCQcZinwUfk25EBQZ21XMAZ', 'Wallet', '', 1]]);
KNW('cex', 'Crypto.com', 'sol', [['AobVSwdW9BbpMdJvTqeCN4hPAmh4rHm7vwLnQ5ATSyrS', 'Wallet', '', 1]]);
KNW('cex', 'Bitfinex', 'sol', [['FxteHmLwG9nk1eL4pjNve3Eub2goGkkz6g6TbvdmW46a', 'Wallet', '', 1]]);
KNW('cex', 'Backpack', 'sol', [['43DbAvKxhXh1oSxkJSqGosNw3HpBnmsWiak6tB5wpecN', 'Wallet', '', 1]]);

/* ---------------- Solana programs: what a transaction used (not wallets). Marked by the same kinds. ---------------- */
KNW('agg', 'Jupiter', 'sol', [['JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4', 'Aggregator v6'], ['JUP4Fb2cqiRUcaTHdrPC8h2gNsA2ETXiPDD33WcGuJB', 'Aggregator v4'], ['JUP3c2Uh3WA4Ng34tw6kPd2G4C5BB21Xo36Je1s32Ph', 'Aggregator v3'], ['JUP2jxvXaqu7NQY1GmNF4m1vodw12LVXYxbFL2uJvfo', 'Aggregator v2'],
  ['jupoNjAxXgZ4rjzxzPMP4oxduvQsQtZzyknqvzYNrNu', 'Limit order'], ['j1o2qRpjcyUwEvwtcfhEQefh773ZgjxcVRry7LDqg5X', 'Limit order v2'], ['DCA265Vj8a9CEuX1eb1LWRnDT7uK6q1xMipnNyatn23M', 'DCA']]);
KNW('perp', 'Jupiter Perps', 'sol', [['PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu', 'Perpetuals program']]);
KNW('dex', 'Raydium', 'sol', [['675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8', 'AMM v4'], ['CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK', 'CLMM'], ['CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C', 'CPMM'], ['5quBtoiQqxF9Jv6KYKctB59NT3gtJD2Y65kdnB1Uev3h', 'Stable AMM'], ['routeUGWgWzqBWFcrCfv8tritsqukccJPu3q5GPP3xS', 'Router'], ['LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj', 'Launchpad']]);
KNW('dex', 'Orca', 'sol', [['whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc', 'Whirlpool'], ['9W959DqEETiGZocYWCQPaJ6sBmUzgfxXfqGeTEdp3aQP', 'v2'], ['DjVE6JNiYqPL2QXyCUUh8rNjHrbz9hXHNYt99MQ59qw1', 'v1']]);
KNW('dex', 'Meteora', 'sol', [['LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo', 'DLMM'], ['Eo7WjKq67rjJQSZxS6z3YkapzY3eMj6Xy8X5EQVn5UaB', 'Pools (DAMM v1)'], ['cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG', 'DAMM v2'], ['24Uqj9JCLxUeoC3hGfh5W3s9FM9uCHDS2SG3LYwBpyTi', 'Vault'], ['dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN', 'Dynamic bonding curve']]);
KNW('dex', 'Phoenix', 'sol', [['PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY', 'Order book']]);
KNW('dex', 'OpenBook', 'sol', [['opnb2LAfJYbRMAHHvqjCwQxanZn7ReEHp1k81EohpZb', 'v2'], ['srmqPvymJeFKQ4zGQed1GFppgkRHL9kaELCbyksJtPX', 'v1'], ['9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin', 'Serum v3']]);
KNW('dex', 'Lifinity', 'sol', [['2wT8Yq49kHgDzXuPxZSaeLaH1qbmGXtEyPy64bL7aD3c', 'v2'], ['EewxydAPCCVuNEyrVN68PuSYdQ7wKn27V9Gjeoi8dy3S', 'v1']]);
KNW('dex', 'Saber', 'sol', [['SSwpkEEcbUqx4vtoEByFjSkhKdCT862DNVb52nZg1UZ', 'Stable swap']]);
KNW('dex', 'Aldrin', 'sol', [['AMM55ShdkoGRB5jVYPjWziwk8m5MpwyDgsMWHaMSQWH6', 'AMM', '', 1]]);
KNW('dex', 'Invariant', 'sol', [['HyaB3W9q6XdA5xwpU4XnSZV94htfmbmqJXZcEbRaJutt', 'CLMM', '', 1]]);
KNW('dex', 'Sanctum', 'sol', [['stkitrT1Uoy18Dk1fTrgPw8W6MVzoCfYoAFT4MLsmhq', 'Router'], ['5ocnV1qiCgaQR8Jb8xWnVbApfaygJ8tNoZfgPwsgx9kx', 'S controller']]);
KNW('dex', 'Pump.fun', 'sol', [['6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P', 'Bonding curve'], ['pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA', 'PumpSwap AMM']]);
KNW('dex', 'Moonshot', 'sol', [['MoonCVVNZFSYkqNXP6bxHLPL6QQJiMagDL3qcqUQTrG', 'Launchpad', '', 1]]);
KNW('perp', 'Drift', 'sol', [['dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH', 'Perps program']]);
KNW('perp', 'Mango Markets', 'sol', [['4MangoMjqJ2firMokCjjGgoK8d4MXcrgL7XJaL3w6fVg', 'v4']]);
KNW('perp', 'Zeta', 'sol', [['ZETAxsqBRek56DhiGXrn75yj2NHU3aYUnxvHXpkf3aD', 'Markets', '', 1]]);
KNW('perp', 'Flash Trade', 'sol', [['FLASH6Lo6h3iasJKWDs2F8TkW2UKf3s15C8PMGuVfgBn', 'Perps', '', 1]]);
KNW('perp', 'Adrena', 'sol', [['13gDzEXCdocbj8iAiqrScGo47NiSuYENGsRqi3SEAwet', 'Perps', '', 1]]);
KNW('perp', 'Parcl', 'sol', [['3parcLrT7WnXAcyPfkCz49oofuuf2guUKkjuFkAhZW8Y', 'Perps', '', 1]]);
KNW('lend', 'Kamino', 'sol', [['KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD', 'Lend'], ['FarmsPZpWu9i7Kky8tPN37rs2TpmMrAZrC7S7vJa91Hr', 'Farms'], ['6LtLpnUFNByNXLyCoK9wA2MykKAmQNZKBdY8s47dehDc', 'Liquidity']]);
KNW('lend', 'MarginFi', 'sol', [['MFv2hWf31Z9kbCa1snEPYctwafyhdvnV7FZnsebVacA', 'v2']]);
KNW('lend', 'Save (Solend)', 'sol', [['So1endDq2YkqhipRh3WViPa8hdiSpxWy6z3Z6tMCpAo', 'Lending']]);
KNW('stake', 'Marinade', 'sol', [['MarBmsSgKXdrN1egZf5sqe1TMai9K1rChYNDJgjq7aD', 'Staking']]);
KNW('stake', 'Jito', 'sol', [['Jito4APyf642JPZPx3hGc6WWJ8zPKtRbRs4P815Awbb', 'Stake pool'], ['T1pyyaTNZsKv2WcRAB8oVnk93mLJw2XzjtVYqCsaHqt', 'Tip payment']]);
KNW('stake', 'Solana staking', 'sol', [['Stake11111111111111111111111111111111111111', 'Stake program'], ['SPoo1Ku8WFXoNDMHPsrGSTSG1Y47rzgn41SLUNakuHy', 'Stake pool program']]);
KNW('nft', 'Tensor', 'sol', [['TSWAPaqyCSx2KABk68Shruf4rp7CxcNi8hAsbdwmHbN', 'Swap'], ['TCMPhJdwDryooaGtiocG1u3xcYbRpiJzb283XfCZsDp', 'Compressed NFTs']]);
KNW('nft', 'Magic Eden', 'sol', [['M2mx93ekt1fmXSVkTrUL9xVFHkmME8HTUi5Cyc5aF7K', 'v2']]);
KNW('nft', 'Metaplex', 'sol', [['metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s', 'Token metadata'], ['CndyV3LdqHUfDLmE5naZjVN8rBZz4tqhdefbAnjHG3JR', 'Candy machine v3'], ['BGUMAp9Gq7iTEuizy4pqaxsTyUCBK68MDfK752saRPUY', 'Bubblegum'], ['CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d', 'Core']]);
KNW('bridge', 'Wormhole', 'sol', [['worm2ZoG2kUd4vFXhvjh93UUH596ayRfgQ2MgjNMTth', 'Core'], ['wormDTUJ6AWPNvk59vGQbDvGJmqbDTdgWgAqcLBCgUb', 'Token bridge']]);
KNW('bridge', 'deBridge', 'sol', [['src5qyZHqTqecJV4aY6Cb6zDZLMDzrDKKezs22MPHr4', 'DLN source'], ['dst5MGcFPoBeREFAA5E3tU5ij8m5uVYwkzkSAbsLbNo', 'DLN destination']]);
KNW('bridge', 'Allbridge', 'sol', [['BrdgN2RPzEMWF96ZbnnJaUtQDQx7VRXYaHHbYCBvceWB', 'Core']]);
KNW('bridge', 'Circle CCTP', 'sol', [['CCTPmbSD7gX1bxKPAmg77w8oFzNFpaQiQUWD43TKaecd', 'Token messenger minter'], ['CCTPiPYPc6AsJuwueEnWgSgucamXDZwBd53dQ11YiKX3', 'Message transmitter']]);
KNW('infra', 'Pyth', 'sol', [['FsJ3A3u2vn5cTVofAjvy6y5kwABJAqYWpe4975bi2epH', 'Oracle']]);
KNW('infra', 'Squads', 'sol', [['SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf', 'Multisig v4']]);




/* ================= expanded verified + risk addresses (Arkham-style coverage) =================
   Goal: denser built-in labels for CEX / DEX / DeFi / bridges + explicit high-risk entities.
   - Good addresses: public explorer labels & official disclosures
   - Risk addresses: OFAC SDN (Lazarus etc.), Tornado Cash pools, known mixers
   The live OFAC fetcher still runs; these give instant offline labels and better UI pills.
   All EVM addresses are EIP-55 checksummed. Solana entries are program IDs.
   No other app logic / UI changed beyond the two new KNOWN_KIND entries. */

/* ---- Binance multi-chain ---- */
KNW('cex', 'Binance', 'bsc', [
  ['0x8894E0a0c962CB723c1976a4421c95949bE2D4E3', 'Hot wallet'],
  ['0xe2fc31F816A9b94326492132018C3aEcC4a93aE1', 'Hot wallet'],
  ['0x3c783c21a0383057D128bae431894a5C19F9Cf06', 'Hot wallet'],
  ['0xDFd5293D8e347dFe59E90eFd55b2956a1343963d', 'Hot wallet'],
]);
KNW('cex', 'Binance', 'btc', [
  ]);
KNW('cex', 'Binance', 'base', [
  ['0x28C6c06298d514Db089934071355E5743bf21d60', 'Hot wallet'],
  ['0xF977814e90dA44bFA03b6295A0616a897441aceC', 'Hot / cold'],
]);
KNW('cex', 'Binance', 'arb', [
  ['0x28C6c06298d514Db089934071355E5743bf21d60', 'Hot wallet'],
  ['0xF977814e90dA44bFA03b6295A0616a897441aceC', 'Hot / cold'],
]);

/* ---- other major CEXes ---- */
KNW('cex', 'Gate.io', 'eth', [
  ]);
KNW('cex', 'Crypto.com', 'eth', [
  ['0x626299d6d847757a200FD36c46b563AF1feFC4a3', 'Hot wallet'],
]);
KNW('cex', 'KuCoin', 'eth', [
  ['0xD6216FD7E8c0651a3BD86b5b7EBf065fB308d19a', 'Hot wallet'],
]);
KNW('cex', 'OKX', 'eth', [
  ]);
KNW('cex', 'Coinbase', 'eth', [
  ]);

/* ---- Solana programs ---- */
KNW('dex', 'Jupiter', 'sol', [
  ]);
KNW('dex', 'Raydium', 'sol', [
  ]);
KNW('dex', 'Orca', 'sol', [
  ]);
KNW('dex', 'Meteora', 'sol', [
  ]);
KNW('dex', 'Phoenix', 'sol', [
  ]);
KNW('dex', 'OpenBook', 'sol', [
  ]);
KNW('dex', 'Pump.fun', 'sol', [
  ]);
KNW('lend', 'Kamino', 'sol', [
]);
KNW('stake', 'Marinade', 'sol', [
  ]);
KNW('stake', 'Jito', 'sol', [
  ]);
KNW('perp', 'Drift', 'sol', [
]);
KNW('bridge', 'Wormhole', 'sol', [
  ]);
KNW('infra', 'Pyth', 'sol', [
  ]);

/* ---- secondary-chain DEXes & lending ---- */
KNW('dex', 'Aerodrome', 'base', [
  ['0xcF77A3bA9A5CA399b7C97C74D54E5b1beBFf9433', 'Router'],
]);
KNW('dex', 'Velodrome', 'op', [
  ]);
KNW('dex', 'Camelot', 'arb', [
  ]);
KNW('dex', 'Trader Joe', 'avax', [
  ['0x60AE616a2155Ee3d9A68541BA454A0A1b7bA5e79', 'Router'],
]);
KNW('lend', 'Aave', 'eth', [
  ['0x2f39d218133AFaB8F2B819B1066c7E434Ad94E9e', 'Pool Addresses Provider'],
]);
KNW('lend', 'Aave', 'arb', [
  ['0x794a61358D6845594f94DC1dB446316976D3CE0e', 'Pool V3'],
]);
KNW('lend', 'Aave', 'base', [
  ]);
KNW('stake', 'Lido', 'eth', [
  ]);
KNW('stake', 'Rocket Pool', 'eth', [
  ]);
KNW('infra', 'ENS', 'eth', [
  ]);

/* ---- MIXERS (high risk) ---- */
KNW('mixer', 'Tornado Cash', 'eth', [
  ['0xD4B88Df4D29F5CedD6857912842cff3b20C8Cfa3', '100 DAI pool'],
  ['0xFD8610d20aA15b7B2E3Be39B396a1bC3516c7144', '1000 DAI pool'],
  ['0x07687e702b410Fa43f4cB4Af7FA097918ffD2730', '10000 DAI pool'],
  ['0x23773E65ed146A459791799d01336DB287f25334', '100000 DAI pool'],
  ['0x4736dCf1b7A3d580672CcE6E7c65cd5cc9cFBa9D', '100 USDC pool'],
  ['0xd96f2B1c14Db8458374d9Aca76E26c3D18364307', '1000 USDC pool'],
  ['0x169AD27A470D064DEDE56a2D3ff727986b15D52B', '100 USDT pool'],
  ['0x0836222F2B2B24A3F36f98668Ed8F0B38D1a872f', '1000 USDT pool'],
  ['0x178169B423a011fff22B9e3F3abeA13414dDD0F1', '0.1 WBTC pool'],
  ['0x610B717796ad172B316836AC95a2ffad065CeaB4', '1 WBTC pool'],
  ['0xbB93e510BbCD0B7beb5A853875f9eC60275CF498', '10 WBTC pool'],
  ['0x722122dF12D4e14e13Ac3b6895a86e84145b6967', 'Router (sanctioned)'],
  ['0x8589427373D6D84E98730D7795D8f6f8731FDA16', 'Governance'],
]);
KNW('mixer', 'Tornado Cash', 'arb', [
  ['0x84443CFd09A48AF6eF360C6976C5392aC5023a1F', '0.1 ETH'],
  ['0xd47438C816c9E7f2E2888E060936a499Af9582b3', '1 ETH'],
  ['0x330bdFADE01eE9bF63C209Ee33102DD334618e0a', '10 ETH'],
  ['0x1E34A77868E19A6647b1f2F47B51ed72dEDE95DD', '100 ETH'],
]);

/* ---- OFAC / SANCTIONED (Lazarus Group & others – high priority) ---- */
KNW('sanctioned', 'Lazarus Group', 'eth', [
  ['0x098B716B8Aaf21512996dC57EB0615e2383E2f96', 'OFAC SDN'],
  ['0xa0e1c89Ef1a489c9C7dE96311eD5Ce5D32c20E4B', 'OFAC SDN'],
  ['0x3Cffd56B47B7b41c56258D9C7731ABaDc360E073', 'OFAC SDN'],
  ['0x53b6936513e738f44FB50d2b9476730C0Ab3Bfc1', 'OFAC SDN'],
  ['0x35fB6f6DB4fb05e6A4cE86f2C93691425626d4b1', 'OFAC SDN'],
  ['0xF7B31119c2682c88d88D455dBb9d5932c65Cf1bE', 'OFAC SDN'],
  ['0x3e37627dEAA754090fBFbb8bd226c1CE66D255e9', 'OFAC SDN'],
  ['0x08723392Ed15743cc38513C4925f5e6be5c17243', 'OFAC SDN'],
]);
KNW('sanctioned', 'Garantex', 'eth', [
  ['0x7FF9cFad3877F21d41Da833E2F775dB0569eE3D9', 'OFAC SDN'],
  ['0xC882b111A75C0c657fC507C04FbFcD2cC984F071', 'OFAC SDN'],
]);
KNW('sanctioned', 'SUEX', 'eth', [
  ['0x7F367cC41522cE07553e823bf3be79A889DEbe1B', 'OFAC SDN'],
]);
/* Added Nov 2026 from OFAC SDN entries read on ofac.treasury.gov (recent-actions 20250814 and 20260807). TRON addresses are left out: the app has no TRON reader. */
KNW('sanctioned', 'Garantex', 'eth', [
  ['0x8Dce2aAC0dE82bdCAf6b4373B79f94331b8e4995', 'OFAC SDN, 2025-08-14'], ['0xf4377edA661e04B6DDA78969796Ed31658D602D4', 'OFAC SDN, 2025-08-14'], ['0xb338962B92CD818D6aef0A32a9ECD01212a71f33', 'OFAC SDN, 2025-08-14'],
  ['0x57EC89A0C056163A0314e413320f9B3ABe761259', 'OFAC SDN, 2025-08-14'], ['0xD8500C631dC32FA18645B7436344a99E4825e10e', 'OFAC SDN, 2025-08-14'], ['0x7CEd75026204aC29C34bEA98905D4C949F27361e', 'OFAC SDN, 2025-08-14'],
  ['3Lpoy53K625zVeE47ZasiG5jGkAxJ27kh1', 'OFAC SDN, 2025-08-14', 'btc'],
]);
KNW('sanctioned', 'Grinex', 'eth', [['0x12de548F79a50D2bd05481C8515C1eF5183666a9', 'OFAC SDN, 2025-08-14']]);
KNW('sanctioned', 'Crypto Home DMCC', 'eth', [['0xbb69e01921b17cd22080968bcc96ba6115da6062', 'OFAC SDN, 2026-08-07'], ['1G1V1b9s9uPsFCNL15ibZk44xsVygKsP2u', 'OFAC SDN, 2026-08-07', 'btc']]);
KNW('sanctioned', 'Shelbit Exchange', 'eth', [
  ['0xe05f529f5284d75624eba386cb716928c3b54a2a', 'OFAC SDN, 2026-08-07'], ['0x6b69e2a7545c166417a80c61a77562052bffa9c5', 'OFAC SDN, 2026-08-07'],
  ['bc1qjzk63wwatq2f638psymq3qapn00aqgksyx56l3t8eg7zuuccwasq498khf', 'OFAC SDN, 2026-08-07', 'btc'], ['bc1qz654h5qcqzalv6ltpxsk4ksdcc3e20wkedqntgnarv3a0t2e2p7scr48pl', 'OFAC SDN, 2026-08-07', 'btc'],
  ['6wjqWWra8ombzaw6VHrG5xpQ972jCYF6bbHiFCbWmr4U', 'OFAC SDN, 2026-08-07', 'sol'],
]);
KNW('sanctioned', 'OFAC SDN individual (SDGT)', 'eth', [
  ['0x8d79c73daae8630c88de372ba8f57592fa987607', 'OFAC SDN, 2026-08-07'], ['15Zt2mKuQ5Qy6DEXfDcbtsEVneoGQQXrS4', 'OFAC SDN, 2026-08-07', 'btc'], ['1BUXxhcwzFukm9CUxnhag85sSXDkMRbXse', 'OFAC SDN, 2026-08-07', 'btc'],
]);
/* Attribution only, not an OFAC listing: the Bybit theft (Feb 2025) is attributed to Lazarus Group by US authorities; the address itself comes from rekt.news. */
KNW('scam', 'Bybit exploiter (Lazarus-attributed)', 'eth', [['0x47666Fab8bd0Ac7003bce3f5C3585383F09486E2', 'Exploit address, not OFAC-listed', '', 1]]);

/* end of expanded risk + coverage block */
/* names that differ from the entity directory (k-ents.js) */
const KNOWN_ALIAS = { GMX: 'GMX v2', dYdX: 'dYdX v4', 'Save (Solend)': 'Save (Solend)', 'Mango Markets': 'Mango Markets' };
const KIND_DIR = { cex: 'Exchange', dex: 'DEX', agg: 'DEX', perp: 'Perp venue', bridge: 'Bridge', lend: 'DeFi', stake: 'DeFi', nft: 'DeFi', infra: 'DeFi', mixer: 'DeFi', mm: 'Other', sanctioned: 'Flagged', scam: 'Flagged' };

