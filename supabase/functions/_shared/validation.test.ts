declare const Deno: { test(name: string, fn: () => void | Promise<void>): void };

import { actionInputSchema, validateOrchestrationPlan } from "./validation.ts";

function baseTask(overrides: Record<string, unknown> = {}) {
  return {
    task_id: "task_1",
    workflow_code: "COMMAND01",
    action_type: "link_emails_to_case",
    input_data: { case_id: "case-1" },
    ...overrides,
  };
}

Deno.test("validateOrchestrationPlan normalizes legacy execution_mode aliases", () => {
  const aliases: Array<[string, string]> = [
    ["parallel", "parallel"],
    ["dispatch", "parallel"],
    ["authorized_command", "parallel"],
    ["autonomous", "parallel"],
    ["sequential", "after_dependencies"],
    ["after_dependencies", "after_dependencies"],
  ];
  for (const [mode, expected] of aliases) {
    const parsed = validateOrchestrationPlan({
      plan_id: "plan-1",
      tasks: [baseTask({ execution_mode: mode })],
    });
    if (!parsed.success) throw new Error(`execution_mode ${mode} was rejected`);
    if (parsed.data.tasks[0].execution_mode !== expected) throw new Error(`execution_mode ${mode} normalized to ${parsed.data.tasks[0].execution_mode}`);
  }
});

Deno.test("validateOrchestrationPlan derives unknown execution_mode from dependencies", () => {
  const parallel = validateOrchestrationPlan({
    plan_id: "plan-1",
    tasks: [baseTask({ execution_mode: "whatever" })],
  });
  if (!parallel.success) throw new Error("unknown execution_mode without dependencies was rejected");
  if (parallel.data.tasks[0].execution_mode !== "parallel") throw new Error("unknown mode did not fall back to parallel");

  const dependent = validateOrchestrationPlan({
    plan_id: "plan-1",
    tasks: [
      baseTask({ task_id: "first" }),
      baseTask({ task_id: "second", execution_mode: "whatever", depends_on: ["first"] }),
    ],
  });
  if (!dependent.success) throw new Error("unknown execution_mode with dependencies was rejected");
  if (dependent.data.tasks[1].execution_mode !== "after_dependencies") throw new Error("unknown mode did not fall back to after_dependencies");
});

Deno.test("validateOrchestrationPlan strips envelope keys leaked into the plan", () => {
  const parsed = validateOrchestrationPlan({
    plan_id: "plan-1",
    intent_kind: "multi_step_command",
    request_id: "f47ac10b-58cc-4372-a567-0e02b2c3d479",
    organization_id: "f47ac10b-58cc-4372-a567-0e02b2c3d479",
    conversation_id: "f47ac10b-58cc-4372-a567-0e02b2c3d479",
    idempotency_key: "key-1",
    tasks: [baseTask({ request_id: "f47ac10b-58cc-4372-a567-0e02b2c3d479" })],
  });
  if (!parsed.success) throw new Error("plan with leaked envelope keys was rejected");
  if ("request_id" in parsed.data) throw new Error("envelope key was preserved in plan");
  if ("request_id" in parsed.data.tasks[0]) throw new Error("envelope key was preserved in task");
});

Deno.test("validateOrchestrationPlan defaults intent_kind when missing", () => {
  const parsed = validateOrchestrationPlan({
    plan_id: "plan-1",
    tasks: [baseTask()],
  });
  if (!parsed.success) throw new Error("plan without intent_kind was rejected");
  if (parsed.data.intent_kind !== "multi_step_command") throw new Error("intent_kind default was not applied");
});

Deno.test("validateOrchestrationPlan still rejects malformed tasks and dependencies", () => {
  const missingId = validateOrchestrationPlan({ plan_id: "plan-1", tasks: [{ workflow_code: "COMMAND01" }] });
  if (missingId.success) throw new Error("task without task_id was accepted");

  const unknownDependency = validateOrchestrationPlan({
    plan_id: "plan-1",
    tasks: [baseTask({ depends_on: ["ghost"] })],
  });
  if (unknownDependency.success) throw new Error("unknown dependency was accepted");
});

Deno.test("actionInputSchema accepts calendar action types", () => {
  const calendarActions = [
    "schedule_meeting",
    "update_meeting",
    "cancel_meeting",
    "connect_calendar",
    "disconnect_calendar",
  ];
  for (const actionType of calendarActions) {
    const parsed = actionInputSchema.safeParse({
      action_type: actionType,
      idempotency_key: `calendar:test:${actionType}`,
    });
    if (!parsed.success) throw new Error(`action_type ${actionType} was rejected`);
  }
});

Deno.test("actionInputSchema accepts email inbox sync dispatches", () => {
  const parsed = actionInputSchema.safeParse({
    action_type: "sync_emails",
    idempotency_key: "email-sync:test",
  });
  if (!parsed.success) throw new Error("sync_emails action was rejected");
});

Deno.test("actionInputSchema accepts case document linking dispatches", () => {
  const parsed = actionInputSchema.safeParse({
    action_type: "link_document_to_case",
    case_id: "f47ac10b-58cc-4372-a567-0e02b2c3d479",
    input_data: {
      source_id: "f47ac10b-58cc-4372-a567-0e02b2c3d479",
      source_type: "document_analysis",
    },
    idempotency_key: "document-link:case:test",
  });
  if (!parsed.success) throw new Error("link_document_to_case action was rejected");
});

Deno.test("actionInputSchema accepts document analysis dispatches", () => {
  const parsed = actionInputSchema.safeParse({
    action_type: "analyze_documents",
    case_id: "f47ac10b-58cc-4372-a567-0e02b2c3d479",
    input_data: { analysis_ids: ["f47ac10b-58cc-4372-a567-0e02b2c3d479"] },
    idempotency_key: "documents:case:test",
  });
  if (!parsed.success) throw new Error("analyze_documents action was rejected");
});
