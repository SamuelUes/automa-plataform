import { z } from "./validation.ts";

export const legacyContextBrokerOperations = [
  "get_context_snapshot",
  "search_emails",
  "get_email_thread",
  "search_messages",
  "list_email_drafts",
  "get_case_context",
  "search_cases",
  "list_case_delegations",
  "list_case_followups",
  "get_related_activity",
] as const;

/** Operations that only exist in conversation-context.v3 and always require user_id (role-scoped). */
export const scopedContextBrokerOperations = [
  "get_user_profile",
  "get_calendar_connections",
  "get_department_overview",
  "get_briefing",
  "get_case_bundle",
  "search_contacts",
  "list_calendar_events",
  "list_pending_work",
  "list_documents",
  "get_document",
  "get_orchestration_status",
] as const;

export const contextBrokerOperations = [...legacyContextBrokerOperations, ...scopedContextBrokerOperations] as const;

export type ContextBrokerOperation = typeof contextBrokerOperations[number];

const uuid = z.string().uuid();
const optionalUuid = uuid.nullable().optional();
const boundedLimit = z.number().int().min(1).max(100).optional();
const cursor = z.string().trim().min(1).max(500).optional();
const date = z.string().trim().min(1).max(100).optional();
const status = z.string().trim().min(1).max(100).optional();
const query = z.string().trim().min(1).max(500).optional();

const commonRequestFields = {
  organization_id: uuid,
  conversation_id: uuid,
  case_id: optionalUuid,
  request_id: uuid,
  user_id: uuid.optional(),
};

const scopedRequestFields = { ...commonRequestFields, user_id: uuid };

const snapshotParameters = z.object({
  limit: boundedLimit,
  analysis_ids: z.array(uuid).max(10).optional(),
  analysis_files: z.array(z.object({ id: uuid, name: z.string().max(255), size: z.number().int().positive().optional(), mime_type: z.string().max(160).optional() })).max(10).optional(),
  query_text: z.string().max(4000).optional(),
}).strict();

const searchEmailParameters = z.object({
  query: z.string().trim().min(1).max(500).optional(),
  status,
  direction: z.enum(["inbound", "outbound"]).optional(),
  mailbox: z.enum(["personal", "department", "all"]).optional(),
  from: date,
  to: date,
  limit: boundedLimit,
  cursor,
}).strict();

const emailThreadParameters = z.object({
  email_id: uuid.optional(),
  thread_id: uuid.optional(),
  limit: boundedLimit,
  cursor,
}).strict().refine((value: { email_id?: string; thread_id?: string }) => value.email_id !== undefined || value.thread_id !== undefined, {
  message: "email_id or thread_id is required",
});

const searchMessageParameters = z.object({
  query: z.string().trim().min(1).max(500).optional(),
  sender_type: z.string().trim().min(1).max(100).optional(),
  role: z.string().trim().min(1).max(100).optional(),
  channel: z.string().trim().min(1).max(100).optional(),
  all_my_conversations: z.boolean().optional(),
  from: date,
  to: date,
  limit: boundedLimit,
  cursor,
}).strict();

const emailDraftParameters = z.object({
  status,
  case_id: uuid.optional(),
  conversation_id: uuid.optional(),
  limit: boundedLimit,
  cursor,
}).strict();

const caseContextParameters = z.object({
  case_id: uuid.optional(),
  limit: boundedLimit,
}).strict();

const searchCaseParameters = z.object({
  query: z.string().trim().min(1).max(500).optional(),
  status,
  priority: z.enum(["low", "normal", "high", "urgent", "critical"]).optional(),
  assigned_to_me: z.boolean().optional(),
  department_id: uuid.optional(),
  from: date,
  to: date,
  limit: boundedLimit,
  cursor,
}).strict();

const caseListParameters = z.object({
  case_id: uuid.optional(),
  status,
  limit: boundedLimit,
  cursor,
}).strict();

