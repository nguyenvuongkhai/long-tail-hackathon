export function usd(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  if (n === 0) return "$0";
  const abs = Math.abs(n);
  if (abs >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  if (abs >= 1) return `$${n.toFixed(2)}`;
  if (abs >= 1e-6) return `$${Number(n.toPrecision(3))}`;
  return `$${n.toExponential(2)}`;
}

export function pct(ratio: number | null | undefined): string {
  if (ratio == null || !Number.isFinite(ratio)) return "—";
  return `${(ratio * 100).toFixed(1)}%`;
}

/** Unix seconds → "2026/12/02" (UTC) */
export function day(ts: number): string {
  return new Date(ts * 1000).toISOString().slice(0, 10).replace(/-/g, "/");
}

/** Unix seconds → "2026/12/02 14:00 UTC" */
export function hour(ts: number): string {
  return `${day(ts)} ${new Date(ts * 1000).toISOString().slice(11, 16)} UTC`;
}

/** ISO date or date-time string → the same display as `day` / `hour`. */
export function isoDay(iso: string): string {
  return day(Date.parse(iso) / 1000);
}
export function isoHour(iso: string): string {
  return hour(Date.parse(iso) / 1000);
}
