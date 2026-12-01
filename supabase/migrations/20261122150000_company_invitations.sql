create table public.company_invitations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  email text not null check (char_length(btrim(email)) between 3 and 254),
  role text not null check (role in ('admin', 'quality_manager', 'procurement_manager', 'viewer')),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  invited_by uuid not null references auth.users(id) on delete cascade,
  accepted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  revoked_at timestamptz,
  check (expires_at > created_at),
  check (accepted_at is null or revoked_at is null)
);

create index company_invitations_company_id_idx
  on public.company_invitations (company_id, created_at desc);
create unique index company_invitations_pending_email_idx
  on public.company_invitations (company_id, lower(email))
  where accepted_at is null and revoked_at is null;

alter table public.company_invitations enable row level security;
revoke all on public.company_invitations from public, anon, authenticated, service_role;

create function public.create_company_invitation(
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
    or invite_role not in ('admin', 'quality_manager', 'procurement_manager', 'viewer')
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

create function public.list_company_invitations(target_company uuid)
returns table (
  id uuid,
  email text,
  role text,
  created_at timestamptz,
  expires_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_company_role(target_company, array['owner', 'admin']) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  return query
    select i.id, i.email, i.role, i.created_at, i.expires_at
    from public.company_invitations i
    where i.company_id = target_company
      and i.accepted_at is null
      and i.revoked_at is null
      and i.expires_at > now()
    order by i.created_at desc;
end;
$$;

create function public.preview_company_invitation(invite_token_hash text)
returns table (company_name text, invite_email text, invite_role text, invitation_expires_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select c.name, i.email, i.role, i.expires_at
  from public.company_invitations i
  join public.companies c on c.id = i.company_id
  where i.token_hash = invite_token_hash
    and i.accepted_at is null
    and i.revoked_at is null
    and i.expires_at > now()
    and invite_token_hash ~ '^[0-9a-f]{64}$';
$$;

create function public.accept_company_invitation(invite_token_hash text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  invitation public.company_invitations%rowtype;
  account_email text;
  account_name text;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select lower(u.email), u.raw_user_meta_data ->> 'full_name'
    into account_email, account_name
    from auth.users u
    where u.id = current_user_id and u.email_confirmed_at is not null;
  if not found then
    raise exception 'Verified email required' using errcode = '42501';
  end if;

  select i.* into invitation
    from public.company_invitations i
    where i.token_hash = invite_token_hash;
  if not found or invite_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invitation unavailable' using errcode = 'P1003';
  end if;

  perform 1 from public.companies where id = invitation.company_id for update;
  if not found then
    raise exception 'Invitation unavailable' using errcode = 'P1003';
  end if;
  select i.* into invitation
    from public.company_invitations i
    where i.token_hash = invite_token_hash
    for update;
  if not found then
    raise exception 'Invitation unavailable' using errcode = 'P1003';
  end if;

  if invitation.accepted_at is not null then
    if invitation.accepted_by = current_user_id then
      return invitation.company_id;
    end if;
    raise exception 'Invitation unavailable' using errcode = 'P1003';
  end if;
  if invitation.revoked_at is not null or invitation.expires_at <= now()
    or lower(invitation.email) <> account_email then
    raise exception 'Invitation unavailable' using errcode = 'P1003';
  end if;

  insert into public.profiles (user_id, name)
    values (
      current_user_id,
      coalesce(nullif(btrim(account_name), ''), split_part(account_email, '@', 1))
    )
    on conflict (user_id) do nothing;
  insert into public.company_memberships (company_id, user_id, role)
    values (invitation.company_id, current_user_id, invitation.role)
    on conflict (company_id, user_id) do nothing;
  update public.company_invitations
    set accepted_at = now(), accepted_by = current_user_id
    where id = invitation.id;
  return invitation.company_id;
end;
$$;

create function public.revoke_company_invitation(target_company uuid, target_invitation uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_company_role(target_company, array['owner', 'admin']) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  update public.company_invitations
    set revoked_at = now()
    where id = target_invitation
      and company_id = target_company
      and accepted_at is null
      and revoked_at is null;
  return found;
end;
$$;

revoke all on function public.create_company_invitation(uuid, text, text, text) from public, anon;
revoke all on function public.list_company_invitations(uuid) from public, anon;
revoke all on function public.preview_company_invitation(text) from public;
revoke all on function public.accept_company_invitation(text) from public, anon;
revoke all on function public.revoke_company_invitation(uuid, uuid) from public, anon;
grant execute on function public.create_company_invitation(uuid, text, text, text) to authenticated;
grant execute on function public.list_company_invitations(uuid) to authenticated;
grant execute on function public.preview_company_invitation(text) to anon, authenticated;
grant execute on function public.accept_company_invitation(text) to authenticated;
grant execute on function public.revoke_company_invitation(uuid, uuid) to authenticated;
