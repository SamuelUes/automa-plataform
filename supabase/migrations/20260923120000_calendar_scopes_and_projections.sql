-- Multi-scope calendar model: internal calendars, personal/department connections,
-- and external projections for one canonical internal event.

alter table public.calendar_connections
  add column if not exists owner_type text not null default 'personal',
  add column if not exists department_id uuid references public.departments(id) on delete cascade;

alter table public.calendar_connections
  alter column user_id drop not null;

alter table public.calendar_connections
  drop constraint if exists calendar_connections_owner_type_check;
alter table public.calendar_connections
  add constraint calendar_connections_owner_type_check
  check (owner_type in ('personal', 'department'));

alter table public.calendar_connections
  drop constraint if exists calendar_connections_personal_owner_check;
alter table public.calendar_connections
  add constraint calendar_connections_personal_owner_check
  check (owner_type <> 'personal' or user_id is not null);

alter table public.calendar_connections
  drop constraint if exists calendar_connections_department_owner_check;
alter table public.calendar_connections
  add constraint calendar_connections_department_owner_check
  check (owner_type <> 'department' or department_id is not null);

create index if not exists calendar_connections_department_idx
  on public.calendar_connections (organization_id, department_id)
  where department_id is not null;

create unique index if not exists calendar_connections_one_department_idx
  on public.calendar_connections (organization_id, department_id)
  where owner_type = 'department' and department_id is not null;

create table if not exists public.calendars (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  calendar_type text not null check (calendar_type in ('personal', 'department', 'organization', 'project', 'sprint', 'goal')),
  user_id uuid references public.users(id) on delete cascade,
  department_id uuid references public.departments(id) on delete cascade,
  is_active boolean not null default true,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint calendars_personal_owner_check check (calendar_type <> 'personal' or user_id is not null),
  constraint calendars_department_owner_check check (calendar_type <> 'department' or department_id is not null),
  constraint calendars_personal_or_department_owner_check check (
    calendar_type not in ('personal', 'department')
    or (calendar_type = 'personal' and department_id is null)
    or (calendar_type = 'department' and user_id is null)
  )
);

create unique index if not exists calendars_personal_unique_idx
  on public.calendars (organization_id, user_id)
  where calendar_type = 'personal' and user_id is not null;
create unique index if not exists calendars_department_unique_idx
  on public.calendars (organization_id, department_id)
  where calendar_type = 'department' and department_id is not null;
create index if not exists calendars_scope_idx
  on public.calendars (organization_id, calendar_type, department_id, user_id);

insert into public.calendars (organization_id, name, calendar_type, user_id, department_id)
select c.organization_id,
       coalesce('Personal · ' || c.provider_account_email, 'Calendario personal'),
       'personal', c.user_id, null
from public.calendar_connections c
where c.owner_type = 'personal' and c.user_id is not null
on conflict do nothing;

insert into public.calendars (organization_id, name, calendar_type, user_id, department_id)
select c.organization_id,
       coalesce('Departamento · ' || d.name, 'Calendario departamental'),
       'department', null, c.department_id
from public.calendar_connections c
join public.departments d on d.id = c.department_id
where c.owner_type = 'department' and c.department_id is not null
on conflict do nothing;

alter table public.calendar_events
  add column if not exists calendar_id uuid references public.calendars(id) on delete set null,
  add column if not exists event_type text not null default 'external',
  add column if not exists follow_up_id uuid references public.follow_ups(id) on delete set null;

alter table public.calendar_events
  drop constraint if exists calendar_events_event_type_check;
alter table public.calendar_events
  add constraint calendar_events_event_type_check
  check (event_type in ('manual', 'case_follow_up', 'external', 'project', 'sprint', 'goal'));

update public.calendar_events e
set calendar_id = c.id
from public.calendar_connections connection
join public.calendars c
  on c.organization_id = connection.organization_id
 and ((c.calendar_type = 'personal' and c.user_id = connection.user_id)
   or (c.calendar_type = 'department' and c.department_id = connection.department_id))
where e.connection_id = connection.id
  and e.calendar_id is null;

update public.calendar_events
set event_type = 'external'
where event_type is null;

alter table public.calendar_events
  alter column connection_id drop not null,
  alter column external_event_id drop not null,
  alter column calendar_id set not null;

create index if not exists calendar_events_calendar_idx
  on public.calendar_events (organization_id, calendar_id, start_at);
