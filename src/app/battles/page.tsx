"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useClient } from "@solana/react";
import { useConnectedWallet } from "@solana/kit-plugin-wallet/react";
import type { AppSolanaClient } from "@/lib/solana/client";
import { useAuth } from "@/components/providers/auth-provider";

type Battle = {
  id: string;
  title: string;
  period: string;
  starts_at: string;
  ends_at: string;
  status: string;
  scoring_method: string;
  participants?: Array<{ id: string; wallet?: { address: string; display_label: string | null } | null }>;
};

function localDate(minutesFromNow: number) {
  const date = new Date(Date.now() + minutesFromNow * 60_000);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}

export default function BattlesPage() {
  const { user, session } = useAuth();
  const client = useClient<AppSolanaClient>();
  const wallet = useConnectedWallet(client);
  const [battles, setBattles] = useState<Battle[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [title, setTitle] = useState("");
  const [period, setPeriod] = useState("weekly");
  const [startsAt, setStartsAt] = useState(() => localDate(5));
  const [endsAt, setEndsAt] = useState(() => localDate(7 * 24 * 60));
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState("");

  const loadBattles = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch("/api/battles", { signal });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Battles unavailable.");
    setBattles(payload.battles ?? []);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadBattles(controller.signal)
      .catch((reason) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Battles unavailable."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [loadBattles]);

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session?.access_token) return setNotice("Verify your Solana wallet first.");
    setSubmitting(true);
    setNotice("");
    try {
      const response = await fetch("/api/battles", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({
          title,
          period,
          startsAt: new Date(startsAt).toISOString(),
          endsAt: new Date(endsAt).toISOString(),
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Could not create battle.");
      setTitle("");
      setNotice("Battle created. Participants can enter with a verified wallet.");
      await loadBattles();
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "Could not create battle.");
    } finally {
      setSubmitting(false);
    }
  }

  async function joinBattle(battleId: string) {
    if (!session?.access_token || !wallet) {
      setNotice("Connect and verify a wallet before entering.");
      return;
    }
    setNotice("");
    try {
      const response = await fetch(`/api/battles/${battleId}/join`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ address: wallet.account.address.toString() }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Could not join battle.");
      setNotice("Wallet entered in the battle.");
      await loadBattles();
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "Could not join battle.");
    }
  }

  return (
    <>
      <div className="eyebrow">Competitive trader performance</div>
      <h1>Trader Battles</h1>
      <p className="lead">Create time-boxed competitions and enter with a wallet you have verified. Results remain unpublished until period-based starting and ending snapshots are implemented.</p>
      <section className="content-grid" style={{ marginTop: 28 }}>
        <article className="panel">
          <div className="panel-head"><div><h2>Open battles</h2><div className="panel-subtitle">Wallet entries are linked to verified account ownership.</div></div></div>
          {loading ? <div className="empty">Loading battles…</div> : error ? <div className="empty">{error}</div> : battles.length === 0 ? <div className="empty">No battles have been created yet.</div> : <div className="call-list">
            {battles.map((battle) => <article className="call-card" key={battle.id}>
              <div className="call-topline"><span className="call-direction long">{battle.period.toUpperCase()}</span><span className="call-status">{battle.status}</span><span className="muted small">{battle.participants?.length ?? 0} entries</span></div>
              <h3>{battle.title}</h3>
              <div className="call-metrics">
                <div><span>Starts</span><strong>{new Date(battle.starts_at).toLocaleString()}</strong></div>
                <div><span>Ends</span><strong>{new Date(battle.ends_at).toLocaleString()}</strong></div>
              </div>
              <div className="form-row">
                <button className="button button-primary" type="button" disabled={!user || !wallet || new Date(battle.ends_at).getTime() <= Date.now()} onClick={() => joinBattle(battle.id)}>Enter with connected wallet</button>
              </div>
              <div className="form-help">Scoring: {battle.scoring_method}. Results: pending verified period snapshots.</div>
            </article>)}
          </div>}
          {notice ? <div className="inline-message" role="status">{notice}</div> : null}
        </article>
        <aside className="panel">
          <div className="panel-head"><div><h2>Create a battle</h2><div className="panel-subtitle">Weekly, monthly or custom period.</div></div></div>
          <form onSubmit={handleCreate}>
            <label className="stat-label" htmlFor="battle-title">Name</label>
            <input id="battle-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} minLength={3} maxLength={80} placeholder="e.g. Solana momentum week" required />
            <label className="stat-label" htmlFor="battle-period" style={{ display: "block", marginTop: 14 }}>Period</label>
            <select id="battle-period" className="input" value={period} onChange={(e) => setPeriod(e.target.value)}>
              <option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="custom">Custom</option>
            </select>
            <label className="stat-label" htmlFor="battle-start" style={{ display: "block", marginTop: 14 }}>Starts</label>
            <input id="battle-start" className="input" type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} required />
            <label className="stat-label" htmlFor="battle-end" style={{ display: "block", marginTop: 14 }}>Ends</label>
            <input id="battle-end" className="input" type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} required />
            <div className="form-row"><button className="button button-primary" type="submit" disabled={!user || submitting}>{submitting ? "Creating…" : "Create battle"}</button>{!user ? <span className="muted small">Verify wallet first.</span> : null}</div>
          </form>
          <div className="coverage-note">Battle winner calculation is intentionally disabled until the app can snapshot comparable portfolio equity at both boundaries. This prevents using lifetime PnL as a false competition result.</div>
        </aside>
      </section>
    </>
  );
}
