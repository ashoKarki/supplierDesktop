create table public.company_billing (
  company_id uuid primary key references public.companies(id) on delete cascade,
  plan text not null check (plan in ('starter', 'growth', 'pro')),
  status text not null check (status in ('trialing', 'active', 'past_due', 'incomplete', 'canceled', 'suspended')),
  stripe_customer_id text unique,
  stripe_subscription_id text unique,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  past_due_since timestamptz,
  grace_until timestamptz,
  suspended_at timestamptz,
  delete_after timestamptz,
  updated_at timestamptz not null default now(),
  check ((status = 'past_due') = (grace_until is not null)),
  check (delete_after is null or suspended_at is not null)
);

alter table public.company_billing enable row level security;
revoke all on public.company_billing from public, anon, authenticated, service_role;

create function public.has_company_membership_role(target_company uuid, allowed_roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.company_memberships m
    where m.company_id = target_company
      and m.user_id = (select auth.uid())
      and m.role = any(allowed_roles)
  );
$$;

create function public.company_workspace_active(target_company uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when b.company_id is null then exists (
      select 1 from public.company_trials t
      where t.company_id = target_company and t.ends_at > now()
    )
    when b.status = 'trialing' then
      coalesce(b.current_period_end > now(), false)
    when b.status = 'active' then
      not b.cancel_at_period_end or coalesce(b.current_period_end > now(), false)
    when b.status = 'past_due' then coalesce(b.grace_until > now(), false)
    else false
  end
  from (select target_company as company_id) c
  left join public.company_billing b on b.company_id = c.company_id;
$$;

create or replace function public.has_company_role(target_company uuid, allowed_roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_company_membership_role(target_company, allowed_roles)
    and public.company_workspace_active(target_company);
$$;

revoke all on function public.has_company_membership_role(uuid, text[]) from public, anon;
revoke all on function public.company_workspace_active(uuid) from public, anon;
revoke all on function public.has_company_role(uuid, text[]) from public, anon;
grant execute on function public.has_company_membership_role(uuid, text[]) to authenticated;
grant execute on function public.company_workspace_active(uuid) to authenticated;
grant execute on function public.has_company_role(uuid, text[]) to authenticated;

drop policy companies_select on public.companies;
create policy companies_select on public.companies for select to authenticated
  using (public.has_company_membership_role(id, array['owner', 'admin', 'quality_manager', 'procurement_manager', 'viewer']));
drop policy memberships_select on public.company_memberships;
create policy memberships_select on public.company_memberships for select to authenticated
  using (public.has_company_membership_role(company_id, array['owner', 'admin', 'quality_manager', 'procurement_manager', 'viewer']));
drop policy company_trials_select on public.company_trials;
create policy company_trials_select on public.company_trials for select to authenticated
  using (public.has_company_membership_role(company_id, array['owner', 'admin']));

create function public.company_plan_limits(target_plan text)
returns table (supplier_limit integer, member_limit integer, storage_limit_bytes bigint)
language sql
immutable
set search_path = ''
as $$
  select case target_plan
    when 'starter' then 25
    when 'growth' then 100
    when 'pro' then 300
  end,
  case target_plan
    when 'starter' then 3
    when 'growth' then 10
    when 'pro' then 25
  end,
  case target_plan
    when 'starter' then 5::bigint * 1024 * 1024 * 1024
    when 'growth' then 25::bigint * 1024 * 1024 * 1024
    when 'pro' then 100::bigint * 1024 * 1024 * 1024
  end;
$$;

create function public.company_plan_usage(target_company uuid)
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
  selected_plan := coalesce(billing_row.plan, 'growth');
  selected_status := case
    when billing_row.company_id is null and trial_end > now() then 'trialing'
    when billing_row.company_id is null then 'suspended'
    when billing_row.status = 'past_due' and billing_row.grace_until <= now() then 'suspended'
    when billing_row.status in ('active', 'trialing') and billing_row.cancel_at_period_end
      and billing_row.current_period_end <= now() then 'suspended'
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

create or replace function public.enforce_company_capacity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_count bigint;
  selected_plan text;
  supplier_cap integer;
  member_cap integer;
begin
  if tg_op = 'UPDATE' and new.company_id = old.company_id then
    return new;
  end if;

  if tg_table_name = 'suppliers' and auth.uid() is not null
    and not public.has_company_role(new.company_id, array['owner', 'admin', 'procurement_manager']) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  perform 1 from public.companies where id = new.company_id for update;
  if not found then
    raise exception 'Company not found' using errcode = '23503';
  end if;
  if not public.company_workspace_active(new.company_id) then
    raise exception 'Company workspace is suspended' using errcode = 'P1006';
  end if;

  select coalesce(b.plan, 'growth') into selected_plan
    from public.companies c
    left join public.company_billing b on b.company_id = c.id
    where c.id = new.company_id;
  select l.supplier_limit, l.member_limit into supplier_cap, member_cap
    from public.company_plan_limits(selected_plan) l;

  if tg_table_name = 'suppliers' then
    select count(*) into current_count from public.suppliers where company_id = new.company_id;
    if current_count >= supplier_cap then
      raise exception 'Company supplier limit reached' using errcode = 'P1001';
    end if;
  else
    select count(*) into current_count from public.company_memberships where company_id = new.company_id;
    if current_count >= member_cap then
      raise exception 'Company member limit reached' using errcode = 'P1002';
    end if;
  end if;
  return new;
end;
$$;

create function public.enforce_company_storage_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  storage_cap bigint;
  used_bytes bigint;
  selected_plan text;
begin
  perform 1 from public.companies where id = new.company_id for update;
  if not found or not public.company_workspace_active(new.company_id) then
    raise exception 'Company workspace is suspended' using errcode = 'P1006';
  end if;
  select coalesce(b.plan, 'growth') into selected_plan
    from public.companies c
    left join public.company_billing b on b.company_id = c.id
    where c.id = new.company_id;
  select l.storage_limit_bytes into storage_cap from public.company_plan_limits(selected_plan) l;
  select coalesce(sum(v.size_bytes), 0) into used_bytes
    from public.document_versions v where v.company_id = new.company_id;
  if used_bytes + new.size_bytes > storage_cap then
    raise exception 'Company storage limit reached' using errcode = 'P1005';
  end if;
  return new;
end;
$$;

revoke all on function public.company_plan_limits(text) from public, anon;
revoke all on function public.company_plan_usage(uuid) from public, anon;
revoke all on function public.enforce_company_capacity() from public, anon, authenticated;
revoke all on function public.enforce_company_storage_limit() from public, anon, authenticated;
grant execute on function public.company_plan_usage(uuid) to authenticated;

create trigger enforce_document_storage_capacity
  before insert on public.document_versions
  for each row execute function public.enforce_company_storage_limit();
