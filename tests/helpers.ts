import type { AutopsyInput, Candle } from "../lib/autopsy";

export const DAY = 86_400;
export const HOUR = 3_600;
/** 2026-11-01 00:00 UTC: a fixed start so every test is deterministic. */
export const T0 = 1_793_491_200;

/**
 * Builds candles from a list of closes. Each candle opens at the previous close, like a real chart.
 * `volumes` is either one value for every candle or one per candle.
 */
export function candles(closes: number[], opts: { start?: number; step?: number; volumes?: number | number[] } = {}): Candle[] {
  const { start = T0, step = DAY, volumes = 100_000 } = opts;
  return closes.map((close, i) => {
    const open = i === 0 ? close : closes[i - 1];
    return {
      time: start + i * step,
      open,
      high: Math.max(open, close),
      low: Math.min(open, close),
      close,
      volume: Array.isArray(volumes) ? volumes[i] : volumes,
    };
  });
}

/** `n` copies of `value`. */
export const repeat = (value: number, n: number) => Array.from({ length: n }, () => value);

/** A complete autopsy input with harmless defaults; override what a test cares about. */
export function input(overrides: Partial<AutopsyInput> & Pick<AutopsyInput, "daily">): AutopsyInput {
  const last = overrides.daily[overrides.daily.length - 1];
  return {
    poolFound: true,
    hourly: [],
    liquidityUsd: 5_000,
    top10Pct: 20,
    mintAuthority: "no",
    freezeAuthority: "no",
    poolCreatedAt: null,
    now: (last?.time ?? T0) + HOUR,
    ...overrides,
  };
}

/** Volume for a token that traded until `untilIndex` and then stopped completely. */
export function volumeUntil(total: number, untilIndex: number, perDay = 100_000): number[] {
  return Array.from({ length: total }, (_, i) => (i <= untilIndex ? perDay : 0));
}
