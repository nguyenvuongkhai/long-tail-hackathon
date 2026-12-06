import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { LinkButton } from "@/components/Button";
import { CauseBadge } from "@/components/CauseBadge";
import { DeployerHistory, DeployerHistorySkeleton } from "@/components/DeployerHistory";
import { CopyAddress } from "@/components/CopyAddress";
import { dexFacts, dexScreenerUrl } from "@/lib/dexscreener";
import { PriceChart } from "@/components/PriceChart";
import { RiskPanel } from "@/components/RiskPanel";
import { Tabs } from "@/components/Tabs";
import { CAUSES } from "@/lib/autopsy";
import { day, pct, usd } from "@/lib/format";
import { buildAutopsy, getDexPaid } from "@/lib/report";
import { riskFromReport } from "@/lib/risk";
import { siteUrl } from "@/lib/site";
import { isSolanaAddress } from "@/lib/solana";

type Props = { params: Promise<{ address: string }> };

const SITE = siteUrl();

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { address } = await params;
  if (!isSolanaAddress(address)) return {};
  const report = await buildAutopsy(address);
  if (!report) return {};
  return {
    title: `${report.name} ($${report.symbol}): ${report.verdict.headline} · Rug Autopsy`,
    description: report.verdict.summary,
  };
}

function shortAddress(a: string) {
  return `${a.slice(0, 6)}…${a.slice(-6)}`;
}

