import Link from "next/link";

export type LeaderboardEntry = {
  wallet_id: string;
  realized_pnl_usd: number | string | null;
  closed_trades: number;
  win_rate: number | string | null;
  max_drawdown_pct: number | string | null;
  coverage_ratio: number | string | null;
  reputation_score: number | null;
  confidence_score: number | string | null;
  tracked_wallet?: { address: string; display_label: string | null } | null;
};

const money = (value: number | string | null) => {
  const number = Number(value);
  return Number.isFinite(number)
    ? number.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })
    : "—";
};

const percent = (value: number | string | null) => {
  const number = Number(value);
  return Number.isFinite(number) ? `${(number * 100).toFixed(1)}%` : "—";
};

export function LeaderboardTable({
  entries,
  loading = false,
}: {
  entries: LeaderboardEntry[];
  loading?: boolean;
}) {
  if (loading) return <div className="empty">Loading verified performance…</div>;
  if (!entries.length) {
    return (
      <div className="empty">
        No qualified traders yet. A wallet appears here only after its full history is indexed and its sample and pricing coverage pass the reputation gates.
      </div>
    );
  }

  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Trader / wallet</th>
            <th className="numeric">Score</th>
            <th className="numeric">Realized PnL</th>
            <th className="numeric">Win rate</th>
            <th className="numeric">Closed trades</th>
            <th className="numeric">Coverage</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry, index) => {
            const wallet = entry.tracked_wallet;
            const address = wallet?.address ?? "";
            return (
              <tr key={entry.wallet_id}>
                <td>
                  {address ? (
                    <Link href={`/traders/${address}`} className="wallet-cell">
                      <span className="muted">{String(index + 1).padStart(2, "0")}</span> {wallet?.display_label || `${address.slice(0, 5)}…${address.slice(-5)}`}
                    </Link>
                  ) : <span className="wallet-cell">Unknown wallet</span>}
                </td>
                <td className="numeric positive">{entry.reputation_score ?? "—"}</td>
                <td className={`numeric ${Number(entry.realized_pnl_usd) >= 0 ? "positive" : "negative"}`}>{money(entry.realized_pnl_usd)}</td>
                <td className="numeric">{percent(entry.win_rate)}</td>
                <td className="numeric">{entry.closed_trades}</td>
                <td className="numeric">{percent(entry.coverage_ratio)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
