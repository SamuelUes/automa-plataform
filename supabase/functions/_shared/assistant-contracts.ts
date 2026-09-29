import { z } from "./validation.ts";

export const ASSISTANT_TURN_CONTRACT = "assistant.turn.v1";
export const ASSISTANT_CONTEXT_CONTRACT = "conversation-context.v3";

export const assistantTurnKinds = ["user_message", "form_submission", "orchestration_result"] as const;
export type AssistantTurnKind = typeof assistantTurnKinds[number];

export const assistantFormSubmissionSchema = z.object({
  type: z.literal("assistant_form_submission"),
  decision: z.enum(["confirm", "reject", "select", "validate", "consult"]),
  action: z.string().max(120).optional().nullable(),
  input_data: z.record(z.unknown()).default({}),
}).passthrough();

export type AssistantFormSubmission = z.infer<typeof assistantFormSubmissionSchema>;

export function parseAssistantFormSubmission(content: string): AssistantFormSubmission | null {
  if (!content.trim().startsWith("{")) return null;
  try {
    const parsed = assistantFormSubmissionSchema.safeParse(JSON.parse(content));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export const assistantRequestStatuses = ["completed", "executing", "waiting_confirmation", "waiting_clarification"] as const;

export const assistantTurnResultSchema = z.object({
  contract_version: z.literal(ASSISTANT_TURN_CONTRACT),
  response: z.string().trim().min(1).max(20000),
  route: z.enum(["direct_response", "clarification", "orchestrator", "confirmation"]).default("direct_response"),
  intent_kind: z.string().max(120).default("conversation"),
  turn_kind: z.enum(assistantTurnKinds).default("user_message"),
  turn_phase: z.enum(["ack", "final"]).default("final"),
  request_status: z.enum(assistantRequestStatuses).default("completed"),
  ui: z.record(z.unknown()).nullable().default(null),
  uis: z.array(z.record(z.unknown())).max(5).default([]),
  task_results: z.array(z.record(z.unknown())).max(20).default([]),
  creation_refs: z.array(z.object({ creation_id: z.string().uuid(), creation_type: z.string().nullable().optional() })).max(10).default([]),
  context_refs: z.array(z.record(z.unknown())).max(50).default([]),
  coverage: z.record(z.unknown()).default({}),
  plan_id: z.string().max(200).nullable().default(null),
}).passthrough();

export type AssistantTurnResult = z.infer<typeof assistantTurnResultSchema>;

export function isAssistantTurnResult(value: unknown): boolean {
  return Boolean(value && typeof value === "object" && (value as Record<string, unknown>).contract_version === ASSISTANT_TURN_CONTRACT);
}
