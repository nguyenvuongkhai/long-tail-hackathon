import Link from "next/link";

export default function TokenNotFound() {
  return (
    <div className="space-y-3 pt-6">
      <h1 className="text-2xl font-semibold">No body found</h1>
      <p className="text-muted">CoinGecko has no Solana token at that address, or the address isn&apos;t valid.</p>
      <Link href="/" className="text-sm underline">
        Try another address
      </Link>
    </div>
  );
}
