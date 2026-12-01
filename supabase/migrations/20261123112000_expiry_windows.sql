create function public.workspace_expiry_page(
  target_company uuid,
  expiry_window text,
  page_size integer,
  page_offset integer
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.has_company_role(
    target_company, array['owner', 'admin', 'quality_manager', 'procurement_manager', 'viewer']
  ) then
    raise exception 'Permission denied' using errcode = '42501';
  end if;
  if expiry_window is null or expiry_window not in ('all', 'expired', '7', '30', '60', '90')
    or page_size is null or page_size not between 1 and 10000
    or page_offset is null or page_offset not between 0 and 1000000 then
    raise exception 'Invalid expiry page' using errcode = '22023';
  end if;

  return (
    with company_day as (
      select timezone(c.time_zone, now())::date as today
      from public.companies c where c.id = target_company
    ),
    latest_items as materialized (
      select distinct on (r.supplier_id, i.requirement_id)
        i.id, i.status, i.expires_on, s.name as supplier_name, req.name as requirement_name, d.today
      from public.document_request_items i
      join public.document_requests r on r.company_id = i.company_id and r.id = i.request_id
      join public.suppliers s on s.company_id = r.company_id and s.id = r.supplier_id
      join public.document_requirements req on req.company_id = i.company_id and req.id = i.requirement_id
      cross join company_day d
      where i.company_id = target_company and s.archived_at is null
      order by r.supplier_id, i.requirement_id, r.created_at desc, r.id desc
    ),
    filtered as materialized (
      select i.*, case when i.status = 'expired' or i.expires_on < i.today then 'Expired'
        when i.expires_on <= i.today + 90 then 'Expiring' else 'Valid' end as expiry_status
      from latest_items i
      where i.status in ('approved', 'expired')
        and (i.expires_on is not null or i.status = 'expired')
        and (expiry_window = 'all'
          or (expiry_window = 'expired' and (i.status = 'expired' or i.expires_on < i.today))
          or (expiry_window in ('7', '30', '60', '90') and i.status = 'approved'
            and i.expires_on between i.today and i.today + case expiry_window
              when '7' then 7 when '30' then 30 when '60' then 60 else 90 end))
    )
    select jsonb_build_object(
      'total', (select count(*) from filtered),
      'rows', coalesce((
        select jsonb_agg(jsonb_build_object(
          'document', p.requirement_name,
          'supplier', p.supplier_name,
          'date', p.expires_on,
          'days', case when p.expires_on is null then null else p.expires_on - p.today end,
          'status', p.expiry_status
        ) order by coalesce(p.expires_on::text, ''), lower(p.supplier_name), p.id::text)
        from (
          select * from filtered
          order by coalesce(expires_on::text, ''), lower(supplier_name), id::text
          limit page_size offset page_offset
        ) p
      ), '[]'::jsonb)
    )
  );
end;
$$;
revoke all on function public.workspace_expiry_page(uuid, text, integer, integer) from public, anon;
grant execute on function public.workspace_expiry_page(uuid, text, integer, integer) to authenticated;
