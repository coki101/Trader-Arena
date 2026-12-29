import { getAdminSupabase } from "@/lib/supabase/admin";
import { syncWalletPage } from "@/modules/ingestion/sync-wallet";
import { resolveExpiredAlphaCalls } from "@/modules/alpha-calls/resolve-expired";

type QueueJob = { id: string; wallet_id: string; attempts: number };

export async function runWalletSyncJobs(limit = 3) {
  const db = getAdminSupabase();
  const { data: jobs, error } = await db
    .from("ingestion_jobs")
    .select("id,wallet_id,attempts")
    .eq("job_type", "wallet_sync")
    .eq("status", "queued")
    .order("created_at", { ascending: true })
    .limit(limit);

  if (error) throw new Error(error.message);
  const results: Array<{ jobId: string; status: string; detail?: string }> = [];

  for (const job of (jobs ?? []) as QueueJob[]) {
    await db.from("ingestion_jobs").update({
      status: "processing",
      started_at: new Date().toISOString(),
      attempts: job.attempts + 1,
    }).eq("id", job.id);

    try {
      const result = await syncWalletPage(job.wallet_id);
      await db.from("ingestion_jobs").update({
        status: result.moreHistory ? "queued" : "completed",
        finished_at: result.moreHistory ? null : new Date().toISOString(),
        last_error: null,
        progress: {
          transactions: result.transactions,
          trades: result.trades,
          accounting: result.accounting,
          hasMoreHistory: result.moreHistory,
        },
      }).eq("id", job.id);
      results.push({ jobId: job.id, status: result.moreHistory ? "queued" : "completed" });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown sync error";
      const nextStatus = job.attempts + 1 < 5 ? "queued" : "failed";
      await db.from("ingestion_jobs").update({
        status: nextStatus,
        last_error: message.slice(0, 1000),
        finished_at: nextStatus === "failed" ? new Date().toISOString() : null,
      }).eq("id", job.id);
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
