alter table public.company_billing add column checkout_trial_end timestamptz;

create or replace function public.claim_company_checkout(
  target_company uuid,
  target_plan text,
  expires_at timestamptz,
  idempotency_key text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  billing_row public.company_billing%rowtype;
  trial_end timestamptz;
begin
  if target_plan is null or expires_at is null or idempotency_key is null
    or btrim(idempotency_key) = '' or length(idempotency_key) > 255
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
    if billing_row.checkout_plan <> target_plan then
      raise exception 'A checkout session for a different plan is pending' using errcode = 'P1007';
    end if;
    if billing_row.checkout_expires_at <= now() + interval '31 minutes'
      or billing_row.checkout_idempotency_key is null then
      raise exception 'A checkout session is already pending' using errcode = 'P1007';
    end if;
    return billing_row.checkout_idempotency_key;
  end if;
  select t.ends_at into trial_end from public.company_trials t where t.company_id = target_company;
  if trial_end <= now() + interval '48 hours' then
    trial_end := null;
  end if;
  if billing_row.company_id is null then
    insert into public.company_billing (
      company_id, plan, status, checkout_plan, checkout_expires_at,
      checkout_idempotency_key, checkout_trial_end
    ) values (
      target_company, 'growth', 'incomplete', target_plan, expires_at,
      idempotency_key, trial_end
    );
  else
    update public.company_billing
      set checkout_plan = target_plan,
          checkout_expires_at = expires_at,
          checkout_idempotency_key = idempotency_key,
          checkout_trial_end = trial_end
      where company_id = target_company;
  end if;
  return idempotency_key;
end;
$$;

create or replace function public.release_company_checkout(target_company uuid, target_key text)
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
      and stripe_customer_id is null and stripe_subscription_id is null
      and checkout_idempotency_key = target_key;
  update public.company_billing
    set checkout_plan = null, checkout_expires_at = null,
        checkout_idempotency_key = null, checkout_trial_end = null
    where company_id = target_company and checkout_expires_at is not null
      and checkout_idempotency_key = target_key;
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
      checkout_idempotency_key = null,
      checkout_trial_end = null,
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

create function public.clear_company_checkout_on_subscription()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.stripe_subscription_id is not null
    and new.stripe_subscription_id is distinct from old.stripe_subscription_id then
    new.checkout_plan := null;
    new.checkout_expires_at := null;
    new.checkout_idempotency_key := null;
    new.checkout_trial_end := null;
  end if;
  return new;
end;
$$;

create trigger clear_company_checkout_on_subscription
before update on public.company_billing
for each row execute function public.clear_company_checkout_on_subscription();

revoke all on function public.clear_company_checkout_on_subscription() from public, anon, authenticated;
grant execute on function public.claim_company_checkout(uuid, text, timestamptz, text) to authenticated;
grant execute on function public.release_company_checkout(uuid, text) to authenticated;
