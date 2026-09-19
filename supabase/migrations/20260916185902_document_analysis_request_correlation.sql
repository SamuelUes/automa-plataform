alter table public.document_analyses
  add column if not exists request_id uuid references public.assistant_requests(request_id) on delete set null;

create index if not exists document_analyses_request_idx
  on public.document_analyses (organization_id, request_id, created_at desc);
