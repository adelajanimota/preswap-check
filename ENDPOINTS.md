# CoinGecko endpoint map — preswap-check

All paths verified against **docs.coingecko.com** on 11 Dec 2026.
Base URL for the hackathon Analyst key (a Pro key):
`https://pro-api.coingecko.com/api/v3` with header `x-cg-pro-api-key: <key>`.
Verified from the docs' own curl examples (Token Info and Top Holders pages).

Solana network id: `solana` (confirmed in the docs' supported-networks tables).

| # | What it drives | Endpoint (GET) | Verification |
|---|---|---|---|
| 1 | Token data — price, FDV, market cap, supply, 24h volume/change | `/onchain/networks/solana/tokens/{address}` | VERIFIED — docs Endpoint Overview (`/reference/endpoint-overview`, Pro list, updated 1 Dec 2026) |
| 2 | Token info / security — name, symbol, GT score + breakdown, mint authority, freeze authority, honeypot flag, holder count/distribution | `/onchain/networks/solana/tokens/{address}/info` | VERIFIED — docs reference page (`/reference/token-info-contract-address`): response shows `mint_authority`, `freeze_authority`, `is_honeypot`, `gt_score`; docs guide "Querying Onchain Data" says "Token security — Use Token Info. Returns GT scores, holder distribution, mint/freeze authority." Cache: every 60s. |
| 3 | Top holders — top 10 wallets, share of supply, USD value | `/onchain/networks/solana/tokens/{address}/top_holders?holders=10` | VERIFIED — docs reference page (`/reference/top-token-holders-token-address`): full response schema (`percentage`, `value`, `explorer_url`); query param `holders`, default 10, max 40 for Solana. Data is Beta. |
| 4 | Top pools — deepest pool liquidity, reserves, pool age, DEX | `/onchain/networks/solana/tokens/{token_address}/pools` | VERIFIED — docs Endpoint Overview: "Top pools by token contract address". |
| 5 | Recent trades — buy/sell split across all pools | `/onchain/networks/solana/tokens/{token_address}/trades` | VERIFIED — docs Endpoint Overview: "Trades across all pools by token address". Note (secondary source, Codex migration guide): token-level trades is Analyst plan and above, capped at the last 300 trades over 24h — consistent with our Analyst key, but confirm on the first live call. |

## Live verification — 11 Dec 2026, 07:55 WAT (Analyst key, USDC + BONK)

All five endpoints returned live data, `failedEndpoints` empty on both checks.

- **Top holders (endpoint 3) works on the Analyst key** — not plan-gated for us. Returns 10 holders with `percentage` and `value` (USD).
- **Trades (endpoint 5) works on Analyst** — 300 trades returned, matching the documented 300-trade / 24h cap.
- **`pool_created_at` confirmed** — present on every pool in endpoint 4.
- **`reserve_in_usd` arrives as a STRING**, not a number (e.g. `"9771829243.4756"`). The server parses it with `parseFloat`.
- **Per-pool reserves are NOT a reliable "deepest pool" signal** — endpoint 4 lists small-token/USDC pairs with multi-billion `reserve_in_usd` values, and its order is not by liquidity (first entry for USDC was a 2h-old Stellar pool). The server therefore takes **liquidity from the token endpoint's `total_reserve_in_usd`** (also a string; USDC $287M, BONK $1.3M) and **pool age from the OLDEST pool's `pool_created_at`** (USDC 5,383h, BONK 34,463h), with the DEX name from that oldest pool (SOL/USDC, Bonk/USDC).
- **Verdicts verified live:** USDC → CAUTION (mint authority yes + freeze authority yes — correct for USDC); BONK → SAFE (mint no, freeze no, top-10 40.4%).
- **`?include=top_pools` on endpoint 1: still not used** — endpoint 4 covers pools separately.

## What the server does with each response

- Endpoint 1 → price, FDV, market cap, 24h volume, total reserve (liquidity).
- Endpoint 2 → verdict inputs: mint/freeze authority, honeypot flag, GT score, holder count.
- Endpoint 3 → top-10 concentration (sum of the first 10 `percentage` values) + the holder list shown in the UI.
- Endpoint 4 → pool age (oldest pool) + DEX name.
- Endpoint 5 → sell pressure (sell volume share of the latest trades).

If any one endpoint fails, the check still returns with the rest of the data and
names the failed endpoint in `failedEndpoints` (shown in the UI as a "partial
result" warning). If both endpoints 1 and 2 fail, the check returns 404
("token not found") rather than guessing.
