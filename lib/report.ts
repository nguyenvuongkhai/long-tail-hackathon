import "server-only";
import { cache } from "react";
import { buildAutopsyUncached } from "./build";

export type { AutopsyReport, HistorySource } from "./build";

/** Per-request cached autopsy for the Next.js app. CoinGecko responses are also cached for 6 hours. */
export const buildAutopsy = cache(buildAutopsyUncached);
