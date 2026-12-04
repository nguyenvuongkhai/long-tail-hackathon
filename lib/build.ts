import { diagnose, worstDrop, type Candle, type Verdict } from "./autopsy";
import {
  getCoinDailyHistory,
  getPool,
  getPoolOhlcv,
  getToken,
  getTokenInfo,
  getTokenPools,
  getTop10ExcludingPools,
  poolAddressFromId,
} from "./coingecko";

/**
 * Where the daily history comes from:
 * - "coin": a listed CoinGecko coin's full history, aggregated across all markets
 * - "pool": one DEX pool's history, which starts when that pool was created
 */
export type HistorySource = "coin" | "pool";

export type AutopsyReport = {
  address: string;
  name: string;
  symbol: string;
  imageUrl: string | null;
  poolAddress: string | null;
  poolName: string | null;
  dexId: string | null;
  historySource: HistorySource;
  daily: Candle[];
  hourly: Candle[];
  verdict: Verdict;
  /** Raw inputs, kept for the risk check so it needs no extra API calls. */
  liquidityUsd: number | null;
  top10Pct: number | null;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  marketCapUsd: number | null;
  /** "Market cap", or "FDV" when CoinGecko has no market cap for the token. */
  marketCapLabel: "Market cap" | "FDV";
};

function num(v: string | number | null | undefined): number | null {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Collects everything for one autopsy (no caching; plain module so scripts can use it). About 5–6 CoinGecko calls, all cached.
 * Returns null when CoinGecko doesn't know the token.
 */
export async function buildAutopsyUncached(address: string): Promise<AutopsyReport | null> {
  const [token, info] = await Promise.all([
    getToken(address),
    // Token info can be missing for some tokens or plans; the autopsy still works without it.
    getTokenInfo(address).catch(() => null),
  ]);
  if (!token) return null;

  // Find the main pool. Dead tokens often have an empty `top_pools` list, so fall back to
  // the pool a launchpad token graduated to, then to any pool CoinGecko lists for it.
  const topPoolId = token.relationships?.top_pools?.data?.[0]?.id;
  let poolAddress: string | null =
    (topPoolId ? poolAddressFromId(topPoolId) : null) ??
    token.attributes.launchpad_details?.migrated_destination_pool_address ??
    null;
  if (!poolAddress) {
    const pools = await getTokenPools(address);
    poolAddress = pools[0]?.attributes.address ?? null;
  }

  // Listed coins (e.g. BONK) trade in many pools, and today's top pool can be much younger
  // than the token. Use the coin's full cross-market history when CoinGecko has one.
  const coinId = token.attributes.coingecko_coin_id;
  const [pool, poolDaily, coinDaily, top10Pct] = await Promise.all([
    poolAddress ? getPool(poolAddress) : Promise.resolve(null),
    poolAddress ? getPoolOhlcv(poolAddress, "day", { token: address, limit: 1000 }) : Promise.resolve([] as Candle[]),
    coinId ? getCoinDailyHistory(coinId).catch(() => [] as Candle[]) : Promise.resolve([] as Candle[]),
    // Token info's own top-10 figure counts the liquidity pool as a holder, which made almost every
    // pump.fun token look like an insider dump. Count real holders only; unknown if unavailable.
    getTop10ExcludingPools(address, poolAddress ? [poolAddress] : []).catch(() => null),
  ]);
  const historySource: HistorySource = coinDaily.length >= 2 ? "coin" : "pool";
  const daily = historySource === "coin" ? coinDaily : poolDaily;

  // Zoom in: the pool's hourly candles for the ~41 days up to 2 days after the worst daily fall.
  // Empty when the pool didn't exist yet at that time; the rules then fall back to daily data.
  let hourly: Candle[] = [];
  if (poolAddress && daily.length >= 2) {
    const crash = worstDrop(daily, 2 * 86_400);
    hourly = await getPoolOhlcv(poolAddress, "hour", {
      token: address,
      limit: 1000,
      beforeTimestamp: crash.time + 2 * 86_400,
    });
  }

  const liquidityUsd = num(pool?.attributes.reserve_in_usd);
  // CoinGecko reports 0 or null market cap for many small tokens; treat both as unknown.
  const positive = (n: number | null) => (n !== null && n > 0 ? n : null);
  const marketCap = positive(num(token.attributes.market_cap_usd));
  const fdv = positive(num(token.attributes.fdv_usd));

  const verdict = diagnose({
    poolFound: poolAddress !== null || historySource === "coin",
    daily,
    hourly,
    dailySource: historySource === "coin" ? "Coin market chart" : "Pool OHLCV daily",
    liquidityUsd,
    top10Pct,
    mintAuthority: info?.attributes.mint_authority,
    freezeAuthority: info?.attributes.freeze_authority,
    poolCreatedAt: pool?.attributes.pool_created_at ?? null,
  });

  return {
    address,
    name: token.attributes.name,
    symbol: token.attributes.symbol,
    imageUrl: info?.attributes.image_url ?? token.attributes.image_url ?? null,
    poolAddress,
    poolName: pool?.attributes.name ?? null,
    dexId: pool?.relationships?.dex?.data.id ?? null,
    historySource,
    daily,
    hourly,
    verdict,
    liquidityUsd,
    top10Pct,
    mintAuthority: info?.attributes.mint_authority ?? null,
    freezeAuthority: info?.attributes.freeze_authority ?? null,
    marketCapUsd: marketCap ?? fdv,
    marketCapLabel: marketCap !== null ? "Market cap" : "FDV",
  };
}
