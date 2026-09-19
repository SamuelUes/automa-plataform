alter table public.conversations
  add column if not exists is_show boolean not null default true;

create index if not exists conversations_assistant_visible_idx
  on public.conversations(conversation_type, is_show, updated_at desc);

drop policy if exists conversations_update_visibility on public.conversations;

create policy conversations_update_visibility
on public.conversations
for update
to authenticated
using (organization_id = public.current_user_organization_id())
with check (organization_id = public.current_user_organization_id());
