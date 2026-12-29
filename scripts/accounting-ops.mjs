import { loadEnvConfig } from "@next/env";
import { randomUUID } from "node:crypto";
import { Pool } from "@neondatabase/serverless";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

loadEnvConfig(process.cwd());

const databaseUrl = process.env.DATABASE_URL;
let pool;

function stop(message) {
  throw new Error(message);
}

function getPool() {
  if (!databaseUrl) stop("Set DATABASE_URL to the Neon pooled connection string in .env.local.");
  if (!pool) {
    pool = new Pool({
      connectionString: databaseUrl,
      max: 5,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 10000,
    });
  }
  return pool;
}

async function rows(sql, values = []) {
  const result = await getPool().query(sql, values);
  return result.rows;
}

async function one(sql, values = []) {
  const result = await getPool().query(sql, values);
  return result.rows[0] ?? null;
}

async function count(sql, values = []) {
  const row = await one(sql, values);
  return Number(row?.count ?? 0);
}

async function fetchAll(sql, values = [], pageSize = 1000, maxRows = 100000) {
  const result = [];
  for (let offset = 0; offset < maxRows; offset += pageSize) {
    const page = await rows(sql + " limit " + pageSize + " offset " + offset, values);
    result.push(...page);
    if (page.length < pageSize) return { rows: result, capped: false };
  }
  return { rows: result, capped: true };
}

function csvCell(value) {
  return '"' + String(value ?? "").replaceAll('"', '""') + '"';
}

function explorer(signature) {
  return "https://solscan.io/tx/" + encodeURIComponent(signature);
}

async function verify() {
  const result = await one(
    "select " +
    "to_regclass('public.profiles') is not null as profiles, " +
    "to_regclass('public.tracked_wallets') is not null as tracked_wallets, " +
    "to_regclass('public.transactions') is not null as transactions, " +
    "to_regclass('public.realized_trade_matches') is not null as realized_trade_matches, " +
    "to_regclass('public.accounting_reconciliation') is not null as accounting_reconciliation, " +
    "to_regclass('public.wallet_sessions') is not null as wallet_sessions, " +
    "to_regprocedure('public.claim_wallet_sync_jobs(integer)') is not null as claim_jobs_rpc, " +
    "to_regprocedure('public.replace_wallet_accounting(uuid,jsonb,jsonb,jsonb)') is not null as accounting_rpc"
  );

  const migrations = await rows(
    "select version,name,applied_at from public.schema_migrations order by version"
  );
  const missing = Object.entries(result ?? {}).filter(([, ok]) => !ok).map(([name]) => name);
  const report = {
    database: new URL(databaseUrl).host,
    ready: missing.length === 0,
    missingObjects: missing,
    migrations,
  };
  console.log(JSON.stringify(report, null, 2));
  if (!report.ready) process.exitCode = 1;

  if (report.ready) {
    const probe = await rows(
      "select public.replace_wallet_accounting($1::uuid,$2::jsonb,$3::jsonb,$4::jsonb) as result",
      [randomUUID(), "[]", "[]", "[]"],
    );
    console.log("Atomic accounting function no-op probe: accepted.");
    void probe;
  }
}

