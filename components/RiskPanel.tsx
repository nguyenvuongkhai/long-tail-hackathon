import type { RiskAssessment, RiskOverall, SignalLevel } from "@/lib/risk";

const OVERALL_TONE: Record<RiskOverall, string> = {
  high: "bg-down-soft text-down",
  elevated: "bg-down-soft text-peak",
  low: "bg-up-soft text-up",
  unknown: "bg-surface-2 text-muted",
};

const LEVEL: Record<SignalLevel, { label: string; tone: string }> = {
  red_flag: { label: "Red flag", tone: "text-down" },
  warning: { label: "Warning", tone: "text-peak" },
  ok: { label: "OK", tone: "text-up" },
  no_data: { label: "No data", tone: "text-muted" },
};

/** "Still alive?" risk check for tokens that aren't dead. Same table look as the Lab results. */
export function RiskPanel({ risk }: { risk: RiskAssessment }) {
  return (
    <div className="rounded-xl border border-border p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">Still alive? Risk check</h2>
        <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${OVERALL_TONE[risk.overall]}`}>
          {risk.title}
          {risk.score !== null && ` · score ${risk.score}/100`}
        </span>
      </div>
      <p className="mt-1.5 text-sm text-muted">{risk.summary}</p>
      <p className="mt-1 text-xs text-muted">
        Score: the average of the signals with data, where OK counts 100, a warning 50 and a red flag 0.
      </p>

      <div className="mt-4 overflow-hidden rounded-xl border border-border">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border bg-surface-2 text-xs text-muted">
              <th className="px-4 py-2.5 text-left font-semibold">Signal</th>
              <th className="px-4 py-2.5 text-right font-semibold">Value</th>
              <th className="px-4 py-2.5 text-right font-semibold">Result</th>
              <th className="hidden px-4 py-2.5 text-right font-semibold sm:table-cell">Source</th>
            </tr>
          </thead>
          <tbody>
            {risk.signals.map((s) => (
              <tr key={s.id} className="border-b border-border align-top last:border-0">
                <td className="px-4 py-3">
                  <p className="text-muted">{s.label}</p>
                  <p className="mt-0.5 text-xs text-muted">{s.rule}</p>
                </td>
                <td className="px-4 py-3 text-right font-semibold whitespace-nowrap">{s.value}</td>
                <td className={`px-4 py-3 text-right font-semibold whitespace-nowrap ${LEVEL[s.level].tone}`}>
                  {LEVEL[s.level].label}
                </td>
                <td className="hidden px-4 py-3 text-right text-xs text-muted sm:table-cell">{s.source}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-muted">Rule-based signals from CoinGecko data, not financial advice.</p>
    </div>
  );
}
