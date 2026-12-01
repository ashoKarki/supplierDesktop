begin;
select plan(17);

insert into public.companies (id, name, country, business_details) values
  ('21000000-0000-0000-0000-000000000001', 'Invitation company A', 'AT', 'Local test'),
  ('21000000-0000-0000-0000-000000000002', 'Invitation company B', 'AT', 'Local test');
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data)
values
  (md5('invite-owner')::uuid, 'authenticated', 'authenticated', 'owner@example.test', now(), '{}'),
  (md5('invite-employee')::uuid, 'authenticated', 'authenticated', 'employee@example.test', now(), '{"full_name":"Invited Employee"}'),
  (md5('invite-other')::uuid, 'authenticated', 'authenticated', 'other@example.test', now(), '{}'),
  (md5('invite-viewer')::uuid, 'authenticated', 'authenticated', 'viewer@example.test', now(), '{}'),
  (md5('invite-overflow')::uuid, 'authenticated', 'authenticated', 'overflow@example.test', now(), '{}'),
  (md5('invite-reviewer')::uuid, 'authenticated', 'authenticated', 'reviewer@example.test', now(), '{}');
insert into public.company_memberships (company_id, user_id, role) values
  ('21000000-0000-0000-0000-000000000001', md5('invite-owner')::uuid, 'owner'),
  ('21000000-0000-0000-0000-000000000001', md5('invite-viewer')::uuid, 'viewer'),
  ('21000000-0000-0000-0000-000000000002', md5('invite-other')::uuid, 'owner');

set local role authenticated;
select set_config('request.jwt.claim.sub', md5('invite-owner')::uuid::text, true);
select lives_ok($$select * from public.create_company_invitation(
  '21000000-0000-0000-0000-000000000001', 'employee@example.test', 'quality_manager', repeat('a', 64))$$,
  'owner can create a scoped invitation');
reset role;
select is((select invite_email from public.preview_company_invitation(repeat('a', 64))),
  'employee@example.test', 'a valid token previews only its invitation');

set local role authenticated;
select throws_ok($$select count(*) from public.company_invitations$$, '42501', null,
  'members cannot read invitation token hashes directly');
set local role service_role;
select throws_ok($$select count(*) from public.company_invitations$$, '42501', null,
  'service role cannot read invitation token hashes directly');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', md5('invite-viewer')::uuid::text, true);
select throws_ok($$select * from public.create_company_invitation(
  '21000000-0000-0000-0000-000000000001', 'other@example.test', 'viewer', repeat('b', 64))$$,
  '42501', null, 'viewers cannot invite employees');
select set_config('request.jwt.claim.sub', md5('invite-other')::uuid::text, true);
select throws_ok($$select public.accept_company_invitation(repeat('a', 64))$$,
  'P1003', null, 'another company email cannot accept the invitation');
select set_config('request.jwt.claim.sub', md5('invite-owner')::uuid::text, true);
select lives_ok($$select * from public.create_company_invitation(
  '21000000-0000-0000-0000-000000000001', 'overflow@example.test', 'viewer', repeat('c', 64))$$,
  'owner can create a second invitation');
reset role;
select set_config('test.invite_id', (
  select id::text from public.company_invitations where token_hash = repeat('c', 64)
), true);
set local role authenticated;
select set_config('request.jwt.claim.sub', md5('invite-owner')::uuid::text, true);
select is(public.revoke_company_invitation(
  '21000000-0000-0000-0000-000000000001',
  current_setting('test.invite_id')::uuid),
  true, 'owner can revoke an invitation');
reset role;
select is((select count(*) from public.preview_company_invitation(repeat('c', 64))),
  0::bigint, 'revoked token cannot be previewed');

set local role authenticated;
select set_config('request.jwt.claim.sub', md5('invite-employee')::uuid::text, true);
select is(public.accept_company_invitation(repeat('a', 64)),
  '21000000-0000-0000-0000-000000000001'::uuid, 'invited verified user joins the selected company');
select is((select role from public.company_memberships
  where company_id = '21000000-0000-0000-0000-000000000001'
    and user_id = md5('invite-employee')::uuid),
  'quality_manager', 'the invited role is applied');
select is(public.accept_company_invitation(repeat('a', 64)),
  '21000000-0000-0000-0000-000000000001'::uuid, 'acceptance is safe to retry for the same user');
select set_config('request.jwt.claim.sub', md5('invite-owner')::uuid::text, true);
select lives_ok($$select * from public.create_company_invitation(
  '21000000-0000-0000-0000-000000000001', 'reviewer@example.test', 'reviewer', repeat('e', 64))$$,
  'owner can invite a reviewer');
select set_config('request.jwt.claim.sub', md5('invite-reviewer')::uuid::text, true);
select is(public.accept_company_invitation(repeat('e', 64)),
  '21000000-0000-0000-0000-000000000001'::uuid, 'reviewer joins the invited company');
select is((select role from public.company_memberships
  where company_id = '21000000-0000-0000-0000-000000000001'
    and user_id = md5('invite-reviewer')::uuid), 'reviewer', 'reviewer role is retained');
reset role;

insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data)
select md5('invite-capacity-' || n)::uuid, 'authenticated', 'authenticated',
  'capacity-' || n || '@example.test', now(), '{}'
from generate_series(1, 6) n;
insert into public.company_memberships (company_id, user_id, role)
select '21000000-0000-0000-0000-000000000001', md5('invite-capacity-' || n)::uuid, 'viewer'
from generate_series(1, 6) n;

set local role authenticated;
select set_config('request.jwt.claim.sub', md5('invite-owner')::uuid::text, true);
select lives_ok($$select * from public.create_company_invitation(
  '21000000-0000-0000-0000-000000000001', 'overflow@example.test', 'viewer', repeat('d', 64))$$,
  'pending invitations do not reserve member seats');
select set_config('request.jwt.claim.sub', md5('invite-overflow')::uuid::text, true);
select throws_ok($$select public.accept_company_invitation(repeat('d', 64))$$,
  'P1002', null, 'acceptance enforces the company member limit');
reset role;

select * from finish();
rollback;
