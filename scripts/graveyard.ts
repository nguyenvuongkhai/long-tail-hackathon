/**
 * Graveyard job: samples graduated pump.fun tokens and autopsies them at 7 and 30 days old.
 * Results go to data/graveyard.json, which the home page reads (no API calls at page load).
 *
 * Scheduled run (GitHub Actions, every 6 hours):
 *   npx tsx scripts/graveyard.ts
 *     → tokens whose pool turned 7 days old in the last 6 hours, plus 30-day re-checks
 *
 * One-off backfill so the graveyard isn't empty on day one:
 *   npx tsx scripts/graveyard.ts --backfill-days 14 --per-slot 6
 *     → for each 6-hour slot between 7 and 7+14 days ago, up to 6 tokens
 *
 * Options: --per-slot N (default 40), --dry-run (don't write the file),
 *   --rescore-survivors (also re-check survivors that have no survival score yet; ~6 calls each),
 *   --refresh-dex-paid (look up DexScreener paid status for entries that don't have it; no CoinGecko calls).
 * Locally, load your key first: node --env-file=.env.local … or `npm run graveyard`.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { CAUSES } from "../lib/autopsy";
import { buildAutopsyUncached } from "../lib/build";
import { dexPaid, getDexOrders } from "../lib/dexscreener";
import { riskFromReport } from "../lib/risk";
import { getPoolsCreatedBetween, type MegafilterPool } from "../lib/coingecko";
import { EMPTY_GRAVEYARD, SAMPLE, type GraveEntry, type Graveyard } from "../lib/graveyard";

const FILE = resolve(process.cwd(), "data/graveyard.json");
const SLOT_HOURS = 6;
const CONCURRENCY = 3; // ~6 calls per token; keeps a run under the 500 calls/min limit
const MAX_ENTRIES = 3_000;
const MAX_SKIPPED = 20_000;

function arg(name: string, fallback: number): number {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? Number(process.argv[i + 1]) : fallback;
}
const backfillDays = arg("backfill-days", 0);
const perSlot = arg("per-slot", 40);
const dryRun = process.argv.includes("--dry-run");
const rescoreSurvivors = process.argv.includes("--rescore-survivors");
const refreshDexPaid = process.argv.includes("--refresh-dex-paid");

/** DexScreener paid status for the graveyard; null if DexScreener couldn't be reached. */
async function dexPaidFor(token: string): Promise<GraveEntry["dexPaid"]> {
  try {
    const d = dexPaid(await getDexOrders(token));
    return { status: d.status, paidAt: d.paidAt };
  } catch {
    return null;
  }
}

function load(): Graveyard {
  try {
    const raw = JSON.parse(readFileSync(FILE, "utf8"));
    if (Array.isArray(raw)) return { ...EMPTY_GRAVEYARD }; // old hand-written format
    return { ...EMPTY_GRAVEYARD, ...raw };
  } catch {
    return { ...EMPTY_GRAVEYARD };
  }
}

/** Up to `limit` pools created between minHours and maxHours ago (20 per page, max 10 pages). */
async function poolsInSlot(minHours: number, maxHours: number, limit: number): Promise<MegafilterPool[]> {
  const out: MegafilterPool[] = [];
  for (let page = 1; page <= 10 && out.length < limit; page++) {
    const batch = await getPoolsCreatedBetween({ dex: SAMPLE.dex, minHours, maxHours, page });
    out.push(...batch);
    if (batch.length < 20) break;
  }
  return out.slice(0, limit);
}

async function autopsy(pool: MegafilterPool): Promise<GraveEntry | "skip"> {
  const report = await buildAutopsyUncached(pool.tokenAddress);
  const s = report?.verdict.stats;
  if (!report || !s) return "skip";
  const peakDailyVolumeUsd = Math.max(0, ...report.daily.map((c) => c.volume));
  if (peakDailyVolumeUsd < SAMPLE.minPeakDailyVolumeUsd) return "skip";

  const dead = CAUSES[report.verdict.cause].dead;
  const risk = dead ? null : riskFromReport(report);
  const dex = await dexPaidFor(report.address);
  const created = pool.createdAt ? Date.parse(pool.createdAt) : NaN;
  const ageDays = Number.isFinite(created) ? Math.floor((Date.now() - created) / 86_400_000) : 7;
  return {
    address: report.address,
    name: report.name,
    symbol: report.symbol,
    imageUrl: report.imageUrl,
    poolCreatedAt: pool.createdAt,
    checkedAt: new Date().toISOString(),
    checkedAtAgeDays: ageDays,
    cause: report.verdict.cause,
    dead,
    peakPrice: s.peakPrice,
    drawdown: s.drawdown,
    lifespanDays: s.lifespanDays,
    timeOfDeath: s.timeOfDeath,
    liquidityUsd: s.liquidityUsd,
    peakDailyVolumeUsd,
    spark: report.daily.slice(-30).map((c) => Number(c.close.toPrecision(4))),
    dexPaid: dex,
    risk: risk && { overall: risk.overall, score: risk.score, redFlags: risk.redFlags, warnings: risk.warnings },
  };
}

