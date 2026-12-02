declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { cors } from "../_shared/cors.ts";
import { timingSafeEqual } from "../_shared/secrets.ts";
import {
  contextBrokerRequestSchema,
  normalizeLimit,
  type ContextBrokerRequest,
} from "../_shared/context-broker.ts";
import { AccessScopeError, publicProfile, resolveAccessScope, type AccessScope } from "../_shared/access-scope.ts";
import { buildCapabilityCatalog } from "../_shared/assistant-actions.ts";
import { recallMemories } from "../_shared/memory-store.ts";
import { supabaseQueryAdapter, type QueryAdapter, type QuerySpec } from "../_shared/query-adapter.ts";
import { BrokerError, composite, emptyResult, escapeLike, query, result, rows, trimRows } from "./broker-core.ts";
import {
  getCaseBundle,
  getDocument,
  getEmailThread,
  getOrchestrationStatus,
  listCalendarEvents,
  listDocuments,
  listPendingWork,
  loadVisibleCase,
  myConversationIds,
  searchCases,
  searchContacts,
  searchEmails,
} from "./operations/records.ts";
import { getBriefing, getCalendarConnections, getDepartmentOverview, getUserProfile, loadDepartment } from "./operations/workspace.ts";

export { BrokerError };
export type { QueryAdapter, QuerySpec };

type Conversation = { id: string; organization_id: string; case_id: string | null; user_id?: string | null } & Record<string, unknown>;

const MAX = {
  messages: 40, emails: 40, drafts: 20, delegations: 20, follow_ups: 20, actions: 30,
};

export async function resolveConversationScope(adapter: QueryAdapter, request: ContextBrokerRequest) {
  const found = await query(adapter, "conversations", {
    select: "id,organization_id,user_id,case_id,title,conversation_type,status,context,last_activity_at,updated_at,created_at",
    filters: [["id", "eq", request.conversation_id], ["organization_id", "eq", request.organization_id]],
    limit: 1,
  });
  const conversation = found[0] as Conversation | undefined;
  if (!conversation) throw new BrokerError("CONVERSATION_NOT_FOUND", "conversations", false);
  if (request.case_id && conversation.case_id !== request.case_id) {
    throw new BrokerError("CONVERSATION_CASE_MISMATCH", "conversations", false);
  }
  if (request.user_id && conversation.user_id !== request.user_id) {
    throw new BrokerError("CONVERSATION_NOT_OWNED", "conversations", false);
  }
  return conversation;
}

const EMAIL_DRAFT_SELECT = "id,organization_id,case_id,conversation_id,email_id,status,subject,body,metadata,created_at,updated_at";
const EMAIL_SNAPSHOT_SELECT = "id,organization_id,thread_id,case_id,direction,sender,recipients,subject,received_at,sent_at,created_at";
const EMAIL_SELECT = "id,organization_id,thread_id,case_id,direction,evaluation,sender,recipients,subject,body_text,received_at,sent_at,created_at,metadata";
const CASE_SELECT = "id,organization_id,case_number,title,description,status,priority,assigned_to,department_id,metadata,created_at,updated_at,resolved_at,closed_at";
const CASE_SEARCH_SELECT = "id,organization_id,case_number,title,description,status,priority,assigned_to,department_id,metadata,created_at,updated_at,resolved_at,closed_at";
const ACTION_SELECT = "id,organization_id,case_id,conversation_id,action_type,status,input_data,output_data,error_data,created_at,started_at,completed_at";

function draftFilters(request: ContextBrokerRequest, conversation: Conversation, caseId?: string | null): QuerySpec["filters"] {
  return [
    ["organization_id", "eq", request.organization_id],
    ["conversation_id", "eq", conversation.id],
    ...(caseId ? [["case_id", "eq", caseId] as [string, "eq", unknown]] : []),
  ];
}

