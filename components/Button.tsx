import type { AnchorHTMLAttributes, ButtonHTMLAttributes } from "react";

/**
 * Shared button look: a solid "block" with a darker bottom edge that presses down on click.
 * Primary = green with white bold text; secondary = white with a grey edge.
 */
export function buttonClass(variant: "primary" | "secondary" | "quiet" = "primary", size: "md" | "sm" = "md") {
  const base =
    "inline-flex items-center justify-center gap-2 rounded-md font-bold whitespace-nowrap transition-[transform,box-shadow,background-color] duration-75 active:translate-y-[2px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";
  const sizes = size === "sm" ? "h-9 px-4 text-sm" : "h-11 px-5 text-sm";
  const variants = {
    // Green is for actions only.
    primary:
      "bg-brand text-white shadow-[inset_0_-3px_0_var(--brand-edge)] hover:bg-brand-hover active:shadow-[inset_0_-1px_0_var(--brand-edge)]",
    secondary:
      "border border-border bg-surface text-fg shadow-[inset_0_-3px_0_var(--border)] hover:bg-surface-2 active:shadow-[inset_0_-1px_0_var(--border)]",
    // Selected navigation (tabs): grey block, no green.
    quiet:
      "border border-border bg-surface-2 text-fg shadow-[inset_0_-3px_0_var(--border)] active:shadow-[inset_0_-1px_0_var(--border)]",
  }[variant];
  return `${base} ${sizes} ${variants}`;
}

type Common = { variant?: "primary" | "secondary" | "quiet"; size?: "md" | "sm" };

export function Button({ variant, size, className = "", ...rest }: Common & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button className={`${buttonClass(variant, size)} ${className}`} {...rest} />;
}

export function LinkButton({ variant, size, className = "", ...rest }: Common & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a className={`${buttonClass(variant, size)} ${className}`} {...rest} />;
}