async function audit() {
  const [
    walletsResult,
    unsupportedSwapEvents,
    missingUsdQuotes,
    missingUsdFees,
    missingPrices,
    unknownBasis,
    unparsedTransactions,
    successfulTransactions,
    normalizedActivityRows,
    quoteSamples,
    feeSamples,
    unsupportedSamples,
    priceSamples,
    basisSamples,
    unparsedSamples,
    matchSamples,
    reconciliationRows,
  ] = await Promise.all([
    fetchAll("select id,address,sync_status,history_complete,indexed_transactions,last_synced_at,last_error from public.tracked_wallets order by id"),
    count("select count(*)::text as count from public.swaps where kind = 'swap'"),
    count("select count(*)::text as count from public.swaps where kind in ('buy','sell') and quote_value_usd is null"),
    count("select count(*)::text as count from public.swaps where kind in ('buy','sell') and fee_usd is null"),
    count("select count(*)::text as count from public.trading_positions where quantity > 0 and current_price_usd is null"),
    count("select count(*)::text as count from public.trading_positions where quantity > 0 and unknown_basis_quantity > 0"),
    count("select count(*)::text as count from public.transactions where succeeded = true and normalization_status <> 'normalized'"),
    count("select count(*)::text as count from public.transactions where succeeded = true"),
    count("select count(*)::text as count from public.swaps"),
    rows("select wallet_id,signature,kind,mint,token_amount,quote_asset,quote_amount,quote_value_usd,fee_usd,block_time from public.swaps where kind in ('buy','sell') and quote_value_usd is null order by block_time desc limit 50"),
    rows("select wallet_id,signature,kind,mint,token_amount,quote_asset,quote_amount,quote_value_usd,fee_usd,block_time from public.swaps where kind in ('buy','sell') and fee_usd is null order by block_time desc limit 50"),
    rows("select wallet_id,signature,kind,mint,token_amount,quote_asset,quote_amount,quote_value_usd,fee_usd,block_time from public.swaps where kind = 'swap' order by block_time desc limit 50"),
    rows("select wallet_id,mint,quantity,current_price_usd,current_price_source,current_price_observed_at from public.trading_positions where quantity > 0 and current_price_usd is null limit 50"),
    rows("select wallet_id,mint,quantity,known_cost_basis_usd,unknown_basis_quantity from public.trading_positions where quantity > 0 and unknown_basis_quantity > 0 limit 50"),
    rows("select wallet_id,signature,block_time,normalization_status,normalization_reason from public.transactions where succeeded = true and normalization_status <> 'normalized' order by block_time desc limit 50"),
    rows("select wallet_id,mint,buy_signature,sell_signature,quantity,cost_basis_usd,net_proceeds_usd,realized_pnl_usd,closed_at from public.realized_trade_matches order by closed_at desc limit 500"),
    fetchAll("select distinct on (wallet_id) wallet_id,accounting_version,event_count,unsupported_swap_count,unparsed_transaction_count,unmatched_sale_quantity,unknown_basis_sold_quantity,unmatched_transfer_out_quantity,status,warnings,created_at from public.accounting_reconciliation order by wallet_id,created_at desc", [], 1000, 100000),
  ]);

  const wallets = walletsResult.rows;
  const walletById = new Map(wallets.map((wallet) => [wallet.id, wallet.address]));
  const statusCounts = {};
  for (const wallet of wallets) {
    const status = wallet.sync_status ?? "unknown";
    statusCounts[status] = (statusCounts[status] ?? 0) + 1;
  }

  const latestReconciliation = new Map(reconciliationRows.rows.map((row) => [row.wallet_id, row]));
  const unreconciled = wallets.filter((wallet) => {
    const result = latestReconciliation.get(wallet.id);
    return !result || result.status !== "complete";
  }).map((wallet) => {
    const result = latestReconciliation.get(wallet.id);
    return {
      address: wallet.address,
      syncStatus: wallet.sync_status,
      historyComplete: wallet.history_complete,
      reconciliationStatus: result?.status ?? "missing",
      eventCount: result?.event_count ?? 0,
      unsupportedSwapCount: result?.unsupported_swap_count ?? 0,
      unparsedTransactionCount: result?.unparsed_transaction_count ?? 0,
      unmatchedSaleQuantity: result?.unmatched_sale_quantity ?? "0",
      unknownBasisSoldQuantity: result?.unknown_basis_sold_quantity ?? "0",
      unmatchedTransferOutQuantity: result?.unmatched_transfer_out_quantity ?? "0",
      warnings: result?.warnings ?? ["No accounting reconciliation record found."],
    };
  });

  const evidence = [[
    "wallet_address","record_type","mint","quantity","signature","solscan_url","accounting_note"
  ]];
  for (const row of quoteSamples) evidence.push([
    walletById.get(row.wallet_id) ?? row.wallet_id, row.kind, row.mint, row.token_amount,
    row.signature, explorer(row.signature), "Missing historical USD quote; proceeds or acquisition basis cannot be treated as fully priced.",
  ]);
  for (const row of feeSamples) evidence.push([
    walletById.get(row.wallet_id) ?? row.wallet_id, row.kind, row.mint, row.token_amount,
    row.signature, explorer(row.signature), "Missing USD fee conversion; net proceeds or acquisition cost may be incomplete.",
  ]);
  for (const row of unsupportedSamples) evidence.push([
    walletById.get(row.wallet_id) ?? row.wallet_id, "unsupported_swap", row.mint, row.token_amount,
    row.signature, explorer(row.signature), "Unsupported token-to-token or multi-leg swap excluded from FIFO.",
  ]);
  for (const row of unparsedSamples) evidence.push([
    walletById.get(row.wallet_id) ?? row.wallet_id, "normalization_" + row.normalization_status,
    "", "", row.signature, explorer(row.signature),
    row.normalization_reason ?? "No parser diagnostic was recorded.",
  ]);
  for (const match of matchSamples) {
    evidence.push([
      walletById.get(match.wallet_id) ?? match.wallet_id, "buy_match", match.mint, match.quantity,
      match.buy_signature, explorer(match.buy_signature), "FIFO entry; cost basis USD " + match.cost_basis_usd,
    ]);
    evidence.push([
      walletById.get(match.wallet_id) ?? match.wallet_id, "sell_match", match.mint, match.quantity,
      match.sell_signature, explorer(match.sell_signature),
      "FIFO exit; net proceeds USD " + match.net_proceeds_usd + "; realized PnL USD " + match.realized_pnl_usd,
    ]);
  }

  const report = {
    generatedAt: new Date().toISOString(),
    database: new URL(databaseUrl).host,
    trackedWallets: wallets.length,
    walletSyncStatus: statusCounts,
    historyIncompleteWallets: wallets.filter((wallet) => !wallet.history_complete).map((wallet) => wallet.address),
    accountingQuality: {
      unsupportedSwapEvents,
      buySellEventsMissingHistoricalUsdQuote: missingUsdQuotes,
      buySellEventsMissingUsdFee: missingUsdFees,
      openPositionsMissingCurrentPrice: missingPrices,
      openPositionsWithUnknownAcquisitionBasis: unknownBasis,
      successfulTransactionsNotNormalized: unparsedTransactions,
      successfulTransactions,
      normalizedActivityRows,
      walletsWithIncompleteOrMissingReconciliation: unreconciled.length,
      reconciliationHistoryTruncated: reconciliationRows.capped,
      reconciliationRowsInspected: reconciliationRows.rows.length,
    },
    walletsWithIncompleteOrMissingReconciliation: unreconciled,
    solscanEvidence: {
      csvPath: "reports/solscan-reconciliation.csv",
      rows: evidence.length - 1,
      requiresManualOnChainCrossCheck: true,
      recentMatchSampleLimit: 500,
      missingDataSampleLimit: 50,
      note: "Explorer links are evidence only. Automated Solscan API comparison requires SOLSCAN_API_KEY and the verify-chain command.",
    },
    samples: {
      missingHistoricalUsdQuotes: quoteSamples,
      missingUsdFees: feeSamples,
      unsupportedSwaps: unsupportedSamples,
      openPositionsMissingPrice: priceSamples,
      openPositionsUnknownBasis: basisSamples,
      successfulTransactionsNotNormalized: unparsedSamples,
      realizedTradeMatches: matchSamples,
      realizedTradeMatchesLimit: 500,
    },
  };

  await mkdir(resolve("reports"), { recursive: true });
  await writeFile(resolve("reports/accounting-audit.json"), JSON.stringify(report, null, 2) + "\n");
  await writeFile(
    resolve("reports/solscan-reconciliation.csv"),
    evidence.map((row) => row.map(csvCell).join(",")).join("\n") + "\n",
  );
  console.log(JSON.stringify(report, null, 2));
}

