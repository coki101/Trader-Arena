-- Widen monetary precision before decimal replay.
alter table public.swaps
  alter column quote_value_usd type numeric(38,18),
  alter column fee_usd type numeric(38,18);
alter table public.trading_positions
  alter column known_cost_basis_usd type numeric(38,18),
  alter column realized_pnl_usd type numeric(38,18),
  alter column current_price_usd type numeric(38,18),
  alter column unrealized_pnl_usd type numeric(38,18);
alter table public.position_lots
  alter column unit_cost_usd type numeric(48,24);
alter table public.trader_metrics
  alter column realized_pnl_usd type numeric(38,18),
  alter column realized_cost_basis_usd type numeric(38,18),
  alter column gross_profit_usd type numeric(38,18),
  alter column gross_loss_usd type numeric(38,18);
alter table public.portfolio_snapshots
  alter column total_value_usd type numeric(38,18),
  alter column realized_pnl_usd type numeric(38,18),
  alter column unrealized_pnl_usd type numeric(38,18),
  alter column known_cost_basis_usd type numeric(38,18);

-- Existing normalized rows remain leg 0. New parser integrations can store
-- additional legs without colliding on wallet/signature.
alter table public.swaps add column if not exists leg_index integer not null default 0;
alter table public.swaps drop constraint if exists swaps_wallet_id_signature_key;
create unique index if not exists idx_swaps_wallet_signature_leg
  on public.swaps(wallet_id, signature, leg_index);

alter table public.position_lots add column if not exists source_leg_index integer not null default 0;
alter table public.position_lots drop constraint if exists position_lots_wallet_id_mint_source_signature_key;
create unique index if not exists idx_position_lots_wallet_source_leg
  on public.position_lots(wallet_id, mint, source_signature, source_leg_index);

create table if not exists public.realized_trade_matches (
  id uuid primary key default gen_random_uuid(),
  wallet_id uuid not null references public.tracked_wallets(id) on delete cascade,
  mint text not null,
  buy_signature text not null,
  buy_leg_index integer not null default 0,
  sell_signature text not null,
  sell_leg_index integer not null default 0,
  match_index integer not null,
  quantity numeric(38,18) not null check (quantity > 0),
  entry_unit_cost_usd numeric(48,24) not null,
  cost_basis_usd numeric(38,18) not null,
  gross_proceeds_usd numeric(38,18) not null,
  exit_fee_usd numeric(38,18) not null,
  net_proceeds_usd numeric(38,18) not null,
  realized_pnl_usd numeric(38,18) not null,
  acquired_at timestamptz not null,
  closed_at timestamptz not null,
  holding_seconds bigint not null check (holding_seconds >= 0),
  sale_fully_matched boolean not null default false,
  sale_basis_fully_known boolean not null default false,
  accounting_version text not null,
  created_at timestamptz not null default now(),
  unique (wallet_id, sell_signature, sell_leg_index, mint, match_index)
);

create index if not exists idx_realized_trade_matches_wallet_time
  on public.realized_trade_matches(wallet_id, closed_at desc);
create index if not exists idx_realized_trade_matches_mint_time
  on public.realized_trade_matches(mint, closed_at desc);

alter table public.realized_trade_matches enable row level security;
drop policy if exists "public can read realized trade matches" on public.realized_trade_matches;
create policy "public can read realized trade matches" on public.realized_trade_matches
  for select using (
    exists (
      select 1 from public.tracked_wallets w
      where w.id = wallet_id and w.is_public = true
    )
  );

-- Replace the previous aggregate-only RPC with one canonical atomic rebuild.
drop function if exists public.replace_wallet_accounting(uuid, jsonb, jsonb);

create function public.replace_wallet_accounting(
  p_wallet_id uuid,
  p_positions jsonb,
  p_lots jsonb,
  p_realized_matches jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.trading_positions where wallet_id = p_wallet_id;
  delete from public.position_lots where wallet_id = p_wallet_id;
  delete from public.realized_trade_matches where wallet_id = p_wallet_id;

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
    wallet_id, mint, source_signature, source_leg_index, acquired_at,
    remaining_quantity, unit_cost_usd
  )
  select
    p_wallet_id, x.mint, x.source_signature, x.source_leg_index, x.acquired_at,
    x.remaining_quantity, x.unit_cost_usd
  from jsonb_to_recordset(coalesce(p_lots, '[]'::jsonb)) as x(
    mint text,
    source_signature text,
    source_leg_index integer,
    acquired_at timestamptz,
    remaining_quantity numeric,
    unit_cost_usd numeric
  );

  insert into public.realized_trade_matches (
    wallet_id, mint, buy_signature, buy_leg_index,
    sell_signature, sell_leg_index, match_index, quantity,
    entry_unit_cost_usd, cost_basis_usd, gross_proceeds_usd,
    exit_fee_usd, net_proceeds_usd, realized_pnl_usd,
    acquired_at, closed_at, holding_seconds,
    sale_fully_matched, sale_basis_fully_known, accounting_version
  )
  select
    p_wallet_id, x.mint, x.buy_signature, x.buy_leg_index,
    x.sell_signature, x.sell_leg_index, x.match_index, x.quantity,
    x.entry_unit_cost_usd, x.cost_basis_usd, x.gross_proceeds_usd,
    x.exit_fee_usd, x.net_proceeds_usd, x.realized_pnl_usd,
    x.acquired_at, x.closed_at, x.holding_seconds,
    x.sale_fully_matched, x.sale_basis_fully_known, x.accounting_version
  from jsonb_to_recordset(coalesce(p_realized_matches, '[]'::jsonb)) as x(
    mint text,
    buy_signature text,
    buy_leg_index integer,
    sell_signature text,
    sell_leg_index integer,
    match_index integer,
    quantity numeric,
    entry_unit_cost_usd numeric,
    cost_basis_usd numeric,
    gross_proceeds_usd numeric,
    exit_fee_usd numeric,
    net_proceeds_usd numeric,
    realized_pnl_usd numeric,
    acquired_at timestamptz,
    closed_at timestamptz,
    holding_seconds bigint,
    sale_fully_matched boolean,
    sale_basis_fully_known boolean,
    accounting_version text
  );
end;
$$;

revoke all on function public.replace_wallet_accounting(uuid, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.replace_wallet_accounting(uuid, jsonb, jsonb, jsonb) to service_role;
