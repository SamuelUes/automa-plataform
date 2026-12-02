-- Replace single-organization RLS assumptions with membership-aware policies.
-- The row organization remains the authorization boundary; membership only
-- proves that the authenticated user belongs to that organization.

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

create or replace function public.shares_org_with_user(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_user_id = auth.uid() or exists (
    select 1
    from public.organization_members mine
    join public.organization_members theirs
      on theirs.organization_id = mine.organization_id
    where mine.user_id = auth.uid()
      and mine.is_active = true
      and theirs.user_id = p_user_id
      and theirs.is_active = true
  );
$$;

revoke all on function public.shares_org_with_user(uuid) from public;
grant execute on function public.shares_org_with_user(uuid) to authenticated;

create or replace function private.assistant_user_can_access_case(p_case_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_case_id is not null and exists (
    select 1
    from public.cases c
    join public.organization_members om
      on om.organization_id = c.organization_id
     and om.user_id = auth.uid()
     and om.is_active = true
    where c.id = p_case_id
      and (
        om.role in ('owner', 'admin')
        or c.assigned_to = auth.uid()
        or (om.department_id is not null and c.department_id = om.department_id)
      )
  );
$$;

create or replace function private.assistant_user_can_access_conversation(p_conversation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_conversation_id is not null and exists (
    select 1
    from public.conversations c
    join public.organization_members om
      on om.organization_id = c.organization_id
     and om.user_id = auth.uid()
     and om.is_active = true
    where c.id = p_conversation_id
      and (
        (c.conversation_type = 'assistant' and c.user_id = auth.uid())
        or (c.conversation_type = 'case' and private.assistant_user_can_access_case(c.case_id))
        or (c.conversation_type not in ('assistant', 'case') and c.user_id = auth.uid())
      )
  );
$$;

create or replace function private.assistant_user_can_access_execution(p_execution_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_execution_id is not null and exists (
    select 1
    from public.workflow_executions e
    join public.organization_members om
      on om.organization_id = e.organization_id
     and om.user_id = auth.uid()
     and om.is_active = true
    where e.id = p_execution_id
  );
$$;

revoke all on function private.assistant_user_can_access_case(uuid) from public, anon;
revoke all on function private.assistant_user_can_access_conversation(uuid) from public, anon;
revoke all on function private.assistant_user_can_access_execution(uuid) from public, anon;
grant execute on function private.assistant_user_can_access_case(uuid) to authenticated, service_role;
grant execute on function private.assistant_user_can_access_conversation(uuid) to authenticated, service_role;
grant execute on function private.assistant_user_can_access_execution(uuid) to authenticated, service_role;

-- Organizations are visible only through active membership.
drop policy if exists organizations_select on public.organizations;
create policy organizations_select
on public.organizations
for select
to authenticated
using (public.is_org_member(id));

-- Users are global identities. A user can see itself and users with whom it
-- shares at least one active organization. Privileged legacy columns are no
-- longer writable by clients.
drop policy if exists users_select on public.users;
create policy users_select
on public.users
for select
to authenticated
using (public.shares_org_with_user(id));

drop policy if exists users_admin_update on public.users;
drop policy if exists users_self_update_preferences on public.users;
create policy users_self_update_preferences
on public.users
for update
to authenticated
using (id = auth.uid())
with check (id = auth.uid());

revoke update on public.users from authenticated;
grant update (full_name, avatar_url, settings, whatsapp_phone, auth_provider) on public.users to authenticated;

-- Core tenant tables.
drop policy if exists departments_select on public.departments;
drop policy if exists departments_modify on public.departments;
create policy departments_select
on public.departments
for select
to authenticated
using (public.is_org_member(organization_id));
create policy departments_modify
on public.departments
for all
to authenticated
using (public.is_org_admin(organization_id))
with check (public.is_org_admin(organization_id));

drop policy if exists contacts_select on public.contacts;
drop policy if exists contacts_modify on public.contacts;
drop policy if exists contacts_insert on public.contacts;
drop policy if exists contacts_update on public.contacts;
drop policy if exists contacts_delete on public.contacts;
create policy contacts_select
on public.contacts
for select
to authenticated
using (public.is_org_member(organization_id));
create policy contacts_insert
on public.contacts
for insert
to authenticated
with check (public.is_org_member(organization_id));
create policy contacts_update
on public.contacts
for update
to authenticated
using (public.is_org_member(organization_id))
with check (public.is_org_member(organization_id));
create policy contacts_delete
on public.contacts
for delete
to authenticated
using (public.is_org_member(organization_id));

drop policy if exists cases_select on public.cases;
drop policy if exists cases_modify on public.cases;
create policy cases_select
on public.cases
for select
to authenticated
using (public.is_org_member(organization_id));
create policy cases_modify
on public.cases
for all
to authenticated
using (public.is_org_member(organization_id))
with check (public.is_org_member(organization_id));

-- Simple organization-scoped read tables.
drop policy if exists ai_runs_select on public.ai_runs;
create policy ai_runs_select
on public.ai_runs
for select
to authenticated
using (public.is_org_member(organization_id));

drop policy if exists audit_logs_select on public.audit_logs;
create policy audit_logs_select
on public.audit_logs
for select
to authenticated
using (public.is_org_member(organization_id));

drop policy if exists authority_decisions_select on public.authority_decisions;
create policy authority_decisions_select
on public.authority_decisions
for select
to authenticated
using (public.is_org_member(organization_id));

drop policy if exists commands_select on public.commands;
create policy commands_select
on public.commands
for select
to authenticated
using (public.is_org_member(organization_id));

drop policy if exists context_select on public.context;
create policy context_select
on public.context
for select
to authenticated
using (public.is_org_member(organization_id));

drop policy if exists delivery_select on public.delivery_attempts;
create policy delivery_select
on public.delivery_attempts
for select
to authenticated
using (public.is_org_member(organization_id));

drop policy if exists email_threads_select on public.email_threads;
create policy email_threads_select
on public.email_threads
for select
to authenticated
using (public.is_org_member(organization_id));

drop policy if exists emails_select on public.emails;
create policy emails_select
on public.emails
for select
to authenticated
using (public.is_org_member(organization_id));

drop policy if exists evaluations_select on public.evaluations;
create policy evaluations_select
on public.evaluations
for select
to authenticated
using (public.is_org_member(organization_id));

drop policy if exists external_references_select on public.external_references;
create policy external_references_select
on public.external_references
for select
to authenticated
using (public.is_org_member(organization_id));

-- Context writes remain organization scoped.
drop policy if exists context_insert on public.context;
drop policy if exists context_update on public.context;
create policy context_insert
on public.context
for insert
to authenticated
with check (public.is_org_member(organization_id));
create policy context_update
on public.context
for update
to authenticated
using (public.is_org_member(organization_id))
with check (public.is_org_member(organization_id));

-- Email case linking and mailbox support tables.
drop policy if exists emails_case_link_update on public.emails;
create policy emails_case_link_update
on public.emails
for update
to authenticated
using (public.is_org_member(organization_id))
with check (
  public.is_org_member(organization_id)
  and (
    case_id is null
    or exists (
      select 1
      from public.cases c
      where c.id = emails.case_id
        and c.organization_id = emails.organization_id
    )
  )
);

drop policy if exists email_drafts_select on public.email_drafts;
drop policy if exists email_drafts_insert on public.email_drafts;
drop policy if exists email_drafts_update on public.email_drafts;
create policy email_drafts_select
on public.email_drafts
for select
to authenticated
using (public.is_org_member(organization_id));
create policy email_drafts_insert
on public.email_drafts
for insert
to authenticated
with check (public.is_org_member(organization_id));
create policy email_drafts_update
on public.email_drafts
for update
to authenticated
using (public.is_org_member(organization_id))
with check (public.is_org_member(organization_id));

drop policy if exists email_attachments_select on public.email_attachments;
drop policy if exists email_attachments_insert on public.email_attachments;
drop policy if exists email_attachments_delete on public.email_attachments;
create policy email_attachments_select
on public.email_attachments
for select
to authenticated
using (public.is_org_member(organization_id));
create policy email_attachments_insert
on public.email_attachments
for insert
to authenticated
with check (public.is_org_member(organization_id) and uploaded_by = auth.uid());
create policy email_attachments_delete
on public.email_attachments
for delete
to authenticated
using (public.is_org_member(organization_id) and uploaded_by = auth.uid());

-- Conversations preserve privacy by user/case while tenant authorization is
-- membership-based.
drop policy if exists conversations_select on public.conversations;
drop policy if exists conversations_insert on public.conversations;
drop policy if exists conversations_update_visibility on public.conversations;
drop policy if exists conversations_select_scoped on public.conversations;
drop policy if exists conversations_insert_scoped on public.conversations;
drop policy if exists conversations_update_scoped on public.conversations;
create policy conversations_select_scoped
on public.conversations
for select
to authenticated
using (
  public.is_org_member(organization_id)
  and (
    (conversation_type = 'assistant' and user_id = auth.uid())
    or (conversation_type = 'case' and private.assistant_user_can_access_case(case_id))
    or (conversation_type not in ('assistant', 'case') and user_id = auth.uid())
  )
);
create policy conversations_insert_scoped
on public.conversations
for insert
to authenticated
with check (
  public.is_org_member(organization_id)
  and user_id = auth.uid()
  and (
    (conversation_type = 'assistant' and (case_id is null or private.assistant_user_can_access_case(case_id)))
    or (conversation_type = 'case' and private.assistant_user_can_access_case(case_id))
    or (conversation_type not in ('assistant', 'case') and (case_id is null or private.assistant_user_can_access_case(case_id)))
  )
);
create policy conversations_update_scoped
on public.conversations
for update
to authenticated
using (
  public.is_org_member(organization_id)
  and (
    (conversation_type = 'assistant' and user_id = auth.uid())
    or (conversation_type = 'case' and private.assistant_user_can_access_case(case_id))
    or (conversation_type not in ('assistant', 'case') and user_id = auth.uid())
  )
)
with check (
  public.is_org_member(organization_id)
  and (
    (conversation_type = 'assistant' and user_id = auth.uid())
    or (conversation_type = 'case' and private.assistant_user_can_access_case(case_id))
    or (conversation_type not in ('assistant', 'case') and user_id = auth.uid())
  )
);

drop policy if exists messages_select on public.messages;
drop policy if exists messages_insert on public.messages;
drop policy if exists messages_update on public.messages;
drop policy if exists messages_select_scoped on public.messages;
create policy messages_select_scoped
on public.messages
for select
to authenticated
using (private.assistant_user_can_access_conversation(conversation_id));

-- Actions preserve requester and scoped visibility rules.
drop policy if exists actions_select on public.actions;
drop policy if exists actions_insert on public.actions;
drop policy if exists actions_select_scoped on public.actions;
drop policy if exists actions_insert_scoped on public.actions;
create policy actions_select_scoped
on public.actions
for select
to authenticated
using (
  public.is_org_member(organization_id)
  and (
    (case_id is not null and private.assistant_user_can_access_case(case_id))
    or (case_id is null and conversation_id is not null and private.assistant_user_can_access_conversation(conversation_id))
    or (case_id is null and conversation_id is null and (requested_by = auth.uid() or public.is_org_admin(organization_id)))
  )
);
create policy actions_insert_scoped
on public.actions
for insert
to authenticated
with check (
  public.is_org_member(organization_id)
  and requested_by = auth.uid()
  and (case_id is null or private.assistant_user_can_access_case(case_id))
  and (conversation_id is null or private.assistant_user_can_access_conversation(conversation_id))
);

-- Approvals and operational ownership.
drop policy if exists approvals_select on public.approvals;
drop policy if exists approvals_insert on public.approvals;
drop policy if exists approvals_update_requester on public.approvals;
create policy approvals_select
on public.approvals
for select
to authenticated
using (public.is_org_member(organization_id));
create policy approvals_insert
on public.approvals
for insert
to authenticated
with check (public.is_org_member(organization_id));
create policy approvals_update_requester
on public.approvals
for update
to authenticated
using (public.is_org_member(organization_id) and (requested_from = auth.uid() or requested_from is null))
with check (public.is_org_member(organization_id));

drop policy if exists delegations_select on public.delegations;
drop policy if exists delegations_insert_authorized on public.delegations;
drop policy if exists delegations_update_authorized on public.delegations;
create policy delegations_select
on public.delegations
for select
to authenticated
using (public.is_org_member(organization_id));
create policy delegations_insert_authorized
on public.delegations
for insert
to authenticated
with check (public.is_org_member(organization_id) and assigned_by = auth.uid());
create policy delegations_update_authorized
on public.delegations
for update
to authenticated
using (
  public.is_org_member(organization_id)
  and (assigned_by = auth.uid() or assigned_to = auth.uid() or public.is_org_admin(organization_id))
)
with check (public.is_org_member(organization_id));

drop policy if exists followups_select on public.follow_ups;
drop policy if exists followups_insert_authorized on public.follow_ups;
drop policy if exists followups_update_authorized on public.follow_ups;
create policy followups_select
on public.follow_ups
for select
to authenticated
using (public.is_org_member(organization_id));
create policy followups_insert_authorized
on public.follow_ups
for insert
to authenticated
with check (public.is_org_member(organization_id));
create policy followups_update_authorized
on public.follow_ups
for update
to authenticated
using (public.is_org_member(organization_id))
with check (public.is_org_member(organization_id));

-- Workflow definitions remain visible when global (null org) or member-owned.
drop policy if exists workflow_definitions_select on public.workflow_definitions;
create policy workflow_definitions_select
on public.workflow_definitions
for select
to authenticated
using (organization_id is null or public.is_org_member(organization_id));

drop policy if exists "Users can view runtime status in their organization" on public.workflow_runtime_status;
create policy "Users can view runtime status in their organization"
on public.workflow_runtime_status
for select
to authenticated
using (public.is_org_member(organization_id));

-- Helper for storage object paths, where the organization id is encoded as text.
create or replace function public.is_org_member_text(p_organization_id text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_organization_id is null or p_organization_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return public.is_org_member(p_organization_id::uuid);
end;
$$;

revoke all on function public.is_org_member_text(text) from public;
grant execute on function public.is_org_member_text(text) to authenticated;

-- Documents and analyses preserve uploader/case/conversation scoping.
drop policy if exists documents_select on public.documents;
drop policy if exists documents_insert on public.documents;
create policy documents_select
on public.documents
for select
to authenticated
using (public.is_org_member(organization_id));
create policy documents_insert
on public.documents
for insert
to authenticated
with check (
  public.is_org_member(organization_id)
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

drop policy if exists document_analyses_select on public.document_analyses;
drop policy if exists document_analyses_insert on public.document_analyses;
drop policy if exists document_analyses_update on public.document_analyses;
drop policy if exists document_analyses_select_scoped on public.document_analyses;
drop policy if exists document_analyses_insert_scoped on public.document_analyses;
drop policy if exists document_analyses_update_scoped on public.document_analyses;
create policy document_analyses_select_scoped
on public.document_analyses
for select
to authenticated
using (
  public.is_org_member(organization_id)
  and (
    uploaded_by = auth.uid()
    or public.is_org_admin(organization_id)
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
create policy document_analyses_insert_scoped
on public.document_analyses
for insert
to authenticated
with check (
  public.is_org_member(organization_id)
  and uploaded_by = auth.uid()
  and (conversation_id is null or private.assistant_user_can_access_conversation(conversation_id))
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
create policy document_analyses_update_scoped
on public.document_analyses
for update
to authenticated
using (public.is_org_member(organization_id) and uploaded_by = auth.uid())
with check (
  public.is_org_member(organization_id)
  and uploaded_by = auth.uid()
  and (conversation_id is null or private.assistant_user_can_access_conversation(conversation_id))
);

-- Creations are private to creator, organization admins, or users with access
-- to the linked case.
drop policy if exists creations_select on public.creations;
drop policy if exists creations_select_scoped on public.creations;
create policy creations_select_scoped
on public.creations
for select
to authenticated
using (
  public.is_org_member(organization_id)
  and (
    created_by = auth.uid()
    or public.is_org_admin(organization_id)
    or private.assistant_user_can_access_case(case_id)
  )
);

-- Assistant runtime tables.
do $$
begin
  drop policy if exists "assistant requests visible to organization members" on public.assistant_requests;
exception when undefined_object then null;
end $$;
drop policy if exists assistant_requests_select_scoped on public.assistant_requests;
create policy assistant_requests_select_scoped
on public.assistant_requests
for select
to authenticated
using (
  public.is_org_member(organization_id)
  and private.assistant_user_can_access_conversation(conversation_id)
);

do $$
begin
  drop policy if exists "assistant orchestration plans visible to organization members" on public.assistant_orchestration_plans;
exception when undefined_object then null;
end $$;
drop policy if exists assistant_orchestration_plans_select_scoped on public.assistant_orchestration_plans;
create policy assistant_orchestration_plans_select_scoped
on public.assistant_orchestration_plans
for select
to authenticated
using (
  public.is_org_member(organization_id)
  and private.assistant_user_can_access_conversation(conversation_id)
);

do $$
begin
  drop policy if exists "assistant orchestration tasks visible to organization members" on public.assistant_orchestration_tasks;
exception when undefined_object then null;
end $$;
drop policy if exists assistant_orchestration_tasks_select_scoped on public.assistant_orchestration_tasks;
create policy assistant_orchestration_tasks_select_scoped
on public.assistant_orchestration_tasks
for select
to authenticated
using (
  public.is_org_member(organization_id)
  and private.assistant_user_can_access_conversation(conversation_id)
);

do $$
begin
  drop policy if exists "assistant progress visible to organization members" on public.assistant_request_progress;
exception when undefined_object then null;
end $$;
drop policy if exists assistant_request_progress_select_scoped on public.assistant_request_progress;
create policy assistant_request_progress_select_scoped
on public.assistant_request_progress
for select
to authenticated
using (
  public.is_org_member(organization_id)
  and private.assistant_user_can_access_conversation(conversation_id)
);

-- Workflow executions and events. Access beyond case ownership remains
-- user/request/admin scoped; organization membership is mandatory.
drop policy if exists workflow_executions_select on public.workflow_executions;
drop policy if exists workflow_executions_select_scoped on public.workflow_executions;
create policy workflow_executions_select_scoped
on public.workflow_executions
for select
to authenticated
using (
  organization_id is not null
  and public.is_org_member(organization_id)
  and (
    private.assistant_user_can_access_case(case_id)
    or (
      case_id is null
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
              and r.organization_id = workflow_executions.organization_id
          )
        )
        or (
          request_id is null
          and coalesce(
            input_data ->> 'conversation_id',
            input_data -> 'input_data' ->> 'conversation_id',
            input_data -> 'input_data' -> 'input_data' ->> 'conversation_id'
          ) is null
          and public.is_org_admin(organization_id)
          and workflow_code is distinct from 'PE08'
        )
      )
    )
  )
);

drop policy if exists workflow_events_select on public.workflow_events;
drop policy if exists workflow_events_select_scoped on public.workflow_events;
create policy workflow_events_select_scoped
on public.workflow_events
for select
to authenticated
using (
  public.is_org_member(organization_id)
  and (
    private.assistant_user_can_access_case(case_id)
    or private.assistant_user_can_access_execution(workflow_execution_id)
    or (case_id is null and workflow_execution_id is null and public.is_org_admin(organization_id))
  )
);

-- Notifications stay user scoped inside the organization.
drop policy if exists notifications_select on public.notifications;
drop policy if exists notifications_update on public.notifications;
create policy notifications_select
on public.notifications
for select
to authenticated
using (
  public.is_org_member(organization_id)
  and (user_id = auth.uid() or user_id is null)
);
create policy notifications_update
on public.notifications
for update
to authenticated
using (
  public.is_org_member(organization_id)
  and (user_id = auth.uid() or user_id is null)
)
with check (
  public.is_org_member(organization_id)
  and (user_id = auth.uid() or user_id is null)
);

-- Email/calendar operational tables.
do $$
begin
  drop policy if exists "email connections visible to organization members" on public.email_connections;
exception when undefined_object then null;
end $$;
create policy "email connections visible to organization members"
on public.email_connections
for select
to authenticated
using (public.is_org_member(organization_id));

do $$
begin
  drop policy if exists "email automation rules visible to organization members" on public.email_automation_rules;
exception when undefined_object then null;
end $$;
create policy "email automation rules visible to organization members"
on public.email_automation_rules
for select
to authenticated
using (public.is_org_member(organization_id));

do $$
begin
  drop policy if exists "email case links visible to organization members" on public.email_case_links;
exception when undefined_object then null;
end $$;
drop policy if exists email_case_links_dashboard_insert on public.email_case_links;
drop policy if exists email_case_links_dashboard_delete on public.email_case_links;
create policy "email case links visible to organization members"
on public.email_case_links
for select
to authenticated
using (public.is_org_member(organization_id));
create policy email_case_links_dashboard_insert
on public.email_case_links
for insert
to authenticated
with check (
  public.is_org_member(organization_id)
  and created_by = auth.uid()
  and exists (
    select 1
    from public.emails e
    join public.cases c on c.id = email_case_links.case_id
    where e.id = email_case_links.email_id
      and e.organization_id = email_case_links.organization_id
      and c.organization_id = email_case_links.organization_id
  )
);
create policy email_case_links_dashboard_delete
on public.email_case_links
for delete
to authenticated
using (
  public.is_org_member(organization_id)
  and created_by = auth.uid()
);

do $$
begin
  drop policy if exists "email case candidates visible to organization members" on public.email_case_candidates;
exception when undefined_object then null;
end $$;
create policy "email case candidates visible to organization members"
on public.email_case_candidates
for select
to authenticated
using (public.is_org_member(organization_id));

do $$
begin
  drop policy if exists "calendar connections visible to organization members" on public.calendar_connections;
exception when undefined_object then null;
end $$;
create policy "calendar connections visible to organization members"
on public.calendar_connections
for select
to authenticated
using (public.is_org_member(organization_id));

-- Calendar visibility keeps personal/department scoping, but department is
-- resolved from the membership for the row organization.
drop policy if exists "calendars visible by scope" on public.calendars;
create policy "calendars visible by scope"
on public.calendars
for select
to authenticated
using (
  exists (
    select 1
    from public.organization_members om
    where om.organization_id = calendars.organization_id
      and om.user_id = auth.uid()
      and om.is_active = true
      and (
        om.role in ('owner', 'admin')
        or (calendars.calendar_type = 'personal' and calendars.user_id = auth.uid())
        or (calendars.calendar_type = 'department' and calendars.department_id = om.department_id)
        or calendars.calendar_type not in ('personal', 'department')
      )
  )
);

drop policy if exists "calendar events visible by scope" on public.calendar_events;
drop policy if exists "calendar events visible to organization members" on public.calendar_events;
create policy "calendar events visible by scope"
on public.calendar_events
for select
to authenticated
using (
  exists (
    select 1
    from public.organization_members om
    join public.calendars c on c.id = calendar_events.calendar_id
    where om.organization_id = calendar_events.organization_id
      and om.user_id = auth.uid()
      and om.is_active = true
      and (
        om.role in ('owner', 'admin')
        or (c.calendar_type = 'personal' and c.user_id = auth.uid())
        or (c.calendar_type = 'department' and c.department_id = om.department_id)
        or c.calendar_type not in ('personal', 'department')
      )
  )
);

drop policy if exists "calendar projections visible by event" on public.calendar_event_projections;
create policy "calendar projections visible by event"
on public.calendar_event_projections
for select
to authenticated
using (
  exists (
    select 1
    from public.organization_members om
    join public.calendar_events e on e.id = calendar_event_projections.calendar_event_id
    join public.calendars c on c.id = e.calendar_id
    where om.organization_id = calendar_event_projections.organization_id
      and om.user_id = auth.uid()
      and om.is_active = true
      and (
        om.role in ('owner', 'admin')
        or (c.calendar_type = 'personal' and c.user_id = auth.uid())
        or (c.calendar_type = 'department' and c.department_id = om.department_id)
        or c.calendar_type not in ('personal', 'department')
      )
  )
);

-- Assistant memories resolve department access from the row organization.
drop policy if exists "own and department memories" on public.assistant_memories;
create policy "own and department memories"
on public.assistant_memories
for select
to authenticated
using (
  status = 'active'
  and exists (
    select 1
    from public.organization_members om
    where om.organization_id = assistant_memories.organization_id
      and om.user_id = auth.uid()
      and om.is_active = true
      and (
        assistant_memories.user_id = auth.uid()
        or (
          assistant_memories.scope = 'department'
          and assistant_memories.department_id = om.department_id
        )
      )
  )
);

-- Storage object policies: organization id is the first path segment.
drop policy if exists email_attachments_storage_select on storage.objects;
drop policy if exists email_attachments_storage_insert on storage.objects;
drop policy if exists email_attachments_storage_delete on storage.objects;
create policy email_attachments_storage_select
on storage.objects
for select
to authenticated
using (
  bucket_id = 'email-attachments'
  and public.is_org_member_text((storage.foldername(name))[1])
);
create policy email_attachments_storage_insert
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'email-attachments'
  and public.is_org_member_text((storage.foldername(name))[1])
);
create policy email_attachments_storage_delete
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'email-attachments'
  and public.is_org_member_text((storage.foldername(name))[1])
);

drop policy if exists case_documents_storage_select on storage.objects;
drop policy if exists case_documents_storage_insert on storage.objects;
drop policy if exists case_documents_storage_delete on storage.objects;
create policy case_documents_storage_select
on storage.objects
for select
to authenticated
using (
  bucket_id = 'case-documents'
  and public.is_org_member_text((storage.foldername(name))[1])
);
create policy case_documents_storage_insert
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'case-documents'
  and public.is_org_member_text((storage.foldername(name))[1])
);
create policy case_documents_storage_delete
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'case-documents'
  and public.is_org_member_text((storage.foldername(name))[1])
);

drop policy if exists document_analysis_storage_select on storage.objects;
drop policy if exists document_analysis_storage_insert on storage.objects;
drop policy if exists document_analysis_storage_delete on storage.objects;
drop policy if exists document_analysis_storage_select_scoped on storage.objects;
drop policy if exists document_analysis_storage_insert_scoped on storage.objects;
drop policy if exists document_analysis_storage_delete_scoped on storage.objects;
create policy document_analysis_storage_select_scoped
on storage.objects
for select
to authenticated
using (
  bucket_id = 'document-analysis-inputs'
  and public.is_org_member_text((storage.foldername(name))[1])
  and exists (
    select 1
    from public.document_analyses a
    where a.storage_path = storage.objects.name
      and public.is_org_member(a.organization_id)
      and (
        a.uploaded_by = auth.uid()
        or public.is_org_admin(a.organization_id)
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
create policy document_analysis_storage_insert_scoped
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'document-analysis-inputs'
  and public.is_org_member_text((storage.foldername(name))[1])
  and owner_id = auth.uid()::text
  and (
    (storage.foldername(name))[2] = 'pending'
    or exists (
      select 1
      from public.conversations c
      where c.id::text = (storage.foldername(name))[2]
        and c.conversation_type = 'assistant'
        and c.user_id = auth.uid()
        and public.is_org_member(c.organization_id)
    )
  )
);
create policy document_analysis_storage_delete_scoped
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'document-analysis-inputs'
  and public.is_org_member_text((storage.foldername(name))[1])
  and owner_id = auth.uid()::text
);

drop policy if exists creations_storage_select on storage.objects;
drop policy if exists creations_storage_insert on storage.objects;
drop policy if exists creations_storage_update on storage.objects;
drop policy if exists creations_storage_delete on storage.objects;
drop policy if exists creations_storage_select_scoped on storage.objects;
create policy creations_storage_select_scoped
on storage.objects
for select
to authenticated
using (
  bucket_id = 'creations'
  and public.is_org_member_text((storage.foldername(name))[1])
  and exists (
    select 1
    from public.creations c
    where c.storage_path = storage.objects.name
      and public.is_org_member(c.organization_id)
      and (
        c.created_by = auth.uid()
        or public.is_org_admin(c.organization_id)
        or private.assistant_user_can_access_case(c.case_id)
      )
  )
);

drop policy if exists email_send_attachments_insert on storage.objects;
drop policy if exists email_send_attachments_select on storage.objects;
drop policy if exists email_send_attachments_delete on storage.objects;
create policy email_send_attachments_insert
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'email-send-attachments'
  and public.is_org_member_text((storage.foldername(name))[1])
);
create policy email_send_attachments_select
on storage.objects
for select
to authenticated
using (
  bucket_id = 'email-send-attachments'
  and public.is_org_member_text((storage.foldername(name))[1])
);
create policy email_send_attachments_delete
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'email-send-attachments'
  and public.is_org_member_text((storage.foldername(name))[1])
);
