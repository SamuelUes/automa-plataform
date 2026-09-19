# Diseño — Calendario centralizado (Google Calendar / Outlook Calendar)

Fecha: 2026-09-19
Estado: Aprobado por el usuario

## Resumen

Integración de un calendario centralizado que permite **ver de forma unificada** los
eventos de Google Calendar y Outlook Calendar (Microsoft 365) y **agendar, editar y
cancelar** citas/reuniones desde la app y desde el asistente.

Decisiones tomadas con el usuario:

- Alcance: vista unificada + agendamiento (lectura y escritura).
- Credenciales OAuth: gestionadas en **n8n** como credenciales nativas
  (Google Calendar OAuth2 / Microsoft Outlook OAuth2). Supabase nunca almacena secretos.
- Conexiones: **por usuario** (cada usuario conecta sus propias cuentas).
- Sync entrante: **polling incremental vía n8n** (Schedule Trigger), no webhooks de provider.
- Agendamiento: acción **sensible** que requiere aprobación humana (igual que `send_email`).
- Un **solo workflow n8n** (`CAL01`) con tres secciones en grupos, no tres workflows.

## Arquitectura

```
Frontend (/calendar, /settings, asistente)
   │  functions.invoke("actions" | "calendar")          [JWT usuario]
   ▼
Edge Functions (Deno)
   ├─ actions         → valida autoridad/idempotencia → triggerWorkflow
   ├─ calendar        → API de lectura (eventos, conexiones) vía RLS
   └─ calendar-sync   → ingress autenticado por secreto (upsert eventos)
   │  POST {N8N_WEBHOOK_URL}/webhook/prologistica-cal01
   ▼
n8n — CAL01 · Calendar Central (un solo flujo)
   ├─ Trigger Webhook → Sección Commands    (schedule/update/cancel)
   │                  → Sección Connections (connect/disconnect/validate)
   └─ Trigger Schedule → Sección Sync       (polling incremental)
   │
   ├─ callback resultado comandos → Edge Function `webhooks` (existente)
   └─ batches de eventos           → Edge Function `calendar-sync` (nueva)
   ▼
Supabase Postgres: calendar_connections, calendar_events (+ tablas existentes)
```

## 1 · Base de datos

Migración nueva `calendar_integrations` en `supabase/migrations/`.

### Tabla `calendar_connections`

Una fila por usuario + provider + cuenta externa.

| Columna | Tipo | Notas |
|---|---|---|
| `id` | uuid pk | `gen_random_uuid()` |
| `organization_id` | uuid not null FK → organizations | cascade |
| `user_id` | uuid not null FK → users | propietario de la conexión |
| `provider` | text not null | check `('google','microsoft')` |
| `provider_account_email` | text | email de la cuenta conectada |
| `n8n_credential_id` | text | referencia opaca a la credencial n8n (no es secreto) |
| `n8n_credential_name` | text | nombre legible de la credencial |
| `calendars` | jsonb | calendarios disponibles/seleccionados `[{id,name,primary,selected}]` |
| `status` | text not null default `'pending'` | check `('pending','active','paused','error')` |
| `sync_cursor` | text | syncToken (Google) / deltaLink (Graph) |
| `last_synced_at` | timestamptz | |
| `last_error` | jsonb | último error de sync/conexión |
| `idempotency_key` | text not null | |
| `created_at` / `updated_at` | timestamptz | trigger `set_updated_at()` |

Constraints:

- `unique (organization_id, user_id, provider, provider_account_email)`
- `unique (organization_id, idempotency_key)`

### Tabla `calendar_events`

Espejo normalizado de eventos externos.

| Columna | Tipo | Notas |
|---|---|---|
| `id` | uuid pk | |
| `organization_id` | uuid not null FK | cascade |
| `connection_id` | uuid not null FK → calendar_connections | cascade |
| `external_event_id` | text not null | id del evento en el provider |
| `external_calendar_id` | text | calendario origen dentro de la cuenta |
| `title` | text | |
| `description` | text | |
| `location` | text | |
| `start_at` / `end_at` | timestamptz not null | |
| `all_day` | boolean default false | |
| `time_zone` | text | |
| `status` | text default `'confirmed'` | check `('confirmed','tentative','cancelled')` |
| `organizer` | jsonb | `{email,name}` |
| `attendees` | jsonb | `[{email,name,response_status}]` |
| `meeting_url` | text | enlace Meet/Teams |
| `recurrence` | text | RRULE si aplica |
| `case_id` | uuid nullable FK → cases | vínculo opcional |
| `created_by_action_id` | uuid nullable FK → actions | trazabilidad del agendamiento |
| `raw` | jsonb | payload original del provider |
| `external_updated_at` | timestamptz | `updated` del provider para reconciliar |
| `idempotency_key` | text not null | |
| `created_at` / `updated_at` | timestamptz | |

Constraints e índices:

