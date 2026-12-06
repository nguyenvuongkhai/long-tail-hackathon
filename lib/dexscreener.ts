/**
 * "DEX paid": whether a token's team paid DexScreener for a token profile (the usual meaning of
 * "dex paid" for meme coins), plus any ads and boosts. CoinGecko doesn't have this.
 *
 * GET https://api.dexscreener.com/orders/v1/solana/{token}
 *   → { orders: [{ type, status, paymentTimestamp }], boosts: [{ amount, paymentTimestamp }] }
 * Free, no key. Used by token pages and the graveyard job.
 */

const BASE_URL = "https://api.dexscreener.com";
const REVALIDATE_SECONDS = 60 * 60 * 6;

export type DexOrder = { type: string; status: string; paymentTimestamp?: number | null };
export type DexBoost = { amount?: number | null; paymentTimestamp?: number | null };
export type DexOrdersResponse = { orders?: DexOrder[] | null; boosts?: DexBoost[] | null };

export type DexPaidStatus = "paid" | "pending" | "not_paid";
export type DexPaid = {
  status: DexPaidStatus;
  /** When the token profile was paid for (ms), if it was. */
  paidAt: number | null;
  /** Approved ads (token ads, trending-bar ads). */
  ads: number;
  /** Total boost amount bought. */
  boosts: number;
  communityTakeover: boolean;
};

export class DexScreenerError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Fetches a token's DexScreener orders and boosts, retrying a few times when rate-limited. */
export async function getDexOrders(token: string, { retries = 3, retryDelayMs = 2_000 } = {}): Promise<DexOrdersResponse> {
  const url = `${BASE_URL}/orders/v1/solana/${encodeURIComponent(token)}`;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(8_000),
      next: { revalidate: REVALIDATE_SECONDS }, // Next.js data cache; ignored outside Next
    } as RequestInit);
    if (res.status === 429 && attempt < retries) {
      await new Promise((r) => setTimeout(r, retryDelayMs * (attempt + 1)));
      continue;
    }
    if (!res.ok) throw new DexScreenerError(res.status, `DexScreener returned ${res.status}`);
    return (await res.json()) as DexOrdersResponse;
  }
}

/** Reads the paid status from an orders response. Only an approved token profile counts as "paid". */
export function dexPaid(r: DexOrdersResponse): DexPaid {
  const orders = Array.isArray(r.orders) ? r.orders : [];
  const boosts = Array.isArray(r.boosts) ? r.boosts : [];
  const profiles = orders.filter((o) => o.type === "tokenProfile");
  const approved = profiles.filter((o) => o.status === "approved");
  const times = approved.map((o) => o.paymentTimestamp).filter((t): t is number => typeof t === "number");
  return {
    status: approved.length
      ? "paid"
      : profiles.some((o) => o.status === "processing" || o.status === "on-hold")
        ? "pending"
        : "not_paid",
    paidAt: times.length ? Math.min(...times) : null,
    ads: orders.filter((o) => (o.type === "tokenAd" || o.type === "trendingBarAd") && o.status === "approved").length,
    boosts: boosts.reduce((t, b) => t + (typeof b.amount === "number" ? b.amount : 0), 0),
    communityTakeover: orders.some((o) => o.type === "communityTakeover" && o.status === "approved"),
  };
}

export type DexFact = { label: string; value: string; tone?: "up" | "down" };

/**
 * Rows for the token page's details list: "DEX paid" (always, "—" when DexScreener couldn't be reached),
 * plus "DexScreener promos" when the token bought ads or boosts.
 */
export function dexFacts(dex: DexPaid | null, formatDay: (unixSeconds: number) => string): DexFact[] {
  if (!dex) return [{ label: "DEX paid", value: "—" }];
  const rows: DexFact[] = [
    dex.status === "paid"
      ? { label: "DEX paid", value: dex.paidAt ? `Yes · ${formatDay(dex.paidAt / 1000)}` : "Yes", tone: "up" }
      : { label: "DEX paid", value: dex.status === "pending" ? "Pending" : "No" },
  ];
  const promos = [
    dex.ads > 0 && `${dex.ads} ad${dex.ads === 1 ? "" : "s"}`,
    dex.boosts > 0 && `${dex.boosts} boosts`,
    dex.communityTakeover && "CTO",
  ].filter((x): x is string => typeof x === "string");
  if (promos.length) rows.push({ label: "DexScreener promos", value: promos.join(" · ") });
  return rows;
}

/** The token's DexScreener page. */
export function dexScreenerUrl(token: string): string {
  return `https://dexscreener.com/solana/${token}`;
}
