-- Multi-organization integrity verification.
-- Run after migrations with:
-- psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -v ON_ERROR_STOP=1 -f scripts/fixtures/verify-multi-organization.sql
\set ON_ERROR_STOP on
begin;

insert into public.organizations (id, name, slug) values
  ('10000000-0000-4000-8000-000000000001', 'Org Test A', 'org-test-a'),
  ('10000000-0000-4000-8000-000000000002', 'Org Test B', 'org-test-b');

-- Minimal auth users required by public.users FK.
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, created_at, updated_at
) values
  ('20000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'shared@example.test', crypt('password', gen_salt('bf')), now(), now(), now()),
  ('20000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a-only@example.test', crypt('password', gen_salt('bf')), now(), now(), now());

insert into public.users (id, email, full_name, organization_id, role, is_active)
values
  ('20000000-0000-4000-8000-000000000001', 'shared@example.test', 'Shared User', null, 'agent', true),
  ('20000000-0000-4000-8000-000000000002', 'a-only@example.test', 'A Only', null, 'agent', true);

insert into public.departments (id, organization_id, name)
values
  ('30000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Ops A'),
  ('30000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'Ops B');

insert into public.organization_members (organization_id, user_id, role, department_id, is_active)
values
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'owner', '30000000-0000-4000-8000-000000000001', true),
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', 'viewer', '30000000-0000-4000-8000-000000000002', true),
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 'agent', '30000000-0000-4000-8000-000000000001', true);

do $$
declare
  roles_count integer;
begin
  select count(*) into roles_count
  from public.organization_members
  where user_id = '20000000-0000-4000-8000-000000000001'
    and ((organization_id = '10000000-0000-4000-8000-000000000001' and role = 'owner')
      or (organization_id = '10000000-0000-4000-8000-000000000002' and role = 'viewer'));
  if roles_count <> 2 then
    raise exception 'FAIL shared user does not have independent roles per organization';
  end if;
  raise notice 'PASS independent memberships';
end $$;

-- Cross-organization departments must be rejected.
do $$
begin
  begin
    update public.organization_members
    set department_id = '30000000-0000-4000-8000-000000000002'
    where organization_id = '10000000-0000-4000-8000-000000000001'
      and user_id = '20000000-0000-4000-8000-000000000001';
    raise exception 'FAIL cross-organization department assignment was accepted';
  exception when foreign_key_violation then
    raise notice 'PASS cross-organization department rejected';
  end;
end $$;


insert into public.organization_invitations (
  organization_id,
  email,
  role,
  department_id,
  status
)
values (
  '10000000-0000-4000-8000-000000000002',
  'invited@example.test',
  'manager',
  '30000000-0000-4000-8000-000000000002',
  'pending'
);

do $$
begin
  if not exists (
    select 1
    from public.organization_invitations
    where organization_id = '10000000-0000-4000-8000-000000000002'
      and email = 'invited@example.test'
      and status = 'pending'
      and expires_at > now()
  ) then
    raise exception 'FAIL pending invitation missing';
  end if;
  raise notice 'PASS pending invitation';
end $$;

rollback;
