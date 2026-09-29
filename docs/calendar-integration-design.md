# Diseño — Calendario centralizado (Google Calendar / Outlook Calendar)

Fecha: 2026-09-19
Estado: Aprobado por el usuario

## Resumen

Integración de un calendario centralizado que permite **ver de forma unificada** los
eventos de Google Calendar y Outlook Calendar (Microsoft 365) y **agendar, editar y
cancelar** citas/reuniones desde la app y desde el asistente.

Decisiones tomadas con el usuario:

- Alcance: vista unificada + agendamiento (lectura y escritura).
- Credenciales OAuth: **en la base de datos, cifradas**. Los tokens
  (`access_token` / `refresh_token`) se guardan en `calendar_connections`
  cifrados con AES-256-GCM; la clave vive solo en el entorno de las Edge
  Functions. Motivo: cada usuario enlaza su propio calendario con OAuth
  self-service, y n8n **no puede seleccionar credenciales nativas
  dinámicamente por ejecución** (limitación confirmada de la plataforma).
- Conexiones: cuentas **personales por usuario** y una única cuenta
  **departamental por departamento**. Owner/admin conectan la cuenta
  departamental desde `/settings`; los usuarios conectan sus cuentas personales.
- Calendario de negocio: existe un calendario lógico interno independiente de OAuth.
  Un evento canónico puede proyectarse a la cuenta del departamento y a la cuenta
  personal del usuario asignado.
- Seguimientos: al posponer un caso se persiste `follow_ups` + evento interno y
  se proyecta mediante CAL01 a la cuenta departamental y a `assigned_to` (fallback:
  ejecutor). La aprobación permanece inline en la página que inició la acción.
- n8n nunca ve `refresh_token` ni los secretos de cliente OAuth: pide un
  `access_token` de corta duración a `calendar-sync` (que descifra y refresca
  si hace falta) y llama a las APIs de Google/Microsoft con
  `Authorization: Bearer` en header.
- Sync entrante: **polling incremental vía n8n** (Schedule Trigger), no webhooks de provider.
- Agendamiento: acción **sensible** que requiere aprobación humana (igual que `send_email`).
- Un **solo workflow n8n** (`CAL01`) con secciones en grupos, no varios workflows.

## Arquitectura

```
Frontend (/calendar, /settings, asistente)
   │  functions.invoke("actions" | "calendar")          [JWT usuario]
   │  "Conectar Google/Microsoft" → authorize_url → consent screen
   ▼
Edge Functions (Deno)
   ├─ actions         → valida autoridad/idempotencia → triggerWorkflow
   │                    connect_calendar devuelve authorize_url (síncrono)
   ├─ calendar        → API de lectura (eventos, conexiones) vía RLS
   ├─ calendar-oauth  → callback público OAuth: state firmado → exchange code
   │                    → cifra tokens → upsert calendar_connections → redirect
   └─ calendar-sync   → ingress autenticado por secreto (upsert eventos,
                        operation "token" descifra/refresca access_token)
   │  POST {N8N_WEBHOOK_URL}/webhook/prologistica-cal01
   ▼
n8n — CAL01 · Calendar Central (un solo flujo)
   ├─ Trigger Webhook → Sección Commands (schedule/update/cancel)
   └─ Trigger Schedule → Sección Sync   (polling incremental)
   │  cada llamada a provider: GET token → HTTP Authorization: Bearer
   │
   ├─ callback resultado comandos → Edge Function `webhooks` (existente)
   └─ batches de eventos           → Edge Function `calendar-sync` (nueva)
   ▼
Supabase Postgres: calendar_connections (tokens cifrados), calendar_events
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
| `provider_account_id` | text | `sub` de Google / `id` de Microsoft (identidad estable) |
| `access_token_encrypted` | text | AES-256-GCM `v1.<iv_b64>.<ct_b64>` |
| `refresh_token_encrypted` | text | AES-256-GCM, solo lo descifra la Edge Function |
| `token_expires_at` | timestamptz | expiración del access_token |
| `oauth_scope` | text | scopes concedidos por el usuario |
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
  events: [...], deleted_ids: [...], sync_cursor, reset_cursor? }`.
  - Upsert en `calendar_events` por `(connection_id, external_event_id)`.
  - `deleted_ids` → marca `status='cancelled'`.
  - `reset_cursor: true` → `sync_cursor=null` (resync completo en el
    siguiente ciclo, p. ej. tras un `410 GONE` de Google).
  - Actualiza `calendar_connections.sync_cursor`, `last_synced_at`, `last_error=null`.
