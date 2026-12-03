declare const Deno: { test(name: string, fn: () => void | Promise<void>): void };

import { assertSingleCalendarAction, normalizeOrchestrationCalls, normalizeOrchestrationPlan, normalizePe08ActionRequest, taskRequiresApproval } from "./index.ts";
import { validateCalendarConnection } from "./assistant-plans.ts";

Deno.test("calendar confirmation validates the actual active authorized calendar connection", async () => {
  const id = "00000000-0000-4000-8000-000000000001";
  const actor = { role: "agent", department_id: null, is_active: true };
  let connection: Record<string, unknown> | null = { status: "active", owner_type: "personal", user_id: id };
  const admin = { from(table: string) {
    const chain = { select: () => chain, eq: () => chain, maybeSingle: () => Promise.resolve({ data: table === "organization_members" ? actor : connection, error: null }) };
    return chain;
  } };
  await validateCalendarConnection(admin as never, id, id, id);
  for (const invalid of [null, { status: "paused", owner_type: "personal", user_id: id }, { status: "active", owner_type: "personal", user_id: "other" }]) {
    connection = invalid;
    try {
      await validateCalendarConnection(admin as never, id, id, id);
      throw new Error("expected rejection");
    } catch (error) {
      if (!(error instanceof Error) || error.message !== "CALENDAR_CONNECTION_UNAVAILABLE") throw error;
    }
  }
});

function assertThrows(action: () => unknown, message: string) {
  try {
    action();
  } catch (error) {
    if (error instanceof Error && error.message === message) return;
    throw new Error(`expected ${message}`);
  }
  throw new Error(`expected ${message}`);
}

Deno.test("calendar endpoint permits only one create or update action", () => {
  assertSingleCalendarAction({ plan: { tasks: [{ action_type: "schedule_meeting" }] } });
  assertSingleCalendarAction({ plan: { tasks: [{ action_type: "update_meeting" }] } });
  assertThrows(() => assertSingleCalendarAction({ plan: { tasks: [{ action_type: "send_email" }] } }), "CALENDAR_ACTION_INVALID");
  assertThrows(() => assertSingleCalendarAction({ plan: { tasks: [{ action_type: "schedule_meeting" }, { action_type: "update_meeting" }] } }), "CALENDAR_ACTION_INVALID");
});

Deno.test("normalizeOrchestrationCalls accepts operational calls and preserves routing metadata", () => {
  const calls = normalizeOrchestrationCalls([{
    workflow_code: "PE03",
    input_data: { email_id: "email-1" },
    tool_call_id: "call-1",
    action_type: "create_email_draft",
  }]);

  if (calls[0].workflow_code !== "PE03") throw new Error("workflow was not preserved");
  if (calls[0].tool_call_id !== "call-1") throw new Error("tool_call_id was not preserved");
  if (calls[0].action_type !== "create_email_draft") throw new Error("action_type was not preserved");
});

Deno.test("normalizeOrchestrationCalls rejects unauthorized, malformed, and empty calls", () => {
  assertThrows(() => normalizeOrchestrationCalls([{
    workflow_code: "PE08",
    input_data: { content: "not a child workflow" },
  }]), "UNAUTHORIZED_WORKFLOW_CALL_1");
  assertThrows(() => normalizeOrchestrationCalls([{
    workflow_code: "PE03",
    input_data: {},
  }]), "MALFORMED_WORKFLOW_INPUT_1");
  assertThrows(() => normalizeOrchestrationCalls([null]), "MALFORMED_WORKFLOW_CALL_1");
});

Deno.test("PE08 action requests remain mapped to existing operational workflows", () => {
  const expected: Record<string, string> = {
    create_email_draft: "PE03",
    delegate_case: "PE04",
    schedule_follow_up: "PE06",
    send_email: "PE07",
    verify_case: "PE12",
  };

  for (const [action_type, workflow_code] of Object.entries(expected)) {
    const call = normalizePe08ActionRequest({ action_type, input_data: { reference: "value" } });
    if (call.workflow_code !== workflow_code) throw new Error(`${action_type} was not routed to ${workflow_code}`);
    if (call.action_type !== action_type) throw new Error(`${action_type} was not preserved`);
  }

  assertThrows(() => normalizePe08ActionRequest({ action_type: "delete_everything", input_data: { reference: "value" } }), "ACTION_NOT_ALLOWED");
});

