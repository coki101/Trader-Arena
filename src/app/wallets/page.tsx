"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/components/providers/auth-provider";

type WatchedWallet = {
  created_at: string;
  tracked_wallet?: {
    id: string;
    address: string;
    display_label: string | null;
    sync_status: string;
    last_synced_at: string | null;
    history_complete: boolean;
  } | null;
};

export default function WalletsPage() {
  const { session, user, loading } = useAuth();
  const [wallets, setWallets] = useState<WatchedWallet[]>([]);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(true);

  useEffect(() => {
    if (loading) return;
    if (!session?.access_token) {
      setPending(false);
      setError("Verify a Solana wallet to view your watchlist.");
      return;
    }
    const controller = new AbortController();
    fetch("/api/wallets", {
      headers: { authorization: `Bearer ${session.access_token}` },
      signal: controller.signal,
    })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Could not load watchlist.");
        setWallets(result.wallets ?? []);
      })
      .catch((reason) => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not load watchlist.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setPending(false);
      });
    return () => controller.abort();
  }, [session?.access_token, loading]);

  return (
    <>
      <div className="eyebrow">Personal tracking</div>
      <h1>Wallet watchlist</h1>
      <p className="lead">Wallets you follow and their indexing state. Public chain activity is indexed without ever requesting transaction authority.</p>
      <section className="panel" style={{ marginTop: 28 }}>
        <div className="panel-head"><div><h2>Your tracked wallets</h2><div className="panel-subtitle">{user ? "Synced from your authenticated account." : "Wallet authentication required."}</div></div><a className="button button-quiet" href="/">Add wallet</a></div>
        {pending ? <div className="empty">Loading watchlist…</div> : error ? <div className="empty">{error}</div> : wallets.length === 0 ? <div className="empty">Your watchlist is empty. Add a public wallet from the overview.</div> : (
          <div className="table-wrap"><table><thead><tr><th>Wallet</th><th>Status</th><th>History</th><th>Last sync</th></tr></thead><tbody>
            {wallets.map((item) => item.tracked_wallet ? <tr key={item.tracked_wallet.id}>
              <td><Link className="wallet-cell" href={`/traders/${item.tracked_wallet.address}`}>{item.tracked_wallet.display_label || item.tracked_wallet.address.slice(0, 5) + "…" + item.tracked_wallet.address.slice(-5)}</Link></td>
              <td><span className="status-dot" />{item.tracked_wallet.sync_status}</td>
              <td>{item.tracked_wallet.history_complete ? "Complete" : "Partial / pending"}</td>
              <td className="muted">{item.tracked_wallet.last_synced_at ? new Date(item.tracked_wallet.last_synced_at).toLocaleString() : "Not synced yet"}</td>
            </tr> : null)}
          </tbody></table></div>
        )}
      </section>
    </>
  );
}
