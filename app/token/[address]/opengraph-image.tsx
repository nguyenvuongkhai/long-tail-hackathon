import { ImageResponse } from "next/og";
import { CAUSES } from "@/lib/autopsy";
import { buildAutopsy } from "@/lib/report";
import { isSolanaAddress } from "@/lib/solana";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Rug Autopsy verdict";

// The share card shown when an autopsy link is posted on X or Telegram.
export default async function Image({
  params,
}: {
  params: { address: string } | Promise<{ address: string }>;
}) {
  const { address } = await Promise.resolve(params);
  const report = isSolanaAddress(address) ? await buildAutopsy(address).catch(() => null) : null;
  const headline = report?.verdict.headline ?? "Rug Autopsy";
  const dead = report ? CAUSES[report.verdict.cause].dead : false;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 64,
          background: "#0c0a09",
          color: "#f5f5f4",
        }}
      >
        <div style={{ display: "flex", fontSize: 32, color: "#a8a29e" }}>RUG AUTOPSY</div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: 56 }}>
            {report ? `${report.name} ($${report.symbol})` : "How did this token die?"}
          </div>
          <div style={{ display: "flex", fontSize: 96, fontWeight: 700, color: dead ? "#f87171" : "#4ade80" }}>
            {headline}
          </div>
        </div>
        <div style={{ display: "flex", fontSize: 24, color: "#a8a29e" }}>Data by CoinGecko</div>
      </div>
    ),
    size,
  );
}
