alter table public.workflow_definitions
  add column if not exists configuration jsonb not null default '{}'::jsonb;

update public.workflow_definitions
set configuration = jsonb_set(
  configuration,
  '{catalog_key}',
  to_jsonb(code),
  true
)
where configuration ->> 'catalog_key' is null;

update public.workflow_definitions
set configuration = configuration || jsonb_build_object(
  'catalog_key', 'PE08_LEGACY',
  'webhook_path', 'prologistica-pe08'
)
where code = 'PE08'
  and n8n_workflow_id = 'BuFaP3nCOrFNV0Wt';

alter table public.workflow_definitions
  drop constraint if exists workflow_definitions_organization_id_code_key;

create unique index if not exists workflow_definitions_org_catalog_key_uidx
  on public.workflow_definitions (organization_id, (configuration ->> 'catalog_key'));

alter table public.workflow_runtime_status
  drop constraint if exists workflow_runtime_status_organization_id_workflow_code_key;

with catalog(code, catalog_key, name, description, n8n_workflow_id, webhook_path, manual_execution) as (
  values
    ('CAL01', 'CAL01', 'CAL01 · Calendar Central · Supabase', 'Centraliza calendarios Google/Outlook por usuario; procesa comandos de agenda y sincronización incremental.', 'N4PMIrOqdgWSmjdC', 'prologistica-cal01', true),
    ('COMMAND01', 'COMMAND01', 'COMMAND01 · Assistant Command Executor', 'Valida y enruta comandos conversacionales a la Edge Function de comandos y reglas.', 'P98vLgibgCsZ8EHK', 'prologistica-command01', true),
    ('DOC_ANALYSIS01', 'DOC_ANALYSIS01', 'DOC_ANALYSIS01 · Document Analysis', 'Extrae texto de archivos y analiza con fallback; bloquea planes dependientes si el análisis no está disponible.', '5bTR1u3J3CMPxtiP', 'prologistica-doc-analysis01', true),
    ('CREATOR01', 'CREATOR01', 'CREATOR01 · Content Creator', 'Crea documentos y artefactos con contexto organizado; delega borradores de correo a PE03.', '4Z0FoaPgY8fo7SYo', 'prologistica-creator01', true),
    ('NOTIF01', 'NOTIF01', 'NOTIF01 · Avisos automáticos determinísticos', 'Detecta faltantes, correos urgentes sin respuesta y eventos próximos; deduplica avisos en Supabase.', 'kc4kHlRilihSItXG', 'prologistica-notif01', true),
    ('ORQ02', 'ORQ02', 'ORQ02 · Assistant Plan Dispatcher · Supabase', 'Valida planes del asistente y los entrega al backend para resolver acciones, confirmaciones e idempotencia.', 'y86pUlidQXgtISns', 'prologistica-orq02', false),
    ('ORQ01', 'ORQ01', 'ORQ01 · Orquestador de Flujos', 'Selecciona y despacha workflows operacionales permitidos.', '3IgU3nupZXXMdduF', 'prologistica-orq01', false),
    ('PE00', 'PE00', 'PE00 · Error Handler · Pulso', 'Centraliza errores de workflows y envía callbacks de fallo al backend.', 'lrb5WaELPE9dmkqR', null, false),
    ('PE01', 'PE01', 'PE01 · Email Analysis · Supabase', 'Analiza correo individual o por lotes y persiste resultados en Supabase.', '84hWG4KDG6fuZCKk', 'prologistica-pe01', true),
    ('PE02', 'PE02', 'PE02 · Case Analysis · Supabase', 'Analiza el contexto completo de un caso y persiste un plan de seguimiento.', 'gOUqRguj75JIM5Pg', 'prologistica-pe02', true),
    ('PE03', 'PE03', 'PE03 · Reply Orchestrator · Supabase', 'Prepara y persiste borradores de respuesta a partir del contexto de correo, caso y conversación.', 'FiN86kVzphFQeFP8', 'prologistica-pe03', true),
    ('PE05', 'PE05', 'PE05 · Sent Watcher · Supabase', 'Observa mensajes enviados y registra eventos de salida en Supabase.', '52haTE8AfCfhhzlp', 'prologistica-pe05', true),
    ('PE07', 'PE07', 'PE07 · Delivery · Supabase', 'Registra intentos de entrega y eventos de distribución.', 'cC76MFgF0omF0kuh', 'prologistica-pe07', true),
    ('PE08', 'PE08_LEGACY', 'PE08 · Assistant Commands · Supabase', 'Guarda respuestas y eventos del asistente legado.', 'BuFaP3nCOrFNV0Wt', 'prologistica-pe08', false),
    ('PE08', 'PE08_V5', 'PE08 v5 · Executive Assistant · Supabase', 'Asistente ejecutivo del dashboard con contexto por rol, memoria, planes y callbacks.', '8QREDDrvXIoGELU7', 'prologistica-pe08-assistant', false),
    ('PE10', 'PE10', 'PE10 · Delivery Receipt · Supabase', 'Actualiza recibos de entrega y reconcilia eventos en Supabase.', '117KXgEKcwrh1yrU', 'prologistica-pe10', true),
    ('PE13', 'PE13', 'PE13 · Case Conversation · Supabase', 'Asistente conversacional vinculado al caso actual, con acciones seguras y confirmaciones en el chat.', 'E4KbXSocetH7fxO8', 'prologistica-pe13', false),
    ('PE14', 'PE14', 'PE14 · Mailbox Intake · Supabase', 'Recorre conexiones activas de buzones y delega la lectura y persistencia de correo.', '3o9rqjFUlGrQgKHx', 'prologistica-pe14', true)
), active_ids as (
  select n8n_workflow_id from catalog
)
update public.workflow_definitions
set is_active = false
where organization_id is not null
  and (n8n_workflow_id is null or n8n_workflow_id not in (select n8n_workflow_id from active_ids));

