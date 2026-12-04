import Link from "next/link";
import graveyardJson from "@/data/graveyard.json";
import { CAUSES, type Cause } from "@/lib/autopsy";
import { DEPLOYER_LIMITS } from "@/lib/deployer";
import { day } from "@/lib/format";
import { parseGraveyard } from "@/lib/graveyard";
import { buildAutopsy, getDeployer, type DeployerInfo } from "@/lib/report";
import { CauseBadge } from "./CauseBadge";

/** How many launches without a graveyard entry get a fresh autopsy (each costs ~6 CoinGecko calls). */
const MAX_FRESH_AUTOPSIES = 3;

const graveyard = new Map(parseGraveyard(graveyardJson as unknown).entries.map((e) => [e.address, e]));

function short(a: string) {
  return `${a.slice(0, 4)}…${a.slice(-4)}`;
}

/**
 * The wallet that created this token and the other tokens it launched, with their verdicts.
 * Rendered inside <Suspense> so the autopsy never waits on Solana RPC; renders nothing on failure.
 */
export async function DeployerHistory({ mint }: { mint: string }) {
  let info: DeployerInfo | null;
  try {
    info = await getDeployer(mint);
  } catch {
    return null;
  }
  if (!info) return null;

  // Verdicts: graveyard first (free), then a few fresh autopsies; the rest just link to their page.
  const fresh = info.launches.filter((l) => !graveyard.has(l.mint)).slice(0, MAX_FRESH_AUTOPSIES);
  const freshReports = await Promise.all(fresh.map((l) => buildAutopsy(l.mint).catch(() => null)));
  const known = new Map<string, { name: string; symbol: string; cause: Cause }>();
  for (const e of graveyard.values()) known.set(e.address, { name: e.name, symbol: e.symbol, cause: e.cause });
  freshReports.forEach((r, i) => {
    if (r) known.set(fresh[i].mint, { name: r.name, symbol: r.symbol, cause: r.verdict.cause });
  });

  const rows = info.launches.map((l) => ({ ...l, verdict: known.get(l.mint) ?? null }));
  const dead = rows.filter((r) => r.verdict && CAUSES[r.verdict.cause].dead).length;
  const judged = rows.filter((r) => r.verdict).length;

  return (
    <section className="mt-8 space-y-3">
      <div>
        <h2 className="text-lg font-bold">Deployer history</h2>
        <p className="text-sm text-muted">
          Created by{" "}
          <a
            href={`https://solscan.io/account/${info.deployer}`}
            target="_blank"
            rel="noreferrer"
            className="font-mono text-fg underline hover:text-brand"
            title={info.deployer}
          >
            {short(info.deployer)}
          </a>
          {info.creationTime && ` on ${day(info.creationTime)}`}.{" "}
          {rows.length === 0
            ? "No other launches found in its recent activity."
            : `${rows.length} other launch${rows.length === 1 ? "" : "es"} found${judged ? `, ${dead} of ${judged} with a verdict are dead` : ""}.`}
        </p>
      </div>

      {rows.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-surface-2 text-xs text-muted">
                <th className="px-4 py-2.5 text-left font-semibold">Token</th>
                <th className="px-4 py-2.5 text-left font-semibold">Verdict</th>
                <th className="hidden px-4 py-2.5 text-right font-semibold sm:table-cell">Launched</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.mint} className="border-b border-border last:border-0">
                  <td className="px-4 py-3">
                    <Link href={`/token/${r.mint}`} className="font-semibold hover:text-brand">
                      {r.verdict ? (
                        <>
                          {r.verdict.name} <span className="text-xs font-normal text-muted">{r.verdict.symbol}</span>
                        </>
                      ) : (
                        <span className="font-mono">{short(r.mint)}</span>
                      )}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    {r.verdict ? (
                      <CauseBadge cause={r.verdict.cause} />
                    ) : (
                      <Link href={`/token/${r.mint}`} className="text-xs text-muted underline hover:text-fg">
                        Run autopsy
                      </Link>
                    )}
                  </td>
                  <td className="hidden px-4 py-3 text-right text-muted sm:table-cell">
                    {r.blockTime ? day(r.blockTime) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="text-xs text-muted">
        From Solana RPC: the deployer is{" "}
        {info.source === "pump.fun"
          ? "the creator pump.fun recorded for this token"
          : "the wallet that paid for the token's creation transaction"}
        . Only its{" "}
        {DEPLOYER_LIMITS.recentSignatures} most recent transactions are checked for other launches, so older launches
        from busy wallets may be missing.
      </p>
    </section>
  );
}

/** Placeholder while the deployer lookup runs. */
export function DeployerHistorySkeleton() {
  return (
    <section className="mt-8 space-y-3" aria-busy="true">
      <div className="h-6 w-40 animate-pulse rounded bg-surface-2" />
      <div className="h-4 w-72 animate-pulse rounded bg-surface-2" />
      <div className="h-24 animate-pulse rounded-xl bg-surface-2" />
    </section>
  );
}
