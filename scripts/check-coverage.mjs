// Day-1 check: does CoinGecko still have data for tokens that already died?
// Usage: npm run check:coverage -- <token address> [<token address> ...]
// Needs .env.local with COINGECKO_API_KEY (and COINGECKO_PLAN=pro or demo).

const plan = process.env.COINGECKO_PLAN === "demo" ? "demo" : "pro";
const base = plan === "pro" ? "https://pro-api.coingecko.com/api/v3" : "https://api.coingecko.com/api/v3";
const header = plan === "pro" ? "x-cg-pro-api-key" : "x-cg-demo-api-key";
const key = process.env.COINGECKO_API_KEY;

const addresses = process.argv.slice(2);
if (!key) {
  console.error("COINGECKO_API_KEY is missing. Put it in .env.local.");
  process.exit(1);
}
if (addresses.length === 0) {
  console.error("Pass one or more Solana token addresses.");
  process.exit(1);
}

async function get(path) {
  const res = await fetch(base + path, { headers: { accept: "application/json", [header]: key } });
  if (!res.ok) return { status: res.status, body: null };
  return { status: res.status, body: await res.json() };
}

const day = (ts) => new Date(ts * 1000).toISOString().slice(0, 10);

for (const address of addresses) {
  console.log(`\n=== ${address}`);
  const token = await get(`/onchain/networks/solana/tokens/${address}`);
  if (!token.body) {
    console.log(`  token:   MISSING (HTTP ${token.status})`);
    continue;
  }
  const t = token.body.data.attributes;
  console.log(`  token:   ${t.name} ($${t.symbol})`);

  const info = await get(`/onchain/networks/solana/tokens/${address}/info`);
  const ia = info.body?.data?.attributes;
  console.log(
    info.body
      ? `  info:    top10=${ia?.holders?.distribution_percentage?.top_10 ?? "?"}% mint=${ia?.mint_authority ?? "?"} freeze=${ia?.freeze_authority ?? "?"}`
      : `  info:    MISSING (HTTP ${info.status})`,
  );

  // Same fallback order as lib/report.ts
  let pool = token.body.data.relationships?.top_pools?.data?.[0]?.id?.replace(/^solana_/, "") ?? null;
  let via = "top_pools";
  if (!pool && t.launchpad_details?.migrated_destination_pool_address) {
    pool = t.launchpad_details.migrated_destination_pool_address;
    via = "launchpad migration";
  }
  if (!pool) {
    const all = await get(`/onchain/networks/solana/tokens/${address}/pools`);
    pool = all.body?.data?.[0]?.attributes?.address ?? null;
    via = "token pools list";
  }
  if (!pool) {
    console.log("  pool:    NONE LISTED");
    continue;
  }
  console.log(`  found:   pool via ${via}`);
  const p = await get(`/onchain/networks/solana/pools/${pool}`);
  console.log(
    p.body
      ? `  pool:    ${p.body.data.attributes.name} liquidity=$${Number(p.body.data.attributes.reserve_in_usd ?? 0).toFixed(0)}`
      : `  pool:    MISSING (HTTP ${p.status})`,
  );

  const o = await get(`/onchain/networks/solana/pools/${pool}/ohlcv/day?limit=1000&currency=usd&token=${address}`);
  const list = o.body?.data?.attributes?.ohlcv_list ?? [];
  if (list.length === 0) console.log(`  history: NONE (HTTP ${o.status})`);
  else {
    const times = list.map((c) => c[0]).sort((a, b) => a - b);
    console.log(`  history: ${list.length} daily candles, ${day(times[0])} → ${day(times[times.length - 1])}`);
  }
}
