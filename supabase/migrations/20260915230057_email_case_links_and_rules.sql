create table if not exists public.email_case_links (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  email_id uuid not null references public.emails(id) on delete cascade,
  case_id uuid not null references public.cases(id) on delete cascade,
  created_by uuid references public.users(id) on delete set null,
  source text not null default 'assistant',
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  unique (organization_id, email_id, case_id),
  unique (organization_id, idempotency_key)
);

create index if not exists email_case_links_email_idx on public.email_case_links (organization_id, email_id);
create index if not exists email_case_links_case_idx on public.email_case_links (organization_id, case_id);

create table if not exists public.email_automation_rules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  created_by uuid references public.users(id) on delete set null,
  name text not null,
  description text,
  status text not null default 'draft' check (status in ('draft', 'active', 'paused', 'archived')),
  trigger_type text not null default 'email_received' check (trigger_type = 'email_received'),
  match_conditions jsonb not null default '{}'::jsonb,
  action_type text not null default 'create_email_draft' check (action_type = 'create_email_draft'),
  action_config jsonb not null default '{}'::jsonb,
  version integer not null default 1 check (version > 0),
  idempotency_key text not null,
  last_triggered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, idempotency_key)
);

create index if not exists email_automation_rules_status_idx on public.email_automation_rules (organization_id, status, trigger_type);

alter table public.email_case_links enable row level security;
alter table public.email_automation_rules enable row level security;

create policy "email case links visible to organization members"
  on public.email_case_links for select to authenticated
  using (organization_id = public.current_user_organization_id());

create policy "email case links managed by service role"
  on public.email_case_links for all to service_role
  using (true) with check (true);

create policy "email automation rules visible to organization members"
  on public.email_automation_rules for select to authenticated
  using (organization_id = public.current_user_organization_id());

create policy "email automation rules managed by service role"
  on public.email_automation_rules for all to service_role
  using (true) with check (true);

create trigger email_automation_rules_updated_at
before update on public.email_automation_rules
for each row execute function public.set_updated_at();

alter publication supabase_realtime add table public.email_automation_rules;
