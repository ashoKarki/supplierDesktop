create function public.list_company_members(target_company uuid)
returns table (name text, role text, joined_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null
    or not public.has_company_membership_role(
      target_company,
      array['owner', 'admin', 'quality_manager', 'procurement_manager', 'viewer']
    ) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  return query
    select coalesce(nullif(btrim(p.name), ''), 'Workspace member'), m.role, m.created_at
    from public.company_memberships m
    left join public.profiles p on p.user_id = m.user_id
    where m.company_id = target_company
    order by m.created_at, p.name;
end;
$$;

revoke all on function public.list_company_members(uuid) from public, anon, service_role;
grant execute on function public.list_company_members(uuid) to authenticated;
