# Plan de implementación — Calendario centralizado (Google/Outlook)

**Goal:** Vista unificada de eventos de Google Calendar y Outlook Calendar en
`/calendar`, con agendamiento/edición/cancelación vía aprobaciones, sync
incremental n8n → Supabase, y capabilities de asistente.

**Spec:** `docs/calendar-integration-design.md` (aprobado)

**Nota:** el usuario maneja git manualmente — NO commitear nada.

**Stack:** Next.js 16 (App Router, client pages + supabase-js), Supabase Edge
Functions (Deno), Postgres/RLS, n8n (sam-n8n-mcp).

**Extensión multiámbito:** `calendar_connections` distingue conexiones personales y una única conexión departamental; `calendars` representa calendarios lógicos internos y `calendar_event_projections` enlaza un evento canónico con sus cuentas externas. Los pospuestos de casos se reflejan internamente y se proyectan vía CAL01 al departamento y al usuario asignado, con aprobación inline también en la página del caso.

---

## Task 1 — Migración `calendar_integrations`

**Files:**
- Modify: `supabase/migrations/20260919120000_calendar_integrations.sql`

Tablas `calendar_connections` y `calendar_events` con columns del spec §1:
checks de provider/status, `unique (connection_id, external_event_id)`,
`unique (organization_id, user_id, provider, provider_account_email)`,
`unique (organization_id, idempotency_key)` en ambas, índices
`(organization_id, start_at)` y `(organization_id, case_id)`, FKs cascade a
`organizations`/`users`/`cases`/`actions`, RLS idéntico a
`email_case_links` (`authenticated` SELECT por
`current_user_organization_id()`, `service_role` ALL), trigger
`set_updated_at()`, `alter publication supabase_realtime` para
`calendar_events`.

**Cambio de credenciales:** sustituir `n8n_credential_id`/`n8n_credential_name`
por columnas de tokens OAuth cifrados: `access_token_encrypted text`,
`refresh_token_encrypted text`, `token_expires_at timestamptz`,
`oauth_scope text`, `provider_account_id text`. Los tokens se guardan con
AES-256-GCM (`v1.<iv_b64>.<ct_b64>`); nunca se devuelven al frontend.

Verificación: revisar SQL; aplicar con `supabase db push` solo en proyecto
autenticado (el usuario decide cuándo).

## Task 1b — Módulos compartidos crypto + OAuth

**Files:**
- Create: `supabase/functions/_shared/calendarCrypto.ts` —
  `encryptToken`/`decryptToken` AES-256-GCM con `CALENDAR_TOKEN_KEY`
  (hex 64 chars → 32 bytes), formato `v1.<iv_b64>.<ct_b64>`;
  error `CALENDAR_TOKEN_KEY_MISSING` si no hay key.
- Create: `supabase/functions/_shared/calendarOAuth.ts` —
  config por provider: Google (`accounts.google.com/o/oauth2/v2/auth`,
  `oauth2.googleapis.com/token`, scopes `openid email calendar.events
  calendar.calendarlist.readonly`, `access_type=offline&prompt=consent`,
  userinfo `openidconnect.googleapis.com/v1/userinfo`, revoke
  `oauth2.googleapis.com/revoke`) y Microsoft
  (`login.microsoftonline.com/common/oauth2/v2.0/{authorize,token}`,
  scopes `offline_access User.Read Calendars.ReadWrite`, identity
  `graph.microsoft.com/v1.0/me`, sin revoke endpoint → best-effort).
  Funciones: `buildAuthorizeUrl(provider, state)`, `signState(payload)`
  /`verifyState(state)` (HMAC-SHA256 `OAUTH_STATE_SECRET`, exp 10 min,
  base64url), `exchangeCode(provider, code, redirectUri)`,
  `refreshAccessToken(provider, refreshToken)`,
  `fetchAccountIdentity(provider, accessToken)` → `{id,email}`,
  `listCalendars(provider, accessToken)` → `[{id,name,primary}]`,
  `revokeGrant(provider, refreshToken)`,
  `oauthRedirectUri()` = `${SUPABASE_URL}/functions/v1/calendar-oauth/callback`.
  Env: `GOOGLE_OAUTH_CLIENT_ID/SECRET`, `MICROSOFT_OAUTH_CLIENT_ID/SECRET`,
  `OAUTH_STATE_SECRET`, `SUPABASE_URL`.

## Task 2 — Tipos + validación + capabilities

**Files:**
- Modify: `src/types/database.ts` — añadir `calendar_connections` y
  `calendar_events` a `Tables` (Row/Insert/Update siguiendo el formato
  existente del archivo).
- Modify: `supabase/functions/_shared/validation.ts` — extender enum
  `action_type` de `actionInputSchema` con `"schedule_meeting"`,
  `"update_meeting"`, `"cancel_meeting"`, `"connect_calendar"`,
  `"disconnect_calendar"`.
