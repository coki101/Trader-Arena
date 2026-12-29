create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  handle text unique,
  display_name text,
  avatar_url text,
  bio text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.connected_wallets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  wallet_address text not null,
  provider text,
  verified_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (user_id, wallet_address),
  constraint connected_wallets_address_base58 check (wallet_address ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$')
);

create table if not exists public.tracked_wallets (
  id uuid primary key default gen_random_uuid(),
  address text not null unique,
  display_label text,
  created_by uuid references public.profiles(id) on delete set null,
  is_public boolean not null default true,
  sync_cursor text,
  sync_status text not null default 'queued' check (sync_status in ('queued','syncing','partial','synced','error')),
  indexed_transactions bigint not null default 0,
  history_complete boolean not null default false,
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tracked_wallets_address_base58 check (address ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$')
);

create table if not exists public.wallet_claims (
  id uuid primary key default gen_random_uuid(),
  wallet_id uuid not null unique references public.tracked_wallets(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  verified_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists public.watchlists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  wallet_id uuid not null references public.tracked_wallets(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_id, wallet_id)
);

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  wallet_id uuid not null references public.tracked_wallets(id) on delete cascade,
  signature text not null,
  slot bigint,
  block_time timestamptz,
  succeeded boolean not null default true,
  fee_lamports bigint,
  indexed_at timestamptz not null default now(),
  unique (wallet_id, signature)
);

create table if not exists public.swaps (
  id uuid primary key default gen_random_uuid(),
  wallet_id uuid not null references public.tracked_wallets(id) on delete cascade,
  transaction_id uuid references public.transactions(id) on delete cascade,
  signature text not null,
  kind text not null check (kind in ('buy','sell','swap','transfer_in','transfer_out')),
  mint text not null,
  token_amount numeric(38,18) not null check (token_amount > 0),
  quote_asset text,
  quote_amount numeric(38,18),
  quote_value_usd numeric(38,12),
  fee_sol numeric(30,18) not null default 0,
  fee_usd numeric(30,12),
  block_time timestamptz not null,
  pnl_eligible boolean not null default false,
  classification_source text not null,
  created_at timestamptz not null default now(),
  unique (wallet_id, signature)
);

create table if not exists public.trading_positions (
  id uuid primary key default gen_random_uuid(),
  wallet_id uuid not null references public.tracked_wallets(id) on delete cascade,
  mint text not null,
  quantity numeric(38,18) not null default 0,
  known_cost_basis_usd numeric(38,12) not null default 0,
  unknown_basis_quantity numeric(38,18) not null default 0,
  realized_pnl_usd numeric(38,12) not null default 0,
  current_price_usd numeric(38,12),
  updated_at timestamptz not null default now(),
  unique (wallet_id, mint)
);

create table if not exists public.position_lots (
  id uuid primary key default gen_random_uuid(),
  wallet_id uuid not null references public.tracked_wallets(id) on delete cascade,
  mint text not null,
  source_signature text not null,
  acquired_at timestamptz not null,
  remaining_quantity numeric(38,18) not null,
  unit_cost_usd numeric(38,18),
  created_at timestamptz not null default now(),
  unique (wallet_id, mint, source_signature)
);

create table if not exists public.trader_metrics (
  id uuid primary key default gen_random_uuid(),
  wallet_id uuid not null unique references public.tracked_wallets(id) on delete cascade,
  realized_pnl_usd numeric(38,12) not null default 0,
  realized_cost_basis_usd numeric(38,12) not null default 0,
  gross_profit_usd numeric(38,12) not null default 0,
  gross_loss_usd numeric(38,12) not null default 0,
  profit_factor numeric(18,8),
  closed_trades integer not null default 0,
  wins integer not null default 0,
  win_rate numeric(10,8),
  max_drawdown_pct numeric(10,8),
  coverage_ratio numeric(10,8) not null default 0,
  eligible_trades integer not null default 0,
  fully_priced_trades integer not null default 0,
  unmatched_sale_quantity numeric(38,18) not null default 0,
  unknown_basis_sold_quantity numeric(38,18) not null default 0,
  unmatched_transfer_out_quantity numeric(38,18) not null default 0,
  history_complete boolean not null default false,
  reputation_score integer,
  confidence_score numeric(10,4),
  score_version text,
  score_reason text,
  updated_at timestamptz not null default now()
);

create table if not exists public.reputation_snapshots (
  id uuid primary key default gen_random_uuid(),
  wallet_id uuid not null references public.tracked_wallets(id) on delete cascade,
  score integer,
  confidence numeric(10,4),
  model_version text not null,
  metrics jsonb not null default '{}'::jsonb,
  captured_at timestamptz not null default now()
);

create table if not exists public.alpha_calls (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  mint text not null,
  direction text not null check (direction in ('long','short')),
  entry_price_usd numeric(38,18) not null check (entry_price_usd > 0),
  target_price_usd numeric(38,18),
  timeframe text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  status text not null default 'open' check (status in ('open','expired','resolved','cancelled')),
  metadata jsonb not null default '{}'::jsonb
);

create table if not exists public.alpha_call_results (
  id uuid primary key default gen_random_uuid(),
  call_id uuid not null unique references public.alpha_calls(id) on delete cascade,
  resolution_price_usd numeric(38,18),
  return_pct numeric(18,8),
  outcome text not null check (outcome in ('win','loss','breakeven','unresolved')),
  data_source text not null,
  resolved_at timestamptz not null default now()
);

create table if not exists public.trader_battles (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  period text not null check (period in ('weekly','monthly','custom')),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'scheduled' check (status in ('scheduled','active','completed','cancelled')),
  scoring_method text not null default 'risk_adjusted_return',
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create table if not exists public.battle_participants (
  id uuid primary key default gen_random_uuid(),
  battle_id uuid not null references public.trader_battles(id) on delete cascade,
  wallet_id uuid not null references public.tracked_wallets(id) on delete cascade,
  joined_at timestamptz not null default now(),
  unique (battle_id, wallet_id)
);

create table if not exists public.battle_results (
  id uuid primary key default gen_random_uuid(),
  battle_id uuid not null references public.trader_battles(id) on delete cascade,
  wallet_id uuid not null references public.tracked_wallets(id) on delete cascade,
  return_pct numeric(18,8),
  max_drawdown_pct numeric(10,8),
  score numeric(18,8),
  rank integer,
  resolved_at timestamptz not null default now(),
  unique (battle_id, wallet_id)
);

create table if not exists public.follows (
  id uuid primary key default gen_random_uuid(),
  follower_user_id uuid not null references public.profiles(id) on delete cascade,
  followed_user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (follower_user_id, followed_user_id),
  check (follower_user_id <> followed_user_id)
);

create table if not exists public.activity_feed (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references public.profiles(id) on delete set null,
  wallet_id uuid references public.tracked_wallets(id) on delete cascade,
  activity_type text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  notification_type text not null,
  payload jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in ('alpha_call','battle')),
  target_id uuid not null,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);

create table if not exists public.reactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in ('alpha_call','battle','comment')),
  target_id uuid not null,
  reaction text not null check (reaction in ('like','bullish','bearish','fire')),
  created_at timestamptz not null default now(),
  unique (user_id, target_type, target_id, reaction)
);

