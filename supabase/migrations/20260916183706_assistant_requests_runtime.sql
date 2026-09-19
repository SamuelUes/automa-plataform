create table if not exists public.assistant_requests (
  request_id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid references public.users(id) on delete set null,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  source_message_id uuid references public.messages(id) on delete set null,
  source_channel text not null default 'dashboard' check (source_channel in ('dashboard','whatsapp')),
  parent_request_id uuid references public.assistant_requests(request_id) on delete set null,
  parent_workflow_execution_id uuid references public.workflow_executions(id) on delete set null,
  context_id uuid references public.context(id) on delete set null,
  context_version integer,
  intent_kind text,
  route text check (route is null or route in ('direct_response','clarification','confirmation','orchestrator')),
  status text not null default 'received' check (status in ('received','classifying','waiting_clarification','waiting_confirmation','executing','completed','failed','cancelled')),
  input_summary text not null default '',
  analysis_refs jsonb not null default '[]'::jsonb,
  plan_id text,
  response_message_id uuid references public.messages(id) on delete set null,
  error_data jsonb not null default '{}'::jsonb,
  runtime_version text not null default '2.0',
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (organization_id, idempotency_key)
);

create index if not exists assistant_requests_conversation_idx on public.assistant_requests (organization_id, conversation_id, created_at, request_id);
create index if not exists assistant_requests_status_idx on public.assistant_requests (organization_id, status, updated_at desc);
create index if not exists assistant_requests_plan_idx on public.assistant_requests (organization_id, plan_id) where plan_id is not null;

alter table public.messages add column if not exists request_plan_id text;
alter table public.messages add column if not exists request_task_id text;
alter table public.messages add column if not exists workflow_execution_id uuid references public.workflow_executions(id) on delete set null;
create index if not exists messages_request_plan_idx on public.messages (conversation_id, request_id, request_plan_id, request_task_id);

alter table public.assistant_requests enable row level security;
create policy "assistant requests visible to organization members" on public.assistant_requests for select to authenticated
using (exists (select 1 from public.users u where u.id = auth.uid() and u.organization_id = assistant_requests.organization_id));
create policy "assistant requests managed by service role" on public.assistant_requests for all to service_role using (true) with check (true);

create trigger assistant_requests_updated_at before update on public.assistant_requests for each row execute function public.set_updated_at();
alter publication supabase_realtime add table public.assistant_requests;