- Modify: `supabase/functions/_shared/capabilities.ts` —
  `capabilityRegistry` += `calendar_scheduling` (workflow `CAL01`, mutates,
  requires_authority, requires_confirmation, verify_before_retry, canales
  dashboard+whatsapp) y `calendar_query` (workflow null, read_only, canales
  dashboard+whatsapp); `registeredWorkflowCodes` += `"CAL01"`.
- Test: `supabase/functions/_shared/validation.test.ts` — añadir Deno.test
  que acepte los 5 nuevos action_types en `actionInputSchema`.

## Task 3 — Extender `actions`

**Files:**
- Modify: `supabase/functions/actions/index.ts`

- `targetWorkflowByAction` += `schedule_meeting`, `update_meeting`,
  `cancel_meeting` → `"CAL01"` (connect/disconnect son síncronos, sin n8n).
- `sensitiveActions` += `schedule_meeting`, `update_meeting`,
  `cancel_meeting` (conecta/desconecta NO son sensibles).
- Validaciones nuevas tras el bloque de `case_id` (~línea 118):
  - `schedule_meeting`: exige `input_data.connection_id` (uuid), `title`,
    `start_at`, `end_at` (ISO). Lookup `calendar_connections`: existe,
    misma org, `status='active'` → si no, 404/409.
  - `update_meeting`/`cancel_meeting`: exige `input_data.event_id` (uuid
    interno) → lookup `calendar_events` en la org para obtener
    `connection_id`/`external_event_id` y enriquecer `input_data`.
  - `connect_calendar`: exige solo `provider` ∈ {google,microsoft}.
  - `disconnect_calendar`: exige `connection_id` de la org.
- Efectos de dominio (`domainOutput`, patrón `schedule_follow_up`):
  - `connect_calendar` → `buildAuthorizeUrl(provider, state)` con
    `state = signState({user_id, org_id, provider, nonce, exp})` →
    `domainOutput.authorize_url`; el frontend redirige. No crea fila
    `pending` (la crea el callback OAuth con los tokens).
  - `disconnect_calendar` → descifra `refresh_token`, `revokeGrant`
    best-effort, limpia columnas de token, `status='paused'` +
    `sync_cursor=null` → `domainOutput.state='disconnected'`.

## Task 4 — Edge Function `calendar-sync`

**Files:**
- Modify: `supabase/functions/calendar-sync/index.ts`

- Auth idéntica a `webhooks`: `x-n8n-webhook-secret`/`x-prologistica-secret`
  contra `N8N_WEBHOOK_SECRET`/`N8N_INGRESS_SECRET`; 401 si falla.
- `operation: "sync"`: `{connection_id, organization_id, events[],
  deleted_ids[], sync_cursor, reset_cursor?}` → upsert `calendar_events`
  (onConflict `connection_id,external_event_id`) → `deleted_ids` como
  `cancelled` → `reset_cursor` limpia `sync_cursor` → actualiza
  `sync_cursor`, `last_synced_at`, `last_error=null`.
- `operation: "token"`: `{connection_id, organization_id}` → carga la
  conexión (select incl. columnas de token) → si `token_expires_at` >
  now+60s devuelve el access_token descifrado; si no, `refreshAccessToken`
  → recifra y persiste (nuevo refresh_token si el provider lo rota) →
  responde `{access_token, provider, expires_at}`. `invalid_grant` →
  `status='error'` + `last_error` y 409.
- `operation: "connection"`: `{connection_id, organization_id, status,
  calendars?, provider_account_email?, last_error?}` → update de la
  conexión (quita manejo de `n8n_credential_name`).
- Idempotencia de batch: `workflow_events` con
  `idempotency_key = body.idempotency_key` (skip si existe, patrón
  `webhooks` líneas 91-100).

## Task 4b — Edge Function `calendar-oauth`

**Files:**
- Create: `supabase/functions/calendar-oauth/index.ts`

- `GET /calendar-oauth/callback?code&state[&error]` — público, sin JWT:
  1. `error` param o `!code` → redirect `?calendar_error=<code>`.
  2. `verifyState(state)` → `{user_id, org_id, provider}`; firma/exp
    inválidos → `calendar_error=invalid_state`.
  3. `exchangeCode` → tokens; `fetchAccountIdentity` + `listCalendars`.
  4. Guard duplicados: conexión `active` existente en la org con mismo
    provider + account (email o `provider_account_id`) y `user_id`
    distinto → `calendar_error=account_in_use`.
  5. `encryptToken(access/refresh)` → upsert `calendar_connections`
    (`organization_id,user_id,provider,provider_account_email`) con
    `status='active'`, `provider_account_id`, tokens cifrados,
    `token_expires_at`, `oauth_scope`, `calendars`, `last_error=null`,
    `idempotency_key='oauth:'+state_nonce`.
  6. Redirect 302 `${FRONTEND_ORIGIN}/settings?calendar=connected&provider=…`.
  - Todo fallo → redirect `?calendar_error=<code>` (nunca JSON al browser).

