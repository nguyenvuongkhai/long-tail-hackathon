import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { aggregateCandles, MINUTE_CANDLE_LIMIT, minuteWindowEnd, parseCandleQuery, timeframe } from "../lib/candles";
import { candles, HOUR, T0 } from "./helpers";

const POOL = "4ALfxZ5y3ZmRPyT6YzqXk3Pmb1Vh8fGCYm7UpGBcQyP5";
const TOKEN = "J8wTCpixaFM3qh9wiUxAySseh8w2dMqsBMXPQB1Hpump";

describe("aggregateCandles", () => {
  it("merges hourly candles into 4-hour buckets aligned to UTC", () => {
    // 6 hourly candles from T0 (a UTC midnight), closes 1..6, open = previous close
    const hourly = candles([1, 2, 3, 4, 5, 6], { start: T0, step: HOUR, volumes: [10, 10, 10, 10, 10, 10] });
    const four = aggregateCandles(hourly, 4 * HOUR);
    assert.equal(four.length, 2);
    assert.deepEqual(
      four.map((c) => [c.time, c.open, c.close, c.volume]),
      [
        [T0, hourly[0].open, 4, 40],
        [T0 + 4 * HOUR, hourly[4].open, 6, 20],
      ],
    );
    assert.equal(four[0].high, Math.max(...hourly.slice(0, 4).map((c) => c.high)));
    assert.equal(four[0].low, Math.min(...hourly.slice(0, 4).map((c) => c.low)));
  });

  it("doesn't change its input and handles unsorted or empty lists", () => {
    const hourly = candles([1, 2], { start: T0, step: HOUR });
    const copy = structuredClone(hourly);
    aggregateCandles([...hourly].reverse(), 4 * HOUR);
    assert.deepEqual(hourly, copy);
    assert.deepEqual(aggregateCandles([], 4 * HOUR), []);
  });
});

describe("minuteWindowEnd", () => {
  const fiveMin = timeframe("5m")!;
  const now = T0 + 100 * 24 * HOUR;

  it("puts the death two thirds of the way across, rounded up to the hour", () => {
    const death = T0 + 10 * 24 * HOUR + 1_234;
    const end = minuteWindowEnd([{ time: death, label: "Death", kind: "death" }], fiveMin, now)!;
    assert.equal(end % HOUR, 0);
    assert.ok(end >= death + (fiveMin.step * MINUTE_CANDLE_LIMIT) / 3);
    assert.ok(end < death + (fiveMin.step * MINUTE_CANDLE_LIMIT) / 3 + HOUR);
  });

  it("uses the worst fall when there's no death, and the latest candles when there's neither or it's too recent", () => {
    const drop = T0 + 5 * 24 * HOUR;
    assert.ok(minuteWindowEnd([{ time: drop, label: "Worst fall", kind: "drop" }], fiveMin, now)! > drop);
    assert.equal(minuteWindowEnd([], fiveMin, now), null);
    assert.equal(minuteWindowEnd([{ time: now - HOUR, label: "Death", kind: "death" }], fiveMin, now), null);
  });
});

describe("parseCandleQuery", () => {
  const q = (o: Record<string, string>) => parseCandleQuery(new URLSearchParams(o));

  it("accepts 5m / 15m with valid addresses and an optional timestamp", () => {
    assert.deepEqual(q({ pool: POOL, token: TOKEN, tf: "5m" }), { pool: POOL, token: TOKEN, tf: "5m", before: null });
    assert.deepEqual(q({ pool: POOL, token: TOKEN, tf: "15m", before: "1793491200" }), {
      pool: POOL,
      token: TOKEN,
      tf: "15m",
      before: 1_793_491_200,
    });
  });

  it("rejects other time frames, bad addresses and bad timestamps", () => {
    assert.equal(q({ pool: POOL, token: TOKEN, tf: "1h" }), null);
    assert.equal(q({ pool: POOL, token: TOKEN, tf: "1m" }), null);
    assert.equal(q({ pool: "not-an-address", token: TOKEN, tf: "5m" }), null);
    assert.equal(q({ pool: POOL, token: "", tf: "5m" }), null);
    assert.equal(q({ pool: POOL, token: TOKEN, tf: "5m", before: "-5" }), null);
    assert.equal(q({ pool: POOL, token: TOKEN, tf: "5m", before: "12.5" }), null);
  });
});
