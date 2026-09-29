create or replace function public.set_email_case_links(p_email_ids uuid[], p_case_id uuid)
returns table (email_id uuid, case_id uuid)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_organization_id uuid := public.current_user_organization_id();
  v_email_id uuid;
  v_current_case_id uuid;
begin
  if auth.uid() is null or v_organization_id is null then
    raise exception 'UNAUTHORIZED' using errcode = '42501';
  end if;

  if p_email_ids is null
    or cardinality(p_email_ids) < 1
    or cardinality(p_email_ids) > 50
    or exists (select 1 from unnest(p_email_ids) as requested(email_id) where requested.email_id is null)
    or cardinality(p_email_ids) <> (select count(distinct requested.email_id) from unnest(p_email_ids) as requested(email_id)) then
    raise exception 'INVALID_EMAIL_IDS' using errcode = '22023';
  end if;

  if p_case_id is not null and not exists (
    select 1 from public.cases c
    where c.id = p_case_id and c.organization_id = v_organization_id
  ) then
    raise exception 'CASE_NOT_FOUND' using errcode = 'P0002';
  end if;

  foreach v_email_id in array p_email_ids loop
    select e.case_id into v_current_case_id
    from public.emails e
    where e.id = v_email_id and e.organization_id = v_organization_id
    for update;

    if not found then
      raise exception 'EMAIL_NOT_FOUND' using errcode = 'P0002';
    end if;

    if v_current_case_id is not null and v_current_case_id is distinct from p_case_id then
      delete from public.email_case_links l
      where l.organization_id = v_organization_id
        and l.email_id = v_email_id
        and l.case_id = v_current_case_id;
    end if;

    if p_case_id is not null then
      insert into public.email_case_links (
        organization_id, email_id, case_id, created_by, source, idempotency_key
      ) values (
        v_organization_id,
        v_email_id,
        p_case_id,
        auth.uid(),
        'dashboard',
        'dashboard-email-case:' || v_email_id::text || ':' || p_case_id::text
      ) on conflict on constraint email_case_links_organization_id_email_id_case_id_key do nothing;
    end if;

    update public.emails e
    set case_id = p_case_id
    where e.id = v_email_id and e.organization_id = v_organization_id;

    email_id := v_email_id;
    case_id := p_case_id;
    return next;
  end loop;
end;
$$;
