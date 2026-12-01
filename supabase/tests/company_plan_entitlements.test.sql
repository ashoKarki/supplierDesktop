begin;
select plan(15);

insert into public.companies (id, name, country, business_details) values
  ('20000000-0000-0000-0000-000000000001', 'Starter workspace', 'AT', 'Plan test'),
  ('20000000-0000-0000-0000-000000000002', 'Expired workspace', 'DE', 'Plan test');
insert into auth.users (id, aud, role, email, email_confirmed_at)
select md5('plan-entitlement-' || n)::uuid, 'authenticated', 'authenticated',
  'plan-entitlement-' || n || '@example.test', now()
from generate_series(1, 4) as n;
insert into public.company_memberships (company_id, user_id, role) values
  ('20000000-0000-0000-0000-000000000001', md5('plan-entitlement-1')::uuid, 'owner'),
  ('20000000-0000-0000-0000-000000000001', md5('plan-entitlement-2')::uuid, 'viewer'),
  ('20000000-0000-0000-0000-000000000002', md5('plan-entitlement-3')::uuid, 'owner');
insert into public.company_billing (company_id, plan, status)
values ('20000000-0000-0000-0000-000000000001', 'starter', 'active');
update public.company_trials
set started_at = now() - interval '30 days 1 minute', ends_at = now() - interval '1 minute'
where company_id = '20000000-0000-0000-0000-000000000002';

select is((select supplier_limit from public.company_plan_limits('starter')), 25, 'Starter has 25 supplier seats');
select is((select member_limit from public.company_plan_limits('starter')), 3, 'Starter has 3 member seats');
select is((select supplier_limit from public.company_plan_limits('growth')), 100, 'Growth has 100 supplier seats');
select is((select member_limit from public.company_plan_limits('growth')), 10, 'Growth has 10 member seats');
select is((select supplier_limit from public.company_plan_limits('pro')), 300, 'Pro has 300 supplier seats');
select is((select member_limit from public.company_plan_limits('pro')), 25, 'Pro has 25 member seats');

set local role authenticated;
select set_config('request.jwt.claim.sub', md5('plan-entitlement-1')::uuid::text, true);
select is((select supplier_limit from public.company_plan_usage('20000000-0000-0000-0000-000000000001')),
  25, 'workspace owner reads its plan usage');
select lives_ok($$insert into public.suppliers (company_id, name)
  select '20000000-0000-0000-0000-000000000001', 'Starter supplier ' || n from generate_series(1, 25) n$$,
  'Starter workspace can add 25 suppliers');
select throws_ok($$insert into public.suppliers (company_id, name)
  values ('20000000-0000-0000-0000-000000000001', 'Over quota')$$,
  'P1001', null, 'Starter supplier quota is enforced');
select is((select supplier_count from public.company_plan_usage('20000000-0000-0000-0000-000000000001')),
  25::bigint, 'usage includes supplier records');
select set_config('request.jwt.claim.sub', md5('plan-entitlement-2')::uuid::text, true);
select is((select plan from public.company_plan_usage('20000000-0000-0000-0000-000000000001')),
  'starter', 'all company members can read plan usage');
select throws_ok($$select * from public.company_plan_usage('20000000-0000-0000-0000-000000000002')$$,
  '42501', null, 'members cannot read another company plan usage');
select set_config('request.jwt.claim.sub', md5('plan-entitlement-3')::uuid::text, true);
select is((select status from public.company_plan_usage('20000000-0000-0000-0000-000000000002')),
  'suspended', 'expired trial is reported as suspended');
select is(public.company_workspace_active('20000000-0000-0000-0000-000000000002'),
  false, 'expired trial disables workspace access');
select is((select count(*) from public.company_memberships where company_id = '20000000-0000-0000-0000-000000000002'),
  1::bigint, 'membership remains visible for billing recovery');

select * from finish();
rollback;
