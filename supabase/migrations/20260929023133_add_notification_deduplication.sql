alter table public.notifications
  add column if not exists dedupe_key text,
  add column if not exists department_id uuid references public.departments(id) on delete set null;

alter table public.notifications
  drop constraint if exists notifications_type_check;

alter table public.notifications
  add constraint notifications_type_check check (
    notification_type in (
      'approval_required',
      'urgent_case',
      'workflow_failed',
      'follow_up_due',
      'delegation_received',
      'customer_replied',
      'system_error',
      'missing_client_data',
      'missing_case_data',
      'upcoming_calendar_event',
      'urgent_email_unanswered'
    )
  );

create unique index if not exists notifications_dedupe_recipient_idx
  on public.notifications (organization_id, user_id, dedupe_key)
  where user_id is not null and dedupe_key is not null;

create index if not exists notifications_department_unread_idx
  on public.notifications (organization_id, department_id, created_at desc)
  where department_id is not null and read_at is null;
