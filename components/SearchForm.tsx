"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { isSolanaAddress } from "@/lib/solana";
import { buttonClass } from "./Button";

/**
 * Navigates client-side so the token page's loading skeleton shows at once.
 * Without JavaScript it still works: the form falls back to GET /check.
 */
export function SearchForm({ size = "md" }: { size?: "md" | "sm" }) {
  const sm = size === "sm";
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const address = String(new FormData(e.currentTarget).get("address") ?? "").trim();
    if (!isSolanaAddress(address)) {
      setError("That doesn't look like a Solana token address.");
      return;
    }
    setError(null);
    startTransition(() => router.push(`/token/${address}`));
  }

  return (
    <form action="/check" method="get" onSubmit={onSubmit} className="w-full">
      <div className="flex w-full gap-2">
        <div className="relative min-w-0 flex-1">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            name="address"
            required
            placeholder="Search token address"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={error ? true : undefined}
            onChange={() => error && setError(null)}
            className={`w-full rounded-md border bg-surface-2 pr-3 pl-9 text-sm placeholder:text-muted focus:border-brand focus:bg-surface focus:outline-none ${
              error ? "border-down" : "border-border"
            } ${sm ? "h-9" : "h-11"}`}
          />
        </div>
        <button type="submit" disabled={pending} className={`${buttonClass("primary", size)} disabled:opacity-80`}>
          {pending && (
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 animate-spin" fill="none">
              <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.3" strokeWidth="3" />
              <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
            </svg>
          )}
          {pending ? "Running…" : "Run autopsy"}
        </button>
      </div>
      {error && <p className="mt-1.5 text-xs text-down">{error}</p>}
    </form>
  );
}
