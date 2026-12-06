import { authorityStatus, RULES } from "./autopsy";
import type { AutopsyReport } from "./build";
import { pct, usd } from "./format";

/**
 * "Still alive?" risk check for tokens that aren't dead yet.
 * Plain rules, no AI: every signal shows its rule and where the number came from.
 */
export const RISK_RULES = {
  /** Top 10 holders (pools excluded): warning at this share of supply… */
  top10WarnPct: 30,
  /** …red flag at this share (same line as the insider-dump rule). */
  top10RedPct: RULES.insiderTop10Pct,
  /** Main-pool liquidity as a share of market cap: warning below this… */
  liquidityToMcapWarn: 0.05,
  /** …red flag below this. */
  liquidityToMcapRed: 0.02,
  /** Down from peak: warning at this… */
  drawdownWarn: 0.5,
  /** …red flag at this. */
  drawdownRed: 0.75,
} as const;

export type SignalLevel = "ok" | "warning" | "red_flag" | "no_data";
export type RiskSignal = { id: string; label: string; value: string; level: SignalLevel; rule: string; source: string };
export type RiskOverall = "high" | "elevated" | "low" | "unknown";
export type RiskAssessment = {
  overall: RiskOverall;
  title: string;
  summary: string;
  redFlags: number;
  warnings: number;
  /** 0–100, higher is safer; null when no signal has data. See `riskScore`. */
  score: number | null;
  signals: RiskSignal[];
};

/** Points per signal for the score: a pass counts fully, a warning half, a red flag nothing. */
export const SCORE_POINTS: Record<Exclude<SignalLevel, "no_data">, number> = { ok: 1, warning: 0.5, red_flag: 0 };

/**
 * Survival score, 0–100 (higher is safer): the average of the signals that have data.
 * Signals without data are left out, so missing data never lowers the score.
 */
export function riskScore(signals: Pick<RiskSignal, "level">[]): number | null {
  const scored = signals.filter((s) => s.level !== "no_data");
  if (scored.length === 0) return null;
  const sum = scored.reduce((t, s) => t + SCORE_POINTS[s.level as keyof typeof SCORE_POINTS], 0);
  return Math.round((sum / scored.length) * 100);
}

export type RiskInput = {
  top10Pct: number | null;
  mintAuthority: string | null | undefined;
  freezeAuthority: string | null | undefined;
  liquidityUsd: number | null;
  marketCapUsd: number | null;
  /** "Market cap" or "FDV" when market cap is unknown. */
  marketCapLabel: string;
  drawdown: number | null;
  /** Where the price history came from, e.g. "Pool OHLCV daily" or "Coin market chart". */
  historySource: string;
};

export const RISK_TITLES: Record<RiskOverall, string> = {
  high: "High risk",
  elevated: "Elevated risk",
  low: "Low risk",
  unknown: "Risk unknown",
};

/** Higher is worse: `red` at or above, `warn` at or above. */
function levelAbove(v: number, warn: number, red: number): SignalLevel {
  return v >= red ? "red_flag" : v >= warn ? "warning" : "ok";
}

export function assessRisk(input: RiskInput): RiskAssessment {
  const R = RISK_RULES;
  const signals: RiskSignal[] = [];

  signals.push({
    id: "top10",
    label: "Top 10 holders (pools excluded)",
    value: input.top10Pct === null ? "—" : `${input.top10Pct.toFixed(1)}% of supply`,
    level: input.top10Pct === null ? "no_data" : levelAbove(input.top10Pct, R.top10WarnPct, R.top10RedPct),
    rule: `Warning at ${R.top10WarnPct}%+, red flag at ${R.top10RedPct}%+: a few wallets can crash the price.`,
    source: "Top holders",
  });

  for (const [id, label, raw] of [
    ["mint", "Mint authority", input.mintAuthority],
    ["freeze", "Freeze authority", input.freezeAuthority],
  ] as const) {
    const status = authorityStatus(raw);
    signals.push({
      id,
      label,
      value: status === "unknown" ? "—" : status === "active" ? "enabled" : "revoked",
      level: status === "unknown" ? "no_data" : status === "active" ? "red_flag" : "ok",
      rule:
        id === "mint"
          ? "Red flag if enabled: the creator can print new tokens and dilute holders."
          : "Red flag if enabled: the creator can freeze any holder's tokens so they can't sell.",
      source: "Token info",
    });
  }

  const ratio =
    input.liquidityUsd !== null && input.marketCapUsd !== null && input.marketCapUsd > 0
      ? input.liquidityUsd / input.marketCapUsd
      : null;
  signals.push({
    id: "liquidity",
    label: `Liquidity / ${input.marketCapLabel}`,
    value: ratio === null ? "—" : `${pct(ratio)} (${usd(input.liquidityUsd)} / ${usd(input.marketCapUsd)})`,
    // Lower is worse here.
    level: ratio === null ? "no_data" : ratio < R.liquidityToMcapRed ? "red_flag" : ratio < R.liquidityToMcapWarn ? "warning" : "ok",
    rule: `Warning below ${R.liquidityToMcapWarn * 100}%, red flag below ${R.liquidityToMcapRed * 100}%: thin liquidity means selling crashes the price.`,
    source: `Pool + Token (${input.marketCapLabel})`,
  });

  signals.push({
    id: "drawdown",
    label: "Down from peak",
    value: input.drawdown === null ? "—" : pct(input.drawdown),
    level: input.drawdown === null ? "no_data" : levelAbove(input.drawdown, R.drawdownWarn, R.drawdownRed),
    rule: `Warning at ${R.drawdownWarn * 100}%+, red flag at ${R.drawdownRed * 100}%+ below its peak.`,
    source: input.historySource,
  });

  const redFlags = signals.filter((s) => s.level === "red_flag").length;
  const warnings = signals.filter((s) => s.level === "warning").length;
  const withData = signals.filter((s) => s.level !== "no_data").length;

  const overall: RiskOverall =
    withData === 0 ? "unknown" : redFlags >= 2 ? "high" : redFlags === 1 || warnings >= 2 ? "elevated" : "low";

  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const flagged = signals.filter((s) => s.level === "red_flag").map((s) => s.label.toLowerCase());
  const summary =
    overall === "unknown"
      ? "Not enough data to judge the risk."
      : `${RISK_TITLES[overall]}: ${plural(redFlags, "red flag")}, ${plural(warnings, "warning")}` +
        (flagged.length ? ` (${flagged.join(", ")}).` : ".");

  return { overall, title: RISK_TITLES[overall], summary, redFlags, warnings, score: riskScore(signals), signals };
}

/** The risk check for an autopsy report (same inputs on the token page and in the graveyard job). */
export function riskFromReport(report: AutopsyReport): RiskAssessment {
  return assessRisk({
    top10Pct: report.top10Pct,
    mintAuthority: report.mintAuthority,
    freezeAuthority: report.freezeAuthority,
    liquidityUsd: report.liquidityUsd,
    marketCapUsd: report.marketCapUsd,
    marketCapLabel: report.marketCapLabel,
    drawdown: report.verdict.stats?.drawdown ?? null,
    historySource: report.historySource === "coin" ? "Coin market chart" : "Pool OHLCV daily",
  });
}
