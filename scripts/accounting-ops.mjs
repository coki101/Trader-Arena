import { loadEnvConfig } from "@next/env";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

loadEnvConfig(process.cwd());

const PAGE = 1000;
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

function stop(message) {
  throw new Error(message);
}

function dbClient() {
  if (!url || !key) stop("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local.");
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function checked(label, result) {
  if (result.error) stop(label + ": " + result.error.message);
  return result;
}

async function rows(db, table, columns, { order = "id", ascending = true, max = 100000, filter } = {}) {
  const values = [];
  for (let offset = 0; offset < max; offset += PAGE) {
    const size = Math.min(PAGE, max - offset);
    let query = db.from(table).select(columns).order(order, { ascending }).range(offset, offset + size - 1);
    if (filter) query = filter(query);
    const page = checked("Read " + table, await query).data ?? [];
    values.push(...page);
    if (page.length < size) return { values, capped: false };
  }
  return { values, capped: true };
}

async function count(db, table, filter) {
  let query = db.from(table).select("id", { count: "exact", head: true });
  if (filter) query = filter(query);
  return checked("Count " + table, await query).count ?? 0;
}

async function verify() {
  const db = dbClient();
  const checks = [];
  async function probe(label, table, columns) {
    const response = await db.from(table).select(columns).limit(0);
    checks.push({ label, ok: !response.error, detail: response.error?.message ?? "available" });
  }
  await probe("007 reconciliation table", "accounting_reconciliation", "id,wallet_id,accounting_version,event_count,unsupported_swap_count,status,warnings,created_at");
  await probe("007 valuation columns", "trading_positions", "current_price_source,current_price_observed_at,unrealized_pnl_usd");
  await probe("008 realized trade ledger", "realized_trade_matches", "id,wallet_id,mint,buy_signature,sell_signature,quantity,realized_pnl_usd,accounting_version");
  await probe("008 swaps leg index", "swaps", "id,signature,leg_index");
  await probe("008 lot leg index", "position_lots", "id,source_signature,source_leg_index");
  await probe("009 transaction normalization audit", "transactions", "normalization_status,normalization_reason,normalization_checked_at,parser_version");
  await probe("009 reconciliation gap count", "accounting_reconciliation", "unparsed_transaction_count");
  await probe("009 metrics gap count", "trader_metrics", "unparsed_transactions_count");

  const migration008Ready = checks.filter((entry) => entry.label.startsWith("008")).every((entry) => entry.ok);
  if (migration008Ready) {
    const rpc = await db.rpc("replace_wallet_accounting", {
      p_wallet_id: randomUUID(),
      p_positions: [],
      p_lots: [],
      p_realized_matches: [],
    });
    checks.push({
      label: "008 atomic RPC no-op probe",
      ok: !rpc.error,
      detail: rpc.error?.message ?? "service-role call accepted without targeting wallet data",
    });
  } else {
    checks.push({ label: "008 atomic RPC no-op probe", ok: false, detail: "Schema probe failed; RPC not called." });
  }

  const report = {
    project: new URL(url).host,
    generatedAt: new Date().toISOString(),
    ok: checks.every((entry) => entry.ok),
    checks,
  };
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
}

function csv(value) {
  return '"' + String(value ?? "").replaceAll('"', '""') + '"';
}
function explorer(signature) {
  return "https://solscan.io/tx/" + encodeURIComponent(signature);
}

async function audit() {
  const db = dbClient();
  const [
    walletRows, unsupported, missingQuotes, missingFees, missingPrices, unknownBasis, unparsed,
    transactions, swaps, quoteSamples, feeSamples, swapSamples, priceSamples,
    basisSamples, unparsedSamples, matchRows, reconciliationRows,
  ] = await Promise.all([
    rows(db, "tracked_wallets", "id,address,sync_status,history_complete,indexed_transactions,last_synced_at,last_error"),
    count(db, "swaps", (q) => q.eq("kind", "swap")),
    count(db, "swaps", (q) => q.in("kind", ["buy", "sell"]).is("quote_value_usd", null)),
    count(db, "swaps", (q) => q.in("kind", ["buy", "sell"]).is("fee_usd", null)),
    count(db, "trading_positions", (q) => q.gt("quantity", "0").is("current_price_usd", null)),
    count(db, "trading_positions", (q) => q.gt("quantity", "0").gt("unknown_basis_quantity", "0")),
    count(db, "transactions", (q) => q.eq("succeeded", true).neq("normalization_status", "normalized")),
    count(db, "transactions", (q) => q.eq("succeeded", true)),
    count(db, "swaps"),
    db.from("swaps").select("wallet_id,signature,kind,mint,token_amount,quote_asset,quote_amount,quote_value_usd,fee_usd,block_time")
      .in("kind", ["buy", "sell"]).is("quote_value_usd", null).order("block_time", { ascending: false }).limit(50),
    db.from("swaps").select("wallet_id,signature,kind,mint,token_amount,quote_asset,quote_amount,quote_value_usd,fee_usd,block_time")
      .in("kind", ["buy", "sell"]).is("fee_usd", null).order("block_time", { ascending: false }).limit(50),
    db.from("swaps").select("wallet_id,signature,kind,mint,token_amount,quote_asset,quote_amount,quote_value_usd,fee_usd,block_time")
      .eq("kind", "swap").order("block_time", { ascending: false }).limit(50),
    db.from("trading_positions").select("wallet_id,mint,quantity,current_price_usd,current_price_source,current_price_observed_at")
      .gt("quantity", "0").is("current_price_usd", null).limit(50),
    db.from("trading_positions").select("wallet_id,mint,quantity,known_cost_basis_usd,unknown_basis_quantity")
      .gt("quantity", "0").gt("unknown_basis_quantity", "0").limit(50),
    db.from("transactions").select("wallet_id,signature,block_time,normalization_status,normalization_reason")
      .eq("succeeded", true).neq("normalization_status", "normalized")
      .order("block_time", { ascending: false }).limit(50),
    db.from("realized_trade_matches").select("wallet_id,mint,buy_signature,sell_signature,quantity,cost_basis_usd,net_proceeds_usd,realized_pnl_usd,closed_at")
      .order("closed_at", { ascending: false }).limit(500),
    rows(db, "accounting_reconciliation",
      "wallet_id,accounting_version,event_count,unsupported_swap_count,unparsed_transaction_count,unmatched_sale_quantity,unknown_basis_sold_quantity,unmatched_transfer_out_quantity,status,warnings,created_at",
      { order: "created_at", ascending: false, max: 10000 }),
  ]);

  for (const [label, result] of [
    ["Missing quote samples", quoteSamples], ["Missing fee samples", feeSamples],
    ["Unsupported swap samples", swapSamples], ["Missing price samples", priceSamples],
    ["Unknown basis samples", basisSamples], ["Unnormalized transaction samples", unparsedSamples],
    ["Realized matches", matchRows],
  ]) checked(label, result);

  const wallets = walletRows.values;
  const walletById = new Map(wallets.map((w) => [w.id, w.address]));
  const statusCounts = {};
  for (const wallet of wallets) statusCounts[wallet.sync_status] = (statusCounts[wallet.sync_status] ?? 0) + 1;

  const latest = new Map();
  for (const row of reconciliationRows.values) {
    if (!latest.has(row.wallet_id)) latest.set(row.wallet_id, row);
  }
  const unreconciled = wallets.filter((wallet) => {
    const report = latest.get(wallet.id);
    return !report || report.status !== "complete";
  }).map((wallet) => {
    const report = latest.get(wallet.id);
    return {
      address: wallet.address,
      syncStatus: wallet.sync_status,
      historyComplete: wallet.history_complete,
      reconciliationStatus: report?.status ?? "missing",
      eventCount: report?.event_count ?? 0,
      unsupportedSwapCount: report?.unsupported_swap_count ?? 0,
      unparsedTransactionCount: report?.unparsed_transaction_count ?? 0,
      unmatchedSaleQuantity: report?.unmatched_sale_quantity ?? "0",
      unknownBasisSoldQuantity: report?.unknown_basis_sold_quantity ?? "0",
      unmatchedTransferOutQuantity: report?.unmatched_transfer_out_quantity ?? "0",
      warnings: report?.warnings ?? ["No accounting reconciliation record found."],
    };
  });

  const evidence = [["wallet_address", "record_type", "mint", "quantity", "signature", "solscan_url", "accounting_note"]];
  for (const row of quoteSamples.data ?? []) evidence.push([
    walletById.get(row.wallet_id) ?? row.wallet_id, row.kind, row.mint, row.token_amount,
    row.signature, explorer(row.signature), "Missing historical USD quote; proceeds or acquisition basis cannot be treated as fully priced.",
  ]);
  for (const row of feeSamples.data ?? []) evidence.push([
    walletById.get(row.wallet_id) ?? row.wallet_id, row.kind, row.mint, row.token_amount,
    row.signature, explorer(row.signature), "Missing USD fee conversion; net proceeds or acquisition cost may be incomplete.",
  ]);
  for (const row of swapSamples.data ?? []) evidence.push([
    walletById.get(row.wallet_id) ?? row.wallet_id, "unsupported_swap", row.mint, row.token_amount,
    row.signature, explorer(row.signature), "Unsupported token-to-token or multi-leg swap excluded from FIFO.",
  ]);
  for (const row of unparsedSamples.data ?? []) evidence.push([
    walletById.get(row.wallet_id) ?? row.wallet_id, "normalization_" + row.normalization_status, "",
    "", row.signature, explorer(row.signature), row.normalization_reason ?? "No parser diagnostic was recorded.",
  ]);
  for (const row of matchRows.data ?? []) {
    evidence.push([
      walletById.get(row.wallet_id) ?? row.wallet_id, "buy_match", row.mint, row.quantity,
      row.buy_signature, explorer(row.buy_signature), "FIFO entry; cost basis USD " + row.cost_basis_usd,
    ]);
    evidence.push([
      walletById.get(row.wallet_id) ?? row.wallet_id, "sell_match", row.mint, row.quantity,
      row.sell_signature, explorer(row.sell_signature), "FIFO exit; net proceeds USD " + row.net_proceeds_usd + "; realized PnL USD " + row.realized_pnl_usd,
    ]);
  }

  const report = {
    generatedAt: new Date().toISOString(),
    database: new URL(url).host,
    trackedWallets: wallets.length,
    walletSyncStatus: statusCounts,
    historyIncompleteWallets: wallets.filter((w) => !w.history_complete).map((w) => w.address),
    accountingQuality: {
      unsupportedSwapEvents: unsupported,
      buySellEventsMissingHistoricalUsdQuote: missingQuotes,
      buySellEventsMissingUsdFee: missingFees,
      openPositionsMissingCurrentPrice: missingPrices,
      openPositionsWithUnknownAcquisitionBasis: unknownBasis,
      successfulTransactionsNotNormalized: unparsed,
      successfulTransactions: transactions,
      normalizedActivityRows: swaps,
      walletsWithIncompleteOrMissingReconciliation: unreconciled.length,
      reconciliationHistoryTruncated: reconciliationRows.capped,
      reconciliationRowsInspected: reconciliationRows.values.length,
    },
    walletsWithIncompleteOrMissingReconciliation: unreconciled,
    solscanEvidence: {
      csvPath: "reports/solscan-reconciliation.csv",
      rows: evidence.length - 1,
      requiresManualOnChainCrossCheck: true,
      recentMatchSampleLimit: 500,
      missingDataSampleLimit: 50,
      note: "Explorer links are evidence only. This report does not claim independent Solscan API verification.",
    },
    samples: {
      missingHistoricalUsdQuotes: quoteSamples.data ?? [],
      missingUsdFees: feeSamples.data ?? [],
      unsupportedSwaps: swapSamples.data ?? [],
      openPositionsMissingPrice: priceSamples.data ?? [],
      openPositionsUnknownBasis: basisSamples.data ?? [],
      successfulTransactionsNotNormalized: unparsedSamples.data ?? [],
      realizedTradeMatches: matchRows.data ?? [],
      realizedTradeMatchesLimit: 500,
    },
  };
  await mkdir(resolve("reports"), { recursive: true });
  await writeFile(resolve("reports/accounting-audit.json"), JSON.stringify(report, null, 2) + "\n");
  await writeFile(resolve("reports/solscan-reconciliation.csv"),
    evidence.map((row) => row.map(csv).join(",")).join("\n") + "\n");
  console.log(JSON.stringify(report, null, 2));
}

async function backfill() {
  const db = dbClient();
  const args = process.argv.slice(3);
  const full = args.includes("--full");
  const dryRun = args.includes("--dry-run");
  const maxArg = args.find((item) => item.startsWith("--max-rounds="));
  const maxRounds = Math.max(1, Math.min(10000, Number(maxArg?.split("=")[1] ?? 1000)));
  const walletRows = await rows(db, "tracked_wallets", "id,address,history_complete,sync_status");
  const wallets = walletRows.values;
  if (!wallets.length) return console.log("No tracked wallets exist in Supabase.");

  const activeRows = await rows(db, "ingestion_jobs", "id,wallet_id,job_type,status", {
    filter: (q) => q.in("job_type", ["wallet_sync", "wallet_refresh"]).in("status", ["queued", "processing"]),
  });
  const activeWallets = new Set(activeRows.values.map((job) => job.wallet_id));
  const runJobIds = new Set(activeRows.values.map((job) => job.id));
  if (full && activeRows.values.length) stop("Full history replay refused: active wallet jobs exist. Drain them first.");

  if (full && !dryRun) {
    for (let i = 0; i < wallets.length; i += 500) {
      const ids = wallets.slice(i, i + 500).map((wallet) => wallet.id);
      checked("Reset full-history cursors", await db.from("tracked_wallets").update({
        sync_cursor: null, latest_signature: null, refresh_cursor: null,
        refresh_newest_signature: null, last_refresh_at: null,
        indexed_transactions: 0, history_complete: false, sync_status: "queued",
        last_error: null, updated_at: new Date().toISOString(),
      }).in("id", ids));
    }
  }

  const plan = wallets.filter((wallet) => !activeWallets.has(wallet.id)).map((wallet) => ({
    wallet, type: full || !wallet.history_complete ? "wallet_sync" : "wallet_refresh",
  }));
  if (dryRun) {
    console.log(JSON.stringify({ mode: full ? "full-history" : "incremental-refresh", wallets: wallets.length,
      jobsToQueue: plan.map(({ wallet, type }) => ({ address: wallet.address, type })) }, null, 2));
    return;
  }

  let queued = 0;
  for (const { wallet, type } of plan) {
    const inserted = await db.from("ingestion_jobs").insert({
      wallet_id: wallet.id, job_type: type, status: "queued", attempts: 0,
      progress: { mode: type === "wallet_sync" ? "backfill" : "refresh", requestedBy: "accounting-ops" },
    }).select("id").single();
    if (inserted.error?.code === "23505") continue;
    checked("Queue wallet " + wallet.address, inserted);
    runJobIds.add(inserted.data.id);
    queued += 1;
  }
  console.log(JSON.stringify({ mode: full ? "full-history" : "incremental-refresh", trackedWallets: wallets.length,
    queuedJobs: queued, skippedAlreadyActive: activeRows.values.length }, null, 2));

  const base = (process.env.TRADER_ARENA_BASE_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/+$/, "");
  const secret = process.env.CRON_SECRET;
  if (!base || !secret) stop("Set TRADER_ARENA_BASE_URL and CRON_SECRET; the worker must be reachable.");
  let processed = 0;
  let rounds = 0;
  for (; rounds < maxRounds; rounds += 1) {
    const response = await fetch(base + "/api/jobs/sync", {
      headers: { authorization: "Bearer " + secret, accept: "application/json" }, cache: "no-store",
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.ok !== true) stop("Worker returned HTTP " + response.status + ": " + (data.error ?? "unknown error"));
    const current = Number(data.processed ?? 0);
    processed += current;
    if (current === 0) break;
    if ((rounds + 1) % 10 === 0) console.log("Worker rounds: " + (rounds + 1) + "; processed page jobs: " + processed);
  }

  const pending = await count(db, "ingestion_jobs", (q) =>
    q.in("job_type", ["wallet_sync", "wallet_refresh"]).in("status", ["queued", "processing"]));
  const failed = runJobIds.size
    ? await count(db, "ingestion_jobs", (q) => q.in("id", [...runJobIds]).eq("status", "failed"))
    : 0;
  console.log(JSON.stringify({ rounds, processedJobs: processed, pendingJobs: pending, failedJobs: failed,
    reachedMaxRounds: rounds >= maxRounds }, null, 2));
  if (pending || failed || rounds >= maxRounds) {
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
  const db = dbClient();
  const apiKey = process.env.HELIUS_API_KEY;
  if (!apiKey) stop("Set HELIUS_API_KEY before running the independent chain audit.");
  const args = process.argv.slice(3);
  const withSolscan = args.includes("--with-solscan");
  const solscanKey = process.env.SOLSCAN_API_KEY;
  if (withSolscan && !solscanKey) stop("Set SOLSCAN_API_KEY before using --with-solscan.");
  const limitArg = args.find((item) => item.startsWith("--limit="));
  const limit = Math.max(1, Math.min(200, Number(limitArg?.split("=")[1] ?? 50)));
  const [walletRows, eventResult, matchResult] = await Promise.all([
    rows(db, "tracked_wallets", "id,address"),
    db.from("swaps").select("wallet_id,signature,kind,mint,token_amount,block_time")
      .in("kind", ["buy", "sell", "transfer_in", "transfer_out"])
      .order("block_time", { ascending: false }).limit(limit),
    db.from("realized_trade_matches").select("wallet_id,mint,quantity,entry_unit_cost_usd,cost_basis_usd,gross_proceeds_usd,exit_fee_usd,net_proceeds_usd,realized_pnl_usd,buy_signature,sell_signature,closed_at")
      .order("closed_at", { ascending: false }).limit(Math.min(limit * 2, 400)),
  ]);
  checked("Read normalized events for chain audit", eventResult);
  checked("Read realized matches for PnL arithmetic audit", matchResult);
  const events = eventResult.data ?? [];
  const fifoMathChecks = (matchResult.data ?? []).map((match) => {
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
        reason: "One or more FIFO match amounts are missing or exceed the 24-decimal unit-cost precision.",
      };
    }
    const scale = 10n ** 24n;
    const expectedBasis = (unitCost * quantity) / scale;
    const expectedNet = grossProceeds - exitFee;
    const expectedPnl = expectedNet - costBasis;
    // Match money at 24 decimals; NUMERIC(38,18) columns round to 18 decimals.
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
  const walletById = new Map(walletRows.values.map((wallet) => [wallet.id, wallet.address]));
  const signatures = [...new Set(events.map((event) => event.signature))];
  const storedTransactions = signatures.length
    ? checked("Read stored transaction fees", await db.from("transactions")
        .select("wallet_id,signature,fee_lamports").in("signature", signatures)).data ?? []
    : [];
  const feeByKey = new Map(storedTransactions.map((row) => [row.wallet_id + ":" + row.signature, row.fee_lamports]));
  const results = [];

  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    const owner = walletById.get(event.wallet_id);
    if (!owner) {
      results.push({ signature: event.signature, status: "inconclusive", solscanStatus: withSolscan ? "inconclusive" : "not_requested", reason: "Tracked wallet address is missing." });
      continue;
    }
    try {
      const transaction = await fetchHeliusTransaction(event.signature, apiKey);
      if (!transaction?.meta) {
        results.push({
          walletAddress: owner, signature: event.signature, status: "inconclusive",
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
  console.log("Commands: verify | audit | verify-chain [--limit=N] | backfill [--dry-run] [--max-rounds=N] | backfill --full");
}
main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
