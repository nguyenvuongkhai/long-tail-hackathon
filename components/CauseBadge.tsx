import { CAUSES, type Cause } from "@/lib/autopsy";

export function CauseBadge({ cause }: { cause: Cause }) {
  const { title, dead } = CAUSES[cause];
  const tone = dead ? "bg-down-soft text-down" : cause === "alive" ? "bg-up-soft text-up" : "bg-surface-2 text-muted";
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${tone}`}>
      {title}
    </span>
  );
}