with catalog(code, catalog_key, name, description, n8n_workflow_id, webhook_path, manual_execution) as (
  values
    ('CAL01', 'CAL01', 'CAL01 · Calendar Central · Supabase', 'Centraliza calendarios Google/Outlook por usuario; procesa comandos de agenda y sincronización incremental.', 'N4PMIrOqdgWSmjdC', 'prologistica-cal01', true),
    ('COMMAND01', 'COMMAND01', 'COMMAND01 · Assistant Command Executor', 'Valida y enruta comandos conversacionales a la Edge Function de comandos y reglas.', 'P98vLgibgCsZ8EHK', 'prologistica-command01', true),
    ('DOC_ANALYSIS01', 'DOC_ANALYSIS01', 'DOC_ANALYSIS01 · Document Analysis', 'Extrae texto de archivos y analiza con fallback; bloquea planes dependientes si el análisis no está disponible.', '5bTR1u3J3CMPxtiP', 'prologistica-doc-analysis01', true),
    ('CREATOR01', 'CREATOR01', 'CREATOR01 · Content Creator', 'Crea documentos y artefactos con contexto organizado; delega borradores de correo a PE03.', '4Z0FoaPgY8fo7SYo', 'prologistica-creator01', true),
    ('NOTIF01', 'NOTIF01', 'NOTIF01 · Avisos automáticos determinísticos', 'Detecta faltantes, correos urgentes sin respuesta y eventos próximos; deduplica avisos en Supabase.', 'kc4kHlRilihSItXG', 'prologistica-notif01', true),
    ('ORQ02', 'ORQ02', 'ORQ02 · Assistant Plan Dispatcher · Supabase', 'Valida planes del asistente y los entrega al backend para resolver acciones, confirmaciones e idempotencia.', 'y86pUlidQXgtISns', 'prologistica-orq02', false),
    ('ORQ01', 'ORQ01', 'ORQ01 · Orquestador de Flujos', 'Selecciona y despacha workflows operacionales permitidos.', '3IgU3nupZXXMdduF', 'prologistica-orq01', false),
    ('PE00', 'PE00', 'PE00 · Error Handler · Pulso', 'Centraliza errores de workflows y envía callbacks de fallo al backend.', 'lrb5WaELPE9dmkqR', null, false),
    ('PE01', 'PE01', 'PE01 · Email Analysis · Supabase', 'Analiza correo individual o por lotes y persiste resultados en Supabase.', '84hWG4KDG6fuZCKk', 'prologistica-pe01', true),
    ('PE02', 'PE02', 'PE02 · Case Analysis · Supabase', 'Analiza el contexto completo de un caso y persiste un plan de seguimiento.', 'gOUqRguj75JIM5Pg', 'prologistica-pe02', true),
    ('PE03', 'PE03', 'PE03 · Reply Orchestrator · Supabase', 'Prepara y persiste borradores de respuesta a partir del contexto de correo, caso y conversación.', 'FiN86kVzphFQeFP8', 'prologistica-pe03', true),
    ('PE05', 'PE05', 'PE05 · Sent Watcher · Supabase', 'Observa mensajes enviados y registra eventos de salida en Supabase.', '52haTE8AfCfhhzlp', 'prologistica-pe05', true),
    ('PE07', 'PE07', 'PE07 · Delivery · Supabase', 'Registra intentos de entrega y eventos de distribución.', 'cC76MFgF0omF0kuh', 'prologistica-pe07', true),
    ('PE08', 'PE08_LEGACY', 'PE08 · Assistant Commands · Supabase', 'Guarda respuestas y eventos del asistente legado.', 'BuFaP3nCOrFNV0Wt', 'prologistica-pe08', false),
    ('PE08', 'PE08_V5', 'PE08 v5 · Executive Assistant · Supabase', 'Asistente ejecutivo del dashboard con contexto por rol, memoria, planes y callbacks.', '8QREDDrvXIoGELU7', 'prologistica-pe08-assistant', false),
    ('PE10', 'PE10', 'PE10 · Delivery Receipt · Supabase', 'Actualiza recibos de entrega y reconcilia eventos en Supabase.', '117KXgEKcwrh1yrU', 'prologistica-pe10', true),
    ('PE13', 'PE13', 'PE13 · Case Conversation · Supabase', 'Asistente conversacional vinculado al caso actual, con acciones seguras y confirmaciones en el chat.', 'E4KbXSocetH7fxO8', 'prologistica-pe13', false),
    ('PE14', 'PE14', 'PE14 · Mailbox Intake · Supabase', 'Recorre conexiones activas de buzones y delega la lectura y persistencia de correo.', '3o9rqjFUlGrQgKHx', 'prologistica-pe14', true)
)
insert into public.workflow_definitions (
  organization_id, code, name, description, n8n_workflow_id, configuration, is_active
)
select
  organizations.id,
  catalog.code,
  catalog.name,
  catalog.description,
  catalog.n8n_workflow_id,
  jsonb_build_object(
    'catalog_key', catalog.catalog_key,
    'webhook_path', catalog.webhook_path,
    'manual_execution', catalog.manual_execution
  ),
  true
