alter table public.assistant_orchestration_tasks
  add column if not exists source_request_id uuid references public.assistant_requests(request_id) on delete set null;

create index if not exists assistant_orchestration_tasks_request_idx
  on public.assistant_orchestration_tasks (organization_id, source_request_id, created_at);

alter table public.assistant_orchestration_plans
  add column if not exists capability text;
alter table public.assistant_orchestration_plans
  add column if not exists runtime_version text not null default '2.0';

create index if not exists assistant_orchestration_plans_request_idx
  on public.assistant_orchestration_plans (organization_id, request_id, created_at);
