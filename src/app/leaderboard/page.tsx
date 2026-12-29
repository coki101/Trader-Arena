"use client";

import { useEffect, useState } from "react";
import { LeaderboardTable, type LeaderboardEntry } from "@/components/dashboard/leaderboard-table";

export default function LeaderboardPage() {
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/leaderboard", { signal: controller.signal })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Leaderboard unavailable.");
        setEntries(result.traders ?? []);
      })
      .catch((reason) => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Leaderboard unavailable.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  return (
    <>
      <div className="eyebrow">Performance ranking</div>
      <h1>Leaderboard</h1>
      <p className="lead">No score is published before the wallet has complete indexed history, at least 20 qualified closes and 90% accounting coverage.</p>
      <section className="panel" style={{ marginTop: 28 }}>
        <div className="panel-head"><div><h2>Qualified traders</h2><div className="panel-subtitle">Sorted by versioned reputation score.</div></div></div>
        {error ? <div className="empty">Leaderboard data is unavailable: {error}</div> : <LeaderboardTable entries={entries} loading={loading} />}
      </section>
    </>
  );
}