from public.organizations organizations
cross join catalog
on conflict (organization_id, (configuration ->> 'catalog_key'))
do update set
  code = excluded.code,
  name = excluded.name,
  description = excluded.description,
  n8n_workflow_id = excluded.n8n_workflow_id,
  configuration = public.workflow_definitions.configuration || excluded.configuration,
  is_active = true,
  updated_at = now();

create or replace function public.get_workflow_dashboard_stats(
    p_organization_id uuid,
    p_days integer default 30
)
returns table (
    workflow_id uuid,
    executions bigint,
    errors bigint,
    avg_duration_ms numeric,
    last_run timestamptz,
    last_status text,
    events bigint
)
language sql
stable
security invoker
set search_path = public
as $$
    with scoped_definitions as (
        select id, code
        from public.workflow_definitions
        where organization_id = p_organization_id and is_active = true
    ),
    scoped_executions as (
        select
            e.id as execution_id,
            coalesce(e.workflow_id, legacy_definition.id) as workflow_id,
            e.status::text as status,
            e.started_at,
            e.finished_at
        from public.workflow_executions e
        left join scoped_definitions matched_definition on matched_definition.id = e.workflow_id
        left join lateral (
            select d.id
            from scoped_definitions d
            where e.workflow_id is null
              and d.code = e.workflow_code
              and (select count(*) from scoped_definitions d2 where d2.code = e.workflow_code) = 1
            limit 1
        ) legacy_definition on true
        where e.started_at >= now() - make_interval(days => greatest(p_days, 1))
          and (matched_definition.id is not null or legacy_definition.id is not null)
    ),
    execution_stats as (
        select
            workflow_id,
            count(*)::bigint as executions,
            count(*) filter (where status in ('failed', 'cancelled'))::bigint as errors,
            round(avg(extract(epoch from (finished_at - started_at)) * 1000) filter (where finished_at is not null), 2) as avg_duration_ms,
            max(started_at) as last_run
        from scoped_executions
        group by workflow_id
    ),
    latest_execution as (
        select distinct on (workflow_id)
            workflow_id,
            status as last_status
        from scoped_executions
        order by workflow_id, started_at desc
    ),
    event_stats as (
        select
            e.workflow_execution_id,
            count(*)::bigint as events
        from public.workflow_events e
        where e.organization_id = p_organization_id
          and e.created_at >= now() - make_interval(days => greatest(p_days, 1))
        group by e.workflow_execution_id
    ),
    workflow_event_totals as (
        select
            x.workflow_id,
            coalesce(sum(es.events), 0)::bigint as events
        from scoped_executions x
        left join event_stats es on es.workflow_execution_id = x.execution_id
        group by x.workflow_id
    )
    select
        d.id as workflow_id,
        coalesce(s.executions, 0)::bigint,
        coalesce(s.errors, 0)::bigint,
        s.avg_duration_ms,
        s.last_run,
        l.last_status,
        coalesce(et.events, 0)::bigint
    from scoped_definitions d
    left join execution_stats s on s.workflow_id = d.id
    left join latest_execution l on l.workflow_id = d.id
    left join workflow_event_totals et on et.workflow_id = d.id;
$$;

revoke all on function public.get_workflow_dashboard_stats(uuid, integer) from public;
grant execute on function public.get_workflow_dashboard_stats(uuid, integer) to authenticated;
