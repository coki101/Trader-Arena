import { parseWalletTx } from "@blixtrade/solana-wallet-tracker";
import { getAdminSupabase } from "@/lib/supabase/admin";
import { fetchWalletHistory, isSuccessfulHeliusTransaction, type HeliusTransaction } from "@/providers/helius";
import { getHistoricalSolUsd } from "@/providers/birdeye";
import { calculateFifo, type AccountingTrade } from "@/modules/accounting/fifo";
import { valueWalletPortfolio } from "@/modules/accounting/valuation";
import { scoreTrader } from "@/modules/reputation/score";
import { isSolanaAddress } from "@/modules/wallets/address";
import { decimal, decimalCompare, decimalDiv, decimalMul } from "@/lib/decimal";

type TrackedWallet = {
  id: string;
  address: string;
  sync_cursor: string | null;
  indexed_transactions: number;
  history_complete: boolean;
  latest_signature: string | null;
  refresh_cursor: string | null;
  refresh_newest_signature: string | null;
  last_refresh_at: string | null;
};

function numeric(value: unknown): number | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function signatureOf(tx: HeliusTransaction): string | null {
  return tx.transaction?.signatures?.[0] ?? tx.signature ?? null;
}

function decimalString(value: unknown): string | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (typeof value === "number" && !Number.isFinite(value)) return null;
  try { return decimal(value); } catch { return null; }
}


function hasMultipleWalletTokenMintsChanged(tx: HeliusTransaction, walletAddress: string): boolean {
  const preEntries = tx.meta?.preTokenBalances;
  const postEntries = tx.meta?.postTokenBalances;
  if (!Array.isArray(preEntries) || !Array.isArray(postEntries)) return false;

  function totals(entries: unknown[]): Map<string, { amount: bigint; decimals: number }> {
    const result = new Map<string, { amount: bigint; decimals: number }>();
    for (const raw of entries) {
      if (!raw || typeof raw !== "object") continue;
      const entry = raw as {
        owner?: unknown;
        mint?: unknown;
        uiTokenAmount?: { amount?: unknown; decimals?: unknown };
      };
      if (entry.owner !== walletAddress || typeof entry.mint !== "string") continue;
      const amount = entry.uiTokenAmount?.amount;
      const decimals = entry.uiTokenAmount?.decimals;
      if (typeof amount !== "string" || !/^\\d+$/.test(amount) ||
          typeof decimals !== "number" || !Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
        continue;
      }
      const previous = result.get(entry.mint);
      if (previous && previous.decimals !== decimals) continue;
      result.set(entry.mint, {
        amount: (previous?.amount ?? 0n) + BigInt(amount),
        decimals,
      });
    }
    return result;
  }

  const before = totals(preEntries);
  const after = totals(postEntries);
  const changedMints = new Set([...before.keys(), ...after.keys()]);
  let changedCount = 0;
  for (const mint of changedMints) {
    const pre = before.get(mint);
    const post = after.get(mint);
    const decimals = post?.decimals ?? pre?.decimals;
    if (decimals === undefined) continue;
    const delta = (post?.amount ?? 0n) - (pre?.amount ?? 0n);
    if (delta !== 0n) changedCount += 1;
    if (changedCount > 1) return true;
  }
  return false;
}

async function quoteValueUsd(quote: string, amount: string, blockTime: number): Promise<string | null> {
  if (!amount || decimalCompare(amount, "0") <= 0) return null;
  if (["USD", "USDC", "USDT", "USDS", "PYUSD"].includes(quote.toUpperCase())) return amount;
  if (quote.toUpperCase() !== "SOL") return null;
  const solPrice = await getHistoricalSolUsd(blockTime);
  return solPrice ? decimalMul(amount, String(solPrice)) : null;
}

async function feeValueUsd(feeSol: string | null, blockTime: number): Promise<string | null> {
  if (feeSol === null || decimalCompare(feeSol, "0") < 0) return null;
  if (feeSol === "0") return "0";
  const solPrice = await getHistoricalSolUsd(blockTime);
  return solPrice ? decimalMul(feeSol, String(solPrice)) : null;
}

