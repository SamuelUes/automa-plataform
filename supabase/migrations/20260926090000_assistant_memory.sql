-- Long-term semantic memory for the executive assistant (PE08 v5).
create extension if not exists vector with schema extensions;

create table if not exists public.assistant_memories (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  scope text not null check (scope in ('user', 'department')),
  user_id uuid references public.users(id) on delete cascade,
  department_id uuid references public.departments(id) on delete cascade,
  kind text not null check (kind in ('preference', 'fact', 'commitment', 'relationship', 'instruction')),
  content text not null check (char_length(trim(content)) between 3 and 2000),
  subject_refs jsonb not null default '[]'::jsonb,
  source_conversation_id uuid references public.conversations(id) on delete set null,
  source_message_id uuid references public.messages(id) on delete set null,
  confidence numeric(3,2) not null default 0.80 check (confidence between 0 and 1),
  embedding extensions.vector(1536),
  fts tsvector generated always as (to_tsvector('spanish', content)) stored,
  status text not null default 'active' check (status in ('active', 'superseded', 'deleted')),
  superseded_by uuid references public.assistant_memories(id) on delete set null,
  use_count integer not null default 0,
  last_used_at timestamptz,
  expires_at timestamptz,
  idempotency_key text not null,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, idempotency_key),
  constraint assistant_memories_user_scope check (scope <> 'user' or user_id is not null),
  constraint assistant_memories_department_scope check (scope <> 'department' or department_id is not null)
);

create index if not exists assistant_memories_embedding_idx
  on public.assistant_memories using hnsw (embedding extensions.vector_cosine_ops)
  where status = 'active';
create index if not exists assistant_memories_fts_idx on public.assistant_memories using gin (fts);
create index if not exists assistant_memories_user_idx on public.assistant_memories (organization_id, user_id, status);
create index if not exists assistant_memories_department_idx on public.assistant_memories (organization_id, department_id, status);

alter table public.assistant_memories enable row level security;

drop policy if exists "own and department memories" on public.assistant_memories;
create policy "own and department memories" on public.assistant_memories
  for select to authenticated
  using (
    organization_id = public.current_user_organization_id()
    and status = 'active'
    and (
      user_id = (select auth.uid())
      or (scope = 'department' and department_id = (select u.department_id from public.users u where u.id = (select auth.uid())))
    )
  );

drop policy if exists "memories managed by service role" on public.assistant_memories;
create policy "memories managed by service role" on public.assistant_memories
  for all to service_role using (true) with check (true);

drop trigger if exists assistant_memories_updated_at on public.assistant_memories;
create trigger assistant_memories_updated_at
  before update on public.assistant_memories
  for each row execute function public.set_updated_at();

-- Hybrid recall: reciprocal-rank fusion of cosine similarity and Spanish full-text search.
create or replace function public.match_assistant_memories(
  p_organization_id uuid,
  p_user_id uuid,
  p_department_id uuid,
  p_query_embedding extensions.vector(1536),
  p_query_text text,
  p_limit integer default 8
)
returns table (
  id uuid,
  scope text,
  kind text,
  content text,
  subject_refs jsonb,
  confidence numeric,
  score double precision,
  similarity double precision
)
language sql
stable
security definer
set search_path = public, extensions
as $$
  with visible as (
    select m.*
    from public.assistant_memories m
    where m.organization_id = p_organization_id
      and m.status = 'active'
      and (m.expires_at is null or m.expires_at > now())
      and (
        (m.scope = 'user' and m.user_id = p_user_id)
        or (m.scope = 'department' and p_department_id is not null and m.department_id = p_department_id)
      )
  ),
  semantic as (
    select v.id,
           1 - (v.embedding <=> p_query_embedding) as similarity,
           row_number() over (order by v.embedding <=> p_query_embedding) as rank
    from visible v
    where p_query_embedding is not null and v.embedding is not null
    order by v.embedding <=> p_query_embedding
    limit 40
  ),
  lexical as (
    select v.id,
           row_number() over (order by ts_rank(v.fts, websearch_to_tsquery('spanish', p_query_text)) desc) as rank
    from visible v
    where coalesce(p_query_text, '') <> ''
      and v.fts @@ websearch_to_tsquery('spanish', p_query_text)
    limit 40
  )
  select v.id, v.scope, v.kind, v.content, v.subject_refs, v.confidence,
         coalesce(1.0 / (60 + s.rank), 0) + coalesce(1.0 / (60 + l.rank), 0) as score,
         s.similarity
  from visible v
  left join semantic s on s.id = v.id
  left join lexical l on l.id = v.id
  where s.id is not null or l.id is not null
  order by score desc
  limit least(greatest(coalesce(p_limit, 8), 1), 20);
$$;

revoke execute on function public.match_assistant_memories(uuid, uuid, uuid, extensions.vector, text, integer) from public, anon, authenticated;
grant execute on function public.match_assistant_memories(uuid, uuid, uuid, extensions.vector, text, integer) to service_role;

create or replace function public.touch_assistant_memories(p_ids uuid[])
returns void
language sql
security definer
set search_path = public
as $$
  update public.assistant_memories
  set use_count = use_count + 1, last_used_at = now()
  where id = any(p_ids) and status = 'active';
$$;

revoke execute on function public.touch_assistant_memories(uuid[]) from public, anon, authenticated;
grant execute on function public.touch_assistant_memories(uuid[]) to service_role;
