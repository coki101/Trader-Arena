alter table public.tracked_wallets
  add column if not exists latest_signature text,
  add column if not exists refresh_cursor text,
  add column if not exists refresh_newest_signature text,
  add column if not exists last_refresh_at timestamptz;

drop index if exists public.idx_one_active_wallet_sync_job;
create unique index if not exists idx_one_active_wallet_job
on public.ingestion_jobs(wallet_id)
where job_type in ('wallet_sync', 'wallet_refresh')
  and status in ('queued', 'processing');

drop function if exists public.claim_wallet_sync_jobs(integer);

create function public.claim_wallet_sync_jobs(p_limit integer default 1)
returns table(id uuid, wallet_id uuid, job_type text, attempts integer)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  with candidates as materialized (
    select j.id
    from public.ingestion_jobs as j
    where j.job_type in ('wallet_sync', 'wallet_refresh')
      and j.status = 'queued'
    order by j.created_at asc
    for update skip locked
    limit greatest(1, least(coalesce(p_limit, 1), 5))
  )
  update public.ingestion_jobs as j
  set status = 'processing',
      started_at = now(),
      attempts = j.attempts + 1
  from candidates as c
  where j.id = c.id
  returning j.id, j.wallet_id, j.job_type, j.attempts;
end;
$$;

revoke all on function public.claim_wallet_sync_jobs(integer) from public, anon, authenticated;
grant execute on function public.claim_wallet_sync_jobs(integer) to service_role;