- Payload de token: `{ operation: "token", connection_id, organization_id }`.
  - Carga la conexión, descifra `access_token_encrypted`; si
    `token_expires_at` < now+60s, refresca con `refresh_token` contra el
    endpoint OAuth del provider (client_secret en env de la función),
    recifra y persiste.
  - Devuelve `{ access_token, provider, expires_at }` — el único secreto que
    cruza a n8n es el token de corta duración (~1h), por TLS y autenticado.
  - `invalid_grant` → marca `status='error'` + `last_error` (reconexión).
- Payload de conexión: `{ operation: "connection", connection_id,
  organization_id, status, calendars?, provider_account_email?, last_error? }`.
  - Actualiza estado/errores de la conexión (lo usa el sync para marcar fallos).
- Idempotencia: el upsert por clave externa es naturalmente idempotente;
  además `idempotency_key` por batch en `workflow_events` para suprimir reintentos.

### `calendar-oauth` (nueva, callback OAuth público)

- `GET /calendar-oauth/callback?code&state` — endpoint público (igual que
  `webhooks`, validación interna en vez de JWT):
  1. Verifica `state` firmado (HMAC-SHA256 `{user_id, org_id, provider, nonce,
     exp}` con `OAUTH_STATE_SECRET`; exp 10 min) — anti-CSRF/account-swap.
  2. Intercambia `code` por tokens en el provider (authorization_code flow con
     `client_secret`; PKCE no requerido al ser cliente confidencial).
  3. Obtiene identidad de cuenta (Google `userinfo` → `email`/`sub`;
     Microsoft `GET /me` → `userPrincipalName`/`id`) y la lista de calendarios.
  4. Guard: si otra conexión `active` de la misma org ya usa esa cuenta
     (provider + account email/id) → redirect con error "ya conectada"
     (evita eventos duplicados con cuentas compartidas).
  5. Cifra tokens (AES-256-GCM) y hace upsert de `calendar_connections`
     (org+user+provider+account) → `status='active'`, `calendars`, `oauth_scope`,
     `token_expires_at`, `provider_account_id`.
  6. Redirect 302 a `${FRONTEND_ORIGIN}/settings?calendar=connected&provider=…`
     o `?calendar_error=<code>`.

### `actions` (extender)

- `targetWorkflowByAction`: `schedule_meeting`, `update_meeting`,
  `cancel_meeting` → `"CAL01"` (connect/disconnect no pasan por n8n).
- `sensitiveActions` += `schedule_meeting`, `update_meeting`, `cancel_meeting`
  (fluyen por la tubería de aprobación existente: `authority_decisions` →
  action `pending` → aprobación en `/approvals` → re-dispatch con `approval_id`).
- `connect_calendar` / `disconnect_calendar` no son sensibles y se resuelven
  **síncronos** (patrón `domainOutput`, igual que `schedule_follow_up`):
  - `connect_calendar`: exige `provider` ∈ {google,microsoft}; construye la
    `authorize_url` del provider (client_id en env) + `state` firmado →
    `domainOutput.authorize_url` → el frontend redirige al consent screen.
    No crea fila `pending` (la crea el callback con los tokens).
  - `disconnect_calendar`: exige `connection_id` perteneciente a la org;
    best-effort revoca el grant en el provider (`revoke` endpoint), limpia
    columnas de token y marca `status='paused'` + `sync_cursor=null`.
