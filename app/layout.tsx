import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Inter } from "next/font/google";
import Link from "next/link";
import { SearchForm } from "@/components/SearchForm";
import { siteUrl } from "@/lib/site";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const metadata: Metadata = {
  title: "Rug Autopsy",
  description: "How Solana tokens die, told by the data.",
  metadataBase: new URL(siteUrl()),
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // suppressHydrationWarning: browser extensions (wallets, Grammarly, password managers) add
    // attributes to <html>/<body> before React loads, which triggers a harmless mismatch warning.
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <body className="min-h-screen font-sans antialiased" suppressHydrationWarning>
        <header className="border-b border-border bg-surface">
          <div className="mx-auto flex max-w-6xl items-center gap-6 px-4 py-3 sm:px-6">
            <Link href="/" className="flex shrink-0 items-center gap-2">
              <span className="grid h-7 w-7 place-items-center rounded-full bg-down text-[10px] font-bold text-white">
                RIP
              </span>
              <span className="font-bold tracking-tight">Rug Autopsy</span>
            </Link>
            <nav className="flex items-center gap-4 text-sm font-semibold text-muted">
              <Link href="/" className="hover:text-fg">
                Graveyard
              </Link>
              <Link href="/insights" className="hover:text-fg">
                Insights
              </Link>
            </nav>
            <div className="ml-auto hidden w-full max-w-md md:block">
              <SearchForm size="sm" />
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-4 pb-20 sm:px-6">{children}</main>
        <footer className="border-t border-border bg-surface-2">
          <div className="mx-auto flex max-w-6xl flex-col gap-1 px-4 py-6 text-xs text-muted sm:flex-row sm:justify-between sm:px-6">
            {/* CoinGecko attribution is required wherever its data is shown. */}
            <span>
              Data by{" "}
              <a href="https://www.coingecko.com/en/api" className="font-medium text-fg underline" target="_blank" rel="noreferrer">
                CoinGecko
              </a>
            </span>
            <span>Verdicts are rule-based and not financial advice.</span>
          </div>
        </footer>
      </body>
    </html>
  );
}
