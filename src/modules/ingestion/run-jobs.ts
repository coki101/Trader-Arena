import { getAdminSupabase } from "@/lib/supabase/admin";
import { syncWalletPage } from "@/modules/ingestion/sync-wallet";
import { resolveExpiredAlphaCalls } from "@/modules/alpha-calls/resolve-expired";

type QueueJob = { id: string; wallet_id: string; job_type: "wallet_sync" | "wallet_refresh"; attempts: number };

async function enqueueDueWalletRefreshes(db: ReturnType<typeof getAdminSupabase>, limit = 5) {
  const dueBefore = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  const { data: candidates, error } = await db
    .from("tracked_wallets")
    .select("id,last_refresh_at")
    .eq("history_complete", true)
    .eq("sync_status", "synced")
    .order("last_refresh_at", { ascending: true, nullsFirst: true })
    .limit(limit);
  if (error) throw new Error(error.message);

  let queued = 0;
  for (const wallet of candidates ?? []) {
    if (wallet.last_refresh_at && wallet.last_refresh_at > dueBefore) continue;
    const { error: insertError } = await db.from("ingestion_jobs").insert({
      wallet_id: wallet.id,
      job_type: "wallet_refresh",
      status: "queued",
      attempts: 0,
      progress: { mode: "refresh" },
    });
    if (insertError && insertError.code !== "23505") throw new Error(insertError.message);
    if (!insertError) queued += 1;
  }
  return queued;
}

export async function runWalletSyncJobs(limit = 1) {
  const db = getAdminSupabase();

  // Queue periodic newest-first refresh jobs for wallets whose initial backfill is complete.
  const refreshJobsQueued = await enqueueDueWalletRefreshes(db);

  // Serverless invocations may terminate unexpectedly; release expired processing leases.
  const staleBefore = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const { error: recoveryError } = await db
    .from("ingestion_jobs")
    .update({
      status: "queued",
      started_at: null,
      last_error: "Recovered abandoned processing lease.",
    })
    .in("job_type", ["wallet_sync", "wallet_refresh"])
    .eq("status", "processing")
    .lt("started_at", staleBefore);
  if (recoveryError) throw new Error(recoveryError.message);

  // The SQL function locks candidate rows with FOR UPDATE SKIP LOCKED.
  const { data: jobs, error } = await db.rpc("claim_wallet_sync_jobs", {
    p_limit: Math.max(1, Math.min(limit, 5)),
  });

  if (error) throw new Error(error.message);
  const results: Array<{ jobId: string; status: string; detail?: string }> = [];

  for (const job of (jobs ?? []) as QueueJob[]) {
    await db.from("tracked_wallets").update({
      sync_status: "syncing",
      last_error: null,
      updated_at: new Date().toISOString(),
    }).eq("id", job.wallet_id);

    try {
      const mode = job.job_type === "wallet_refresh" ? "refresh" : "backfill";
      const result = await syncWalletPage(job.wallet_id, mode);
      const { error: completeError } = await db.from("ingestion_jobs").update({
        status: result.moreHistory ? "queued" : "completed",
        attempts: result.moreHistory ? 0 : job.attempts,
        started_at: null,
        finished_at: result.moreHistory ? null : new Date().toISOString(),
        last_error: null,
        progress: {
          transactions: result.transactions,
          trades: result.trades,
          accounting: result.accounting,
          hasMoreHistory: result.moreHistory,
          mode,
        },
      }).eq("id", job.id);
      if (completeError) throw new Error(completeError.message);
      results.push({ jobId: job.id, status: result.moreHistory ? "queued" : "completed" });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown sync error";
      const nextStatus = job.attempts < 5 ? "queued" : "failed";
      const { error: jobError } = await db.from("ingestion_jobs").update({
        status: nextStatus,
        started_at: null,
        last_error: message.slice(0, 1000),
        finished_at: nextStatus === "failed" ? new Date().toISOString() : null,
      }).eq("id", job.id);
      if (jobError) {
        results.push({ jobId: job.id, status: "claim-update-error", detail: jobError.message });
        continue;
      }

      await db.from("tracked_wallets").update({
        sync_status: "error",
        last_error: message.slice(0, 1000),
        updated_at: new Date().toISOString(),
      }).eq("id", job.wallet_id);
      results.push({ jobId: job.id, status: nextStatus, detail: message });
    }
  }

  let alphaCalls: { resolved: number; skipped: number; reason?: string } | { error: string } = { resolved: 0, skipped: 0 };
  try {
    alphaCalls = await resolveExpiredAlphaCalls(20);
  } catch (error) {
    alphaCalls = { error: error instanceof Error ? error.message : "Call resolver failed." };
  }

  return { processed: results.length, results, refreshJobsQueued, alphaCalls };
}
