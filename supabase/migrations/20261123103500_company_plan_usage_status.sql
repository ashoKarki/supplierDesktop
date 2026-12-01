create or replace function public.company_plan_usage(target_company uuid)
returns table (
  plan text,
  status text,
  supplier_limit integer,
  member_limit integer,
  storage_limit_bytes bigint,
  supplier_count bigint,
  member_count bigint,
  storage_used_bytes bigint,
  trial_ends_at timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean,
  grace_until timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  selected_plan text;
  selected_status text;
  billing_row public.company_billing%rowtype;
  trial_end timestamptz;
  limits record;
begin
  if not public.has_company_membership_role(
    target_company, array['owner', 'admin', 'quality_manager', 'procurement_manager', 'viewer']
  ) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  select b.* into billing_row from public.company_billing b where b.company_id = target_company;
  select t.ends_at into trial_end from public.company_trials t where t.company_id = target_company;
  selected_plan := case
    when billing_row.status in ('incomplete', 'trialing') and trial_end > now() then 'growth'
    else coalesce(billing_row.plan, 'growth')
  end;
  selected_status := case
    when billing_row.company_id is null and trial_end > now() then 'trialing'
    when billing_row.company_id is null then 'suspended'
    when billing_row.status = 'incomplete' and trial_end > now() then 'trialing'
    when billing_row.status = 'incomplete' then 'suspended'
    when billing_row.status = 'past_due' and billing_row.grace_until <= now() then 'suspended'
    when billing_row.status = 'trialing'
      and (billing_row.current_period_end is null or billing_row.current_period_end <= now()) then 'suspended'
    when billing_row.status in ('active', 'trialing') and billing_row.cancel_at_period_end
      and (billing_row.current_period_end is null or billing_row.current_period_end <= now()) then 'suspended'
    when billing_row.status = 'canceled' then 'suspended'
    else billing_row.status
  end;
  select * into limits from public.company_plan_limits(selected_plan);
  return query select
    selected_plan,
    selected_status,
    limits.supplier_limit,
    limits.member_limit,
    limits.storage_limit_bytes,
    (select count(*) from public.suppliers s where s.company_id = target_company),
    (select count(*) from public.company_memberships m where m.company_id = target_company),
    (select coalesce(sum(v.size_bytes), 0)::bigint from public.document_versions v where v.company_id = target_company),
    trial_end,
    billing_row.current_period_end,
    coalesce(billing_row.cancel_at_period_end, false),
    billing_row.grace_until;
end;
$$;