/** Runs `fn` over items with limited concurrency. */
async function mapLimit<T, R>(items: T[], fn: (t: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (next < items.length) {
        const i = next++;
        results[i] = await fn(items[i]);
      }
    }),
  );
  return results;
}

async function main() {
  const data = load();
  const known = new Set([...data.entries.map((e) => e.address), ...data.skipped]);

  // 1. Candidates: pools that just turned 7 days old (or, for a backfill, each slot back to 7 + N days).
  const slots: [number, number][] = [];
  const firstHour = 24 * SAMPLE.checkAgesDays[0];
  const lastHour = backfillDays > 0 ? firstHour + 24 * backfillDays : firstHour + SLOT_HOURS;
  for (let h = firstHour; h < lastHour; h += SLOT_HOURS) slots.push([h, h + SLOT_HOURS]);

  // Up to perSlot tokens we haven't seen from each slot (fetching a few extra to make up for known ones).
  const fresh: MegafilterPool[] = [];
  const seen = new Set<string>();
  for (const [min, max] of slots) {
    const picked = (await poolsInSlot(min, max, Math.min(perSlot * 2, 200)))
      .filter((p) => !known.has(p.tokenAddress) && !seen.has(p.tokenAddress))
      .slice(0, perSlot);
    for (const p of picked) seen.add(p.tokenAddress);
    fresh.push(...picked);
  }

  // 2. 30-day re-checks: tokens that were alive at 7 days and are now 30+ days old.
  const recheck = data.entries.filter((e) => {
    if (e.dead || e.checkedAtAgeDays >= SAMPLE.checkAgesDays[1] || !e.poolCreatedAt) return false;
    return Date.now() - Date.parse(e.poolCreatedAt) >= SAMPLE.checkAgesDays[1] * 86_400_000;
  });

  // Optional: survivors stored before the survival score existed.
  const rechecking = new Set(recheck.map((e) => e.address));
  if (rescoreSurvivors) {
    for (const e of data.entries) if (!e.dead && e.risk === undefined && !rechecking.has(e.address)) recheck.push(e);
  }

  console.log(`slots: ${slots.length}, new candidates: ${fresh.length}, re-checks: ${recheck.length}`);

  // 3. Autopsies
  let added = 0;
  let skipped = 0;
  let failed = 0;
  const work: MegafilterPool[] = [
    ...fresh,
    ...recheck.map((e) => ({ poolAddress: "", tokenAddress: e.address, name: e.name, createdAt: e.poolCreatedAt, dex: SAMPLE.dex })),
  ];
  const results = await mapLimit(work, async (p) => {
    try {
      return await autopsy(p);
    } catch (err) {
      failed++;
      console.warn(`  ! ${p.name} (${p.tokenAddress}): ${(err as Error).message}`);
      return null;
    }
  });

  const byAddress = new Map(data.entries.map((e) => [e.address, e]));
  results.forEach((r, i) => {
    const addr = work[i].tokenAddress;
    if (r === "skip") {
      if (!byAddress.has(addr)) {
        data.skipped.push(addr);
        skipped++;
      }
    } else if (r) {
      if (!byAddress.has(addr)) added++;
      byAddress.set(addr, r);
      console.log(`  ${r.dead ? "✝" : "♥"} ${r.symbol.padEnd(12)} ${CAUSES[r.cause].title}`);
    }
  });

  // Optional: DexScreener status for entries stored before it existed (or when it failed). DexScreener's
  // free API allows about 60 requests a minute, so these go one at a time, a second apart.
  if (refreshDexPaid) {
    const missing = [...byAddress.values()].filter((e) => e.dexPaid == null);
    console.log(`DexScreener look-ups: ${missing.length}`);
    for (const e of missing) {
      e.dexPaid = await dexPaidFor(e.address);
      await new Promise((r) => setTimeout(r, 1_000));
    }
  }

  data.entries = [...byAddress.values()]
    .sort((a, b) => Date.parse(b.checkedAt) - Date.parse(a.checkedAt))
    .slice(0, MAX_ENTRIES);
  data.skipped = data.skipped.slice(-MAX_SKIPPED);
  data.updatedAt = new Date().toISOString();

  console.log(`added ${added}, skipped ${skipped} (never a real launch / no data), failed ${failed}; total ${data.entries.length}`);
  if (dryRun) console.log("dry run: file not written");
  else writeFileSync(FILE, JSON.stringify(data, null, 1) + "\n");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