async function backfill() {
  const args = process.argv.slice(3);
  const full = args.includes("--full");
  const dryRun = args.includes("--dry-run");
  const maxArg = args.find((item) => item.startsWith("--max-rounds="));
  const maxRounds = Math.max(1, Math.min(10000, Number(maxArg?.split("=")[1] ?? 1000)));

  const walletRows = await fetchAll(
    "select id,address,history_complete,sync_status from public.tracked_wallets order by id",
  );
  const wallets = walletRows.rows;
  if (!wallets.length) return console.log("No tracked wallets exist in Neon.");

  const activeRows = await rows(
    "select id,wallet_id,job_type,status from public.ingestion_jobs where job_type in ('wallet_sync','wallet_refresh') and status in ('queued','processing')",
  );
  const activeWallets = new Set(activeRows.map((job) => job.wallet_id));
  const runJobIds = new Set(activeRows.map((job) => job.id));
  if (full && activeRows.length) stop("Full history replay refused: active wallet jobs exist. Drain them first.");

  if (full && !dryRun) {
    for (let index = 0; index < wallets.length; index += 500) {
      const ids = wallets.slice(index, index + 500).map((wallet) => wallet.id);
      await rows(
        "update public.tracked_wallets set sync_cursor=null,latest_signature=null,refresh_cursor=null,refresh_newest_signature=null,last_refresh_at=null,indexed_transactions=0,history_complete=false,sync_status='queued',last_error=null,updated_at=now() where id = any($1::uuid[]) returning id",
        [ids],
      );
    }
  }

  const plan = wallets.filter((wallet) => !activeWallets.has(wallet.id)).map((wallet) => ({
    wallet,
    type: full || !wallet.history_complete ? "wallet_sync" : "wallet_refresh",
  }));
  if (dryRun) {
    console.log(JSON.stringify({
      mode: full ? "full-history" : "incremental-refresh",
      trackedWallets: wallets.length,
      jobsToQueue: plan.map(({ wallet, type }) => ({ address: wallet.address, type })),
    }, null, 2));
    return;
  }

  let queued = 0;
  for (const { wallet, type } of plan) {
    const inserted = await rows(
      "insert into public.ingestion_jobs(wallet_id,job_type,status,attempts,progress) values ($1,$2,'queued',0,$3::jsonb) on conflict do nothing returning id",
      [wallet.id, type, JSON.stringify({ mode: type === "wallet_sync" ? "backfill" : "refresh", requestedBy: "accounting-ops" })],
    );
    if (inserted[0]?.id) {
      runJobIds.add(inserted[0].id);
      queued += 1;
    }
  }
  console.log(JSON.stringify({
    mode: full ? "full-history" : "incremental-refresh",
    trackedWallets: wallets.length,
    queuedJobs: queued,
    skippedAlreadyActive: activeRows.length,
  }, null, 2));

  const base = (process.env.TRADER_ARENA_BASE_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/+$/, "");
  const secret = process.env.CRON_SECRET;
  if (!base || !secret) stop("Set TRADER_ARENA_BASE_URL and CRON_SECRET; the Neon-backed worker must be reachable.");

  let processed = 0;
  let rounds = 0;
  for (; rounds < maxRounds; rounds += 1) {
    const response = await fetch(base + "/api/jobs/sync", {
      headers: { authorization: "Bearer " + secret, accept: "application/json" },
      cache: "no-store",
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.ok !== true) {
      stop("Worker returned HTTP " + response.status + ": " + (data.error ?? "unknown error"));
    }
    const current = Number(data.processed ?? 0);
    processed += current;
    if (current === 0) break;
    if ((rounds + 1) % 10 === 0) {
      console.log("Worker rounds: " + (rounds + 1) + "; processed page jobs: " + processed);
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 150));
  }

  const pendingJobs = await count(
    "select count(*)::text as count from public.ingestion_jobs where job_type in ('wallet_sync','wallet_refresh') and status in ('queued','processing')",
  );
  const failedJobs = runJobIds.size
    ? await count(
        "select count(*)::text as count from public.ingestion_jobs where id = any($1::uuid[]) and status = 'failed'",
        [[...runJobIds]],
      )
    : 0;
  console.log(JSON.stringify({
    rounds, processedJobs: processed, pendingJobs, failedJobs,
    reachedMaxRounds: rounds >= maxRounds,
  }, null, 2));
  if (pendingJobs || failedJobs || rounds >= maxRounds) {
    process.exitCode = 2;
    return;
  }
  await audit();
}

