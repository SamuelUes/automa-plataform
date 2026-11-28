-- Transactional/idempotency verification for public.process_email_case_candidate.
-- Run: psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -v ON_ERROR_STOP=1 -f scripts/fixtures/verify-email-case-planner.sql
\set ON_ERROR_STOP on
begin;

create temp table ids (key text primary key, value uuid);

insert into public.organizations (id, name, slug) values
  ('aaaaaaaa-0000-4000-8000-0000000000aa', 'Planner Org A', 'planner-org-a'),
  ('bbbbbbbb-0000-4000-8000-0000000000bb', 'Planner Org B', 'planner-org-b');

insert into ids (key, value) values
  ('org_a', 'aaaaaaaa-0000-4000-8000-0000000000aa'),
  ('org_b', 'bbbbbbbb-0000-4000-8000-0000000000bb'),
  ('e1', '00000000-0000-4000-8000-0000000000e1'),
  ('e2', '00000000-0000-4000-8000-0000000000e2'),
  ('e3', '00000000-0000-4000-8000-0000000000e3'),
  ('e4', '00000000-0000-4000-8000-0000000000e4'),
  ('e5', '00000000-0000-4000-8000-0000000000e5'),
  ('e6', '00000000-0000-4000-8000-0000000000e6'),
  ('eb1', '00000000-0000-4000-8000-0000000000b1');

insert into public.emails (id, organization_id, direction, sender, recipients, subject, evaluation, metadata, received_at)
select value, (select value from ids where key = 'org_a'), 'inbound',
  jsonb_build_object('email', 'cliente@example.com', 'name', 'Cliente Uno'),
  '["support@company.test"]'::jsonb, 'Consulta', 'normal',
  jsonb_build_object('conversation_id', 'ext-thread-1', 'ai_analyzed_at', '2026-11-14T08:00:00Z', 'ai_intent', 'consulta de servicio', 'ai_summary', 'El cliente solicita una actualización del servicio.'),
  '2026-11-14T08:00:00Z'
from ids where key in ('e1', 'e2', 'e3', 'e4');

insert into public.emails (id, organization_id, direction, sender, recipients, subject, evaluation, metadata, received_at)
select value, (select value from ids where key = 'org_a'), 'inbound',
  jsonb_build_object('email', 'otra@example.com', 'name', 'Otra Persona'),
  '["support@company.test"]'::jsonb, 'Reclamo', 'normal',
  jsonb_build_object('conversation_id', 'ext-thread-9', 'ai_analyzed_at', '2026-11-14T08:00:00Z', 'ai_intent', 'reclamo de facturación', 'ai_summary', 'Reclama la última factura.'),
  '2026-11-14T08:00:00Z'
from ids where key in ('e5', 'e6');

insert into public.emails (id, organization_id, direction, sender, recipients, subject, evaluation, metadata, received_at)
values (
  (select value from ids where key = 'eb1'),
  (select value from ids where key = 'org_b'), 'inbound',
  jsonb_build_object('email', 'cliente@example.com', 'name', 'Cliente Uno'),
  '["support@other.test"]'::jsonb, 'Consulta', 'normal',
  jsonb_build_object('conversation_id', 'ext-thread-1', 'ai_analyzed_at', '2026-11-14T08:00:00Z', 'ai_intent', 'consulta de servicio', 'ai_summary', 'El cliente solicita una actualización.'),
  '2026-11-14T08:00:00Z'
);

-- 1. Case-insensitive contact upsert + case creation + links + stored outcome.
select public.process_email_case_candidate(
  (select value from ids where key = 'org_a'),
  'CLIENTE@example.com ', 'Cliente Uno',
  array[(select value from ids where key = 'e1'),(select value from ids where key = 'e2'),(select value from ids where key = 'e3'),(select value from ids where key = 'e4')]::uuid[],
  array['ext-thread-1'], 'Consulta de servicio', 'El cliente solicita una actualización del servicio.',
  'normal', 'different', null, 'cand:1'
) as first_result \g /dev/null

do $$
declare
  r jsonb;
  c uuid;
  k uuid;
