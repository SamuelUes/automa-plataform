create table if not exists public.assistant_orchestration_plans (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  parent_workflow_execution_id uuid references public.workflow_executions(id) on delete set null,
  request_id text not null,
  created_by uuid references public.users(id) on delete set null,
  intent_kind text not null,
  status text not null default 'draft' check (status in ('draft','analyzing','awaiting_confirmation','approved','running','waiting_dependency','waiting_approval','completed','partial','failed','cancelled')),
  normalized_request jsonb not null default '{}'::jsonb,
  plan_json jsonb not null default '{}'::jsonb,
  policy_snapshot jsonb not null default '{}'::jsonb,
  max_steps integer not null default 10 check (max_steps between 1 and 20),
  max_retries integer not null default 2 check (max_retries between 0 and 5),
  requires_confirmation boolean not null default false,
  confirmation_status text not null default 'not_required' check (confirmation_status in ('not_required','pending','confirmed','rejected')),
  result_summary jsonb not null default '{}'::jsonb,
  error_data jsonb not null default '{}'::jsonb,
  idempotency_key text not null,
  current_step text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (organization_id, idempotency_key),
  unique (organization_id, request_id)
);

create index if not exists assistant_orchestration_plans_conversation_idx
  on public.assistant_orchestration_plans (organization_id, conversation_id, updated_at desc);
create index if not exists assistant_orchestration_plans_status_idx
  on public.assistant_orchestration_plans (organization_id, status, updated_at desc);

alter table public.assistant_orchestration_plans enable row level security;

create policy "assistant orchestration plans visible to organization members"
  on public.assistant_orchestration_plans for select to authenticated
  using (exists (select 1 from public.users u where u.id = auth.uid() and u.organization_id = assistant_orchestration_plans.organization_id));

create policy "assistant orchestration plans managed by service role"
  on public.assistant_orchestration_plans for all to service_role
  using (true) with check (true);

alter publication supabase_realtime add table public.assistant_orchestration_plans;

alter table public.assistant_orchestration_tasks
  add column if not exists plan_record_id uuid references public.assistant_orchestration_plans(id) on delete cascade;
alter table public.assistant_orchestration_tasks
  add column if not exists attempt_count integer not null default 0;
alter table public.assistant_orchestration_tasks
  add column if not exists max_attempts integer not null default 2;
alter table public.assistant_orchestration_tasks
  add column if not exists requires_approval boolean not null default false;

create index if not exists assistant_orchestration_tasks_plan_record_idx
  on public.assistant_orchestration_tasks (plan_record_id, status, updated_at);
