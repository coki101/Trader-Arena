alter table public.trader_metrics
  add column if not exists unsupported_swaps_count integer not null default 0;