create index if not exists calendar_events_follow_up_idx
  on public.calendar_events (organization_id, follow_up_id)
  where follow_up_id is not null;

create table if not exists public.calendar_event_projections (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  calendar_event_id uuid not null references public.calendar_events(id) on delete cascade,
  connection_id uuid not null references public.calendar_connections(id) on delete cascade,
  external_event_id text,
  external_calendar_id text,
  status text not null default 'pending' check (status in ('pending', 'active', 'failed', 'cancelled')),
  last_synced_at timestamptz,
  last_error jsonb,
  external_updated_at timestamptz,
  created_by_action_id uuid references public.actions(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (calendar_event_id, connection_id),
  unique (connection_id, external_event_id)
);

insert into public.calendar_event_projections (
  organization_id, calendar_event_id, connection_id, external_event_id,
  external_calendar_id, status, last_synced_at, external_updated_at,
  created_by_action_id
)
select e.organization_id, e.id, e.connection_id, e.external_event_id,
       e.external_calendar_id, case when e.status = 'cancelled' then 'cancelled' else 'active' end,
       e.updated_at, e.external_updated_at, e.created_by_action_id
from public.calendar_events e
where e.connection_id is not null and e.external_event_id is not null
on conflict (calendar_event_id, connection_id) do nothing;

create index if not exists calendar_event_projections_connection_idx
  on public.calendar_event_projections (organization_id, connection_id, status);
create index if not exists calendar_event_projections_event_idx
  on public.calendar_event_projections (organization_id, calendar_event_id);

alter table public.calendars enable row level security;
alter table public.calendar_event_projections enable row level security;

 drop policy if exists "calendars visible by scope" on public.calendars;
create policy "calendars visible by scope"
  on public.calendars for select to authenticated
  using (
    organization_id = public.current_user_organization_id()
    and (
      public.is_org_admin()
      or (calendar_type = 'personal' and user_id = auth.uid())
      or (calendar_type = 'department' and department_id = (select department_id from public.users where id = auth.uid()))
      or calendar_type not in ('personal', 'department')
    )
  );

 drop policy if exists "calendars managed by service role" on public.calendars;
create policy "calendars managed by service role"
  on public.calendars for all to service_role using (true) with check (true);

 drop policy if exists "calendar projections visible by event" on public.calendar_event_projections;
create policy "calendar projections visible by event"
  on public.calendar_event_projections for select to authenticated
  using (
    organization_id = public.current_user_organization_id()
    and exists (
      select 1 from public.calendar_events e
      join public.calendars c on c.id = e.calendar_id
      where e.id = calendar_event_id
        and (
          public.is_org_admin()
          or (c.calendar_type = 'personal' and c.user_id = auth.uid())
          or (c.calendar_type = 'department' and c.department_id = (select department_id from public.users where id = auth.uid()))
          or c.calendar_type not in ('personal', 'department')
        )
    )
  );

 drop policy if exists "calendar projections managed by service role" on public.calendar_event_projections;
create policy "calendar projections managed by service role"
  on public.calendar_event_projections for all to service_role using (true) with check (true);

 drop policy if exists "calendar events visible to organization members" on public.calendar_events;
create policy "calendar events visible by scope"
  on public.calendar_events for select to authenticated
  using (
    organization_id = public.current_user_organization_id()
    and exists (
      select 1 from public.calendars c
      where c.id = calendar_id
        and (
          public.is_org_admin()
          or (c.calendar_type = 'personal' and c.user_id = auth.uid())
          or (c.calendar_type = 'department' and c.department_id = (select department_id from public.users where id = auth.uid()))
          or c.calendar_type not in ('personal', 'department')
        )
    )
  );

create or replace function public.set_calendar_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists calendars_updated_at on public.calendars;
create trigger calendars_updated_at
before update on public.calendars
for each row execute function public.set_calendar_updated_at();

drop trigger if exists calendar_event_projections_updated_at on public.calendar_event_projections;
create trigger calendar_event_projections_updated_at
before update on public.calendar_event_projections
for each row execute function public.set_calendar_updated_at();

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'calendars') then
    alter publication supabase_realtime add table public.calendars;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'calendar_event_projections') then
    alter publication supabase_realtime add table public.calendar_event_projections;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'follow_ups') then
    alter publication supabase_realtime add table public.follow_ups;
  end if;
end $$;
