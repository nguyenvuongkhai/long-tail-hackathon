import { day, hour, pct, usd } from "./format";

/**
 * The diagnosis is plain rules, no AI: every verdict points at the numbers behind it.
 * Pure functions only — no fetching — so the rules are easy to read and to tune.
 */

export type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };

export const RULES = {
  /** Dead if price is this far below its all-time high… */
  deadDrawdown: 0.9,
  /** …and either liquidity is below this… */
  deadLiquidityUsd: 1_000,
  /** …or last-7-day volume is below this share of its best week… */
  deadVolumeRatio: 0.01,
  /** …and below this in dollars (a token trading $164M a week isn't dead, even if its record week was 100× more). */
  deadWeeklyVolumeUsd: 10_000,
  /** A fall this big within 24 hours counts as a sudden collapse. */
  suddenDrop: 0.8,
  /** Sudden collapse + liquidity below this = likely rug pull. */
  pulledLiquidityUsd: 500,
  /** Sudden collapse + top 10 holders above this % = insider dump. */
  insiderTop10Pct: 50,
  /** Slow bleed: no 24-hour fall above this… */
  slowBleedMaxDrop: 0.5,
  /** …and at least this many days from peak to death. */
  slowBleedMinDays: 7,
} as const;

export type Cause =
  | "liquidity_pulled"
  | "insider_dump"
  | "sudden_collapse"
  | "slow_bleed"
  | "abandoned"
  | "alive"
  | "not_enough_data";

export const CAUSES: Record<Cause, { title: string; dead: boolean; rule: string }> = {
  liquidity_pulled: {
    title: "Likely rug pull",
    dead: true,
    rule: `Fell ${RULES.suddenDrop * 100}%+ within 24 hours and under $${RULES.pulledLiquidityUsd} of liquidity is left.`,
  },
  insider_dump: {
    title: "Insider dump",
    dead: true,
    rule: `Fell ${RULES.suddenDrop * 100}%+ within 24 hours while the top 10 holders own ${RULES.insiderTop10Pct}%+ of supply.`,
  },
  sudden_collapse: {
    title: "Sudden collapse",
    dead: true,
    rule: `Fell ${RULES.suddenDrop * 100}%+ within 24 hours, with no sign of a pull or an insider dump.`,
  },
  slow_bleed: {
    title: "Slow bleed",
    dead: true,
    rule: `Never fell over ${RULES.slowBleedMaxDrop * 100}% in a day; took ${RULES.slowBleedMinDays}+ days to die.`,
  },
  abandoned: { title: "Abandoned", dead: true, rule: "Dead, but none of the patterns above: trading simply stopped." },
  alive: { title: "Still alive", dead: false, rule: "Doesn't meet the death criteria (yet)." },
  not_enough_data: { title: "Not enough data", dead: false, rule: "Too little trading history to diagnose." },
};

export type Evidence = { label: string; value: string; source: string; flag?: boolean };
export type Marker = { time: number; label: string; kind: "drop" | "death" };

export type Stats = {
  peakPrice: number;
  peakTime: number;
  lastPrice: number;
  lastTradeTime: number;
  drawdown: number;
  /** Largest fall within any 24-hour window. */
  worstDrop: number;
  worstDropTime: number;
  liquidityUsd: number | null;
  top10Pct: number | null;
  volumeRatio: number;
  /** First trade in CoinGecko's history. */
  bornTime: number;
  /** When the price first fell to 90% below its peak; null while alive. */
  timeOfDeath: number | null;
  /** Days from first trade to time of death (or to last trade while alive). */
  lifespanDays: number;
};

export type Verdict = {
  cause: Cause;
  headline: string;
  summary: string;
  evidence: Evidence[];
  markers: Marker[];
  stats: Stats | null;
};

export type AutopsyInput = {
  /** False when CoinGecko lists no DEX pool at all for the token. */
  poolFound?: boolean;
  daily: Candle[];
  hourly: Candle[];
  liquidityUsd: number | null;
  top10Pct: number | null;
  mintAuthority: string | null | undefined;
  freezeAuthority: string | null | undefined;
  poolCreatedAt: string | null;
  /** Label for where `daily` came from, shown next to each measurement. */
  dailySource?: string;
  /** Unix seconds; injectable for tests. */
  now?: number;
};

