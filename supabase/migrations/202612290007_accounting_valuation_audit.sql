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


-- Replace positions and FIFO lots atomically so a failed replay cannot leave a
-- wallet with a partially deleted accounting state.
create or replace function public.replace_wallet_accounting(
  p_wallet_id uuid,
  p_positions jsonb,
  p_lots jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.trading_positions where wallet_id = p_wallet_id;
  delete from public.position_lots where wallet_id = p_wallet_id;

  insert into public.trading_positions (
    wallet_id, mint, quantity, known_cost_basis_usd,
    unknown_basis_quantity, realized_pnl_usd
  )
  select
    p_wallet_id, x.mint, x.quantity, x.known_cost_basis_usd,
    x.unknown_basis_quantity, x.realized_pnl_usd
  from jsonb_to_recordset(coalesce(p_positions, '[]'::jsonb)) as x(
    mint text,
    quantity numeric,
    known_cost_basis_usd numeric,
    unknown_basis_quantity numeric,
    realized_pnl_usd numeric
  );

  insert into public.position_lots (
    wallet_id, mint, source_signature, acquired_at,
    remaining_quantity, unit_cost_usd
  )
  select
    p_wallet_id, x.mint, x.source_signature, x.acquired_at,
    x.remaining_quantity, x.unit_cost_usd
  from jsonb_to_recordset(coalesce(p_lots, '[]'::jsonb)) as x(
    mint text,
    source_signature text,
    acquired_at timestamptz,
    remaining_quantity numeric,
    unit_cost_usd numeric
  );
end;
$$;

revoke all on function public.replace_wallet_accounting(uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.replace_wallet_accounting(uuid, jsonb, jsonb) to service_role;
