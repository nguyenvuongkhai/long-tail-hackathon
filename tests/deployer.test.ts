import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { PublicKey } from "@solana/web3.js";
import {
  bondingCurvePda,
  DEPLOYER_LIMITS,
  feePayer,
  findDeployer,
  metadataPda,
  mintsCreated,
  type ParsedTransaction,
  pumpFunCreator,
} from "../lib/deployer";
import { createRpc, RpcError, type Rpc } from "../lib/rpc";

// No network: every RPC call is answered from canned data.

const MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const SPL = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const T22 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const PUMP = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P";
// Real-format pubkeys, since the bonding curve stores the creator as raw bytes.
const CREATOR = "EHDeVRNMF15RDmv4huwKm7quXXaoqDtLXfyAihoe4Fjb";
const PUMP_MINT = "J8wTCpixaFM3qh9wiUxAySseh8w2dMqsBMXPQB1Hpump";

type Account = { owner: string; data: [string, string] };
/** A pump.fun BondingCurve account: discriminator, five u64s, `complete`, creator, then padding. */
function curve(creator: string | null, { owner = PUMP, length = 150 } = {}): Account {
  const data = Buffer.alloc(length);
  data[48] = 1; // complete
  if (creator) new PublicKey(creator).toBuffer().copy(data, 49);
  return { owner, data: [data.toString("base64"), "base64"] };
}

type Sig = { signature: string; err: unknown; blockTime?: number | null };
const ok = (signature: string, blockTime = 1_790_000_000): Sig => ({ signature, err: null, blockTime });
const failed = (signature: string): Sig => ({ signature, err: { InstructionError: [0, "Custom"] } });

const initMint = (programId: string, mint: string, type = "initializeMint2") => ({
  programId,
  parsed: { type, info: { mint } },
});

function tx(payer: string | { pubkey: string }, opts: { top?: object[]; inner?: object[]; blockTime?: number; err?: unknown } = {}): ParsedTransaction {
  return {
    blockTime: opts.blockTime ?? 1_790_000_000,
    meta: { err: opts.err ?? null, innerInstructions: opts.inner ? [{ index: 0, instructions: opts.inner as never }] : [] },
    transaction: { message: { accountKeys: [payer, "Other111"], instructions: (opts.top ?? []) as never } },
  };
}

