alter table public.trader_metrics
  add column if not exists unmatched_transfer_out_quantity numeric(38,18) not null default 0;
