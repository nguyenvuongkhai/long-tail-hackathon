import type { ActionsJson } from "@solana/actions";
import { ACTION_HEADERS } from "@/lib/actions";

/** Tells Blink clients (wallets, X, dial.to) which URLs on this site are Solana Actions. */
export function GET() {
  const body: ActionsJson = {
    rules: [{ pathPattern: "/api/actions/**", apiPath: "/api/actions/**" }],
  };
  return Response.json(body, { headers: ACTION_HEADERS });
}

export const OPTIONS = GET;
