import type { Candle, Marker } from "./autopsy";
import { isSolanaAddress } from "./solana";

/**
 * Chart time frames. 1H and 1D use the candles every autopsy already has, 4H is built from the
 * hourly ones, and 5m / 15m are fetched from CoinGecko only when picked (see app/api/candles).
 */
export const TIMEFRAMES = [
  { id: "5m", label: "5m", step: 300, from: "minute", aggregate: 5 },
  { id: "15m", label: "15m", step: 900, from: "minute", aggregate: 15 },
  { id: "1h", label: "1H", step: 3_600, from: "hourly" },
  { id: "4h", label: "4H", step: 14_400, from: "hourly" },
  { id: "1d", label: "1D", step: 86_400, from: "daily" },
] as const;

export type Timeframe = (typeof TIMEFRAMES)[number];
export type TimeframeId = Timeframe["id"];
export type MinuteTimeframeId = Extract<Timeframe, { from: "minute" }>["id"];

/** CoinGecko returns at most this many candles per request. */
export const MINUTE_CANDLE_LIMIT = 1_000;

export function timeframe(id: string): Timeframe | undefined {
  return TIMEFRAMES.find((t) => t.id === id);
}

/** Merges candles into `step`-second buckets (aligned to UTC): first open, last close, high/low extremes, summed volume. */
export function aggregateCandles(candles: Candle[], step: number): Candle[] {
  const out: Candle[] = [];
  for (const c of [...candles].sort((a, b) => a.time - b.time)) {
    const time = Math.floor(c.time / step) * step;
    const last = out[out.length - 1];
    if (last && last.time === time) {
      last.high = Math.max(last.high, c.high);
      last.low = Math.min(last.low, c.low);
      last.close = c.close;
      last.volume += c.volume;
    } else {
      out.push({ ...c, time });
    }
  }
  return out;
}

/**
 * Where a minute window should end: a third of a window after the death (else the worst fall), so the
 * event sits two thirds of the way across. Null (= the latest candles) when there's no event to show.
 * Rounded to the hour so the request, and its cache entry, stay the same between visits.
 */
export function minuteWindowEnd(markers: Marker[], tf: { step: number }, nowSec = Date.now() / 1000): number | null {
  const event = markers.find((m) => m.kind === "death") ?? markers.find((m) => m.kind === "drop");
  if (!event) return null;
  const end = Math.ceil((event.time + (tf.step * MINUTE_CANDLE_LIMIT) / 3) / 3_600) * 3_600;
  return end >= nowSec ? null : end;
}

export type CandleQuery = { pool: string; token: string; tf: MinuteTimeframeId; before: number | null };

/** Validates /api/candles query parameters; null if anything is off. */
export function parseCandleQuery(params: URLSearchParams): CandleQuery | null {
  const pool = params.get("pool") ?? "";
  const token = params.get("token") ?? "";
  const tf = timeframe(params.get("tf") ?? "");
  const beforeRaw = params.get("before");
  const before = beforeRaw === null || beforeRaw === "" ? null : Number(beforeRaw);
  if (!isSolanaAddress(pool) || !isSolanaAddress(token) || !tf || tf.from !== "minute") return null;
  if (before !== null && (!Number.isInteger(before) || before <= 0)) return null;
  return { pool, token, tf: tf.id, before };
}
