import { loadEnvConfig } from "@next/env";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

loadEnvConfig(process.cwd());
const databaseUrl = process.env.SUPABASE_DB_URL;
const verifyOnly = process.argv.includes("--verify-only");
const verificationFile = resolve("supabase/verification/accounting-readiness.sql");

if (!databaseUrl) {
  console.error("Set SUPABASE_DB_URL to the target Supabase Postgres connection string in .env.local.");
  process.exitCode = 1;
} else {
  function run(command, args) {
    const result = spawnSync(command, args, { stdio: "inherit", env: process.env });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(command + " exited with status " + String(result.status));
  }
  try {
    if (!verifyOnly) {
      console.log("Applying pending repository migrations to the explicit Supabase database URL.");
      run("npx", ["--yes", "supabase@3", "db", "push", "--yes", "--remote=" + databaseUrl]);
    }
    console.log("Verifying migration history, schema, RPC privileges and accounting data quality.");
    run("psql", [databaseUrl, "-v", "ON_ERROR_STOP=1", "-f", verificationFile]);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
