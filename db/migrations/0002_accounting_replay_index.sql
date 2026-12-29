-- Composite ordering index for bounded deterministic FIFO replay.
-- The wallet filter and full replay sort are served by one index scan.
create index if not exists idx_swaps_wallet_accounting_order
  on public.swaps(wallet_id, block_time asc, signature asc, leg_index asc);
