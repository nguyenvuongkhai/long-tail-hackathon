/** Tiny log-scale price line for table rows. Server-rendered SVG, no JS. */
export function Sparkline({ values, up = false }: { values: number[]; up?: boolean }) {
  const pts = values.filter((v) => v > 0);
  if (pts.length < 2) return <span className="text-xs text-muted">—</span>;

  const w = 96;
  const h = 28;
  const logs = pts.map((v) => Math.log(v));
  const min = Math.min(...logs);
  const max = Math.max(...logs);
  const span = max - min || 1;
  const points = logs
    .map((v, i) => `${((i / (logs.length - 1)) * w).toFixed(1)},${(h - 2 - ((v - min) / span) * (h - 4)).toFixed(1)}`)
    .join(" ");

  return (
    <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} className="inline-block" aria-hidden="true">
      <polyline points={points} fill="none" stroke={up ? "var(--up)" : "var(--down)"} strokeWidth="1.5" />
    </svg>
  );
}