- Validaciones nuevas en el handler:
  - `schedule_meeting` exige `input_data.connection_id`, `title`, `start_at`,
    `end_at`; verifica que la conexión existe, pertenece a la org y está `active`.
  - `update_meeting`/`cancel_meeting` exigen `input_data.event_id` (id interno)
    → lookup `calendar_events` para enriquecer `input_data` con
    `connection_id`/`external_event_id`.
- `_shared/validation.ts`: extender el enum `action_type` del `actionInputSchema`.
- `_shared/calendarCrypto.ts` (nuevo): AES-256-GCM encrypt/decrypt con
  `CALENDAR_TOKEN_KEY` (hex de 64 chars → 32 bytes); formato
  `v1.<iv_b64>.<ct_b64>`.
- `_shared/calendarOAuth.ts` (nuevo): config por provider (authorize URL,
  scopes, token endpoint, userinfo endpoint), `buildAuthorizeUrl`,
  `signState`/`verifyState` (HMAC), `exchangeCode`, `refreshAccessToken`,
  `fetchAccountIdentity`, `revokeGrant`.

### `capabilities.ts` (extender)

- `calendar_scheduling`: `workflow_code: "CAL01"`, `mutates_data: true`,
  `requires_authority: true`, `requires_confirmation: true`,
  `retry_policy: "verify_before_retry"`, canales `["dashboard","whatsapp"]`.
- `calendar_query`: `workflow_code: null` (read-only, se responde consultando
  `calendar_events` directamente, igual que `direct_response` lee DB).
- `registeredWorkflowCodes` += `"CAL01"`.

## 3 · n8n — un solo workflow `CAL01 · Calendar Central · Supabase`

Un único flujo con **dos triggers** y dos secciones en grupos legibles en el
canvas (Commands, Sync). La sección Connections del diseño original desaparece:
connect/disconnect se resuelven en la app (OAuth + revoke) sin pasar por n8n.

### Convenciones de nodos (obligatorias, iguales que PE01–PE13)

- **Auth siempre por header, nunca por body ni query.** El webhook de entrada
  usa `authentication: "headerAuth"` con la credencial n8n
  `httpHeaderAuth` ("Header Auth account"), igual que PE01. Los HTTP Request
  hacia Edge Functions usan `authentication: "genericCredentialType"` +
  `genericAuthType: "httpHeaderAuth"` con esa misma credencial — el secreto
  viaja solo en el header (`x-prologistica-secret`), el body lleva solo datos.
- **Llamadas a providers con `Authorization: Bearer` en header.** Nodo HTTP
  Request con `authentication: "none"` + header `Authorization:
  Bearer {{ $json.access_token }}` — el token llega en el item desde
  `calendar-sync` (`operation:"token"`). **No hay credenciales n8n de
  provider** (Google/Microsoft OAuth no se configuran en n8n), lo que habilita
  multi-usuario real: cada ejecución usa el token de su conexión.
- **Sin variables de entorno en nodos.** Nada de `$env.*` en expresiones;
  los secretos viven en credenciales n8n (Header Auth, Supabase account) o en
  el env de las Edge Functions (OAuth clients, clave de cifrado).
- **Lecturas de Supabase con el nodo nativo `n8n-nodes-base.supabase`**
  (credencial "Supabase account"), filtros por columnas explícitas; las
  escrituras de dominio pasan por `calendar-sync` (no inserts directos).
- Callbacks con `retryOnFail: true, maxTries: 2` y
  `onError: "continueRegularOutput"` (patrón del callback de PE01). Nodos de
  provider con `onError: "continueRegularOutput"` para que el Code node
  convierta el fallo en callback `status:"error"` en vez de abortar el flujo.
- Settings del workflow: `errorWorkflow` → PE00 (`lrb5WaELPE9dmkqR`),
  `timezone: "UTC"`.

### Trigger A — Webhook `POST /webhook/prologistica-cal01`

Entrada única desde `actions`.

