import { parseWalletTx } from "@blixtrade/solana-wallet-tracker";
import { query, queryOne, withTransaction } from "@/lib/db/neon";
import {
  fetchWalletHistory,
  isSuccessfulHeliusTransaction,
  type HeliusTransaction,
} from "@/providers/helius";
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
      if (typeof amount !== "string" || !/^\d+$/.test(amount) ||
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
    if ((post?.amount ?? 0n) !== (pre?.amount ?? 0n)) changedCount += 1;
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
  const maxReplayTrades = 50000;
  // A single bounded read avoids up to 50 sequential Neon round-trips per wallet.
  // Read one extra row so exactly-at-cap histories can still be distinguished
  // from histories that were truncated by the replay safety limit.
  const replayRows = await query<{
    signature: string;
    leg_index: number;
    kind: string;
    mint: string;
    token_amount: string;
    quote_value_usd: string | null;
    fee_usd: string | null;
    block_time: string;
  }>(
    `select signature, leg_index, kind, mint, token_amount::text as token_amount,
            quote_value_usd::text as quote_value_usd, fee_usd::text as fee_usd, block_time
     from public.swaps
     where wallet_id = $1 and kind = any($2::text[])
     order by block_time asc, signature asc, leg_index asc
     limit $3`,
    [walletId, ["buy", "sell", "transfer_in", "transfer_out"], maxReplayTrades + 1],
  );
  const replayComplete = replayRows.length <= maxReplayTrades;
  const rows = replayRows.slice(0, maxReplayTrades);

  const unsupportedRow = await queryOne<{ count: string }>(
    "select count(*)::text as count from public.swaps where wallet_id = $1 and kind = 'swap'",
    [walletId],
  );
  const unsupportedSwapCount = Number(unsupportedRow?.count ?? 0);

  const unparsedRow = await queryOne<{ count: string }>(
    `select count(*)::text as count
     from public.transactions
     where wallet_id = $1 and succeeded = true and normalization_status <> 'normalized'`,
    [walletId],
  );
  const unparsedTransactionCount = Number(unparsedRow?.count ?? 0);

  // Do not rank wallets whose indexed history contains parser gaps or unsupported swaps.
  const replayCoverageComplete = historyComplete && replayComplete &&
    unsupportedSwapCount === 0 && unparsedTransactionCount === 0;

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
  const positions = fifo.positions.filter((position) =>
    decimalCompare(position.quantity, "0.0000000000000000001") > 0,
  );

  // Fail closed: withdraw the previous score before replacing its accounting
  // inputs. If any later rebuild step fails, the old score cannot remain rankable.
  await query(
    `update public.trader_metrics
     set history_complete = false,
         reputation_score = null,
         score_reason = 'Accounting rebuild in progress; eligibility is withheld until reconciliation succeeds.',
         updated_at = now()
     where wallet_id = $1`,
    [walletId],
  );

  await query(
    "select public.replace_wallet_accounting($1::uuid, $2::jsonb, $3::jsonb, $4::jsonb)",
    [
      walletId,
      JSON.stringify(positions.map((position) => ({
        mint: position.mint,
        quantity: position.quantity,
        known_cost_basis_usd: position.knownCostBasisUsd,
        unknown_basis_quantity: position.unknownBasisQuantity,
        realized_pnl_usd: position.realizedPnlUsd,
      }))),
      JSON.stringify(fifo.openLots.map((lot) => ({
        mint: lot.mint,
        source_signature: lot.signature,
        source_leg_index: lot.legIndex,
        acquired_at: new Date(lot.acquiredAt).toISOString(),
        remaining_quantity: lot.remainingQty,
        unit_cost_usd: lot.unitCostUsd,
      }))),
      JSON.stringify(fifo.realizedMatches.map((match) => ({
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
      }))),
    ],
  );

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

  const scoreReason = unsupportedSwapCount > 0
    ? `Accounting excludes ${unsupportedSwapCount} token-to-token or multi-leg swap events; wallet is not rankable yet.`
    : unparsedTransactionCount > 0
      ? `${unparsedTransactionCount} successful transactions are pending, unparsed or invalid; wallet is not rankable yet.`
      : !accountingHistoryComplete
        ? "Accounting reconciliation is incomplete: unmatched activity, unknown basis or unpriced inventory remains."
        : scored.reason;

  await withTransaction(async (client) => {
    await client.query(
      `insert into public.trader_metrics(
         wallet_id, realized_pnl_usd, realized_cost_basis_usd, gross_profit_usd,
         gross_loss_usd, profit_factor, closed_trades, wins, win_rate,
         max_drawdown_pct, coverage_ratio, eligible_trades, fully_priced_trades,
         unmatched_sale_quantity, unknown_basis_sold_quantity,
         unmatched_transfer_out_quantity, unsupported_swaps_count,
         unparsed_transactions_count, history_complete, reputation_score,
         confidence_score, score_version, score_reason, updated_at
       )
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,now())
       on conflict (wallet_id) do update set
         realized_pnl_usd = excluded.realized_pnl_usd,
         realized_cost_basis_usd = excluded.realized_cost_basis_usd,
         gross_profit_usd = excluded.gross_profit_usd,
         gross_loss_usd = excluded.gross_loss_usd,
         profit_factor = excluded.profit_factor,
         closed_trades = excluded.closed_trades,
         wins = excluded.wins,
         win_rate = excluded.win_rate,
         max_drawdown_pct = excluded.max_drawdown_pct,
         coverage_ratio = excluded.coverage_ratio,
         eligible_trades = excluded.eligible_trades,
         fully_priced_trades = excluded.fully_priced_trades,
         unmatched_sale_quantity = excluded.unmatched_sale_quantity,
         unknown_basis_sold_quantity = excluded.unknown_basis_sold_quantity,
         unmatched_transfer_out_quantity = excluded.unmatched_transfer_out_quantity,
         unsupported_swaps_count = excluded.unsupported_swaps_count,
         unparsed_transactions_count = excluded.unparsed_transactions_count,
         history_complete = excluded.history_complete,
         reputation_score = excluded.reputation_score,
         confidence_score = excluded.confidence_score,
         score_version = excluded.score_version,
         score_reason = excluded.score_reason,
         updated_at = now()`,
      [
        walletId, fifo.realizedPnlUsd, fifo.realizedCostBasisUsd, fifo.grossProfitUsd,
        fifo.grossLossUsd, fifo.profitFactor, fifo.closedTrades, fifo.wins, fifo.winRate,
        fifo.maxDrawdownPct, accountingHistoryComplete ? fifo.coverageRatio : 0,
        fifo.eligibleTrades, fifo.fullyPricedTrades, fifo.unmatchedSaleQuantity,
        fifo.unknownBasisSoldQuantity, fifo.unmatchedTransferOutQuantity,
        unsupportedSwapCount, unparsedTransactionCount, accountingHistoryComplete,
        scored.score, scored.confidence, scored.modelVersion, scoreReason,
      ],
    );

    const warnings = [
      ...(accountingHistoryComplete ? [] : ["Indexed history or normalized accounting coverage is incomplete."]),
      ...(unsupportedSwapCount > 0 ? [`Unsupported swap events: ${unsupportedSwapCount}.`] : []),
      ...(unparsedTransactionCount > 0 ? [`Successful transactions not normalized: ${unparsedTransactionCount}.`] : []),
      ...(decimalCompare(fifo.unmatchedSaleQuantity, "0") > 0 ? [`Unmatched sale quantity: ${fifo.unmatchedSaleQuantity}.`] : []),
      ...(decimalCompare(fifo.unknownBasisSoldQuantity, "0") > 0 ? [`Sold quantity with unknown basis: ${fifo.unknownBasisSoldQuantity}.`] : []),
      ...(decimalCompare(fifo.unmatchedTransferOutQuantity, "0") > 0 ? [`Unmatched transfer-out quantity: ${fifo.unmatchedTransferOutQuantity}.`] : []),
      ...valuation.warnings,
    ];
    const reconciliationStatus = !replayComplete
      ? "capped"
      : accountingHistoryComplete ? "complete" : "incomplete";

    await client.query(
      `insert into public.accounting_reconciliation(
         wallet_id, accounting_version, event_count, unsupported_swap_count,
         unparsed_transaction_count, unmatched_sale_quantity,
         unknown_basis_sold_quantity, unmatched_transfer_out_quantity, status, warnings
       )
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)`,
      [
        walletId, "fifo-v2-decimal", trades.length, unsupportedSwapCount,
        unparsedTransactionCount, fifo.unmatchedSaleQuantity,
        fifo.unknownBasisSoldQuantity, fifo.unmatchedTransferOutQuantity,
        reconciliationStatus, JSON.stringify(warnings),
      ],
    );

    await client.query(
      `insert into public.reputation_snapshots(wallet_id, score, confidence, model_version, metrics)
       values ($1,$2,$3,$4,$5::jsonb)`,
      [
        walletId, scored.score, scored.confidence, scored.modelVersion,
        JSON.stringify({
          realizedPnlUsd: fifo.realizedPnlUsd,
          closedTrades: fifo.closedTrades,
          coverageRatio: accountingHistoryComplete ? fifo.coverageRatio : 0,
          winRate: fifo.winRate,
          maxDrawdownPct: fifo.maxDrawdownPct,
          eligible: scored.eligible,
          reason: scoreReason,
          unsupportedSwapCount,
          unparsedTransactionCount,
        }),
      ],
    );
  });

  return {
    trades: trades.length,
    positions: positions.length,
    reputationEligible: scored.eligible,
    accountingHistoryComplete,
    replayCapped: !replayComplete,
    unsupportedSwapCount,
    unparsedTransactionCount,
    valuation,
    reconciliationStatus,
  };
}

