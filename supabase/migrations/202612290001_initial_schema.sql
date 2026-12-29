create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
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
create index if not exists idx_jobs_queue on public.ingestion_jobs(status, created_at) where job_type = 'wallet_sync';

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, handle, display_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'handle', 'trader_' || left(new.id::text, 8)),
    coalesce(new.raw_user_meta_data->>'display_name', 'Trader')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.connected_wallets enable row level security;
alter table public.wallet_claims enable row level security;
alter table public.tracked_wallets enable row level security;
alter table public.watchlists enable row level security;
alter table public.transactions enable row level security;
alter table public.swaps enable row level security;
alter table public.trading_positions enable row level security;
alter table public.position_lots enable row level security;
alter table public.trader_metrics enable row level security;
alter table public.reputation_snapshots enable row level security;
alter table public.alpha_calls enable row level security;
alter table public.alpha_call_results enable row level security;
alter table public.trader_battles enable row level security;
alter table public.battle_participants enable row level security;
alter table public.battle_results enable row level security;
alter table public.follows enable row level security;
alter table public.activity_feed enable row level security;
alter table public.notifications enable row level security;
alter table public.comments enable row level security;
alter table public.reactions enable row level security;
alter table public.ingestion_jobs enable row level security;
alter table public.provider_sync_cursors enable row level security;
alter table public.audit_logs enable row level security;

drop policy if exists "profiles are publicly readable" on public.profiles;
create policy "profiles are publicly readable" on public.profiles for select using (true);
drop policy if exists "users insert their own profile" on public.profiles;
create policy "users insert their own profile" on public.profiles for insert to authenticated with check (id = auth.uid());
drop policy if exists "users update their own profile" on public.profiles;
create policy "users update their own profile" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "users read their connected wallets" on public.connected_wallets;
create policy "users read their connected wallets" on public.connected_wallets for select to authenticated using (user_id = auth.uid());
drop policy if exists "users add their connected wallets" on public.connected_wallets;
create policy "users add their connected wallets" on public.connected_wallets for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "users read their own wallet claims" on public.wallet_claims;
create policy "users read their own wallet claims" on public.wallet_claims for select to authenticated using (user_id = auth.uid());

drop policy if exists "public wallets are readable" on public.tracked_wallets;
create policy "public wallets are readable" on public.tracked_wallets for select using (is_public = true or created_by = auth.uid());
drop policy if exists "authenticated users register public wallets" on public.tracked_wallets;
create policy "authenticated users register public wallets" on public.tracked_wallets for insert to authenticated with check (created_by = auth.uid());
drop policy if exists "wallet creators update wallet labels" on public.tracked_wallets;
create policy "wallet creators update wallet labels" on public.tracked_wallets for update to authenticated using (created_by = auth.uid()) with check (created_by = auth.uid());

drop policy if exists "users manage their watchlists" on public.watchlists;
create policy "users manage their watchlists" on public.watchlists for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "public can read tracked transaction history" on public.transactions;
create policy "public can read tracked transaction history" on public.transactions for select
  using (exists (select 1 from public.tracked_wallets w where w.id = wallet_id and w.is_public = true));
drop policy if exists "public can read normalized wallet swaps" on public.swaps;
create policy "public can read normalized wallet swaps" on public.swaps for select
  using (exists (select 1 from public.tracked_wallets w where w.id = wallet_id and w.is_public = true));
drop policy if exists "public can read public positions" on public.trading_positions;
create policy "public can read public positions" on public.trading_positions for select
  using (exists (select 1 from public.tracked_wallets w where w.id = wallet_id and w.is_public = true));
drop policy if exists "public can read public position lots" on public.position_lots;
create policy "public can read public position lots" on public.position_lots for select
  using (exists (select 1 from public.tracked_wallets w where w.id = wallet_id and w.is_public = true));
drop policy if exists "public can read trader metrics" on public.trader_metrics;
create policy "public can read trader metrics" on public.trader_metrics for select
  using (exists (select 1 from public.tracked_wallets w where w.id = wallet_id and w.is_public = true));
drop policy if exists "public can read reputation snapshots" on public.reputation_snapshots;
create policy "public can read reputation snapshots" on public.reputation_snapshots for select
  using (exists (select 1 from public.tracked_wallets w where w.id = wallet_id and w.is_public = true));

drop policy if exists "alpha calls are publicly readable" on public.alpha_calls;
create policy "alpha calls are publicly readable" on public.alpha_calls for select using (true);
drop policy if exists "authenticated users publish calls" on public.alpha_calls;
create policy "authenticated users publish calls" on public.alpha_calls for insert to authenticated with check (author_id = auth.uid());
drop policy if exists "alpha call results are public" on public.alpha_call_results;
create policy "alpha call results are public" on public.alpha_call_results for select using (true);

drop policy if exists "battles are publicly readable" on public.trader_battles;
create policy "battles are publicly readable" on public.trader_battles for select using (true);
drop policy if exists "users create their own battles" on public.trader_battles;
create policy "users create their own battles" on public.trader_battles for insert to authenticated with check (created_by = auth.uid());
drop policy if exists "battle participants are public" on public.battle_participants;
create policy "battle participants are public" on public.battle_participants for select using (true);
drop policy if exists "battle results are public" on public.battle_results;
create policy "battle results are public" on public.battle_results for select using (true);

drop policy if exists "follows are publicly readable" on public.follows;
create policy "follows are publicly readable" on public.follows for select using (true);
drop policy if exists "users manage their follows" on public.follows;
create policy "users manage their follows" on public.follows for all to authenticated
  using (follower_user_id = auth.uid()) with check (follower_user_id = auth.uid());

drop policy if exists "activity feed is public" on public.activity_feed;
create policy "activity feed is public" on public.activity_feed for select using (true);
drop policy if exists "notifications are private to the recipient" on public.notifications;
create policy "notifications are private to the recipient" on public.notifications for select to authenticated using (user_id = auth.uid());
drop policy if exists "users update their notifications" on public.notifications;
create policy "users update their notifications" on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "comments are public" on public.comments;
create policy "comments are public" on public.comments for select using (true);
drop policy if exists "users create their own comments" on public.comments;
create policy "users create their own comments" on public.comments for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "users delete their own comments" on public.comments;
create policy "users delete their own comments" on public.comments for delete to authenticated using (user_id = auth.uid());

drop policy if exists "reactions are public" on public.reactions;
create policy "reactions are public" on public.reactions for select using (true);
drop policy if exists "users manage their own reactions" on public.reactions;
create policy "users manage their own reactions" on public.reactions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Jobs, provider cursors and audit logs are service-role only: no client policies are defined.
