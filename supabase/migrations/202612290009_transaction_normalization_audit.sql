-- Record every successful transaction that the parser does not normalize.
-- Existing rows are pending until a full history backfill reprocesses them.
alter table public.transactions
  add column if not exists normalization_status text not null default 'pending',
  add column if not exists normalization_reason text,
  add column if not exists normalization_checked_at timestamptz,
  add column if not exists parser_version text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.transactions'::regclass
      and conname = 'transactions_normalization_status_check'
  ) then
    alter table public.transactions
      add constraint transactions_normalization_status_check
      check (normalization_status in (
        'pending', 'normalized', 'failed', 'unparsed',
        'parser_error', 'unsupported_type', 'invalid_data'
      )) not valid;
  end if;
end
$$;

alter table public.transactions
  validate constraint transactions_normalization_status_check;

alter table public.accounting_reconciliation
  add column if not exists unparsed_transaction_count integer not null default 0;

alter table public.trader_metrics
  add column if not exists unparsed_transactions_count integer not null default 0;

create index if not exists idx_transactions_wallet_normalization_time
  on public.transactions(wallet_id, normalization_status, block_time desc);

comment on column public.transactions.normalization_status is
  'Outcome of the pinned transaction normalizer. Successful non-normalized rows are data-quality gaps and must not silently disappear from accounting.';
comment on column public.transactions.normalization_reason is
  'Human-readable parser/normalization diagnostic, truncated by the ingestion worker.';
