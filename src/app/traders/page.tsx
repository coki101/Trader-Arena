"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";

type TraderRow = {
  wallet_id: string;
  realized_pnl_usd: string | number | null;
  closed_trades: number;
  win_rate: string | number | null;
  max_drawdown_pct: string | number | null;
  coverage_ratio: string | number | null;
  reputation_score: number | null;
  confidence_score: string | number | null;
  history_complete: boolean;
  updated_at: string;
  tracked_wallet?: { address: string; display_label: string | null } | null;
};

const money = (value: string | number | null) => {
  const n = Number(value);
  return Number.isFinite(n) ? n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }) : "—";
};
const percent = (value: string | number | null) => {
  const n = Number(value);
  return Number.isFinite(n) ? `${(n * 100).toFixed(1)}%` : "—";
};

export default function TradersPage() {
  const [rows, setRows] = useState<TraderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [onlyQualified, setOnlyQualified] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/traders", { signal: controller.signal })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Trader directory unavailable.");
        setRows(payload.traders ?? []);
      })
      .catch((reason) => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Trader directory unavailable.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return rows.filter((row) => {
      const address = row.tracked_wallet?.address ?? "";
      const label = row.tracked_wallet?.display_label ?? "";
      const qualifies = row.history_complete && row.reputation_score !== null &&
        Number(row.coverage_ratio) >= 0.9 && row.closed_trades >= 20;
      return (!onlyQualified || qualifies) &&
        (!term || address.toLowerCase().includes(term) || label.toLowerCase().includes(term));
    }).sort((a, b) => (b.reputation_score ?? -1) - (a.reputation_score ?? -1));
  }, [rows, query, onlyQualified]);

  return (
    <>
      <div className="eyebrow">Trader discovery / public wallet intelligence</div>
      <h1>Discover traders</h1>
      <p className="lead">Search tracked public wallets and inspect their verified activity. A directory entry is not automatically a reputation endorsement.</p>

      <section className="panel" style={{ marginTop: 28 }}>
        <div className="panel-head">
          <div>
            <h2>Tracked wallets</h2>
            <div className="panel-subtitle">Latest 50 wallet profiles with indexed activity.</div>
          </div>
          <span className="call-status">{filtered.length} RESULTS</span>
        </div>
        <div className="directory-controls">
          <input className="input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search wallet address or label" aria-label="Search wallets" />
          <label className="directory-filter"><input type="checkbox" checked={onlyQualified} onChange={(event) => setOnlyQualified(event.target.checked)} /> Qualified reputation only</label>
        </div>
        {loading ? <div className="empty">Loading public wallet profiles…</div> : error ? <div className="empty">{error}</div> : filtered.length === 0 ? <div className="empty">No wallets match this search. Track a public Solana wallet from the overview to start indexing.</div> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Trader / wallet</th><th className="numeric">Reputation</th><th className="numeric">Realized PnL</th><th className="numeric">Win rate</th><th className="numeric">Closed trades</th><th className="numeric">Coverage</th><th>Status</th></tr></thead>
              <tbody>
                {filtered.map((row) => {
                  const address = row.tracked_wallet?.address ?? "";
                  const qualified = row.history_complete && row.reputation_score !== null && Number(row.coverage_ratio) >= .9 && row.closed_trades >= 20;
                  return <tr key={row.wallet_id}>
                    <td>{address ? <Link className="wallet-cell" href={`/traders/${address}`}>{row.tracked_wallet?.display_label || `${address.slice(0, 5)}…${address.slice(-5)}`}</Link> : <span className="muted">Unknown wallet</span>}</td>
                    <td className="numeric">{row.reputation_score ?? "—"}</td>
                    <td className={`numeric ${Number(row.realized_pnl_usd) >= 0 ? "positive" : "negative"}`}>{money(row.realized_pnl_usd)}</td>
                    <td className="numeric">{percent(row.win_rate)}</td>
                    <td className="numeric">{row.closed_trades}</td>
                    <td className="numeric">{percent(row.coverage_ratio)}</td>
                    <td><span className={qualified ? "verified-label" : "muted small"}>{qualified ? "QUALIFIED" : "INCOMPLETE"}</span></td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <div className="form-help" style={{ marginTop: 14 }}>Only the latest 50 metrics rows are returned by this MVP endpoint. Directory pagination and advanced filters are not yet implemented.</div>
    </>
  );
}
