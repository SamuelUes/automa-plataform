alter table public.assistant_orchestration_tasks
  add column if not exists capability_version text not null default 'legacy';

create index if not exists assistant_orchestration_tasks_capability_idx
  on public.assistant_orchestration_tasks (organization_id, workflow_code, capability_version);
