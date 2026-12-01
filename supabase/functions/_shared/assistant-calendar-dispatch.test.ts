import { dispatchTask, type PlanContext, type TaskRow } from "./assistant-orchestration.ts";
import { DOMAIN_TARGET } from "./assistant-actions.ts";
import { createExecution } from "./integration.ts";

Deno.test("calendar dispatch waits for the provider callback instead of completing on HTTP 202", async () => {
  const originalFetch = globalThis.fetch;
  const keys = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "N8N_INGRESS_SECRET"];
  const previous = keys.map((key) => Deno.env.get(key));
  Deno.env.set("SUPABASE_URL", "http://localhost");
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "test");
  Deno.env.set("N8N_INGRESS_SECRET", "test");
  let writes = 0;
  let confirmation: Record<string, unknown> | undefined;
  const chain = {
    update() { writes++; return this; },
    eq() { return this; },
    in() { return this; },
    select() { return this; },
    maybeSingle() { return Promise.resolve({ data: { id: "task" }, error: null }); },
  };
  const admin = { from() { return chain; } };
  globalThis.fetch = async (_input, init) => {
    confirmation = JSON.parse(String(init?.body)).assistant_confirmation;
    return Response.json({ action: { id: "action", status: "queued" } }, { status: 202 });
  };
  const task: TaskRow = {
    id: "task", task_id: "calendar", plan_id: "assistant:request", workflow_code: DOMAIN_TARGET,
    action_type: "schedule_meeting", input_data: {}, depends_on: [], status: "waiting_approval",
    confirmation_status: "consumed", confirmation_challenge: null, confirmation_expires_at: null,
    result_data: {}, error_data: {}, plan_record_id: null, attempt_count: 0, idempotency_key: "key",
  };
  const ctx: PlanContext = {
    organization_id: "org", user_id: "user", conversation_id: "conversation", case_id: null,
    parent_workflow_execution_id: "parent", request_id: "request", source_channel: "whatsapp",
  };
  try {
    const outcome = await dispatchTask(admin as never, ctx, task, [task]);
    if (outcome.status !== "running" || writes !== 1) throw new Error("queued calendar action was finalized prematurely");
    if (confirmation?.source_channel !== "whatsapp" || confirmation?.task_id !== "calendar") throw new Error("confirmation context was not forwarded");
  } finally {
    globalThis.fetch = originalFetch;
    keys.forEach((key, index) => previous[index] === undefined ? Deno.env.delete(key) : Deno.env.set(key, previous[index]!));
  }
});

Deno.test("calendar execution retains the parent and task identity for callbacks", async () => {
  let inserted: Record<string, unknown> = {};
  const admin = {
    from() {
      return {
        insert(row: Record<string, unknown>) {
          inserted = row;
          return { select: () => ({ single: () => Promise.resolve({ data: { id: "child" }, error: null }) }) };
        },
      };
    },
  };
  const child = await createExecution(admin as never, {
    event_type: "authority_requested", workflow_code: "CAL01", request_id: "request",
    correlation_id: "conversation", idempotency_key: "key", organization_id: "org",
    parent_workflow_execution_id: "parent", plan_id: "assistant:request", task_id: "calendar",
    source_channel: "whatsapp",
  });
  const envelope = inserted.input_data as Record<string, unknown>;
  if (child !== "child" || inserted.parent_workflow_execution_id !== "parent"
    || envelope.plan_id !== "assistant:request" || envelope.task_id !== "calendar"
    || envelope.source_channel !== "whatsapp") throw new Error("callback identity was lost");
});
