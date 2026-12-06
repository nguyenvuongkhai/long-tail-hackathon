import Link from "next/link";
import graveyardJson from "@/data/graveyard.json";
import { CauseBadge } from "./CauseBadge";
import { SearchForm } from "./SearchForm";
import { Sparkline } from "./Sparkline";
import { CAUSES, RULES, type Cause } from "@/lib/autopsy";
import { isoDay, isoHour, pct, usd } from "@/lib/format";
import {
  SAMPLE,
  diedWithin,
  graveyardStats,
  parseGraveyard,
  sortBySurvivalScore,
  type GraveEntry,
  type GraveRisk,
} from "@/lib/graveyard";
import { RISK_TITLES } from "@/lib/risk";

// Written by scripts/graveyard.ts on a schedule; no API calls when the page loads.
// Every filter/page is pre-built (static), so switching filters is served from the CDN.
const graveyard = parseGraveyard(graveyardJson as unknown);

const DEATH_CAUSES: Cause[] = ["liquidity_pulled", "insider_dump", "sudden_collapse", "slow_bleed", "abandoned"];
// "Now" for the time filters: when the data was last updated (the pages are rebuilt then).
const asOfMs = graveyard.updatedAt ? Date.parse(graveyard.updatedAt) : Date.now();
const byCause = (match: (c: Cause) => boolean) => (entries: GraveEntry[]) => entries.filter((e) => match(e.cause));

type Filter = { id: string; label: string; group: "verdict" | "died"; rows: (entries: GraveEntry[]) => GraveEntry[] };
export const FILTERS: Filter[] = [
  { id: "all", label: "All", group: "verdict", rows: (es) => es },
  { id: "dead", label: "Dead", group: "verdict", rows: byCause((c) => CAUSES[c].dead) },
  { id: "liquidity_pulled", label: "Rug pulls", group: "verdict", rows: byCause((c) => c === "liquidity_pulled") },
  { id: "insider_dump", label: "Insider dumps", group: "verdict", rows: byCause((c) => c === "insider_dump") },
  // Survivors: safest first.
  { id: "alive", label: "Survivors", group: "verdict", rows: (es) => sortBySurvivalScore(byCause((c) => c === "alive")(es)) },
  // Died in the last…: most recent death first.
  { id: "died-24h", label: "24h", group: "died", rows: (es) => diedWithin(es, 1, asOfMs) },
  { id: "died-7d", label: "7d", group: "died", rows: (es) => diedWithin(es, 7, asOfMs) },
  { id: "died-30d", label: "30d", group: "died", rows: (es) => diedWithin(es, 30, asOfMs) },
];
export const PAGE_SIZE = 50;

export function filterRows(filterId: string) {
  const f = FILTERS.find((x) => x.id === filterId);
  return f ? f.rows(graveyard.entries) : null;
}

/** "/" for the first page of everything, otherwise /graves/{filter}[/{page}]. */
export function graveHref(filterId: string, page = 1) {
  if (filterId === "all" && page === 1) return "/";
  return `/graves/${filterId}${page > 1 ? `/${page}` : ""}`;
}

