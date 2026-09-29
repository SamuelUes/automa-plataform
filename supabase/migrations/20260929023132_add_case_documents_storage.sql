insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'case-documents',
  'case-documents',
  false,
  52428800,
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/csv',
    'text/plain',
    'application/json',
    'text/xml',
    'application/xml',
    'image/png',
    'image/jpeg',
    'image/webp'
  ]::text[]
)
on conflict (id) do update
set file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types,
    public = false;

create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  case_id uuid references public.cases(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete set null,
  uploaded_by uuid not null references public.users(id) on delete restrict,
  original_name text not null,
  mime_type text not null,
  byte_size bigint not null check (byte_size > 0 and byte_size <= 52428800),
  checksum text not null,
  storage_path text not null unique,
  created_at timestamptz not null default now(),
  constraint documents_case_or_contact_check check (case_id is not null or contact_id is not null)
);

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.documents'::regclass and conname = 'documents_name_check') then
    alter table public.documents add constraint documents_name_check check (char_length(trim(original_name)) between 1 and 255);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.documents'::regclass and conname = 'documents_checksum_check') then
    alter table public.documents add constraint documents_checksum_check check (checksum ~ '^[0-9a-f]{64}$');
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.documents'::regclass and conname = 'documents_storage_path_check') then
    alter table public.documents add constraint documents_storage_path_check check (storage_path like organization_id::text || '/%');
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.documents'::regclass and conname = 'documents_mime_type_check') then
    alter table public.documents add constraint documents_mime_type_check check (mime_type in (
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'text/csv',
      'text/plain',
      'application/json',
      'text/xml',
      'application/xml',
      'image/png',
      'image/jpeg',
      'image/webp'
    ));
  end if;
end $$;

create index if not exists documents_organization_case_idx on public.documents (organization_id, case_id, created_at desc) where case_id is not null;
create index if not exists documents_organization_contact_idx on public.documents (organization_id, contact_id, created_at desc) where contact_id is not null;

alter table public.documents enable row level security;
grant select, insert on public.documents to authenticated;

drop policy if exists documents_select on public.documents;
create policy documents_select on public.documents
  for select to authenticated
  using (organization_id = public.current_user_organization_id());

drop policy if exists documents_insert on public.documents;
create policy documents_insert on public.documents
  for insert to authenticated
  with check (
    organization_id = public.current_user_organization_id()
    and uploaded_by = auth.uid()
    and (case_id is null or exists (
      select 1 from public.cases c
      where c.id = documents.case_id and c.organization_id = documents.organization_id
    ))
    and (contact_id is null or exists (
      select 1 from public.contacts c
      where c.id = documents.contact_id and c.organization_id = documents.organization_id
    ))
  );

alter table public.document_analyses
  add column if not exists document_id uuid references public.documents(id) on delete set null;
create index if not exists document_analyses_document_idx
  on public.document_analyses (organization_id, document_id, created_at desc)
  where document_id is not null;

drop policy if exists case_documents_storage_select on storage.objects;
create policy case_documents_storage_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'case-documents'
    and (storage.foldername(name))[1] = public.current_user_organization_id()::text
  );

drop policy if exists case_documents_storage_insert on storage.objects;
create policy case_documents_storage_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'case-documents'
    and (storage.foldername(name))[1] = public.current_user_organization_id()::text
    and (storage.foldername(name))[2] is not null
  );

drop policy if exists case_documents_storage_delete on storage.objects;
create policy case_documents_storage_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'case-documents'
    and (storage.foldername(name))[1] = public.current_user_organization_id()::text
    and owner_id = (select auth.uid()::text)
  );