export function authorityStatus(v: string | null | undefined): "revoked" | "active" | "unknown" {
  if (v == null || v === "") return "unknown";
  return /^(no|false|none|null|revoked)$/i.test(v) ? "revoked" : "active";
}

/**
 * Prices are read from candle bodies (open and close), never wicks (high and low).
 * A wick can be one stray trade in a thin pool; open and close are where the market actually traded.
 */
export const bodyTop = (c: Candle) => Math.max(c.open, c.close);

/**
 * Largest fall within any 24-hour window: from a candle's body top to the lowest close
 * of that candle and the candles after it within the window. `time` is when the fall started.
 */
export function worstDrop(candles: Candle[], windowSeconds = 86_400): { drop: number; time: number } {
  let worst = { drop: 0, time: candles[0]?.time ?? 0 };
  for (let k = 0; k < candles.length; k++) {
    const ref = bodyTop(candles[k]);
    if (ref <= 0) continue;
    let low = candles[k].close; // a dump inside a single candle: open high, close low
    for (let j = k + 1; j < candles.length && candles[j].time - candles[k].time <= windowSeconds; j++) {
      low = Math.min(low, candles[j].close);
    }
    const drop = 1 - low / ref;
    if (drop > worst.drop) worst = { drop, time: candles[k].time };
  }
  return worst;
}

