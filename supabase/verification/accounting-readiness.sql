do $$
begin
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'Supabase migration history is missing. Run supabase db push.';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '202612290007') then
    raise exception 'Migration 007 is not recorded as applied.';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '202612290008') then
    raise exception 'Migration 008 is not recorded as applied.';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '202612290009') then
    raise exception 'Migration 009 is not recorded as applied.';
  end if;
  if to_regclass('public.accounting_reconciliation') is null then
    raise exception 'Migration 007 table public.accounting_reconciliation is missing.';
  end if;
  if to_regclass('public.realized_trade_matches') is null then
    raise exception 'Migration 008 table public.realized_trade_matches is missing.';
  end if;
  if to_regprocedure('public.replace_wallet_accounting(uuid,jsonb,jsonb,jsonb)') is null then
    raise exception 'Migration 008 atomic RPC signature is missing.';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='trading_positions' and column_name='current_price_source')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='trading_positions' and column_name='unrealized_pnl_usd') then
    raise exception 'Migration 007 valuation columns are missing.';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='swaps' and column_name='leg_index')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='position_lots' and column_name='source_leg_index') then
    raise exception 'Migration 008 leg-index columns are missing.';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='transactions' and column_name='normalization_status')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='accounting_reconciliation' and column_name='unparsed_transaction_count')
     or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='trader_metrics' and column_name='unparsed_transactions_count') then
    raise exception 'Migration 009 transaction normalization audit columns are missing.';
  end if;
  if not exists (select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
                 where n.nspname='public' and c.relname='realized_trade_matches' and c.relrowsecurity) then
    raise exception 'RLS is not enabled on public.realized_trade_matches.';
  end if;
  if not has_function_privilege('service_role','public.replace_wallet_accounting(uuid,jsonb,jsonb,jsonb)','EXECUTE') then
    raise exception 'service_role cannot execute replace_wallet_accounting.';
  end if;
  if has_function_privilege('anon','public.replace_wallet_accounting(uuid,jsonb,jsonb,jsonb)','EXECUTE')
     or has_function_privilege('authenticated','public.replace_wallet_accounting(uuid,jsonb,jsonb,jsonb)','EXECUTE') then
    raise exception 'replace_wallet_accounting is exposed to client roles.';
  end if;
end $$;

select 'migration_007' as check_name, version, name from supabase_migrations.schema_migrations where version='202612290007'
union all
select 'migration_008', version, name from supabase_migrations.schema_migrations where version='202612290008'
union all
select 'migration_009', version, name from supabase_migrations.schema_migrations where version='202612290009';

with swap_quality as (
  select wallet_id,
    count(*) filter (where kind='swap') as unsupported_swaps,
    count(*) filter (where kind in ('buy','sell') and quote_value_usd is null) as buy_sell_missing_usd_quote,
    count(*) filter (where kind in ('buy','sell') and fee_usd is null) as buy_sell_missing_fee
  from public.swaps
  group by wallet_id
),
transaction_quality as (
  select wallet_id,
    count(*) filter (where succeeded=true and normalization_status <> 'normalized') as successful_transactions_not_normalized
  from public.transactions
  group by wallet_id
)
select w.address,
  coalesce(s.unsupported_swaps,0) as unsupported_swaps,
  coalesce(s.buy_sell_missing_usd_quote,0) as buy_sell_missing_usd_quote,
  coalesce(s.buy_sell_missing_fee,0) as buy_sell_missing_fee,
  coalesce(t.successful_transactions_not_normalized,0) as successful_transactions_not_normalized
from public.tracked_wallets w
left join swap_quality s on s.wallet_id=w.id
left join transaction_quality t on t.wallet_id=w.id
where coalesce(s.unsupported_swaps,0)>0
   or coalesce(s.buy_sell_missing_usd_quote,0)>0
   or coalesce(s.buy_sell_missing_fee,0)>0
   or coalesce(t.successful_transactions_not_normalized,0)>0
order by unsupported_swaps desc, buy_sell_missing_usd_quote desc limit 100;

select w.address,p.mint,p.quantity,p.known_cost_basis_usd,p.unknown_basis_quantity,
  p.current_price_usd,p.current_price_source,p.current_price_observed_at,
  case when p.current_price_usd is null then 'missing_market_price'
       when p.unknown_basis_quantity>0 then 'unknown_acquisition_basis' else 'review' end as issue
from public.trading_positions p join public.tracked_wallets w on w.id=p.wallet_id
where p.quantity>0 and (p.current_price_usd is null or p.unknown_basis_quantity>0)
order by w.address,p.mint limit 500;

select w.address,r.accounting_version,r.event_count,r.unsupported_swap_count,r.unparsed_transaction_count,
  r.unmatched_sale_quantity,r.unknown_basis_sold_quantity,r.unmatched_transfer_out_quantity,
  r.status,r.warnings,r.created_at
from public.accounting_reconciliation r join public.tracked_wallets w on w.id=r.wallet_id
order by r.created_at desc limit 500;

select w.address,m.mint,m.quantity,m.cost_basis_usd,m.net_proceeds_usd,m.realized_pnl_usd,
  'https://solscan.io/tx/' || m.buy_signature as buy_solscan_url,
  'https://solscan.io/tx/' || m.sell_signature as sell_solscan_url,m.closed_at
from public.realized_trade_matches m join public.tracked_wallets w on w.id=m.wallet_id
order by m.closed_at desc limit 200;

-- Successful but unnormalized transactions are review candidates, not necessarily swaps.
select w.address,t.signature,t.block_time,'https://solscan.io/tx/' || t.signature as solscan_url
from public.transactions t join public.tracked_wallets w on w.id=t.wallet_id
left join public.swaps s on s.transaction_id=t.id
where t.succeeded=true and s.id is null
order by t.block_time desc nulls last limit 200;

select
  w.address,
  t.signature,
  t.block_time,
  t.normalization_status,
  t.normalization_reason,
  'https://solscan.io/tx/' || t.signature as solscan_url
from public.transactions t
join public.tracked_wallets w on w.id=t.wallet_id
where t.succeeded=true
  and t.normalization_status <> 'normalized'
order by t.block_time desc nulls last
limit 500;

