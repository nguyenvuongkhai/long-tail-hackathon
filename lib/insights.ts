import { CAUSES, type Cause } from "./autopsy";
import { median, type GraveEntry, type Graveyard } from "./graveyard";

/**
 * Statistics for the /insights page, computed from data/graveyard.json at build time.
 * Pure functions only, so they're easy to test.
 */

const DAY_MS = 86_400_000;

/** Causes of death, in the order they're checked. */
export const DEATH_CAUSES: Cause[] = ["liquidity_pulled", "insider_dump", "sudden_collapse", "slow_bleed", "abandoned"];

export type CauseShare = { cause: Cause; count: number; share: number };

/** How many deaths each cause accounts for, as a count and as a share of all deaths. */
export function causeBreakdown(entries: GraveEntry[]): { deaths: number; causes: CauseShare[] } {
  const dead = entries.filter((e) => e.dead && CAUSES[e.cause]?.dead);
  return {
    deaths: dead.length,
    causes: DEATH_CAUSES.map((cause) => {
      const count = dead.filter((e) => e.cause === cause).length;
      return { cause, count, share: dead.length ? count / dead.length : 0 };
    }),
  };
}

/** Start (Monday 00:00 UTC) of the week containing `ms`, as "YYYY-MM-DD". */
export function weekStartUtc(ms: number): string {
  const d = new Date(ms);
  const daysSinceMonday = (d.getUTCDay() + 6) % 7;
  const monday = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - daysSinceMonday);
  return new Date(monday).toISOString().slice(0, 10);
}

export type WeekCauses = { week: string; deaths: number; causes: CauseShare[] };

/** Cause-of-death mix per launch week (the Monday-UTC week the pool was created), oldest week first. */
export function causesByLaunchWeek(entries: GraveEntry[]): WeekCauses[] {
  const byWeek = new Map<string, GraveEntry[]>();
  for (const e of entries) {
    if (!e.dead || !e.poolCreatedAt) continue;
    const created = Date.parse(e.poolCreatedAt);
    if (!Number.isFinite(created)) continue;
    const week = weekStartUtc(created);
    byWeek.set(week, [...(byWeek.get(week) ?? []), e]);
  }
  return [...byWeek.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([week, dead]) => ({ week, ...causeBreakdown(dead) }));
}

/**
 * Age at death in days, from pool creation to time of death.
 * Uses the exact time of death when stored; older entries only have whole days (rounded up).
 */
export function deathAgeDays(e: GraveEntry): number | null {
  if (!e.dead) return null;
  const created = e.poolCreatedAt ? Date.parse(e.poolCreatedAt) : NaN;
  if (e.timeOfDeath != null && Number.isFinite(created)) {
    return Math.max(0, (e.timeOfDeath * 1000 - created) / DAY_MS);
  }
  return Number.isFinite(e.lifespanDays) ? e.lifespanDays : null;
}

export function medianLifespanDays(entries: GraveEntry[]): number | null {
  return median(entries.map(deathAgeDays).filter((d): d is number => d !== null));
}

export type DeadByDay = { day: number; dead: number; known: number; share: number | null };

/**
 * Share of tokens dead by day `n`, without survivorship bias:
 * - only pools at least `n` days old as of `asOfMs` count;
 * - a token is known dead by day n if it died at age ≤ n;
 * - it's known not dead by day n if it was last checked at age ≥ n (and hadn't died by n);
 * - otherwise (a survivor not re-checked at that age yet) it's left out.
 */
export function deadByDay(entries: GraveEntry[], n: number, asOfMs: number): DeadByDay {
  let dead = 0;
  let known = 0;
  for (const e of entries) {
    const created = e.poolCreatedAt ? Date.parse(e.poolCreatedAt) : NaN;
    if (!Number.isFinite(created) || asOfMs - created < n * DAY_MS) continue;
    const age = deathAgeDays(e);
    if (age !== null && age <= n) {
      dead++;
      known++;
    } else if (e.checkedAtAgeDays >= n) {
      known++;
    }
  }
  return { day: n, dead, known, share: known ? dead / known : null };
}

/** Deaths per UTC hour (0–23), from entries that have an exact time of death. */
export function hourOfDeath(entries: GraveEntry[]): { counts: number[]; known: number; peakHour: number | null } {
  const counts = Array.from({ length: 24 }, () => 0);
  let known = 0;
  for (const e of entries) {
    if (!e.dead || e.timeOfDeath == null) continue;
    counts[new Date(e.timeOfDeath * 1000).getUTCHours()]++;
    known++;
  }
  const max = Math.max(...counts);
  return { counts, known, peakHour: known ? counts.indexOf(max) : null };
}

export type Insights = {
  asOf: string | null;
  checked: number;
  breakdown: ReturnType<typeof causeBreakdown>;
  byWeek: WeekCauses[];
  medianLifespanDays: number | null;
  deadBy: DeadByDay[];
  hours: ReturnType<typeof hourOfDeath>;
};

export function computeInsights(g: Graveyard, nowMs = Date.now()): Insights {
  const asOfMs = g.updatedAt ? Date.parse(g.updatedAt) : nowMs;
  return {
    asOf: g.updatedAt,
    checked: g.entries.length,
    breakdown: causeBreakdown(g.entries),
    byWeek: causesByLaunchWeek(g.entries),
    medianLifespanDays: medianLifespanDays(g.entries.filter((e) => e.dead)),
    deadBy: [7, 30].map((n) => deadByDay(g.entries, n, asOfMs)),
    hours: hourOfDeath(g.entries),
  };
}
