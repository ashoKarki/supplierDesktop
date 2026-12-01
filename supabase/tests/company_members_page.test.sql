begin;
select plan(3);

insert into public.companies (id, name, country, business_details) values
  ('23000000-0000-0000-0000-000000000001', 'Member company A', 'AT', 'Local test'),
  ('23000000-0000-0000-0000-000000000002', 'Member company B', 'AT', 'Local test');
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data)
values
  (md5('member-owner')::uuid, 'authenticated', 'authenticated', 'member-owner@example.test', now(), '{}'),
  (md5('member-viewer')::uuid, 'authenticated', 'authenticated', 'member-viewer@example.test', now(), '{}'),
  (md5('member-other')::uuid, 'authenticated', 'authenticated', 'member-other@example.test', now(), '{}');
insert into public.profiles (user_id, name) values
  (md5('member-owner')::uuid, 'Company Owner'),
  (md5('member-viewer')::uuid, 'Company Viewer'),
  (md5('member-other')::uuid, 'Other Company Member');
insert into public.company_memberships (company_id, user_id, role) values
  ('23000000-0000-0000-0000-000000000001', md5('member-owner')::uuid, 'owner'),
  ('23000000-0000-0000-0000-000000000001', md5('member-viewer')::uuid, 'viewer'),
  ('23000000-0000-0000-0000-000000000002', md5('member-other')::uuid, 'owner');

set local role authenticated;
select set_config('request.jwt.claim.sub', md5('member-viewer')::uuid::text, true);
select results_eq(
  $$select name, role from public.list_company_members('23000000-0000-0000-0000-000000000001') order by role$$,
  $$values ('Company Owner'::text, 'owner'::text), ('Company Viewer'::text, 'viewer'::text)$$,
  'workspace members can view only their company roster'
);
select throws_ok(
  $$select * from public.list_company_members('23000000-0000-0000-0000-000000000002')$$,
  '42501',
  null,
  'members cannot read another company roster'
);
reset role;
set local role anon;
select throws_ok(
  $$select * from public.list_company_members('23000000-0000-0000-0000-000000000001')$$,
  '42501',
  null,
  'anonymous callers cannot read a company roster'
);
reset role;

select * from finish();
rollback;