- `unique (connection_id, external_event_id)` → upsert idempotente del sync.
- Índice `(organization_id, start_at)` para la vista de calendario.
- Índice `(organization_id, case_id)` para eventos vinculados a casos.

### RLS y realtime

Mismo patrón que `email_case_links` / `email_automation_rules`:

- `enable row level security` en ambas tablas.
- `authenticated` SELECT si `organization_id = public.current_user_organization_id()`
  (visibilidad org-wide, consistente con casos/emails del command center).
- `service_role` ALL `using (true) with check (true)` (escrituras solo desde functions).
- Trigger `set_updated_at` en ambas.
- `alter publication supabase_realtime add table public.calendar_events`
  (vista de calendario reactiva).

## 2 · Edge Functions

### `calendar` (nueva, lectura)

- Auth: `getAuthedClient(req)` — queries con el client del usuario (RLS aplica).
- `GET ?from&to&connection_id&case_id` →
  `{ events: [...], connections: [...] }` con join a `calendar_connections`
  (`provider`, `provider_account_email`, `status`).
- Patrón idéntico a las functions `cases` / `dashboard`.
- Rate limit con `check_rate_limit` igual que `actions`.

### `calendar-sync` (nueva, ingress desde n8n)

- Auth: misma doble validación que `webhooks` — header `x-n8n-webhook-secret` o
  `x-prologistica-secret` contra `N8N_WEBHOOK_SECRET` / `N8N_INGRESS_SECRET`.
- Payload de sync: `{ operation: "sync", connection_id, organization_id,
  events: [...], deleted_ids: [...], sync_cursor }`.
  - Upsert en `calendar_events` por `(connection_id, external_event_id)`.
  - `deleted_ids` → marca `status='cancelled'` (o borra la fila).
  - Actualiza `calendar_connections.sync_cursor`, `last_synced_at`, `last_error=null`.
- Payload de conexión: `{ operation: "connection", connection_id,
  organization_id, status, calendars, provider_account_email, last_error }`.
  - Activa/desactiva la conexión y persiste la lista de calendarios.
- Idempotencia: el upsert por clave externa es naturalmente idempotente;
  además `idempotency_key` por batch en `workflow_events` para suprimir reintentos.

### `actions` (extender)

- `targetWorkflowByAction`: `schedule_meeting`, `update_meeting`,
  `cancel_meeting`, `connect_calendar`, `disconnect_calendar` → `"CAL01"`.
- `sensitiveActions` += `schedule_meeting`, `update_meeting`, `cancel_meeting`
  (fluyen por la tubería de aprobación existente: `authority_decisions` →
  action `pending` → aprobación en `/approvals` → re-dispatch con `approval_id`).
- `connect_calendar` / `disconnect_calendar` no son sensibles.
- Validaciones nuevas en el handler:
  - `schedule_meeting` exige `input_data.connection_id`, `title`, `start_at`,
    `end_at`; verifica que la conexión existe, pertenece a la org y está `active`.
  - `update_meeting`/`cancel_meeting` exigen `input_data.event_id` (id interno)
    o `external_event_id` + `connection_id`.
  - `connect_calendar` exige `input_data.provider` + `input_data.n8n_credential_id`;
    crea la fila `calendar_connections` en `pending` antes de disparar CAL01.
- `_shared/validation.ts`: extender el enum `action_type` del `actionInputSchema`.

### `capabilities.ts` (extender)

- `calendar_scheduling`: `workflow_code: "CAL01"`, `mutates_data: true`,
  `requires_authority: true`, `requires_confirmation: true`,
  `retry_policy: "verify_before_retry"`, canales `["dashboard","whatsapp"]`.
- `calendar_query`: `workflow_code: null` (read-only, se responde consultando
  `calendar_events` directamente, igual que `direct_response` lee DB).
- `registeredWorkflowCodes` += `"CAL01"`.

## 3 · n8n — un solo workflow `CAL01 · Calendar Central · Supabase`

Un único flujo con **dos triggers** y secciones organizadas en grupos
(sticky notes) legibles en el canvas.

### Trigger A — Webhook `POST /webhook/prologistica-cal01`

Entrada única desde `actions`. Un Switch inicial por `action_type` enruta a:

- **Sección Commands** (`schedule_meeting` | `update_meeting` | `cancel_meeting`)
  1. Lookup de la conexión en Supabase por `input_data.connection_id` →
     obtiene `provider`, `n8n_credential_id`, `external_calendar_id`.
  2. Switch por provider → nodo **Google Calendar** o **Microsoft Outlook**
     (create/update/delete según operación), credencial seleccionada por
     expresión con `n8n_credential_id`.
  3. Callback a `webhooks` (workflow-bridge existente) con `output_data`:
     `external_event_id`, `meeting_url`, `html_link`, `status`.
- **Sección Connections** (`connect_calendar` | `disconnect_calendar`)
  1. `connect_calendar`: valida la credencial llamando al provider
     (list calendars) → POST `operation:"connection"` a `calendar-sync`
     con `status:"active"` + `calendars[]`.
  2. `disconnect_calendar`: POST `operation:"connection"` con
     `status:"paused"`. Los eventos quedan congelados.

