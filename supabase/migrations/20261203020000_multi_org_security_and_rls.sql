-- Membership-aware authorization primitives, organization provisioning and
-- tenant-scoped uniqueness. Existing business policies are migrated in a
-- later migration after frontend/server access is ready.

create or replace function public.is_org_member(p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.organization_members om
    where om.organization_id = p_organization_id
      and om.user_id = auth.uid()
      and om.is_active = true
  );
$$;

create or replace function public.org_member_role(p_organization_id uuid)
returns public.user_role
language sql
stable
security definer
set search_path = public
as $$
  select om.role
  from public.organization_members om
  where om.organization_id = p_organization_id
    and om.user_id = auth.uid()
    and om.is_active = true
  limit 1;
$$;

create or replace function public.is_org_admin(p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.organization_members om
    where om.organization_id = p_organization_id
      and om.user_id = auth.uid()
      and om.is_active = true
      and om.role in ('owner', 'admin')
  );
$$;

create or replace function public.is_org_owner(p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.organization_members om
    where om.organization_id = p_organization_id
      and om.user_id = auth.uid()
      and om.is_active = true
      and om.role = 'owner'
  );
$$;

revoke all on function public.is_org_member(uuid) from public;
revoke all on function public.org_member_role(uuid) from public;
revoke all on function public.is_org_admin(uuid) from public;
revoke all on function public.is_org_owner(uuid) from public;
grant execute on function public.is_org_member(uuid) to authenticated;
grant execute on function public.org_member_role(uuid) to authenticated;
grant execute on function public.is_org_admin(uuid) to authenticated;
grant execute on function public.is_org_owner(uuid) to authenticated;