function tokenSideBalances(entries, owner, mint) {
  if (!Array.isArray(entries)) return null;
  let raw = 0n;
  let decimals = null;
  let found = false;
  for (const entry of entries) {
    if (entry?.mint !== mint || entry?.owner !== owner) continue;
    const amount = entry?.uiTokenAmount?.amount;
    const scale = Number(entry?.uiTokenAmount?.decimals);
    if (!/^\d+$/.test(String(amount ?? "")) || !Number.isInteger(scale) || scale < 0 || scale > 18) {
      return null;
    }
    if (decimals !== null && decimals !== scale) return null;
    decimals = scale;
    raw += BigInt(amount);
    found = true;
  }
  return { raw, decimals, found };
}

function decimalToRaw(value, decimals) {
  const match = /^(-?)(\d+)(?:\.(\d*))?$/.exec(String(value));
  if (!match) return null;
  const fraction = match[3] ?? "";
  if (fraction.length > decimals && /[1-9]/.test(fraction.slice(decimals))) return null;
  const scale = 10n ** BigInt(decimals);
  const fractionRaw = BigInt(fraction.slice(0, decimals).padEnd(decimals, "0") || "0");
  const raw = BigInt(match[2]) * scale + fractionRaw;
  return match[1] === "-" ? -raw : raw;
}

