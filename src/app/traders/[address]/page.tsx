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
    realized_cost_basis_usd: number | string;
    closed_trades: number;
    eligible_trades: number;
    fully_priced_trades: number;
    profit_factor: number | string | null;
    reputation_score: number | null;
    confidence_score: number | string | null;
    score_version: string | null;
    score_reason: string | null;
    wins: number;
    win_rate: number | string | null;
    max_drawdown_pct: number | string | null;
    coverage_ratio: number | string;
    history_complete: boolean;
    unsupported_swaps_count: number;
  } | null;
  positions: Array<{
    mint: string;
    quantity: number | string;
    known_cost_basis_usd: number | string;
    unknown_basis_quantity: number | string;
    current_price_usd: number | string | null;
    current_price_source: string | null;
    current_price_observed_at: string | null;
    price_is_stale: boolean;
    unrealized_pnl_usd: number | string | null;
  }>;
  activity: Array<{ signature: string; leg_index: number; kind: string; mint: string; token_amount: number | string; quote_asset: string | null; quote_amount: number | string | null; quote_value_usd: number | string | null; block_time: string }>;
  realizedMatches: Array<{
    mint: string;
    buy_signature: string;
    buy_leg_index: number;
    sell_signature: string;
    sell_leg_index: number;
    quantity: number | string;
    entry_unit_cost_usd: number | string;
    cost_basis_usd: number | string;
    gross_proceeds_usd: number | string;
    exit_fee_usd: number | string;
    net_proceeds_usd: number | string;
    realized_pnl_usd: number | string;
    acquired_at: string;
    closed_at: string;
    holding_seconds: number;
    sale_fully_matched: boolean;
    sale_basis_fully_known: boolean;
    accounting_version: string;
  }>;
  portfolio: {
    captured_at: string;
    total_value_usd: number | string | null;
    realized_pnl_usd: number | string | null;
    unrealized_pnl_usd: number | string | null;
    known_cost_basis_usd: number | string;
    unknown_basis_quantity: number | string;
    unpriced_position_count: number;
    valuation_status: string;
    is_stale: boolean;
  } | null;
  performanceHistory: Array<{ captured_at: string; realized_pnl_usd: number | string | null; total_value_usd: number | string | null }>;
  tokenMetadata: Array<{ mint: string; symbol: string | null; name: string | null; logo_uri: string | null }>;
  reconciliation: { status: string; warnings: string[]; created_at: string; accounting_version: string; event_count: number } | null;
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
    if (value === null || value === undefined) return "—";
    const number = Number(value);
    return Number.isFinite(number) ? number.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 }) : "—";
  };
  const number = (value: number | string | null | undefined) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed.toLocaleString("en-US", { maximumFractionDigits: 6 }) : "—";
  };
  const metadataByMint = new Map(data.tokenMetadata.map((item) => [item.mint, item]));
  const history = data.performanceHistory;
  const values = history.map((point) => Number(point.realized_pnl_usd)).filter(Number.isFinite);
  const min = values.length ? Math.min(...values) : 0;
  const max = values.length ? Math.max(...values) : 0;
  const span = Math.max(1, max - min);
  const points = values.map((value, index) => `${history.length <= 1 ? 0 : (index / (history.length - 1)) * 600},${120 - ((value - min) / span) * 110}`).join(" ");

  return (
    <>
      <div className="eyebrow">Public wallet profile</div>
      <h1>{data.wallet.display_label || "On-chain trader"}</h1>
      <div className="wallet-cell muted">{data.wallet.address}</div>
      <div className="profile-grid">
        <article className="stat-card"><div className="stat-label">Portfolio value {data.portfolio?.valuation_status === "partial" ? "(partial)" : ""}</div><div className="stat-value">{usd(data.portfolio?.total_value_usd)}</div><div className="stat-foot">{data.portfolio?.is_stale ? "STALE snapshot · " : ""}{data.portfolio?.unpriced_position_count ?? 0} unpriced positions · DEX Screener</div></article>
        <article className="stat-card"><div className="stat-label">Realized PnL</div><div className="stat-value">{usd(metrics?.realized_pnl_usd)}</div><div className="stat-foot">{metrics?.closed_trades ?? 0} fully matched, priced exits</div></article>
        <article className="stat-card"><div className="stat-label">Unrealized PnL</div><div className="stat-value">{usd(data.portfolio?.unrealized_pnl_usd)}</div><div className="stat-foot">Known-basis inventory only; estimated marks</div></article>
        <article className="stat-card"><div className="stat-label">Total PnL</div><div className="stat-value">{data.positions.length === 0 ? usd(metrics?.realized_pnl_usd) : data.portfolio?.unrealized_pnl_usd == null || data.portfolio.is_stale ? "—" : usd(Number(metrics?.realized_pnl_usd ?? 0) + Number(data.portfolio.unrealized_pnl_usd))}</div><div className="stat-foot">Realized + estimated unrealized PnL</div></article>
        <article className="stat-card"><div className="stat-label">Realized ROI</div><div className="stat-value">{metrics?.realized_cost_basis_usd && Number(metrics.realized_cost_basis_usd) > 0 ? (Number(metrics.realized_pnl_usd) / Number(metrics.realized_cost_basis_usd) * 100).toFixed(2) + "%" : "—"}</div><div className="stat-foot">Realized PnL / known cost basis sold</div></article>
        <article className="stat-card"><div className="stat-label">Win rate</div><div className="stat-value">{metrics?.win_rate == null ? "—" : (Number(metrics.win_rate) * 100).toFixed(1) + "%"}</div><div className="stat-foot">{metrics?.wins ?? 0} wins / {metrics?.closed_trades ?? 0} priced exits</div></article>
        <article className="stat-card"><div className="stat-label">Profit factor</div><div className="stat-value">{metrics?.profit_factor == null ? "—" : Number(metrics.profit_factor).toFixed(2)}</div><div className="stat-foot">Gross recognized profit / gross recognized loss</div></article>
        <article className="stat-card"><div className="stat-label">Open positions</div><div className="stat-value">{data.positions.length}</div><div className="stat-foot">Unpriced positions remain visible</div></article>
      </div>

      <section className="panel">
        <div className="panel-head"><div><h2>Accounting quality</h2><div className="panel-subtitle">A metric is only as reliable as its indexed history and cost basis.</div></div><span className="verified-label">{data.reconciliation?.status?.toUpperCase() ?? "NOT RECONCILED"}</span></div>
        <div className="detail-row"><span className="muted">Index status</span><strong>{data.wallet.sync_status}</strong></div>
        <div className="detail-row"><span className="muted">Indexed transactions</span><strong>{data.wallet.indexed_transactions}</strong></div>
        <div className="detail-row"><span className="muted">History complete</span><strong>{data.wallet.history_complete && metrics?.history_complete ? "Yes" : "No / capped"}</strong></div>
        <div className="detail-row"><span className="muted">Accounting coverage</span><strong>{metrics?.coverage_ratio == null ? "—" : (Number(metrics.coverage_ratio) * 100).toFixed(1) + "%"}</strong></div>
        <div className="detail-row"><span className="muted">Reputation score</span><strong>{metrics?.reputation_score ?? "Not eligible"}</strong></div>
        <div className="detail-row"><span className="muted">Score confidence / model</span><strong>{metrics?.confidence_score == null ? "—" : Number(metrics.confidence_score).toFixed(1) + "%"} · {metrics?.score_version ?? "—"}</strong></div>
        <div className="detail-row"><span className="muted">Priced events</span><strong>{metrics?.fully_priced_trades ?? 0} / {metrics?.eligible_trades ?? 0}</strong></div>
        {metrics?.score_reason ? <div className="inline-message">{metrics.score_reason}</div> : null}
        <div className="detail-row"><span className="muted">Portfolio price freshness</span><strong>{!data.portfolio ? "Unavailable" : data.portfolio.is_stale ? "STALE · over 15 minutes" : "Current · under 15 minutes"}</strong></div>
        <div className="detail-row"><span className="muted">Maximum realized-PnL drawdown</span><strong>{metrics?.max_drawdown_pct == null ? "—" : (Number(metrics.max_drawdown_pct) * 100).toFixed(1) + "%"}</strong></div>
        <div className="detail-row"><span className="muted">Last synchronization</span><strong>{data.wallet.last_synced_at ? new Date(data.wallet.last_synced_at).toLocaleString() : "—"}</strong></div>
        {data.wallet.last_error ? <div className="inline-message">{data.wallet.last_error}</div> : null}
        {data.reconciliation?.warnings?.length ? <ul>{data.reconciliation.warnings.slice(0, 8).map((warning, index) => <li key={index}>{warning}</li>)}</ul> : null}
      </section>

      <section className="section-title"><h2>Realized PnL history</h2><span>Daily snapshots · cumulative realized PnL</span></section>
      <section className="panel">
        {values.length < 2 ? <div className="empty">Historical chart requires at least two daily accounting snapshots.</div> : <svg viewBox="0 0 600 130" role="img" aria-label="Cumulative realized PnL history" style={{ width: "100%", height: "auto" }}><polyline points={points} fill="none" stroke="currentColor" strokeWidth="2.5" vectorEffect="non-scaling-stroke" /></svg>}
      </section>

      <section className="section-title"><h2>Open positions</h2><span>Current pool marks; not guaranteed liquidation prices</span></section>
      <section className="panel">
        {!data.positions.length ? <div className="empty">No open positions were computed from the indexed history.</div> : <div className="table-wrap"><table><thead><tr><th>Token</th><th className="numeric">Quantity</th><th className="numeric">Avg entry</th><th className="numeric">Price</th><th className="numeric">Value</th><th className="numeric">Unrealized PnL</th><th>Basis</th></tr></thead><tbody>
          {data.positions.map((position) => {
            const token = metadataByMint.get(position.mint);
            const knownQty = Math.max(0, Number(position.quantity) - Number(position.unknown_basis_quantity));
            return <tr key={position.mint}><td><strong>{token?.symbol || position.mint.slice(0, 5) + "…" + position.mint.slice(-5)}</strong><div className="wallet-cell muted">{token?.name || position.mint}</div>{position.price_is_stale ? <div className="muted">Price older than 15 minutes</div> : null}</td><td className="numeric">{number(position.quantity)}</td><td className="numeric">{knownQty > 0 ? usd(Number(position.known_cost_basis_usd) / knownQty) : "Unknown"}</td><td className="numeric">{position.price_is_stale ? "STALE · " : ""}{usd(position.current_price_usd)}</td><td className="numeric">{position.current_price_usd == null ? "—" : usd(Number(position.current_price_usd) * Number(position.quantity))}</td><td className="numeric">{usd(position.unrealized_pnl_usd)}</td><td>{knownQty < Number(position.quantity) ? "Partial / unknown" : "Known"}</td></tr>;
          })}
        </tbody></table></div>}
      </section>

      <section className="section-title"><h2>Closed trade matches</h2><span>FIFO lot-to-sale ledger · latest 100 matches</span></section>
      <section className="panel">
        {!data.realizedMatches.length ? <div className="empty">No fully priced, known-basis matched exits have been recorded yet.</div> : <div className="table-wrap"><table><thead><tr><th>Closed</th><th>Token</th><th>Entry → exit</th><th className="numeric">Quantity</th><th className="numeric">Cost basis</th><th className="numeric">Net proceeds</th><th className="numeric">Realized PnL</th><th>Holding</th></tr></thead><tbody>
          {data.realizedMatches.map((match, index) => {
            const token = metadataByMint.get(match.mint);
            const duration = match.holding_seconds < 3600 ? `${Math.floor(match.holding_seconds / 60)}m` : match.holding_seconds < 86400 ? `${(match.holding_seconds / 3600).toFixed(1)}h` : `${(match.holding_seconds / 86400).toFixed(1)}d`;
            return <tr key={`${match.sell_signature}:${match.sell_leg_index}:${match.mint}:${index}`}><td>{new Date(match.closed_at).toLocaleString()}</td><td><strong>{token?.symbol || match.mint.slice(0, 5) + "…" + match.mint.slice(-5)}</strong></td><td><a href={`https://solscan.io/tx/${match.buy_signature}`} target="_blank" rel="noreferrer">{match.buy_signature.slice(0, 5)}…</a> → <a href={`https://solscan.io/tx/${match.sell_signature}`} target="_blank" rel="noreferrer">{match.sell_signature.slice(0, 5)}…</a></td><td className="numeric">{number(match.quantity)}</td><td className="numeric">{usd(match.cost_basis_usd)}</td><td className="numeric">{usd(match.net_proceeds_usd)}</td><td className="numeric">{usd(match.realized_pnl_usd)}</td><td>{duration}</td></tr>;
          })}
        </tbody></table></div>}
      </section>

      <section className="section-title"><h2>Recent normalized activity</h2><span>Transfers are excluded from trading PnL</span></section>
      <section className="panel">
        {!data.activity.length ? <div className="empty">No normalized activity yet.</div> : <div className="table-wrap"><table><thead><tr><th>Time</th><th>Type</th><th>Mint</th><th className="numeric">Token amount</th><th className="numeric">Quote USD</th><th>Transaction</th></tr></thead><tbody>
          {data.activity.map((trade) => <tr key={`${trade.signature}:${trade.leg_index}`}><td>{new Date(trade.block_time).toLocaleString()}</td><td>{trade.kind}</td><td className="wallet-cell">{trade.mint.slice(0, 5)}…{trade.mint.slice(-5)}</td><td className="numeric">{number(trade.token_amount)}</td><td className="numeric">{usd(trade.quote_value_usd)}</td><td><a href={`https://solscan.io/tx/${trade.signature}`} target="_blank" rel="noreferrer">{trade.signature.slice(0, 6)}…</a></td></tr>)}
        </tbody></table></div>}
      </section>
    </>
  );
}
