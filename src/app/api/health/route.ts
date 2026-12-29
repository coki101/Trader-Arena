import { NextResponse } from "next/server";
import { env, hasDatabaseConfig } from "@/env";

export async function GET() {
  return NextResponse.json({
    status: "ok",
    product: "trader-arena",
    environment: env.NODE_ENV,
    providers: {
      neonDatabaseConfigured: hasDatabaseConfig,
      helius: Boolean(env.HELIUS_API_KEY),
      birdeyeHistoricalPrices: Boolean(env.BIRDEYE_API_KEY),
      solscanApi: Boolean(env.SOLSCAN_API_KEY),
      cron: Boolean(env.CRON_SECRET),
    },
    note: "Provider flags indicate configuration presence, not successful external connectivity.",
  });
}