/** A fake RPC: signatures per address, transactions per signature. Records every call. */
function fakeRpc(data: {
  sigs: Record<string, Sig[] | ((before?: string) => Sig[])>;
  txs: Record<string, ParsedTransaction | null>;
  accounts?: Record<string, Account>;
}) {
  const calls: { method: string; params: unknown[] }[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const rpc = (async (method: string, params: unknown[]) => {
    calls.push({ method, params });
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((r) => setTimeout(r, 1));
    inFlight--;
    if (method === "getSignaturesForAddress") {
      const [address, opts] = params as [string, { limit: number; before?: string }];
      const v = data.sigs[address] ?? [];
      const list = typeof v === "function" ? v(opts.before) : v;
      return list.slice(0, opts.limit);
    }
    if (method === "getTransaction") return data.txs[params[0] as string] ?? null;
    if (method === "getAccountInfo") return { context: { slot: 1 }, value: data.accounts?.[params[0] as string] ?? null };
    throw new Error(`unexpected ${method}`);
  }) as Rpc;
  return { rpc, calls, maxInFlight: () => maxInFlight };
}

describe("metadataPda", () => {
  it("derives a stable account that isn't the mint", () => {
    const pda = metadataPda(MINT);
    assert.equal(pda, metadataPda(MINT));
    assert.notEqual(pda, MINT);
    assert.match(pda, /^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
  });
});

describe("feePayer and mintsCreated", () => {
  it("reads the fee payer in parsed or plain form", () => {
    assert.equal(feePayer(tx({ pubkey: "Payer1" })), "Payer1");
    assert.equal(feePayer(tx("Payer2")), "Payer2");
  });

  it("finds initializeMint/initializeMint2 for SPL Token and Token-2022, top-level or inner", () => {
    const t = tx("P", {
      top: [initMint(SPL, "MintTop", "initializeMint"), { programId: PUMP, parsed: { type: "initializeMint", info: { mint: "NotAToken" } } }],
      inner: [
        initMint(T22, "MintInner"),
        { programId: SPL, parsed: { type: "transfer", info: {} } },
        { programId: SPL, parsed: "raw-string" },
        initMint(SPL, "MintTop"),
      ],
    });
    assert.deepEqual(mintsCreated(t), ["MintTop", "MintInner"]);
  });
});

describe("pumpFunCreator", () => {
  const pda = bondingCurvePda(PUMP_MINT);

  it("reads the creator from the bonding-curve account", async () => {
    const { rpc, calls } = fakeRpc({ sigs: {}, txs: {}, accounts: { [pda]: curve(CREATOR) } });
    assert.equal(await pumpFunCreator(rpc, PUMP_MINT), CREATOR);
    assert.deepEqual(calls, [{ method: "getAccountInfo", params: [pda, { encoding: "base64" }] }]);
  });

  it("is null when there's no curve, someone else owns it, it's too short or the creator is unset", async () => {
    const check = async (account?: Account) =>
      pumpFunCreator(fakeRpc({ sigs: {}, txs: {}, accounts: account ? { [pda]: account } : {} }).rpc, PUMP_MINT);
    assert.equal(await check(), null);
    assert.equal(await check(curve(CREATOR, { owner: SPL })), null);
    assert.equal(await check(curve(null, { length: 49 })), null);
    assert.equal(await check(curve(null)), null);
  });
});

describe("findDeployer", () => {
  it("uses pump.fun's recorded creator without walking the token's history", async () => {
    const { rpc, calls } = fakeRpc({
      sigs: { [CREATOR]: [ok("other", 300), ok("own", 200)] },
      txs: {
        other: tx(CREATOR, { inner: [initMint(T22, "MintA")], blockTime: 300 }),
        own: tx(CREATOR, { inner: [initMint(T22, PUMP_MINT)], blockTime: 200 }),
      },
      accounts: { [bondingCurvePda(PUMP_MINT)]: curve(CREATOR) },
    });
    const r = await findDeployer(rpc, PUMP_MINT);
    assert.ok(r);
    assert.equal(r.deployer, CREATOR);
    assert.equal(r.source, "pump.fun");
    assert.equal(r.creationSignature, "own", "its own creation is spotted among the recent transactions");
    assert.equal(r.creationTime, 200);
    assert.deepEqual(r.launches, [{ mint: "MintA", signature: "other", blockTime: 300 }]);
    const sigLookups = calls.filter((c) => c.method === "getSignaturesForAddress").map((c) => c.params[0]);
    assert.deepEqual(sigLookups, [CREATOR]);
  });

  it("leaves the creation unknown when it's older than the recent window", async () => {
    const { rpc } = fakeRpc({
      sigs: { [CREATOR]: [] },
      txs: {},
      accounts: { [bondingCurvePda(PUMP_MINT)]: curve(CREATOR) },
    });
    const r = await findDeployer(rpc, PUMP_MINT);
    assert.equal(r?.deployer, CREATOR);
    assert.equal(r?.creationSignature, null);
    assert.equal(r?.creationTime, null);
  });

  it("finds the creator via the metadata account and lists its other launches", async () => {
    const pda = metadataPda(MINT);
    const { rpc, calls, maxInFlight } = fakeRpc({
      sigs: {
        // newest first; the oldest *successful* one is the creation
        [pda]: [ok("update2"), ok("create"), failed("attempt")],
        Deployer1: [ok("l1", 300), failed("l2"), ok("l3", 200), ok("l4", 150), ok("create", 100)],
      },
      txs: {
        create: tx({ pubkey: "Deployer1" }, { inner: [initMint(SPL, MINT)], blockTime: 100 }),
        l1: tx({ pubkey: "Deployer1" }, { inner: [initMint(T22, "MintA")], blockTime: 300 }),
        l3: tx({ pubkey: "Deployer1" }, { top: [initMint(SPL, "MintB", "initializeMint")], blockTime: 200 }),
        // touched the deployer but someone else paid: not its launch
        l4: tx({ pubkey: "SomeoneElse" }, { inner: [initMint(SPL, "MintC")] }),
      },
    });

    const r = await findDeployer(rpc, MINT);
    assert.ok(r);
    assert.equal(r.deployer, "Deployer1");
    assert.equal(r.source, "creation-transaction");
    assert.equal(r.creationSignature, "create");
    assert.equal(r.creationTime, 100);
    assert.deepEqual(r.launches, [
      { mint: "MintA", signature: "l1", blockTime: 300 },
      { mint: "MintB", signature: "l3", blockTime: 200 },
    ]);
    assert.equal(r.scanned, 4, "failed signatures are skipped");
    assert.ok(!calls.some((c) => c.method === "getTransaction" && c.params[0] === "l2"));

    const deployerSigs = calls.find((c) => c.method === "getSignaturesForAddress" && c.params[0] === "Deployer1");
    assert.equal((deployerSigs?.params[1] as { limit: number }).limit, DEPLOYER_LIMITS.recentSignatures);
    const created = calls.find((c) => c.method === "getTransaction" && c.params[0] === "create");
    assert.deepEqual(created?.params[1], { encoding: "jsonParsed", maxSupportedTransactionVersion: 1, commitment: "confirmed" });
    assert.ok(maxInFlight() <= DEPLOYER_LIMITS.concurrency);
  });

  it("falls back to the mint's own history when there's no metadata account", async () => {
    const { rpc } = fakeRpc({
      sigs: { [MINT]: [ok("later"), ok("first")], Deployer2: [] },
      txs: { first: tx("Deployer2") },
    });
    const r = await findDeployer(rpc, MINT);
    assert.equal(r?.deployer, "Deployer2");
    assert.equal(r?.creationSignature, "first");
    assert.deepEqual(r?.launches, []);
  });

  it("pages back with `before` and gives up when the history is longer than 3 pages", async () => {
    const page = (prefix: string) =>
      Array.from({ length: DEPLOYER_LIMITS.pageSize }, (_, i) => ok(`${prefix}${i}`));
    const befores: (string | undefined)[] = [];
    const { rpc } = fakeRpc({
      sigs: {
        [MINT]: (before) => {
          befores.push(before);
          return page(`p${befores.length}-`);
        },
      },
      txs: {},
    });
    assert.equal(await findDeployer(rpc, MINT), null);
    assert.deepEqual(befores, [undefined, `p1-${DEPLOYER_LIMITS.pageSize - 1}`, `p2-${DEPLOYER_LIMITS.pageSize - 1}`]);
  });

  it("finds the creation on a later page when the history fits in 3 pages", async () => {
    const full = Array.from({ length: DEPLOYER_LIMITS.pageSize }, (_, i) => ok(`a${i}`));
    const { rpc } = fakeRpc({
      sigs: { [MINT]: (before) => (before ? [ok("b0"), ok("genesis")] : full), Deployer3: [] },
      txs: { genesis: tx("Deployer3") },
    });
    assert.equal((await findDeployer(rpc, MINT))?.creationSignature, "genesis");
  });

  it("is null when no successful transaction or no transaction data exists", async () => {
    assert.equal(await findDeployer(fakeRpc({ sigs: { [MINT]: [failed("x")] }, txs: {} }).rpc, MINT), null);
    assert.equal(await findDeployer(fakeRpc({ sigs: { [MINT]: [ok("gone")] }, txs: { gone: null } }).rpc, MINT), null);
  });

  it("lets RPC errors through so they aren't cached as 'no deployer'", async () => {
    const rpc = (async () => {
      throw new RpcError("Solana RPC returned 503", 503);
    }) as Rpc;
    await assert.rejects(findDeployer(rpc, MINT), RpcError);
  });
});

describe("createRpc", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  function respond(...responses: { status: number; body?: unknown }[]) {
    const bodies: unknown[] = [];
    globalThis.fetch = (async (_url: string | URL, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      const r = responses.shift()!;
      return new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status });
    }) as typeof fetch;
    return bodies;
  }

  it("sends a JSON-RPC request and returns the result", async () => {
    const bodies = respond({ status: 200, body: { jsonrpc: "2.0", id: 1, result: 42 } });
    const rpc = createRpc("http://rpc.test", { retryDelayMs: 0 });
    assert.equal(await rpc<number>("getSlot", []), 42);
    assert.deepEqual(bodies[0], { jsonrpc: "2.0", id: 1, method: "getSlot", params: [] });
  });

  it("retries on 429", async () => {
    respond({ status: 429 }, { status: 429 }, { status: 200, body: { result: "ok" } });
    assert.equal(await createRpc("http://rpc.test", { retryDelayMs: 0 })<string>("getHealth", []), "ok");
  });

  it("throws on HTTP and JSON-RPC errors", async () => {
    respond({ status: 500 });
    await assert.rejects(createRpc("http://rpc.test", { retryDelayMs: 0 })("getSlot", []), /returned 500/);
    respond({ status: 200, body: { error: { code: -32602, message: "Invalid param" } } });
    await assert.rejects(createRpc("http://rpc.test", { retryDelayMs: 0 })("getSlot", []), /Invalid param/);
    respond({ status: 429 }, { status: 429 });
    await assert.rejects(createRpc("http://rpc.test", { retries: 1, retryDelayMs: 0 })("getSlot", []), /returned 429/);
  });
});
