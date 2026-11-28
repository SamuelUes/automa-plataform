-- Email-driven case planning: contact uniqueness and transactional candidate processing.
-- The scheduled planner runs as service_role; every rule below validates organization
-- ownership explicitly instead of relying on RLS.

-- Refuse to add uniqueness when duplicate non-null contact emails already exist.
-- Merging or deleting contacts automatically is not allowed: stop the deploy and
-- request a manual data-cleanup decision.
do $$
begin
  if exists (
    select 1
      from public.contacts
     where email is not null
     group by organization_id, email
    having count(*) > 1
  ) then
    raise exception 'DUPLICATE_CONTACT_EMAILS: deduplicate contacts per organization/email before applying this migration';
  end if;
end;
$$;

-- Organization-scoped unique contact email. citext keeps matching case-insensitive;
-- null emails are preserved and organizations stay isolated.
create unique index if not exists contacts_organization_email_unique
  on public.contacts (organization_id, email)
  where email is not null;

-- Candidate outcomes: idempotent replay + operational observability without bodies.
create table if not exists public.email_case_candidates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  idempotency_key text not null,
  contact_email citext not null,
  contact_id uuid references public.contacts(id) on delete set null,
  case_id uuid references public.cases(id) on delete set null,
  outcome text not null check (outcome in ('created', 'reused', 'review_needed')),
  email_ids uuid[] not null default '{}'::uuid[],
  linked_email_count integer not null default 0,
  created_at timestamptz not null default now(),
  unique (organization_id, idempotency_key)
);

create index if not exists email_case_candidates_contact_idx
  on public.email_case_candidates (organization_id, contact_email);

alter table public.email_case_candidates enable row level security;

drop policy if exists "email case candidates visible to organization members" on public.email_case_candidates;
create policy "email case candidates visible to organization members"
  on public.email_case_candidates for select to authenticated
  using (organization_id = public.current_user_organization_id());

drop policy if exists "email case candidates managed by service role" on public.email_case_candidates;
create policy "email case candidates managed by service role"
  on public.email_case_candidates for all to service_role
  using (true) with check (true);

