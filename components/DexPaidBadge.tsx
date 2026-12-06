import { dexScreenerUrl, type DexPaid } from "@/lib/dexscreener";
import { day } from "@/lib/format";

const TONE = {
  paid: "bg-up-soft text-up",
  pending: "bg-surface-2 text-peak",
  not_paid: "bg-surface-2 text-muted",
} as const;

const LABEL = { paid: "DEX paid", pending: "DEX payment pending", not_paid: "DEX not paid" } as const;

/** DexScreener paid status: a pill plus what was bought, linking to the token's DexScreener page. */
export function DexPaidBadge({ token, dex }: { token: string; dex: DexPaid | null }) {
  if (!dex) return <p>DexScreener status unavailable right now.</p>;
  const extras = [
    dex.paidAt && `profile paid ${day(dex.paidAt / 1000)}`,
    dex.ads > 0 && `${dex.ads} ad${dex.ads === 1 ? "" : "s"}`,
    dex.boosts > 0 && `${dex.boosts} boosts`,
    dex.communityTakeover && "community takeover",
  ].filter(Boolean);
  return (
    <p className="flex flex-wrap items-center gap-1.5">
      <a
        href={dexScreenerUrl(token)}
        target="_blank"
        rel="noreferrer"
        title="Whether the team paid DexScreener for a token profile"
        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold hover:underline ${TONE[dex.status]}`}
      >
        {LABEL[dex.status]}
      </a>
      {extras.length > 0 && <span>{extras.join(" · ")}</span>}
    </p>
  );
}
