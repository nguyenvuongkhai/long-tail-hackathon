import type { Cause } from "./autopsy";

/**
 * The graveyard dataset, written by scripts/graveyard.ts (run on a schedule by GitHub Actions)
 * and read by the home page. Stored as data/graveyard.json in the repo.
 */

/** Which tokens get sampled: graduated pump.fun tokens (pools on PumpSwap). */
export const SAMPLE = {
  dex: "pumpswap",
  /** A token counts as a real launch only if some day once traded at least this much. */
  minPeakDailyVolumeUsd: 10_000,
  /** First check at 7 days old, re-check survivors at 30. */
  checkAgesDays: [7, 30],
} as const;

export type GraveEntry = {
  address: string;
  name: string;
  symbol: string;
  imageUrl: string | null;
  poolCreatedAt: string | null;
  /** When the latest autopsy ran, and how old the pool was then. */
  checkedAt: string;
  checkedAtAgeDays: number;
  cause: Cause;
  dead: boolean;
  peakPrice: number;
  drawdown: number;
  lifespanDays: number;
  liquidityUsd: number | null;
  peakDailyVolumeUsd: number;
  /** Up to 30 daily closes for the table sparkline. */
  spark: number[];
};

export type Graveyard = {
  updatedAt: string | null;
  entries: GraveEntry[];
  /** Tokens already looked at that didn't qualify (never traded $10K in a day, or no data). */
  skipped: string[];
};

export const EMPTY_GRAVEYARD: Graveyard = { updatedAt: null, entries: [], skipped: [] };

export function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Headline numbers for the home page. */
export function graveyardStats(entries: GraveEntry[]) {
  const dead = entries.filter((e) => e.dead);
  const firstWeek = entries.filter((e) => e.checkedAtAgeDays < 30);
  return {
    checked: entries.length,
    deadShare: entries.length ? dead.length / entries.length : null,
    /** Share of tokens already dead at their 7-day check. */
    deadWithinWeek: firstWeek.length ? firstWeek.filter((e) => e.dead).length / firstWeek.length : null,
    rugShare: dead.length ? dead.filter((e) => e.cause === "liquidity_pulled").length / dead.length : null,
    medianLifespanDays: median(dead.map((e) => e.lifespanDays)),
  };
}
