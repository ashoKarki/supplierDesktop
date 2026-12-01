alter table public.company_memberships drop constraint company_memberships_role_check;
alter table public.company_memberships add constraint company_memberships_role_check
  check (role in ('owner', 'admin', 'quality_manager', 'procurement_manager', 'reviewer', 'viewer'));
alter table public.company_invitations drop constraint company_invitations_role_check;
alter table public.company_invitations add constraint company_invitations_role_check
  check (role in ('admin', 'quality_manager', 'procurement_manager', 'reviewer', 'viewer'));

-- Reviewers inherit the existing viewer access checks, but not manager permissions.
create or replace function public.has_company_membership_role(target_company uuid, allowed_roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.company_memberships m
    where m.company_id = target_company
      and m.user_id = (select auth.uid())
      and (m.role = any(allowed_roles) or (m.role = 'reviewer' and 'viewer' = any(allowed_roles)))
  );
$$;

create or replace function public.create_company_invitation(
  target_company uuid,
  invite_email text,
  invite_role text,
  invite_token_hash text
)
returns table (invitation_id uuid, invitation_expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized_email text := lower(btrim(invite_email));
  new_id uuid;
  new_expiry timestamptz;
begin
  if auth.uid() is null
    or not public.has_company_role(target_company, array['owner', 'admin']) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if normalized_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    or char_length(normalized_email) > 254
    or invite_role not in ('admin', 'quality_manager', 'procurement_manager', 'reviewer', 'viewer')
    or invite_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid invitation' using errcode = '22023';
  end if;

  perform 1 from public.companies where id = target_company for update;
  if not found then
    raise exception 'Company not found' using errcode = '23503';
  end if;
  if exists (
    select 1
    from public.company_memberships m
    join auth.users u on u.id = m.user_id
    where m.company_id = target_company
      and lower(u.email) = normalized_email
  ) then
    raise exception 'User is already a company member' using errcode = 'P1004';
  end if;

  update public.company_invitations
    set revoked_at = now()
    where company_id = target_company
      and lower(email) = normalized_email
      and accepted_at is null and revoked_at is null;
  insert into public.company_invitations (company_id, email, role, token_hash, invited_by)
    values (target_company, btrim(invite_email), invite_role, invite_token_hash, auth.uid())
    returning id, expires_at into new_id, new_expiry;
  return query select new_id, new_expiry;
end;
$$;

create or replace function public.review_document(
  target_company uuid, target_item uuid, target_version uuid, next_status text,
  decision_reason text, revised_expiry date
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_status text;
  current_version uuid;
  effective_expiry date;
begin
  if auth.uid() is null or not public.has_company_role(
    target_company, array['owner', 'admin', 'quality_manager', 'reviewer']
  ) then
    raise exception 'Permission denied' using errcode = '42501';
  end if;
  select status, expires_on into current_status, effective_expiry from public.document_request_items
    where company_id = target_company and id = target_item for update;
  if not found then
    raise exception 'Document not found' using errcode = '22023';
  end if;
  select id into current_version from public.document_versions
    where company_id = target_company and item_id = target_item order by version_number desc limit 1;
  if current_version is null or target_version is distinct from current_version then
    raise exception 'Document version changed' using errcode = '40001';
  end if;
  if next_status is null or not (
    (current_status = 'submitted' and next_status = 'under_review')
    or (current_status = 'under_review' and next_status in ('approved', 'rejected'))
  ) or (next_status = 'rejected' and coalesce(char_length(btrim(decision_reason)), 0) = 0)
    or coalesce(char_length(decision_reason), 0) > 2000 then
    raise exception 'Invalid review transition' using errcode = '22023';
  end if;
  effective_expiry := coalesce(revised_expiry, effective_expiry);
  update public.document_request_items set status = next_status, expires_on = effective_expiry
    where company_id = target_company and id = target_item;
  insert into public.document_review_events (company_id, item_id, version_id, status, actor_id, reason, expires_on)
    values (target_company, target_item, target_version, next_status, auth.uid(),
            nullif(btrim(decision_reason), ''), effective_expiry);
end;
$$;
