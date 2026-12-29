"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";

type WalletPayload = {
  wallet: {
    address: string;
    display_label: string | null;
    sync_status: string;
    last_synced_at: string | null;
    history_complete: boolean;
    indexed_transactions: number;
    last_error: string | null;
  };
  metrics: {
    realized_pnl_usd: number | string;
    closed_trades: number;
    win_rate: number | string | null;
    max_drawdown_pct: number | string | null;
    coverage_ratio: number | string;
    reputation_score: number | null;
    confidence_score: number | string | null;
    score_reason: string | null;
    history_complete: boolean;
  } | null;
  positions: Array<{ mint: string; quantity: number | string; known_cost_basis_usd: number | string; unknown_basis_quantity: number | string }>;
  activity: Array<{ signature: string; kind: string; mint: string; token_amount: number | string; quote_asset: string | null; quote_amount: number | string | null; quote_value_usd: number | string | null; block_time: string }>;
};

export default function TraderProfilePage() {
  const params = useParams<{ address: string }>();
  const address = params.address;
  const [data, setData] = useState<WalletPayload | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/wallets/${encodeURIComponent(address)}`, { signal: controller.signal })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Trader profile unavailable.");
        setData(result);
      })
      .catch((reason) => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Trader profile unavailable.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [address]);

  if (loading) return <div className="empty">Loading wallet intelligence…</div>;
  if (error || !data) return <div className="empty">{error || "No profile data."}</div>;

  const metrics = data.metrics;
  const usd = (value: number | string | null | undefined) => {
    const number = Number(value);
    return Number.isFinite(number) ? number.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }) : "—";
  };

  return (
    <>
      <div className="eyebrow">Public wallet profile</div>
      <h1>{data.wallet.display_label || "On-chain trader"}</h1>
      <div className="wallet-cell muted">{data.wallet.address}</div>
      <div className="profile-grid">
        <article className="stat-card"><div className="stat-label">Reputation score</div><div className="stat-value">{metrics?.reputation_score ?? "—"}</div><div className="stat-foot">{metrics?.score_reason || "Requires a qualified sample and complete data."}</div></article>
        <article className="stat-card"><div className="stat-label">Realized PnL</div><div className="stat-value">{usd(metrics?.realized_pnl_usd)}</div><div className="stat-foot">{metrics?.closed_trades ?? 0} priced matched exits</div></article>
        <article className="stat-card"><div className="stat-label">Win rate</div><div className="stat-value">{metrics?.win_rate == null ? "—" : (Number(metrics.win_rate) * 100).toFixed(1) + "%"}</div><div className="stat-foot">Only known-basis matched exits</div></article>
      </div>

      <section className="panel">
        <div className="panel-head"><div><h2>Data quality</h2><div className="panel-subtitle">Coverage is a prerequisite for public reputation.</div></div><span className="verified-label">{data.wallet.history_complete && metrics?.history_complete ? "INDEX + ACCOUNTING COMPLETE" : "INDEX / ACCOUNTING INCOMPLETE"}</span></div>
        <div className="detail-row"><span className="muted">Index status</span><strong>{data.wallet.sync_status}</strong></div>
        <div className="detail-row"><span className="muted">Indexed transactions</span><strong>{data.wallet.indexed_transactions}</strong></div>
        <div className="detail-row"><span className="muted">Accounting coverage</span><strong>{metrics?.coverage_ratio == null ? "—" : (Number(metrics.coverage_ratio) * 100).toFixed(1) + "%"}</strong></div>
        <div className="detail-row"><span className="muted">Accounting replay</span><strong>{metrics?.history_complete ? "Complete" : "Incomplete / capped"}</strong></div>
        <div className="detail-row"><span className="muted">Max realized drawdown</span><strong>{metrics?.max_drawdown_pct == null ? "—" : (Number(metrics.max_drawdown_pct) * 100).toFixed(1) + "%"}</strong></div>
        {data.wallet.last_error ? <div className="inline-message">{data.wallet.last_error}</div> : null}
      </section>

      <section className="section-title"><h2>Open positions</h2><span>Unrealized mark-to-market not yet enabled</span></section>
      <section className="panel">
        {!data.positions.length ? <div className="empty">No open positions were computed from the indexed trade history.</div> : <div className="table-wrap"><table><thead><tr><th>Token mint</th><th className="numeric">Quantity</th><th className="numeric">Known cost basis</th><th className="numeric">Unknown basis qty</th></tr></thead><tbody>
          {data.positions.map((position) => <tr key={position.mint}><td className="wallet-cell">{position.mint}</td><td className="numeric">{Number(position.quantity).toLocaleString("en-US", { maximumFractionDigits: 4 })}</td><td className="numeric">{usd(position.known_cost_basis_usd)}</td><td className="numeric">{Number(position.unknown_basis_quantity).toLocaleString("en-US", { maximumFractionDigits: 4 })}</td></tr>)}
        </tbody></table></div>}
      </section>

      <section className="section-title"><h2>Recent normalized activity</h2><span>Transfers are visible but excluded from PnL</span></section>
      <section className="panel">
        {!data.activity.length ? <div className="empty">No normalized activity yet.</div> : <div className="table-wrap"><table><thead><tr><th>Time</th><th>Type</th><th>Mint</th><th className="numeric">Token amount</th><th className="numeric">Quote USD</th></tr></thead><tbody>
          {data.activity.map((trade) => <tr key={trade.signature}><td>{new Date(trade.block_time).toLocaleString()}</td><td>{trade.kind}</td><td className="wallet-cell">{trade.mint.slice(0, 5)}…{trade.mint.slice(-5)}</td><td className="numeric">{Number(trade.token_amount).toLocaleString("en-US", { maximumFractionDigits: 4 })}</td><td className="numeric">{usd(trade.quote_value_usd)}</td></tr>)}
        </tbody></table></div>}
      </section>
    </>
  );
}