async function loadRelatedDrafts(adapter: QueryAdapter, request: ContextBrokerRequest, conversation: Conversation, limit: number) {
  const byConversation = await query(adapter, "email_drafts", {
    select: EMAIL_DRAFT_SELECT,
    filters: draftFilters(request, conversation),
    order: [["created_at", false], ["id", false]],
    limit,
  });
  const byCase = conversation.case_id
    ? await query(adapter, "email_drafts", {
      select: EMAIL_DRAFT_SELECT,
      filters: [["organization_id", "eq", request.organization_id], ["case_id", "eq", conversation.case_id]],
      order: [["created_at", false], ["id", false]],
      limit,
    })
    : [];
  const merged = [...byConversation, ...byCase].filter((draft, index, all) => all.findIndex((candidate) => candidate.id === draft.id) === index).slice(0, limit);
  return result(merged, merged.length, limit, "email_drafts");
}

async function loadMessages(adapter: QueryAdapter, request: ContextBrokerRequest) {
  const p = request.parameters as Record<string, unknown>;
  const limit = normalizeLimit(p.limit, MAX.messages);
  const filters: QuerySpec["filters"] = [["conversation_id", "eq", request.conversation_id]];
  if (p.sender_type) filters.push(["sender_type", "eq", p.sender_type]);
  if (p.role) filters.push(["role", "eq", p.role]);
  if (p.channel) filters.push(["channel", "eq", p.channel]);
  if (p.from) filters.push(["created_at", "gte", p.from]);
  if (p.to) filters.push(["created_at", "lte", p.to]);
  if (p.query) filters.push(["content", "ilike", `%${escapeLike(String(p.query))}%`]);
  const data = await query(adapter, "messages", { select: "id,conversation_id,user_id,sender_type,role,channel,content,content_json,metadata,created_at", filters, order: [["created_at", false], ["id", false]], limit });
  return result(data.reverse(), data.length, limit, "messages");
}

async function loadEmails(adapter: QueryAdapter, request: ContextBrokerRequest) {
  const p = request.parameters as Record<string, unknown>; const limit = normalizeLimit(p.limit, MAX.emails);
  const filters: QuerySpec["filters"] = [["organization_id", "eq", request.organization_id]];
  if (request.case_id) filters.push(["case_id", "eq", request.case_id]);
  if (p.status) filters.push(["evaluation", "eq", p.status]);
  if (p.direction) filters.push(["direction", "eq", p.direction]);
  if (p.from) filters.push(["created_at", "gte", p.from]);
  if (p.to) filters.push(["created_at", "lte", p.to]);
  const order: Array<[string, boolean]> = [["created_at", false], ["id", false]];
  if (!p.query) {
    const data = await query(adapter, "emails", { select: EMAIL_SELECT, filters, order, limit });
    return result(data, data.length, limit, "emails");
  }
  const queryText = `%${escapeLike(String(p.query))}%`;
  const [bySubject, byBody] = await Promise.all([
    query(adapter, "emails", { select: EMAIL_SELECT, filters: [...filters, ["subject", "ilike", queryText]], order, limit }),
    query(adapter, "emails", { select: EMAIL_SELECT, filters: [...filters, ["body_text", "ilike", queryText]], order, limit }),
  ]);
  const data = [...bySubject, ...byBody].filter((email, index, all) => all.findIndex((candidate) => candidate.id === email.id) === index).slice(0, limit);
  return result(data, data.length, limit, "emails");
}

async function loadThread(adapter: QueryAdapter, request: ContextBrokerRequest) {
  const p = request.parameters as Record<string, unknown>; const limit = normalizeLimit(p.limit, MAX.emails);
  const target = p.email_id ? await query(adapter, "emails", { select: "id,organization_id,thread_id,case_id", filters: [["id", "eq", p.email_id], ["organization_id", "eq", request.organization_id]], limit: 1 }) : [];
  const threadId = p.thread_id || target[0]?.thread_id;
  if (!threadId) throw new BrokerError("EMAIL_NOT_FOUND", "emails", false);
  const filters: QuerySpec["filters"] = [["organization_id", "eq", request.organization_id], ["thread_id", "eq", threadId]];
  if (request.case_id) filters.push(["case_id", "eq", request.case_id]);
  const data = await query(adapter, "emails", { select: EMAIL_SELECT, filters, order: [["received_at", true], ["id", true]], limit });
  return result(data, data.length, limit, "emails");
}