const relatedActivityParameters = z.object({
  case_id: uuid.optional(),
  conversation_id: uuid.optional(),
  activity_type: z.string().trim().min(1).max(100).optional(),
  from: date,
  to: date,
  limit: boundedLimit,
  cursor,
}).strict();

const empty = z.object({}).strict();
const briefingParameters = z.object({ scope: z.enum(["me", "department"]).optional(), date }).strict();
const caseBundleParameters = z.object({ case_id: uuid, limit: boundedLimit }).strict();
const contactParameters = z.object({ query, limit: boundedLimit }).strict();
const calendarParameters = z.object({
  from: date,
  to: date,
  scope: z.enum(["me", "department"]).optional(),
  event_id: uuid.optional(),
  query,
  include_cancelled: z.boolean().optional(),
  cursor,
  limit: boundedLimit,
}).strict();
const pendingWorkParameters = z.object({ kind: z.enum(["approvals", "follow_ups", "delegations", "drafts", "all"]).optional(), limit: boundedLimit }).strict();
const documentListParameters = z.object({ kind: z.enum(["creations", "analyses"]).optional(), query, limit: boundedLimit }).strict();
const documentParameters = z.object({ kind: z.enum(["creations", "analyses"]), id: uuid }).strict();
const orchestrationStatusParameters = z.object({ plan_id: z.string().trim().min(1).max(200).optional(), limit: boundedLimit }).strict();

type RequestFields = typeof commonRequestFields;

const requestSchema = <TOperation extends ContextBrokerOperation, TParameters extends z.ZodTypeAny>(
  operation: TOperation,
  parameters: TParameters,
) => z.object({
  ...commonRequestFields,
  operation: z.literal(operation),
  parameters,
}).strict();

const scopedRequestSchema = <TOperation extends ContextBrokerOperation, TParameters extends z.ZodTypeAny>(
  operation: TOperation,
  parameters: TParameters,
) => z.object({
  ...scopedRequestFields,
  operation: z.literal(operation),
  parameters,
}).strict();

export const contextBrokerRequestSchema = z.discriminatedUnion("operation", [
  requestSchema("get_context_snapshot", snapshotParameters),
  requestSchema("search_emails", searchEmailParameters),
  requestSchema("get_email_thread", emailThreadParameters),
  requestSchema("search_messages", searchMessageParameters),
  requestSchema("list_email_drafts", emailDraftParameters),
  requestSchema("get_case_context", caseContextParameters),
  requestSchema("search_cases", searchCaseParameters),
  requestSchema("list_case_delegations", caseListParameters),
  requestSchema("list_case_followups", caseListParameters),
  requestSchema("get_related_activity", relatedActivityParameters),
  scopedRequestSchema("get_user_profile", empty),
  scopedRequestSchema("get_calendar_connections", empty),
  scopedRequestSchema("get_department_overview", empty),
  scopedRequestSchema("get_briefing", briefingParameters),
  scopedRequestSchema("get_case_bundle", caseBundleParameters),
  scopedRequestSchema("search_contacts", contactParameters),
  scopedRequestSchema("list_calendar_events", calendarParameters),
  scopedRequestSchema("list_pending_work", pendingWorkParameters),
  scopedRequestSchema("list_documents", documentListParameters),
  scopedRequestSchema("get_document", documentParameters),
  scopedRequestSchema("get_orchestration_status", orchestrationStatusParameters),
]);

export type ContextBrokerRequest = z.infer<typeof contextBrokerRequestSchema>;

export function parseContextBrokerRequest(input: unknown) {
  return contextBrokerRequestSchema.safeParse(input);
}

export function normalizeLimit(value: unknown, maximum: number): number {
  let numericValue: number;
  try {
    numericValue = Number(value);
  } catch {
    numericValue = Number.NaN;
  }

  const fallback = Number.isFinite(numericValue) && numericValue !== 0 ? numericValue : 20;
  const boundedMaximum = Math.max(Math.floor(Number(maximum) || 1), 1);
  return Math.min(Math.max(Math.floor(fallback), 1), boundedMaximum);
}

export type ContextBrokerRequestFields = RequestFields;
