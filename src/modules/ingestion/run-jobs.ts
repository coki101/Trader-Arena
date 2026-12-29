import { getAdminSupabase } from "@/lib/supabase/admin";
import { syncWalletPage } from "@/modules/ingestion/sync-wallet";
import { resolveExpiredAlphaCalls } from "@/modules/alpha-calls/resolve-expired";

type QueueJob = { id: string; wallet_id: string; attempts: number };

export async function runWalletSyncJobs(limit = 1) {
  const db = getAdminSupabase();

  // Serverless invocations may terminate unexpectedly; release expired processing leases.
  const staleBefore = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const { error: recoveryError } = await db
    .from("ingestion_jobs")
    .update({
      status: "queued",
      started_at: null,
      last_error: "Recovered abandoned processing lease.",
    })
    .eq("job_type", "wallet_sync")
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
      const result = await syncWalletPage(job.wallet_id);
      const { error: completeError } = await db.from("ingestion_jobs").update({
        status: result.moreHistory ? "queued" : "completed",
        started_at: null,
        finished_at: result.moreHistory ? null : new Date().toISOString(),
        last_error: null,
        progress: {
          transactions: result.transactions,
          trades: result.trades,
          accounting: result.accounting,
          hasMoreHistory: result.moreHistory,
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

  return { processed: results.length, results, alphaCalls };
}
