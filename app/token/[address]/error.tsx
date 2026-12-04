"use client";

export default function AutopsyError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="space-y-3 pt-6">
      <h1 className="text-2xl font-semibold">The autopsy couldn&apos;t finish</h1>
      <p className="text-muted">
        CoinGecko didn&apos;t answer, or we hit the rate limit. Wait a minute and try again.
      </p>
      <button type="button" onClick={reset} className="rounded-lg border border-border px-4 py-2 text-sm">
        Try again
      </button>
    </div>
  );
}