- **Sección Commands** (`schedule_meeting` | `update_meeting` | `cancel_meeting`)
  1. `Code · Parse input`: aplana `body.input_data` (connection_id,
     title, start_at, end_at, attendees, event_id…).
  2. `Supabase · Get connection`: `getAll` con filtro
     `id = input_data.connection_id` → `provider`, `provider_account_email`,
     `calendars` (calendar seleccionado, default `primary`).
  3. `HTTP · Get access token` → `calendar-sync` `{operation:"token"}`.
  4. `Switch · Provider` → `Switch · Operation` por provider:
     - Google: `POST|PATCH|DELETE https://www.googleapis.com/calendar/v3/
       calendars/{calId}/events[/{eventId}]` (insert/patch/delete;
       `conferenceData.createRequest` si `online_meeting`).
     - Microsoft: `POST|PATCH|DELETE https://graph.microsoft.com/v1.0/me/
       calendars/{calId}/events[/{eventId}]` (`isOnlineMeeting` → Teams).
  5. `Code · Build output` → callback a `workflow-bridge` con `output_data`:
     `external_event_id`, `meeting_url`, `html_link`, `status` (+ error si aplica).
  6. `Respond to Webhook` `{accepted:true}`.

### Trigger B — Schedule (cada 10 min)

- **Sección Sync**
  1. `Supabase · Active connections`: `getAll` filtro `status='active'`.
  2. `Split in Batches (1)`: por conexión → `HTTP · Get access token`
     → `Switch · Provider`:
     - Google `events.list`: primera vez ventana ±60d con
       `singleEvents&showDeleted`; después `syncToken` del `sync_cursor`;
       paginación `nextPageToken` (paginación nativa del HTTP node).
     - Microsoft `calendarView/delta`: primera vez ventana -90d/+180d;
       después `deltaLink` completo guardado en `sync_cursor`; paginación
       `@odata.nextLink` (`responseContainsNextURL`).
  3. `Code · Normalize events` → payload `{events[], deleted_ids[],
     sync_cursor}` (Google `status:'cancelled'` → deleted; MS `@removed` →
     deleted_ids; `410` → `reset_cursor:true`).
  4. `HTTP · Post batch` → `calendar-sync` `operation:"sync"` con
     `idempotency_key` por batch.
  5. Error por conexión (token revocado, 410): el Code node produce
     `operation:"connection"` `status:'error'` + `last_error` y el loop sigue
     con la siguiente conexión.

Errores del flujo completo los captura **PE00** (error handler existente).

## 4 · Frontend (`src/app`)

- **`/calendar`** (nueva página en `(dashboard)`): vista semana/mes/agenda.
  Construida con Tailwind + grid propio (no hay librería de calendario en el
  proyecto; se evita una dependencia pesada). Datos vía
  `createClient().functions.invoke("calendar", ...)` + suscripción realtime
  a `calendar_events`.
- **Componentes nuevos** en `src/components/dashboard/`:
  `calendar-view.tsx`, `calendar-event-dialog.tsx` (crear/editar →
  `schedule_meeting`/`update_meeting`), `calendar-connections-panel.tsx`
  (sección en `/settings`: botones "Conectar Google" / "Conectar Outlook"
  → `connect_calendar` → redirect a `authorize_url` del provider; lista de
  conexiones con estado de sync y botón desconectar).
- `src/lib/actions.ts`: añadir `"schedule_meeting" | "update_meeting" |
  "cancel_meeting" | "connect_calendar" | "disconnect_calendar"` a
  `ActionType`.
- `/settings` lee `?calendar=connected|calendar_error` tras el redirect
  del callback OAuth → toast de resultado.
- Crear/editar/cancelar desde la UI crea la acción → queda `pending` →
  se aprueba en `/approvals` (panel existente, sin cambios) → dispatch a CAL01.
- Badge de estado de conexión (`error` → CTA "reconectar" que repite el
  flujo OAuth).

## 5 · Asistente

- Capability `calendar_scheduling`: el asistente propone agendar →
  confirmación del usuario → acción `schedule_meeting` → aprobación.
- Capability `calendar_query`: responde "¿qué reuniones tengo mañana?"
  consultando `calendar_events` por rango (read-only, sin workflow).

