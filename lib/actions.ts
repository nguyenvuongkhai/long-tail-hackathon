import { ACTIONS_CORS_HEADERS } from "@solana/actions";

/** Headers every Solana Actions (Blinks) response needs: CORS plus spec version and chain. */
export const ACTION_HEADERS: Record<string, string> = {
  ...ACTIONS_CORS_HEADERS,
  "X-Action-Version": "2.4",
  "X-Blockchain-Ids": "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp", // mainnet-beta
};
