alter table public.assistant_orchestration_tasks
  add column if not exists confirmation_challenge text,
  add column if not exists confirmation_expires_at timestamptz,
  add column if not exists confirmation_status text not null default 'not_required',
  add column if not exists confirmed_at timestamptz,
  add column if not exists confirmed_by uuid references public.users(id) on delete set null;

alter table public.assistant_orchestration_tasks
  drop constraint if exists assistant_orchestration_tasks_confirmation_status_check;

alter table public.assistant_orchestration_tasks
  add constraint assistant_orchestration_tasks_confirmation_status_check
  check (confirmation_status in ('not_required', 'pending', 'consumed', 'expired', 'rejected'));

create index if not exists assistant_orchestration_tasks_confirmation_idx
  on public.assistant_orchestration_tasks (organization_id, confirmation_status, confirmation_expires_at)
  where confirmation_status = 'pending';