async function loadSource(adapter: QueryAdapter, source: string, select: string, filters: QuerySpec["filters"], limit: number, order: Array<[string, boolean]> = [["created_at", false], ["id", false]], bounded = true) {
  const data = await query(adapter, source, { select, filters, order, limit });
  return result(data, bounded ? data.length : 0, limit, source);
}

function compactSnapshotSource(source: string, value: unknown) {
  if (!Array.isArray(value)) return value;
  if (source === "messages") return value.map((item) => {
    const row = item as Record<string, unknown>;
    return { id: row.id, sender_type: row.sender_type, role: row.role, channel: row.channel, content: typeof row.content === "string" ? row.content.slice(0, 2000) : row.content, created_at: row.created_at };
  });
  if (source === "email_drafts") return value.map((item) => {
    const row = item as Record<string, unknown>;
    return { id: row.id, case_id: row.case_id, conversation_id: row.conversation_id, email_id: row.email_id, status: row.status, subject: row.subject, created_at: row.created_at, updated_at: row.updated_at };
  });
  if (source === "actions") return value.map((item) => {
    const row = item as Record<string, unknown>;
    return { id: row.id, action_type: row.action_type, status: row.status, created_at: row.created_at, started_at: row.started_at, completed_at: row.completed_at };
  });
  return value;
}

export async function executeContextBroker(adapter: QueryAdapter, request: ContextBrokerRequest, conversation?: Conversation) {
  const scope = conversation || await resolveConversationScope(adapter, request);
  const p = request.parameters as Record<string, unknown>;
  if (typeof p.conversation_id === "string" && p.conversation_id !== scope.id) {
    throw new BrokerError("CONVERSATION_SCOPE_MISMATCH", "conversations", false);
  }
  if (request.user_id) return executeScopedOperation(adapter, request, scope, await resolveAccessScope(adapter, request.organization_id, request.user_id));
  const requestedCaseId = typeof p.case_id === "string" ? p.case_id : null;
  if (requestedCaseId && requestedCaseId !== scope.case_id) {
    throw new BrokerError("CONVERSATION_CASE_MISMATCH", "conversations", false);
  }
  return executeLegacyOperation(adapter, request, scope);
}

async function searchMyMessages(adapter: QueryAdapter, access: AccessScope, request: ContextBrokerRequest) {
  const p = request.parameters as Record<string, unknown>;
  const limit = normalizeLimit(p.limit, MAX.messages);
  const conversationIds = p.all_my_conversations === true ? await myConversationIds(adapter, access, 100) : [request.conversation_id];
  const filters: QuerySpec["filters"] = [["conversation_id", "in", conversationIds]];
  if (p.sender_type) filters.push(["sender_type", "eq", p.sender_type]);
  if (p.role) filters.push(["role", "eq", p.role]);
  if (p.from) filters.push(["created_at", "gte", p.from]);
  if (p.to) filters.push(["created_at", "lte", p.to]);
  if (p.query) filters.push(["content", "ilike", `%${escapeLike(String(p.query))}%`]);
  const data = await query(adapter, "messages", { select: "id,conversation_id,sender_type,role,content,created_at", filters, order: [["created_at", false], ["id", false]], limit });
  return result(trimRows(data.reverse(), { content: 1500 }), data.length, limit, "messages");
}

