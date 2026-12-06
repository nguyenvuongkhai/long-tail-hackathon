import type { Cause } from "./autopsy";
import type { DexPaidStatus } from "./dexscreener";
import type { RiskOverall } from "./risk";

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
  /** Unix seconds when the price first closed 90%+ below its peak. Missing in entries written before it was stored. */
  timeOfDeath?: number | null;
  liquidityUsd: number | null;
  peakDailyVolumeUsd: number;
  /** Up to 30 daily closes for the table sparkline. */
  spark: number[];
  /** Risk check at `checkedAt`, for tokens that weren't dead then. Missing in entries written before it was stored. */
  risk?: GraveRisk | null;
  /** DexScreener paid status when last checked; null if DexScreener couldn't be reached. Missing in older entries. */
  dexPaid?: { status: DexPaidStatus; paidAt: number | null } | null;
};

export type GraveRisk = { overall: RiskOverall; score: number | null; redFlags: number; warnings: number };

export type Graveyard = {
  updatedAt: string | null;
  entries: GraveEntry[];
  /** Tokens already looked at that didn't qualify (never traded $10K in a day, or no data). */
  skipped: string[];
};

export const EMPTY_GRAVEYARD: Graveyard = { updatedAt: null, entries: [], skipped: [] };

/** Reads data/graveyard.json. Tolerates the old hand-written array format and missing fields. */
export function parseGraveyard(raw: unknown): Graveyard {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...EMPTY_GRAVEYARD };
  const g = raw as Partial<Graveyard>;
  return {
    updatedAt: typeof g.updatedAt === "string" ? g.updatedAt : null,
    entries: Array.isArray(g.entries) ? g.entries : [],
    skipped: Array.isArray(g.skipped) ? g.skipped : [],
  };
}

const DAY_MS = 86_400_000;

/**
 * When a token died, in ms. Uses the exact time of death when stored; older entries only have
 * whole days of lifespan, so their time is pool creation + lifespan (approximate, to the day).
 */
export function deathTimeMs(e: GraveEntry): number | null {
  if (!e.dead) return null;
  if (e.timeOfDeath != null) return e.timeOfDeath * 1000;
  const created = e.poolCreatedAt ? Date.parse(e.poolCreatedAt) : NaN;
  return Number.isFinite(created) && Number.isFinite(e.lifespanDays) ? created + e.lifespanDays * DAY_MS : null;
}

/** Tokens that died within `days` before `asOfMs` (the dataset's update time), most recent death first. */
export function diedWithin(entries: GraveEntry[], days: number, asOfMs: number): GraveEntry[] {
  const from = asOfMs - days * DAY_MS;
  return entries
    .map((e) => ({ e, t: deathTimeMs(e) }))
    .filter((x): x is { e: GraveEntry; t: number } => x.t !== null && x.t > from && x.t <= asOfMs)
    .sort((a, b) => b.t - a.t)
    .map((x) => x.e);
}

/** Highest survival score first; entries without a score last; ties keep their order (newest check first). */
export function sortBySurvivalScore(entries: GraveEntry[]): GraveEntry[] {
  const score = (e: GraveEntry) => e.risk?.score ?? -1;
  return [...entries].sort((a, b) => score(b) - score(a));
}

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
