-- Cross-tenant referential integrity and WhatsApp multi-organization context.

-- Fail fast if historical rows violate the relationships before constraints
-- are added. These queries intentionally do not mutate operational data.
do $$
begin
  if exists (
    select 1
    from public.cases c
    where c.assigned_to is not null
      and not exists (
        select 1
        from public.organization_members om
        where om.organization_id = c.organization_id
          and om.user_id = c.assigned_to
      )
  ) then
    raise exception 'CASE_ASSIGNEES_WITHOUT_MEMBERSHIP: backfill or correct case assignees before applying tenant integrity constraints';
  end if;

  if exists (
    select 1
    from public.cases c
    where c.department_id is not null
      and not exists (
        select 1
        from public.departments d
        where d.organization_id = c.organization_id
          and d.id = c.department_id
      )
  ) then
    raise exception 'CASE_DEPARTMENTS_CROSS_ORGANIZATION: correct case departments before applying tenant integrity constraints';
  end if;

  if exists (
    select 1
    from public.delegations d
    where not exists (
      select 1
      from public.organization_members om
      where om.organization_id = d.organization_id
        and om.user_id = d.assigned_to
    )
  ) then
    raise exception 'DELEGATION_ASSIGNEES_WITHOUT_MEMBERSHIP: backfill or correct delegation assignees before applying tenant integrity constraints';
  end if;

  if exists (
    select 1
    from public.delegations d
    where d.department_id is not null
      and not exists (
        select 1
        from public.departments dep
        where dep.organization_id = d.organization_id
          and dep.id = d.department_id
      )
  ) then
    raise exception 'DELEGATION_DEPARTMENTS_CROSS_ORGANIZATION: correct delegation departments before applying tenant integrity constraints';
  end if;
end $$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'cases_department_same_org') then
    alter table public.cases
      add constraint cases_department_same_org
      foreign key (organization_id, department_id)
      references public.departments (organization_id, id)
      on delete no action;
  end if;

  if not exists (select 1 from pg_constraint where conname = 'cases_assigned_member_same_org') then
    alter table public.cases
      add constraint cases_assigned_member_same_org
      foreign key (organization_id, assigned_to)
      references public.organization_members (organization_id, user_id)
      on delete no action;
  end if;

  if not exists (select 1 from pg_constraint where conname = 'delegations_department_same_org') then
    alter table public.delegations
      add constraint delegations_department_same_org
      foreign key (organization_id, department_id)
      references public.departments (organization_id, id)
      on delete no action;
  end if;

  if not exists (select 1 from pg_constraint where conname = 'delegations_assigned_member_same_org') then
    alter table public.delegations
      add constraint delegations_assigned_member_same_org
      foreign key (organization_id, assigned_to)
      references public.organization_members (organization_id, user_id)
      on delete no action;
  end if;
end $$;

-- WhatsApp identifies a person before an organization is known, so phone
-- numbers must be globally unique.
drop index if exists public.users_organization_whatsapp_phone_idx;
drop index if exists public.users_whatsapp_phone_org_uidx;
create unique index if not exists users_whatsapp_phone_uidx
  on public.users (whatsapp_phone)
  where whatsapp_phone is not null;

create table if not exists public.whatsapp_user_contexts (
  user_id uuid primary key references public.users(id) on delete cascade,
  phone text not null,
  organization_id uuid references public.organizations(id) on delete set null,
  selection_state jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint whatsapp_user_contexts_phone_unique unique (phone)
);

drop trigger if exists whatsapp_user_contexts_touch_updated_at on public.whatsapp_user_contexts;
create trigger whatsapp_user_contexts_touch_updated_at
before update on public.whatsapp_user_contexts
for each row execute function public.touch_updated_at();

alter table public.whatsapp_user_contexts enable row level security;

drop policy if exists whatsapp_user_contexts_select_own on public.whatsapp_user_contexts;
create policy whatsapp_user_contexts_select_own
on public.whatsapp_user_contexts
for select
to authenticated
using (user_id = auth.uid());

revoke insert, update, delete on public.whatsapp_user_contexts from authenticated;
grant select on public.whatsapp_user_contexts to authenticated;

-- Compatibility alias for server code that uses the more explicit name.
create or replace function public.shares_active_organization_with(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.shares_org_with_user(p_user_id);
$$;

revoke all on function public.shares_active_organization_with(uuid) from public;
grant execute on function public.shares_active_organization_with(uuid) to authenticated;