async function scopedSnapshot(adapter: QueryAdapter, request: ContextBrokerRequest, conversation: Conversation, access: AccessScope) {
  const p = request.parameters as Record<string, unknown>;
  const [base, caseBundle, extras] = await Promise.all([
    executeLegacyOperation(adapter, { ...request, parameters: { limit: 20, analysis_ids: p.analysis_ids, analysis_files: p.analysis_files } } as ContextBrokerRequest, conversation) as Promise<{ data: Record<string, unknown>; refs: unknown[]; coverage: { sources: string[]; loaded_sources: string[]; missing_sources: string[]; truncated_sources: string[]; truncated: boolean } }>,
    conversation.case_id ? getCaseBundle(adapter, access, conversation.case_id, conversation.id) : Promise.resolve(null),
    composite([
      ["department", loadDepartment(adapter, access)],
      ["memories", typeof p.query_text === "string" && p.query_text ? recallMemories(adapter, access, p.query_text, 8) : Promise.resolve([])],
      ["active_tasks", getOrchestrationStatus(adapter, access, conversation.id, {}, 20, true)],
    ]),
  ]);
  const caseData = caseBundle?.data || {};
  const context = base.data.context && typeof base.data.context === "object" ? base.data.context as Record<string, unknown> : null;
  const contentJson = context?.content_json && typeof context.content_json === "object" ? context.content_json as Record<string, unknown> : {};
  const profile = publicProfile(access);
  const sources = [...new Set([...base.coverage.sources, ...(caseBundle?.coverage.sources || []), ...extras.coverage.sources])];
  const loadedSources = [...new Set([...base.coverage.loaded_sources, ...(caseBundle?.coverage.loaded_sources || []), ...extras.coverage.loaded_sources])];
  const missingSources = [...new Set([...base.coverage.missing_sources, ...(caseBundle?.coverage.missing_sources || []), ...extras.coverage.missing_sources])];
  const truncatedSources = [...new Set([...base.coverage.truncated_sources, ...(caseBundle?.coverage.truncated_sources || []), ...extras.coverage.truncated_sources])];
  return {
    data: {
      ...base.data,
      ...caseData,
      ...extras.data,
      user_profile: profile,
      summary: contentJson.summary || null,
      capability_catalog: buildCapabilityCatalog(),
      now: new Date().toISOString(),
      timezone: profile.timezone,
    },
    refs: [...base.refs, ...(caseBundle?.refs || []), ...extras.refs],
    coverage: {
      status: missingSources.length || truncatedSources.length ? "PARTIAL" : "COMPLETE",
      sources,
      loaded_sources: loadedSources,
      missing_sources: missingSources,
      truncated: truncatedSources.length > 0,
      truncated_sources: truncatedSources,
    },
  };
}

async function executeScopedOperation(adapter: QueryAdapter, request: ContextBrokerRequest, conversation: Conversation, access: AccessScope) {
  const p = request.parameters as Record<string, unknown>;
  const limit = (maximum: number) => normalizeLimit(p.limit, maximum);
  switch (request.operation) {
    case "get_context_snapshot": return scopedSnapshot(adapter, request, conversation, access);
    case "get_user_profile": return getUserProfile(adapter, access);
    case "get_calendar_connections": return getCalendarConnections(adapter, access);
    case "get_department_overview": return getDepartmentOverview(adapter, access);
    case "get_briefing": return getBriefing(adapter, access, conversation.id, p);
    case "get_case_bundle": {
      const caseId = conversation.conversation_type === "case" ? conversation.case_id : String(p.case_id || "");
      if (!caseId || conversation.conversation_type === "case" && p.case_id && p.case_id !== caseId) {
        throw new BrokerError("CONVERSATION_CASE_MISMATCH", "conversations", false);
      }
      return getCaseBundle(adapter, access, caseId, conversation.id);
    }
    case "search_contacts": return searchContacts(adapter, access, p, limit(40));
    case "list_calendar_events": return listCalendarEvents(adapter, access, p, limit(50));
    case "list_pending_work": return listPendingWork(adapter, access, p, limit(30));
    case "list_documents": return listDocuments(adapter, access, p, limit(30));
    case "get_document": return getDocument(adapter, access, p as { kind: string; id: string });
    case "get_orchestration_status": return getOrchestrationStatus(adapter, access, conversation.id, p, limit(40));
    case "search_cases": return searchCases(adapter, access, p, limit(40));
    case "search_emails": return searchEmails(adapter, access, p, limit(MAX.emails), conversation.case_id);
    case "get_email_thread": return getEmailThread(adapter, access, p, limit(MAX.emails), conversation.case_id);
    case "search_messages": return searchMyMessages(adapter, access, request);
    default: {
      const caseId = typeof p.case_id === "string" ? p.case_id : conversation.case_id;
      if (caseId) await loadVisibleCase(adapter, access, caseId);
      return executeLegacyOperation(adapter, { ...request, case_id: caseId }, { ...conversation, case_id: caseId });
    }
  }
}

