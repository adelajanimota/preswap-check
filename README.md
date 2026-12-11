# Pre-swap Check

**Is this Solana token safe to buy?** Paste a token address and get a plain-language answer — SAFE, CAUTION or AVOID — plus the reasons in words anyone can understand.

Built for the CoinGecko Long Tail hackathon, **Consumer Apps** track, on Superteam Earn.

> This check is research, not financial advice. A clean check does not make a token a good buy — most new tokens go to zero.

## What it does

1. You paste a Solana token (mint) address.
2. The server pulls live onchain data from CoinGecko and checks:
   - **Money in the trading pool** — can you actually sell?
   - **Pool age** — how long has it been trading?
   - **Mint authority** — can the team print more tokens?
   - **Freeze authority** — can the team freeze your tokens?
   - **Honeypot flag** — can people buy but not sell?
   - **Top holders** — do a few wallets own most of the supply?
   - **Recent selling** — has trading lately been mostly sells?
   - **Trust score** — CoinGecko's GeckoTerminal score for the token.
3. You get one clear verdict and the facts behind it. No jargon, no ten-tab dashboard.

## Setup

Requirements: Node.js 18 or newer (built and tested on Node 24). No dependencies to install — plain Node only.

```bash
cp .env.example .env
# Put your CoinGecko API key in .env (see below)
node server.js
# Open http://localhost:3000
```

### API key

The app needs a CoinGecko API key (Analyst plan or above — the top-holders and token-trades endpoints need it). The key lives **only** in `.env` on the server and is never sent to the browser. Never commit `.env` (it is in `.gitignore`).

```env
COINGECKO_API_KEY=your_key_here
PORT=3000
```

**Without a key** the server runs in mock mode: checks return clearly labelled demo data so the interface can be tried end to end. Mock results always carry `mock: true` and the page shows a "Demo data" banner. Mock mode never pretends to be live.

## How CoinGecko API is used

Every request is a server-side `GET` to the Pro base URL `https://pro-api.coingecko.com/api/v3` with the `x-cg-pro-api-key` header. The browser never calls CoinGecko directly. See [ENDPOINTS.md](ENDPOINTS.md) for the full endpoint map with verification status.

| Endpoint | What it drives |
|---|---|
| `GET /onchain/networks/solana/tokens/{address}` | Price, FDV, market cap, 24h volume |
| `GET /onchain/networks/solana/tokens/{address}/info` | Name, symbol, GT trust score, mint/freeze authority, honeypot flag, holder count |
| `GET /onchain/networks/solana/tokens/{address}/top_holders?holders=10` | Top 10 wallets, share of supply, USD value |
| `GET /onchain/networks/solana/tokens/{token_address}/pools` | Deepest pool liquidity, pool age, DEX |
| `GET /onchain/networks/solana/tokens/{token_address}/trades` | Recent buy/sell split across all pools |

The verdict is a transparent rule engine over those fields (thresholds in `server.js`, section "Verdict rules"):

- **AVOID** if it looks like a honeypot, if the pool is too thin to sell into (under $10,000), or if the top 10 holders own more than 80% of supply.
- **CAUTION** if the pool is thin (under $50,000), the top 10 own over 50%, mint or freeze authority is still on, the pool is under an hour old, recent trading is mostly selling (over 70%), or the trust score is under 30.
- **SAFE** only if nothing above triggers — and the page still says a clean check is not a buy recommendation.

If one endpoint fails, the check returns the rest of the data and says so (partial-result warning). If the two core endpoints fail, it returns "token not found" instead of guessing.

## How Solana is used

- The app checks **Solana tokens by mint address** (CoinGecko network id `solana`).
- All market, pool, holder and trade data is **Solana onchain data** served through CoinGecko's onchain (GeckoTerminal) API: Raydium/Orca/Meteora pools, SPL token holders, and DEX trades on Solana.
- No wallet connection is needed to check a token — reading is free and the app never asks for keys, signatures or funds.

## Screenshots

![Home page](screenshots/01-home.png)

![USDC check — Be careful](screenshots/02-usdc-caution.png)

![BONK check — Looks OK](screenshots/03-bonk-safe.png)

## Demo video

A 60–90 second demo is in [demo/preswap-check-demo.mp4](demo/preswap-check-demo.mp4): a USDC check (Be careful) and a BONK check (Looks OK), with narration.

## Attribution

Market data by [CoinGecko](https://www.coingecko.com/). Token prices, pools, holders and trades shown in this app come from the CoinGecko API.

## License

MIT
