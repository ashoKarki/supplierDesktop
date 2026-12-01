create or replace function public.claim_company_checkout(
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
  if target_plan is null or expires_at is null
    or target_plan not in ('starter', 'growth', 'pro')
    or expires_at <= now() or expires_at > now() + interval '24 hours' then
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

create or replace function public.claim_due_company_deletions(batch_size integer default 20)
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

create or replace function public.complete_company_deletion(target_company uuid, target_lease uuid)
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
