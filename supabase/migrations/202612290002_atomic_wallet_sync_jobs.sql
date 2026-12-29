-- Atomic job claiming and duplicate protection for the Postgres-backed queue.

-- Recover abandoned worker leases. The worker execution limit is below 60 seconds;
-- a 15-minute lease safely allows transient network delays and deployment restarts.
update public.ingestion_jobs
set status = 'queued',
    started_at = null,
    last_error = coalesce(last_error, 'Recovered abandoned processing lease.')
where job_type = 'wallet_sync'
  and status = 'processing'
  and started_at < now() - interval '15 minutes';

create unique index if not exists idx_one_active_wallet_sync_job
on public.ingestion_jobs(wallet_id, job_type)
where job_type = 'wallet_sync'
  and status in ('queued', 'processing');

create or replace function public.claim_wallet_sync_jobs(p_limit integer default 1)
returns table(id uuid, wallet_id uuid, attempts integer)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  with candidates as materialized (
    select j.id
    from public.ingestion_jobs as j
    where j.job_type = 'wallet_sync'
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
  returning j.id, j.wallet_id, j.attempts;
end;
$$;

revoke all on function public.claim_wallet_sync_jobs(integer) from public, anon, authenticated;
grant execute on function public.claim_wallet_sync_jobs(integer) to service_role;