create table if not exists public.ingestion_jobs (
  id uuid primary key default gen_random_uuid(),
  wallet_id uuid not null references public.tracked_wallets(id) on delete cascade,
  job_type text not null,
  status text not null default 'queued' check (status in ('queued','processing','completed','failed')),
  attempts integer not null default 0,
  progress jsonb not null default '{}'::jsonb,
  last_error text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);

create table if not exists public.provider_sync_cursors (
  id uuid primary key default gen_random_uuid(),
  wallet_id uuid not null references public.tracked_wallets(id) on delete cascade,
  provider text not null,
  cursor text,
  last_success_at timestamptz,
  status text not null default 'idle',
  updated_at timestamptz not null default now(),
  unique (wallet_id, provider)
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references public.profiles(id) on delete set null,
  action text not null,
  target_type text not null,
  target_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_tracked_wallets_created_by on public.tracked_wallets(created_by);
create index if not exists idx_watchlists_user on public.watchlists(user_id, created_at desc);
create index if not exists idx_transactions_wallet_time on public.transactions(wallet_id, block_time asc);
create index if not exists idx_swaps_wallet_time on public.swaps(wallet_id, block_time asc);
create index if not exists idx_swaps_mint_time on public.swaps(mint, block_time desc);
create index if not exists idx_positions_wallet on public.trading_positions(wallet_id);
create index if not exists idx_reputation_wallet_time on public.reputation_snapshots(wallet_id, captured_at desc);
create index if not exists idx_leaderboard_score on public.trader_metrics(reputation_score desc) where history_complete = true and reputation_score is not null;
create index if not exists idx_alpha_calls_open on public.alpha_calls(status, expires_at);
create index if not exists idx_battles_period on public.trader_battles(status, starts_at, ends_at);
create index if not exists idx_feed_created on public.activity_feed(created_at desc);
create index if not exists idx_notifications_user on public.notifications(user_id, created_at desc);
create index if not exists idx_jobs_queue on public.ingestion_jobs(status, created_at) where job_type in ('wallet_sync', 'wallet_refresh');



-- Neon application database: all database access stays on the server.
-- Row-level security policies from the old Supabase REST API are intentionally
-- not recreated: no database credentials or direct Data API are exposed to clients.
-- API authorization is enforced in Next.js using the wallet session cookie.

alter table public.tracked_wallets
  add column if not exists latest_signature text,
  add column if not exists refresh_cursor text,
  add column if not exists refresh_newest_signature text,
  add column if not exists last_refresh_at timestamptz;

alter table public.swaps
  alter column quote_value_usd type numeric(38,18),
  alter column fee_usd type numeric(38,18),
  add column if not exists leg_index integer not null default 0;
alter table public.swaps drop constraint if exists swaps_wallet_id_signature_key;
create unique index if not exists idx_swaps_wallet_signature_leg
  on public.swaps(wallet_id, signature, leg_index);

alter table public.trading_positions
  alter column known_cost_basis_usd type numeric(38,18),
  alter column realized_pnl_usd type numeric(38,18),
  alter column current_price_usd type numeric(38,18),
  add column if not exists current_price_source text,
  add column if not exists current_price_observed_at timestamptz,
  add column if not exists unrealized_pnl_usd numeric(38,18);

alter table public.position_lots
  alter column unit_cost_usd type numeric(48,24),
  add column if not exists source_leg_index integer not null default 0;
alter table public.position_lots drop constraint if exists position_lots_wallet_id_mint_source_signature_key;
create unique index if not exists idx_position_lots_wallet_source_leg
  on public.position_lots(wallet_id, mint, source_signature, source_leg_index);

alter table public.trader_metrics
  alter column realized_pnl_usd type numeric(38,18),
  alter column realized_cost_basis_usd type numeric(38,18),
  alter column gross_profit_usd type numeric(38,18),
  alter column gross_loss_usd type numeric(38,18),
  add column if not exists unsupported_swaps_count integer not null default 0,
  add column if not exists unparsed_transactions_count integer not null default 0;

create table if not exists public.portfolio_snapshots (
  id uuid primary key default gen_random_uuid(),
  wallet_id uuid not null references public.tracked_wallets(id) on delete cascade,
  captured_at timestamptz not null default now(),
  snapshot_day date,
  total_value_usd numeric(38,18),
  realized_pnl_usd numeric(38,18),
  unrealized_pnl_usd numeric(38,18),
  known_cost_basis_usd numeric(38,18),
  unknown_basis_quantity numeric(38,18) not null default 0,
  unpriced_position_count integer not null default 0,
  valuation_status text not null default 'unavailable'
    check (valuation_status in ('complete','partial','unavailable')),
  source_version text not null,
  metadata jsonb not null default '{}'::jsonb
);
update public.portfolio_snapshots
set snapshot_day = (captured_at at time zone 'UTC')::date
where snapshot_day is null;
create unique index if not exists idx_portfolio_snapshots_wallet_day
  on public.portfolio_snapshots(wallet_id, snapshot_day);
create index if not exists idx_portfolio_snapshots_wallet_time
  on public.portfolio_snapshots(wallet_id, captured_at desc);

create table if not exists public.token_metadata (
  mint text primary key,
  symbol text,
  name text,
  decimals integer,
  logo_uri text,
  source text not null,
  updated_at timestamptz not null default now(),
  constraint token_metadata_mint_base58 check (mint ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$')
);
create table if not exists public.token_prices (
  id uuid primary key default gen_random_uuid(),
  mint text not null references public.token_metadata(mint) on delete cascade,
  observed_at timestamptz not null,
  price_usd numeric(38,18) not null check (price_usd > 0),
  source text not null,
  granularity_seconds integer not null default 60,
  created_at timestamptz not null default now(),
  unique (mint, observed_at, source)
);
create index if not exists idx_token_prices_mint_time
  on public.token_prices(mint, observed_at desc);
create index if not exists idx_token_metadata_symbol
  on public.token_metadata(symbol);

create table if not exists public.accounting_reconciliation (
  id uuid primary key default gen_random_uuid(),
  wallet_id uuid not null references public.tracked_wallets(id) on delete cascade,
  accounting_version text not null,
  event_count integer not null default 0,
  unsupported_swap_count integer not null default 0,
  unparsed_transaction_count integer not null default 0,
  unmatched_sale_quantity numeric(38,18) not null default 0,
  unknown_basis_sold_quantity numeric(38,18) not null default 0,
  unmatched_transfer_out_quantity numeric(38,18) not null default 0,
  status text not null check (status in ('complete','incomplete','capped','error')),
  warnings jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_accounting_reconciliation_wallet_time
  on public.accounting_reconciliation(wallet_id, created_at desc);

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

alter table public.transactions
  add column if not exists normalization_status text not null default 'pending',
  add column if not exists normalization_reason text,
  add column if not exists normalization_checked_at timestamptz,
  add column if not exists parser_version text;
alter table public.transactions
  add constraint transactions_normalization_status_check
  check (normalization_status in (
    'pending', 'normalized', 'failed', 'unparsed',
    'parser_error', 'unsupported_type', 'invalid_data'
  ));
create index if not exists idx_transactions_wallet_normalization_time
  on public.transactions(wallet_id, normalization_status, block_time desc);

create table if not exists public.wallet_auth_challenges (
  id uuid primary key default gen_random_uuid(),
  wallet_address text not null,
  nonce text not null unique,
  message text not null unique,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint wallet_auth_challenges_address_base58 check (
    wallet_address ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'
  )
);
create index if not exists idx_wallet_auth_challenges_expiry
  on public.wallet_auth_challenges(expires_at);

create table if not exists public.wallet_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  wallet_address text not null,
  token_hash text not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now()
);
create index if not exists idx_wallet_sessions_user_expiry
  on public.wallet_sessions(user_id, expires_at desc);
create index if not exists idx_wallet_sessions_expiry
  on public.wallet_sessions(expires_at);

-- Imported profiles may contain legacy duplicate wallet associations.
-- SIWS login detects and rejects ambiguous wallet ownership until manually reconciled.
create index if not exists idx_connected_wallets_address
  on public.connected_wallets(wallet_address);

-- Prevent concurrent active sync jobs for the same wallet, regardless of type.
drop index if exists public.idx_one_active_wallet_sync_job;
drop index if exists public.idx_one_active_wallet_job;
create unique index if not exists idx_one_active_wallet_job
  on public.ingestion_jobs(wallet_id)
  where job_type in ('wallet_sync', 'wallet_refresh')
    and status in ('queued', 'processing');

create or replace function public.claim_wallet_sync_jobs(p_limit integer default 1)
returns table(id uuid, wallet_id uuid, job_type text, attempts integer)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  with candidates as materialized (
    select j.id
    from public.ingestion_jobs j
    where j.job_type in ('wallet_sync', 'wallet_refresh')
      and j.status = 'queued'
    order by j.created_at asc
    for update skip locked
    limit greatest(1, least(coalesce(p_limit, 1), 5))
  )
  update public.ingestion_jobs j
  set status = 'processing',
      started_at = now(),
      attempts = j.attempts + 1
  from candidates c
  where j.id = c.id
  returning j.id, j.wallet_id, j.job_type, j.attempts;
end;
$$;

revoke all on function public.claim_wallet_sync_jobs(integer) from public;

create or replace function public.replace_wallet_accounting(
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
  select p_wallet_id, x.mint, x.quantity, x.known_cost_basis_usd,
         x.unknown_basis_quantity, x.realized_pnl_usd
  from jsonb_to_recordset(coalesce(p_positions, '[]'::jsonb)) as x(
    mint text, quantity numeric, known_cost_basis_usd numeric,
    unknown_basis_quantity numeric, realized_pnl_usd numeric
  );

  insert into public.position_lots (
    wallet_id, mint, source_signature, source_leg_index, acquired_at,
    remaining_quantity, unit_cost_usd
  )
  select p_wallet_id, x.mint, x.source_signature, x.source_leg_index,
         x.acquired_at, x.remaining_quantity, x.unit_cost_usd
  from jsonb_to_recordset(coalesce(p_lots, '[]'::jsonb)) as x(
    mint text, source_signature text, source_leg_index integer,
    acquired_at timestamptz, remaining_quantity numeric, unit_cost_usd numeric
  );

  insert into public.realized_trade_matches (
    wallet_id, mint, buy_signature, buy_leg_index, sell_signature, sell_leg_index,
    match_index, quantity, entry_unit_cost_usd, cost_basis_usd, gross_proceeds_usd,
    exit_fee_usd, net_proceeds_usd, realized_pnl_usd, acquired_at, closed_at,
    holding_seconds, sale_fully_matched, sale_basis_fully_known, accounting_version
  )
  select p_wallet_id, x.mint, x.buy_signature, x.buy_leg_index, x.sell_signature,
         x.sell_leg_index, x.match_index, x.quantity, x.entry_unit_cost_usd,
         x.cost_basis_usd, x.gross_proceeds_usd, x.exit_fee_usd, x.net_proceeds_usd,
         x.realized_pnl_usd, x.acquired_at, x.closed_at, x.holding_seconds,
         x.sale_fully_matched, x.sale_basis_fully_known, x.accounting_version
  from jsonb_to_recordset(coalesce(p_realized_matches, '[]'::jsonb)) as x(
    mint text, buy_signature text, buy_leg_index integer, sell_signature text,
    sell_leg_index integer, match_index integer, quantity numeric,
    entry_unit_cost_usd numeric, cost_basis_usd numeric, gross_proceeds_usd numeric,
    exit_fee_usd numeric, net_proceeds_usd numeric, realized_pnl_usd numeric,
    acquired_at timestamptz, closed_at timestamptz, holding_seconds bigint,
    sale_fully_matched boolean, sale_basis_fully_known boolean, accounting_version text
  );
end;
$$;

comment on table public.wallet_sessions is
  'Server-only opaque sessions. Only SHA-256 token hashes are persisted; the raw session token is held in an HttpOnly cookie.';
comment on table public.wallet_auth_challenges is
  'Single-use SIWS challenges with exact signed message matching and short expiration.';
comment on column public.transactions.normalization_status is
  'Outcome of the pinned transaction normalizer. Successful non-normalized rows are data-quality gaps.';


-- These SECURITY DEFINER functions are invoked only by server-side application code.
-- No browser role or public Postgres role should execute them.
revoke all on function public.replace_wallet_accounting(uuid, jsonb, jsonb, jsonb) from public;
revoke all on function public.claim_wallet_sync_jobs(integer) from public;