export async function rebuildWalletAccounting(walletId: string, historyComplete: boolean) {
  const db = getAdminSupabase();
  const rows: Array<{
    signature: string;
    leg_index: number;
    kind: string;
    mint: string;
    token_amount: number | string;
    quote_value_usd: number | string | null;
    fee_usd: number | string | null;
    block_time: string;
  }> = [];
  const pageSize = 1000;
  const maxReplayTrades = 50000;
  let replayComplete = false;

  for (let offset = 0; offset < maxReplayTrades; offset += pageSize) {
    const { data: page, error } = await db
      .from("swaps")
      .select("signature,leg_index,kind,mint,token_amount,quote_value_usd,fee_usd,block_time")
      .eq("wallet_id", walletId)
      .in("kind", ["buy", "sell", "transfer_in", "transfer_out"])
      .order("block_time", { ascending: true })
      .order("signature", { ascending: true })
      .range(offset, offset + pageSize - 1);

    if (error) throw new Error(`Could not load wallet accounting events: ${error.message}`);
    const batch = page ?? [];
    rows.push(...batch);
    if (batch.length < pageSize) {
      replayComplete = true;
      break;
    }
  }

  const { count: unsupportedSwapCount, error: swapCountError } = await db
    .from("swaps")
    .select("id", { count: "exact", head: true })
    .eq("wallet_id", walletId)
    .eq("kind", "swap");
  if (swapCountError) throw new Error(`Could not count unsupported swap events: ${swapCountError.message}`);

  const { count: unparsedTransactionCount, error: unparsedCountError } = await db
    .from("transactions")
    .select("id", { count: "exact", head: true })
    .eq("wallet_id", walletId)
    .eq("succeeded", true)
    .neq("normalization_status", "normalized");
  if (unparsedCountError) {
    throw new Error(`Could not count unnormalized successful transactions: ${unparsedCountError.message}`);
  }

  // Any successful transaction that the pinned parser did not normalize is a coverage gap.
  // Never publish a reputation score while unreviewed parser gaps remain.
  const replayCoverageComplete = historyComplete && replayComplete &&
    (unsupportedSwapCount ?? 0) === 0 && (unparsedTransactionCount ?? 0) === 0;
  const trades: AccountingTrade[] = rows.map((row) => ({
    signature: row.signature,
    legIndex: row.leg_index ?? 0,
    kind: row.kind as AccountingTrade["kind"],
    mint: row.mint,
    tokenAmount: String(row.token_amount),
    valueUsd: row.quote_value_usd === null ? null : String(row.quote_value_usd),
    feeUsd: row.fee_usd === null ? null : String(row.fee_usd),
    time: new Date(row.block_time).getTime(),
  }));

  const fifo = calculateFifo(trades);
  const positions = fifo.positions.filter((position) => decimalCompare(position.quantity, "0.0000000000000000001") > 0);
  const { error: replaceError } = await db.rpc("replace_wallet_accounting", {
    p_wallet_id: walletId,
    p_positions: positions.map((position) => ({
      mint: position.mint,
      quantity: position.quantity,
      known_cost_basis_usd: position.knownCostBasisUsd,
      unknown_basis_quantity: position.unknownBasisQuantity,
      realized_pnl_usd: position.realizedPnlUsd,
    })),
    p_lots: fifo.openLots.map((lot) => ({
      mint: lot.mint,
      source_signature: lot.signature,
      source_leg_index: lot.legIndex,
      acquired_at: new Date(lot.acquiredAt).toISOString(),
      remaining_quantity: lot.remainingQty,
      unit_cost_usd: lot.unitCostUsd,
    })),
    p_realized_matches: fifo.realizedMatches.map((match) => ({
      mint: match.mint,
      buy_signature: match.buySignature,
      buy_leg_index: match.buyLegIndex,
      sell_signature: match.sellSignature,
      sell_leg_index: match.sellLegIndex,
      match_index: match.matchIndex,
      quantity: match.quantity,
      entry_unit_cost_usd: match.entryUnitCostUsd,
      cost_basis_usd: match.costBasisUsd,
      gross_proceeds_usd: match.grossProceedsUsd,
      exit_fee_usd: match.exitFeeUsd,
      net_proceeds_usd: match.netProceedsUsd,
      realized_pnl_usd: match.realizedPnlUsd,
      acquired_at: new Date(match.acquiredAt).toISOString(),
      closed_at: new Date(match.closedAt).toISOString(),
      holding_seconds: match.holdingSeconds,
      sale_fully_matched: match.saleFullyMatched,
      sale_basis_fully_known: match.saleBasisFullyKnown,
      accounting_version: "fifo-v2-decimal",
    })),
  });
  if (replaceError) throw new Error(`Could not atomically replace wallet accounting state: ${replaceError.message}`);

  const valuation = await valueWalletPortfolio(walletId, fifo.positions, fifo.realizedPnlUsd);
  const accountingHistoryComplete = replayCoverageComplete &&
    decimalCompare(fifo.unmatchedSaleQuantity, "0") === 0 &&
    decimalCompare(fifo.unknownBasisSoldQuantity, "0") === 0 &&
    decimalCompare(fifo.unmatchedTransferOutQuantity, "0") === 0 &&
    decimalCompare(valuation.unknownBasisQuantity, "0") === 0 &&
    valuation.unpricedPositionCount === 0;
  const scored = scoreTrader({
    ...fifo,
    coverageRatio: accountingHistoryComplete ? fifo.coverageRatio : 0,
  });

  const scoreReason = (unsupportedSwapCount ?? 0) > 0
    ? `Accounting excludes ${unsupportedSwapCount} token-to-token or multi-leg swap events; wallet is not rankable yet.`
    : (unparsedTransactionCount ?? 0) > 0
      ? `${unparsedTransactionCount} successful transactions are pending, unparsed or invalid; wallet is not rankable yet.`
      : !accountingHistoryComplete
        ? "Accounting reconciliation is incomplete: unmatched activity, unknown basis or unpriced inventory remains."
        : scored.reason;

  const metrics = {
    wallet_id: walletId,
    realized_pnl_usd: fifo.realizedPnlUsd,
    realized_cost_basis_usd: fifo.realizedCostBasisUsd,
    gross_profit_usd: fifo.grossProfitUsd,
    gross_loss_usd: fifo.grossLossUsd,
    profit_factor: fifo.profitFactor,
    closed_trades: fifo.closedTrades,
    wins: fifo.wins,
    win_rate: fifo.winRate,
    max_drawdown_pct: fifo.maxDrawdownPct,
    coverage_ratio: accountingHistoryComplete ? fifo.coverageRatio : 0,
    eligible_trades: fifo.eligibleTrades,
    fully_priced_trades: fifo.fullyPricedTrades,
    unmatched_sale_quantity: fifo.unmatchedSaleQuantity,
    unknown_basis_sold_quantity: fifo.unknownBasisSoldQuantity,
    unmatched_transfer_out_quantity: fifo.unmatchedTransferOutQuantity,
    unsupported_swaps_count: unsupportedSwapCount ?? 0,
    unparsed_transactions_count: unparsedTransactionCount ?? 0,
    history_complete: accountingHistoryComplete,
    reputation_score: scored.score,
    confidence_score: scored.confidence,
    score_version: scored.modelVersion,
    score_reason: scoreReason,
    updated_at: new Date().toISOString(),
  };

  const { error: metricsError } = await db
    .from("trader_metrics")
    .upsert(metrics, { onConflict: "wallet_id" });
  if (metricsError) throw new Error(metricsError.message);

  const warnings = [
    ...(accountingHistoryComplete ? [] : ["Indexed history or normalized accounting coverage is incomplete."]),
    ...((unsupportedSwapCount ?? 0) > 0 ? [`Unsupported swap events: ${unsupportedSwapCount}.`] : []),
    ...((unparsedTransactionCount ?? 0) > 0 ? [`Successful transactions not normalized: ${unparsedTransactionCount}.`] : []),
    ...(decimalCompare(fifo.unmatchedSaleQuantity, "0") > 0 ? [`Unmatched sale quantity: ${fifo.unmatchedSaleQuantity}.`] : []),
    ...(decimalCompare(fifo.unknownBasisSoldQuantity, "0") > 0 ? [`Sold quantity with unknown basis: ${fifo.unknownBasisSoldQuantity}.`] : []),
    ...(decimalCompare(fifo.unmatchedTransferOutQuantity, "0") > 0 ? [`Unmatched transfer-out quantity: ${fifo.unmatchedTransferOutQuantity}.`] : []),
    ...valuation.warnings,
  ];
  const reconciliationStatus = !replayComplete
    ? "capped"
    : accountingHistoryComplete && decimalCompare(fifo.unmatchedSaleQuantity, "0") === 0 && decimalCompare(fifo.unknownBasisSoldQuantity, "0") === 0 && decimalCompare(fifo.unmatchedTransferOutQuantity, "0") === 0 && valuation.unpricedPositionCount === 0 && decimalCompare(valuation.unknownBasisQuantity, "0") === 0
      ? "complete" : "incomplete";
  const { error: reconciliationError } = await db.from("accounting_reconciliation").insert({
    wallet_id: walletId,
    accounting_version: "fifo-v2-decimal",
    event_count: trades.length,
    unsupported_swap_count: unsupportedSwapCount ?? 0,
    unparsed_transaction_count: unparsedTransactionCount ?? 0,
    unmatched_sale_quantity: fifo.unmatchedSaleQuantity,
    unknown_basis_sold_quantity: fifo.unknownBasisSoldQuantity,
    unmatched_transfer_out_quantity: fifo.unmatchedTransferOutQuantity,
    status: reconciliationStatus,
    warnings,
  });
  if (reconciliationError) throw new Error(`Could not persist accounting reconciliation: ${reconciliationError.message}`);

  const { error: snapshotError } = await db.from("reputation_snapshots").insert({
    wallet_id: walletId,
    score: scored.score,
    confidence: scored.confidence,
    model_version: scored.modelVersion,
    metrics: {
      realizedPnlUsd: fifo.realizedPnlUsd,
      closedTrades: fifo.closedTrades,
      coverageRatio: metrics.coverage_ratio,
      winRate: fifo.winRate,
      maxDrawdownPct: fifo.maxDrawdownPct,
      eligible: scored.eligible,
      reason: scoreReason,
      unsupportedSwapCount: unsupportedSwapCount ?? 0,
      unparsedTransactionCount: unparsedTransactionCount ?? 0,
    },
  });
  if (snapshotError) throw new Error(snapshotError.message);

  return {
    trades: trades.length,
    positions: positions.length,
    reputationEligible: scored.eligible,
    accountingHistoryComplete,
    replayCapped: !replayComplete,
    unsupportedSwapCount: unsupportedSwapCount ?? 0,
    unparsedTransactionCount: unparsedTransactionCount ?? 0,
    valuation,
    reconciliationStatus,
  };
}

