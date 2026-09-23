-- Mailbox connections (personal + department shared mailboxes).
-- Mirrors the calendar_connections OAuth pattern: encrypted tokens live in
-- Supabase, n8n only consumes short-lived access tokens.

create table if not exists public.email_connections (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  owner_type text not null default 'personal' check (owner_type in ('personal', 'department')),
  user_id uuid references public.users(id) on delete cascade,
  department_id uuid references public.departments(id) on delete cascade,
  provider text not null check (provider in ('google', 'microsoft')),
  provider_account_email text,
  provider_account_id text,
  access_token_encrypted text,
  refresh_token_encrypted text,
  token_expires_at timestamptz,
  oauth_scope text,
  status text not null default 'pending' check (status in ('pending', 'active', 'paused', 'error')),
  sync_cursor text,
  last_synced_at timestamptz,
  last_error jsonb,
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, provider, provider_account_email),
  unique (organization_id, idempotency_key),
  constraint email_connections_personal_owner check (owner_type <> 'personal' or user_id is not null),
  constraint email_connections_department_owner check (owner_type <> 'department' or department_id is not null)
);

create index if not exists email_connections_status_idx
  on public.email_connections (organization_id, status);
create index if not exists email_connections_user_idx
  on public.email_connections (organization_id, user_id);
create index if not exists email_connections_department_idx
  on public.email_connections (organization_id, department_id);

alter table public.email_connections enable row level security;

create policy "email connections visible to organization members"
  on public.email_connections for select to authenticated
  using (organization_id = public.current_user_organization_id());

create policy "email connections managed by service role"
  on public.email_connections for all to service_role
  using (true) with check (true);

drop trigger if exists email_connections_updated_at on public.email_connections;
create trigger email_connections_updated_at
before update on public.email_connections
for each row execute function public.set_updated_at();

alter publication supabase_realtime add table public.email_connections;

-- Declared generic address per department (used to match inbound recipients
-- and displayed in Settings → Departamentos).
alter table public.departments
  add column if not exists email citext;

create unique index if not exists departments_email_org_unique
  on public.departments (organization_id, email)
  where email is not null;

-- Attribution of inbound/outbound emails to the mailbox they belong to.
alter table public.emails
  add column if not exists email_connection_id uuid
    references public.email_connections(id) on delete set null;
alter table public.emails
  add column if not exists department_id uuid
    references public.departments(id) on delete set null;

create index if not exists emails_connection_received_idx
  on public.emails (organization_id, email_connection_id, received_at desc);
create index if not exists emails_department_received_idx
  on public.emails (organization_id, department_id, received_at desc);

alter publication supabase_realtime add table public.emails;
