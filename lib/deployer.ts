import { PublicKey } from "@solana/web3.js";
import type { Rpc } from "./rpc";

/**
 * Who launched a token, and what else they launched. CoinGecko doesn't have this, so it comes
 * from Solana RPC. Pure apart from the injected `rpc`, so it's testable with canned responses.
 */

export const METADATA_PROGRAM_ID = "metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s";
export const TOKEN_PROGRAM_IDS = new Set([
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", // SPL Token
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", // Token-2022
]);
const INIT_MINT_TYPES = new Set(["initializeMint", "initializeMint2"]);

export const DEPLOYER_LIMITS = {
  /** Signatures per getSignaturesForAddress page (the RPC maximum). */
  pageSize: 1_000,
  /** Pages of history to walk back looking for the creation transaction. */
  maxPages: 3,
  /** How many of the deployer's most recent transactions to scan for other launches. */
  recentSignatures: 40,
  /** getTransaction calls in flight at once. */
  concurrency: 4,
} as const;

type SignatureInfo = { signature: string; err: unknown; blockTime?: number | null };
type ParsedInstruction = {
  programId?: string;
  parsed?: { type?: string; info?: { mint?: string } } | string;
};
type AccountKey = string | { pubkey: string };
export type ParsedTransaction = {
  blockTime?: number | null;
  meta?: { err?: unknown; innerInstructions?: { index: number; instructions: ParsedInstruction[] }[] | null } | null;
  transaction: { signatures?: string[]; message: { accountKeys: AccountKey[]; instructions: ParsedInstruction[] } };
};

export type Launch = { mint: string; signature: string; blockTime: number | null };
export type DeployerInfo = {
  deployer: string;
  creationSignature: string;
  creationTime: number | null;
  /** Other tokens this wallet created, newest first (the looked-up token excluded). */
  launches: Launch[];
  /** How many of the deployer's recent transactions were scanned. */
  scanned: number;
};

/** The token's Metaplex metadata account (PDA). */
export function metadataPda(mint: string): string {
  const program = new PublicKey(METADATA_PROGRAM_ID);
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("metadata"), program.toBuffer(), new PublicKey(mint).toBuffer()],
    program,
  );
  return pda.toBase58();
}

/**
 * The oldest successful transaction touching `address`, walking back at most `maxPages` pages.
 * `complete` is false when the history is longer than that, so the oldest one found may not be the first.
 */
async function oldestSuccessfulSignature(
  rpc: Rpc,
  address: string,
): Promise<{ signature: string | null; complete: boolean }> {
  let before: string | undefined;
  let oldest: string | null = null;
  for (let page = 0; page < DEPLOYER_LIMITS.maxPages; page++) {
    const sigs = await rpc<SignatureInfo[]>("getSignaturesForAddress", [
      address,
      { limit: DEPLOYER_LIMITS.pageSize, ...(before ? { before } : {}) },
    ]);
    for (const s of sigs ?? []) if (s.err == null) oldest = s.signature;
    if (!sigs || sigs.length < DEPLOYER_LIMITS.pageSize) return { signature: oldest, complete: true };
    before = sigs[sigs.length - 1].signature;
  }
  return { signature: oldest, complete: false };
}

function getTransaction(rpc: Rpc, signature: string) {
  return rpc<ParsedTransaction | null>("getTransaction", [
    signature,
    { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" },
  ]);
}

export function feePayer(tx: ParsedTransaction): string | null {
  const first = tx.transaction.message.accountKeys[0];
  if (!first) return null;
  return typeof first === "string" ? first : first.pubkey;
}

/** Mints created in a transaction: initializeMint/initializeMint2, top-level or inner, SPL Token or Token-2022. */
export function mintsCreated(tx: ParsedTransaction): string[] {
  const all = [
    ...tx.transaction.message.instructions,
    ...(tx.meta?.innerInstructions ?? []).flatMap((i) => i.instructions),
  ];
  const mints: string[] = [];
  for (const ix of all) {
    if (!ix.programId || !TOKEN_PROGRAM_IDS.has(ix.programId)) continue;
    if (!ix.parsed || typeof ix.parsed === "string") continue;
    const mint = ix.parsed.info?.mint;
    if (ix.parsed.type && INIT_MINT_TYPES.has(ix.parsed.type) && mint && !mints.includes(mint)) mints.push(mint);
  }
  return mints;
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

/**
 * Finds the wallet that created `mint` and the other tokens it launched.
 * Returns null when the creator can't be determined; RPC failures throw (so callers don't cache them).
 */
export async function findDeployer(rpc: Rpc, mint: string): Promise<DeployerInfo | null> {
  // 1. Creation transaction: the oldest successful one on the metadata account (created together with
  //    the mint by launchpads like pump.fun), else on the mint itself. If the history is longer than
  //    we're willing to page through, give up rather than blame a random later wallet.
  let creation = await oldestSuccessfulSignature(rpc, metadataPda(mint));
  if (!creation.signature || !creation.complete) creation = await oldestSuccessfulSignature(rpc, mint);
  if (!creation.signature || !creation.complete) return null;

  // 2. The deployer is whoever paid for that transaction.
  const tx = await getTransaction(rpc, creation.signature);
  const deployer = tx ? feePayer(tx) : null;
  if (!tx || !deployer) return null;

  // 3. Other launches among the deployer's most recent successful transactions that it paid for.
  const recent = (
    (await rpc<SignatureInfo[]>("getSignaturesForAddress", [deployer, { limit: DEPLOYER_LIMITS.recentSignatures }])) ?? []
  ).filter((s) => s.err == null);
  const txs = await mapLimit(recent, DEPLOYER_LIMITS.concurrency, (s) => getTransaction(rpc, s.signature));

  const launches: Launch[] = [];
  const seen = new Set([mint]);
  txs.forEach((t, i) => {
    if (!t || t.meta?.err != null || feePayer(t) !== deployer) return;
    for (const m of mintsCreated(t)) {
      if (seen.has(m)) continue;
      seen.add(m);
      launches.push({ mint: m, signature: recent[i].signature, blockTime: t.blockTime ?? recent[i].blockTime ?? null });
    }
  });

  return {
    deployer,
    creationSignature: creation.signature,
    creationTime: tx.blockTime ?? null,
    launches,
    scanned: recent.length,
  };
}
