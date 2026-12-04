"use client";

import { useState, type ReactNode } from "react";
import { buttonClass } from "./Button";

/** Underline tabs. Inactive panels stay mounted (hidden) so the chart keeps its state. */
export function Tabs({ tabs }: { tabs: { id: string; label: string; content: ReactNode }[] }) {
  const [active, setActive] = useState(tabs[0]?.id);
  return (
    <div>
      <div role="tablist" className="flex gap-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={active === t.id}
            onClick={() => setActive(t.id)}
            className={
              active === t.id
                ? buttonClass("quiet", "sm")
                : "inline-flex h-9 items-center rounded-md px-4 text-sm font-bold text-muted transition-colors hover:bg-surface-2 hover:text-fg"
            }
          >
            {t.label}
          </button>
        ))}
      </div>
      {tabs.map((t) => (
        <div key={t.id} role="tabpanel" hidden={active !== t.id} className="pt-5">
          {t.content}
        </div>
      ))}
    </div>
  );
}
