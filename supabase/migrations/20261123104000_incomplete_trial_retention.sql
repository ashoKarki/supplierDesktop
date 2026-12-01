create or replace function public.process_company_lifecycle()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  changed integer := 0;
  updated_count integer;
begin
  insert into public.company_billing (
    company_id, plan, status, suspended_at, delete_after, updated_at
  )
  select t.company_id, 'growth', 'suspended', t.ends_at, t.ends_at + interval '6 months', now()
  from public.company_trials t
  where t.ends_at <= now()
    and not exists (select 1 from public.company_billing b where b.company_id = t.company_id)
  on conflict (company_id) do nothing;
  get diagnostics updated_count = row_count;
  changed := changed + updated_count;

  update public.company_billing b
  set status = 'suspended',
      suspended_at = t.ends_at,
      delete_after = t.ends_at + interval '6 months',
      checkout_plan = null,
      checkout_expires_at = null,
      updated_at = now()
  from public.company_trials t
  where b.company_id = t.company_id and b.status = 'incomplete' and t.ends_at <= now();
  get diagnostics updated_count = row_count;
  changed := changed + updated_count;

  update public.company_billing
  set status = 'suspended',
      suspended_at = grace_until,
      delete_after = grace_until + interval '6 months',
      grace_until = null,
      updated_at = now()
  where status = 'past_due' and grace_until <= now();
  get diagnostics updated_count = row_count;
  changed := changed + updated_count;

  update public.company_billing
  set status = 'suspended',
      suspended_at = current_period_end,
      delete_after = current_period_end + interval '6 months',
      updated_at = now()
  where status in ('active', 'trialing') and cancel_at_period_end
    and current_period_end <= now();
  get diagnostics updated_count = row_count;
  changed := changed + updated_count;
  return changed;
end;
$$;
