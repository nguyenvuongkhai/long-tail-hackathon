import {
  createPostResponse,
  type ActionGetResponse,
  type ActionPostRequest,
  type ActionPostResponse,
} from "@solana/actions";
import { Connection, PublicKey, Transaction, TransactionInstruction, clusterApiUrl } from "@solana/web3.js";
import { ACTION_HEADERS } from "@/lib/actions";
import { CAUSES } from "@/lib/autopsy";
import { buildAutopsy } from "@/lib/report";
import { isSolanaAddress } from "@/lib/solana";

/**
 * Solana Action (Blink).
 *   GET  /api/actions/autopsy               → form asking for a token address
 *   GET  /api/actions/autopsy?address=…     → that token's verdict, with a "sign" button
 *   POST /api/actions/autopsy?address=…     → memo transaction recording the verdict on-chain
 * The memo costs the user only the network fee; no funds move.
 */

const MEMO_PROGRAM_ID = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");

function fail(message: string, status: number) {
  return Response.json({ message }, { status, headers: ACTION_HEADERS });
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const address = url.searchParams.get("address")?.trim() ?? "";

  if (address && isSolanaAddress(address)) {
    const report = await buildAutopsy(address).catch(() => null);
    if (report) {
      const dead = CAUSES[report.verdict.cause].dead;
      const body: ActionGetResponse = {
        type: "action",
        icon: `${url.origin}/token/${address}/opengraph-image`,
        title: `${report.name} ($${report.symbol}): ${report.verdict.headline}`,
        description: `${report.verdict.summary} Full autopsy: ${url.origin}/token/${address}`,
        // Live tokens get no certificate: the Blink shows the verdict with a disabled button.
        label: dead ? "Sign the death certificate" : "Still alive: nothing to certify",
        ...(dead
          ? {
              links: {
                actions: [
                  {
                    type: "transaction" as const,
                    label: "Sign the death certificate",
                    href: `/api/actions/autopsy?address=${address}`,
                  },
                ],
              },
            }
          : { disabled: true }),
      };
      return Response.json(body, { headers: ACTION_HEADERS });
    }
  }

  const body: ActionGetResponse = {
    type: "action",
    icon: `${url.origin}/blink-icon`,
    title: "Rug Autopsy",
    description:
      "Paste a Solana token address to get its cause of death from CoinGecko data, then record the verdict on-chain.",
    label: "Run autopsy",
    links: {
      actions: [
        {
          type: "transaction",
          label: "Run autopsy",
          href: "/api/actions/autopsy?address={address}",
          parameters: [{ name: "address", label: "Solana token address", required: true }],
        },
      ],
    },
  };
  return Response.json(body, { headers: ACTION_HEADERS });
}

export const OPTIONS = GET;

export async function POST(req: Request) {
  try {
    const url = new URL(req.url);
    const address = url.searchParams.get("address")?.trim() ?? "";
    if (!isSolanaAddress(address)) return fail("That isn't a valid Solana token address.", 400);

    const { account } = (await req.json()) as ActionPostRequest;
    let payer: PublicKey;
    try {
      payer = new PublicKey(account);
    } catch {
      return fail("Invalid wallet account.", 400);
    }

    const report = await buildAutopsy(address);
    if (!report) return fail("CoinGecko has no Solana token at that address.", 404);
    if (!CAUSES[report.verdict.cause].dead) {
      return fail(`${report.name} is ${report.verdict.headline.toLowerCase()}, so there's no death certificate to sign.`, 400);
    }

    const memo = `Rug Autopsy | $${report.symbol} ${address} | ${report.verdict.headline}`;
    const tx = new Transaction().add(
      new TransactionInstruction({
        programId: MEMO_PROGRAM_ID,
        keys: [{ pubkey: payer, isSigner: true, isWritable: false }],
        data: Buffer.from(memo, "utf8"),
      }),
    );
    const connection = new Connection(process.env.SOLANA_RPC_URL || clusterApiUrl("mainnet-beta"), "confirmed");
    tx.feePayer = payer;
    tx.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;

    const payload: ActionPostResponse = await createPostResponse({
      fields: {
        type: "transaction",
        transaction: tx,
        message: `${report.verdict.headline}. Full autopsy: ${url.origin}/token/${address}`,
      },
    });
    return Response.json(payload, { headers: ACTION_HEADERS });
  } catch (err) {
    console.error("Blink POST failed", err);
    return fail("The autopsy failed. Try again in a minute.", 500);
  }
}
