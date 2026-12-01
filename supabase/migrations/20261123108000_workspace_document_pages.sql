create function public.workspace_document_page(
  target_company uuid,
  page_size integer,
  page_offset integer,
  requested_status text default null,
  search_query text default null
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  company_today date;
begin
  if auth.uid() is null or not public.has_company_role(
    target_company, array['owner', 'admin', 'quality_manager', 'procurement_manager', 'viewer']
  ) then
    raise exception 'Permission denied' using errcode = '42501';
  end if;
  if page_size is null or page_size not between 1 and 100
    or page_offset is null or page_offset not between 0 and 1000000
    or (requested_status is not null and requested_status not in (
      'requested', 'submitted', 'under_review', 'approved', 'rejected', 'expired', 'cancelled'
    ))
    or (search_query is not null and char_length(search_query) > 200) then
    raise exception 'Invalid document page' using errcode = '22023';
  end if;

  select timezone(c.time_zone, now())::date into company_today
  from public.companies c where c.id = target_company;
  if company_today is null then
    raise exception 'Company not found' using errcode = '42501';
  end if;

  return (
    with document_rows as materialized (
      select
        i.id as item_id,
        i.request_id,
        r.supplier_id,
        s.name as supplier_name,
        req.name as requirement_name,
        i.created_at as item_created_at,
        i.status,
        i.expires_on,
        v.id as version_id,
        v.version_number,
        v.filename,
        v.created_at as uploaded_at,
        case
          when i.status = 'expired' or i.expires_on < company_today then 'Expired'
          when i.expires_on is null then null
          when i.expires_on <= company_today + 90 then 'Expiring'
          else 'Valid'
        end as expiry_status
      from public.document_request_items i
      join public.document_requests r
        on r.company_id = i.company_id and r.id = i.request_id
      join public.suppliers s
        on s.company_id = r.company_id and s.id = r.supplier_id
      join public.document_requirements req
        on req.company_id = i.company_id and req.id = i.requirement_id
      left join lateral (
        select latest.id, latest.version_number, latest.filename, latest.created_at
        from public.document_versions latest
        where latest.company_id = i.company_id and latest.item_id = i.id
        order by latest.version_number desc
        limit 1
      ) v on true
      where i.company_id = target_company
    ),
    filtered_rows as materialized (
      select d.*,
        jsonb_build_object(
          'item_id', d.item_id,
          'request_id', d.request_id,
          'supplier_id', d.supplier_id,
          'supplier', d.supplier_name,
          'document', d.requirement_name,
          'status', d.status,
          'expires_on', d.expires_on,
          'expiry_status', d.expiry_status,
          'version_id', d.version_id,
          'version_number', d.version_number,
          'filename', d.filename,
          'uploaded_at', d.uploaded_at
        ) as row_data
      from document_rows d
      where (requested_status is null or d.status = requested_status)
        and (search_query is null
          or d.supplier_name ilike '%' || search_query || '%'
          or d.requirement_name ilike '%' || search_query || '%'
          or coalesce(d.filename, '') ilike '%' || search_query || '%')
    )
    select jsonb_build_object(
      'total', (select count(*) from filtered_rows),
      'rows', coalesce((
        select jsonb_agg(p.row_data order by p.uploaded_at desc nulls last, p.item_created_at desc, p.item_id)
        from (
          select row_data, uploaded_at, item_created_at, item_id
          from filtered_rows
          order by uploaded_at desc nulls last, item_created_at desc, item_id
          limit page_size offset page_offset
        ) p
      ), '[]'::jsonb)
    )
  );
end;
$$;

revoke all on function public.workspace_document_page(uuid, integer, integer, text, text) from public, anon;
grant execute on function public.workspace_document_page(uuid, integer, integer, text, text) to authenticated;
