import "server-only";
import { unstable_cache } from "next/cache";
import { cache } from "react";
import { buildAutopsyUncached } from "./build";
import { findDeployer } from "./deployer";
import { createRpc } from "./rpc";

export type { AutopsyReport, HistorySource } from "./build";
export type { DeployerInfo } from "./deployer";

/** Per-request cached autopsy for the Next.js app. CoinGecko responses are also cached for 6 hours. */
export const buildAutopsy = cache(buildAutopsyUncached);

/**
 * A token's deployer and its other launches, from Solana RPC, cached per token for 24 hours.
 * A token's creator never changes; the launch list may grow, hence the expiry. RPC errors throw
 * and so are never cached.
 */
export const getDeployer = unstable_cache(async (mint: string) => findDeployer(createRpc(), mint), ["deployer-v3"], {
  revalidate: 86_400,
});