### Trigger B — Schedule (cada 5–15 min)

- **Sección Sync**
  1. Lee `calendar_connections` con `status='active'` (Supabase REST con
     service key o endpoint dedicado).
  2. Por cada conexión (en paralelo acotado): fetch incremental usando
     `sync_cursor` (Google `events.list?syncToken` / Graph
     `calendarView/delta`), ventana por defecto ±60 días en el primer sync
     (full fetch si no hay cursor).
  3. POST batch a `calendar-sync` con `operation:"sync"`, eventos
     normalizados, `deleted_ids` y nuevo `sync_cursor`.
  4. Error por conexión (credencial revocada, `410 GONE` de syncToken):
     POST a `calendar-sync` marcando `status='error'` + `last_error`;
     `410` además resetea `sync_cursor` para resync completo en el
     siguiente ciclo. Continúa con el resto de conexiones.

Errores del flujo completo los captura **PE00** (error handler existente).

⚠️ **Punto de validación en implementación:** selección dinámica de credencial
por expresión (`n8n_credential_id`) en los nodos Google Calendar / Microsoft
Outlook. Si la versión de n8n no lo permite en el nodo nativo, fallback:
nodo **HTTP Request** con "predefined credential type"
(Google Calendar OAuth2 / Microsoft OAuth2), que sí acepta ID dinámico.

## 4 · Frontend (`src/app`)

- **`/calendar`** (nueva página en `(dashboard)`): vista semana/mes/agenda.
  Construida con Tailwind + grid propio (no hay librería de calendario en el
  proyecto; se evita una dependencia pesada). Datos vía
  `createClient().functions.invoke("calendar", ...)` + suscripción realtime
  a `calendar_events`.
- **Componentes nuevos** en `src/components/dashboard/`:
  `calendar-view.tsx`, `calendar-event-dialog.tsx` (crear/editar →
  `schedule_meeting`/`update_meeting`), `calendar-connections-panel.tsx`
  (sección en `/settings`: registrar conexión, ver estado de sync,
  desconectar), `calendar-event-list.tsx` (agenda lateral).
- `src/lib/actions.ts`: añadir `"schedule_meeting" | "update_meeting" |
  "cancel_meeting" | "connect_calendar" | "disconnect_calendar"` a
  `ActionType`.
- Crear/editar/cancelar desde la UI crea la acción → queda `pending` →
  se aprueba en `/approvals` (panel existente, sin cambios) → dispatch a CAL01.
- Badge de estado de conexión (`error` → CTA "reconectar").

## 5 · Asistente

- Capability `calendar_scheduling`: el asistente propone agendar →
  confirmación del usuario → acción `schedule_meeting` → aprobación.
- Capability `calendar_query`: responde "¿qué reuniones tengo mañana?"
  consultando `calendar_events` por rango (read-only, sin workflow).

## 6 · Errores e idempotencia

- Credencial revocada/expirada → conexión `status='error'` + `last_error`;
  UI muestra reconexión.
- `sync_cursor` inválido (Google `410 GONE`) → resync completo de esa conexión.
- Upsert por `(connection_id, external_event_id)` → sync idempotente.
- Callbacks duplicados los suprime `workflow_events` (patrón existente).
- Idempotency keys end-to-end como el resto de acciones
  (`{action}:{target}`, `:decision`, `:command`, `:completed`).
- Rate limit existente en `actions` cubre las nuevas acciones.

## 7 · Secretos y configuración

- **Sin secretos nuevos.** `calendar-sync` reusa `N8N_WEBHOOK_SECRET` /
  `N8N_INGRESS_SECRET`; el frontend usa el JWT del usuario.
- Onboarding de una conexión: el usuario autoriza la credencial OAuth en la
  UI de n8n (igual que Outlook en PE01) → en `/settings` registra
  provider + `n8n_credential_id` → `connect_calendar` → CAL01 valida y activa.

## 8 · Verificación

- `npm run lint`, `npm run typecheck`, `npm run build`.
- Extender `supabase/functions/_shared/validation.test.ts` con los nuevos
  `action_type`.
- Migración aplicada con `supabase db push` en proyecto autenticado;
  revisar advisors antes de producción.
- E2E manual: conectar cuenta Google + cuenta Outlook → verificar sync
  inicial → agendar reunión desde UI (pasa por aprobación) → verificar
  evento creado en el provider + reflejado en `/calendar` → cancelar.
- E2E asistente: "agenda reunión con X mañana 10h" → confirmación →
  aprobación → evento creado.

## Fuera de alcance (YAGNI)

- Webhooks de provider en tiempo real (Google watch / Graph subscriptions).
- OAuth self-service desde la app (alta sigue en UI de n8n).
- RSVP/responder invitaciones, disponibilidad/freebusy multi-cuenta,
  salas de recursos.
- Calendarios compartidos de organización (conexiones son por usuario).
