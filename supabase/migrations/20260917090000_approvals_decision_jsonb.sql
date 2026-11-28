-- Active: 1789052866193@@db.aqackcsunogyyyhclixh.supabase.co@5432@postgres@public
-- approvals.decision carries structured payloads (draft, analysis, rationale).
-- The UI reads it as a JSON object, so the column is converted to jsonb.
-- Existing plain-text values are preserved as JSON strings.

drop function if exists public.get_pending_approvals(integer);

alter table public.approvals
    alter column decision type jsonb
    using case
        when decision is null then null
        when left(btrim(decision::text), 1) in ('{', '[') then decision::jsonb
        else to_jsonb(decision::text)
    end;

create or replace function public.get_pending_approvals(
    p_limit integer default 50
)
returns setof public.approvals
language sql
stable
security invoker
set search_path = public
as $$
    select a.*
    from public.approvals a
    where a.organization_id = public.current_user_organization_id()
      and a.status = 'pending'
      and (a.requested_from = auth.uid() or a.requested_from is null)
    order by a.requested_at asc
    limit greatest(1, least(p_limit, 100));
$$;
