/**
 * Public URL of the site, used in share links, the Blink and page metadata.
 * Order: NEXT_PUBLIC_SITE_URL (set it once you have a custom domain) →
 * Vercel's production URL (set automatically on Vercel) → Vercel preview URL → localhost.
 */
export function siteUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL;
  if (explicit) return explicit.replace(/\/$/, "");
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL ?? process.env.VERCEL_URL;
  if (vercel) return `https://${vercel}`;
  return "http://localhost:3000";
}
