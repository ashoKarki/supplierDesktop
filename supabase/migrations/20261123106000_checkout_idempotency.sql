alter table public.company_billing add column checkout_idempotency_key text;

drop function public.claim_company_checkout(uuid, text, timestamptz);
drop function public.release_company_checkout(uuid);

create function public.claim_company_checkout(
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
    if billing_row.checkout_idempotency_key is null then
      raise exception 'A checkout session is already pending' using errcode = 'P1007';
    end if;
    return billing_row.checkout_idempotency_key;
  end if;
  if billing_row.company_id is null then
    insert into public.company_billing (
      company_id, plan, status, checkout_plan, checkout_expires_at, checkout_idempotency_key
    ) values (
      target_company, 'growth', 'incomplete', target_plan, expires_at, idempotency_key
    );
  else
    update public.company_billing
      set checkout_plan = target_plan,
          checkout_expires_at = expires_at,
          checkout_idempotency_key = idempotency_key
      where company_id = target_company;
  end if;
  return idempotency_key;
end;
$$;

create function public.release_company_checkout(target_company uuid, target_key text)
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
    set checkout_plan = null, checkout_expires_at = null, checkout_idempotency_key = null
    where company_id = target_company and checkout_expires_at is not null
      and checkout_idempotency_key = target_key;
end;
$$;

revoke all on function public.claim_company_checkout(uuid, text, timestamptz, text) from public, anon;
revoke all on function public.release_company_checkout(uuid, text) from public, anon;
grant execute on function public.claim_company_checkout(uuid, text, timestamptz, text) to authenticated;
grant execute on function public.release_company_checkout(uuid, text) to authenticated;
