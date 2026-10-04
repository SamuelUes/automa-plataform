alter table public.notifications
  add column if not exists whatsapp_delivered boolean not null default false,
  add column if not exists whatsapp_message_sid text,
  add column if not exists whatsapp_status text,
  add column if not exists whatsapp_sent_at timestamptz,
  add column if not exists whatsapp_batch_id uuid;

create index if not exists notifications_whatsapp_pending_idx
  on public.notifications (created_at, user_id)
  where whatsapp_delivered = false and whatsapp_status is null and user_id is not null;

create index if not exists notifications_whatsapp_batch_idx
  on public.notifications (whatsapp_batch_id)
  where whatsapp_batch_id is not null;