Deno.test("normalizeOrchestrationPlan assigns stable task idempotency keys and preserves dependencies", () => {
  const tasks = normalizeOrchestrationPlan({
    plan_id: "plan-1",
    tasks: [
      { task_id: "cases", workflow_code: "PE09", input_data: { query: "all" } },
      { task_id: "document", workflow_code: "CREATOR01", input_data: { creation_type: "document" }, depends_on: ["cases"], execution_mode: "after_dependencies" },
    ],
  }, "parent-1");

  if (tasks.length !== 2) throw new Error("tasks were not normalized");
  if (tasks[1].depends_on?.[0] !== "cases") throw new Error("dependency was not preserved");
  if (tasks[1].execution_mode !== "after_dependencies") throw new Error("execution mode was not preserved");
  if (tasks[0].idempotency_key !== "orchestration:parent-1:plan-1:cases:PE09") throw new Error("task idempotency key is unstable");
});

Deno.test("normalizeOrchestrationPlan rejects unknown dependencies and cycles", () => {
  assertThrows(() => normalizeOrchestrationPlan({
    plan_id: "plan-1",
    tasks: [{ task_id: "document", workflow_code: "CREATOR01", input_data: { creation_type: "document" }, depends_on: ["missing"] }],
  }, "parent-1"), "UNKNOWN_ORCHESTRATION_DEPENDENCY_document");
  assertThrows(() => normalizeOrchestrationPlan({
    plan_id: "plan-1",
    tasks: [
      { task_id: "a", workflow_code: "PE09", input_data: { query: "a" }, depends_on: ["b"] },
      { task_id: "b", workflow_code: "PE09", input_data: { query: "b" }, depends_on: ["a"] },
    ],
  }, "parent-1"), "ORCHESTRATION_DEPENDENCY_CYCLE");
});

Deno.test("PE08 action routing uses the shared capability catalog", () => {
  const cases: Record<string, string> = {
    create_case: "COMMAND01",
    create_email_draft: "PE03",
    send_email: "PE07",
    analyze_documents: "DOC_ANALYSIS01",
  };

  for (const [action_type, workflow_code] of Object.entries(cases)) {
    const call = normalizePe08ActionRequest({ action_type, input_data: { reference: "value" } });
    if (call.workflow_code !== workflow_code) throw new Error(`${action_type} routing diverged from the shared catalog`);
  }
});

Deno.test("task approval gate distinguishes explicit, confirmed, and ambiguous actions", () => {
  if (!taskRequiresApproval({ action_type: "create_case", input_data: {} })) {
    throw new Error("mutating task without confirmation must remain blocked");
  }
  if (taskRequiresApproval({ action_type: "create_case", input_data: { confirmed: true } })) {
    throw new Error("confirmed task must be dispatchable");
  }
  if (taskRequiresApproval({ action_type: "create_case", input_data: { explicit_order: true, confirmed: true } })) {
    throw new Error("explicit task must be dispatchable");
  }
  if (taskRequiresApproval({ action_type: "search_emails", input_data: {} })) {
    throw new Error("read-only task must not require approval");
  }
});

Deno.test("PE08 sensitive action mapping does not authorize the action", () => {
  const call = normalizePe08ActionRequest({
    action_type: "send_email",
    input_data: { email_id: "email-1" },
    tool_call_id: "call-sensitive",
  });

  if (call.workflow_code !== "PE07" || call.action_type !== "send_email") {
    throw new Error("sensitive action was not routed through its operational workflow");
  }
  if (Object.prototype.hasOwnProperty.call(call, "authorized")) {
    throw new Error("normalization must not authorize sensitive actions");
  }
});
