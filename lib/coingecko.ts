import type { Candle } from "./autopsy";

/**
 * Thin client for CoinGecko's on-chain (GeckoTerminal) endpoints.
 * Used by the Next.js server (through lib/report.ts, which is server-only) and by the
 * graveyard job in scripts/. The key is read from a non-public env var, so it never
 * reaches the browser.
 */
export const CG_PLAN = process.env.COINGECKO_PLAN === "demo" ? "demo" : "pro";
const BASE_URL =
  CG_PLAN === "pro" ? "https://pro-api.coingecko.com/api/v3" : "https://api.coingecko.com/api/v3";
const KEY_HEADER = CG_PLAN === "pro" ? "x-cg-pro-api-key" : "x-cg-demo-api-key";

/** Responses are cached for 6 hours. Dead tokens don't change, so this saves most of the call quota. */
export const REVALIDATE_SECONDS = 60 * 60 * 6;
export const NETWORK = "solana";

export class CoinGeckoError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function cg<T>(path: string, params: Record<string, string | number | undefined> = {}): Promise<T | null> {
  const key = process.env.COINGECKO_API_KEY;
  if (!key) throw new Error("COINGECKO_API_KEY is not set. Copy .env.example to .env.local and add your key.");

  const url = new URL(BASE_URL + path);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, String(v));

  let res: Response;
  for (let attempt = 0; ; attempt++) {
    res = await fetch(url, {
      headers: { accept: "application/json", [KEY_HEADER]: key },
      next: { revalidate: REVALIDATE_SECONDS }, // Next.js data cache; ignored outside Next
    });
    // Rate limited: wait and retry a few times (mostly matters for the batch job).
    if (res.status !== 429 || attempt >= 3) break;
    await new Promise((r) => setTimeout(r, 2_000 * (attempt + 1)));
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new CoinGeckoError(res.status, `CoinGecko returned ${res.status} for ${path}`);
  return (await res.json()) as T;
}

type Resource<A, R = unknown> = { id: string; type: string; attributes: A; relationships?: R };

export type TokenAttributes = {
  address: string;
  name: string;
  symbol: string;
  image_url: string | null;
  price_usd: string | null;
  fdv_usd: string | null;
  /** Null for many small tokens; fall back to fdv_usd. */
  market_cap_usd?: string | null;
  total_reserve_in_usd: string | null;
  /** Set when the token is also a listed CoinGecko coin (e.g. "bonk"); null for most meme coins. */
  coingecko_coin_id?: string | null;
  /** Present for launchpad tokens (e.g. pump.fun); points at the DEX pool the token graduated to. */
  launchpad_details?: { completed?: boolean; migrated_destination_pool_address?: string | null } | null;
};
type TokenRelationships = { top_pools?: { data: { id: string; type: string }[] } };

/** GET /onchain/networks/solana/tokens/{address} */
export async function getToken(address: string) {
  const r = await cg<{ data: Resource<TokenAttributes, TokenRelationships> }>(
    `/onchain/networks/${NETWORK}/tokens/${address}`,
  );
  return r?.data ?? null;
}

export type TokenInfoAttributes = {
  image_url?: string | null;
  gt_score?: number | null;
  mint_authority?: string | null;
  freeze_authority?: string | null;
  holders?: {
    count?: number | null;
    distribution_percentage?: { top_10?: string | number | null } | null;
  } | null;
};

/** GET /onchain/networks/solana/tokens/{address}/info — security and holder data */
export async function getTokenInfo(address: string) {
  const r = await cg<{ data: Resource<TokenInfoAttributes> }>(`/onchain/networks/${NETWORK}/tokens/${address}/info`);
  return r?.data ?? null;
}

export type PoolAttributes = {
  address: string;
  name: string;
  reserve_in_usd: string | null;
  pool_created_at: string | null;
};
type PoolRelationships = { dex?: { data: { id: string } } };

/** GET /onchain/networks/solana/tokens/{address}/pools — every pool trading this token */
export async function getTokenPools(address: string) {
  const r = await cg<{ data: Resource<PoolAttributes, PoolRelationships>[] }>(
    `/onchain/networks/${NETWORK}/tokens/${address}/pools`,
  );
  return r?.data ?? [];
}

/** GET /onchain/networks/solana/pools/{pool} */
export async function getPool(poolAddress: string) {
  const r = await cg<{ data: Resource<PoolAttributes, PoolRelationships> }>(
    `/onchain/networks/${NETWORK}/pools/${poolAddress}`,
  );
  return r?.data ?? null;
}

