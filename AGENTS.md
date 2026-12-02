# AGENTS.md

## Verificación

- Edge Functions (Deno 2): `SUPABASE_URL=http://localhost SUPABASE_ANON_KEY=test deno test --no-check -A supabase/functions`
  - `-A` es necesario: algunos módulos leen `Deno.env` o llaman `Deno.serve` al importarse.
  - La lógica pura va en módulos sin `Deno.serve` (por ejemplo `workflow-bridge/plan.ts`) para poder testearla.
- Type-check de una función: `deno check supabase/functions/<fn>/index.ts`
- Frontend: `npm run typecheck && npm run lint`
- Deploy: `supabase functions deploy <fn>`

## Zona horaria

- La zona horaria del usuario se resuelve en este orden: `users.settings.timezone` → cookie `tz` (la escribe `TimezoneSync` con la zona del navegador) → `organizations.settings.timezone` → `UTC`. Usar `resolveTimeZone` de `src/lib/timezone.ts`.
- En Server Components, todas las fechas deben formatearse con la zona resuelta: `formatDate`, `formatTime`, `formatDateTime`, `formatRelativeTime` y `getGreeting` aceptan `timeZone` como segundo argumento. Sin él renderizan en UTC del servidor.
- Para límites de día ("hoy") en consultas usar `startOfDayInTimeZone(tz)` y comparar contra `timestamptz`; no usar `setHours(0,0,0,0)` en el servidor.

## Seguridad

- OAuth de correo/calendario: el callback crea la conexión en `pending` con `oauth_initiated_by` + hash de token; solo se activa con `finalize_oauth_connection` (edge `settings`) desde la sesión del mismo usuario que la inició (anti account-linking CSRF). No escribir `status: "active"` directamente en `calendar_connections`/`email_connections`.
- `accept-invite` exige JWT cuyo email coincide con la cuenta; usuarios sin sesión usan el enlace firmado (recovery) que `create_user_without_invite` devuelve como `manual_invite_link`. Nunca reintroducir un reset de contraseña sin autenticación.
- Bucket `avatars` es privado; las imágenes se sirven por `/api/avatars/<org>/<user>/<archivo>` (proxy autenticado). Guardar esa ruta en `users.avatar_url`, no URLs públicas.
- HTML de emails se sanitiza con DOMPurify (`src/lib/sanitize-html.ts`); no usar sanitizadores caseros.
- Secretos de ingreso n8n/Twilio se comparan con `timingSafeEqual` de `supabase/functions/_shared/secrets.ts`.

## n8n (MCP `sam-n8n-mcp`)

Orden obligatorio: `get_workflow_sdk_reference` → `get_workflow_best_practices` → `search_nodes` →
`get_node_types` → `explore_node_resources` → `validate_node_config` → `validate_workflow` →
`create_workflow_from_code` / `update_workflow`. Los workflows se exportan a `flujos/`.
- Validación local adicional: `npx workflow-sdk validate flujos/<workflow>-sdk.ts`. Comprueba el grafo SDK; para validar parámetros con el registro n8n sigue siendo obligatorio MCP `validate_workflow`.
- `update_workflow` solo edita el **draft**; los webhooks de producción corren la versión publicada. Después de cualquier update en un workflow activo hay que correr `publish_workflow` o el cambio no toma efecto (el draft queda con `versionId` distinto a `activeVersionId`). Antes de publicar un workflow con draft ajeno, revisar `get_workflow_versions_diff` para no publicar cambios ajenos sin querer.

## Asistente (PE08)

- Dashboard usa n8n `PE08 · Executive Assistant · Supabase` en `prologistica-pe08-assistant`.
- WhatsApp entra por el PE08 legacy `PE08 · Whatsapp Assistant · Supabase` en `prologistica-pe08`; actúa como adaptador Twilio hacia el runtime compartido PE08 v5 y conserva temporizadores de inactividad.
- Las respuestas WhatsApp dentro de la ventana de 24 horas salen por el nodo Twilio del PE08 legacy. Fuera de ventana requieren `TWILIO_WHATSAPP_CONTENT_SID`, `TWILIO_WHATSAPP_MESSAGING_SERVICE_SID`, el secreto existente `TWILIO_AUTH_TOKEN` y `APP_URL` (con fallback al secreto existente `FRONTEND_ORIGIN`); el Account SID firmado en el webhook se reutiliza salvo que se configure `TWILIO_ACCOUNT_SID`; la plantilla aprobada debe usar `{{1}}` como resumen y `{{2}}` como enlace autenticado. Sin configuración, la respuesta queda pendiente hasta el próximo inbound.
- Quick replies de confirmación opcionales: `TWILIO_WHATSAPP_QUICK_REPLY_CONTENT_SID`, con botones estáticos `Confirmar` y `Rechazar`; el fallback es texto. El inbound resuelve el desafío pendiente en servidor y exige que haya una sola confirmación activa.
- Los adjuntos entrantes usan `TWILIO_AUTH_TOKEN` y el `AccountSid` firmado de Twilio para descargar `MediaUrlN`; si se configura, `TWILIO_ACCOUNT_SID` tiene precedencia. Se guardan en `document-analysis-inputs` y se enrutan por el plan seguro de PE08 a `DOC_ANALYSIS01`.
- `NOTIF01` es independiente y sus avisos automáticos por WhatsApp no se modifican.
- Las acciones pasan por n8n `ORQ02` → `workflow-bridge submit_assistant_plan`. El LLM nunca elige `workflow_code`
  ni banderas de autoridad.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
