import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Cause } from "../lib/autopsy";
import { parseGraveyard, type GraveEntry } from "../lib/graveyard";
import {
  causeBreakdown,
  causesByLaunchWeek,
  computeInsights,
  deadByDay,
  deathAgeDays,
  hourOfDeath,
  medianLifespanDays,
  weekStartUtc,
} from "../lib/insights";

const DAY_MS = 86_400_000;
/** Dataset "now": Wednesday 2026-12-02 12:00 UTC. */
const AS_OF = Date.parse("2026-12-02T12:00:00Z");

let n = 0;
function entry(o: Partial<GraveEntry> & { cause: Cause }): GraveEntry {
  const dead = o.dead ?? !["alive", "not_enough_data"].includes(o.cause);
  return {
    address: `addr${n++}`,
    name: "Test",
    symbol: "TEST",
    imageUrl: null,
    poolCreatedAt: "2026-11-20T00:00:00Z",
    checkedAt: "2026-11-27T00:00:00Z",
    checkedAtAgeDays: 7,
    dead,
    peakPrice: 1,
    drawdown: dead ? 0.95 : 0.3,
    lifespanDays: 1,
    liquidityUsd: 1_000,
    peakDailyVolumeUsd: 50_000,
    spark: [],
    ...o,
  };
}
const daysAgo = (d: number) => new Date(AS_OF - d * DAY_MS).toISOString();

describe("parseGraveyard", () => {
  it("accepts the stored format and tolerates old or broken files", () => {
    const g = parseGraveyard({ updatedAt: "2026-12-02T00:00:00Z", entries: [entry({ cause: "alive" })], skipped: ["x"] });
    assert.equal(g.updatedAt, "2026-12-02T00:00:00Z");
    assert.equal(g.entries.length, 1);
    assert.deepEqual(g.skipped, ["x"]);
    for (const bad of [null, undefined, "text", [], [entry({ cause: "alive" })]]) {
      assert.deepEqual(parseGraveyard(bad), { updatedAt: null, entries: [], skipped: [] });
    }
    assert.deepEqual(parseGraveyard({ entries: "nope" }).entries, []);
  });
});

describe("causeBreakdown", () => {
  it("counts each cause as a share of deaths only", () => {
    const r = causeBreakdown([
      entry({ cause: "sudden_collapse" }),
      entry({ cause: "sudden_collapse" }),
      entry({ cause: "liquidity_pulled" }),
      entry({ cause: "abandoned" }),
      entry({ cause: "alive" }),
    ]);
    assert.equal(r.deaths, 4);
    const by = Object.fromEntries(r.causes.map((c) => [c.cause, c]));
    assert.equal(by.sudden_collapse.count, 2);
    assert.equal(by.sudden_collapse.share, 0.5);
    assert.equal(by.liquidity_pulled.share, 0.25);
    assert.equal(by.insider_dump.count, 0);
    assert.equal(r.causes.length, 5, "alive isn't a cause of death");
  });

  it("has zero shares when nothing died", () => {
    const r = causeBreakdown([entry({ cause: "alive" })]);
    assert.equal(r.deaths, 0);
    assert.ok(r.causes.every((c) => c.share === 0));
  });
});

describe("weekStartUtc", () => {
  it("returns the Monday of the UTC week", () => {
    assert.equal(weekStartUtc(Date.parse("2026-11-30T00:00:00Z")), "2026-11-30"); // Monday
    assert.equal(weekStartUtc(Date.parse("2026-12-02T23:59:59Z")), "2026-11-30"); // Wednesday
    assert.equal(weekStartUtc(Date.parse("2026-12-06T23:59:59Z")), "2026-11-30"); // Sunday
    assert.equal(weekStartUtc(Date.parse("2026-12-07T00:00:00Z")), "2026-12-07"); // next Monday
  });
});

describe("causesByLaunchWeek", () => {
  it("groups deaths by the week the pool launched, oldest first", () => {
    const weeks = causesByLaunchWeek([
      entry({ cause: "sudden_collapse", poolCreatedAt: "2026-12-01T10:00:00Z" }),
      entry({ cause: "liquidity_pulled", poolCreatedAt: "2026-12-03T10:00:00Z" }),
      entry({ cause: "abandoned", poolCreatedAt: "2026-11-24T10:00:00Z" }),
      entry({ cause: "alive", poolCreatedAt: "2026-11-24T10:00:00Z" }),
      entry({ cause: "abandoned", poolCreatedAt: null }),
    ]);
    assert.deepEqual(
      weeks.map((w) => [w.week, w.deaths]),
      [
        ["2026-11-23", 1],
        ["2026-11-30", 2],
      ],
    );
    const lastWeek = weeks[1].causes.filter((c) => c.count > 0).map((c) => [c.cause, c.share]);
    assert.deepEqual(lastWeek, [
      ["liquidity_pulled", 0.5],
      ["sudden_collapse", 0.5],
    ]);
  });
});

