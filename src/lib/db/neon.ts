/* eslint-disable @typescript-eslint/no-explicit-any */
import "server-only";
import { Pool } from "@neondatabase/serverless";
import { env } from "@/env";

type NeonClient = Awaited<ReturnType<Pool["connect"]>>;

interface DbRow { [column: string]: any; }

declare global {
  // eslint-disable-next-line no-var
  var __traderArenaNeonPool: Pool | undefined;
}

export function getDbPool(): Pool {
  if (!env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not configured. Add the Neon pooled connection string.");
  }
  if (!globalThis.__traderArenaNeonPool) {
    globalThis.__traderArenaNeonPool = new Pool({
      connectionString: env.DATABASE_URL,
      max: 5,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
    });
  }
  return globalThis.__traderArenaNeonPool;
}

export async function query<T extends DbRow = DbRow>(
  text: string,
  values: any[] = [],
): Promise<T[]> {
  const result = await getDbPool().query<T>(text, values);
  return result.rows;
}

export async function queryOne<T extends DbRow = DbRow>(
  text: string,
  values: any[] = [],
): Promise<T | null> {
  const result = await getDbPool().query<T>(text, values);
  return result.rows[0] ?? null;
}

export async function withTransaction<T>(
  operation: (client: NeonClient) => Promise<T>,
): Promise<T> {
  const client = await getDbPool().connect();
  try {
    await client.query("begin");
    const result = await operation(client);
    await client.query("commit");
    return result;
  } catch (error) {
    try {
      await client.query("rollback");
    } catch {
      // Preserve the original transaction error.
    }
    throw error;
  } finally {
    client.release();
  }
}

export function toJson(value: unknown): string {
  return JSON.stringify(value);
}
