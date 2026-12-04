import { NextResponse, type NextRequest } from "next/server";
import { isSolanaAddress } from "@/lib/solana";

/** The home page search form submits here; we redirect to the autopsy page. */
export function GET(req: NextRequest) {
  const address = req.nextUrl.searchParams.get("address")?.trim() ?? "";
  // An invalid address lands on the token page's "No body found" page.
  if (!isSolanaAddress(address)) return NextResponse.redirect(new URL(`/token/${encodeURIComponent(address || "invalid")}`, req.url));
  return NextResponse.redirect(new URL(`/token/${address}`, req.url));
}