-- Workflow catalog templates used to provision new organizations.
create table if not exists public.workflow_definition_templates (
  catalog_key text primary key,
  code text not null,
  name text not null,
  description text,
  n8n_workflow_id text,
  webhook_path text,
  manual_execution boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.workflow_definition_templates (
  catalog_key, code, name, description, n8n_workflow_id, webhook_path, manual_execution, is_active
) values
  ('CAL01', 'CAL01', 'CAL01 · Calendar Central · Supabase', 'Centraliza calendarios Google/Outlook por usuario; procesa comandos de agenda y sincronización incremental.', 'N4PMIrOqdgWSmjdC', 'prologistica-cal01', true, true),
  ('COMMAND01', 'COMMAND01', 'COMMAND01 · Assistant Command Executor', 'Valida y enruta comandos conversacionales a la Edge Function de comandos y reglas.', 'P98vLgibgCsZ8EHK', 'prologistica-command01', true, true),
  ('DOC_ANALYSIS01', 'DOC_ANALYSIS01', 'DOC_ANALYSIS01 · Document Analysis', 'Extrae texto de archivos y analiza con fallback; bloquea planes dependientes si el análisis no está disponible.', '5bTR1u3J3CMPxtiP', 'prologistica-doc-analysis01', true, true),
  ('CREATOR01', 'CREATOR01', 'CREATOR01 · Content Creator', 'Crea documentos y artefactos con contexto organizado; delega borradores de correo a PE03.', '4Z0FoaPgY8fo7SYo', 'prologistica-creator01', true, true),
  ('NOTIF01', 'NOTIF01', 'NOTIF01 · Avisos automáticos determinísticos', 'Detecta faltantes, correos urgentes sin respuesta y eventos próximos; deduplica avisos en Supabase.', 'kc4kHlRilihSItXG', 'prologistica-notif01', true, true),
  ('ORQ02', 'ORQ02', 'ORQ02 · Assistant Plan Dispatcher · Supabase', 'Valida planes del asistente y los entrega al backend para resolver acciones, confirmaciones e idempotencia.', 'y86pUlidQXgtISns', 'prologistica-orq02', false, true),
  ('ORQ01', 'ORQ01', 'ORQ01 · Orquestador de Flujos', 'Selecciona y despacha workflows operacionales permitidos.', '3IgU3nupZXXMdduF', 'prologistica-orq01', false, true),
  ('PE00', 'PE00', 'PE00 · Error Handler · Pulso', 'Centraliza errores de workflows y envía callbacks de fallo al backend.', 'lrb5WaELPE9dmkqR', null, false, true),
  ('PE01', 'PE01', 'PE01 · Email Analysis · Supabase', 'Analiza correo individual o por lotes y persiste resultados en Supabase.', '84hWG4KDG6fuZCKk', 'prologistica-pe01', true, true),
  ('PE02', 'PE02', 'PE02 · Case Analysis · Supabase', 'Analiza el contexto completo de un caso y persiste un plan de seguimiento.', 'gOUqRguj75JIM5Pg', 'prologistica-pe02', true, true),
  ('PE03', 'PE03', 'PE03 · Reply Orchestrator · Supabase', 'Prepara y persiste borradores de respuesta a partir del contexto de correo, caso y conversación.', 'FiN86kVzphFQeFP8', 'prologistica-pe03', true, true),
  ('PE05', 'PE05', 'PE05 · Sent Watcher · Supabase', 'Observa mensajes enviados y registra eventos de salida en Supabase.', '52haTE8AfCfhhzlp', 'prologistica-pe05', true, true),
  ('PE07', 'PE07', 'PE07 · Delivery · Supabase', 'Registra intentos de entrega y eventos de distribución.', 'cC76MFgF0omF0kuh', 'prologistica-pe07', true, true),
  ('PE08_LEGACY', 'PE08', 'PE08 · Assistant Commands · Supabase', 'Guarda respuestas y eventos del asistente legado.', 'BuFaP3nCOrFNV0Wt', 'prologistica-pe08', false, true),
  ('PE08_V5', 'PE08', 'PE08 v5 · Executive Assistant · Supabase', 'Asistente ejecutivo del dashboard con contexto por rol, memoria, planes y callbacks.', '8QREDDrvXIoGELU7', 'prologistica-pe08-assistant', false, true),
  ('PE10', 'PE10', 'PE10 · Delivery Receipt · Supabase', 'Actualiza recibos de entrega y reconcilia eventos en Supabase.', '117KXgEKcwrh1yrU', 'prologistica-pe10', true, true),
  ('PE13', 'PE13', 'PE13 · Case Conversation · Supabase', 'Asistente conversacional vinculado al caso actual, con acciones seguras y confirmaciones en el chat.', 'E4KbXSocetH7fxO8', 'prologistica-pe13', false, true),
  ('PE14', 'PE14', 'PE14 · Mailbox Intake · Supabase', 'Recorre conexiones activas de buzones y delega la lectura y persistencia de correo.', '3o9rqjFUlGrQgKHx', 'prologistica-pe14', true, true)
on conflict (catalog_key) do update set
  code = excluded.code,
  name = excluded.name,
  description = excluded.description,
  n8n_workflow_id = excluded.n8n_workflow_id,
  webhook_path = excluded.webhook_path,
  manual_execution = excluded.manual_execution,
  is_active = excluded.is_active,
  updated_at = now();

-- Transactional organization creation. Memberships and workflow provisioning
-- either succeed or roll back together.
create or replace function public.provision_organization(
  p_name text,
  p_slug text,
  p_timezone text default null,
  p_initial_department_name text default 'General'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_organization_id uuid;
  v_department_id uuid;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHORIZED';
  end if;

  if not exists (
    select 1
    from public.organization_members om
    where om.user_id = auth.uid()
      and om.role = 'owner'
      and om.is_active = true
  ) then
    raise exception 'OWNER_REQUIRED';
  end if;

  if p_name is null or length(trim(p_name)) < 2 or length(trim(p_name)) > 120 then
    raise exception 'INVALID_ORGANIZATION_NAME';
  end if;

  if p_slug is null or p_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' then
    raise exception 'INVALID_ORGANIZATION_SLUG';
  end if;

  if p_slug in (
    'api', 'auth', 'login', 'logout', 'privacy', 'terms', 'accept-invite',
    'forgot-password', 'reset-password', 'dashboard', 'cases', 'contacts',
    'emails', 'calendar', 'operations', 'automations', 'notification-center',
    'activity', 'settings', 'assistant', 'approvals', 'delegations', 'follow-ups'
  ) then
    raise exception 'RESERVED_ORGANIZATION_SLUG';
  end if;

  insert into public.organizations (name, slug, settings)
  values (
    trim(p_name),
    p_slug,
    case when p_timezone is null then '{}'::jsonb else jsonb_build_object('timezone', p_timezone) end
  )
  returning id into v_organization_id;

  insert into public.organization_members (
    organization_id,
    user_id,
    role,
    is_active
  )
  values (
    v_organization_id,
    auth.uid(),
    'owner',
    true
  );

  if p_initial_department_name is not null and length(trim(p_initial_department_name)) > 0 then
    insert into public.departments (organization_id, name)
    values (v_organization_id, trim(p_initial_department_name))
    returning id into v_department_id;
  end if;

  insert into public.workflow_definitions (
    organization_id,
    code,
    name,
    description,
    n8n_workflow_id,
    configuration,
    is_active
  )
  select
    v_organization_id,
    t.code,
    t.name,
    t.description,
    t.n8n_workflow_id,
    jsonb_build_object(
      'catalog_key', t.catalog_key,
      'webhook_path', t.webhook_path,
      'manual_execution', t.manual_execution
    ),
    t.is_active
  from public.workflow_definition_templates t
  where t.is_active = true
  on conflict (organization_id, (configuration ->> 'catalog_key')) do nothing;

  return v_organization_id;
end;
$$;

revoke all on function public.provision_organization(text, text, text, text) from public;
grant execute on function public.provision_organization(text, text, text, text) to authenticated;

-- Real tenant column on workflow executions; nullable during backfill and
-- enforcement rollout.
alter table public.workflow_executions
  add column if not exists organization_id uuid references public.organizations(id) on delete cascade;

with extracted as (
  select
    id,
    coalesce(
      nullif(input_data ->> 'organization_id', ''),
      nullif((input_data -> 'input_data') ->> 'organization_id', ''),
      nullif(((input_data -> 'input_data') -> 'input_data') ->> 'organization_id', '')
    ) as organization_text
  from public.workflow_executions
)
update public.workflow_executions we
set organization_id = extracted.organization_text::uuid
from extracted
where we.id = extracted.id
  and we.organization_id is null
  and extracted.organization_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

create index if not exists workflow_executions_organization_id_idx
  on public.workflow_executions (organization_id, started_at desc);

-- Scope idempotency and provider references per organization.
alter table public.actions drop constraint if exists actions_idempotency_key_key;
create unique index if not exists actions_org_idempotency_uidx
  on public.actions (organization_id, idempotency_key)
  where idempotency_key is not null;

alter table public.authority_decisions drop constraint if exists authority_decisions_idempotency_key_key;
create unique index if not exists authority_decisions_org_idempotency_uidx
  on public.authority_decisions (organization_id, idempotency_key)
  where idempotency_key is not null;

alter table public.commands drop constraint if exists commands_idempotency_key_key;
create unique index if not exists commands_org_idempotency_uidx
  on public.commands (organization_id, idempotency_key)
  where idempotency_key is not null;

drop index if exists public.workflow_executions_idempotency_key_idx;
create unique index if not exists workflow_executions_org_idempotency_uidx
  on public.workflow_executions (organization_id, idempotency_key)
  where idempotency_key is not null;

drop index if exists public.workflow_events_idempotency_key_idx;
create unique index if not exists workflow_events_org_idempotency_uidx
  on public.workflow_events (organization_id, idempotency_key)
  where idempotency_key is not null;

alter table public.external_references drop constraint if exists external_references_provider_external_id_key;
create unique index if not exists external_references_org_provider_external_uidx
  on public.external_references (organization_id, provider, external_id);

-- RLS for membership, invitation and template tables. Writes are performed by
-- trusted RPCs or service-role Edge Functions.
alter table public.organization_members enable row level security;

drop policy if exists organization_members_select_own on public.organization_members;
create policy organization_members_select_own
on public.organization_members
for select
to authenticated
using (user_id = auth.uid());

drop policy if exists organization_members_select_org_admins on public.organization_members;
create policy organization_members_select_org_admins
on public.organization_members
for select
to authenticated
using (public.is_org_admin(organization_id));

revoke insert, update, delete on public.organization_members from authenticated;
grant select on public.organization_members to authenticated;

alter table public.organization_invitations enable row level security;

drop policy if exists organization_invitations_select_admin on public.organization_invitations;
create policy organization_invitations_select_admin
on public.organization_invitations
for select
to authenticated
using (public.is_org_admin(organization_id));

drop policy if exists organization_invitations_select_invited_email on public.organization_invitations;
create policy organization_invitations_select_invited_email
on public.organization_invitations
for select
to authenticated
using (
  lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
);

revoke insert, update, delete on public.organization_invitations from authenticated;
grant select on public.organization_invitations to authenticated;

alter table public.workflow_definition_templates enable row level security;

drop policy if exists workflow_definition_templates_select_authenticated on public.workflow_definition_templates;
create policy workflow_definition_templates_select_authenticated
on public.workflow_definition_templates
for select
to authenticated
using (true);

revoke insert, update, delete on public.workflow_definition_templates from authenticated;
grant select on public.workflow_definition_templates to authenticated;
