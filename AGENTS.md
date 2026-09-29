# AGENTS.md

## Verificación

- Edge Functions (Deno 2): `SUPABASE_URL=http://localhost SUPABASE_ANON_KEY=test deno test --no-check -A supabase/functions`
  - `-A` es necesario: algunos módulos leen `Deno.env` o llaman `Deno.serve` al importarse.
  - La lógica pura va en módulos sin `Deno.serve` (por ejemplo `workflow-bridge/plan.ts`) para poder testearla.
- Type-check de una función: `deno check supabase/functions/<fn>/index.ts`
- Frontend: `npm run typecheck && npm run lint`
- Deploy: `supabase functions deploy <fn>`

## n8n (MCP `sam-n8n-mcp`)

Orden obligatorio: `get_workflow_sdk_reference` → `get_workflow_best_practices` → `search_nodes` →
`get_node_types` → `explore_node_resources` → `validate_node_config` → `validate_workflow` →
`create_workflow_from_code` / `update_workflow`. Los workflows se exportan a `flujos/`.
- Validación local adicional: `npx workflow-sdk validate flujos/<workflow>-sdk.ts`. Comprueba el grafo SDK; para validar parámetros con el registro n8n sigue siendo obligatorio MCP `validate_workflow`.

## Asistente (PE08 v5)

- Diseño y plan: `~/.devin/plans/plan-aff2670a373d6e78.md`.
- Dashboard → `assistant` → n8n `prologistica-pe08-assistant`, activado con el secret `N8N_ASSISTANT_WEBHOOK_PATH`.
  Rollback: quitar el secret. WhatsApp sigue en `prologistica-pe08` (PE08 viejo + ORQ01).
- Las acciones pasan por n8n `ORQ02` → `workflow-bridge submit_assistant_plan`. El LLM nunca elige `workflow_code`
  ni banderas de autoridad.
