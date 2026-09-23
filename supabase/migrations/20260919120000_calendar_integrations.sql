create table if not exists public.calendar_connections (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  provider text not null check (provider in ('google', 'microsoft')),
  provider_account_email text,
  provider_account_id text,
  access_token_encrypted text,
  refresh_token_encrypted text,
  token_expires_at timestamptz,
  oauth_scope text,
  calendars jsonb not null default '[]'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'active', 'paused', 'error')),
  sync_cursor text,
  last_synced_at timestamptz,
  last_error jsonb,
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, user_id, provider, provider_account_email),
  unique (organization_id, idempotency_key)
);

create index if not exists calendar_connections_status_idx on public.calendar_connections (organization_id, status);
create index if not exists calendar_connections_user_idx on public.calendar_connections (organization_id, user_id);

create table if not exists public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  connection_id uuid not null references public.calendar_connections(id) on delete cascade,
  external_event_id text not null,
  external_calendar_id text,
  title text,
  description text,
  location text,
  start_at timestamptz not null,
  end_at timestamptz not null,
  all_day boolean not null default false,
  time_zone text,
  status text not null default 'confirmed' check (status in ('confirmed', 'tentative', 'cancelled')),
  organizer jsonb not null default '{}'::jsonb,
  attendees jsonb not null default '[]'::jsonb,
  meeting_url text,
  recurrence text,
  case_id uuid references public.cases(id) on delete set null,
  created_by_action_id uuid references public.actions(id) on delete set null,
  raw jsonb not null default '{}'::jsonb,
  external_updated_at timestamptz,
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (connection_id, external_event_id),
  unique (organization_id, idempotency_key)
);

create index if not exists calendar_events_start_idx on public.calendar_events (organization_id, start_at);
create index if not exists calendar_events_case_idx on public.calendar_events (organization_id, case_id);
create index if not exists calendar_events_connection_idx on public.calendar_events (connection_id, start_at);

alter table public.calendar_connections enable row level security;
alter table public.calendar_events enable row level security;

create policy "calendar connections visible to organization members"
  on public.calendar_connections for select to authenticated
  using (organization_id = public.current_user_organization_id());

create policy "calendar connections managed by service role"
  on public.calendar_connections for all to service_role
  using (true) with check (true);

create policy "calendar events visible to organization members"
  on public.calendar_events for select to authenticated
  using (organization_id = public.current_user_organization_id());

create policy "calendar events managed by service role"
  on public.calendar_events for all to service_role
  using (true) with check (true);

drop trigger if exists calendar_connections_updated_at on public.calendar_connections;
create trigger calendar_connections_updated_at
before update on public.calendar_connections
for each row execute function public.set_updated_at();

drop trigger if exists calendar_events_updated_at on public.calendar_events;
create trigger calendar_events_updated_at
before update on public.calendar_events
for each row execute function public.set_updated_at();

alter publication supabase_realtime add table public.calendar_events;
alter publication supabase_realtime add table public.calendar_connections;
