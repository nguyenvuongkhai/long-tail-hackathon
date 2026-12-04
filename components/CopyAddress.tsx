"use client";

import { useEffect, useState } from "react";

/** A shortened address that copies the full one on click, with a brief "Copied" confirmation. */
export function CopyAddress({ address, label }: { address: string; label: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
    } catch {
      // Clipboard API blocked (e.g. non-HTTPS): fall back to a hidden textarea.
      const ta = document.createElement("textarea");
      ta.value = address;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(true);
  }

  return (
    <button
      type="button"
      onClick={copy}
      title={`${address} (click to copy)`}
      aria-label={`Copy address ${address}`}
      className="inline-flex cursor-pointer items-center gap-1 rounded font-mono text-fg underline decoration-dotted underline-offset-2 hover:text-brand focus-visible:outline-2 focus-visible:outline-brand"
    >
      {label}
      <span aria-live="polite" className={`font-sans text-[11px] ${copied ? "text-brand" : "text-muted"}`}>
        {copied ? "Copied" : "Copy"}
      </span>
    </button>
  );
}
