create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated, service_role;

create or replace function private.assistant_user_can_access_case(p_case_id uuid)
returns boolean
language sql
stable
security invoker
set search_path = public
as $function$
  select p_case_id is not null and exists (
    select 1
    from public.cases c
    where c.id = p_case_id
      and c.organization_id = public.current_user_organization_id()
      and (
        public.is_org_admin()
        or exists (
          select 1
          from public.users u
          where u.id = auth.uid()
            and u.organization_id = c.organization_id
            and u.is_active = true
            and (
              c.assigned_to = u.id
              or (u.department_id is not null and c.department_id = u.department_id)
            )
        )
      )
  );
$function$;

create or replace function private.assistant_user_can_access_conversation(p_conversation_id uuid)
returns boolean
language sql
stable
security invoker
set search_path = public
as $function$
  select p_conversation_id is not null and exists (
    select 1
    from public.conversations c
    where c.id = p_conversation_id
      and c.organization_id = public.current_user_organization_id()
      and (
        (c.conversation_type = 'assistant' and c.user_id = auth.uid())
        or (c.conversation_type = 'case' and private.assistant_user_can_access_case(c.case_id))
        or (c.conversation_type not in ('assistant', 'case') and c.user_id = auth.uid())
      )
  );
$function$;

create or replace function private.assistant_user_can_access_execution(p_execution_id uuid)
returns boolean
language sql
stable
security invoker
set search_path = public
as $function$
  select p_execution_id is not null and exists (
    select 1
    from public.workflow_executions e
    where e.id = p_execution_id
  );
$function$;

revoke all on function private.assistant_user_can_access_case(uuid) from public, anon;
revoke all on function private.assistant_user_can_access_conversation(uuid) from public, anon;
revoke all on function private.assistant_user_can_access_execution(uuid) from public, anon;
grant execute on function private.assistant_user_can_access_case(uuid) to authenticated, service_role;
grant execute on function private.assistant_user_can_access_conversation(uuid) to authenticated, service_role;
grant execute on function private.assistant_user_can_access_execution(uuid) to authenticated, service_role;

alter table public.conversations enable row level security;
revoke all on table public.conversations from anon, authenticated;
grant select, update (is_show) on table public.conversations to authenticated;
drop policy if exists conversations_select on public.conversations;
drop policy if exists conversations_insert on public.conversations;
drop policy if exists conversations_update_visibility on public.conversations;
drop policy if exists conversations_select_scoped on public.conversations;
create policy conversations_select_scoped
on public.conversations
for select to authenticated
using (
  organization_id = public.current_user_organization_id()
  and (
    (conversation_type = 'assistant' and user_id = auth.uid())
    or (conversation_type = 'case' and private.assistant_user_can_access_case(case_id))
    or (conversation_type not in ('assistant', 'case') and user_id = auth.uid())
  )
);
drop policy if exists conversations_insert_scoped on public.conversations;
create policy conversations_insert_scoped
on public.conversations
for insert to authenticated
with check (
  organization_id = public.current_user_organization_id()
  and user_id = auth.uid()
  and (
    (conversation_type = 'assistant' and (case_id is null or private.assistant_user_can_access_case(case_id)))
    or (conversation_type = 'case' and private.assistant_user_can_access_case(case_id))
    or (conversation_type not in ('assistant', 'case') and (case_id is null or private.assistant_user_can_access_case(case_id)))
  )
);
drop policy if exists conversations_update_scoped on public.conversations;
create policy conversations_update_scoped
on public.conversations
for update to authenticated
using (
  organization_id = public.current_user_organization_id()
  and (
    (conversation_type = 'assistant' and user_id = auth.uid())
    or (conversation_type = 'case' and private.assistant_user_can_access_case(case_id))
    or (conversation_type not in ('assistant', 'case') and user_id = auth.uid())
  )
)
with check (
  organization_id = public.current_user_organization_id()
  and (
    (conversation_type = 'assistant' and user_id = auth.uid())
    or (conversation_type = 'case' and private.assistant_user_can_access_case(case_id))
    or (conversation_type not in ('assistant', 'case') and user_id = auth.uid())
  )
);