async function fetchHeliusTransaction(signature, apiKey) {
  const response = await fetch("https://mainnet.helius-rpc.com/?api-key=" + encodeURIComponent(apiKey), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: "trader-arena-chain-audit",
      method: "getTransaction",
      params: [signature, {
        encoding: "jsonParsed",
        commitment: "confirmed",
        maxSupportedTransactionVersion: 0,
      }],
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(25000),
  });
  if (!response.ok) throw new Error("Helius getTransaction returned HTTP " + response.status);
  const payload = await response.json();
  if (payload.error) throw new Error(payload.error.message ?? "Helius transaction request failed");
  return payload.result ?? null;
}

async function fetchSolscanTransaction(signature, apiKey) {
  const requestUrl = new URL("https://pro-api.solscan.io/v2.0/transaction/detail");
  requestUrl.searchParams.set("tx", signature);
  const response = await fetch(requestUrl, {
    headers: { accept: "application/json", token: apiKey },
    cache: "no-store",
    signal: AbortSignal.timeout(25000),
  });
  if (!response.ok) throw new Error("Solscan transaction detail returned HTTP " + response.status);
  const payload = await response.json();
  if (payload.success !== true || !payload.data) {
    throw new Error(payload.errors?.message ?? "Solscan returned no transaction detail.");
  }
  return payload.data;
}

function solscanTokenDelta(data, owner, mint) {
  if (!Array.isArray(data?.token_bal_change)) return null;
  let raw = 0n;
  let decimals = null;
  let found = false;
  for (const entry of data.token_bal_change) {
    if (entry?.token_address !== mint) continue;
    const owners = [entry.owner, entry.pre_owner, entry.post_owner];
    if (!owners.includes(owner)) continue;
    if (entry.pre_balance === undefined || entry.pre_balance === null ||
        entry.post_balance === undefined || entry.post_balance === null) return null;
    const pre = String(entry.pre_balance);
    const post = String(entry.post_balance);
    const scale = Number(entry.decimals);
    if (!/^\d+$/.test(pre) || !/^\d+$/.test(post) ||
        !Number.isInteger(scale) || scale < 0 || scale > 18) return null;
    if (decimals !== null && decimals !== scale) return null;
    decimals = scale;
    raw += BigInt(post) - BigInt(pre);
    found = true;
  }
  return found ? { raw, decimals } : null;
}

