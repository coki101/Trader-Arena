import type { Metadata } from "next";
import "./globals.css";
import { AppProviders } from "@/components/providers/app-providers";
import { WalletConnect } from "@/components/wallet-connect";

export const metadata: Metadata = {
  title: "Trader Arena — On-chain trader intelligence",
  description: "Track Solana traders. Verify performance. Build public trading reputation.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <AppProviders>
          <div className="app-shell">
            <header className="topbar">
              <a className="brand" href="/">
                <span className="brand-mark">TA</span>
                <span>TRADER <strong>ARENA</strong></span>
              </a>
              <nav className="main-nav">
                <a href="/">Overview</a>
                <a href="/traders">Traders</a>
                <a href="/wallets">Watchlist</a>
                <a href="/profile">Profile</a>
                <a href="/settings">Settings</a>
                <a href="/leaderboard">Leaderboard</a>
                <a href="/calls">Calls</a>
                <a href="/battles">Battles</a>
              </nav>
              <WalletConnect />
            </header>
            <main>{children}</main>
            <footer className="footer">
              <span>TRADER ARENA</span>
              <span>On-chain performance · Verifiable data · No custody</span>
            </footer>
          </div>
        </AppProviders>
      </body>
    </html>
  );
}
