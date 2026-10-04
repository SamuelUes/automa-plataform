alter table public.notifications
  add column if not exists archived_at timestamptz;

create index if not exists notifications_user_archived_created_idx
  on public.notifications (organization_id, user_id, archived_at, created_at desc);
