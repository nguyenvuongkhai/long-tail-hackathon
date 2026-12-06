# Rug Autopsy

**How did this Solana token die?** Paste a token address and Rug Autopsy reads its whole life from CoinGecko — price
history, liquidity, holders, mint and freeze authority — and names the cause of death: likely rug pull, insider dump,
sudden collapse, slow bleed or abandoned. Every number in the verdict is shown with the data source behind it.

Built for the [Long Tail hackathon](https://superteam.fun/earn/hackathon/long-tail) (Analytics, Data & Media track).
All work was built from 1 Dec 2026 onwards.

<!-- TODO: 2–4 screenshots or GIFs (home, an autopsy page, the Blink) -->

## Setup

Requirements: Node.js 20+.

```bash
npm install
cp .env.example .env.local   # then add your CoinGecko API key
npm run dev                  # http://localhost:3000
```

| Variable | What it is |
| --- | --- |
| `COINGECKO_PLAN` | `pro` for the hackathon Analyst key, `demo` for CoinGecko's free Demo key |
| `COINGECKO_API_KEY` | Your CoinGecko API key |
| `SOLANA_RPC_URL` | Solana RPC (e.g. Helius free tier) for the Blink and the deployer history. Empty = public mainnet RPC, which is slower and rate-limited |
| `NEXT_PUBLIC_SITE_URL` | Public URL of the site, used in share links and the Blink |

Check CoinGecko coverage for tokens you know have died:

```bash
npm run check:coverage -- <token address> <token address>
```

Run the unit tests (Node's built-in test runner; no network, no API key needed):

```bash
npm test
```

They cover every cause-of-death rule in [`lib/autopsy.ts`](lib/autopsy.ts) with synthetic price histories, the
graveyard and insights stats, the risk rules, the deployer lookup (with a fake Solana RPC), formatting, the address
check and the top-holders filter (with CoinGecko responses mocked).

## Deploy (Vercel, free Hobby plan)

1. Check the production build locally: `npm run build`.
2. Push this folder to a **public** GitHub repo (the hackathon requires one). `.env.local` is git-ignored, so
   your key stays local.
3. On vercel.com: **Add New → Project → Import** the repo. Vercel detects Next.js; keep the default settings.
4. Under **Environment Variables**, add:
   - `COINGECKO_PLAN` = `pro`
   - `COINGECKO_API_KEY` = your key
   - `SOLANA_RPC_URL` = your Helius URL (optional)
   - `NEXT_PUBLIC_SITE_URL` is optional: the production URL is detected automatically. Set it only for a custom
     domain.
5. **Deploy.** Every push to `main` redeploys automatically.

After deploying, check:
- `https://<your-app>.vercel.app/token/<address>` shows an autopsy.
- `https://<your-app>.vercel.app/actions.json` returns the Actions rules.
- The Blink works on dial.to: `https://dial.to/?action=solana-action:https://<your-app>.vercel.app/api/actions/autopsy`
- Sharing a token link on X shows the preview card.

## The graveyard (scheduled job)

[`scripts/graveyard.ts`](scripts/graveyard.ts) samples pump.fun tokens that graduated to PumpSwap, autopsies each
one when its pool is 7 days old, and re-checks survivors at 30 days. Only real launches count: tokens that once traded
$10,000+ in a day. Results are stored in [`data/graveyard.json`](data/graveyard.json), which the home page reads
directly (no API calls at page load).

[`.github/workflows/graveyard.yml`](.github/workflows/graveyard.yml) runs it every 6 hours and commits the file,
which redeploys Vercel. Add `COINGECKO_API_KEY` under the repo's **Settings → Secrets and variables → Actions**.

```bash
npm run graveyard                                   # one normal run
npm run graveyard -- --backfill-days 14 --per-slot 4  # backfill the last two weeks of launches
npm run graveyard -- --rescore-survivors            # also give survivors stored before scores existed a score
npm run graveyard -- --refresh-dex-paid             # DexScreener paid status for tokens stored before it existed
```

The workflow's **Run workflow** button has matching "rescore survivors" and "refresh DEX paid" options.

### Dashboard filters

- **By verdict**: All, Dead, Rug pulls, Insider dumps, Survivors. Survivors show their **survival score** (below) and
  are listed safest first.
- **DEX paid**: tokens whose team paid DexScreener for a token profile (also marked in every list).
- **Died in the last 24h / 7d / 30d**, counted back from the data's last update, most recent death first. Tokens
  autopsied before the exact time of death was stored are placed to the day.

Every filter and page is pre-built at deploy time.

Pool discovery uses CoinGecko's on-chain megafilter, an Analyst-plan endpoint.

### Insights page

[`/insights`](app/insights/page.tsx) is built from `data/graveyard.json` at deploy time (no API calls), using
[`lib/insights.ts`](lib/insights.ts):

- **Causes of death**: count and share of all deaths, and the mix per launch week (Monday-UTC week the pool was
  created).
- **Median lifespan**: pool creation to time of death. Uses the exact time of death where stored, else whole days.
- **Dead by day 7 / day 30**, without survivorship bias: only pools at least N days old count; a token counts as dead
  if it died by day N, as not dead if it was checked at N+ days old, and is left out otherwise.
- **Hour of death** (UTC). The graveyard job stores the exact time of death from this version on, so this chart
  fills in as new tokens are added.

## How it decides

Fixed rules, no AI guesswork (see [`lib/autopsy.ts`](lib/autopsy.ts)):

- **Dead**: price 90%+ below its peak, and liquidity under $1,000 or last-7-day volume under both 1% of its best
  week and $10,000.
- Prices come from candle opens and closes, never wicks, so one stray trade can't fake a peak or a crash. Listed
  coins use CoinGecko's full cross-market history; other tokens use their main pool's history.
- **Likely rug pull**: fell 80%+ within 24 hours, and under $500 of liquidity is left.
- **Insider dump**: fell 80%+ within 24 hours while the top 10 holders own 50%+ of supply.
- **Sudden collapse**: fell 80%+ within 24 hours, otherwise.
- **Slow bleed**: never fell over 50% in a day, and took 7+ days to die.
- **Abandoned**: any other dead token.

**Time of death** is the first moment after the peak that the price closed 90%+ below it.

### "Still alive?" risk check

Tokens that aren't dead get a risk check instead ([`lib/risk.ts`](lib/risk.ts)). Each signal shows its rule and source:

| Signal | Warning | Red flag | Source |
| --- | --- | --- | --- |
| Top 10 holders (pools excluded) | 30%+ | 50%+ | Top holders |
| Mint authority | | still enabled | Token info |
| Freeze authority | | still enabled | Token info |
| Main-pool liquidity / market cap (FDV if no market cap) | under 5% | under 2% | Pool + Token |
| Down from peak | 50%+ | 75%+ | Price history |

Overall: **high** with 2+ red flags, **elevated** with 1 red flag or 2+ warnings, **low** otherwise, **unknown** when
no signal has data. Missing data never counts against a token.

**Survival score** (0–100, higher is safer): the average of the signals with data, where OK counts 100, a warning 50
and a red flag 0. The graveyard stores it at each survivor's last check (day 7 or day 30), so it describes the token
then, not now; token pages show the current one.

## How CoinGecko API is used

CoinGecko's on-chain data is the whole product. For each token ([`lib/coingecko.ts`](lib/coingecko.ts)):

- `GET /onchain/networks/solana/tokens/{address}`: name, symbol, the token's top pool, and market cap / FDV for the
  risk check
- `GET /onchain/networks/solana/tokens/{address}/info`: image, mint and freeze authority
- `GET /onchain/networks/solana/tokens/{address}/top_holders`: top-10 holder share, with liquidity pools left out
- `GET /coins/{id}/market_chart`: full cross-market history for listed coins
- `GET /onchain/pools/megafilter`: newly graduated PumpSwap pools for the graveyard
- `GET /onchain/networks/solana/pools/{pool}`: current liquidity and pool creation date
- `GET /onchain/networks/solana/pools/{pool}/ohlcv/minute` (5m / 15m): only when someone picks that chart time
  frame, through [`app/api/candles/route.ts`](app/api/candles/route.ts). 1H and 1D use the autopsy's own candles,
  and 4H is built from the hourly ones
- `GET /onchain/networks/solana/pools/{pool}/ohlcv/day` and `/hour`: the full price and volume history, then an hourly
  zoom on the crash

CoinGecko keeps data for pools that have since died, which is what makes an autopsy possible. Responses are cached for
6 hours, so each token costs about five API calls. CoinGecko is credited on every page that shows its data.

## DexScreener (DEX paid)

CoinGecko doesn't show whether a team paid DexScreener, so [`lib/dexscreener.ts`](lib/dexscreener.ts) reads
DexScreener's free orders endpoint, `GET https://api.dexscreener.com/orders/v1/solana/{token}`. An approved token
profile counts as **DEX paid**; ads, boosts and community takeovers are listed next to it. Token pages list it under the coin details (linking to DexScreener) and ask at the same
time as the autopsy (cached 6 hours); the graveyard job stores the status for each token.

## How Solana is used

- **On-chain data**: every autopsy is built from Solana DEX pool, holder and token-authority data.
- **Blink (Solana Action)**: [`app/api/actions/autopsy/route.ts`](app/api/actions/autopsy/route.ts) turns any autopsy
  into a Blink that can be shared on X. Clicking "Sign the death certificate" asks the user's wallet to sign a Memo
  program transaction recording the verdict on-chain. It costs only the network fee and moves no funds.
  [`app/actions.json/route.ts`](app/actions.json/route.ts) registers the Action for Blink clients.
- **Deployer history**: [`lib/deployer.ts`](lib/deployer.ts) finds who created a token using Solana RPC
  (`SOLANA_RPC_URL`, else the public mainnet RPC). For pump.fun tokens it reads the creator pump.fun records in the
  token's bonding-curve account (one call). Otherwise the creation transaction is the oldest successful one on the
  token's Metaplex metadata account (or on the mint itself if it has none), and the deployer is the wallet that paid
  for it. Its 40 most recent transactions are then checked for other `initializeMint` calls (SPL Token or Token-2022) to
  list its other launches, with their verdicts. Results are cached per token for 24 hours, and the section loads
  separately so the autopsy never waits for it. If the creator can't be found (history longer than 3,000
  transactions) or the RPC fails, the section is hidden.

## Stack

Next.js (App Router) + TypeScript, Tailwind CSS, TradingView lightweight-charts, `@solana/actions` +
`@solana/web3.js`. Runs entirely on free tiers (Vercel Hobby, CoinGecko, Helius).
