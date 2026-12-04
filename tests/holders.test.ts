import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { getTop10ExcludingPools } from "../lib/coingecko";

// No network: fetch is replaced with canned CoinGecko responses.
const realFetch = globalThis.fetch;
const realKey = process.env.COINGECKO_API_KEY;
let requested: string[] = [];

function respondWith(status: number, body?: unknown) {
  globalThis.fetch = (async (url: string | URL) => {
    requested.push(String(url));
    return new Response(body === undefined ? null : JSON.stringify(body), { status });
  }) as typeof fetch;
}

const holder = (address: string, percentage: number, label: string | null = null) => ({
  address,
  label,
  percentage: String(percentage),
});

beforeEach(() => {
  requested = [];
  process.env.COINGECKO_API_KEY = "test-key";
});
afterEach(() => {
  globalThis.fetch = realFetch;
  if (realKey === undefined) delete process.env.COINGECKO_API_KEY;
  else process.env.COINGECKO_API_KEY = realKey;
});

describe("getTop10ExcludingPools", () => {
  it("leaves out LP accounts and the token's pools, then sums the top 10", async () => {
    respondWith(200, {
      data: {
        attributes: {
          holders: [
            holder("lpVault", 80, "LP"),
            holder("poolAddr", 5),
            ...Array.from({ length: 12 }, (_, i) => holder(`wallet${i}`, 1)),
          ],
        },
      },
    });
    assert.equal(await getTop10ExcludingPools("mint", ["poolAddr"]), 10);
    assert.match(requested[0], /\/onchain\/networks\/solana\/tokens\/mint\/top_holders/);
  });

  it("matches the LP label in any case", async () => {
    respondWith(200, { data: { attributes: { holders: [holder("a", 70, "lp"), holder("b", 3)] } } });
    assert.equal(await getTop10ExcludingPools("mint"), 3);
  });

  it("is unknown (null) when CoinGecko has no holders or doesn't know the token", async () => {
    respondWith(200, { data: { attributes: { holders: [] } } });
    assert.equal(await getTop10ExcludingPools("mint"), null);
    respondWith(404);
    assert.equal(await getTop10ExcludingPools("mint"), null);
  });

  it("throws on other API errors, so the caller can treat holders as unknown", async () => {
    respondWith(500);
    await assert.rejects(getTop10ExcludingPools("mint"), /CoinGecko returned 500/);
  });
});