function parseSolscanFeeLamports(data) {
  const fee = data?.fee;
  if (typeof fee !== "number" || !Number.isSafeInteger(fee) || fee < 0) return null;
  return BigInt(fee);
}

async function verifyChain() {
  const apiKey = process.env.HELIUS_API_KEY;
  if (!apiKey) stop("Set HELIUS_API_KEY before running the independent chain audit.");
  const args = process.argv.slice(3);
  const withSolscan = args.includes("--with-solscan");
  const solscanKey = process.env.SOLSCAN_API_KEY;
  if (withSolscan && !solscanKey) stop("Set SOLSCAN_API_KEY before using --with-solscan.");
  const limitArg = args.find((item) => item.startsWith("--limit="));
  const limit = Math.max(1, Math.min(200, Number(limitArg?.split("=")[1] ?? 50)));

  const [walletRows, events, matchRows] = await Promise.all([
    rows("select id,address from public.tracked_wallets"),
    rows(
      "select wallet_id,signature,kind,mint,token_amount,block_time from public.swaps where kind in ('buy','sell','transfer_in','transfer_out') order by block_time desc limit $1",
      [limit],
    ),
    rows(
      "select wallet_id,mint,quantity,entry_unit_cost_usd,cost_basis_usd,gross_proceeds_usd,exit_fee_usd,net_proceeds_usd,realized_pnl_usd,buy_signature,sell_signature,closed_at from public.realized_trade_matches order by closed_at desc limit $1",
      [Math.min(limit * 2, 400)],
    ),
  ]);

  const fifoMathChecks = matchRows.map((match) => {
    const quantity = decimalToRaw(match.quantity, 24);
    const unitCost = decimalToRaw(match.entry_unit_cost_usd, 24);
    const costBasis = decimalToRaw(match.cost_basis_usd, 24);
    const grossProceeds = decimalToRaw(match.gross_proceeds_usd, 24);
    const exitFee = decimalToRaw(match.exit_fee_usd, 24);
    const netProceeds = decimalToRaw(match.net_proceeds_usd, 24);
    const realizedPnl = decimalToRaw(match.realized_pnl_usd, 24);
    const unavailable = [quantity, unitCost, costBasis, grossProceeds, exitFee, netProceeds, realizedPnl].some((value) => value === null);
    if (unavailable) {
      return {
        status: "inconclusive",
        buySignature: match.buy_signature,
        sellSignature: match.sell_signature,
        reason: "One or more FIFO match amounts are missing or exceed 24-decimal unit-cost precision.",
      };
    }
    const scale = 10n ** 24n;
    const expectedBasis = (unitCost * quantity) / scale;
    const expectedNet = grossProceeds - exitFee;
    const expectedPnl = expectedNet - costBasis;
    const near = (left, right) => (left >= right ? left - right : right - left) <= 1000000n;
    const basisOk = near(expectedBasis, costBasis);
    const netOk = near(expectedNet, netProceeds);
    const pnlOk = near(expectedPnl, realizedPnl);
    return {
      status: basisOk && netOk && pnlOk ? "match" : "mismatch",
      buySignature: match.buy_signature,
      sellSignature: match.sell_signature,
      costBasisMathOk: basisOk,
      netProceedsMathOk: netOk,
      realizedPnlMathOk: pnlOk,
      solscanBuyUrl: explorer(match.buy_signature),
      solscanSellUrl: explorer(match.sell_signature),
    };
  });

  const walletById = new Map(walletRows.map((wallet) => [wallet.id, wallet.address]));
  const signatures = [...new Set(events.map((event) => event.signature))];
  const storedTransactions = signatures.length
    ? await rows(
        "select wallet_id,signature,fee_lamports from public.transactions where signature = any($1::text[])",
        [signatures],
      )
    : [];
  const feeByKey = new Map(storedTransactions.map((row) => [
    row.wallet_id + ":" + row.signature,
    row.fee_lamports,
  ]));
  const results = [];

  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    const owner = walletById.get(event.wallet_id);
    if (!owner) {
      results.push({
        signature: event.signature, status: "inconclusive",
        solscanStatus: withSolscan ? "inconclusive" : "not_requested",
        reason: "Tracked wallet address is missing.",
      });
      continue;
    }
    try {
      const transaction = await fetchHeliusTransaction(event.signature, apiKey);
      if (!transaction?.meta) {
        results.push({
          walletAddress: owner, signature: event.signature,
          status: "inconclusive",
          solscanStatus: withSolscan ? "inconclusive" : "not_requested",
          reason: "Helius did not return transaction metadata.",
          solscanUrl: explorer(event.signature),
        });
        continue;
      }

      const pre = tokenSideBalances(transaction.meta.preTokenBalances, owner, event.mint);
      const post = tokenSideBalances(transaction.meta.postTokenBalances, owner, event.mint);
      const scale = post?.decimals ?? pre?.decimals;
      let amountMatch = false;
      let heliusDelta = null;
      let amountReason = "Wallet token balance delta is unavailable from Helius metadata.";
      if (scale !== null && scale !== undefined && (pre?.found || post?.found)) {
        const before = pre?.raw ?? 0n;
        const after = post?.raw ?? 0n;
        const delta = after - before;
        heliusDelta = delta;
        const parsed = decimalToRaw(event.token_amount, scale);
        const absoluteDelta = delta < 0n ? -delta : delta;
        const absoluteParsed = parsed === null ? null : (parsed < 0n ? -parsed : parsed);
        const expectedPositive = event.kind === "buy" || event.kind === "transfer_in";
        const signMatch = delta !== 0n && (expectedPositive ? delta > 0n : delta < 0n);
        amountMatch = absoluteParsed !== null && absoluteDelta >= absoluteParsed - 1n &&
          absoluteDelta <= absoluteParsed + 1n && signMatch;
        amountReason = amountMatch
          ? "Parsed token amount and direction match the raw wallet balance delta within one base unit."
          : "Parsed " + event.token_amount + " " + event.mint + "; Helius owner balance delta is " +
            delta.toString() + " raw units at " + scale + " decimals.";
      }

      const rawFee = transaction.meta.fee === undefined || transaction.meta.fee === null
        ? null : String(transaction.meta.fee);
      const storedFee = feeByKey.get(event.wallet_id + ":" + event.signature);
      const feeMatch = rawFee !== null && storedFee !== null && storedFee !== undefined &&
        /^\d+$/.test(String(storedFee)) && BigInt(rawFee) === BigInt(String(storedFee));

      let solscanStatus = "not_requested";
      let solscanTokenDeltaRaw = null;
      let solscanFeeLamports = null;
      if (withSolscan) {
        try {
          const solscanTransaction = await fetchSolscanTransaction(event.signature, solscanKey);
          const solscanDelta = solscanTokenDelta(solscanTransaction, owner, event.mint);
          const feeFromSolscan = parseSolscanFeeLamports(solscanTransaction);
          solscanTokenDeltaRaw = solscanDelta?.raw.toString() ?? null;
          solscanFeeLamports = feeFromSolscan?.toString() ?? null;
          const sameTokenDelta = solscanTransaction.status === 1 && solscanDelta !== null &&
            heliusDelta !== null && solscanDelta.decimals === scale && solscanDelta.raw === heliusDelta;
          const comparable = solscanDelta !== null && feeFromSolscan !== null &&
            heliusDelta !== null && rawFee !== null && scale !== null && scale !== undefined;
          const sameFee = feeFromSolscan !== null && rawFee !== null &&
            /^\d+$/.test(rawFee) && feeFromSolscan === BigInt(rawFee);
          solscanStatus = !comparable ? "inconclusive"
            : sameTokenDelta && sameFee ? "match" : "mismatch";
        } catch (error) {
          solscanStatus = "inconclusive";
          amountReason += " Solscan API: " + (error instanceof Error ? error.message : String(error));
        }
      }

      let status = "inconclusive";
      if (amountMatch && feeMatch) status = "match";
      else if (scale !== null && scale !== undefined && (pre?.found || post?.found)) {
        status = !amountMatch && !feeMatch ? "amount_and_fee_mismatch"
          : !amountMatch ? "amount_mismatch" : "fee_mismatch";
      }
      results.push({
        walletAddress: owner,
        kind: event.kind,
        mint: event.mint,
        parsedTokenAmount: event.token_amount,
        heliusTokenDeltaRaw: scale === null || scale === undefined ? null
          : ((post?.raw ?? 0n) - (pre?.raw ?? 0n)).toString(),
        tokenDecimals: scale ?? null,
        storedFeeLamports: storedFee ?? null,
        heliusFeeLamports: rawFee,
        amountMatch,
        feeMatch,
        status,
        solscanStatus,
        solscanTokenDeltaRaw,
        solscanFeeLamports,
        reason: amountReason,
        signature: event.signature,
        solscanUrl: explorer(event.signature),
      });
    } catch (error) {
      results.push({
        walletAddress: owner,
        signature: event.signature,
        status: "inconclusive",
        solscanStatus: withSolscan ? "inconclusive" : "not_requested",
        reason: error instanceof Error ? error.message : String(error),
        solscanUrl: explorer(event.signature),
      });
    }

    if (index + 1 < events.length) {
      await new Promise((resolvePromise) => setTimeout(resolvePromise, withSolscan ? 300 : 120));
    }
  }

  const summary = {
    generatedAt: new Date().toISOString(),
    database: new URL(databaseUrl).host,
    provider: "Helius getTransaction JSON-RPC" + (withSolscan ? " + Solscan Pro API" : ""),
    solscanApiRequested: withSolscan,
    sampleSize: events.length,
    matched: results.filter((result) => result.status === "match").length,
    mismatched: results.filter((result) => result.status.includes("mismatch")).length,
    inconclusive: results.filter((result) => result.status === "inconclusive").length,
    solscanMatches: results.filter((result) => result.solscanStatus === "match").length,
    solscanMismatches: results.filter((result) => result.solscanStatus === "mismatch").length,
    solscanInconclusive: results.filter((result) => result.solscanStatus === "inconclusive").length,
    fifoPnlMath: {
      checkedMatches: fifoMathChecks.length,
      matched: fifoMathChecks.filter((result) => result.status === "match").length,
      mismatched: fifoMathChecks.filter((result) => result.status === "mismatch").length,
      inconclusive: fifoMathChecks.filter((result) => result.status === "inconclusive").length,
      results: fifoMathChecks,
    },
    scope: "Raw wallet-owned token balance deltas/network fees are compared with Helius; FIFO match arithmetic checks cost basis, net proceeds and realized PnL. USD execution price still requires independent price review.",
    solscanVerification: withSolscan
      ? "Solscan Pro API transaction details were requested. Match counts compare wallet-owned token balance deltas and network fees against Helius."
      : "Solscan API was not requested. Explorer links are supplied for manual review.",
    results,
  };

  await mkdir(resolve("reports"), { recursive: true });
  await writeFile(resolve("reports/chain-reconciliation.json"), JSON.stringify(summary, null, 2) + "\n");
  console.log(JSON.stringify(summary, null, 2));
  if (summary.mismatched > 0 || summary.inconclusive > 0 || summary.sampleSize === 0 ||
      summary.fifoPnlMath.mismatched > 0 || summary.fifoPnlMath.inconclusive > 0 ||
      summary.solscanMismatches > 0 || summary.solscanInconclusive > 0 ||
      summary.fifoPnlMath.checkedMatches === 0) {
    process.exitCode = 1;
  }
}

async function main() {
  const command = process.argv[2];
  if (command === "verify") return verify();
  if (command === "audit") return audit();
  if (command === "verify-chain") return verifyChain();
  if (command === "backfill") return backfill();
  console.log("Commands: verify | audit | verify-chain [--limit=N] [--with-solscan] | backfill [--dry-run] [--max-rounds=N] | backfill --full");
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  if (pool) await pool.end();
}