export function GraveyardView({ filterId, page }: { filterId: string; page: number }) {
  const active = FILTERS.find((f) => f.id === filterId) ?? FILTERS[0];
  const rows = filterRows(active.id) ?? [];
  const pageNum = Math.max(1, Math.min(page, Math.ceil(rows.length / PAGE_SIZE) || 1));
  const shown = rows.slice((pageNum - 1) * PAGE_SIZE, pageNum * PAGE_SIZE);

  const st = graveyardStats(graveyard.entries);
  const summary = [
    { label: "Tokens autopsied", value: st.checked.toLocaleString() },
    { label: "Dead within 7 days", value: pct(st.deadWithinWeek), down: true },
    { label: "Deaths that were rug pulls", value: pct(st.rugShare), down: true },
    {
      label: "Median lifespan",
      value:
        st.medianLifespanDays === null
          ? "—"
          : `${Math.round(st.medianLifespanDays)} day${Math.round(st.medianLifespanDays) === 1 ? "" : "s"}`,
    },
  ];

  const href = graveHref;
  const showScore = active.id === "alive";
  const columns = showScore ? 9 : 8;

  return (
    <div className="space-y-10 pt-8">
      <section className="space-y-2">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Solana token graveyard</h1>
        <p className="max-w-2xl text-sm text-muted sm:text-base">
          Every 6 hours we autopsy a sample of pump.fun tokens that graduated to PumpSwap a week earlier, and check the
          survivors again at 30 days. Only real launches count: tokens that once traded $
          {SAMPLE.minPeakDailyVolumeUsd.toLocaleString()}+ in a day.{" "}
          <Link href="/insights" className="font-semibold text-fg underline hover:text-brand">
            See what the graveyard shows →
          </Link>
        </p>
        <div className="pt-2 md:hidden">
          <SearchForm />
        </div>
      </section>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {summary.map((s) => (
          <div key={s.label} className="rounded-xl border border-border bg-surface p-4">
            <p className="text-xs font-medium text-muted">{s.label}</p>
            <p className={`mt-1 text-xl font-bold ${s.down ? "text-down" : ""}`}>{s.value}</p>
          </div>
        ))}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav className="flex flex-wrap items-center gap-x-3 gap-y-2" aria-label="Filter graves">
            <div className="flex flex-wrap gap-1">
              {FILTERS.filter((f) => f.group === "verdict").map((f) => (
                <Link
                  key={f.id}
                  href={href(f.id)}
                  scroll={false}
                  aria-current={f.id === active.id ? "page" : undefined}
                  className={`inline-flex h-8 items-center rounded-md px-3 text-sm font-bold transition-colors ${
                    f.id === active.id
                      ? "border border-border bg-surface-2 text-fg shadow-[inset_0_-3px_0_var(--border)]"
                      : "text-muted hover:bg-surface-2 hover:text-fg"
                  }`}
                >
                  {f.label}
                </Link>
              ))}
            </div>
            {/* Time windows: one segmented switch, so they don't read as more verdict tabs. */}
            <div className="inline-flex h-8 items-stretch overflow-hidden rounded-md border border-border text-sm" role="group" aria-label="Died in the last">
              <span className="flex items-center bg-surface-2 px-2.5 text-xs font-semibold text-muted">Died in last</span>
              {FILTERS.filter((f) => f.group === "died").map((f) => (
                <Link
                  key={f.id}
                  href={href(f.id)}
                  scroll={false}
                  aria-current={f.id === active.id ? "page" : undefined}
                  className={`flex items-center border-l border-border px-3 font-bold transition-colors ${
                    f.id === active.id ? "bg-brand text-white" : "text-muted hover:bg-surface-2 hover:text-fg"
                  }`}
                >
                  {f.label}
                </Link>
              ))}
            </div>
          </nav>
          {graveyard.updatedAt && (
            <p className="text-xs text-muted">Updated {isoHour(graveyard.updatedAt)}</p>
          )}
        </div>

        <div className="overflow-x-auto rounded-xl border border-border bg-surface">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-border text-xs text-muted">
                <th className="w-10 px-4 py-3 text-left font-semibold">#</th>
                <th className="px-2 py-3 text-left font-semibold">Token</th>
                <th className="px-2 py-3 text-left font-semibold">Verdict</th>
                {showScore && (
                  <th className="px-2 py-3 text-left font-semibold" title="Risk check at the last autopsy: 100 = every signal OK">
                    Survival score
                  </th>
                )}
                <th className="px-2 py-3 text-right font-semibold">Peak</th>
                <th className="px-2 py-3 text-right font-semibold">From peak</th>
                <th className="px-2 py-3 text-right font-semibold">Lived</th>
                <th className="px-2 py-3 text-right font-semibold">Launched</th>
                <th className="px-4 py-3 text-right font-semibold">Life</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((e, i) => (
                <tr key={e.address} className="border-b border-border last:border-0 hover:bg-surface-2">
                  <td className="px-4 py-3 text-muted">{(pageNum - 1) * PAGE_SIZE + i + 1}</td>
                  <td className="max-w-[220px] px-2 py-3">
                    <Link href={`/token/${e.address}`} className="flex items-center gap-2.5 font-semibold hover:text-brand">
                      <TokenAvatar src={e.imageUrl} symbol={e.symbol} />
                      <span className="truncate">{e.name}</span>
                      <span className="shrink-0 text-xs font-normal text-muted">{e.symbol}</span>
                    </Link>
                  </td>
                  <td className="px-2 py-3">
                    <CauseBadge cause={e.cause} />
                  </td>
                  {showScore && (
                    <td className="px-2 py-3">
                      <SurvivalScore risk={e.risk} checkedAtAgeDays={e.checkedAtAgeDays} />
                    </td>
                  )}
                  <td className="px-2 py-3 text-right">{usd(e.peakPrice)}</td>
                  <td className={`px-2 py-3 text-right font-medium ${e.dead ? "text-down" : ""}`}>-{pct(e.drawdown)}</td>
                  <td className="px-2 py-3 text-right">{e.dead ? `${e.lifespanDays}d` : "—"}</td>
                  <td className="px-2 py-3 text-right text-muted">{e.poolCreatedAt ? isoDay(e.poolCreatedAt) : "—"}</td>
                  <td className="px-4 py-2 text-right">
                    <Sparkline values={e.spark} up={!e.dead} />
                  </td>
                </tr>
              ))}
              {shown.length === 0 && (
                <tr>
                  <td colSpan={columns} className="px-4 py-10 text-center text-muted">
                    {graveyard.entries.length === 0
                      ? "The first graveyard run hasn't happened yet. Search any token above to run an autopsy now."
                      : "No tokens match this filter yet."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {active.group === "died" && (
          <p className="text-xs text-muted">
            Counted back from the last update{graveyard.updatedAt ? ` (${isoHour(graveyard.updatedAt)})` : ""}. Tokens
            autopsied before the exact time of death was stored are placed to the day.
          </p>
        )}

        {rows.length > PAGE_SIZE && (
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted">
              {(pageNum - 1) * PAGE_SIZE + 1}–{Math.min(pageNum * PAGE_SIZE, rows.length)} of {rows.length}
            </span>
            <div className="flex gap-2">
              {pageNum > 1 && (
                <Link href={href(active.id, pageNum - 1)} className="font-semibold hover:text-brand">
                  ← Newer
                </Link>
              )}
              {pageNum * PAGE_SIZE < rows.length && (
                <Link href={href(active.id, pageNum + 1)} className="font-semibold hover:text-brand">
                  Older →
                </Link>
              )}
            </div>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold">How a cause of death is decided</h2>
        <p className="max-w-3xl text-sm text-muted">
          A token is dead when its price is {RULES.deadDrawdown * 100}%+ below its peak and either liquidity is under $
          {RULES.deadLiquidityUsd.toLocaleString()} or last week&apos;s volume is under {RULES.deadVolumeRatio * 100}% of
          its best week and under ${RULES.deadWeeklyVolumeUsd.toLocaleString()}. Then the first matching pattern wins.
          No AI guesswork.
        </p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {DEATH_CAUSES.map((c) => (
            <div key={c} className="rounded-xl border border-border bg-surface p-4">
              <CauseBadge cause={c} />
              <p className="mt-2 text-sm text-muted">{CAUSES[c].rule}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function TokenAvatar({ src, symbol }: { src: string | null; symbol: string }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className="h-6 w-6 shrink-0 rounded-full" />
  ) : (
    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-surface-2 text-[10px] font-bold text-muted">
      {symbol.slice(0, 2).toUpperCase()}
    </span>
  );
}

const SCORE_TONE: Record<GraveRisk["overall"], string> = {
  high: "text-down",
  elevated: "text-peak",
  low: "text-up",
  unknown: "text-muted",
};

/** "75 · Low risk", from the risk check stored at the token's last autopsy. */
function SurvivalScore({ risk, checkedAtAgeDays }: { risk?: GraveRisk | null; checkedAtAgeDays: number }) {
  if (!risk || risk.score === null) return <span className="text-muted">—</span>;
  return (
    <span className="whitespace-nowrap" title={`At its day-${checkedAtAgeDays} check`}>
      <span className={`font-bold ${SCORE_TONE[risk.overall]}`}>{risk.score}</span>
      <span className="text-xs text-muted"> · {RISK_TITLES[risk.overall]}</span>
    </span>
  );
}