alter table public.messages enable row level security;
revoke all on table public.messages from anon, authenticated;
grant select on table public.messages to authenticated;
drop policy if exists messages_select on public.messages;
drop policy if exists messages_insert on public.messages;
drop policy if exists messages_update on public.messages;
drop policy if exists messages_delete on public.messages;
drop policy if exists messages_select_scoped on public.messages;
create policy messages_select_scoped
on public.messages
for select to authenticated
using (private.assistant_user_can_access_conversation(conversation_id));

alter table public.creations enable row level security;
revoke all on table public.creations from anon, authenticated;
grant select on table public.creations to authenticated;
drop policy if exists creations_select on public.creations;
drop policy if exists creations_select_scoped on public.creations;
create policy creations_select_scoped
on public.creations
for select to authenticated
using (
  organization_id = public.current_user_organization_id()
  and (
    created_by = auth.uid()
    or public.is_org_admin()
    or private.assistant_user_can_access_case(case_id)
  )
);

alter table public.document_analyses enable row level security;
revoke all on table public.document_analyses from anon, authenticated;
grant select, insert, update on table public.document_analyses to authenticated;
drop policy if exists document_analyses_select on public.document_analyses;
drop policy if exists document_analyses_insert on public.document_analyses;
drop policy if exists document_analyses_update on public.document_analyses;
drop policy if exists document_analyses_select_scoped on public.document_analyses;
create policy document_analyses_select_scoped
on public.document_analyses
for select to authenticated
using (
  organization_id = public.current_user_organization_id()
  and (
    uploaded_by = auth.uid()
    or public.is_org_admin()
    or private.assistant_user_can_access_conversation(conversation_id)
    or exists (
      select 1
      from public.documents d
      where d.id = document_analyses.document_id
        and d.organization_id = document_analyses.organization_id
        and (
          d.uploaded_by = auth.uid()
          or private.assistant_user_can_access_case(d.case_id)
        )
    )
  )
);
drop policy if exists document_analyses_insert_scoped on public.document_analyses;
create policy document_analyses_insert_scoped
on public.document_analyses
for insert to authenticated
with check (
  organization_id = public.current_user_organization_id()
  and uploaded_by = auth.uid()
  and (
    conversation_id is null
    or private.assistant_user_can_access_conversation(conversation_id)
  )
  and (
    document_id is null
    or exists (
      select 1
      from public.documents d
      where d.id = document_analyses.document_id
        and d.organization_id = document_analyses.organization_id
        and (
          d.uploaded_by = auth.uid()
          or private.assistant_user_can_access_case(d.case_id)
        )
    )
  )
);
drop policy if exists document_analyses_update_scoped on public.document_analyses;
create policy document_analyses_update_scoped
on public.document_analyses
for update to authenticated
using (
  organization_id = public.current_user_organization_id()
  and uploaded_by = auth.uid()
)
with check (
  organization_id = public.current_user_organization_id()
  and uploaded_by = auth.uid()
  and (
    conversation_id is null
    or private.assistant_user_can_access_conversation(conversation_id)
  )
  and (
    document_id is null
    or exists (
      select 1
      from public.documents d
      where d.id = document_analyses.document_id
        and d.organization_id = document_analyses.organization_id
        and (
          d.uploaded_by = auth.uid()
          or private.assistant_user_can_access_case(d.case_id)
        )
    )
  )
);

alter table public.assistant_requests enable row level security;
revoke all on table public.assistant_requests from anon, authenticated;
grant select on table public.assistant_requests to authenticated;
drop policy if exists "assistant requests visible to organization members" on public.assistant_requests;
drop policy if exists assistant_requests_select_scoped on public.assistant_requests;
create policy assistant_requests_select_scoped
on public.assistant_requests
for select to authenticated
using (
  organization_id = public.current_user_organization_id()
  and private.assistant_user_can_access_conversation(conversation_id)
);

