"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@/components/providers/auth-provider";
import Link from "next/link";

type AlphaCall = {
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
  result?: { resolution_price_usd: number | string; return_pct: number | string; outcome: string; data_source: string } | Array<{ resolution_price_usd: number | string; return_pct: number | string; outcome: string; data_source: string }> | null;
};

function tomorrowLocal() {
  const date = new Date(Date.now() + 24 * 60 * 60 * 1000);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}

export default function CallsPage() {
  const { user, session } = useAuth();
  const [calls, setCalls] = useState<AlphaCall[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [mint, setMint] = useState("");
  const [direction, setDirection] = useState<"long" | "short">("long");
  const [entryPrice, setEntryPrice] = useState("");
  const [targetPrice, setTargetPrice] = useState("");
  const [timeframe, setTimeframe] = useState("24h");
  const [expiresAt, setExpiresAt] = useState(tomorrowLocal);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState("");

  const loadCalls = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch("/api/calls", { signal });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Calls unavailable.");
    setCalls(result.calls ?? []);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadCalls(controller.signal)
      .catch((reason) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Calls unavailable."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [loadCalls]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session?.access_token) {
      setNotice("Verify your Solana wallet before publishing.");
      return;
    }
    setSubmitting(true);
    setNotice("");
    try {
      const response = await fetch("/api/calls", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          mint: mint.trim(),
          direction,
          entryPriceUsd: Number(entryPrice),
          targetPriceUsd: targetPrice ? Number(targetPrice) : undefined,
          timeframe,
          expiresAt: new Date(expiresAt).toISOString(),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not publish call.");
      setMint("");
      setEntryPrice("");
      setTargetPrice("");
      setNotice("Call published. Its entry and direction are immutable.");
      await loadCalls();
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "Could not publish call.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <div className="eyebrow">On-chain prediction track record</div>
      <h1>Alpha Calls</h1>
      <p className="lead">Publish a directional prediction with a timestamped entry, a fixed expiry and an auditable outcome. Calls cannot be edited after publication.</p>
      <section className="content-grid" style={{ marginTop: 28 }}>
        <article className="panel">
          <div className="panel-head"><div><h2>Recent calls</h2><div className="panel-subtitle">Expired calls are resolved from historical token prices.</div></div></div>
          {loading ? <div className="empty">Loading calls…</div> : error ? <div className="empty">{error}</div> : calls.length === 0 ? <div className="empty">No public calls yet. Publish the first one.</div> : (
            <div className="call-list">
              {calls.map((call) => {
                const result = Array.isArray(call.result) ? call.result[0] : call.result;
                const author = Array.isArray(call.author) ? call.author[0] : call.author;
                return <article className="call-card" key={call.id}>
                  <div className="call-topline">
                    <span className={call.direction === "long" ? "call-direction long" : "call-direction short"}>{call.direction.toUpperCase()}</span>
                    <span className="call-status">{call.status}</span>
                    <span className="muted small">{call.timeframe}</span>
                  </div>
                  <Link className="wallet-cell call-mint" href={`/calls/${call.id}`}>{call.mint.slice(0, 8)}…{call.mint.slice(-8)} · View call ↗</Link>
                  <div className="call-metrics">
                    <div><span>Entry</span><strong>{Number(call.entry_price_usd).toPrecision(5)} USD</strong></div>
                    <div><span>Target</span><strong>{call.target_price_usd == null ? "—" : Number(call.target_price_usd).toPrecision(5) + " USD"}</strong></div>
                    <div><span>Expiry</span><strong>{new Date(call.expires_at).toLocaleString()}</strong></div>
                  </div>
                  {result ? <div className="call-result"><strong>{result.outcome.toUpperCase()}</strong><span className={Number(result.return_pct) >= 0 ? "positive" : "negative"}>{Number(result.return_pct).toFixed(2)}% directional return</span><span className="muted small">Mark: {Number(result.resolution_price_usd).toPrecision(5)} USD · {result.data_source}</span></div> : null}
                  <div className="call-author muted small">by {author?.handle || author?.display_name || "Trader"}</div>
                </article>;
              })}
            </div>
          )}
        </article>
        <aside className="panel">
          <div className="panel-head"><div><h2>Publish prediction</h2><div className="panel-subtitle">No post-publication entry edits.</div></div></div>
          <form onSubmit={handleSubmit}>
            <label className="stat-label" htmlFor="call-mint">Token mint</label>
            <input id="call-mint" className="input" value={mint} onChange={(e) => setMint(e.target.value)} minLength={32} maxLength={44} placeholder="Solana token mint" required />
            <label className="stat-label" htmlFor="call-direction" style={{ display: "block", marginTop: 14 }}>Direction</label>
            <select id="call-direction" className="input" value={direction} onChange={(e) => setDirection(e.target.value as "long" | "short")}>
              <option value="long">LONG</option><option value="short">SHORT</option>
            </select>
            <div className="form-grid">
              <div><label className="stat-label" htmlFor="call-entry">Entry price (USD)</label><input id="call-entry" className="input" type="number" min="0.000000001" step="any" value={entryPrice} onChange={(e) => setEntryPrice(e.target.value)} required /></div>
              <div><label className="stat-label" htmlFor="call-target">Target (optional)</label><input id="call-target" className="input" type="number" min="0.000000001" step="any" value={targetPrice} onChange={(e) => setTargetPrice(e.target.value)} /></div>
            </div>
            <label className="stat-label" htmlFor="call-timeframe" style={{ display: "block", marginTop: 14 }}>Timeframe</label>
            <select id="call-timeframe" className="input" value={timeframe} onChange={(e) => setTimeframe(e.target.value)}>
              {["1h", "4h", "24h", "7d", "30d"].map((item) => <option value={item} key={item}>{item}</option>)}
            </select>
            <label className="stat-label" htmlFor="call-expiry" style={{ display: "block", marginTop: 14 }}>Resolution time</label>
            <input id="call-expiry" className="input" type="datetime-local" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} required />
            <div className="form-row"><button type="submit" className="button button-primary" disabled={submitting || !user}>{submitting ? "Publishing…" : "Publish immutable call"}</button>{!user ? <span className="muted small">Verify wallet first.</span> : null}</div>
            {notice ? <div className="inline-message" role="status">{notice}</div> : null}
          </form>
          <div className="coverage-note">A call is resolved only when a historical Birdeye price is available for its expiry minute. No later spot price is substituted.</div>
        </aside>
      </section>
    </>
  );
}
