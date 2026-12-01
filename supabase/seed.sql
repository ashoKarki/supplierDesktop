insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values
  ('00000000-0000-0000-0000-000000000000', 'd1000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated',
    'elena@alpine-demo.supplierdesk.test', extensions.crypt('SupplierDeskDemo2026!', extensions.gen_salt('bf')),
    now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Elena Fischer"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'd1000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated',
    'marco@alpine-demo.supplierdesk.test', extensions.crypt('SupplierDeskDemo2026!', extensions.gen_salt('bf')),
    now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Marco Schneider"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'd1000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated',
    'sofia@alpine-demo.supplierdesk.test', extensions.crypt('SupplierDeskDemo2026!', extensions.gen_salt('bf')),
    now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Sofia Weber"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'd1000000-0000-4000-8000-000000000004', 'authenticated', 'authenticated',
    'noah@cedar-demo.supplierdesk.test', extensions.crypt('SupplierDeskDemo2026!', extensions.gen_salt('bf')),
    now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Noah Keller"}', now(), now())
on conflict (id) do update set
  instance_id = excluded.instance_id,
  email = excluded.email,
  encrypted_password = excluded.encrypted_password,
  email_confirmed_at = excluded.email_confirmed_at,
  raw_app_meta_data = excluded.raw_app_meta_data,
  raw_user_meta_data = excluded.raw_user_meta_data,
  updated_at = now();

insert into auth.identities (provider_id, user_id, identity_data, provider, created_at, updated_at)
values
  ('elena@alpine-demo.supplierdesk.test', 'd1000000-0000-4000-8000-000000000001',
    '{"sub":"d1000000-0000-4000-8000-000000000001","email":"elena@alpine-demo.supplierdesk.test"}',
    'email', now(), now()),
  ('marco@alpine-demo.supplierdesk.test', 'd1000000-0000-4000-8000-000000000002',
    '{"sub":"d1000000-0000-4000-8000-000000000002","email":"marco@alpine-demo.supplierdesk.test"}',
    'email', now(), now()),
  ('sofia@alpine-demo.supplierdesk.test', 'd1000000-0000-4000-8000-000000000003',
    '{"sub":"d1000000-0000-4000-8000-000000000003","email":"sofia@alpine-demo.supplierdesk.test"}',
    'email', now(), now()),
  ('noah@cedar-demo.supplierdesk.test', 'd1000000-0000-4000-8000-000000000004',
    '{"sub":"d1000000-0000-4000-8000-000000000004","email":"noah@cedar-demo.supplierdesk.test"}',
    'email', now(), now())
on conflict (provider_id, provider) do update set
  user_id = excluded.user_id,
  identity_data = excluded.identity_data,
  updated_at = now();

insert into public.profiles (user_id, name) values
  ('d1000000-0000-4000-8000-000000000001', 'Elena Fischer'),
  ('d1000000-0000-4000-8000-000000000002', 'Marco Schneider'),
  ('d1000000-0000-4000-8000-000000000003', 'Sofia Weber'),
  ('d1000000-0000-4000-8000-000000000004', 'Noah Keller')
on conflict (user_id) do update set name = excluded.name;

insert into public.companies (id, name, country, business_details, time_zone) values
  ('d0000000-0000-4000-8000-000000000001', 'Alpine Precision Components GmbH', 'AT',
    'Demo manufacturer of precision-machined components for industrial equipment.', 'Europe/Vienna'),
  ('d0000000-0000-4000-8000-000000000002', 'Cedar Ridge Industrial Ltd', 'IE',
    'Demo manufacturer of industrial assemblies and safety equipment.', 'Europe/Dublin')
on conflict (id) do update set
  name = excluded.name,
  country = excluded.country,
  business_details = excluded.business_details,
  time_zone = excluded.time_zone;

insert into public.company_memberships (company_id, user_id, role) values
  ('d0000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001', 'owner'),
  ('d0000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000002', 'quality_manager'),
  ('d0000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000003', 'procurement_manager'),
  ('d0000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000004', 'owner')
on conflict (company_id, user_id) do update set role = excluded.role;

insert into public.owner_enrollments (user_id, company_id) values
  ('d1000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001'),
  ('d1000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-000000000002')
on conflict (user_id) do update set company_id = excluded.company_id;

insert into public.company_trials (company_id, started_at, ends_at) values
  ('d0000000-0000-4000-8000-000000000001', now() - interval '12 days', now() + interval '18 days'),
  ('d0000000-0000-4000-8000-000000000002', now() - interval '27 days', now() + interval '3 days')
on conflict (company_id) do update set started_at = excluded.started_at, ends_at = excluded.ends_at;

insert into public.company_billing (company_id, plan, status, current_period_end, updated_at) values
  ('d0000000-0000-4000-8000-000000000001', 'growth', 'trialing', now() + interval '18 days', now()),
  ('d0000000-0000-4000-8000-000000000002', 'starter', 'trialing', now() + interval '3 days', now())
on conflict (company_id) do update set
  plan = excluded.plan,
  status = excluded.status,
  current_period_end = excluded.current_period_end,
  cancel_at_period_end = false,
  past_due_since = null,
  grace_until = null,
  suspended_at = null,
  delete_after = null,
  updated_at = now();

insert into public.suppliers (id, company_id, name, contact_email, archived_at) values
  ('d2000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001',
    'Nordwerk Precision Metals', 'quality@nordwerk-demo.example', null),
  ('d2000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000001',
    'Baltic Seal Systems', 'compliance@baltic-seal-demo.example', null),
  ('d2000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000001',
    'Alpine Surface Laboratories', 'certificates@alpine-surface-demo.example', null),
  ('d2000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-000000000001',
    'Meridian Polymer Works', 'supplier@meridian-polymer-demo.example', null),
  ('d2000000-0000-4000-8000-000000000005', 'd0000000-0000-4000-8000-000000000001',
    'Legacy Fasteners Ltd', 'contact@legacy-fasteners-demo.example', now() - interval '10 days'),
  ('d2000000-0000-4000-8000-000000000006', 'd0000000-0000-4000-8000-000000000002',
    'Emerald Safety Components', 'quality@emerald-safety-demo.example', null),
  ('d2000000-0000-4000-8000-000000000007', 'd0000000-0000-4000-8000-000000000002',
    'Harbor Industrial Textiles', 'compliance@harbor-textiles-demo.example', null)
on conflict (id) do update set
  name = excluded.name,
  contact_email = excluded.contact_email,
  archived_at = excluded.archived_at;

insert into public.document_requirements (id, company_id, name, renewal_months) values
  ('d3000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'ISO 9001 Quality Management', 12),
  ('d3000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000001', 'ISO 14001 Environmental Management', 12),
  ('d3000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000001', 'REACH Declaration', 12),
  ('d3000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-000000000001', 'RoHS Compliance Declaration', 12),
  ('d3000000-0000-4000-8000-000000000005', 'd0000000-0000-4000-8000-000000000001', 'Supplier Cybersecurity Assessment', 24),
  ('d3000000-0000-4000-8000-000000000006', 'd0000000-0000-4000-8000-000000000002', 'ISO 9001 Quality Management', 12),
  ('d3000000-0000-4000-8000-000000000007', 'd0000000-0000-4000-8000-000000000002', 'Product Safety Certificate', 24)
on conflict (id) do update set name = excluded.name, renewal_months = excluded.renewal_months;

insert into public.document_requests (id, company_id, supplier_id, deadline, created_at) values
  ('d4000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'd2000000-0000-4000-8000-000000000001', current_date + 9, now() - interval '20 days'),
  ('d4000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000001', 'd2000000-0000-4000-8000-000000000002', current_date - 2, now() - interval '35 days'),
  ('d4000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000001', 'd2000000-0000-4000-8000-000000000003', current_date + 21, now() - interval '18 days'),
  ('d4000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-000000000001', 'd2000000-0000-4000-8000-000000000004', current_date + 14, now() - interval '8 days'),
  ('d4000000-0000-4000-8000-000000000005', 'd0000000-0000-4000-8000-000000000002', 'd2000000-0000-4000-8000-000000000006', current_date + 10, now() - interval '15 days'),
  ('d4000000-0000-4000-8000-000000000006', 'd0000000-0000-4000-8000-000000000002', 'd2000000-0000-4000-8000-000000000007', current_date + 28, now() - interval '5 days')
on conflict (id) do update set
  deadline = excluded.deadline,
  created_at = excluded.created_at;

insert into public.document_request_items (id, company_id, request_id, requirement_id, status, expires_on) values
  ('d5000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'd4000000-0000-4000-8000-000000000001', 'd3000000-0000-4000-8000-000000000001', 'approved', current_date + 21),
  ('d5000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000001', 'd4000000-0000-4000-8000-000000000001', 'd3000000-0000-4000-8000-000000000003', 'requested', null),
  ('d5000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000001', 'd4000000-0000-4000-8000-000000000001', 'd3000000-0000-4000-8000-000000000004', 'rejected', null),
  ('d5000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-000000000001', 'd4000000-0000-4000-8000-000000000001', 'd3000000-0000-4000-8000-000000000005', 'under_review', null),
  ('d5000000-0000-4000-8000-000000000005', 'd0000000-0000-4000-8000-000000000001', 'd4000000-0000-4000-8000-000000000002', 'd3000000-0000-4000-8000-000000000001', 'expired', current_date - 10),
  ('d5000000-0000-4000-8000-000000000006', 'd0000000-0000-4000-8000-000000000001', 'd4000000-0000-4000-8000-000000000002', 'd3000000-0000-4000-8000-000000000003', 'approved', current_date + 45),
  ('d5000000-0000-4000-8000-000000000007', 'd0000000-0000-4000-8000-000000000001', 'd4000000-0000-4000-8000-000000000002', 'd3000000-0000-4000-8000-000000000004', 'requested', null),
  ('d5000000-0000-4000-8000-000000000008', 'd0000000-0000-4000-8000-000000000001', 'd4000000-0000-4000-8000-000000000003', 'd3000000-0000-4000-8000-000000000001', 'approved', current_date + 300),
  ('d5000000-0000-4000-8000-000000000009', 'd0000000-0000-4000-8000-000000000001', 'd4000000-0000-4000-8000-000000000003', 'd3000000-0000-4000-8000-000000000002', 'approved', current_date + 75),
  ('d5000000-0000-4000-8000-000000000010', 'd0000000-0000-4000-8000-000000000001', 'd4000000-0000-4000-8000-000000000004', 'd3000000-0000-4000-8000-000000000001', 'requested', null),
  ('d5000000-0000-4000-8000-000000000011', 'd0000000-0000-4000-8000-000000000002', 'd4000000-0000-4000-8000-000000000005', 'd3000000-0000-4000-8000-000000000006', 'approved', current_date + 110),
  ('d5000000-0000-4000-8000-000000000012', 'd0000000-0000-4000-8000-000000000002', 'd4000000-0000-4000-8000-000000000006', 'd3000000-0000-4000-8000-000000000007', 'requested', null)
on conflict (id) do update set
  status = excluded.status,
  expires_on = excluded.expires_on;

insert into public.document_versions (
  id, company_id, item_id, version_number, storage_path, filename, content_type,
  size_bytes, expires_on, submitted_by, created_at
)
values
  ('d6000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'd5000000-0000-4000-8000-000000000001', 1,
    'd0000000-0000-4000-8000-000000000001/d5000000-0000-4000-8000-000000000001/d6000000-0000-4000-8000-000000000001',
    'iso-9001-certificate.pdf', 'application/pdf', 32768, current_date + 21, null, now() - interval '18 days'),
  ('d6000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000001', 'd5000000-0000-4000-8000-000000000003', 1,
    'd0000000-0000-4000-8000-000000000001/d5000000-0000-4000-8000-000000000003/d6000000-0000-4000-8000-000000000002',
    'rohs-declaration-revision-needed.pdf', 'application/pdf', 28500, null, null, now() - interval '12 days'),
  ('d6000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000001', 'd5000000-0000-4000-8000-000000000004', 1,
    'd0000000-0000-4000-8000-000000000001/d5000000-0000-4000-8000-000000000004/d6000000-0000-4000-8000-000000000003',
    'cybersecurity-questionnaire.pdf', 'application/pdf', 41200, null, null, now() - interval '5 days'),
  ('d6000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-000000000001', 'd5000000-0000-4000-8000-000000000005', 1,
    'd0000000-0000-4000-8000-000000000001/d5000000-0000-4000-8000-000000000005/d6000000-0000-4000-8000-000000000004',
    'expired-iso-9001-certificate.pdf', 'application/pdf', 31900, current_date - 10, null, now() - interval '45 days'),
  ('d6000000-0000-4000-8000-000000000005', 'd0000000-0000-4000-8000-000000000001', 'd5000000-0000-4000-8000-000000000006', 1,
    'd0000000-0000-4000-8000-000000000001/d5000000-0000-4000-8000-000000000006/d6000000-0000-4000-8000-000000000005',
    'reach-declaration.pdf', 'application/pdf', 30100, current_date + 45, null, now() - interval '25 days'),
  ('d6000000-0000-4000-8000-000000000006', 'd0000000-0000-4000-8000-000000000001', 'd5000000-0000-4000-8000-000000000008', 1,
    'd0000000-0000-4000-8000-000000000001/d5000000-0000-4000-8000-000000000008/d6000000-0000-4000-8000-000000000006',
    'quality-management-certificate.pdf', 'application/pdf', 33600, current_date + 300, null, now() - interval '13 days'),
  ('d6000000-0000-4000-8000-000000000007', 'd0000000-0000-4000-8000-000000000001', 'd5000000-0000-4000-8000-000000000009', 1,
    'd0000000-0000-4000-8000-000000000001/d5000000-0000-4000-8000-000000000009/d6000000-0000-4000-8000-000000000007',
    'environmental-management-certificate.pdf', 'application/pdf', 34900, current_date + 75, null, now() - interval '11 days'),
  ('d6000000-0000-4000-8000-000000000008', 'd0000000-0000-4000-8000-000000000002', 'd5000000-0000-4000-8000-000000000011', 1,
    'd0000000-0000-4000-8000-000000000002/d5000000-0000-4000-8000-000000000011/d6000000-0000-4000-8000-000000000008',
    'product-safety-certificate.pdf', 'application/pdf', 29800, current_date + 110, null, now() - interval '9 days')
on conflict (id) do update set
  filename = excluded.filename,
  expires_on = excluded.expires_on;

insert into public.document_review_events (id, company_id, item_id, version_id, status, actor_id, reason, expires_on, created_at)
values
  ('d7000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'd5000000-0000-4000-8000-000000000001', 'd6000000-0000-4000-8000-000000000001', 'submitted', null, null, current_date + 21, now() - interval '18 days'),
  ('d7000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000001', 'd5000000-0000-4000-8000-000000000001', 'd6000000-0000-4000-8000-000000000001', 'approved', 'd1000000-0000-4000-8000-000000000002', null, current_date + 21, now() - interval '16 days'),
  ('d7000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000001', 'd5000000-0000-4000-8000-000000000003', 'd6000000-0000-4000-8000-000000000002', 'submitted', null, null, null, now() - interval '12 days'),
  ('d7000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-000000000001', 'd5000000-0000-4000-8000-000000000003', 'd6000000-0000-4000-8000-000000000002', 'rejected', 'd1000000-0000-4000-8000-000000000002', 'Please include the restricted-substances material schedule.', null, now() - interval '10 days'),
  ('d7000000-0000-4000-8000-000000000005', 'd0000000-0000-4000-8000-000000000001', 'd5000000-0000-4000-8000-000000000004', 'd6000000-0000-4000-8000-000000000003', 'submitted', null, null, null, now() - interval '5 days'),
  ('d7000000-0000-4000-8000-000000000006', 'd0000000-0000-4000-8000-000000000001', 'd5000000-0000-4000-8000-000000000004', 'd6000000-0000-4000-8000-000000000003', 'under_review', 'd1000000-0000-4000-8000-000000000002', null, null, now() - interval '3 days'),
  ('d7000000-0000-4000-8000-000000000007', 'd0000000-0000-4000-8000-000000000001', 'd5000000-0000-4000-8000-000000000005', 'd6000000-0000-4000-8000-000000000004', 'approved', 'd1000000-0000-4000-8000-000000000002', null, current_date - 10, now() - interval '40 days'),
  ('d7000000-0000-4000-8000-000000000008', 'd0000000-0000-4000-8000-000000000001', 'd5000000-0000-4000-8000-000000000006', 'd6000000-0000-4000-8000-000000000005', 'approved', 'd1000000-0000-4000-8000-000000000002', null, current_date + 45, now() - interval '20 days'),
  ('d7000000-0000-4000-8000-000000000009', 'd0000000-0000-4000-8000-000000000001', 'd5000000-0000-4000-8000-000000000008', 'd6000000-0000-4000-8000-000000000006', 'approved', 'd1000000-0000-4000-8000-000000000002', null, current_date + 300, now() - interval '11 days'),
  ('d7000000-0000-4000-8000-000000000010', 'd0000000-0000-4000-8000-000000000001', 'd5000000-0000-4000-8000-000000000009', 'd6000000-0000-4000-8000-000000000007', 'approved', 'd1000000-0000-4000-8000-000000000002', null, current_date + 75, now() - interval '9 days'),
  ('d7000000-0000-4000-8000-000000000011', 'd0000000-0000-4000-8000-000000000002', 'd5000000-0000-4000-8000-000000000011', 'd6000000-0000-4000-8000-000000000008', 'approved', 'd1000000-0000-4000-8000-000000000004', null, current_date + 110, now() - interval '7 days')
on conflict (id) do update set
  status = excluded.status,
  reason = excluded.reason,
  expires_on = excluded.expires_on;