alter table public.assistant_orchestration_plans enable row level security;
revoke all on table public.assistant_orchestration_plans from anon, authenticated;
grant select on table public.assistant_orchestration_plans to authenticated;
drop policy if exists "assistant orchestration plans visible to organization members" on public.assistant_orchestration_plans;
drop policy if exists assistant_orchestration_plans_select_scoped on public.assistant_orchestration_plans;
create policy assistant_orchestration_plans_select_scoped
on public.assistant_orchestration_plans
for select to authenticated
using (
  organization_id = public.current_user_organization_id()
  and private.assistant_user_can_access_conversation(conversation_id)
);

alter table public.assistant_orchestration_tasks enable row level security;
revoke all on table public.assistant_orchestration_tasks from anon, authenticated;
grant select on table public.assistant_orchestration_tasks to authenticated;
drop policy if exists "assistant orchestration tasks visible to organization members" on public.assistant_orchestration_tasks;
drop policy if exists assistant_orchestration_tasks_select_scoped on public.assistant_orchestration_tasks;
create policy assistant_orchestration_tasks_select_scoped
on public.assistant_orchestration_tasks
for select to authenticated
using (
  organization_id = public.current_user_organization_id()
  and private.assistant_user_can_access_conversation(conversation_id)
);

alter table public.assistant_request_progress enable row level security;
revoke all on table public.assistant_request_progress from anon, authenticated;
grant select on table public.assistant_request_progress to authenticated;
drop policy if exists "assistant progress visible to organization members" on public.assistant_request_progress;
drop policy if exists assistant_request_progress_select_scoped on public.assistant_request_progress;
create policy assistant_request_progress_select_scoped
on public.assistant_request_progress
for select to authenticated
using (
  organization_id = public.current_user_organization_id()
  and private.assistant_user_can_access_conversation(conversation_id)
);

alter table public.workflow_executions enable row level security;
revoke all on table public.workflow_executions from anon, authenticated;
grant select on table public.workflow_executions to authenticated;
drop policy if exists workflow_executions_select on public.workflow_executions;
drop policy if exists workflow_executions_select_scoped on public.workflow_executions;
create policy workflow_executions_select_scoped
on public.workflow_executions
for select to authenticated
using (
  private.assistant_user_can_access_case(case_id)
  or (
    case_id is null
    and (
      coalesce(
        input_data ->> 'organization_id',
        input_data -> 'input_data' ->> 'organization_id',
        input_data -> 'input_data' -> 'input_data' ->> 'organization_id'
      ) = public.current_user_organization_id()::text
      or (
        request_id is not null
        and exists (
          select 1
          from public.assistant_requests r
          where r.request_id = workflow_executions.request_id
            and r.organization_id = public.current_user_organization_id()
        )
      )
    )
    and (
      coalesce(
        input_data ->> 'user_id',
        input_data -> 'input_data' ->> 'user_id',
        input_data -> 'input_data' -> 'input_data' ->> 'user_id'
      ) = auth.uid()::text
      or (
        request_id is not null
        and exists (
          select 1
          from public.assistant_requests r
          where r.request_id = workflow_executions.request_id
            and r.organization_id = public.current_user_organization_id()
        )
      )
      or (
        request_id is null
        and coalesce(
          input_data ->> 'conversation_id',
          input_data -> 'input_data' ->> 'conversation_id',
          input_data -> 'input_data' -> 'input_data' ->> 'conversation_id'
        ) is null
        and public.is_org_admin()
        and workflow_code is distinct from 'PE08'
      )
    )
  )
);

alter table public.workflow_events enable row level security;
revoke all on table public.workflow_events from anon, authenticated;
grant select on table public.workflow_events to authenticated;
drop policy if exists workflow_events_select on public.workflow_events;
drop policy if exists workflow_events_select_scoped on public.workflow_events;
create policy workflow_events_select_scoped
on public.workflow_events
for select to authenticated
using (
  organization_id = public.current_user_organization_id()
  and (
    private.assistant_user_can_access_case(case_id)
    or private.assistant_user_can_access_execution(workflow_execution_id)
    or (case_id is null and workflow_execution_id is null and public.is_org_admin())
  )
);

