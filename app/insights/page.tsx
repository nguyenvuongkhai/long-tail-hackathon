import type { Metadata } from "next";
import Link from "next/link";
import graveyardJson from "@/data/graveyard.json";
import { CauseBadge } from "@/components/CauseBadge";
import { CAUSES, type Cause } from "@/lib/autopsy";
import { isoDay, pct } from "@/lib/format";
import { SAMPLE, parseGraveyard } from "@/lib/graveyard";
import { computeInsights } from "@/lib/insights";

// Built once per deploy from data/graveyard.json: no API calls when the page loads.
export const dynamic = "force-static";

export const metadata: Metadata = {
  title: "Graveyard insights · Rug Autopsy",
  description: "How graduated pump.fun tokens die: causes of death, lifespans and the hour they die.",
};

/** One colour per cause for the stacked bars and legend. */
const CAUSE_COLOR: Record<Cause, string> = {
  liquidity_pulled: "var(--down)",
  insider_dump: "#8e4ec6",
  sudden_collapse: "var(--peak)",
  slow_bleed: "#3e63dd",
  abandoned: "var(--muted)",
  alive: "var(--up)",
  not_enough_data: "var(--border)",
};

function days(d: number | null) {
  if (d === null) return "—";
  const v = d < 10 ? d.toFixed(1) : String(Math.round(d));
  return `${v} day${v === "1" || v === "1.0" ? "" : "s"}`;
}

