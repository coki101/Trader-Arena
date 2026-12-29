"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@/components/providers/auth-provider";
import { LeaderboardTable, type LeaderboardEntry } from "@/components/dashboard/leaderboard-table";

type Health = {
  providers?: {
    supabasePublic: boolean;
    supabaseAdmin: boolean;
    helius: boolean;
    birdeyeHistoricalPrices: boolean;
  };
};

export default function HomePage() {
  const { user, session, loading: authLoading } = useAuth();
  const [leaders, setLeaders] = useState<LeaderboardEntry[]>([]);
  const [leaderLoading, setLeaderLoading] = useState(true);
  const [leaderError, setLeaderError] = useState("");
  const [health, setHealth] = useState<Health | null>(null);
  const [address, setAddress] = useState("");
  const [label, setLabel] = useState("");
  const [tracking, setTracking] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/leaderboard", { signal: controller.signal })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Leaderboard unavailable.");
        setLeaders(payload.traders ?? []);
      })
      .catch((error) => {
        if (!controller.signal.aborted) setLeaderError(error instanceof Error ? error.message : "Leaderboard unavailable.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLeaderLoading(false);
      });
    fetch("/api/health", { signal: controller.signal })
      .then((response) => response.json())
      .then(setHealth)
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  async function handleTrack(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session?.access_token) {
      setMessage("Connect and verify a Solana wallet first.");
      return;
    }
    setTracking(true);
    setMessage("");
    try {
      const response = await fetch("/api/wallets/track", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ address: address.trim(), label: label.trim() || undefined }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Could not add wallet.");
      setMessage(payload.message || "Wallet added to your watchlist.");
      setAddress("");
      setLabel("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not add wallet.");
    } finally {
      setTracking(false);
    }
  }

  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <div className="eyebrow">Solana trader intelligence / 001</div>
          <h1>Performance has to be <span className="positive">proven.</span></h1>
          <p className="lead">
            Discover wallets with auditable trading history. Compare realized results, risk and consistency — not screenshots or self-reported wins.
          </p>
        </div>
        <div className="hero-aside">
          <div><span className="status-dot" /> ON-CHAIN DATA</div>
          <div>NON-CUSTODIAL · READ ONLY</div>
          <div>REPUTATION MODEL v2026-12-29-v1</div>
        </div>
      </section>

      <section className="stats-grid">
        <article className="stat-card">
          <div className="stat-label">Qualified results</div>
          <div className="stat-value">{leaderLoading ? "…" : leaders.length}</div>
          <div className="stat-foot">Up to 50 top-ranked wallets returned by API</div>
        </article>
        <article className="stat-card">
          <div className="stat-label">Minimum sample</div>
          <div className="stat-value">20</div>
          <div className="stat-foot">Fully matched, priced closed trades</div>
        </article>
        <article className="stat-card">
          <div className="stat-label">Minimum coverage</div>
          <div className="stat-value">90%</div>
          <div className="stat-foot">Historical trade pricing and basis</div>
        </article>
        <article className="stat-card">
          <div className="stat-label">Data providers</div>
          <div className="stat-value">{health?.providers?.helius ? "KEY SET" : "MISSING"}</div>
          <div className="stat-foot">Helius key presence, not live connectivity</div>
        </article>
      </section>

      <section className="content-grid">
        <article className="panel">
          <div className="panel-head">
            <div>
              <h2>Verified leaderboard</h2>
              <div className="panel-subtitle">Ranked only after a complete history pass and reputation qualification.</div>
            </div>
            <a className="button button-quiet" href="/leaderboard">Full ranking ↗</a>
          </div>
          {leaderError ? <div className="empty">Data unavailable: {leaderError}</div> : <LeaderboardTable entries={leaders.slice(0, 8)} loading={leaderLoading} />}
          <div className="coverage-note">
            PnL is FIFO-based. Transfers, unpriced quotes and unknown acquisition basis are not treated as profitable trades. A missing provider key can keep a wallet unranked.
          </div>
        </article>

        <aside className="panel">
          <div className="panel-head">
            <div>
              <h2>Track a wallet</h2>
              <div className="panel-subtitle">Add any public Solana address to your watchlist.</div>
            </div>
          </div>
          <form onSubmit={handleTrack}>
            <label className="stat-label" htmlFor="wallet-address">Wallet address</label>
            <input id="wallet-address" className="input" placeholder="Base58 Solana address" value={address} onChange={(event) => setAddress(event.target.value)} minLength={32} maxLength={44} required />
            <label className="stat-label" htmlFor="wallet-label" style={{ display: "block", marginTop: 14 }}>Label (optional)</label>
            <input id="wallet-label" className="input" placeholder="e.g. Momentum trader" value={label} onChange={(event) => setLabel(event.target.value)} maxLength={48} />
            <div className="form-row">
              <button className="button button-primary" type="submit" disabled={tracking || authLoading || !user}>
                {tracking ? "Queueing…" : "Track wallet"}
              </button>
              {!user ? <span className="muted small">Verify wallet in the header to track.</span> : null}
            </div>
            {message ? <div className="inline-message" role="status">{message}</div> : null}
          </form>
          <div className="form-help">
            Tracking adds a public address, not wallet control. Trader Arena cannot sign transactions or move funds.
          </div>
        </aside>
      </section>
      <section className="section-title">
        <h2>How scores are earned</h2>
        <span>Model details in /docs/reputation-engine.md</span>
      </section>
      <section className="stats-grid">
        <article className="stat-card"><div className="stat-label">Performance</div><div className="stat-value">35%</div><div className="stat-foot">Realized return on matched cost</div></article>
        <article className="stat-card"><div className="stat-label">Profit factor</div><div className="stat-value">25%</div><div className="stat-foot">Gross wins against gross losses</div></article>
        <article className="stat-card"><div className="stat-label">Consistency</div><div className="stat-value">20%</div><div className="stat-foot">Win rate on qualified exits</div></article>
        <article className="stat-card"><div className="stat-label">Risk</div><div className="stat-value">20%</div><div className="stat-foot">Historical realized drawdown</div></article>
      </section>
    </>
  );
}
