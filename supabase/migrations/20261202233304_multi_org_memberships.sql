-- Multi-organization memberships foundation.
-- organizations.slug already exists in the base schema; this migration only
-- constrains its format and adds membership records.

alter table public.organizations
  drop constraint if exists organizations_slug_format;

alter table public.organizations
  add constraint organizations_slug_format
  check (slug::text ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$');

-- Required for composite foreign keys that prove a department belongs to the
-- same organization as the row referencing it.
create unique index if not exists departments_organization_id_id_uidx
  on public.departments (organization_id, id);

create table if not exists public.organization_members (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  role public.user_role not null default 'agent',
  department_id uuid,
  is_active boolean not null default true,
  invited_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (organization_id, user_id),
  constraint organization_members_department_same_org
    foreign key (organization_id, department_id)
    references public.departments (organization_id, id)
    on delete no action
);

create index if not exists organization_members_user_active_idx
  on public.organization_members (user_id, organization_id)
  where is_active = true;

create index if not exists organization_members_org_role_idx
  on public.organization_members (organization_id, role)
  where is_active = true;

-- New accounts are global identities. Organization access is granted by
-- accepting an invitation, not by a column on users.
alter table public.users
  alter column organization_id drop not null;

insert into public.organization_members (
  organization_id,
  user_id,
  role,
  department_id,
  is_active,
  created_at,
  updated_at
)
select
  u.organization_id,
  u.id,
  u.role,
  u.department_id,
  coalesce(u.is_active, true),
  coalesce(u.created_at, now()),
  coalesce(u.updated_at, now())
from public.users u
where u.organization_id is not null
on conflict (organization_id, user_id) do update
set
  role = excluded.role,
  department_id = excluded.department_id,
  is_active = excluded.is_active,
  updated_at = now();

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists organization_members_touch_updated_at on public.organization_members;
create trigger organization_members_touch_updated_at
before update on public.organization_members
for each row execute function public.touch_updated_at();
