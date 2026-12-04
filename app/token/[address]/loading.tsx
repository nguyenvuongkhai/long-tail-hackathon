/** Shown instantly while the autopsy's CoinGecko data loads. Mirrors the token page layout. */
function Bar({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-md bg-surface-2 ${className}`} />;
}

export default function LoadingAutopsy() {
  return (
    <div className="pt-5" aria-busy="true" aria-live="polite">
      <span className="sr-only">Running the autopsy…</span>
      <Bar className="mb-5 h-3 w-48" />

      <div className="grid gap-8 lg:grid-cols-[320px_minmax(0,1fr)]">
        <aside className="space-y-5">
          <div className="flex items-center gap-2.5">
            <Bar className="h-8 w-8 rounded-full" />
            <Bar className="h-6 w-40" />
          </div>
          <div className="space-y-2">
            <Bar className="h-9 w-52" />
            <Bar className="h-4 w-32" />
          </div>
          <Bar className="h-[76px] w-full rounded-xl" />
          <div className="divide-y divide-border border-y border-border">
            {Array.from({ length: 7 }).map((_, i) => (
              <div key={i} className="flex justify-between py-3">
                <Bar className="h-4 w-24" />
                <Bar className="h-4 w-20" />
              </div>
            ))}
          </div>
          <Bar className="h-11 w-full" />
        </aside>

        <section className="min-w-0 space-y-5">
          <div className="flex gap-2">
            <Bar className="h-9 w-24" />
            <Bar className="h-9 w-28" />
          </div>
          <div className="grid h-72 place-items-center rounded-xl border border-border sm:h-96">
            <p className="flex items-center gap-2 text-sm text-muted">
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 animate-spin" fill="none">
                <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.3" strokeWidth="3" />
                <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
              </svg>
              Reading the price history from CoinGecko…
            </p>
          </div>
          <Bar className="h-28 w-full rounded-xl" />
        </section>
      </div>
    </div>
  );
}
