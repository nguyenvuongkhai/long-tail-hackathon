import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { dexPaid, DexScreenerError, getDexOrders } from "../lib/dexscreener";

// Shapes copied from real DexScreener responses (orders/v1/solana/{token}).
const PAID = {
  orders: [{ chainId: "solana", tokenAddress: "T", type: "tokenProfile", status: "approved", paymentTimestamp: 1_794_755_443_000 }],
  boosts: [],
};
const BOOSTED = {
  orders: [
    { type: "tokenAd", status: "approved", paymentTimestamp: 1_796_491_429_890 },
    { type: "tokenProfile", status: "approved", paymentTimestamp: 1_796_491_429_890 },
  ],
  boosts: [{ id: "b1", amount: 100, paymentTimestamp: 1_796_491_475_138 }, { id: "b2", amount: 30 }],
};

describe("dexPaid", () => {
  it("counts an approved token profile as paid, with its payment time", () => {
    assert.deepEqual(dexPaid(PAID), { status: "paid", paidAt: 1_794_755_443_000, ads: 0, boosts: 0, communityTakeover: false });
  });

  it("lists ads and adds up boosts", () => {
    const d = dexPaid(BOOSTED);
    assert.equal(d.status, "paid");
    assert.equal(d.ads, 1);
    assert.equal(d.boosts, 130);
  });

  it("is not paid with no orders, and pending while a profile is processing or on hold", () => {
    assert.equal(dexPaid({ orders: [], boosts: [] }).status, "not_paid");
    assert.equal(dexPaid({}).status, "not_paid");
    assert.equal(dexPaid({ orders: [{ type: "tokenProfile", status: "processing" }] }).status, "pending");
    assert.equal(dexPaid({ orders: [{ type: "tokenProfile", status: "on-hold" }] }).status, "pending");
    assert.equal(dexPaid({ orders: [{ type: "tokenProfile", status: "rejected" }] }).status, "not_paid");
  });

  it("doesn't count ads alone as paid, and spots community takeovers", () => {
    const d = dexPaid({ orders: [{ type: "tokenAd", status: "approved" }, { type: "communityTakeover", status: "approved" }] });
    assert.equal(d.status, "not_paid");
    assert.equal(d.ads, 1);
    assert.equal(d.communityTakeover, true);
  });
});

describe("getDexOrders", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  function respond(...responses: { status: number; body?: unknown }[]) {
    const urls: string[] = [];
    globalThis.fetch = (async (url: string | URL) => {
      urls.push(String(url));
      const r = responses.shift()!;
      return new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status });
    }) as typeof fetch;
    return urls;
  }

  it("asks for the token's Solana orders", async () => {
    const urls = respond({ status: 200, body: PAID });
    assert.deepEqual(await getDexOrders("TokenAddr"), PAID);
    assert.deepEqual(urls, ["https://api.dexscreener.com/orders/v1/solana/TokenAddr"]);
  });

  it("retries when rate-limited, then gives up with an error", async () => {
    respond({ status: 429 }, { status: 200, body: PAID });
    assert.deepEqual(await getDexOrders("T", { retryDelayMs: 0 }), PAID);
    respond({ status: 429 }, { status: 429 });
    await assert.rejects(getDexOrders("T", { retries: 1, retryDelayMs: 0 }), DexScreenerError);
    respond({ status: 500 });
    await assert.rejects(getDexOrders("T"), /returned 500/);
  });
});
