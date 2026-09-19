alter table public.assistant_requests
  add column if not exists parent_plan_id text;

create index if not exists assistant_requests_parent_idx
  on public.assistant_requests (organization_id, parent_request_id, parent_plan_id);
