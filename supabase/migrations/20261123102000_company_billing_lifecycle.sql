alter table public.company_billing
  add column checkout_plan text check (checkout_plan in ('starter', 'growth', 'pro')),
  add column checkout_expires_at timestamptz,
  add column last_stripe_event_created bigint;

grant select, insert, update, delete on public.company_billing to service_role;

create table public.stripe_webhook_events (
  event_id text primary key,
  event_type text not null,
  company_id uuid,
  created_at timestamptz not null default now()
);
alter table public.stripe_webhook_events enable row level security;
revoke all on public.stripe_webhook_events from public, anon, authenticated, service_role;

create table public.company_deletion_claims (
  company_id uuid primary key references public.companies(id) on delete cascade,
  lease_token uuid not null,
  lease_until timestamptz not null
);
alter table public.company_deletion_claims enable row level security;
revoke all on public.company_deletion_claims from public, anon, authenticated, service_role;

create index company_billing_lifecycle_idx
  on public.company_billing(status, grace_until, delete_after);

create or replace function public.company_workspace_active(target_company uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when b.company_id is null or b.status = 'incomplete' then exists (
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
    when billing_row.status = 'trialing' and billing_row.current_period_end <= now() then 'suspended'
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
  select case
      when b.status in ('incomplete', 'trialing') and t.ends_at > now() then 'growth'
      else coalesce(b.plan, 'growth')
    end
    into selected_plan
    from public.companies c
    left join public.company_billing b on b.company_id = c.id
    left join public.company_trials t on t.company_id = c.id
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

create or replace function public.enforce_company_storage_limit()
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
  select case
      when b.status in ('incomplete', 'trialing') and t.ends_at > now() then 'growth'
      else coalesce(b.plan, 'growth')
    end
    into selected_plan
    from public.companies c
    left join public.company_billing b on b.company_id = c.id
    left join public.company_trials t on t.company_id = c.id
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

create function public.claim_company_checkout(
  target_company uuid,
  target_plan text,
  expires_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  billing_row public.company_billing%rowtype;
begin
  if target_plan not in ('starter', 'growth', 'pro') or expires_at <= now() then
    raise exception 'Invalid checkout request' using errcode = '22023';
  end if;
  if not public.has_company_membership_role(target_company, array['owner', 'admin']) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  perform 1 from public.companies where id = target_company for update;
  if not found then
    raise exception 'Company not found' using errcode = '23503';
  end if;
  select b.* into billing_row from public.company_billing b
    where b.company_id = target_company for update;
  if billing_row.delete_after is not null and billing_row.delete_after <= now() then
    raise exception 'Company data is scheduled for deletion' using errcode = 'P1008';
  end if;
  if billing_row.status in ('active', 'trialing', 'past_due') then
    raise exception 'Company already has a subscription' using errcode = 'P1007';
  end if;
  if billing_row.stripe_subscription_id is not null and billing_row.status <> 'canceled' then
    raise exception 'Company subscription requires billing recovery' using errcode = 'P1007';
  end if;
  if billing_row.checkout_expires_at > now() then
    raise exception 'A checkout session is already pending' using errcode = 'P1007';
  end if;
  if billing_row.company_id is null then
    insert into public.company_billing (
      company_id, plan, status, checkout_plan, checkout_expires_at
    ) values (
      target_company, 'growth', 'incomplete', target_plan, expires_at
    );
  else
    update public.company_billing set checkout_plan = target_plan, checkout_expires_at = expires_at
      where company_id = target_company;
  end if;
end;
$$;

create function public.release_company_checkout(target_company uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_company_membership_role(target_company, array['owner', 'admin']) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  delete from public.company_billing
    where company_id = target_company and status = 'incomplete'
      and stripe_customer_id is null and stripe_subscription_id is null;
  update public.company_billing
    set checkout_plan = null, checkout_expires_at = null
    where company_id = target_company and checkout_expires_at is not null;
end;
$$;

create function public.apply_company_subscription_event(
  event_id text,
  event_type text,
  event_created bigint,
  target_company uuid,
  target_plan text,
  subscription_id text,
  customer_id text,
  subscription_status text,
  period_end timestamptz,
  cancel_at_period_end boolean
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  prior_created bigint;
  retention_start timestamptz;
begin
  if event_id is null or btrim(event_id) = '' or event_created is null
    or target_company is null or target_plan is null
    or subscription_id is null or customer_id is null
    or subscription_status is null or event_type is null
    or target_plan not in ('starter', 'growth', 'pro')
    or subscription_status not in ('trialing', 'active', 'past_due', 'incomplete', 'canceled', 'suspended')
    or event_type not in (
      'customer.subscription.created',
      'customer.subscription.updated',
      'customer.subscription.deleted',
      'customer.subscription.paused',
      'customer.subscription.resumed'
    ) then
    raise exception 'Invalid subscription event' using errcode = '22023';
  end if;
  perform 1 from public.companies where id = target_company for update;
  if not found then
    raise exception 'Company not found' using errcode = '23503';
  end if;
  insert into public.stripe_webhook_events (event_id, event_type, company_id)
    values (event_id, event_type, target_company)
    on conflict on constraint stripe_webhook_events_pkey do nothing;
  if not found then
    return 'duplicate';
  end if;
  select b.last_stripe_event_created into prior_created
    from public.company_billing b where b.company_id = target_company for update;
  if prior_created is not null and event_created < prior_created then
    return 'stale';
  end if;
  retention_start := to_timestamp(event_created);
  insert into public.company_billing (
    company_id, plan, status, stripe_customer_id, stripe_subscription_id,
    current_period_end, cancel_at_period_end, past_due_since, grace_until,
    suspended_at, delete_after, checkout_plan, checkout_expires_at,
    last_stripe_event_created, updated_at
  ) values (
    target_company,
    target_plan,
    subscription_status,
    customer_id,
    subscription_id,
    period_end,
    cancel_at_period_end,
    case when subscription_status = 'past_due' then retention_start else null end,
    case when subscription_status = 'past_due' then retention_start + interval '3 days' else null end,
    case when subscription_status in ('canceled', 'suspended') then retention_start else null end,
    case when subscription_status in ('canceled', 'suspended') then retention_start + interval '6 months' else null end,
    null,
    null,
    event_created,
    now()
  )
  on conflict (company_id) do update set
    plan = excluded.plan,
    status = excluded.status,
    stripe_customer_id = excluded.stripe_customer_id,
    stripe_subscription_id = excluded.stripe_subscription_id,
    current_period_end = excluded.current_period_end,
    cancel_at_period_end = excluded.cancel_at_period_end,
    past_due_since = excluded.past_due_since,
    grace_until = excluded.grace_until,
    suspended_at = excluded.suspended_at,
    delete_after = excluded.delete_after,
    checkout_plan = null,
    checkout_expires_at = null,
    last_stripe_event_created = excluded.last_stripe_event_created,
    updated_at = now();
  return 'applied';
end;
$$;

create function public.process_company_lifecycle()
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
  set status = 'canceled',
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
  set suspended_at = grace_until,
      delete_after = grace_until + interval '6 months',
      updated_at = now()
  where status = 'past_due' and grace_until <= now() and suspended_at is null;
  get diagnostics updated_count = row_count;
  changed := changed + updated_count;

  update public.company_billing
  set status = 'canceled',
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

create function public.claim_due_company_deletions(batch_size integer default 20)
returns table (company_id uuid, lease_token uuid, object_paths text[])
language sql
security definer
set search_path = ''
as $$
  with due as (
    select b.company_id
    from public.company_billing b
    left join public.company_deletion_claims c on c.company_id = b.company_id
    where b.status in ('suspended', 'canceled', 'past_due') and b.delete_after <= now()
      and (c.company_id is null or c.lease_until <= now())
    order by b.delete_after, b.company_id
    for update of b skip locked
    limit greatest(1, least(batch_size, 100))
  ),
  claimed as (
    insert into public.company_deletion_claims (company_id, lease_token, lease_until)
    select d.company_id, gen_random_uuid(), now() + interval '5 minutes' from due d
    on conflict (company_id) do update
      set lease_token = excluded.lease_token, lease_until = excluded.lease_until
      where public.company_deletion_claims.lease_until <= now()
    returning public.company_deletion_claims.company_id, public.company_deletion_claims.lease_token
  )
  select c.company_id, c.lease_token,
    coalesce(array_agg(v.storage_path) filter (where v.storage_path is not null), '{}'::text[])
  from claimed c
  left join public.document_versions v on v.company_id = c.company_id
  group by c.company_id, c.lease_token;
$$;

create function public.complete_company_deletion(target_company uuid, target_lease uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.company_deletion_claims c
    join public.company_billing b on b.company_id = c.company_id
    where c.company_id = target_company and c.lease_token = target_lease
      and b.status in ('suspended', 'canceled', 'past_due') and b.delete_after <= now()
  ) then
    return false;
  end if;
  delete from public.companies where id = target_company;
  return found;
end;
$$;

revoke all on function public.claim_company_checkout(uuid, text, timestamptz) from public, anon;
revoke all on function public.release_company_checkout(uuid) from public, anon;
revoke all on function public.apply_company_subscription_event(text, text, bigint, uuid, text, text, text, text, timestamptz, boolean) from public, anon, authenticated;
revoke all on function public.process_company_lifecycle() from public, anon, authenticated;
revoke all on function public.claim_due_company_deletions(integer) from public, anon, authenticated;
revoke all on function public.complete_company_deletion(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_company_checkout(uuid, text, timestamptz) to authenticated;
grant execute on function public.release_company_checkout(uuid) to authenticated;
grant execute on function public.apply_company_subscription_event(text, text, bigint, uuid, text, text, text, text, timestamptz, boolean) to service_role;
grant execute on function public.process_company_lifecycle() to service_role;
grant execute on function public.claim_due_company_deletions(integer) to service_role;
grant execute on function public.complete_company_deletion(uuid, uuid) to service_role;