begin
  select public.process_email_case_candidate(
    (select value from ids where key = 'org_a'), 'cliente@example.com', 'Cliente Uno',
    array[(select value from ids where key = 'e1'),(select value from ids where key = 'e2'),(select value from ids where key = 'e3'),(select value from ids where key = 'e4')]::uuid[],
    array['ext-thread-1'], 'Consulta de servicio', 'El cliente solicita una actualización del servicio.',
    'normal', 'different', null, 'cand:1') into r;
  if (r->>'outcome') <> 'created' or (r->>'duplicate') <> 'true' then
    raise exception 'FAIL replay did not return prior result: %', r;
  end if;
  select id into c from public.contacts where organization_id = (select value from ids where key = 'org_a') and email = 'cliente@example.com';
  if c is null or c::text <> (r->>'contact_id') then raise exception 'FAIL contact missing or mismatched'; end if;
  if (select count(*) from public.contacts where organization_id = (select value from ids where key = 'org_a') and email = 'cliente@example.com') <> 1 then
    raise exception 'FAIL duplicate contact created';
  end if;
  k := (r->>'case_id')::uuid;
  if (select count(*) from public.email_case_links where case_id = k) <> 4 then raise exception 'FAIL expected 4 links'; end if;
  if (select count(*) from public.emails where case_id = k) <> 4 then raise exception 'FAIL denormalized case_id not set'; end if;
  raise notice 'PASS replay + case-insensitive contact + links';
end $$;

-- 2. Same-thread reuse: new emails sharing the linked thread reuse the active case.
insert into public.emails (id, organization_id, direction, sender, recipients, subject, evaluation, metadata, received_at)
values (
  '00000000-0000-4000-8000-0000000000e7',
  (select value from ids where key = 'org_a'), 'inbound',
  jsonb_build_object('email', 'cliente@example.com', 'name', 'Cliente Uno'),
  '["support@company.test"]'::jsonb, 'RE: Consulta', 'urgent',
  jsonb_build_object('conversation_id', 'ext-thread-1', 'ai_analyzed_at', '2026-11-14T09:00:00Z', 'ai_intent', 'otro tema distinto', 'ai_summary', 'Continúa el hilo.'),
  '2026-11-14T09:00:00Z');

do $$
declare
  r jsonb;
  prior uuid;
begin
  select case_id into prior from public.email_case_links limit 1;
  select public.process_email_case_candidate(
    (select value from ids where key = 'org_a'), 'cliente@example.com', 'Cliente Uno',
    array['00000000-0000-4000-8000-0000000000e7']::uuid[],
    array['ext-thread-1'], 'Otro tema distinto', 'Continúa el hilo.',
    'urgent', 'different', null, 'cand:2') into r;
  if (r->>'outcome') <> 'reused' or (r->>'case_id')::uuid <> prior then
    raise exception 'FAIL same-thread reuse: %', r;
  end if;
  raise notice 'PASS same-thread reuse';
end $$;

-- 3. Explicit same-topic reuse for a different thread.
insert into public.cases (id, organization_id, title, description, status, priority, contact_id)
values (
  '00000000-0000-4000-8000-0000000000c1',
  (select value from ids where key = 'org_a'),
  'Reclamo de facturación', 'El cliente reclama la última factura emitida.',
  'in_progress', 'high',
  (select id from public.contacts where organization_id = (select value from ids where key = 'org_a') and email = 'otra@example.com')
);
insert into public.contacts (id, organization_id, email) values
  ('00000000-0000-4000-8000-0000000000c9', (select value from ids where key = 'org_a'), 'otra@example.com')
on conflict do nothing;

do $$
declare
  r jsonb;
  cid uuid;
begin
  select id into cid from public.contacts where organization_id = (select value from ids where key = 'org_a') and email = 'otra@example.com';
  update public.cases set contact_id = cid where id = '00000000-0000-4000-8000-0000000000c1';
  select public.process_email_case_candidate(
    (select value from ids where key = 'org_a'), 'otra@example.com', 'Otra Persona',
    array[(select value from ids where key = 'e5')]::uuid[],
    array['ext-thread-9'], 'Reclamo de facturación', 'Reclama la última factura.',
    'normal', 'same', '00000000-0000-4000-8000-0000000000c1', 'cand:3') into r;
  if (r->>'outcome') <> 'reused' or (r->>'case_id') <> '00000000-0000-4000-8000-0000000000c1' then
    raise exception 'FAIL same-topic reuse: %', r;
  end if;
  raise notice 'PASS same-topic reuse';
end $$;

-- 4. Ambiguous decision returns review_needed, creates no case and no links.
do $$
declare
  r jsonb;
  links int;