export default async function TokenPage({ params }: Props) {
  const { address } = await params;
  if (!isSolanaAddress(address)) notFound();
  // DexScreener is asked at the same time, so it adds no wait.
  const [report, dex] = await Promise.all([buildAutopsy(address), getDexPaid(address)]);
  if (!report) notFound();

  const { verdict } = report;
  const s = verdict.stats;
  const dead = CAUSES[verdict.cause].dead;

  // Live tokens ("alive" or "not enough data") get a risk check instead of a death certificate.
  const risk = dead
    ? null
    : riskFromReport(report);

  const pageUrl = `${SITE}/token/${address}`;
  const blinkUrl = `https://dial.to/?action=${encodeURIComponent(
    `solana-action:${SITE}/api/actions/autopsy?address=${address}`,
  )}`;
  const tweetUrl = `https://x.com/intent/tweet?text=${encodeURIComponent(
    `$${report.symbol}: ${verdict.headline}. ${verdict.summary}`,
  )}&url=${encodeURIComponent(pageUrl)}`;

  const facts: { label: string; value: string; tone?: "down" | "up"; href?: string }[] = s
    ? [
        { label: "Peak price", value: usd(s.peakPrice) },
        { label: "Peak date", value: day(s.peakTime) },
        { label: "Liquidity left", value: usd(s.liquidityUsd), tone: s.liquidityUsd !== null && s.liquidityUsd < 1000 ? "down" : undefined },
        { label: "Top 10 holders", value: s.top10Pct === null ? "—" : `${s.top10Pct.toFixed(1)}%`, tone: s.top10Pct !== null && s.top10Pct >= 50 ? "down" : undefined },
        // A listed coin's history is its whole life; a pool's history only starts when that pool did.
        { label: report.historySource === "coin" ? "First price" : "Main pool since", value: day(s.bornTime) },
        { label: s.timeOfDeath ? "Time of death" : "Last trade", value: day(s.timeOfDeath ?? s.lastTradeTime), tone: s.timeOfDeath ? "down" : undefined },
        {
          label: dead ? "Lived" : "Age",
          value: `${s.lifespanDays} day${s.lifespanDays === 1 ? "" : "s"}${report.historySource === "pool" && !dead ? "+" : ""}`,
        },
      ]
    : [];
  // DexScreener rows link to the token's DexScreener page.
  facts.push(...dexFacts(dex, day).map((f) => ({ ...f, href: dexScreenerUrl(address) })));

  const overview = (
    <div className="space-y-5">
      {report.daily.length > 0 ? (
        <PriceChart
          daily={report.daily}
          hourly={report.hourly}
          markers={verdict.markers}
          peakPrice={s?.peakPrice}
          poolAddress={report.poolAddress}
          token={address}
        />
      ) : (
        <p className="rounded-xl bg-surface-2 p-6 text-sm text-muted">No price history to chart.</p>
      )}
      {risk && <RiskPanel risk={risk} />}
      <div className="rounded-xl border border-border p-5">
        <h2 className="font-bold">What happened</h2>
        <p className="mt-1.5 leading-relaxed">{verdict.summary}</p>
        <p className="mt-3 text-sm text-muted">
          <span className="font-semibold text-fg">Rule applied:</span> {CAUSES[verdict.cause].rule}
        </p>
      </div>
    </div>
  );

  const lab =
    verdict.evidence.length > 0 ? (
      <div className="overflow-hidden rounded-xl border border-border">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border bg-surface-2 text-xs text-muted">
              <th className="px-4 py-2.5 text-left font-semibold">Measurement</th>
              <th className="px-4 py-2.5 text-right font-semibold">Value</th>
              <th className="hidden px-4 py-2.5 text-right font-semibold sm:table-cell">CoinGecko source</th>
            </tr>
          </thead>
          <tbody>
            {verdict.evidence.map((e) => (
              <tr key={e.label} className="border-b border-border last:border-0">
                <td className="px-4 py-3 text-muted">{e.label}</td>
                <td className={`px-4 py-3 text-right font-semibold ${e.flag ? "text-down" : ""}`}>{e.value}</td>
                <td className="hidden px-4 py-3 text-right text-xs text-muted sm:table-cell">{e.source}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    ) : (
      <p className="text-sm text-muted">No measurements available.</p>
    );

  return (
    <div className="pt-5">
      <nav className="mb-5 flex items-center gap-1.5 text-xs text-muted" aria-label="Breadcrumb">
        <Link href="/" className="hover:text-fg">
          Graveyard
        </Link>
        <span aria-hidden="true">›</span>
        <span>Solana</span>
        <span aria-hidden="true">›</span>
        <span className="font-semibold text-fg">{report.name}</span>
      </nav>

      <div className="grid gap-8 lg:grid-cols-[320px_minmax(0,1fr)]">
        {/* Left: token summary */}
        <aside className="space-y-5">
          <div className="flex items-center gap-2.5">
            {report.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={report.imageUrl} alt="" className="h-8 w-8 rounded-full" />
            ) : (
              <span className="grid h-8 w-8 place-items-center rounded-full bg-surface-2 text-xs font-bold text-muted">
                {report.symbol.slice(0, 2).toUpperCase()}
              </span>
            )}
            <h1 className="truncate text-xl font-bold">{report.name}</h1>
            <span className="text-sm text-muted">{report.symbol}</span>
          </div>

          {s && (
            <div>
              <p className="text-3xl font-bold">{usd(s.lastPrice)}</p>
              <p className={`mt-1 text-sm font-semibold ${dead ? "text-down" : "text-muted"}`}>
                ▼ {pct(s.drawdown)} from peak
              </p>
            </div>
          )}

          <div className={`rounded-xl p-4 ${dead ? "bg-down-soft" : "bg-surface-2"}`}>
            <p className={`text-xs font-semibold ${dead ? "text-down" : "text-muted"}`}>
              {dead ? "Cause of death" : "Status"}
            </p>
            <p className={`mt-0.5 text-lg font-bold ${dead ? "text-down" : verdict.cause === "alive" ? "text-up" : ""}`}>
              {verdict.headline}
            </p>
          </div>
          {risk && (
            <p className="-mt-2 text-sm">
              <span className={`font-semibold ${risk.overall === "high" ? "text-down" : risk.overall === "elevated" ? "text-peak" : risk.overall === "low" ? "text-up" : "text-muted"}`}>
                {risk.title}
              </span>
              <span className="text-muted">
                {risk.overall === "unknown" ? ": not enough data." : ` · ${risk.redFlags} red flag${risk.redFlags === 1 ? "" : "s"}, ${risk.warnings} warning${risk.warnings === 1 ? "" : "s"}`}
              </span>
            </p>
          )}

          {facts.length > 0 && (
            <dl className="divide-y divide-border border-y border-border text-sm">
              {facts.map((f) => (
                <div key={f.label} className="flex items-center justify-between py-2.5">
                  <dt className="text-muted">{f.label}</dt>
                  <dd className={`font-semibold ${f.tone === "down" ? "text-down" : f.tone === "up" ? "text-up" : ""}`}>
                    {f.href ? (
                      <a href={f.href} target="_blank" rel="noreferrer" className="hover:underline">
                        {f.value}
                      </a>
                    ) : (
                      f.value
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          )}

          <div className="flex flex-col gap-2">
            {/* Only dead tokens get a death certificate. */}
            {dead && (
              <LinkButton href={blinkUrl} target="_blank" rel="noreferrer">
                Sign death certificate
              </LinkButton>
            )}
            <LinkButton href={tweetUrl} target="_blank" rel="noreferrer" variant={dead ? "secondary" : "primary"}>
              Share on X
            </LinkButton>
          </div>

          <div className="space-y-1 text-xs text-muted">
            <p>
              Contract <CopyAddress address={address} label={shortAddress(address)} />
            </p>
            {report.poolName && (
              <p>
                Main pool <span className="text-fg">{report.poolName}</span>
                {report.dexId && ` on ${report.dexId}`}
              </p>
            )}
            <p className="pt-1">
              <CauseBadge cause={verdict.cause} />
            </p>
          </div>
        </aside>

        {/* Right: chart and details */}
        <section className="min-w-0">
          <Tabs
            tabs={[
              { id: "overview", label: "Overview", content: overview },
              { id: "lab", label: "Lab results", content: lab },
            ]}
          />
          {/* Solana RPC lookup, streamed in separately so the autopsy never waits on it. */}
          <Suspense fallback={<DeployerHistorySkeleton />}>
            <DeployerHistory mint={address} />
          </Suspense>
        </section>
      </div>
    </div>
  );
}
