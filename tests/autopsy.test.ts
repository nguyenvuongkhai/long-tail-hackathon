import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { authorityStatus, bodyTop, CAUSES, diagnose, worstDrop, type Candle } from "../lib/autopsy";
import { candles, DAY, HOUR, input, repeat, T0, volumeUntil } from "./helpers";

const close = (a: number, b: number) => Math.abs(a - b) < 1e-9;

/** 20 days: flat at $1 for 3 days, a 95% crash on day 3, then flat with no trading. */
function crashed(): Candle[] {
  const closes = [1, 1, 1, ...repeat(0.05, 17)];
  return candles(closes, { volumes: volumeUntil(closes.length, 3) });
}

describe("bodyTop", () => {
  it("uses the higher of open and close, ignoring wicks", () => {
    assert.equal(bodyTop({ time: 0, open: 2, close: 3, high: 100, low: 0.001, volume: 0 }), 3);
    assert.equal(bodyTop({ time: 0, open: 5, close: 1, high: 100, low: 0.001, volume: 0 }), 5);
  });
});

describe("worstDrop", () => {
  it("catches a dump inside a single candle (open high, close low)", () => {
    const r = worstDrop([{ time: T0, open: 1, close: 0.1, high: 1, low: 0.1, volume: 0 }]);
    assert.ok(close(r.drop, 0.9));
    assert.equal(r.time, T0);
  });

  it("only counts falls inside the window", () => {
    const flat = (time: number, price: number): Candle => ({ time, open: price, close: price, high: price, low: price, volume: 0 });
    const twoDaysApart = [flat(T0, 1), flat(T0 + 2 * DAY, 0.1)];
    assert.equal(worstDrop(twoDaysApart).drop, 0);
    assert.ok(close(worstDrop(twoDaysApart, 3 * DAY).drop, 0.9));
  });

  it("is 0 for a price that only goes up, and for no candles", () => {
    assert.equal(worstDrop(candles([1, 2, 3, 4])).drop, 0);
    assert.equal(worstDrop([]).drop, 0);
  });
});

describe("authorityStatus", () => {
  it("reads revoked, active and unknown", () => {
    for (const v of ["no", "No", "false", "none", "null", "revoked"]) assert.equal(authorityStatus(v), "revoked");
    assert.equal(authorityStatus("7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU"), "active");
    assert.equal(authorityStatus(null), "unknown");
    assert.equal(authorityStatus(undefined), "unknown");
    assert.equal(authorityStatus(""), "unknown");
  });
});

describe("diagnose: not enough data", () => {
  it("needs at least two daily candles", () => {
    const v = diagnose(input({ daily: candles([1]) }));
    assert.equal(v.cause, "not_enough_data");
    assert.equal(v.stats, null);
    assert.deepEqual(v.evidence, []);
  });

  it("explains when CoinGecko has no pool at all", () => {
    const v = diagnose(input({ daily: [], poolFound: false }));
    assert.equal(v.cause, "not_enough_data");
    assert.match(v.summary, /no DEX pool/);
  });
});

describe("diagnose: causes of death", () => {
  it("likely rug pull: sudden crash and almost no liquidity left", () => {
    const v = diagnose(input({ daily: crashed(), liquidityUsd: 100 }));
    assert.equal(v.cause, "liquidity_pulled");
  });

  it("insider dump: sudden crash while the top 10 holders own 50%+", () => {
    const v = diagnose(input({ daily: crashed(), liquidityUsd: 5_000, top10Pct: 60 }));
    assert.equal(v.cause, "insider_dump");
  });

  it("sudden collapse: sudden crash, liquidity still there, holders spread out", () => {
    const v = diagnose(input({ daily: crashed(), liquidityUsd: 5_000, top10Pct: 20 }));
    assert.equal(v.cause, "sudden_collapse");
    assert.ok(close(v.stats!.worstDrop, 0.95));
    assert.ok(close(v.stats!.drawdown, 0.95));
  });

  it("sudden collapse when holder data is unknown", () => {
    const v = diagnose(input({ daily: crashed(), liquidityUsd: 5_000, top10Pct: null }));
    assert.equal(v.cause, "sudden_collapse");
  });

  it("rug pull wins over insider dump when both match", () => {
    const v = diagnose(input({ daily: crashed(), liquidityUsd: 100, top10Pct: 90 }));
    assert.equal(v.cause, "liquidity_pulled");
  });

  it("slow bleed: -25% a day for 9 days, never a big crash", () => {
    const bleed = Array.from({ length: 9 }, (_, i) => 0.75 ** (i + 1));
    const closes = [1, 1, 1, ...bleed, ...repeat(0.75 ** 9, 10)];
    const v = diagnose(input({ daily: candles(closes, { volumes: volumeUntil(closes.length, 11) }) }));
    assert.equal(v.cause, "slow_bleed");
    assert.ok(v.stats!.worstDrop < 0.5, `worst drop ${v.stats!.worstDrop}`);
  });

  it("abandoned: dead, but a medium fall (50–80% a day) rather than a crash or a bleed", () => {
    const fall = Array.from({ length: 5 }, (_, i) => 0.6 ** (i + 1));
    const closes = [1, 1, 1, ...fall, ...repeat(0.6 ** 5, 10)];
    const v = diagnose(input({ daily: candles(closes, { volumes: volumeUntil(closes.length, 7) }) }));
    assert.equal(v.cause, "abandoned");
    assert.ok(v.stats!.worstDrop >= 0.5 && v.stats!.worstDrop < 0.8);
  });
});

