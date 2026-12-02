// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- TypeScript and Deno resolve URL imports differently.
// @ts-ignore Deno resolves URL imports at Edge Function runtime.
import { z } from "https://esm.sh/zod@3.25.76";

export { z };

export const actionInputSchema = z.object({
  action_type: z.enum([
    "approve_email",
    "reject_approval",
    "delegate_case",
    "send_email",
    "create_email_draft",
    "create_case",
    "link_emails_to_case",
    "link_document_to_case",
    "create_artifact",
    "cancel_artifact",
    "discard_email_draft",
    "schedule_follow_up",
    "resolve_case",
    "verify_case",
    "close_case",
    "analyze_case",
    "analyze_documents",
    "schedule_meeting",
    "update_meeting",
    "cancel_meeting",
    "connect_calendar",
    "disconnect_calendar",
    "connect_mailbox",
    "disconnect_mailbox",
    "execute_workflow",
    "sync_emails",
    "sync_calendar",
  ]),
  idempotency_key: z.string().min(8).max(200),
  case_id: z.string().uuid().optional().nullable(),
  approval_id: z.string().uuid().optional().nullable(),
  conversation_id: z.string().uuid().optional().nullable(),
  message_id: z.string().uuid().optional().nullable(),
  workflow_name: z.string().max(200).optional().nullable(),
  input_data: z.record(z.unknown()).optional(),
}).passthrough();

export const assistantInputSchema = z.object({
  content: z.string().trim().min(1).max(2000),
  conversation_id: z.string().uuid().optional().nullable(),
  case_id: z.string().uuid().optional().nullable(),
  context_refs: z.array(z.object({
    type: z.enum(["case", "follow_up", "approval", "conversation", "document", "document_analysis", "event", "calendar_event", "contact", "user", "department", "email"]),
    id: z.string().uuid(),
    label: z.string().max(240).optional(),
  })).max(5).optional().default([]),
  analysis_ids: z.array(z.string().uuid()).max(10).optional().default([]),
  analysis_files: z.array(z.object({ id: z.string().uuid(), name: z.string().max(255), size: z.number().int().positive().optional(), mime_type: z.string().max(160).optional() })).max(10).optional().default([]),
});

const emailSelectorSchema = z.object({
  email_ids: z.array(z.string().uuid()).max(50).default([]),
  senders: z.array(z.string().email()).max(20).default([]),
  recipients: z.array(z.string().email()).max(20).default([]),
  subject_query: z.string().trim().max(240).nullable().optional(),
  thread_ids: z.array(z.string().uuid()).max(20).default([]),
}).strict();

export const commandOrchestratorInputSchema = z.object({
  operation: z.enum([
    "create_case",
    "search_emails",
    "link_emails_to_case",
    "create_email_draft",
    "create_one_time_command",
    "create_email_rule",
    "list_email_rules",
    "pause_email_rule",
    "resume_email_rule",
  ]),
  organization_id: z.string().uuid(),
  user_id: z.string().uuid().nullable().optional(),
  conversation_id: z.string().uuid().nullable().optional(),
  case_id: z.string().uuid().nullable().optional(),
  request_id: z.string().min(8).max(200),
  parent_workflow_execution_id: z.string().uuid().nullable().optional(),
  plan_id: z.string().max(200).nullable().optional(),
  task_id: z.string().max(200).nullable().optional(),
  idempotency_key: z.string().min(8).max(200),
  input_data: z.record(z.unknown()).default({}),
}).strict();

export const multiStepCommandSchema = z.object({
  intent_kind: z.enum(["multi_step_command", "one_time_command", "persistent_rule", "clarification", "direct_response"]),
  normalized_request: z.record(z.unknown()),
  requires_confirmation: z.boolean().default(false),
  orchestration_plan: z.record(z.unknown()).nullable().optional(),
}).strict();

export { emailSelectorSchema };

const orchestrationTaskSchema = z.object({
  task_id: z.string().min(1).max(120),
  workflow_code: z.string().regex(/^[A-Z][A-Z0-9_]{1,31}$/),
  action_type: z.string().min(1).max(120),
  input_data: z.record(z.unknown()).default({}),
  depends_on: z.array(z.string().min(1).max(120)).max(20).default([]),
  execution_mode: z.enum(["parallel", "after_dependencies"]).default("parallel"),
  tool_call_id: z.string().max(200).nullable().optional(),
  max_attempts: z.number().int().min(1).max(5).default(2),
  requires_approval: z.boolean().default(false),
}).strict();

export const orchestrationPlanSchema = z.object({
  plan_id: z.string().min(1).max(200),
  intent_kind: z.string().min(1).max(120),
  tasks: z.array(orchestrationTaskSchema).min(1).max(20),
  limits: z.object({
    max_total_steps: z.number().int().min(1).max(20).default(10),
    max_context_calls: z.number().int().min(0).max(10).default(5),
    max_child_workflows: z.number().int().min(1).max(20).default(10),
    max_retries: z.number().int().min(0).max(5).default(2),
  }).default({}),
}).strict();

