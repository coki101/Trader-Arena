import { loadEnvConfig } from "@next/env";
import { Pool } from "@neondatabase/serverless";
import { readdir, readFile } from "node:fs/promises";
import { resolve, basename } from "node:path";

loadEnvConfig(process.cwd());

const connectionString = process.env.DATABASE_URL_UNPOOLED;
const verifyOnly = process.argv.includes("--verify");
const migrationDir = resolve(process.cwd(), "db/migrations");

if (!connectionString) {
  console.error("Set DATABASE_URL_UNPOOLED to the direct Neon connection string. Do not use the pooled URL for schema migrations.");
  process.exitCode = 1;
} else {
  const pool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 10000 });
  let client;
  try {
    client = await pool.connect();
    await client.query("select pg_advisory_lock(74219031)");
    await client.query(`
      create table if not exists public.schema_migrations (
        version text primary key,
        name text not null,
        applied_at timestamptz not null default now()
      )
    `);

    const files = (await readdir(migrationDir))
      .filter((name) => /^\\d+_[a-z0-9_-]+\\.sql$/i.test(name))
      .sort((a, b) => a.localeCompare(b));

    if (!files.length) throw new Error("No SQL migrations found in db/migrations.");

    const appliedRows = await client.query("select version from public.schema_migrations");
    const applied = new Set(appliedRows.rows.map((row) => row.version));
    const pending = files.filter((file) => !applied.has(file.split("_")[0]));

    if (verifyOnly) {
      console.log(JSON.stringify({
        database: new URL(connectionString).host,
        appliedMigrations: files.length - pending.length,
        pendingMigrations: pending.map((file) => basename(file)),
        ready: pending.length === 0,
      }, null, 2));
      if (pending.length) process.exitCode = 1;
    } else {
      for (const file of pending) {
        const version = file.split("_")[0];
        const sql = await readFile(resolve(migrationDir, file), "utf8");
        console.log("Applying " + file);
        await client.query("begin");
        try {
          await client.query(sql);
          await client.query(
            "insert into public.schema_migrations(version, name) values ($1, $2)",
            [version, file],
          );
          await client.query("commit");
        } catch (error) {
          await client.query("rollback");
          throw error;
        }
      }

      const required = await client.query(`
        select
          to_regclass('public.profiles') is not null as profiles,
          to_regclass('public.tracked_wallets') is not null as tracked_wallets,
          to_regclass('public.transactions') is not null as transactions,
          to_regclass('public.realized_trade_matches') is not null as realized_trade_matches,
          to_regclass('public.accounting_reconciliation') is not null as accounting_reconciliation,
          to_regclass('public.wallet_sessions') is not null as wallet_sessions,
          to_regprocedure('public.claim_wallet_sync_jobs(integer)') is not null as claim_jobs_rpc,
          to_regprocedure('public.replace_wallet_accounting(uuid,jsonb,jsonb,jsonb)') is not null as accounting_rpc
      `);
      const check = required.rows[0];
      const ready = Object.values(check).every(Boolean);
      console.log(JSON.stringify({
        database: new URL(connectionString).host,
        appliedNow: pending.map((file) => basename(file)),
        checks: check,
        ready,
      }, null, 2));
      if (!ready) process.exitCode = 1;
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  } finally {
    if (client) {
      try { await client.query("select pg_advisory_unlock(74219031)"); } catch { /* ignore */ }
      client.release();
    }
    await pool.end();
  }
}
