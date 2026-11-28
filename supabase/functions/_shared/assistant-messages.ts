import { assistantRequestStatuses, ASSISTANT_TURN_CONTRACT } from "./assistant-contracts.ts";
import type { RequestStatus } from "./runtime-state.ts";

export type TurnPhase = "ack" | "final";

/** The assistant contract (assistant.turn.v1) carries ui/uis/task_results; legacy payloads keep their shape. */
export function isAssistantTurnPayload(outputData: Record<string, unknown>) {
  return outputData.contract_version === ASSISTANT_TURN_CONTRACT;
}

export function turnPhaseOf(outputData: Record<string, unknown>): TurnPhase {
  return outputData.turn_phase === "ack" ? "ack" : "final";
}

export function normalizeAssistantCreationRefs(value: unknown, fallback?: { creation_id: string; creation_type?: unknown } | null) {
  const candidates = [...(Array.isArray(value) ? value : []), ...(fallback ? [fallback] : [])];
  const refs = candidates.flatMap((candidate) => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return [];
    const ref = candidate as Record<string, unknown>;
    if (typeof ref.creation_id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(ref.creation_id)) return [];
    return [{ creation_id: ref.creation_id, creation_type: typeof ref.creation_type === "string" ? ref.creation_type : null }];
  });
  return [...new Map(refs.map((ref) => [ref.creation_id, ref])).values()];
}

export function buildAssistantContentJson(
  outputData: Record<string, unknown>,
  context: { contextId: string | null; contextVersion: number | null; creationRefs: unknown[]; requestId: string | null; response: string },
) {
  return {
    version: 1,
    status: "completed",
    request_id: context.requestId,
    response: context.response,
    context_id: context.contextId,
    context_version: context.contextVersion,
    context_refs: outputData.context_refs || [],
    creation_refs: context.creationRefs,
    draft: outputData.draft || outputData.email_draft || null,
    coverage: outputData.coverage || null,
    ui: outputData.ui || null,
    uis: Array.isArray(outputData.uis) ? outputData.uis : outputData.ui ? [outputData.ui] : [],
    task_results: Array.isArray(outputData.task_results) ? outputData.task_results : [],
    plan_id: typeof outputData.plan_id === "string" ? outputData.plan_id : null,
    route: typeof outputData.route === "string" ? outputData.route : null,
    turn_phase: turnPhaseOf(outputData),
  };
}

/** Keeps acknowledgement and final phases distinct while allowing the final to reuse the existing AI row. */
export function shouldInsertAiMessage(existing: Array<{ sender_type?: string; metadata?: Record<string, unknown>; content_json?: Record<string, unknown> }>, phase: TurnPhase) {
  return !existing.some((message) => {
    if (message.sender_type !== "ai") return false;
    const storedPhase = (message.metadata?.turn_phase || message.content_json?.turn_phase) as TurnPhase | undefined;
    return (storedPhase || "final") === phase;
  });
}

export function acknowledgementToReplace(existing: Array<{ id?: string; sender_type?: string; metadata?: Record<string, unknown>; content_json?: Record<string, unknown> }>, phase: TurnPhase) {
  if (phase !== "final") return null;
  return existing.find((message) => message.sender_type === "ai" && (message.metadata?.turn_phase || message.content_json?.turn_phase) === "ack") || null;
}

/** Chat turns may hold the request open (executing / waiting_*); failures and cancels always win. */
export function resolveAssistantRequestStatus(
  callbackStatus: string,
  outputData: Record<string, unknown>,
): RequestStatus {
  if (callbackStatus === "failed") return "failed";
  if (callbackStatus === "cancelled") return "cancelled";
  const requested = outputData.request_status;
  return typeof requested === "string" && (assistantRequestStatuses as readonly string[]).includes(requested)
    ? requested as RequestStatus
    : "completed";
}

