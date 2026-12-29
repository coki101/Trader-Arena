"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";

type Call = {
  id: string;
  mint: string;
  direction: "long" | "short";
  entry_price_usd: number | string;
  target_price_usd: number | string | null;
  timeframe: string;
  created_at: string;
  expires_at: string;
  status: string;
  author?: { handle?: string | null; display_name?: string | null } | null;
  result?: { resolution_price_usd: number | string; return_pct: number | string; outcome: string; data_source: string; resolved_at: string } | Array<{ resolution_price_usd: number | string; return_pct: number | string; outcome: string; data_source: string; resolved_at: string }> | null;
};

export default function CallDetailPage() {
  const params = useParams<{ id: string }>();
  const [call, setCall] = useState<Call | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/calls/${encodeURIComponent(params.id)}`, { signal: controller.signal })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Call unavailable.");
        setCall(payload.call);
      })
      .catch((reason) => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Call unavailable.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [params.id]);

  if (loading) return <div className="empty">Loading prediction record…</div>;
  if (error || !call) return <div className="empty">{error || "Prediction not found."}</div>;

  const result = Array.isArray(call.result) ? call.result[0] : call.result;
  const author = Array.isArray(call.author) ? call.author[0] : call.author;
  const money = (value: number | string | null) => {
    const n = Number(value);
    return Number.isFinite(n) ? n.toPrecision(6) + " USD" : "—";
  };

  return (
    <>
      <div className="eyebrow">Immutable Alpha Call / resolution record</div>
      <div style={{ marginTop: 12 }}><Link href="/calls" className="muted small">← Back to Alpha Calls</Link></div>
      <h1>{call.direction.toUpperCase()} prediction</h1>
      <div className="wallet-cell muted">{call.mint}</div>
      <div className="profile-grid">
        <article className="stat-card"><div className="stat-label">Entry reference</div><div className="stat-value">{money(call.entry_price_usd)}</div><div className="stat-foot">Captured {new Date(call.created_at).toLocaleString()}</div></article>
        <article className="stat-card"><div className="stat-label">Target</div><div className="stat-value">{call.target_price_usd == null ? "—" : money(call.target_price_usd)}</div><div className="stat-foot">Optional author target</div></article>
        <article className="stat-card"><div className="stat-label">Expiry / timeframe</div><div className="stat-value">{call.timeframe}</div><div className="stat-foot">{new Date(call.expires_at).toLocaleString()}</div></article>
      </div>
      <section className="panel">
        <div className="panel-head"><div><h2>Resolution</h2><div className="panel-subtitle">Status: {call.status}</div></div><span className="call-status">{call.status.toUpperCase()}</span></div>
        {result ? <>
          <div className="profile-grid">
            <article className="stat-card"><div className="stat-label">Outcome</div><div className="stat-value">{result.outcome.toUpperCase()}</div></article>
            <article className="stat-card"><div className="stat-label">Directional return</div><div className={`stat-value ${Number(result.return_pct) >= 0 ? "positive" : "negative"}`}>{Number(result.return_pct).toFixed(2)}%</div></article>
            <article className="stat-card"><div className="stat-label">Resolution mark</div><div className="stat-value">{money(result.resolution_price_usd)}</div></article>
          </div>
          <div className="form-help">Source: {result.data_source}. Resolved at {new Date(result.resolved_at).toLocaleString()}.</div>
        </> : <div className="empty">This call has not been resolved. Resolution runs after expiry when a historical Birdeye price is available for the expiry minute.</div>}
      </section>
      <div className="form-help" style={{ marginTop: 14 }}>Published by {author?.handle || author?.display_name || "Trader"}. Entry and direction are immutable after publication.</div>
    </>
  );
}