## Task 5 — Edge Function `calendar` (lectura)

**Files:**
- Create: `supabase/functions/calendar/index.ts`

Patrón `cases/index.ts`: `getAuthedClient`, rate limit
`check_rate_limit("calendar:{user.id}", 120, 60)`, query params
`from`/`to` (ISO, default ±30d), `connection_id`, `case_id` → select de
`calendar_events` + join `calendar_connections(provider,
provider_account_email, status, user_id)` ordenado por `start_at` →
`{events, connections}` (connections = lista completa de la org con su
estado para badges/filtros).

## Task 6 — Frontend

**Files:**
- Modify: `src/lib/actions.ts` — ActionType += 5 nuevos.
- Create: `src/app/(dashboard)/calendar/page.tsx` — client page.
- Create: `src/components/dashboard/calendar-view.tsx` — grid mes/semana
  con Tailwind (sin dependencia nueva), eventos agrupados por día,
  colores por provider.
- Create: `src/components/dashboard/calendar-event-dialog.tsx` —
  crear/editar evento → `createAction("schedule_meeting"|"update_meeting")`
  → toast "enviado a aprobación".
- Create: `src/components/dashboard/calendar-connections-panel.tsx` —
  lista conexiones + botones "Conectar Google" / "Conectar Outlook" →
  `connect_calendar` → lee `authority.authorize_url` de la respuesta →
  `window.location.href` (redirect al consent screen); botón desconectar →
  `disconnect_calendar`.
- Modify: `src/components/layout/app-shell.tsx` — nav item
  `{href:"/calendar", label:"Calendario", icon: Calendar}` en
  `operationsNav` (o mainNav) + import `Calendar` de lucide.
- Modify: `src/app/(dashboard)/settings/page.tsx` — sección "Calendarios"
  que renderiza `CalendarConnectionsPanel` + lee `?calendar=connected` /
  `?calendar_error` (tras el redirect OAuth) → toast.
- Check: `src/lib/permissions.ts` — añadir `/calendar` a las rutas
  accesibles si la función `canAccessPath` usa lista blanca.

Data fetching: query directa `client.from("calendar_events")` con RLS +
`useRealtimeTable("calendar_events", reload)` — patrón `emails/page.tsx`.
(El edge function `calendar` queda como API alternativa; la página usa el
query directo como el resto del dashboard.)

## Task 7 — n8n `CAL01 · Calendar Central · Supabase`

Vía sam-n8n-mcp, siguiendo su flujo obligatorio:
`get_workflow_sdk_reference` → `search_nodes` (webhook, schedule trigger,
switch, supabase, google calendar, microsoft outlook, http request, code)
→ `get_node_types` → `validate_node_config` por nodo →
`validate_workflow` → `create_workflow_from_code`.

Convenciones (spec §3): webhook `headerAuth` con "Header Auth account";
HTTP a edge functions `genericCredentialType`/`httpHeaderAuth` misma
credencial; Supabase nativo "Supabase account" para lecturas; **providers
via HTTP Request `authentication:"none"` + header `Authorization:
Bearer {{ $json.access_token }}`** (token de `calendar-sync`
`operation:"token"` — sin credenciales n8n de provider, habilita
multi-usuario); sin `$env`; `errorWorkflow` → `lrb5WaELPE9dmkqR` (PE00);
timezone UTC; callback a `workflow-bridge` con
`retryOnFail`/`onError:"continueRegularOutput"`; URLs hardcodeadas a
`https://aqackcsunogyyyhclixh.supabase.co/functions/v1/...` como PE01.

Estructura: Trigger webhook `prologistica-cal01` → `Code Parse input` →
`Supabase Get connection` → `HTTP Get token` → `Switch provider` →
`Switch operation` → HTTP Google/Graph create|update|delete →
`Code Build output` → `HTTP callback workflow-bridge` → `Respond`.
Trigger Schedule 10 min → `Supabase active connections` →
`splitInBatches(1)` → `HTTP Get token` → `Switch provider` → fetch
(Google events.list syncToken / MS calendarView delta, paginación nativa
HTTP node) → `Code normalize` → `HTTP calendar-sync sync`.

## Task 8 — Verificación

- `npm run lint`, `npm run typecheck`, `npm run build`.
- `deno test supabase/functions/_shared/validation.test.ts` (si deno
  disponible).
- `supabase functions deploy` NO ejecutar (usuario despliega).
- Revisión final contra spec §8.
