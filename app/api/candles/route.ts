import { MINUTE_CANDLE_LIMIT, parseCandleQuery, timeframe } from "@/lib/candles";
import { getPoolOhlcv } from "@/lib/coingecko";

/**
 * GET /api/candles?pool=…&token=…&tf=5m|15m[&before=unix seconds]
 * Minute candles for the price chart, fetched only when someone picks 5m or 15m.
 * One CoinGecko call per request; the response is cached on the CDN for 6 hours
 * (CoinGecko responses are also cached in the Next.js data cache).
 */
export async function GET(req: Request) {
  const q = parseCandleQuery(new URL(req.url).searchParams);
  if (!q) return Response.json({ error: "Invalid pool, token, tf or before" }, { status: 400 });
  const tf = timeframe(q.tf)!;

  try {
    const candles = await getPoolOhlcv(q.pool, "minute", {
      token: q.token,
      aggregate: "aggregate" in tf ? tf.aggregate : undefined,
      limit: MINUTE_CANDLE_LIMIT,
      beforeTimestamp: q.before ?? undefined,
    });
    return Response.json(
      { candles },
      { headers: { "cache-control": "public, s-maxage=21600, stale-while-revalidate=86400" } },
    );
  } catch {
    return Response.json({ error: "CoinGecko is busy or unavailable. Try again in a minute." }, { status: 502 });
  }
}
