import { ImageResponse } from "next/og";

/** Square icon for the generic Blink card. */
export function GET() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: "#0c0a09",
          color: "#f5f5f4",
        }}
      >
        <div style={{ display: "flex", fontSize: 160, fontWeight: 700, color: "#f87171" }}>RIP</div>
        <div style={{ display: "flex", fontSize: 48, color: "#a8a29e" }}>Rug Autopsy</div>
      </div>
    ),
    { width: 600, height: 600 },
  );
}
