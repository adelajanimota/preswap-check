// preswap-check — Pre-swap Solana token safety check
// Long Tail: Consumer Apps with CoinGecko Data (Superteam Earn)
// Plain Node.js, zero dependencies. The CoinGecko API key lives only on
// this server (process.env.COINGECKO_API_KEY) and is never sent to the browser.
//
// Run:  cp .env.example .env   # then put your key in .env
//       node server.js         # serves http://localhost:3000
//
// Without a key the server runs in MOCK mode: /api/check returns clearly
// labelled demo data so the UI can be built and tested. Mock mode never
// pretends to be live data (response has mock: true, UI shows a banner).

'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { URL } = require('node:url');

const PORT = Number(process.env.PORT || 3000);
const NETWORK = 'solana'; // CoinGecko network id for Solana (docs: /onchain/networks)
const COINGECKO_BASE = 'https://pro-api.coingecko.com/api/v3';

// ---- tiny .env loader (KEY=VALUE lines, no dependency) --------------------
function loadEnv() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
    if (!(key in process.env)) process.env[key] = value;
  }
}
loadEnv();

const API_KEY = (process.env.COINGECKO_API_KEY || '').trim();
const MOCK_MODE = !API_KEY;

// ---- CoinGecko onchain API -------------------------------------------------
// Endpoint paths verified against docs.coingecko.com (see ENDPOINTS.md).
// Base URL + header verified from the docs' own curl examples:
//   https://pro-api.coingecko.com/api/v3  +  x-cg-pro-api-key: <key>
async function cgFetch(endpointPath) {
  const res = await fetch(`${COINGECKO_BASE}${endpointPath}`, {
    headers: { 'x-cg-pro-api-key': API_KEY, accept: 'application/json' },
  });
  if (!res.ok) {
    const err = new Error(`CoinGecko ${res.status} on ${endpointPath}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

// ---- Verdict rules ---------------------------------------------------------
// Transparent thresholds — shown in the README so a judge can see exactly
// how a verdict is reached. All numbers are in the open, nothing hidden.
const RULES = {
  minLiquidityUsd: 10000, // below this it is hard to sell -> AVOID
  cautionLiquidityUsd: 50000, // below this the pool is thin -> CAUTION
  maxTop10Pct: 80, // top 10 holders above this -> AVOID
  cautionTop10Pct: 50, // top 10 holders above this -> CAUTION
  minPoolAgeHours: 1, // pool younger than this -> CAUTION
  maxSellSharePct: 70, // recent sells above this share of volume -> CAUTION
  minGtScore: 30, // GeckoTerminal trust score below this -> CAUTION
};

// facts: { name, symbol, priceUsd, fdvUsd, marketCapUsd, volume24hUsd,
//   liquidityUsd, poolAgeHours, poolDex, mintAuthority ('yes'|'no'|null),
//   freezeAuthority ('yes'|'no'|null), isHoneypot (bool|null),
//   gtScore (number|null), top10Pct (number|null), holderCount,
//   sellSharePct (number|null), tradesCount, topHolders: [{address, percentage, value}] }
function buildVerdict(f) {
  const reasons = [];
  let verdict = 'SAFE';

  const caution = (text) => {
    reasons.push(text);
    if (verdict === 'SAFE') verdict = 'CAUTION';
  };
  const avoid = (text) => {
    reasons.push(text);
    verdict = 'AVOID';
  };

  if (f.isHoneypot === true) {
    avoid('This token looks like a honeypot: people can buy it but may not be able to sell it.');
  }
  if (typeof f.liquidityUsd === 'number') {
    if (f.liquidityUsd < RULES.minLiquidityUsd) {
      avoid(`Very little money in the trading pool ($${Math.round(f.liquidityUsd).toLocaleString()}), so selling even a small amount could be hard.`);
    } else if (f.liquidityUsd < RULES.cautionLiquidityUsd) {
      caution(`The trading pool is thin ($${Math.round(f.liquidityUsd).toLocaleString()}), so big sells can move the price a lot.`);
    }
  }
  if (typeof f.top10Pct === 'number') {
    if (f.top10Pct > RULES.maxTop10Pct) {
      avoid(`The top 10 holders own ${f.top10Pct.toFixed(1)}% of all tokens, so a few wallets can crash the price.`);
    } else if (f.top10Pct > RULES.cautionTop10Pct) {
      caution(`The top 10 holders own ${f.top10Pct.toFixed(1)}% of all tokens, so a few wallets hold a lot of power.`);
    }
  }
  if (f.mintAuthority === 'yes') {
    caution('The team can still create new tokens, which can dilute your share.');
  }
  if (f.freezeAuthority === 'yes') {
    caution('The team can still freeze tokens, which can stop you from selling.');
  }
  if (typeof f.poolAgeHours === 'number' && f.poolAgeHours < RULES.minPoolAgeHours) {
    caution('This trading pool is less than an hour old, so there is almost no track record.');
  }
  if (typeof f.sellSharePct === 'number' && f.sellSharePct > RULES.maxSellSharePct) {
    caution(`Most recent trading has been selling (${f.sellSharePct.toFixed(0)}% of recent volume), not buying.`);
  }
  if (typeof f.gtScore === 'number' && f.gtScore < RULES.minGtScore) {
    caution(`CoinGecko's trust score for this token is low (${f.gtScore.toFixed(0)} out of 100).`);
  }

  const summary =
    verdict === 'SAFE'
      ? 'Nothing in the checks raised a flag. That does not make it a good buy — it only means the basic safety checks passed.'
      : verdict === 'CAUTION'
        ? 'Some things need a closer look before you buy. Read the reasons below.'
        : 'Serious red flags. Do not buy this token without understanding exactly why.';

  return { verdict, summary, reasons };
}

// ---- Live check (needs COINGECKO_API_KEY) ---------------------------------
async function liveCheck(address) {
  const enc = encodeURIComponent(address);
  const [tokenRes, infoRes, holdersRes, poolsRes, tradesRes] = await Promise.allSettled([
    // Token data: price, FDV, market cap, supply, 24h volume/change.
    cgFetch(`/onchain/networks/${NETWORK}/tokens/${enc}`),
    // Token info/security: name, symbol, GT score, mint/freeze authority,
    // honeypot flag, holder count/distribution.
    cgFetch(`/onchain/networks/${NETWORK}/tokens/${enc}/info`),
    // Top holders (Analyst plan and above). holders=10 is the docs default.
    cgFetch(`/onchain/networks/${NETWORK}/tokens/${enc}/top_holders?holders=10`),
    // Top pools for the token: liquidity, reserves, pool age.
    cgFetch(`/onchain/networks/${NETWORK}/tokens/${enc}/pools`),
    // Recent trades across all pools (Analyst plan and above).
    cgFetch(`/onchain/networks/${NETWORK}/tokens/${enc}/trades`),
  ]);

  const failed = [];
  const pick = (res, name) => {
    if (res.status === 'fulfilled') return res.value;
    failed.push(name);
    return null;
  };
  const token = pick(tokenRes, 'token data');
  const info = pick(infoRes, 'token info');
  const holders = pick(holdersRes, 'top holders');
  const pools = pick(poolsRes, 'top pools');
  const trades = pick(tradesRes, 'recent trades');

  if (!token && !info) {
    const err = new Error('Token not found on Solana. Check the address and try again.');
    err.status = 404;
    throw err;
  }

  const tAttr = token?.data?.attributes || {};
  const iAttr = info?.data?.attributes || {};
  const poolList = pools?.data || [];
  // Live evidence (USDC, 11 Dec 2026): reserve_in_usd arrives as a STRING,
  // and per-pool reserves are not a reliable "deepest pool" signal (the API
  // lists small-token/USDC pairs with multi-billion reserves). So:
  // - liquidity = the token endpoint's total_reserve_in_usd (all pools),
  // - pool age = the OLDEST pool's creation date (when trading started),
  // - pool DEX = that oldest pool's DEX.
  const reserveNum = (v) => {
    const n = parseFloat(v);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  let oldestPool = null;
  for (const p of poolList) {
    const c = p?.attributes?.pool_created_at;
    if (!c) continue;
    if (!oldestPool || new Date(c) < new Date(oldestPool.attributes.pool_created_at)) oldestPool = p;
  }
  const oldestAttr = oldestPool?.attributes || {};
  const topPool = oldestAttr;

  // Liquidity: total reserve across pools (token endpoint), falling back to
  // the oldest pool's own reserve.
  const liquidityUsd = reserveNum(tAttr.total_reserve_in_usd) ?? reserveNum(topPool.reserve_in_usd);

  // Pool age: oldest pool's creation date. Field name confirmed live
  // (pool_created_at); falls back to null if absent.
  let poolAgeHours = null;
  const createdAt = topPool.pool_created_at || tAttr.pool_created_at || null;
  if (createdAt) {
    const ms = Date.now() - new Date(createdAt).getTime();
    if (Number.isFinite(ms) && ms >= 0) poolAgeHours = ms / 3600000;
  }

  // Top-10 holder concentration.
  const holderRows = holders?.data?.attributes?.holders || [];
  const top10Pct = holderRows.length
    ? holderRows.slice(0, 10).reduce((sum, h) => sum + (parseFloat(h.percentage) || 0), 0)
    : null;

  // Recent sell pressure: sell volume share across the latest trades.
  let sellSharePct = null;
  let tradesCount = 0;
  const tradeRows = trades?.data || [];
  if (tradeRows.length) {
    tradesCount = tradeRows.length;
    let buyVol = 0;
    let sellVol = 0;
    for (const t of tradeRows) {
      const a = t.attributes || {};
      const vol = parseFloat(a.volume_in_usd) || 0;
      if (a.kind === 'sell') sellVol += vol;
      else if (a.kind === 'buy') buyVol += vol;
    }
    if (buyVol + sellVol > 0) sellSharePct = (sellVol / (buyVol + sellVol)) * 100;
  }

  const facts = {
    name: iAttr.name || tAttr.name || null,
    symbol: iAttr.symbol || tAttr.symbol || null,
    address,
    priceUsd: tAttr.price_usd != null ? parseFloat(tAttr.price_usd) : null,
    fdvUsd: tAttr.fdv_usd != null ? parseFloat(tAttr.fdv_usd) : null,
    marketCapUsd: tAttr.market_cap_usd != null ? parseFloat(tAttr.market_cap_usd) : null,
    volume24hUsd: tAttr.volume_usd?.h24 != null ? parseFloat(tAttr.volume_usd.h24) : null,
    liquidityUsd,
    poolAgeHours,
    poolDex: topPool.dex_id || topPool.name || null,
    mintAuthority: iAttr.mint_authority ?? null, // 'yes' | 'no' | null
    freezeAuthority: iAttr.freeze_authority ?? null,
    isHoneypot: typeof iAttr.is_honeypot === 'boolean' ? iAttr.is_honeypot : null,
    gtScore: typeof iAttr.gt_score === 'number' ? iAttr.gt_score : null,
    top10Pct,
    holderCount: iAttr.holders?.count ?? null,
    sellSharePct,
    tradesCount,
    topHolders: holderRows.slice(0, 10).map((h) => ({
      address: h.address,
      percentage: parseFloat(h.percentage) || 0,
      valueUsd: h.value != null ? parseFloat(h.value) : null,
    })),
  };

  const verdict = buildVerdict(facts);
  return { mock: false, facts, ...verdict, failedEndpoints: failed };
}

// ---- Mock check (no key yet — demo data, clearly labelled) -----------------
function mockCheck(address) {
  const facts = {
    name: 'Demo Token',
    symbol: 'DEMO',
    address,
    priceUsd: 0.00042,
    fdvUsd: 420000,
    marketCapUsd: 410000,
    volume24hUsd: 38000,
    liquidityUsd: 84300,
    poolAgeHours: 26,
    poolDex: 'raydium',
    mintAuthority: 'no',
    freezeAuthority: 'yes',
    isHoneypot: false,
    gtScore: 62,
    top10Pct: 41.2,
    holderCount: 1284,
    sellSharePct: 46,
    tradesCount: 120,
    topHolders: [
      { address: 'Demo111111111111111111111111111111111111111', percentage: 12.4, valueUsd: 50800 },
      { address: 'Demo222222222222222222222222222222222222222', percentage: 8.1, valueUsd: 33200 },
      { address: 'Demo333333333333333333333333333333333333333', percentage: 6.3, valueUsd: 25800 },
    ],
  };
  const verdict = buildVerdict(facts);
  return {
    mock: true,
    mockNote: 'Demo data — no CoinGecko API key is set, so this is a sample check, not a live one.',
    facts,
    ...verdict,
    failedEndpoints: [],
  };
}

// ---- HTTP server -----------------------------------------------------------
const PUBLIC_DIR = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

function sendJson(res, status, obj) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

function isSolanaAddress(addr) {
  // Base58, 32–44 chars — the shape of a Solana mint address.
  return typeof addr === 'string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr);
}

// Simple in-memory cache: 60 seconds per address (CoinGecko token info
// itself refreshes about every 60 seconds, per the docs).
const cache = new Map();
function cacheGet(address) {
  const entry = cache.get(address);
  if (entry && Date.now() - entry.at < 60000) return entry.data;
  cache.delete(address);
  return null;
}
function cacheSet(address, data) {
  cache.set(address, { at: Date.now(), data });
  if (cache.size > 200) cache.clear();
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);

    if (url.pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, mock: MOCK_MODE, network: NETWORK });
    }

    if (url.pathname === '/api/check') {
      const address = (url.searchParams.get('address') || '').trim();
      if (!isSolanaAddress(address)) {
        return sendJson(res, 400, { error: 'That does not look like a Solana token address. Paste the full mint address.' });
      }
      const cached = cacheGet(address);
      if (cached) return sendJson(res, 200, cached);
      let result;
      try {
        result = MOCK_MODE ? mockCheck(address) : await liveCheck(address);
      } catch (err) {
        if (err.status === 404) return sendJson(res, 404, { error: err.message });
        if (err.status === 429) {
          return sendJson(res, 429, { error: 'CoinGecko is rate-limiting us right now. Wait a minute and try again.' });
        }
        throw err;
      }
      cacheSet(address, result);
      return sendJson(res, 200, result);
    }

    // Static files.
    let filePath = url.pathname === '/' ? '/index.html' : url.pathname;
    filePath = path.normalize(filePath).replace(/^(\.\.[/\\])+/, '');
    const fullPath = path.join(PUBLIC_DIR, filePath);
    if (!fullPath.startsWith(PUBLIC_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    const ext = path.extname(fullPath);
    res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream' });
    fs.createReadStream(fullPath).pipe(res);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) sendJson(res, 500, { error: 'Something went wrong on our side. Try again.' });
  }
});

server.listen(PORT, () => {
  console.log(`preswap-check listening on http://localhost:${PORT} (mock mode: ${MOCK_MODE})`);
});