alter table public.actions enable row level security;
revoke all on table public.actions from anon, authenticated;
grant select, insert on table public.actions to authenticated;
drop policy if exists actions_select on public.actions;
drop policy if exists actions_insert on public.actions;
drop policy if exists actions_select_scoped on public.actions;
create policy actions_select_scoped
on public.actions
for select to authenticated
using (
  organization_id = public.current_user_organization_id()
  and (
    (case_id is not null and private.assistant_user_can_access_case(case_id))
    or (case_id is null and conversation_id is not null and private.assistant_user_can_access_conversation(conversation_id))
    or (case_id is null and conversation_id is null and (requested_by = auth.uid() or public.is_org_admin()))
  )
);
drop policy if exists actions_insert_scoped on public.actions;
create policy actions_insert_scoped
on public.actions
for insert to authenticated
with check (
  organization_id = public.current_user_organization_id()
  and requested_by = auth.uid()
  and (case_id is null or private.assistant_user_can_access_case(case_id))
  and (conversation_id is null or private.assistant_user_can_access_conversation(conversation_id))
);

revoke truncate, references, trigger on table public.conversations, public.messages, public.creations, public.document_analyses, public.assistant_requests, public.assistant_orchestration_plans, public.assistant_orchestration_tasks, public.assistant_request_progress, public.workflow_executions, public.workflow_events, public.actions from anon, authenticated;
revoke truncate, references, trigger on table storage.objects from anon, authenticated;

drop policy if exists document_analysis_storage_select on storage.objects;
drop policy if exists document_analysis_storage_insert on storage.objects;
drop policy if exists document_analysis_storage_delete on storage.objects;
drop policy if exists document_analysis_storage_select_scoped on storage.objects;
create policy document_analysis_storage_select_scoped
on storage.objects
for select to authenticated
using (
  bucket_id = 'document-analysis-inputs'
  and (storage.foldername(name))[1] = public.current_user_organization_id()::text
  and exists (
    select 1
    from public.document_analyses a
    where a.storage_path = storage.objects.name
      and a.organization_id = public.current_user_organization_id()
      and (
        a.uploaded_by = auth.uid()
        or public.is_org_admin()
        or private.assistant_user_can_access_conversation(a.conversation_id)
        or exists (
          select 1
          from public.documents d
          where d.id = a.document_id
            and d.organization_id = a.organization_id
            and (
              d.uploaded_by = auth.uid()
              or private.assistant_user_can_access_case(d.case_id)
            )
        )
      )
  )
);
drop policy if exists document_analysis_storage_insert_scoped on storage.objects;
create policy document_analysis_storage_insert_scoped
on storage.objects
for insert to authenticated
with check (
  bucket_id = 'document-analysis-inputs'
  and (storage.foldername(name))[1] = public.current_user_organization_id()::text
  and owner_id = auth.uid()::text
  and (
    (storage.foldername(name))[2] = 'pending'
    or exists (
      select 1
      from public.conversations c
      where c.id::text = (storage.foldername(name))[2]
        and c.organization_id = public.current_user_organization_id()
        and c.conversation_type = 'assistant'
        and c.user_id = auth.uid()
    )
  )
);
drop policy if exists document_analysis_storage_delete_scoped on storage.objects;
create policy document_analysis_storage_delete_scoped
on storage.objects
for delete to authenticated
using (
  bucket_id = 'document-analysis-inputs'
  and (storage.foldername(name))[1] = public.current_user_organization_id()::text
  and owner_id = auth.uid()::text
);

drop policy if exists creations_storage_select on storage.objects;
drop policy if exists creations_storage_insert on storage.objects;
drop policy if exists creations_storage_update on storage.objects;
drop policy if exists creations_storage_delete on storage.objects;
drop policy if exists creations_storage_select_scoped on storage.objects;
create policy creations_storage_select_scoped
on storage.objects
for select to authenticated
using (
  bucket_id = 'creations'
  and (storage.foldername(name))[1] = public.current_user_organization_id()::text
  and exists (
    select 1
    from public.creations c
    where c.storage_path = storage.objects.name
      and c.organization_id = public.current_user_organization_id()
      and (
        c.created_by = auth.uid()
        or public.is_org_admin()
        or private.assistant_user_can_access_case(c.case_id)
      )
  )
);