begin
  select count(*) into links from public.email_case_links l join public.emails e on e.id = l.email_id where e.id = (select value from ids where key = 'e6');
  select public.process_email_case_candidate(
    (select value from ids where key = 'org_a'), 'otra@example.com', 'Otra Persona',
    array[(select value from ids where key = 'e6')]::uuid[],
    array['ext-thread-8'], 'Consulta parcial de estado', 'Consulta parcial.',
    'normal', 'ambiguous', '00000000-0000-4000-8000-0000000000c1', 'cand:4') into r;
  if (r->>'outcome') <> 'review_needed' then raise exception 'FAIL ambiguous outcome: %', r; end if;
  if (select count(*) from public.email_case_links l where l.email_id = (select value from ids where key = 'e6')) <> links then
    raise exception 'FAIL ambiguous linked emails';
  end if;
  raise notice 'PASS ambiguous review_needed';
end $$;

-- 5. Closed/resolved cases are not reused.
update public.cases set status = 'resolved' where id = '00000000-0000-4000-8000-0000000000c1';
do $$
declare
  r jsonb;
begin
  select public.process_email_case_candidate(
    (select value from ids where key = 'org_a'), 'otra@example.com', 'Otra Persona',
    array[(select value from ids where key = 'e6')]::uuid[],
    array['ext-thread-9'], 'Tema nuevo sin caso', 'Contenido nuevo.',
    'normal', 'different', null, 'cand:5') into r;
  if (r->>'outcome') <> 'created' then raise exception 'FAIL closed case must not be reused: %', r; end if;
  raise notice 'PASS closed case not reused';
end $$;

-- 6. Cross-organization isolation and cross-org email rejection.
do $$
declare
  r jsonb;
begin
  select public.process_email_case_candidate(
    (select value from ids where key = 'org_b'), 'cliente@example.com', 'Cliente Uno',
    array[(select value from ids where key = 'eb1')]::uuid[],
    array['ext-thread-1'], 'Consulta de servicio', 'El cliente solicita una actualización.',
    'normal', 'different', null, 'cand:6') into r;
  if (r->>'outcome') <> 'created' then raise exception 'FAIL org B candidate: %', r; end if;
  if (select count(*) from public.contacts where organization_id = (select value from ids where key = 'org_b') and email = 'cliente@example.com') <> 1 then
    raise exception 'FAIL org B contact not isolated';
  end if;
  begin
    perform public.process_email_case_candidate(
      (select value from ids where key = 'org_a'), 'mismatch@example.com', null,
      array[(select value from ids where key = 'eb1')]::uuid[],
      array['ext-thread-1'], 'X', 'X', 'normal', 'different', null, 'cand:7');
    raise exception 'FAIL cross-org email accepted';
  exception when others then
    if sqlerrm <> 'EMAIL_ORGANIZATION_MISMATCH' then raise; end if;
  end;
  raise notice 'PASS org isolation + cross-org email rejection';
end $$;

-- 7. anon/authenticated cannot execute the function; service_role can.
do $$
begin
  execute 'set role authenticated';
  begin
    perform public.process_email_case_candidate(
      (select value from ids where key = 'org_a'), 'x@example.com', null,
      array[(select value from ids where key = 'e1')]::uuid[],
      '{}'::text[], 'X', 'X', 'normal', 'different', null, 'cand:x');
    raise exception 'FAIL authenticated executed the function';
  exception when insufficient_privilege then null;
  end;
  execute 'set role anon';
  begin
    perform public.process_email_case_candidate(
      (select value from ids where key = 'org_a'), 'x@example.com', null,
      array[(select value from ids where key = 'e1')]::uuid[],
      '{}'::text[], 'X', 'X', 'normal', 'different', null, 'cand:x');
    raise exception 'FAIL anon executed the function';
  exception when insufficient_privilege then null;
  end;
  reset role;
  raise notice 'PASS execution restricted to service_role';
end $$;

-- 8. Contact uniqueness blocks case-variant duplicates.
do $$
begin
  insert into public.contacts (organization_id, email)
  values ((select value from ids where key = 'org_a'), 'CLIENTE@EXAMPLE.COM');
  raise exception 'FAIL unique index did not block duplicate';
exception when unique_violation then
  raise notice 'PASS unique contact email index';
end $$;

rollback;
