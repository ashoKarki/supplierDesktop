begin;
select plan(29);

insert into public.companies (id, name, country, business_details) values
  ('30000000-0000-0000-0000-000000000001', 'Billing lifecycle', 'AT', 'Billing test'),
  ('30000000-0000-0000-0000-000000000002', 'Expired trial', 'DE', 'Billing test'),
  ('30000000-0000-0000-0000-000000000003', 'Interrupted checkout', 'NL', 'Billing test');
insert into auth.users (id, aud, role, email, email_confirmed_at)
values
  ('30000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 'billing-owner@example.test', now()),
  ('30000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 'billing-viewer@example.test', now()),
  ('30000000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', 'billing-expired@example.test', now()),
  ('30000000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', 'billing-incomplete@example.test', now());
insert into public.company_memberships (company_id, user_id, role) values
  ('30000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'owner'),
  ('30000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 'viewer'),
  ('30000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000003', 'owner'),
  ('30000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000004', 'owner');
update public.company_trials
set started_at = now() - interval '30 days 1 minute', ends_at = now() - interval '1 minute'
where company_id in ('30000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000003');
insert into public.company_billing (company_id, plan, status, checkout_plan, checkout_expires_at)
values ('30000000-0000-0000-0000-000000000003', 'growth', 'incomplete', 'starter', now() - interval '1 minute');

set local role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000001', true);
select is(public.claim_company_checkout(
  '30000000-0000-0000-0000-000000000001', 'starter', now() + interval '2 hours', 'checkout-key-1'
), 'checkout-key-1', 'owner can claim a company checkout');
select is(public.company_workspace_active('30000000-0000-0000-0000-000000000001'),
  true, 'checkout claim preserves access during the active trial');
select is((select plan from public.company_plan_usage('30000000-0000-0000-0000-000000000001')),
  'growth', 'active trial keeps Growth entitlements during checkout');
select is(public.claim_company_checkout(
  '30000000-0000-0000-0000-000000000001', 'starter', now() + interval '2 hours', 'checkout-retry'
), 'checkout-key-1', 'same-plan retry reuses Stripe idempotency key');
select throws_ok($$select public.claim_company_checkout(
  '30000000-0000-0000-0000-000000000001', 'pro', now() + interval '2 hours', 'checkout-key-2'
)$$, 'P1007', null, 'concurrent checkout for another plan is rejected');
select set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000002', true);
select throws_ok($$select public.claim_company_checkout(
  '30000000-0000-0000-0000-000000000001', 'pro', now() + interval '2 hours', 'viewer-key'
)$$, '42501', null, 'viewer cannot start billing checkout');
select set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000001', true);
select lives_ok($$select public.release_company_checkout('30000000-0000-0000-0000-000000000001', 'checkout-key-1')$$,
  'owner can release a failed checkout claim');
select is((select status from public.company_plan_usage('30000000-0000-0000-0000-000000000001')),
  'trialing', 'released checkout restores trial status');

reset role;
set local role service_role;
select is(public.apply_company_subscription_event(
  'evt_billing_1', 'customer.subscription.created', extract(epoch from now())::bigint,
  '30000000-0000-0000-0000-000000000001', 'pro', 'sub_billing_1', 'cus_billing_1',
  'active', now() + interval '30 days', false
), 'applied', 'subscription event applies the selected company plan');
select is(public.apply_company_subscription_event(
  'evt_billing_1', 'customer.subscription.created', extract(epoch from now())::bigint,
  '30000000-0000-0000-0000-000000000001', 'pro', 'sub_billing_1', 'cus_billing_1',
  'active', now() + interval '30 days', false
), 'duplicate', 'duplicate Stripe event is idempotent');
select is(public.apply_company_subscription_event(
  'evt_billing_stale', 'customer.subscription.updated', extract(epoch from now())::bigint - 1,
  '30000000-0000-0000-0000-000000000001', 'starter', 'sub_billing_1', 'cus_billing_1',
  'active', now() + interval '30 days', false
), 'stale', 'older subscription event is ignored');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000001', true);
select is((select plan from public.company_plan_usage('30000000-0000-0000-0000-000000000001')),
  'pro', 'stale event does not overwrite the current plan');
reset role;
set local role service_role;
select is(public.apply_company_subscription_event(
  'evt_billing_paused', 'customer.subscription.paused', extract(epoch from now())::bigint + 1,
  '30000000-0000-0000-0000-000000000001', 'pro', 'sub_billing_1', 'cus_billing_1',
  'suspended', now() + interval '30 days', false
), 'applied', 'paused subscription event is processed');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000001', true);
select is(public.company_workspace_active('30000000-0000-0000-0000-000000000001'),
  false, 'paused subscription suspends workspace access');
reset role;
set local role service_role;
select is(public.apply_company_subscription_event(
  'evt_billing_resumed', 'customer.subscription.resumed', extract(epoch from now())::bigint + 2,
  '30000000-0000-0000-0000-000000000001', 'pro', 'sub_billing_1', 'cus_billing_1',
  'active', now() + interval '30 days', false
), 'applied', 'resumed subscription event is processed');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000001', true);
select is(public.company_workspace_active('30000000-0000-0000-0000-000000000001'),
  true, 'resumed subscription restores workspace access');
reset role;
set local role service_role;
select is(public.apply_company_subscription_event(
  'evt_billing_past_due', 'customer.subscription.updated', extract(epoch from now())::bigint + 3,
  '30000000-0000-0000-0000-000000000001', 'pro', 'sub_billing_1', 'cus_billing_1',
  'past_due', now() + interval '30 days', false
), 'applied', 'past-due event applies a payment grace period');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000001', true);
select is((select status from public.company_plan_usage('30000000-0000-0000-0000-000000000001')),
  'past_due', 'workspace reports past-due status during grace');
reset role;
update public.company_billing set grace_until = now() - interval '1 minute'
where company_id = '30000000-0000-0000-0000-000000000001';
select is(public.process_company_lifecycle(), 3, 'lifecycle worker suspends failed payment and expired trials');
set local role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000001', true);
select is((select status from public.company_plan_usage('30000000-0000-0000-0000-000000000001')),
  'suspended', 'workspace is suspended when grace expires');
reset role;
select ok((select delete_after > now() + interval '5 months'
  and delete_after < now() + interval '6 months 1 day'
  from public.company_billing where company_id = '30000000-0000-0000-0000-000000000001'),
  'suspension starts six-month data retention');
select ok((select status = 'suspended' and delete_after > now() + interval '5 months'
  and delete_after < now() + interval '6 months 1 day'
  from public.company_billing where company_id = '30000000-0000-0000-0000-000000000002'),
  'expired trial is suspended with six-month retention');
select ok((select status = 'canceled' and checkout_expires_at is null
  and delete_after > now() + interval '5 months'
  from public.company_billing where company_id = '30000000-0000-0000-0000-000000000003'),
  'expired trial with an incomplete checkout receives retention');
set local role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000004', true);
select is((select status from public.company_plan_usage('30000000-0000-0000-0000-000000000003')),
  'suspended', 'expired incomplete subscription is inaccessible');
select lives_ok($$select public.claim_company_checkout(
  '30000000-0000-0000-0000-000000000003', 'starter', now() + interval '2 hours', 'reactivation-key'
)$$, 'owner can reactivate an expired subscription during retention');
reset role;
update public.company_billing set delete_after = now() - interval '1 minute'
where company_id = '30000000-0000-0000-0000-000000000001';
set local role service_role;
create temporary table test_deletion_claim as
  select * from public.claim_due_company_deletions(1);
select set_config('test.billing_lease', (
  select lease_token::text from test_deletion_claim
  where company_id = '30000000-0000-0000-0000-000000000001'
), true);
select is((select cardinality(object_paths)
  from test_deletion_claim
  where company_id = '30000000-0000-0000-0000-000000000001'),
  0, 'deletion claim includes the company storage paths');
select is(public.complete_company_deletion(
  '30000000-0000-0000-0000-000000000001', current_setting('test.billing_lease')::uuid
), true, 'worker can permanently delete a retained company');
reset role;
select is((select count(*) from public.stripe_webhook_events
  where company_id = '30000000-0000-0000-0000-000000000001'),
  5::bigint, 'unique webhook events remain recorded for idempotency');
select is((select count(*) from public.companies
  where id = '30000000-0000-0000-0000-000000000001'), 0::bigint, 'company deletion cascades database records');

select * from finish();
rollback;