## 6 · Errores e idempotencia

- Grant revocado / `invalid_grant` al refrescar → conexión `status='error'`
  + `last_error`; UI muestra reconexión (repite el flujo OAuth).
- `access_token` expirado → `calendar-sync` `operation:"token"` lo refresca
  transparentemente antes de devolverlo.
- `sync_cursor` inválido (Google `410 GONE`) → `reset_cursor` y resync
  completo de esa conexión en el siguiente ciclo.
- Estado OAuth: `state` firmado HMAC + expiración 10 min → callbacks
  rechazados si no verifican (`invalid_state`) — anti-CSRF.
- Cuenta ya conectada por otro usuario de la org → redirect
  `calendar_error=account_in_use` (sin duplicar eventos).
- Upsert por `(connection_id, external_event_id)` → sync idempotente.
- Callbacks duplicados los suprime `workflow_events` (patrón existente).
- Idempotency keys end-to-end como el resto de acciones
  (`{action}:{target}`, `:decision`, `:command`, `:completed`).
- Rate limit existente en `actions` cubre las nuevas acciones.

## 7 · Secretos y configuración

Secretos nuevos, **todos en el entorno de las Edge Functions** (nunca en
frontend ni en n8n):

- `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`
- `MICROSOFT_OAUTH_CLIENT_ID`, `MICROSOFT_OAUTH_CLIENT_SECRET`
- `CALENDAR_TOKEN_KEY` — hex de 64 chars (32 bytes AES-256-GCM)
- `OAUTH_STATE_SECRET` — firma HMAC del `state` OAuth
- Reuso: `N8N_WEBHOOK_SECRET`/`N8N_INGRESS_SECRET` (auth n8n→functions),
  `SUPABASE_URL` (de él se deriva el redirect_uri del callback),
  `FRONTEND_ORIGIN` (redirect final).

Infra previa requerida (una vez, la hace el admin):

- **Google Cloud Console**: OAuth consent screen + Web client ID con
  redirect URI `https://<project>.supabase.co/functions/v1/calendar-oauth/callback`.
  Scopes: `openid email` + `calendar.events` + `calendar.calendarlist.readonly`;
  `access_type=offline` para refresh_token.
- **Microsoft Entra**: app registration con redirect URI igual, permisos
  delegados `offline_access User.Read Calendars.ReadWrite`.
- Onboarding: usuario → `/settings` → "Conectar" → consent screen →
  callback → conexión `active` con calendarios listados.
- El `access_token` aparece en los datos de ejecución de n8n (items en
  tránsito por nodos). Es de corta duración (~1h) y n8n es infra propia;
  se documenta como riesgo aceptado — el `refresh_token` jamás sale de
  Supabase.

## 8 · Verificación

- `npm run lint`, `npm run typecheck`, `npm run build`.
- Extender `supabase/functions/_shared/validation.test.ts` con los nuevos
  `action_type`.
- Migración aplicada con `supabase db push` en proyecto autenticado;
  revisar advisors antes de producción.
- E2E manual: crear apps OAuth (Google + Entra) → secrets en Supabase →
  conectar cuenta desde `/settings` (redirect + callback) → verificar
  `calendars` poblados y `status='active'` → primer sync (≤10 min) →
  agendar reunión desde UI (pasa por aprobación) → verificar evento creado
  en el provider + reflejado en `/calendar` → cancelar → desconectar
  (revoca grant).
- E2E asistente: "agenda reunión con X mañana 10h" → confirmación →
  aprobación → evento creado.
- E2E token: dejar expirar el access_token → el siguiente ciclo de sync lo
  refresca sin intervención.

## Fuera de alcance (YAGNI)

- Webhooks de provider en tiempo real (Google watch / Graph subscriptions).
- Credenciales OAuth nativas de n8n por provider (no soportan selección
  dinámica por conexión; los tokens viven cifrados en Supabase).
- RSVP/responder invitaciones, disponibilidad/freebusy multi-cuenta,
  salas de recursos.
- Calendarios compartidos de organización (conexiones son por usuario).
