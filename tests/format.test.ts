import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { day, hour, isoDay, isoHour, pct, usd } from "../lib/format";
import { isSolanaAddress } from "../lib/solana";

describe("usd", () => {
  it("shortens large amounts and keeps meme-coin prices readable", () => {
    assert.equal(usd(null), "—");
    assert.equal(usd(undefined), "—");
    assert.equal(usd(Number.NaN), "—");
    assert.equal(usd(0), "$0");
    assert.equal(usd(2.5), "$2.50");
    assert.equal(usd(1_234), "$1.2K");
    assert.equal(usd(2_500_000), "$2.50M");
    assert.equal(usd(3_100_000_000), "$3.10B");
    assert.equal(usd(0.000123), "$0.000123");
    assert.equal(usd(0.0000000123), "$1.23e-8");
  });
});

describe("pct", () => {
  it("formats a ratio as a percentage", () => {
    assert.equal(pct(0.123), "12.3%");
    assert.equal(pct(1), "100.0%");
    assert.equal(pct(null), "—");
  });
});

describe("day and hour", () => {
  it("format Unix seconds in UTC", () => {
    assert.equal(day(1_793_491_200), "2026/11/01");
    assert.equal(hour(1_793_491_200 + 14 * 3_600), "2026/11/01 14:00 UTC");
    assert.equal(isoDay("2026-11-30"), "2026/11/30");
    assert.equal(isoHour("2026-12-06T08:21:18.123Z"), "2026/12/06 08:21 UTC");
  });
});

describe("isSolanaAddress", () => {
  it("accepts base58 addresses", () => {
    assert.ok(isSolanaAddress("So11111111111111111111111111111111111111112"));
    assert.ok(isSolanaAddress("DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"));
  });

  it("rejects everything else", () => {
    assert.ok(!isSolanaAddress(""));
    assert.ok(!isSolanaAddress("abc"));
    assert.ok(!isSolanaAddress("0x6B175474E89094C44Da98b954EedeAC495271d0F")); // Ethereum
    assert.ok(!isSolanaAddress("So1111111111111111111111111111111111111111O")); // "O" isn't base58
    assert.ok(!isSolanaAddress(" So11111111111111111111111111111111111111112"));
  });
});