export function diagnose(input: AutopsyInput): Verdict {
  const { daily, hourly, liquidityUsd: liq, top10Pct: top10 } = input;
  const now = input.now ?? Math.floor(Date.now() / 1000);
  const D = input.dailySource ?? "Pool OHLCV daily";
  const HOURLY = "Pool OHLCV hourly";

  if (daily.length < 2) {
    return {
      cause: "not_enough_data",
      headline: "Not enough data",
      summary:
        input.poolFound === false
          ? "CoinGecko lists no DEX pool for this token, so there's no trading history to diagnose. It may never have left its launchpad."
          : "CoinGecko has less than two days of price history for this token's main pool, so there's nothing to diagnose yet.",
      evidence: [],
      markers: [],
      stats: null,
    };
  }

  // Peak (highest candle body, hourly or daily) and last trade
  const ath = [...hourly, ...daily].reduce((m, c) => (bodyTop(c) > bodyTop(m) ? c : m), daily[0]);
  const peakPrice = bodyTop(ath);
  const last = daily[daily.length - 1];
  const drawdown = peakPrice > 0 ? 1 - last.close / peakPrice : 0;

  // Worst 24-hour fall: hourly candles when we have them (they cover the crash), else daily
  const useHourly = hourly.length >= 2;
  const worst = worstDrop(useHourly ? hourly : daily);
  const when = useHourly ? hour(worst.time) : day(worst.time);

  // Volume: last 7 calendar days vs. best rolling 7-day window
  const weekSum = (end: number) =>
    daily.filter((c) => c.time > end - 7 * 86_400 && c.time <= end).reduce((s, c) => s + c.volume, 0);
  const peakWeek = Math.max(...daily.map((c) => weekSum(c.time)));
  const recentWeek = weekSum(now);
  const volumeRatio = peakWeek > 0 ? recentWeek / peakWeek : 0;

  const liquidityGone = liq !== null && liq < RULES.deadLiquidityUsd;
  const volumeGone = volumeRatio < RULES.deadVolumeRatio && recentWeek < RULES.deadWeeklyVolumeUsd;
  const dead = drawdown >= RULES.deadDrawdown && (liquidityGone || volumeGone);

  // Time of death: first moment after the peak the price closed 90%+ below it
  const deathLine = peakPrice * (1 - RULES.deadDrawdown);
  let timeOfDeath: number | null = null;
  if (dead) {
    const fine = useHourly ? hourly : daily;
    const hit =
      fine.find((c) => c.time >= ath.time && c.close <= deathLine) ??
      daily.find((c) => c.time >= ath.time && c.close <= deathLine);
    timeOfDeath = hit?.time ?? last.time;
  }
  const daysPeakToDeath = ((timeOfDeath ?? last.time) - ath.time) / 86_400;
  const bornTime = Math.min(daily[0].time, hourly[0]?.time ?? Infinity);
  const lifespanDays = Math.max(1, Math.ceil(((timeOfDeath ?? last.time) - bornTime) / 86_400));

  let cause: Cause;
  if (!dead) cause = "alive";
  else if (worst.drop >= RULES.suddenDrop) {
    if (liq !== null && liq < RULES.pulledLiquidityUsd) cause = "liquidity_pulled";
    else if (top10 !== null && top10 >= RULES.insiderTop10Pct) cause = "insider_dump";
    else cause = "sudden_collapse";
  } else if (worst.drop < RULES.slowBleedMaxDrop && daysPeakToDeath >= RULES.slowBleedMinDays) cause = "slow_bleed";
  else cause = "abandoned";

  const deathWhen = timeOfDeath ? (useHourly ? hour(timeOfDeath) : day(timeOfDeath)) : "";
  const summaries: Record<Cause, string> = {
    liquidity_pulled: `Fell ${pct(worst.drop)} within 24 hours of ${when}, and only ${usd(liq)} of liquidity is left in the pool. That's the pattern of liquidity being removed.`,
    insider_dump: `Fell ${pct(worst.drop)} within 24 hours of ${when}, while the top 10 holders control ${top10?.toFixed(1)}% of supply.`,
    sudden_collapse: `Fell ${pct(worst.drop)} within 24 hours of ${when} and never recovered. It's now ${pct(drawdown)} below its peak.`,
    slow_bleed: `No single crash. The price drained 90% over ${Math.round(daysPeakToDeath)} days after peaking on ${day(ath.time)}, and is now ${pct(drawdown)} down.`,
    abandoned: `Fell 90% below its peak by ${deathWhen} without one big crash, and trading dried up: the last 7 days saw ${pct(volumeRatio)} of its best week's volume.`,
    alive: `Still trading: ${pct(drawdown)} below its peak, with ${usd(liq)} of liquidity and ${pct(volumeRatio)} of its best week's volume in the last 7 days.`,
    not_enough_data: "",
  };

  const mint = authorityStatus(input.mintAuthority);
  const freeze = authorityStatus(input.freezeAuthority);
  const evidence: Evidence[] = [
    { label: "Peak (open/close, wicks ignored)", value: `${usd(peakPrice)} · ${day(ath.time)}`, source: `${D} + ${HOURLY}` },
    { label: "Last traded price", value: `${usd(last.close)} · ${day(last.time)}`, source: D },
    { label: "Down from peak", value: pct(drawdown), source: D, flag: drawdown >= RULES.deadDrawdown },
    {
      label: "Worst 24-hour fall",
      value: `${pct(worst.drop)} · from ${when}`,
      source: useHourly ? HOURLY : D,
      flag: worst.drop >= RULES.suddenDrop,
    },
    ...(timeOfDeath
      ? [{ label: "Time of death (90% below peak)", value: deathWhen, source: useHourly ? HOURLY : D, flag: true }]
      : []),
    { label: "Liquidity now", value: usd(liq), source: "Pool", flag: liquidityGone },
    {
      label: "Volume, last 7d vs best week",
      value: `${usd(recentWeek)} / ${usd(peakWeek)} (${pct(volumeRatio)})`,
      source: D,
      flag: volumeGone,
    },
    {
      label: "Top 10 holders (pools excluded)",
      value: top10 === null ? "—" : `${top10.toFixed(1)}% of supply`,
      source: "Top holders",
      flag: top10 !== null && top10 >= RULES.insiderTop10Pct,
    },
    { label: "Mint authority", value: mint, source: "Token info", flag: mint === "active" },
    { label: "Freeze authority", value: freeze, source: "Token info", flag: freeze === "active" },
  ];
  if (input.poolCreatedAt) {
    evidence.push({ label: "Pool created", value: input.poolCreatedAt.slice(0, 10), source: "Pool" });
  }

  const markers: Marker[] = [];
  if (worst.drop > 0) markers.push({ time: worst.time, label: `-${Math.round(worst.drop * 100)}% in 24h`, kind: "drop" });
  if (timeOfDeath !== null) markers.push({ time: timeOfDeath, label: "Death", kind: "death" });

  return {
    cause,
    headline: CAUSES[cause].title,
    summary: summaries[cause],
    evidence,
    markers,
    stats: {
      peakPrice,
      peakTime: ath.time,
      lastPrice: last.close,
      lastTradeTime: last.time,
      drawdown,
      worstDrop: worst.drop,
      worstDropTime: worst.time,
      liquidityUsd: liq,
      top10Pct: top10,
      volumeRatio,
      bornTime,
      timeOfDeath,
      lifespanDays,
    },
  };
}