export const assistantDecisionSchema = z.object({
  contract_version: z.string().default("pe08.decision.v2"),
  request_id: z.string().uuid().optional(),
  route: z.enum(["direct_response", "clarification", "confirmation", "orchestrator"]),
  intent: z.object({ kind: z.string().min(1), capability: z.string().min(1).optional(), confidence: z.number().min(0).max(1).optional() }).passthrough(),
  normalized_request: z.record(z.unknown()).default({}),
  requires_confirmation: z.boolean().default(false),
  response: z.string().nullable().optional(),
  ui: z.record(z.unknown()).nullable().optional(),
  uis: z.array(z.record(z.unknown())).default([]),
  plan: z.record(z.unknown()).nullable().optional(),
  action_requests: z.array(z.record(z.unknown())).default([]),
  context_refs: z.array(z.record(z.unknown())).default([]),
  coverage: z.record(z.unknown()).default({}),
  error: z.record(z.unknown()).nullable().optional(),
}).passthrough();

export const workflowResultSchema = z.object({
  contract_version: z.string().default("workflow.result.v1"),
  request_id: z.string().uuid(),
  plan_id: z.string().nullable().optional(),
  task_id: z.string().nullable().optional(),
  workflow_execution_id: z.string().uuid().nullable().optional(),
  status: z.enum(["completed", "failed", "cancelled", "waiting"]),
  result: z.record(z.unknown()).default({}),
  refs: z.array(z.record(z.unknown())).default([]),
  error: z.record(z.unknown()).nullable().optional(),
}).strict();

const executionModeAliases: Record<string, "parallel" | "after_dependencies"> = {
  parallel: "parallel",
  dispatch: "parallel",
  autonomous: "parallel",
  auto: "parallel",
  independent: "parallel",
  concurrent: "parallel",
  authorized_command: "parallel",
  after_dependencies: "after_dependencies",
  sequential: "after_dependencies",
  serial: "after_dependencies",
  dependent: "after_dependencies",
  chained: "after_dependencies",
};

const planEnvelopeKeys = new Set([
  "request_id", "organization_id", "conversation_id", "user_id", "case_id",
  "parent_workflow_execution_id", "workflow_execution_id", "idempotency_key",
  "source_channel", "source_message_id", "operation", "event_type", "correlation_id",
  "orchestration_id", "envelope", "input_data",
]);

const taskEnvelopeKeys = new Set([
  "request_id", "organization_id", "conversation_id", "user_id", "case_id",
  "parent_workflow_execution_id", "workflow_execution_id", "correlation_id",
  "orchestration_id", "source_channel", "source_message_id",
]);

function normalizeExecutionMode(value: unknown, dependsOn: unknown) {
  if (typeof value === "string") {
    const alias = executionModeAliases[value.trim().toLowerCase()];
    if (alias) return alias;
  }
  return Array.isArray(dependsOn) && dependsOn.length > 0 ? "after_dependencies" : "parallel";
}

export function validateOrchestrationPlan(value: unknown) {
  const candidate = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  const normalized = candidate
    ? {
      ...Object.fromEntries(Object.entries(candidate).filter(([key]) => !planEnvelopeKeys.has(key))),
      intent_kind: typeof candidate.intent_kind === "string" ? candidate.intent_kind : "multi_step_command",
      tasks: Array.isArray(candidate.tasks)
        ? (candidate.tasks as unknown[]).map((task) => {
          if (!task || typeof task !== "object" || Array.isArray(task)) return task;
          const row = task as Record<string, unknown>;
          const cleaned = Object.fromEntries(Object.entries(row).filter(([key]) => !taskEnvelopeKeys.has(key)));
          return { ...cleaned, execution_mode: normalizeExecutionMode(row.execution_mode, row.depends_on) };
        })
        : candidate.tasks,
    }
    : value;
  const parsed = orchestrationPlanSchema.safeParse(normalized);
  if (!parsed.success) return parsed;
  const taskIds = new Set(parsed.data.tasks.map((task: { task_id: string }) => task.task_id));
  if (parsed.data.tasks.length > parsed.data.limits.max_total_steps) {
    return { success: false as const, error: { flatten: () => ({ formErrors: ["PLAN_STEP_LIMIT_EXCEEDED"], fieldErrors: {} }) } };
  }
  for (const task of parsed.data.tasks) {
    if (task.depends_on.includes(task.task_id) || task.depends_on.some((dependency: string) => !taskIds.has(dependency))) {
      return { success: false as const, error: { flatten: () => ({ formErrors: [`INVALID_DEPENDENCY_${task.task_id}`], fieldErrors: {} }) } };
    }
  }
  return parsed;
}
