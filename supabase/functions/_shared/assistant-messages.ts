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

export type AssistantDraftShape = {
  draft_id?: string;
  draft_version?: number;
  recipients?: string[];
  subject?: string;
  body?: string;
  caseId?: string | null;
  status?: string;
};

const ASSISTANT_DRAFT_ID_KEYS = ["draft_id", "draftId", "email_draft_id", "emailDraftId"];
const ASSISTANT_DRAFT_IDENTITY_KEYS = ["draftIdentity", "draft_identity"];
const ASSISTANT_DRAFT_OBJECT_KEYS = ["draft", "email_draft", "emailDraft"];
const ASSISTANT_DRAFT_SEARCH_KEYS = [...ASSISTANT_DRAFT_ID_KEYS, ...ASSISTANT_DRAFT_IDENTITY_KEYS, ...ASSISTANT_DRAFT_OBJECT_KEYS];

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function draftIdFromIdentity(identity: unknown): { draft_id?: string; draft_version?: number } {
  if (typeof identity !== "string") return {};
  const [id, version] = identity.split("@");
  if (!/^[0-9a-fA-F-]{36}$/.test(id)) return {};
  const parsed = Number.parseInt(version ?? "", 10);
  return { draft_id: id, draft_version: Number.isFinite(parsed) ? parsed : undefined };
}

function findDraftValue(value: unknown, depth = 0): unknown {
  if (depth > 6 || !value) return undefined;
  const record = asRecord(value);
  if (record) {
    for (const key of ASSISTANT_DRAFT_SEARCH_KEYS) {
      const candidate = record[key];
      if (typeof candidate === "string" && candidate.trim()) return candidate;
      if (asRecord(candidate)) return candidate;
    }
    for (const nested of Object.values(record)) {
      const found = findDraftValue(nested, depth + 1);
      if (found !== undefined) return found;
    }
    return undefined;
  }
  return undefined;
}

export function findAssistantDraftRef(outputData: unknown): Record<string, unknown> | null {
  if (!outputData) return null;
  const sources: unknown[] = [];
  const record = asRecord(outputData);
  if (record) {
    const taskResults = Array.isArray(record.task_results) ? record.task_results : [];
    sources.push(...[...taskResults].reverse());
    sources.push(record);
  } else if (Array.isArray(outputData)) {
    sources.push(...[...outputData].reverse());
  }
  for (const source of sources) {
    const found = findDraftValue(source);
    if (found === undefined) continue;
    if (typeof found === "string") {
      const identity = draftIdFromIdentity(found);
      return identity.draft_id ? identity : /^[0-9a-fA-F-]{36}$/.test(found) ? { draft_id: found } : { draft_identity: found };
    }
    const obj = asRecord(found);
    if (obj) return obj;
  }
  return null;
}

export function assistantDraftFromRow(row: Record<string, unknown>): AssistantDraftShape {
  const recipients = Array.isArray(row.recipients) ? row.recipients.filter((item): item is string => typeof item === "string") : undefined;
  const toList = recipients ?? [row.to_address, ...(Array.isArray(row.cc_addresses) ? row.cc_addresses : [])].filter((item): item is string => typeof item === "string");
  return {
    draft_id: typeof row.draft_id === "string" ? row.draft_id : typeof row.id === "string" ? row.id : undefined,
    draft_version: typeof row.draft_version === "number" ? row.draft_version : undefined,
    recipients: toList.length ? toList : undefined,
    subject: typeof row.subject === "string" ? row.subject : undefined,
    body: typeof row.body === "string" ? row.body : undefined,
    caseId: typeof row.case_id === "string" ? row.case_id : null,
    status: typeof row.status === "string" ? row.status : undefined,
  };
}

export async function hydrateAssistantDraft(
  admin: { from: (table: string) => unknown },
  organizationId: string,
  outputData: unknown,
): Promise<AssistantDraftShape | null> {
  const ref = findAssistantDraftRef(outputData);
  if (!ref) return null;
  const draftId = typeof ref.draft_id === "string" ? ref.draft_id : undefined;
  if (draftId) {
    const table = admin.from("email_drafts") as {
      select: (columns: string) => {
        eq: (column: string, value: string) => {
          eq: (column: string, value: string) => {
            maybeSingle: () => PromiseLike<{ data: Record<string, unknown> | null }>;
          };
        };
      };
    };
    const { data } = await table.select("*").eq("organization_id", organizationId).eq("id", draftId).maybeSingle();
    if (data) return { ...assistantDraftFromRow(data), ...(typeof ref.draft_version === "number" ? { draft_version: ref.draft_version } : {}) };
  }
  if (ref.subject || ref.body || ref.recipients || ref.to_address) return assistantDraftFromRow(ref);
  return null;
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
    return phase === "ack" || (storedPhase || "final") === phase;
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