-- Atomic contact resolution + case create/reuse + email linking.
-- p_topic_decision is decided upstream from stored analysis ('same' | 'different' |
-- 'ambiguous'); an exact linked thread always reuses regardless of that decision.
create or replace function public.process_email_case_candidate(
  p_organization_id uuid,
  p_contact_email text,
  p_contact_name text,
  p_email_ids uuid[],
  p_thread_refs text[],
  p_case_title text,
  p_case_description text,
  p_priority public.priority_level,
  p_topic_decision text,
  p_reuse_case_id uuid,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_prior record;
  v_contact_id uuid;
  v_case_id uuid;
  v_outcome text;
  v_email_id uuid;
  v_email_rows integer;
  v_linked integer := 0;
  v_name text;
  v_title text;
  v_normalized_email text;
begin
  if p_organization_id is null
    or p_idempotency_key is null
    or btrim(p_idempotency_key) = ''
    or p_contact_email is null
    or btrim(p_contact_email::text) = '' then
    raise exception 'INVALID_ARGUMENTS' using errcode = '22023';
  end if;
  if p_topic_decision not in ('same', 'different', 'ambiguous') then
    raise exception 'INVALID_TOPIC_DECISION' using errcode = '22023';
  end if;
  if p_topic_decision in ('same', 'ambiguous') and p_reuse_case_id is null then
    raise exception 'REUSE_CASE_REQUIRED' using errcode = '22023';
  end if;
  if p_email_ids is null
    or cardinality(p_email_ids) < 1
    or cardinality(p_email_ids) > 200
    or exists (select 1 from unnest(p_email_ids) requested where requested is null)
    or cardinality(p_email_ids) <> (select count(distinct requested) from unnest(p_email_ids) requested) then
    raise exception 'INVALID_EMAIL_IDS' using errcode = '22023';
  end if;

  v_normalized_email := lower(btrim(p_contact_email));

  -- Serialize competing create/reuse operations for the same organization/contact.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_organization_id::text || ':' || v_normalized_email::text, 0));

  -- Idempotent retry: return the stored outcome for the repeated key.
  select c.contact_id, c.case_id, c.outcome, c.linked_email_count
    into v_prior
    from public.email_case_candidates c
   where c.organization_id = p_organization_id
     and c.idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object(
      'outcome', v_prior.outcome,
      'contact_id', v_prior.contact_id,
      'case_id', v_prior.case_id,
      'linked_email_count', v_prior.linked_email_count,
      'duplicate', true
    );
  end if;

  -- Every referenced email must belong to the given organization.
  select count(*) into v_email_rows
    from public.emails e
   where e.organization_id = p_organization_id
     and e.id = any(p_email_ids);
  if v_email_rows <> cardinality(p_email_ids) then
    raise exception 'EMAIL_ORGANIZATION_MISMATCH' using errcode = 'P0002';
  end if;

  -- Resolve the contact: reuse organization/email (case-insensitive), otherwise
  -- create an incomplete contact with only the available fields.
  select c.id into v_contact_id
    from public.contacts c
   where c.organization_id = p_organization_id
     and c.email = v_normalized_email;
  if v_contact_id is null then
    v_name := nullif(btrim(coalesce(p_contact_name, '')), '');
    insert into public.contacts (organization_id, email, name, metadata)
    values (
      p_organization_id,
      v_normalized_email,
      left(coalesce(v_name, ''), 500),
      jsonb_build_object('profile_completion_status', 'pending', 'created_by', 'email_case_planner')
    )
    on conflict (organization_id, email) where email is not null do nothing
    returning id into v_contact_id;
    if v_contact_id is null then
      select c.id into v_contact_id
        from public.contacts c
       where c.organization_id = p_organization_id
         and c.email = v_normalized_email;
    end if;
    if v_contact_id is null then
      raise exception 'CONTACT_NOT_RESOLVED' using errcode = 'P0002';
    end if;
  else
    -- Fill an empty name only; never erase populated fields.
    v_name := nullif(btrim(coalesce(p_contact_name, '')), '');
    if v_name is not null then
      update public.contacts c
         set name = left(v_name, 500)
       where c.id = v_contact_id
         and (c.name is null or btrim(c.name) = '');
    end if;
  end if;

  -- Exact same-thread reuse wins over the topic decision. Only non-resolved,
  -- non-closed cases participate in automatic reuse.
  select l.case_id into v_case_id
    from public.email_case_links l
    join public.emails e
      on e.id = l.email_id and e.organization_id = l.organization_id
    join public.cases c
      on c.id = l.case_id and c.organization_id = l.organization_id
   where l.organization_id = p_organization_id
     and c.contact_id = v_contact_id
     and c.status not in ('resolved', 'closed', 'cancelled')
     and (
       e.thread_id::text = any(coalesce(p_thread_refs, '{}'::text[]))
       or e.metadata->>'conversation_id' = any(coalesce(p_thread_refs, '{}'::text[]))
     )
   order by l.created_at desc
   limit 1;

  if v_case_id is not null then
    v_outcome := 'reused';
  elsif p_topic_decision = 'same' then
    select c.id into v_case_id
      from public.cases c
     where c.id = p_reuse_case_id
       and c.organization_id = p_organization_id
       and c.contact_id = v_contact_id
       and c.status not in ('resolved', 'closed', 'cancelled');
    if v_case_id is null then
      raise exception 'REUSE_CASE_INVALID' using errcode = 'P0002';
    end if;
    v_outcome := 'reused';
  elsif p_topic_decision = 'ambiguous' then
    -- Uncertain matches are never merged and never create a case.
    select c.id into v_case_id
      from public.cases c
     where c.id = p_reuse_case_id
       and c.organization_id = p_organization_id
       and c.contact_id = v_contact_id;
    if v_case_id is null then
      raise exception 'REVIEW_CASE_INVALID' using errcode = 'P0002';
    end if;
    v_outcome := 'review_needed';
  else
    v_title := nullif(left(btrim(coalesce(p_case_title, '')), 500), '');
    insert into public.cases (
      organization_id, title, description, status, priority,
      contact_id, source, metadata
    ) values (
      p_organization_id,
      coalesce(v_title, 'Seguimiento de correo'),
      left(coalesce(p_case_description, ''), 8000),
      'new',
      coalesce(p_priority, 'normal'::public.priority_level),
      v_contact_id,
      'email_case_planner',
      jsonb_build_object('email_case_planner', jsonb_build_object('idempotency_key', p_idempotency_key))
    )
    returning id into v_case_id;
    v_outcome := 'created';
  end if;

  if v_outcome in ('created', 'reused') then
    foreach v_email_id in array p_email_ids loop
      insert into public.email_case_links (
        organization_id, email_id, case_id, created_by, source, idempotency_key
      ) values (
        p_organization_id, v_email_id, v_case_id, null,
        'email_case_planner', p_idempotency_key || ':' || v_email_id::text
      )
      on conflict (organization_id, email_id, case_id) do nothing;
      update public.emails e
         set case_id = v_case_id
       where e.id = v_email_id
         and e.organization_id = p_organization_id
         and (e.case_id is null or e.case_id = v_case_id);
    end loop;
    select count(*) into v_linked
      from public.email_case_links l
     where l.organization_id = p_organization_id
       and l.case_id = v_case_id
       and l.email_id = any(p_email_ids);
  end if;

  insert into public.email_case_candidates (
    organization_id, idempotency_key, contact_email, contact_id, case_id,
    outcome, email_ids, linked_email_count
  ) values (
    p_organization_id, p_idempotency_key, v_normalized_email, v_contact_id, v_case_id,
    v_outcome, p_email_ids, v_linked
  )
  on conflict (organization_id, idempotency_key) do nothing;

  return jsonb_build_object(
    'outcome', v_outcome,
    'contact_id', v_contact_id,
    'case_id', v_case_id,
    'linked_email_count', v_linked,
    'duplicate', false
  );
end;
$$;

revoke all on function public.process_email_case_candidate(uuid, text, text, uuid[], text[], text, text, public.priority_level, text, uuid, text) from public, anon, authenticated;
grant execute on function public.process_email_case_candidate(uuid, text, text, uuid[], text[], text, text, public.priority_level, text, uuid, text) to service_role;
