create table if not exists public.portfolio_snapshots (
  id uuid primary key default gen_random_uuid(),
  wallet_id uuid not null references public.tracked_wallets(id) on delete cascade,
  captured_at timestamptz not null default now(),
  total_value_usd numeric(38,12),
  realized_pnl_usd numeric(38,12),
  unrealized_pnl_usd numeric(38,12),
  known_cost_basis_usd numeric(38,12),
  unknown_basis_quantity numeric(38,18) not null default 0,
  unpriced_position_count integer not null default 0,
  valuation_status text not null default 'unavailable'
    check (valuation_status in ('complete','partial','unavailable')),
  source_version text not null,
  metadata jsonb not null default '{}'::jsonb,
  unique (wallet_id, captured_at)
);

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

create index if not exists idx_portfolio_snapshots_wallet_time
  on public.portfolio_snapshots(wallet_id, captured_at desc);
create index if not exists idx_token_prices_mint_time
  on public.token_prices(mint, observed_at desc);
create index if not exists idx_token_metadata_symbol
  on public.token_metadata(symbol);

alter table public.portfolio_snapshots enable row level security;
alter table public.token_metadata enable row level security;
alter table public.token_prices enable row level security;

drop policy if exists "public can read public portfolio snapshots" on public.portfolio_snapshots;
create policy "public can read public portfolio snapshots" on public.portfolio_snapshots
for select using (
  exists (
    select 1 from public.tracked_wallets w
    where w.id = wallet_id and w.is_public = true
  )
);

drop policy if exists "token metadata is publicly readable" on public.token_metadata;
create policy "token metadata is publicly readable" on public.token_metadata
for select using (true);

drop policy if exists "token prices are publicly readable" on public.token_prices;
create policy "token prices are publicly readable" on public.token_prices
for select using (true);

-- No client write policies: snapshot/market-data ingestion is server-only.
