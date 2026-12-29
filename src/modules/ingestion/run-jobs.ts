import { query } from "@/lib/db/neon";
import { syncWalletPage } from "@/modules/ingestion/sync-wallet";
import { resolveExpiredAlphaCalls } from "@/modules/alpha-calls/resolve-expired";

type QueueJob = {
  id: string;
  wallet_id: string;
  job_type: "wallet_sync" | "wallet_refresh";
  attempts: number;
};

async function enqueueDueWalletRefreshes(limit = 5) {
  const result = await query<{ id: string }>(
    `insert into public.ingestion_jobs(wallet_id, job_type, status, attempts, progress)
     select w.id, 'wallet_refresh', 'queued', 0, '{"mode":"refresh"}'::jsonb
     from public.tracked_wallets w
     where w.history_complete = true
       and w.sync_status = 'synced'
       and (w.last_refresh_at is null or w.last_refresh_at <= now() - interval '5 minutes')
     order by w.last_refresh_at asc nulls first
     limit $1
     on conflict do nothing
     returning id`,
    [limit],
  );
  return result.length;
}

export async function runWalletSyncJobs(limit = 1) {
  const refreshJobsQueued = await enqueueDueWalletRefreshes();

  // Release worker leases abandoned for more than 15 minutes.
  await query(
    `update public.ingestion_jobs
     set status = 'queued', started_at = null,
         last_error = 'Recovered abandoned processing lease.'
     where job_type in ('wallet_sync', 'wallet_refresh')
       and status = 'processing'
       and started_at < now() - interval '15 minutes'`,
  );

  const jobs = await query<QueueJob>(
    "select * from public.claim_wallet_sync_jobs($1)",
    [Math.max(1, Math.min(limit, 5))],
  );
  const results: Array<{ jobId: string; status: string; detail?: string }> = [];

  for (const job of jobs) {
    await query(
      `update public.tracked_wallets
       set sync_status = 'syncing', last_error = null, updated_at = now()
       where id = $1`,
      [job.wallet_id],
    );

    try {
      const mode = job.job_type === "wallet_refresh" ? "refresh" : "backfill";
      const result = await syncWalletPage(job.wallet_id, mode);
      await query(
        `update public.ingestion_jobs set
           status = $2,
           attempts = case when $2 = 'queued' then 0 else $3 end,
           started_at = null,
           finished_at = case when $2 = 'completed' then now() else null end,
           last_error = null,
           progress = $4::jsonb
         where id = $1`,
        [
          job.id,
          result.moreHistory ? "queued" : "completed",
          job.attempts,
          JSON.stringify({
            transactions: result.transactions,
            trades: result.trades,
            accounting: result.accounting,
            hasMoreHistory: result.moreHistory,
            mode,
          }),
        ],
      );
      results.push({ jobId: job.id, status: result.moreHistory ? "queued" : "completed" });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown sync error";
      const nextStatus = job.attempts < 5 ? "queued" : "failed";
      await query(
        `update public.ingestion_jobs set
           status = $2, started_at = null, last_error = $3,
           finished_at = case when $2 = 'failed' then now() else null end
         where id = $1`,
        [job.id, nextStatus, message.slice(0, 1000)],
      );
      await query(
        `update public.tracked_wallets
         set sync_status = 'error', last_error = $2, updated_at = now()
         where id = $1`,
        [job.wallet_id, message.slice(0, 1000)],
      );
      results.push({ jobId: job.id, status: nextStatus, detail: message });
    }
  }

  let alphaCalls: { resolved: number; skipped: number; reason?: string } | { error: string } = {
    resolved: 0,
    skipped: 0,
  };
  try {
    alphaCalls = await resolveExpiredAlphaCalls(20);
  } catch (error) {
    alphaCalls = { error: error instanceof Error ? error.message : "Call resolver failed." };
  }

  return { processed: results.length, results, refreshJobsQueued, alphaCalls };
}