export default function InsightsPage() {
  const g = parseGraveyard(graveyardJson as unknown);
  const ins = computeInsights(g);
  const { breakdown, byWeek, hours } = ins;
  const maxHour = Math.max(1, ...hours.counts);

  const cards = [
    { label: "Tokens autopsied", value: ins.checked.toLocaleString() },
    { label: "Median lifespan (launch → death)", value: days(ins.medianLifespanDays) },
    ...ins.deadBy.map((d) => ({
      label: `Dead by day ${d.day}`,
      value: pct(d.share),
      note: d.known ? `${d.dead} of ${d.known} tokens` : "Not enough tokens this old yet",
      down: d.share !== null,
    })),
  ];

  return (
    <div className="space-y-10 pt-8">
      <section className="space-y-2">
        <nav className="flex items-center gap-1.5 text-xs text-muted" aria-label="Breadcrumb">
          <Link href="/" className="hover:text-fg">
            Graveyard
          </Link>
          <span aria-hidden="true">›</span>
          <span className="font-semibold text-fg">Insights</span>
        </nav>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">What the graveyard shows</h1>
        <p className="max-w-2xl text-sm text-muted sm:text-base">
          Patterns across every pump.fun token in the graveyard: real launches that graduated to PumpSwap and once traded
          ${SAMPLE.minPeakDailyVolumeUsd.toLocaleString()}+ in a day.
          {ins.asOf && ` Data as of ${ins.asOf.slice(0, 16).replace("T", " ")} UTC.`}
        </p>
      </section>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map((c) => (
          <div key={c.label} className="rounded-xl border border-border bg-surface p-4">
            <p className="text-xs font-medium text-muted">{c.label}</p>
            <p className={`mt-1 text-xl font-bold ${"down" in c && c.down ? "text-down" : ""}`}>{c.value}</p>
            {"note" in c && <p className="mt-0.5 text-xs text-muted">{c.note}</p>}
          </div>
        ))}
      </section>
      <p className="-mt-6 max-w-3xl text-xs text-muted">
        &quot;Dead by day N&quot; only counts pools at least N days old, and leaves out survivors that haven&apos;t been
        re-checked at that age yet, so tokens still being watched don&apos;t make the numbers look better than they are.
      </p>

      {/* Cause-of-death breakdown */}
      <section className="space-y-3">
        <h2 className="text-lg font-bold">Causes of death</h2>
        {breakdown.deaths === 0 ? (
          <p className="text-sm text-muted">No deaths recorded yet.</p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-surface-2 text-xs text-muted">
                  <th className="px-4 py-2.5 text-left font-semibold">Cause</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Tokens</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Share of deaths</th>
                  <th className="hidden w-1/3 px-4 py-2.5 sm:table-cell" aria-hidden="true" />
                </tr>
              </thead>
              <tbody>
                {breakdown.causes.map((c) => (
                  <tr key={c.cause} className="border-b border-border last:border-0">
                    <td className="px-4 py-3">
                      <CauseBadge cause={c.cause} />
                    </td>
                    <td className="px-4 py-3 text-right font-semibold">{c.count}</td>
                    <td className="px-4 py-3 text-right font-semibold">{pct(c.share)}</td>
                    <td className="hidden px-4 py-3 sm:table-cell">
                      <div className="h-2 rounded-full bg-surface-2">
                        <div
                          className="h-2 rounded-full"
                          style={{ width: `${c.share * 100}%`, background: CAUSE_COLOR[c.cause] }}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Cause mix by launch week */}
      <section className="space-y-3">
        <div>
          <h2 className="text-lg font-bold">Causes of death by launch week</h2>
          <p className="text-sm text-muted">Each bar is the deaths among pools launched that week (weeks start Monday, UTC).</p>
        </div>
        {byWeek.length === 0 ? (
          <p className="text-sm text-muted">No deaths recorded yet.</p>
        ) : (
          <div className="space-y-2 rounded-xl border border-border bg-surface p-4">
            {byWeek.map((w) => (
              <div key={w.week} className="grid grid-cols-[96px_minmax(0,1fr)_56px] items-center gap-3 text-sm">
                <span className="text-muted">{isoDay(w.week)}</span>
                <div
                  className="flex h-5 overflow-hidden rounded-md"
                  role="img"
                  aria-label={w.causes
                    .filter((c) => c.count > 0)
                    .map((c) => `${CAUSES[c.cause].title} ${pct(c.share)}`)
                    .join(", ")}
                >
                  {w.causes
                    .filter((c) => c.count > 0)
                    .map((c) => (
                      <div
                        key={c.cause}
                        style={{ width: `${c.share * 100}%`, background: CAUSE_COLOR[c.cause] }}
                        title={`${CAUSES[c.cause].title}: ${c.count} (${pct(c.share)})`}
                      />
                    ))}
                </div>
                <span className="text-right text-xs text-muted">{w.deaths} dead</span>
              </div>
            ))}
            <div className="flex flex-wrap gap-x-4 gap-y-1 pt-2 text-xs text-muted">
              {breakdown.causes.map((c) => (
                <span key={c.cause} className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ background: CAUSE_COLOR[c.cause] }} />
                  {CAUSES[c.cause].title}
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Hour of death */}
      <section className="space-y-3">
        <div>
          <h2 className="text-lg font-bold">Hour of death (UTC)</h2>
          <p className="text-sm text-muted">
            When the price first closed 90%+ below its peak.
            {hours.peakHour !== null &&
              ` Most common: ${String(hours.peakHour).padStart(2, "0")}:00–${String(hours.peakHour).padStart(2, "0")}:59 UTC (${hours.counts[hours.peakHour]} of ${hours.known}).`}
          </p>
        </div>
        {hours.known === 0 ? (
          <p className="rounded-xl bg-surface-2 p-6 text-sm text-muted">
            Not available yet. The exact time of death is only stored for autopsies from the latest graveyard runs; older
            entries only record the lifespan in whole days. This chart fills in as the scheduled job adds new tokens.
          </p>
        ) : (
          <div className="rounded-xl border border-border bg-surface p-4">
            <div className="flex h-40 items-end gap-1" role="img" aria-label="Deaths per UTC hour">
              {hours.counts.map((n, h) => (
                <div
                  key={h}
                  className="flex-1 rounded-t-sm"
                  style={{
                    height: `${(n / maxHour) * 100}%`,
                    minHeight: n > 0 ? 2 : 0,
                    background: h === hours.peakHour ? "var(--down)" : "var(--muted)",
                    opacity: h === hours.peakHour ? 1 : 0.5,
                  }}
                  title={`${String(h).padStart(2, "0")}:00 UTC: ${n}`}
                />
              ))}
            </div>
            <div className="mt-1 flex justify-between text-[10px] text-muted">
              <span>00</span>
              <span>06</span>
              <span>12</span>
              <span>18</span>
              <span>23</span>
            </div>
            <p className="mt-2 text-xs text-muted">Based on {hours.known} deaths with an exact time.</p>
          </div>
        )}
      </section>
    </div>
  );
}
