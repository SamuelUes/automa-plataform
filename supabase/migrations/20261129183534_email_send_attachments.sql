-- Staging objects are private to the sender; each action stores their digest.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'email-send-attachments',
  'email-send-attachments',
  false,
  10485760,
  array[
    'application/pdf', 'text/plain', 'text/csv',
    'image/png', 'image/jpeg', 'image/webp',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ]::text[]
)
on conflict (id) do nothing;

do $$
begin
  if exists (
    select 1 from storage.buckets
    where id = 'email-send-attachments'
      and (
        public is distinct from false
        or file_size_limit is distinct from 10485760
        or allowed_mime_types is null
        or not (allowed_mime_types @> array[
          'application/pdf', 'text/plain', 'text/csv', 'image/png', 'image/jpeg', 'image/webp',
          'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        ]::text[])
        or not (allowed_mime_types <@ array[
          'application/pdf', 'text/plain', 'text/csv', 'image/png', 'image/jpeg', 'image/webp',
          'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        ]::text[])
      )
  ) then
    raise exception 'email-send-attachments bucket configuration is unsafe';
  end if;
end $$;

create policy email_send_attachments_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'email-send-attachments'
    and (storage.foldername(name))[1] = public.current_user_organization_id()::text
    and (storage.foldername(name))[2] = (select auth.uid())::text
    and (storage.foldername(name))[3] is not null
    and owner_id = (select auth.uid())::text
  );

create policy email_send_attachments_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'email-send-attachments'
    and (storage.foldername(name))[1] = public.current_user_organization_id()::text
    and (storage.foldername(name))[2] = (select auth.uid())::text
    and owner_id = (select auth.uid())::text
  );

create policy email_send_attachments_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'email-send-attachments'
    and (storage.foldername(name))[1] = public.current_user_organization_id()::text
    and (storage.foldername(name))[2] = (select auth.uid())::text
    and owner_id = (select auth.uid())::text
  );