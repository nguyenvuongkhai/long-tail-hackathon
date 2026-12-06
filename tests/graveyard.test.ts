import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Cause } from "../lib/autopsy";
import { deathTimeMs, diedWithin, graveyardStats, median, sortBySurvivalScore, type GraveEntry } from "../lib/graveyard";

function entry(cause: Cause, dead: boolean, lifespanDays: number, checkedAtAgeDays = 7): GraveEntry {
  return {
    address: `addr-${Math.random()}`,
    name: "Test",
    symbol: "TEST",
    imageUrl: null,
    poolCreatedAt: "2026-11-20T00:00:00Z",
    checkedAt: "2026-11-27T00:00:00Z",
    checkedAtAgeDays,
    cause,
    dead,
    peakPrice: 1,
    drawdown: dead ? 0.95 : 0.3,
    lifespanDays,
    liquidityUsd: 1_000,
    peakDailyVolumeUsd: 50_000,
    spark: [1, 0.5],
  };
}

describe("median", () => {
  it("handles empty, odd and even lists without changing the input", () => {
    assert.equal(median([]), null);
    const xs = [5, 1, 3];
    assert.equal(median(xs), 3);
    assert.deepEqual(xs, [5, 1, 3]);
    assert.equal(median([4, 1, 3, 2]), 2.5);
  });
});

describe("graveyardStats", () => {
  it("is all empty for an empty graveyard", () => {
    assert.deepEqual(graveyardStats([]), {
      checked: 0,
      deadShare: null,
      deadWithinWeek: null,
      rugShare: null,
      medianLifespanDays: null,
    });
  });

  it("computes the home page numbers", () => {
    const entries = [
      entry("liquidity_pulled", true, 1),
      entry("sudden_collapse", true, 1),
      entry("sudden_collapse", true, 3),
      entry("alive", false, 7),
      // A survivor re-checked at 30 days that has died since: counts as dead, but not "within a week"
      entry("abandoned", true, 20, 30),
    ];
    const st = graveyardStats(entries);
    assert.equal(st.checked, 5);
    assert.equal(st.deadShare, 4 / 5);
    assert.equal(st.deadWithinWeek, 3 / 4);
    assert.equal(st.rugShare, 1 / 4);
    assert.equal(st.medianLifespanDays, 2); // dead lifespans 1, 1, 3, 20
  });
});

describe("sortBySurvivalScore", () => {
  it("puts the safest first and unscored survivors last, keeping order on ties", () => {
    const scored = (score: number | null, name: string) => ({
      ...entry("alive", false, 0),
      name,
      risk: { overall: "low" as const, score, redFlags: 0, warnings: 0 },
    });
    const old = { ...entry("alive", false, 0), name: "old" }; // written before scores were stored
    const rows = [scored(50, "a"), old, scored(100, "b"), scored(null, "c"), scored(50, "d")];
    assert.deepEqual(sortBySurvivalScore(rows).map((e) => e.name), ["b", "a", "d", "old", "c"]);
    assert.deepEqual(rows.map((e) => e.name), ["a", "old", "b", "c", "d"], "input unchanged");
  });
});

describe("deathTimeMs and diedWithin", () => {
  const created = Date.parse("2026-11-20T00:00:00Z");
  const H = 3_600_000;
  const D = 24 * H;
  const died = (name: string, o: Partial<GraveEntry>) => ({ ...entry("sudden_collapse", true, 2), name, ...o });

  it("uses the exact time of death, else pool creation + lifespan, and null for survivors", () => {
    assert.equal(deathTimeMs(died("x", { timeOfDeath: (created + 5 * H) / 1000 })), created + 5 * H);
    assert.equal(deathTimeMs(died("x", { lifespanDays: 3 })), created + 3 * D);
    assert.equal(deathTimeMs(died("x", { poolCreatedAt: null })), null);
    assert.equal(deathTimeMs(entry("alive", false, 0)), null);
  });

  it("keeps deaths inside the window, most recent first", () => {
    const asOf = created + 10 * D;
    const rows = [
      died("2d-ago", { timeOfDeath: (asOf - 2 * D) / 1000 }),
      died("1h-ago", { timeOfDeath: (asOf - H) / 1000 }),
      died("9d-ago", { lifespanDays: 1 }), // created + 1 day
      died("future", { timeOfDeath: (asOf + H) / 1000 }), // after the data's own update time: ignored
      entry("alive", false, 0),
    ];
    assert.deepEqual(diedWithin(rows, 1, asOf).map((e) => e.name), ["1h-ago"]);
    assert.deepEqual(diedWithin(rows, 7, asOf).map((e) => e.name), ["1h-ago", "2d-ago"]);
    assert.deepEqual(diedWithin(rows, 30, asOf).map((e) => e.name), ["1h-ago", "2d-ago", "9d-ago"]);
  });
});
