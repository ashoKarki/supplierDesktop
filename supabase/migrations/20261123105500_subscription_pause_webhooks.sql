create or replace function public.apply_company_subscription_event(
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