/** GET /onchain/networks/solana/pools/{pool}/ohlcv/{timeframe} — candles priced in USD for `token`, oldest first. */
export async function getPoolOhlcv(
  poolAddress: string,
  timeframe: "day" | "hour" | "minute",
  opts: { token: string; aggregate?: number; limit?: number; beforeTimestamp?: number },
): Promise<Candle[]> {
  const r = await cg<{ data: { attributes: { ohlcv_list: [number, number, number, number, number, number][] } } }>(
    `/onchain/networks/${NETWORK}/pools/${poolAddress}/ohlcv/${timeframe}`,
    {
      aggregate: opts.aggregate,
      limit: opts.limit,
      before_timestamp: opts.beforeTimestamp,
      currency: "usd",
      token: opts.token,
    },
  );
  return (r?.data?.attributes?.ohlcv_list ?? [])
    .map(([time, open, high, low, close, volume]) => ({ time, open, high, low, close, volume }))
    .sort((a, b) => a.time - b.time);
}

/**
 * GET /coins/{id}/market_chart — a listed coin's whole history, aggregated across all markets.
 * Returned as daily pseudo-candles (open = previous day's price) so the same rules apply.
 */
export async function getCoinDailyHistory(coinId: string): Promise<Candle[]> {
  const r = await cg<{ prices: [number, number][]; total_volumes: [number, number][] }>(
    `/coins/${encodeURIComponent(coinId)}/market_chart`,
    { vs_currency: "usd", days: "max", interval: "daily" },
  );
  const prices = r?.prices ?? [];
  const volumes = new Map((r?.total_volumes ?? []).map(([t, v]) => [t, v]));
  const candles: Candle[] = [];
  let prev: number | null = null;
  for (const [ms, price] of prices) {
    if (!(price > 0)) continue;
    const open = prev ?? price;
    candles.push({
      time: Math.floor(ms / 1000),
      open,
      high: Math.max(open, price),
      low: Math.min(open, price),
      close: price,
      volume: volumes.get(ms) ?? 0,
    });
    prev = price;
  }
  return candles;
}

/**
 * GET /onchain/networks/solana/tokens/{address}/top_holders
 * Share of supply held by the 10 largest holders, excluding liquidity pools (labelled "LP",
 * or any address in `poolAddresses`). Pools hold tokens for trading, not as insiders.
 * Returns null when CoinGecko has no holder data.
 */
export async function getTop10ExcludingPools(address: string, poolAddresses: string[] = []): Promise<number | null> {
  const r = await cg<{
    data: { attributes: { holders: { address: string; label: string | null; percentage: string }[] } };
  }>(`/onchain/networks/${NETWORK}/tokens/${address}/top_holders`, { holders: 25 });
  const holders = r?.data?.attributes?.holders;
  if (!holders?.length) return null;
  const pools = new Set(poolAddresses);
  const real = holders.filter((h) => h.label?.toUpperCase() !== "LP" && !pools.has(h.address));
  return real.slice(0, 10).reduce((sum, h) => sum + (Number(h.percentage) || 0), 0);
}

export type MegafilterPool = {
  poolAddress: string;
  tokenAddress: string;
  name: string;
  createdAt: string | null;
  dex: string | null;
};

/**
 * GET /onchain/pools/megafilter — Solana pools on `dex` created between `minHours` and `maxHours` ago,
 * newest first. Analyst-plan endpoint (the free hackathon key includes it until 31 Dec 2026).
 */
export async function getPoolsCreatedBetween(opts: {
  dex: string;
  minHours: number;
  maxHours: number;
  page: number;
}): Promise<MegafilterPool[]> {
  const r = await cg<{
    data: Resource<PoolAttributes, PoolRelationships & { base_token?: { data: { id: string } } }>[];
  }>(`/onchain/pools/megafilter`, {
    networks: NETWORK,
    dexes: opts.dex,
    sort: "pool_created_at_desc",
    pool_created_hour_min: opts.minHours,
    pool_created_hour_max: opts.maxHours,
    page: opts.page,
  });
  return (r?.data ?? []).flatMap((p) => {
    const base = p.relationships?.base_token?.data.id;
    if (!base) return [];
    return [
      {
        poolAddress: p.attributes.address,
        tokenAddress: base.replace(new RegExp(`^${NETWORK}_`), ""),
        name: p.attributes.name,
        createdAt: p.attributes.pool_created_at,
        dex: p.relationships?.dex?.data.id ?? null,
      },
    ];
  });
}

/** Pool ids look like "solana_<address>". */
export function poolAddressFromId(id: string): string {
  return id.replace(new RegExp(`^${NETWORK}_`), "");
}
