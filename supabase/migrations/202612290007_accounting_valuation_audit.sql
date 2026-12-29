alter table public.trading_positions
  add column if not exists current_price_source text,
  add column if not exists current_price_observed_at timestamptz,
  add column if not exists unrealized_pnl_usd numeric(38,12);

alter table public.portfolio_snapshots
  add column if not exists snapshot_day date;

update public.portfolio_snapshots
set snapshot_day = (captured_at at time zone 'UTC')::date
where snapshot_day is null;

delete from public.portfolio_snapshots older
using public.portfolio_snapshots newer
where older.wallet_id = newer.wallet_id
  and older.snapshot_day = newer.snapshot_day
  and older.captured_at < newer.captured_at;

create unique index if not exists idx_portfolio_snapshots_wallet_day
  on public.portfolio_snapshots(wallet_id, snapshot_day);

create table if not exists public.accounting_reconciliation (
  id uuid primary key default gen_random_uuid(),
  wallet_id uuid not null references public.tracked_wallets(id) on delete cascade,
  accounting_version text not null,
  event_count integer not null default 0,
  unsupported_swap_count integer not null default 0,
  unmatched_sale_quantity numeric(38,18) not null default 0,
  unknown_basis_sold_quantity numeric(38,18) not null default 0,
  unmatched_transfer_out_quantity numeric(38,18) not null default 0,
  status text not null check (status in ('complete','incomplete','capped','error')),
  warnings jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_accounting_reconciliation_wallet_time
  on public.accounting_reconciliation(wallet_id, created_at desc);

alter table public.accounting_reconciliation enable row level security;
-- Deliberately no client policies: reconciliation records are server-only.