describe("diagnose: dead or alive", () => {
  it("a steady token with trading volume is alive", () => {
    const v = diagnose(input({ daily: candles(repeat(1, 20)), liquidityUsd: 100_000 }));
    assert.equal(v.cause, "alive");
    assert.equal(v.stats!.timeOfDeath, null);
    assert.ok(!v.markers.some((m) => m.kind === "death"));
  });

  it("95% down is not dead while it still trades $10K+ a week (the BONK case)", () => {
    const closes = [...repeat(1, 10), ...repeat(0.05, 20)];
    const volumes = closes.map((_, i) => (i < 10 ? 1e9 : 20_000));
    const v = diagnose(input({ daily: candles(closes, { volumes }), liquidityUsd: 1e6 }));
    assert.ok(v.stats!.volumeRatio < 0.01, "volume is under 1% of its best week");
    assert.equal(v.cause, "alive");
  });

  it("dead when liquidity is gone, even if some volume is left", () => {
    const closes = [1, 1, 1, ...repeat(0.05, 17)];
    const v = diagnose(input({ daily: candles(closes, { volumes: 50_000 }), liquidityUsd: 500 }));
    assert.equal(CAUSES[v.cause].dead, true);
  });

  it("not dead at 85% down, however quiet", () => {
    const closes = [1, 1, 1, ...repeat(0.15, 17)];
    const v = diagnose(input({ daily: candles(closes, { volumes: volumeUntil(closes.length, 3) }), liquidityUsd: 100 }));
    assert.equal(v.cause, "alive");
  });
});

describe("diagnose: stats", () => {
  it("a wick spike doesn't create a fake peak", () => {
    const daily = candles(repeat(1, 20));
    daily[5] = { ...daily[5], high: 50 };
    const v = diagnose(input({ daily, liquidityUsd: 100_000 }));
    assert.equal(v.stats!.peakPrice, 1);
  });

  it("finds the peak in hourly candles too", () => {
    const daily = candles(repeat(1, 20));
    const hourly = candles([1, 1.5, 3, 1], { start: T0 + 5 * DAY, step: HOUR });
    const v = diagnose(input({ daily, hourly, liquidityUsd: 100_000 }));
    assert.equal(v.stats!.peakPrice, 3);
    assert.equal(v.stats!.peakTime, T0 + 5 * DAY + 2 * HOUR);
  });

  it("time of death is the first close 90%+ below the peak; lifespan counts from the first trade", () => {
    const v = diagnose(input({ daily: crashed(), liquidityUsd: 100 }));
    assert.equal(v.stats!.timeOfDeath, T0 + 3 * DAY);
    assert.equal(v.stats!.lifespanDays, 3);
    assert.ok(v.markers.some((m) => m.kind === "death" && m.time === T0 + 3 * DAY));
    assert.ok(v.markers.some((m) => m.kind === "drop"));
  });

  it("born at the earliest candle, hourly or daily", () => {
    const daily = candles(repeat(1, 20));
    const hourly = candles([1, 1, 1], { start: T0 - 5 * HOUR, step: HOUR });
    const v = diagnose(input({ daily, hourly, liquidityUsd: 100_000 }));
    assert.equal(v.stats!.bornTime, T0 - 5 * HOUR);
  });

  it("flags the evidence behind a death and names its sources", () => {
    const v = diagnose(input({ daily: crashed(), liquidityUsd: 100, mintAuthority: "SomeAuthority", dailySource: "Coin market chart" }));
    const row = (label: string) => v.evidence.find((e) => e.label.startsWith(label));
    assert.equal(row("Down from peak")?.flag, true);
    assert.equal(row("Liquidity now")?.flag, true);
    assert.equal(row("Mint authority")?.value, "active");
    assert.equal(row("Mint authority")?.flag, true);
    assert.equal(row("Freeze authority")?.value, "revoked");
    assert.equal(row("Last traded price")?.source, "Coin market chart");
    assert.ok(row("Time of death"));
  });

  it("the verdict headline matches its cause", () => {
    const v = diagnose(input({ daily: crashed(), liquidityUsd: 100 }));
    assert.equal(v.headline, CAUSES[v.cause].title);
    assert.ok(v.summary.length > 0);
  });
});