export async function syncWalletPage(walletId: string, mode: "backfill" | "refresh" = "backfill") {
  const db = getAdminSupabase();
  const { data: wallet, error: walletError } = await db
    .from("tracked_wallets")
    .select("id,address,sync_cursor,indexed_transactions,history_complete,latest_signature,refresh_cursor,refresh_newest_signature,last_refresh_at")
    .eq("id", walletId)
    .single();

  if (walletError || !wallet) throw new Error(walletError?.message ?? "Tracked wallet not found.");
  const tracked = wallet as TrackedWallet;
  if (!isSolanaAddress(tracked.address)) throw new Error("Stored wallet address is invalid.");
  if (mode === "refresh" && !tracked.history_complete) {
    throw new Error("Incremental refresh is only available after the initial backfill is complete.");
  }

  const cursor = mode === "refresh" ? tracked.refresh_cursor : tracked.sync_cursor;
  const page = await fetchWalletHistory(
    tracked.address,
    cursor,
    mode === "refresh" ? "desc" : "asc",
  );

  const transactionRows = page.data.flatMap((tx) => {
    const signature = signatureOf(tx);
    if (!signature) return [];
    const blockTime = numeric(tx.blockTime);
    return [{
      wallet_id: walletId,
      signature,
      slot: numeric(tx.slot),
      block_time: blockTime ? new Date(blockTime * 1000).toISOString() : null,
      succeeded: isSuccessfulHeliusTransaction(tx),
      fee_lamports: numeric(tx.meta?.fee),
      indexed_at: new Date().toISOString(),
    }];
  });

  let tradeCount = 0;
  if (transactionRows.length) {
    const { data: savedTransactions, error: transactionError } = await db
      .from("transactions")
      .upsert(transactionRows, { onConflict: "wallet_id,signature" })
      .select("id,signature");

    if (transactionError) throw new Error(`Could not persist transaction history: ${transactionError.message}`);
    const transactionIds = new Map((savedTransactions ?? []).map((row) => [row.signature, row.id]));

    const parsedRows = [];
    const normalizationOutcomes = new Map<string, {
      status: "normalized" | "failed" | "unparsed" | "parser_error" | "unsupported_type" | "invalid_data";
      reason: string | null;
    }>();

    for (const row of transactionRows) {
      normalizationOutcomes.set(row.signature, row.succeeded
        ? { status: "unparsed", reason: "Parser did not produce normalized activity." }
        : { status: "failed", reason: "On-chain transaction failed." });
    }

    for (const tx of page.data) {
      const signature = signatureOf(tx);
      if (!signature || !transactionIds.has(signature)) continue;

      // Failed transactions are retained for audit but are not part of successful coverage.
      if (!isSuccessfulHeliusTransaction(tx)) continue;

      if (hasMultipleWalletTokenMintsChanged(tx, tracked.address)) {
        normalizationOutcomes.set(signature, {
          status: "unsupported_type",
          reason: "Multiple wallet-owned token mints changed in one transaction; the single-leg parser cannot safely account for this swap.",
        });
        continue;
      }

      let parsed: ReturnType<typeof parseWalletTx>;
      try {
        parsed = parseWalletTx(tx, tracked.address);
      } catch (error) {
        normalizationOutcomes.set(signature, {
          status: "parser_error",
          reason: (error instanceof Error ? error.message : "Unknown parser error").slice(0, 500),
        });
        continue;
      }
      if (!parsed) {
        normalizationOutcomes.set(signature, {
          status: "unparsed",
          reason: "Pinned Blixtrade parser returned no normalized activity.",
        });
        continue;
      }

      const blockTime = Math.floor(
        (numeric(parsed.time) ?? (numeric(tx.blockTime) ? numeric(tx.blockTime)! * 1000 : 0)) / 1000,
      );
      if (!blockTime) {
        normalizationOutcomes.set(signature, {
          status: "invalid_data",
          reason: "Parser output or Helius record did not include a valid block time.",
        });
        continue;
      }

      const kind = String(parsed.type).toLowerCase();
      if (!["buy", "sell", "swap", "transfer_in", "transfer_out"].includes(kind)) {
        normalizationOutcomes.set(signature, {
          status: "unsupported_type",
          reason: `Parser returned unsupported activity type: ${kind.slice(0, 100)}.`,
        });
        continue;
      }

      const amount = decimalString(parsed.tokenAmount);
      const quoteAmount = decimalString(parsed.quoteAmount);
      const mint = typeof parsed.mint === "string" ? parsed.mint : "";
      if (!amount || decimalCompare(amount, "0") <= 0 || !isSolanaAddress(mint)) {
        normalizationOutcomes.set(signature, {
          status: "invalid_data",
          reason: "Parser returned an invalid token amount or mint address.",
        });
        continue;
      }

      const quoteAsset = typeof parsed.quote === "string" ? parsed.quote.toUpperCase() : "";
      const valueUsd = quoteAsset && quoteAmount !== null
        ? await quoteValueUsd(quoteAsset, quoteAmount, blockTime)
        : null;
      // Helius meta.fee is denominated in lamports. Preserve the integer as a decimal string.
      const feeLamports = decimalString(tx.meta?.fee);
      const feeSol = feeLamports === null ? null : decimalDiv(feeLamports, "1000000000", 9);
      const feeUsd = await feeValueUsd(feeSol, blockTime);

      parsedRows.push({
        wallet_id: walletId,
        transaction_id: transactionIds.get(signature),
        signature,
        kind,
        mint,
        leg_index: 0,
        token_amount: amount,
        quote_asset: quoteAsset || null,
        quote_amount: quoteAmount,
        quote_value_usd: valueUsd,
        fee_sol: feeSol ?? "0",
        fee_usd: feeUsd,
        block_time: new Date(blockTime * 1000).toISOString(),
        pnl_eligible: kind === "buy" || kind === "sell",
        classification_source: "blixtrade/solana-wallet-tracker",
      });
      normalizationOutcomes.set(signature, { status: "normalized", reason: null });
    }

    if (parsedRows.length) {
      const { error: swapsError } = await db
        .from("swaps")
        .upsert(parsedRows, { onConflict: "wallet_id,signature,leg_index" });
      if (swapsError) throw new Error(`Could not persist normalized wallet activity: ${swapsError.message}`);
      tradeCount = parsedRows.filter((row) => row.kind === "buy" || row.kind === "sell").length;
    }

    const checkedAt = new Date().toISOString();
    const normalizationRows = transactionRows.map((row) => {
      const outcome = normalizationOutcomes.get(row.signature) ?? {
        status: row.succeeded ? "unparsed" : "failed",
        reason: "No parser outcome was recorded for this transaction.",
      };
      return {
        wallet_id: walletId,
        signature: row.signature,
        normalization_status: outcome.status,
        normalization_reason: outcome.reason,
        normalization_checked_at: checkedAt,
        parser_version: "blixtrade/6b3b2955623b9b09f3c99890d4cf87941c7c6d94",
      };
    });
    const { error: normalizationError } = await db
      .from("transactions")
      .upsert(normalizationRows, { onConflict: "wallet_id,signature" });
    if (normalizationError) throw new Error(`Could not persist transaction normalization outcomes: ${normalizationError.message}`);
  }

  const { count: totalTransactions, error: countError } = await db
    .from("transactions")
    .select("id", { count: "exact", head: true })
    .eq("wallet_id", walletId);
  if (countError) throw new Error(`Could not count indexed transactions: ${countError.message}`);

  const now = new Date().toISOString();
  let moreHistory = false;
  let completedRefresh = false;
  let walletUpdate: Record<string, unknown>;

  if (mode === "backfill") {
    moreHistory = page.paginationToken !== null;
    const latestOnPage = page.data.length
      ? signatureOf(page.data[page.data.length - 1]!)
      : tracked.latest_signature;
    walletUpdate = {
      sync_cursor: page.paginationToken,
      latest_signature: latestOnPage ?? tracked.latest_signature,
      sync_status: moreHistory ? "partial" : "synced",
      last_synced_at: now,
      last_refresh_at: moreHistory ? tracked.last_refresh_at : now,
      last_error: null,
      indexed_transactions: totalTransactions ?? Number(tracked.indexed_transactions) ?? 0,
      history_complete: !moreHistory,
      updated_at: now,
    };
  } else {
    const anchorFound = tracked.latest_signature
      ? page.data.some((tx) => signatureOf(tx) === tracked.latest_signature)
      : false;
    const newestSignature = tracked.refresh_cursor
      ? tracked.refresh_newest_signature ?? tracked.latest_signature
      : (page.data.length ? signatureOf(page.data[0]!) : tracked.latest_signature);
    completedRefresh = anchorFound || page.paginationToken === null;
    moreHistory = !completedRefresh;

    walletUpdate = {
      refresh_cursor: completedRefresh ? null : page.paginationToken,
      refresh_newest_signature: completedRefresh ? null : newestSignature,
      latest_signature: completedRefresh ? (newestSignature ?? tracked.latest_signature) : tracked.latest_signature,
      sync_status: moreHistory ? "syncing" : "synced",
      last_synced_at: now,
      last_refresh_at: completedRefresh ? now : tracked.last_refresh_at,
      last_error: null,
      indexed_transactions: totalTransactions ?? Number(tracked.indexed_transactions) ?? 0,
      history_complete: true,
      updated_at: now,
    };
  }

  const { error: walletUpdateError } = await db
    .from("tracked_wallets")
    .update(walletUpdate)
    .eq("id", walletId);
  if (walletUpdateError) throw new Error(walletUpdateError.message);

  // Rebuild only after the full backfill or complete newest-first refresh is persisted.
  const accounting = moreHistory
    ? null
    : await rebuildWalletAccounting(walletId, true);

  return {
    walletId,
    mode,
    transactions: transactionRows.length,
    trades: tradeCount,
    moreHistory,
    accounting,
    completedRefresh,
  };
}