describe("deathAgeDays and medianLifespanDays", () => {
  it("uses the exact time of death when stored, otherwise whole days", () => {
    const created = "2026-11-20T00:00:00Z";
    const exact = entry({ cause: "sudden_collapse", poolCreatedAt: created, lifespanDays: 3, timeOfDeath: Date.parse(created) / 1000 + 36 * 3600 });
    assert.equal(deathAgeDays(exact), 1.5);
    assert.equal(deathAgeDays(entry({ cause: "sudden_collapse", lifespanDays: 3 })), 3);
    assert.equal(deathAgeDays(entry({ cause: "alive" })), null);
  });

  it("takes the median over deaths only", () => {
    const es = [1, 2, 10].map((d) => entry({ cause: "abandoned", lifespanDays: d }));
    assert.equal(medianLifespanDays([...es, entry({ cause: "alive", lifespanDays: 99 })]), 2);
    assert.equal(medianLifespanDays([]), null);
  });
});

describe("deadByDay (no survivorship bias)", () => {
  it("counts dead-by-N, known survivors, and leaves out survivors not re-checked at N", () => {
    const entries = [
      // old enough (10 days), died on day 2 → dead by day 7
      entry({ cause: "sudden_collapse", poolCreatedAt: daysAgo(10), lifespanDays: 2 }),
      // old enough, alive at its 7-day check → known not dead by day 7
      entry({ cause: "alive", poolCreatedAt: daysAgo(10), checkedAtAgeDays: 7 }),
      // old enough, but died on day 9 (seen at a later check) → not dead by day 7
      entry({ cause: "abandoned", poolCreatedAt: daysAgo(12), lifespanDays: 9, checkedAtAgeDays: 9 }),
      // too young: pool only 5 days old → left out
      entry({ cause: "sudden_collapse", poolCreatedAt: daysAgo(5), lifespanDays: 1 }),
      // old enough but last checked at 6 days and still alive → unknown, left out
      entry({ cause: "alive", poolCreatedAt: daysAgo(8), checkedAtAgeDays: 6 }),
    ];
    const r = deadByDay(entries, 7, AS_OF);
    assert.deepEqual(r, { day: 7, dead: 1, known: 3, share: 1 / 3 });
  });

  it("is unknown (null) when no pool is old enough", () => {
    const r = deadByDay([entry({ cause: "sudden_collapse", poolCreatedAt: daysAgo(10) })], 30, AS_OF);
    assert.deepEqual(r, { day: 30, dead: 0, known: 0, share: null });
  });

  it("a survivor re-checked at 30 days counts as known for day 30", () => {
    const r = deadByDay([entry({ cause: "alive", poolCreatedAt: daysAgo(31), checkedAtAgeDays: 30 })], 30, AS_OF);
    assert.deepEqual(r, { day: 30, dead: 0, known: 1, share: 0 });
  });
});

describe("hourOfDeath", () => {
  it("bins exact deaths by UTC hour and finds the most common", () => {
    const at = (iso: string) => Date.parse(iso) / 1000;
    const r = hourOfDeath([
      entry({ cause: "sudden_collapse", timeOfDeath: at("2026-11-21T14:05:00Z") }),
      entry({ cause: "sudden_collapse", timeOfDeath: at("2026-11-22T14:59:00Z") }),
      entry({ cause: "abandoned", timeOfDeath: at("2026-11-22T03:00:00Z") }),
      entry({ cause: "abandoned" }), // no exact time: not counted
      entry({ cause: "alive", timeOfDeath: null }),
    ]);
    assert.equal(r.known, 3);
    assert.equal(r.counts[14], 2);
    assert.equal(r.counts[3], 1);
    assert.equal(r.counts.length, 24);
    assert.equal(r.peakHour, 14);
  });

  it("is empty when no entry has an exact time", () => {
    const r = hourOfDeath([entry({ cause: "abandoned" })]);
    assert.equal(r.known, 0);
    assert.equal(r.peakHour, null);
  });
});

describe("computeInsights", () => {
  it("uses the dataset's updatedAt as 'now'", () => {
    const g = parseGraveyard({
      updatedAt: new Date(AS_OF).toISOString(),
      entries: [entry({ cause: "sudden_collapse", poolCreatedAt: daysAgo(8), lifespanDays: 1 })],
      skipped: [],
    });
    const ins = computeInsights(g, AS_OF + 100 * DAY_MS);
    assert.equal(ins.checked, 1);
    assert.equal(ins.deadBy[0].share, 1);
    assert.equal(ins.deadBy[1].share, null, "the pool isn't 30 days old as of updatedAt");
    assert.equal(ins.medianLifespanDays, 1);
  });
});
