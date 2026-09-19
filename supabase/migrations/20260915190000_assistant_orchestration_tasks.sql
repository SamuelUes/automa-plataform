-- Per-task state for multi-request assistant orchestration.
create table if not exists public.assistant_orchestration_tasks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  parent_workflow_execution_id uuid not null references public.workflow_executions(id) on delete cascade,
  plan_id text not null,
  task_id text not null,
  workflow_code text not null,
  action_type text,
  tool_call_id text,
  depends_on jsonb not null default '[]'::jsonb,
  status text not null default 'planned' check (status in ('planned','ready','running','waiting_approval','completed','failed','blocked','cancelled')),
  input_data jsonb not null default '{}'::jsonb,
  result_data jsonb not null default '{}'::jsonb,
  error_data jsonb not null default '{}'::jsonb,
  idempotency_key text not null,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, plan_id, task_id),
  unique (organization_id, idempotency_key)
);

create index if not exists assistant_orchestration_tasks_conversation_idx
  on public.assistant_orchestration_tasks (organization_id, conversation_id, plan_id, created_at);

create index if not exists assistant_orchestration_tasks_parent_idx
  on public.assistant_orchestration_tasks (parent_workflow_execution_id, status);

alter table public.assistant_orchestration_tasks enable row level security;

create policy "assistant orchestration tasks visible to organization members"
  on public.assistant_orchestration_tasks for select
  to authenticated
  using (
    exists (
      select 1 from public.users u
      where u.id = auth.uid() and u.organization_id = assistant_orchestration_tasks.organization_id
    )
  );

create policy "assistant orchestration tasks managed by service role"
  on public.assistant_orchestration_tasks for all
  to service_role
  using (true)
  with check (true);

alter publication supabase_realtime add table public.assistant_orchestration_tasks;