async function executeLegacyOperation(adapter: QueryAdapter, request: ContextBrokerRequest, scope: Conversation) {
  const p = request.parameters as Record<string, unknown>;
  switch (request.operation) {
    case "search_messages": return loadMessages(adapter, request);
    case "search_emails": return loadEmails(adapter, request);
    case "get_email_thread": return loadThread(adapter, request);
    case "list_email_drafts": {
      const draftFilters: QuerySpec["filters"] = [["organization_id", "eq", request.organization_id]];
      if (p.case_id || request.case_id) draftFilters.push(["case_id", "eq", p.case_id || request.case_id]);
      if (p.conversation_id) draftFilters.push(["conversation_id", "eq", p.conversation_id]);
      if (!p.case_id && !request.case_id && !p.conversation_id) draftFilters.push(["conversation_id", "eq", scope.id]);
      if (p.status) draftFilters.push(["status", "eq", p.status]);
      return loadSource(adapter, "email_drafts", EMAIL_DRAFT_SELECT, draftFilters, normalizeLimit(p.limit, MAX.drafts));
    }
    case "list_case_delegations": return loadSource(adapter, "delegations", "id,organization_id,case_id,assigned_to,assigned_by,department_id,reason,status,metadata,created_at,completed_at", [["organization_id", "eq", request.organization_id], ["case_id", "eq", p.case_id || scope.case_id], ...(p.status ? [["status", "eq", p.status] as [string, "eq", unknown]] : [])], normalizeLimit(p.limit, MAX.delegations));
    case "list_case_followups": return loadSource(adapter, "follow_ups", "id,organization_id,case_id,scheduled_for,reason,status,attempt_count,metadata,created_at,completed_at", [["organization_id", "eq", request.organization_id], ["case_id", "eq", p.case_id || scope.case_id], ...(p.status ? [["status", "eq", p.status] as [string, "eq", unknown]] : [])], normalizeLimit(p.limit, MAX.follow_ups), [["scheduled_for", true], ["id", true]]);
    case "search_cases": {
      const limit = normalizeLimit(p.limit, 40);
      const filters: QuerySpec["filters"] = [["organization_id", "eq", request.organization_id]];
      if (p.status) filters.push(["status", "eq", p.status]);
      if (p.query) filters.push(["title", "ilike", `%${escapeLike(String(p.query))}%`]);
      return loadSource(adapter, "cases", CASE_SEARCH_SELECT, filters, limit);
    }
    case "get_case_context": {
      const caseId = p.case_id || scope.case_id;
      if (!caseId) return { data: null, refs: [], coverage: { status: "COMPLETE", missing_sources: [], truncated: false, sources: [] } };
      return loadSource(adapter, "cases", "id,organization_id,case_number,title,description,status,priority,assigned_to,department_id,metadata,created_at,updated_at,resolved_at,closed_at", [["organization_id", "eq", request.organization_id], ["id", "eq", caseId]], 1, [["created_at", false], ["id", false]], false);
    }
    case "get_related_activity": return loadSource(adapter, "actions", "id,organization_id,case_id,conversation_id,action_type,status,input_data,output_data,error_data,created_at,started_at,completed_at", [["organization_id", "eq", request.organization_id], ...(scope.case_id || p.case_id ? [["case_id", "eq", p.case_id || scope.case_id] as [string, "eq", unknown]] : []), ...(p.conversation_id || request.conversation_id ? [["conversation_id", "eq", p.conversation_id || request.conversation_id] as [string, "eq", unknown]] : [])], normalizeLimit(p.limit, MAX.actions));
    case "get_context_snapshot": {
      const limit = normalizeLimit(p.limit, 12);
      const relatedLimit = Math.min(limit, 12);
      const documentRefs = Array.isArray(p.analysis_files)
        ? p.analysis_files.map((file: Record<string, unknown>) => ({ id: file.id, name: file.name, size: file.size || null, mime_type: file.mime_type || null }))
        : Array.isArray(p.analysis_ids) ? p.analysis_ids.map((id: string) => ({ id })) : [];
      const sources = ["messages", "context", "case", "cases", "emails", "email_drafts", "delegations", "follow_ups", "actions", "documents"];
      const loaders: Array<[string, Promise<unknown>]> = [
        ["messages", loadSource(adapter, "messages", "id,conversation_id,user_id,sender_type,role,channel,content,created_at", [["conversation_id", "eq", request.conversation_id]], Math.min(limit, MAX.messages), [["created_at", false], ["id", false]])],
        ["context", loadSource(adapter, "context", "id,organization_id,conversation_id,case_id,context_type,content_json,version,created_at,updated_at", [["organization_id", "eq", request.organization_id], ["conversation_id", "eq", request.conversation_id]], 1, [["created_at", false], ["id", false]], false)],
        ["case", scope.case_id ? loadSource(adapter, "cases", CASE_SELECT, [["organization_id", "eq", request.organization_id], ["id", "eq", scope.case_id]], 1, [["created_at", false], ["id", false]], false) : Promise.resolve(emptyResult("case"))],
        ["cases", Promise.resolve(emptyResult("cases"))],
        ["emails", scope.case_id ? loadSource(adapter, "emails", EMAIL_SNAPSHOT_SELECT, [["organization_id", "eq", request.organization_id], ["case_id", "eq", scope.case_id]], relatedLimit, [["created_at", false], ["id", false]]) : Promise.resolve(emptyResult("emails"))],
        ["email_drafts", loadRelatedDrafts(adapter, request, scope, Math.min(relatedLimit, MAX.drafts))],
        ["delegations", scope.case_id ? loadSource(adapter, "delegations", "id,organization_id,case_id,assigned_to,assigned_by,department_id,reason,status,metadata,created_at,completed_at", [["organization_id", "eq", request.organization_id], ["case_id", "eq", scope.case_id]], Math.min(relatedLimit, MAX.delegations)) : Promise.resolve(emptyResult("delegations"))],
        ["follow_ups", scope.case_id ? loadSource(adapter, "follow_ups", "id,organization_id,case_id,scheduled_for,reason,status,attempt_count,metadata,created_at,completed_at", [["organization_id", "eq", request.organization_id], ["case_id", "eq", scope.case_id]], Math.min(relatedLimit, MAX.follow_ups)) : Promise.resolve(emptyResult("follow_ups"))],
        ["actions", loadSource(adapter, "actions", ACTION_SELECT, [["organization_id", "eq", request.organization_id], ["conversation_id", "eq", request.conversation_id]], Math.min(relatedLimit, MAX.actions))],
        ["documents", Promise.resolve(result(documentRefs, documentRefs.length, 10, "documents"))],
      ];
      const settled = await Promise.allSettled(loaders.map(([, promise]) => promise));
      const output: Record<string, unknown> = { conversation: scope, messages: [], context: null, case: null, cases: [], emails: [], email_drafts: [], delegations: [], follow_ups: [], actions: [], documents: [] };
      const refs: unknown[] = [];
      const missing: string[] = [];
      const truncated: string[] = [];
      const loaded: string[] = [];
      settled.forEach((item, index) => {
        const source = sources[index];
        if (item.status === "rejected") {
          missing.push(source);
          return;
        }
        const sourceResult = item.value as { data: unknown; refs?: unknown[]; coverage: { truncated: boolean } };
        output[source] = source === "case" || source === "context" ? rows(sourceResult.data)[0] || null : compactSnapshotSource(source, sourceResult.data);
        refs.push(...(sourceResult.refs || []));
        loaded.push(source);
        if (sourceResult.coverage.truncated) truncated.push(source);
      });
      if (documentRefs.length) {
        const currentContext = output.context && typeof output.context === "object" && !Array.isArray(output.context) ? output.context as Record<string, unknown> : {};
        output.context = { ...currentContext, document_refs: documentRefs, analysis_files: documentRefs };
      }
      return {
        data: output,
        refs,
        coverage: {
          status: missing.length || truncated.length ? "PARTIAL" : "COMPLETE",
          sources,
          loaded_sources: loaded,
          missing_sources: missing,
          truncated: truncated.length > 0,
          truncated_sources: truncated,
        },
      };
    }
    default:
      throw new BrokerError("USER_ID_REQUIRED", "request", false);
  }
}

