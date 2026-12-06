import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { RULES } from "../lib/autopsy";
import { assessRisk, RISK_RULES, riskScore, type RiskInput } from "../lib/risk";

/** A healthy token: every signal OK. */
function input(o: Partial<RiskInput> = {}): RiskInput {
  return {
    top10Pct: 15,
    mintAuthority: "no",
    freezeAuthority: "no",
    liquidityUsd: 100_000,
    marketCapUsd: 1_000_000, // 10% liquidity
    marketCapLabel: "Market cap",
    drawdown: 0.2,
    historySource: "Pool OHLCV daily",
    ...o,
  };
}
const level = (r: ReturnType<typeof assessRisk>, id: string) => r.signals.find((s) => s.id === id)?.level;

describe("RISK_RULES", () => {
  it("reuses the insider-dump line for the top-10 red flag", () => {
    assert.equal(RISK_RULES.top10RedPct, RULES.insiderTop10Pct);
  });
});

describe("assessRisk: signals", () => {
  it("all OK for a healthy token", () => {
    const r = assessRisk(input());
    assert.equal(r.overall, "low");
    assert.ok(r.signals.every((s) => s.level === "ok"));
    assert.equal(r.signals.length, 5);
  });

  it("top 10 holders: warning at 30%, red flag at 50%", () => {
    assert.equal(level(assessRisk(input({ top10Pct: 29.9 })), "top10"), "ok");
    assert.equal(level(assessRisk(input({ top10Pct: 30 })), "top10"), "warning");
    assert.equal(level(assessRisk(input({ top10Pct: 50 })), "top10"), "red_flag");
    assert.equal(level(assessRisk(input({ top10Pct: null })), "top10"), "no_data");
  });

  it("mint and freeze authority: enabled is a red flag, unknown is no data", () => {
    const r = assessRisk(input({ mintAuthority: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU", freezeAuthority: null }));
    assert.equal(level(r, "mint"), "red_flag");
    assert.equal(r.signals.find((s) => s.id === "mint")?.value, "enabled");
    assert.equal(level(r, "freeze"), "no_data");
    assert.equal(r.signals.find((s) => s.id === "freeze")?.source, "Token info");
  });

  it("liquidity / market cap: warning below 5%, red flag below 2%", () => {
    const at = (liq: number) => level(assessRisk(input({ liquidityUsd: liq, marketCapUsd: 1_000_000 })), "liquidity");
    assert.equal(at(50_000), "ok");
    assert.equal(at(49_999), "warning");
    assert.equal(at(20_000), "warning");
    assert.equal(at(19_999), "red_flag");
    assert.equal(level(assessRisk(input({ marketCapUsd: null })), "liquidity"), "no_data");
    assert.equal(level(assessRisk(input({ liquidityUsd: null })), "liquidity"), "no_data");
  });

  it("labels the FDV fallback", () => {
    const r = assessRisk(input({ marketCapLabel: "FDV" }));
    const s = r.signals.find((x) => x.id === "liquidity")!;
    assert.equal(s.label, "Liquidity / FDV");
    assert.match(s.source, /FDV/);
  });

  it("drawdown: warning at 50%, red flag at 75%, sourced from the price history", () => {
    assert.equal(level(assessRisk(input({ drawdown: 0.49 })), "drawdown"), "ok");
    assert.equal(level(assessRisk(input({ drawdown: 0.5 })), "drawdown"), "warning");
    assert.equal(level(assessRisk(input({ drawdown: 0.75 })), "drawdown"), "red_flag");
    const r = assessRisk(input({ historySource: "Coin market chart" }));
    assert.equal(r.signals.find((s) => s.id === "drawdown")?.source, "Coin market chart");
  });
});

describe("assessRisk: overall", () => {
  it("high with 2+ red flags", () => {
    const r = assessRisk(input({ top10Pct: 60, mintAuthority: "SomeAuthority" }));
    assert.equal(r.overall, "high");
    assert.equal(r.redFlags, 2);
    assert.match(r.summary, /^High risk: 2 red flags, 0 warnings/);
  });

  it("elevated with 1 red flag", () => {
    assert.equal(assessRisk(input({ drawdown: 0.8 })).overall, "elevated");
  });

  it("elevated with 2+ warnings and no red flag", () => {
    const r = assessRisk(input({ top10Pct: 35, drawdown: 0.6 }));
    assert.equal(r.redFlags, 0);
    assert.equal(r.warnings, 2);
    assert.equal(r.overall, "elevated");
  });

  it("low with a single warning", () => {
    assert.equal(assessRisk(input({ top10Pct: 35 })).overall, "low");
  });

  it("unknown when no signal has data", () => {
    const r = assessRisk(
      input({ top10Pct: null, mintAuthority: null, freezeAuthority: undefined, liquidityUsd: null, marketCapUsd: null, drawdown: null }),
    );
    assert.equal(r.overall, "unknown");
    assert.equal(r.title, "Risk unknown");
  });

  it("missing signals don't count against a token", () => {
    const r = assessRisk(input({ top10Pct: null, marketCapUsd: null }));
    assert.equal(r.overall, "low");
  });
});

describe("riskScore", () => {
  const sig = (...levels: ("ok" | "warning" | "red_flag" | "no_data")[]) => levels.map((level) => ({ level }));

  it("averages the signals with data: OK 100, warning 50, red flag 0", () => {
    assert.equal(riskScore(sig("ok", "ok", "ok", "ok", "ok")), 100);
    assert.equal(riskScore(sig("ok", "warning", "red_flag", "ok")), 63); // 2.5 / 4
    assert.equal(riskScore(sig("red_flag", "red_flag")), 0);
  });

  it("leaves out signals without data, and is null with none", () => {
    assert.equal(riskScore(sig("ok", "no_data", "no_data")), 100);
    assert.equal(riskScore(sig("no_data", "no_data")), null);
    assert.equal(riskScore([]), null);
  });

  it("is part of every assessment", () => {
    assert.equal(assessRisk(input()).score, 100);
    // mint enabled (red) + drawdown 60% (warning) → (0 + 0.5 + 1 + 1 + 1) / 5
    assert.equal(assessRisk(input({ mintAuthority: "Mint111", drawdown: 0.6 })).score, 70);
    assert.equal(
      assessRisk(input({ top10Pct: null, mintAuthority: null, freezeAuthority: null, liquidityUsd: null, drawdown: null })).score,
      null,
    );
  });
});
