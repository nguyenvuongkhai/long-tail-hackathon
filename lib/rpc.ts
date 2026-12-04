/**
 * Tiny Solana JSON-RPC client over fetch: a timeout per call and retries on 429.
 * Uses SOLANA_RPC_URL (e.g. Helius), else the public mainnet RPC.
 */

export const PUBLIC_RPC_URL = "https://api.mainnet-beta.solana.com";

export type Rpc = <T>(method: string, params: unknown[]) => Promise<T>;

export class RpcError extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
  }
}

export function rpcUrl(): string {
  return process.env.SOLANA_RPC_URL || PUBLIC_RPC_URL;
}

export function createRpc(
  url: string = rpcUrl(),
  opts: { timeoutMs?: number; retries?: number; retryDelayMs?: number } = {},
): Rpc {
  const { timeoutMs = 8_000, retries = 3, retryDelayMs = 500 } = opts;
  let id = 0;
  return async function rpc<T>(method: string, params: unknown[]): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
      });
      if (res.status === 429 && attempt < retries) {
        await new Promise((r) => setTimeout(r, retryDelayMs * 2 ** attempt));
        continue;
      }
      if (!res.ok) throw new RpcError(`Solana RPC returned ${res.status} for ${method}`, res.status);
      const body = (await res.json()) as { result?: T; error?: { code: number; message: string } };
      if (body.error) throw new RpcError(`Solana RPC error ${body.error.code} for ${method}: ${body.error.message}`);
      return body.result as T;
    }
  };
}
