-- Temporary source files and persisted analysis results for assistant document analysis.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'document-analysis-inputs',
  'document-analysis-inputs',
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
on conflict (id) do update set file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types, public = false;

create table if not exists public.document_analyses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  uploaded_by uuid references public.users(id) on delete set null,
  conversation_id uuid references public.conversations(id) on delete set null,
  source_message_id uuid references public.messages(id) on delete set null,
  workflow_execution_id uuid references public.workflow_executions(id) on delete set null,
  parent_workflow_execution_id uuid references public.workflow_executions(id) on delete set null,
  original_name text not null,
  mime_type text not null,
  byte_size bigint not null check (byte_size > 0 and byte_size <= 52428800),
  checksum text,
  storage_path text not null unique,
  processing_status text not null default 'uploaded' check (processing_status in ('queued','uploaded','extracting','analyzing','completed','failed','expired')),
  analysis_request text,
  extracted_metadata jsonb not null default '{}'::jsonb,
  analysis_result jsonb not null default '{}'::jsonb,
  error_data jsonb not null default '{}'::jsonb,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  expires_at timestamptz not null default (now() + interval '700 hours')
);

create index if not exists document_analyses_conversation_idx on public.document_analyses (organization_id, conversation_id, created_at desc);
create index if not exists document_analyses_status_idx on public.document_analyses (processing_status, expires_at);
create index if not exists document_analyses_execution_idx on public.document_analyses (workflow_execution_id);

create trigger document_analyses_updated_at before update on public.document_analyses for each row execute function public.set_updated_at();

alter table public.document_analyses enable row level security;
revoke all on public.document_analyses from anon;
revoke delete on public.document_analyses from authenticated;
grant select, insert, update on public.document_analyses to authenticated;

create policy document_analyses_select on public.document_analyses for select to authenticated using (organization_id = public.current_user_organization_id());
create policy document_analyses_insert on public.document_analyses for insert to authenticated with check (organization_id = public.current_user_organization_id() and uploaded_by = auth.uid());
create policy document_analyses_update on public.document_analyses for update to authenticated using (organization_id = public.current_user_organization_id() and uploaded_by = auth.uid()) with check (organization_id = public.current_user_organization_id() and uploaded_by = auth.uid());

create policy document_analysis_storage_select on storage.objects for select to authenticated using (bucket_id = 'document-analysis-inputs' and (storage.foldername(name))[1] = public.current_user_organization_id()::text);
create policy document_analysis_storage_insert on storage.objects for insert to authenticated with check (bucket_id = 'document-analysis-inputs' and (storage.foldername(name))[1] = public.current_user_organization_id()::text and (storage.foldername(name))[2] is not null);
create policy document_analysis_storage_delete on storage.objects for delete to authenticated using (bucket_id = 'document-analysis-inputs' and (storage.foldername(name))[1] = public.current_user_organization_id()::text);

comment on table public.document_analyses is 'Organization-scoped temporary source files and persisted assistant document analyses.';
comment on column public.document_analyses.expires_at is 'Source object cleanup deadline; analysis_result may remain after the binary is removed.';