export async function syncWalletPage(
  walletId: string,
  mode: "backfill" | "refresh" = "backfill",
) {
  const wallet = await queryOne<TrackedWallet>(
    `select id, address, sync_cursor, indexed_transactions, history_complete,
            latest_signature, refresh_cursor, refresh_newest_signature, last_refresh_at
     from public.tracked_wallets
     where id = $1`,
    [walletId],
  );
  if (!wallet) throw new Error("Tracked wallet not found.");
  if (!isSolanaAddress(wallet.address)) throw new Error("Stored wallet address is invalid.");
  if (mode === "refresh" && !wallet.history_complete) {
    throw new Error("Incremental refresh is only available after the initial backfill is complete.");
  }

  const cursor = mode === "refresh" ? wallet.refresh_cursor : wallet.sync_cursor;
  const page = await fetchWalletHistory(wallet.address, cursor, mode === "refresh" ? "desc" : "asc");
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
    const savedTransactions = await query<{ id: string; signature: string }>(
      `insert into public.transactions(
         wallet_id, signature, slot, block_time, succeeded, fee_lamports, indexed_at
       )
       select x.wallet_id, x.signature, x.slot, x.block_time, x.succeeded,
              x.fee_lamports, x.indexed_at
       from jsonb_to_recordset($1::jsonb) as x(
         wallet_id uuid, signature text, slot bigint, block_time timestamptz,
         succeeded boolean, fee_lamports bigint, indexed_at timestamptz
       )
       on conflict (wallet_id, signature) do update set
         slot = excluded.slot, block_time = excluded.block_time,
         succeeded = excluded.succeeded, fee_lamports = excluded.fee_lamports,
         indexed_at = excluded.indexed_at
       returning id, signature`,
      [JSON.stringify(transactionRows)],
    );
    const transactionIds = new Map(savedTransactions.map((row) => [row.signature, row.id]));

    const parsedRows: Array<Record<string, unknown>> = [];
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
      if (!signature || !transactionIds.has(signature) || !isSuccessfulHeliusTransaction(tx)) continue;

      if (hasMultipleWalletTokenMintsChanged(tx, wallet.address)) {
        normalizationOutcomes.set(signature, {
          status: "unsupported_type",
          reason: "Multiple wallet-owned token mints changed in one transaction; the single-leg parser cannot safely account for this swap.",
        });
        continue;
      }

      let parsed: ReturnType<typeof parseWalletTx>;
      try {
        parsed = parseWalletTx(tx, wallet.address);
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
      await query(
        `insert into public.swaps(
           wallet_id, transaction_id, signature, kind, mint, leg_index, token_amount,
           quote_asset, quote_amount, quote_value_usd, fee_sol, fee_usd,
           block_time, pnl_eligible, classification_source
         )
         select x.wallet_id, x.transaction_id, x.signature, x.kind, x.mint, x.leg_index,
                x.token_amount, x.quote_asset, x.quote_amount, x.quote_value_usd,
                x.fee_sol, x.fee_usd, x.block_time, x.pnl_eligible, x.classification_source
         from jsonb_to_recordset($1::jsonb) as x(
           wallet_id uuid, transaction_id uuid, signature text, kind text, mint text,
           leg_index integer, token_amount numeric, quote_asset text, quote_amount numeric,
           quote_value_usd numeric, fee_sol numeric, fee_usd numeric, block_time timestamptz,
           pnl_eligible boolean, classification_source text
         )
         on conflict (wallet_id, signature, leg_index) do update set
           transaction_id = excluded.transaction_id,
           kind = excluded.kind, mint = excluded.mint, token_amount = excluded.token_amount,
           quote_asset = excluded.quote_asset, quote_amount = excluded.quote_amount,
           quote_value_usd = excluded.quote_value_usd, fee_sol = excluded.fee_sol,
           fee_usd = excluded.fee_usd, block_time = excluded.block_time,
           pnl_eligible = excluded.pnl_eligible,
           classification_source = excluded.classification_source`,
        [JSON.stringify(parsedRows)],
      );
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
    await query(
      `update public.transactions t
       set normalization_status = x.normalization_status,
           normalization_reason = x.normalization_reason,
           normalization_checked_at = x.normalization_checked_at,
           parser_version = x.parser_version
       from jsonb_to_recordset($1::jsonb) as x(
         wallet_id uuid, signature text, normalization_status text,
         normalization_reason text, normalization_checked_at timestamptz, parser_version text
       )
       where t.wallet_id = x.wallet_id and t.signature = x.signature`,
      [JSON.stringify(normalizationRows)],
    );
  }

  const transactionCount = await queryOne<{ count: string }>(
    "select count(*)::text as count from public.transactions where wallet_id = $1",
    [walletId],
  );

  const now = new Date().toISOString();
  let moreHistory = false;
  let completedRefresh = false;
  if (mode === "backfill") {
    moreHistory = page.paginationToken !== null;
    const latestOnPage = page.data.length
      ? signatureOf(page.data[page.data.length - 1]!)
      : wallet.latest_signature;
    await query(
      `update public.tracked_wallets set
         sync_cursor = $2, latest_signature = $3,
         sync_status = $4, last_synced_at = $5,
         last_refresh_at = case when $4 = 'synced' then $5 else last_refresh_at end,
         last_error = null, indexed_transactions = $6,
         history_complete = $7, updated_at = $5
       where id = $1`,
      [
        walletId, page.paginationToken, latestOnPage ?? wallet.latest_signature,
        moreHistory ? "partial" : "synced", now, Number(transactionCount?.count ?? 0),
        !moreHistory,
      ],
    );
  } else {
    const anchorFound = wallet.latest_signature
      ? page.data.some((tx) => signatureOf(tx) === wallet.latest_signature)
      : false;
    const newestSignature = wallet.refresh_cursor
      ? wallet.refresh_newest_signature ?? wallet.latest_signature
      : (page.data.length ? signatureOf(page.data[0]!) : wallet.latest_signature);
    completedRefresh = anchorFound || page.paginationToken === null;
    moreHistory = !completedRefresh;

    await query(
      `update public.tracked_wallets set
         refresh_cursor = $2, refresh_newest_signature = $3,
         latest_signature = case when $4 then coalesce($3, latest_signature) else latest_signature end,
         sync_status = $5, last_synced_at = $6,
         last_refresh_at = case when $4 then $6 else last_refresh_at end,
         last_error = null, indexed_transactions = $7, history_complete = true,
         updated_at = $6
       where id = $1`,
      [
        walletId, completedRefresh ? null : page.paginationToken,
        completedRefresh ? null : newestSignature,
        completedRefresh, moreHistory ? "syncing" : "synced", now,
        Number(transactionCount?.count ?? 0),
      ],
    );
  }

  const accounting = moreHistory ? null : await rebuildWalletAccounting(walletId, true);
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
