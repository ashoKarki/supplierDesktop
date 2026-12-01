begin;
select plan(9);

insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data)
values ('38000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated',
  'documents@example.test', now(),
  '{"enrollment_type":"owner","administrator_name":"Document owner","company_name":"Document company","country":"AT","business_details":"Test"}');
set local role authenticated;
select set_config('request.jwt.claim.sub', '38000000-0000-0000-0000-000000000001', true);
select set_config('test.document_company', public.create_owner_workspace()::text, true);
reset role;

insert into public.suppliers (id, company_id, name) values
  ('38100000-0000-0000-0000-000000000001', current_setting('test.document_company')::uuid, 'Document supplier');
insert into public.document_requirements (id, company_id, name, renewal_months) values
  ('38200000-0000-0000-0000-000000000001', current_setting('test.document_company')::uuid, 'Quality certificate', 12);
insert into public.document_requests (id, company_id, supplier_id) values
  ('38300000-0000-0000-0000-000000000001', current_setting('test.document_company')::uuid,
    '38100000-0000-0000-0000-000000000001'),
  ('38300000-0000-0000-0000-000000000002', current_setting('test.document_company')::uuid,
    '38100000-0000-0000-0000-000000000001');
insert into public.document_request_items (id, company_id, request_id, requirement_id, status, expires_on) values
  ('38400000-0000-0000-0000-000000000001', current_setting('test.document_company')::uuid,
    '38300000-0000-0000-0000-000000000001', '38200000-0000-0000-0000-000000000001', 'requested', null),
  ('38400000-0000-0000-0000-000000000002', current_setting('test.document_company')::uuid,
    '38300000-0000-0000-0000-000000000002', '38200000-0000-0000-0000-000000000001', 'approved',
    timezone('Europe/Vienna', now())::date + 45);
insert into public.document_versions
  (id, company_id, item_id, version_number, storage_path, filename, content_type, size_bytes, expires_on, created_at)
values
  ('38500000-0000-0000-0000-000000000001', current_setting('test.document_company')::uuid,
    '38400000-0000-0000-0000-000000000002', 1, 'test/old.pdf', 'old.pdf', 'application/pdf', 100,
    timezone('Europe/Vienna', now())::date + 30, now() - interval '2 days'),
  ('38500000-0000-0000-0000-000000000002', current_setting('test.document_company')::uuid,
    '38400000-0000-0000-0000-000000000002', 2, 'test/latest.pdf', 'latest.pdf', 'application/pdf', 100,
    timezone('Europe/Vienna', now())::date + 45, now() - interval '1 day');

set local role authenticated;
select set_config('request.jwt.claim.sub', '38000000-0000-0000-0000-000000000001', true);
select set_config('test.document_page',
  public.workspace_document_page(current_setting('test.document_company')::uuid, 50, 0)::text, true);
select is((current_setting('test.document_page')::jsonb->>'total')::integer,
  2, 'document page returns company request items');
select is(current_setting('test.document_page')::jsonb->'rows'->0->>'filename',
  'latest.pdf', 'document page selects the latest version');
select is((current_setting('test.document_page')::jsonb->'rows'->0->>'version_number')::integer,
  2, 'document page returns the latest version number');
select is((public.workspace_document_page(current_setting('test.document_company')::uuid, 50, 0, 'requested')
  ->>'total')::integer, 1, 'document status filter is applied');
select is((public.workspace_document_page(current_setting('test.document_company')::uuid, 50, 0, null, 'latest.pdf')
  ->>'total')::integer, 1, 'document search matches the latest filename');
select is(public.workspace_document_page(current_setting('test.document_company')::uuid, 1, 1)
  ->'rows'->0->>'status', 'requested', 'document pagination returns the next item');
select throws_ok($$select public.workspace_document_page(current_setting('test.document_company')::uuid, 50, 0, 'superseded')$$,
  '22023', null, 'unsupported document status filters are rejected');
select throws_ok($$select public.workspace_document_page(current_setting('test.document_company')::uuid, 101, 0)$$,
  '22023', null, 'oversized document pages are rejected');
select throws_ok($$select public.workspace_document_page('38900000-0000-0000-0000-000000000001', 50, 0)$$,
  '42501', null, 'members cannot read another company document page');
select * from finish();
rollback;