const notFoundCodes = new Set(["CONVERSATION_NOT_FOUND", "CONVERSATION_NOT_OWNED", "CASE_NOT_FOUND", "EMAIL_NOT_FOUND", "DOCUMENT_NOT_FOUND", "CALENDAR_EVENT_NOT_FOUND"]);

export function brokerErrorStatus(code: string) {
  if (notFoundCodes.has(code)) return 404;
  if (["USER_NOT_IN_ORGANIZATION", "USER_INACTIVE"].includes(code)) return 403;
  if (["CONVERSATION_CASE_MISMATCH", "CONVERSATION_SCOPE_MISMATCH", "USER_ID_REQUIRED", "INVALID_CALENDAR_RANGE", "INVALID_CALENDAR_CURSOR"].includes(code)) return 422;
  return 500;
}

export async function handleContextBroker(req: Request, adapter?: QueryAdapter): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  const expectedSecret = Deno.env.get("N8N_INGRESS_SECRET");
  if (!expectedSecret || !timingSafeEqual(req.headers.get("x-prologistica-secret"), expectedSecret)) return Response.json({ error: { code: "UNAUTHORIZED", source: "request", retryable: false } }, { status: 401, headers: cors(req) });
  if (req.method !== "POST") return Response.json({ error: { code: "METHOD_NOT_ALLOWED", source: "request", retryable: false } }, { status: 405, headers: cors(req) });
  try {
    const parsed = contextBrokerRequestSchema.safeParse(await req.json());
    if (!parsed.success) return Response.json({ error: { code: "INVALID_CONTEXT_REQUEST", source: "request", retryable: false, details: parsed.error.flatten() } }, { status: 422, headers: cors(req) });
    const queryAdapter = adapter && typeof adapter.query === "function"
      ? adapter
      : supabaseQueryAdapter(createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!));
    const response = await executeContextBroker(queryAdapter, parsed.data);
    return Response.json({ ...response, request_id: parsed.data.request_id }, { headers: { ...cors(req), "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof SyntaxError) {
      return Response.json({ error: { code: "INVALID_CONTEXT_REQUEST", source: "request", retryable: false } }, { status: 422, headers: cors(req) });
    }
    const e = error instanceof BrokerError
      ? error
      : error instanceof AccessScopeError
      ? new BrokerError(error.code, "users", error.code === "SCOPE_QUERY_FAILED")
      : new BrokerError(
        "BROKER_FAILURE",
        "broker",
        true,
        error instanceof Error ? error.message.slice(0, 240) : String(error).slice(0, 240),
      );
    console.error("CONTEXT_BROKER_FAILURE", {
      code: e.code,
      source: e.source,
      message: e.message.slice(0, 240),
    });
    const status = brokerErrorStatus(e.code);
    const publicCode = e.code === "CONVERSATION_NOT_OWNED" ? "CONVERSATION_NOT_FOUND" : e.code;
    return Response.json({ error: { code: publicCode, source: e.source, retryable: e.retryable } }, { status, headers: cors(req) });
  }
}

if (import.meta.main) Deno.serve(handleContextBroker);
