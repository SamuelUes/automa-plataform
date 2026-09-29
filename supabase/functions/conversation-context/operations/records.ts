import { canSeeCase, caseVisibilityFilters, emailVisibilityFilters, type AccessScope } from "../../_shared/access-scope.ts";
import { NO_ROWS, type QueryAdapter, type QueryFilter } from "../../_shared/query-adapter.ts";
import { BrokerError, composite, orSafe, query, result, trimJson, trimRows, trimText } from "../broker-core.ts";

export const CASE_SELECT = "id,organization_id,case_number,title,description,status,priority,contact_id,assigned_to,department_id,metadata,created_at,updated_at,resolved_at,closed_at";
const CASE_LIST_SELECT = "id,case_number,title,status,priority,assigned_to,department_id,updated_at,created_at";
const TERMINAL_CASE_STATUSES = "resolved,closed,cancelled";
const MAX_VISIBLE_CASES = 200;

function inFilter(column: string, ids: string[]): QueryFilter {
  return ids.length ? [column, "in", ids] : NO_ROWS;
}

export async function loadVisibleCase(adapter: QueryAdapter, scope: AccessScope, caseId: string) {
  const [caseRow] = await query(adapter, "cases", {
    select: CASE_SELECT,
    filters: [["organization_id", "eq", scope.organizationId], ["id", "eq", caseId]],
    limit: 1,
  });
  if (!caseRow || !canSeeCase(scope, caseRow)) throw new BrokerError("CASE_NOT_FOUND", "cases", false);
  return caseRow;
}

export async function visibleCaseIds(adapter: QueryAdapter, scope: AccessScope, options: { openOnly?: boolean; departmentOnly?: boolean } = {}) {
  const filters: QueryFilter[] = [["organization_id", "eq", scope.organizationId], ...caseVisibilityFilters(scope)];
  if (options.departmentOnly && scope.departmentId) filters.push(["department_id", "eq", scope.departmentId]);
  if (options.openOnly) filters.push(["or", "or", `status.not.in.(${TERMINAL_CASE_STATUSES})`]);
  const data = await query(adapter, "cases", { select: "id", filters, order: [["updated_at", false]], limit: MAX_VISIBLE_CASES });
  return data.map((row) => String(row.id));
}

export async function myConversationIds(adapter: QueryAdapter, scope: AccessScope, limit = 100) {
  const data = await query(adapter, "conversations", {
    select: "id",
    filters: [["organization_id", "eq", scope.organizationId], ["user_id", "eq", scope.userId]],
    order: [["updated_at", false]],
    limit,
  });
  return data.map((row) => String(row.id));
}

export async function getCaseBundle(adapter: QueryAdapter, scope: AccessScope, caseId: string) {
  const caseRow = await loadVisibleCase(adapter, scope, caseId);
  const org: QueryFilter = ["organization_id", "eq", scope.organizationId];
  const byCase: QueryFilter = ["case_id", "eq", caseId];
  const bundle = await composite([
    ["emails", query(adapter, "emails", { 
      select: "id,thread_id,direction,sender,recipients,subject,body_text,evaluation,received_at,sent_at", 
      filters: [org, byCase], 
      order: [["received_at", false]], 
      limit: 20 
    }).then((data) => trimRows(data, { body_text: 800 }))],
    ["email_drafts", query(adapter, "email_drafts", { 
      select: "id,email_id,status,subject,body,to_address,created_at,updated_at", 
      filters: [org, byCase], 
      order: [["created_at", false]], 
      limit: 10 
    }).then((data) => trimRows(data, { body: 1200 }))],
    ["delegations", query(adapter, "delegations", { 
      select: "id,assigned_to,assigned_by,department_id,reason,status,created_at,completed_at", 
      filters: [org, byCase], 
      order: [["created_at", false]], 
      limit: 10 
    })],
    ["follow_ups", query(adapter, "follow_ups", { 
      select: "id,scheduled_for,reason,status,attempt_count,completed_at", 
      filters: [org, byCase], 
      order: [["scheduled_for", true]], 
      limit: 10 
    })],
    ["approvals", query(adapter, "approvals", { 
      select: "id,status,requested_from,comment,decision,requested_at,responded_at", 
      filters: [org, byCase], 
      order: [["requested_at", false]], 
      limit: 10 
    }).then((data) => data.map((row) => ({ ...row, decision: trimJson(row.decision, 1200) })))],
    ["evaluations", query(adapter, "evaluations", { 
      select: "id,evaluation_type,decision,confidence,priority,requires_human,requires_approval,reasoning,created_at", 
      filters: [org, byCase], 
      order: [["created_at", false]], 
      limit: 5 
    }).then((data) => trimRows(data, { reasoning: 1500 }))],
    ["actions", query(adapter, "actions", { 
      select: "id,action_type,status,created_at,completed_at", 
      filters: [org, byCase], 
      order: [["created_at", false]], 
      limit: 20 
    })],
    ["contact", caseRow.contact_id ? query(adapter, "contacts", { select: "id,name,email,phone,company", filters: [org, ["id", "eq", caseRow.contact_id]], limit: 1 }).then((data) => data[0] || null) : Promise.resolve(null)],
  ]);
  return { ...bundle, data: { case: { ...caseRow, description: trimText(caseRow.description, 4000) }, ...bundle.data }, refs: [{ type: "case", id: caseId }] };
}

export async function searchCases(adapter: QueryAdapter, scope: AccessScope, p: Record<string, unknown>, limit: number) {
  const filters: QueryFilter[] = [["organization_id", "eq", scope.organizationId], ...caseVisibilityFilters(scope)];
  if (p.status) filters.push(["status", "eq", p.status]);
  if (p.priority) filters.push(["priority", "eq", p.priority]);
  if (p.assigned_to_me) filters.push(["assigned_to", "eq", scope.userId]);
  if (p.department_id) filters.push(["department_id", "eq", p.department_id]);
  if (p.from) filters.push(["updated_at", "gte", p.from]);
  if (p.to) filters.push(["updated_at", "lte", p.to]);
  if (p.query) {
    const term = orSafe(String(p.query));
    const numeric = /^\d{1,12}$/.test(term) ? `,case_number.eq.${term}` : "";
    filters.push(["or", "or", `title.ilike.%${term}%,description.ilike.%${term}%${numeric}`]);
  }
  const data = await query(adapter, "cases", { select: `${CASE_LIST_SELECT},description`, filters, order: [["updated_at", false], ["id", false]], limit });
  return result(trimRows(data, { description: 300 }), data.length, limit, "cases");
}

export async function searchEmails(adapter: QueryAdapter, scope: AccessScope, p: Record<string, unknown>, limit: number, caseId: string | null) {
  const filters: QueryFilter[] = [["organization_id", "eq", scope.organizationId]];
  if (caseId) {
    await loadVisibleCase(adapter, scope, caseId);
    filters.push(["case_id", "eq", caseId]);
  } else {
    filters.push(...emailVisibilityFilters(scope, (p.mailbox as "personal" | "department" | "all" | undefined) || "all"));
  }
  if (p.status) filters.push(["evaluation", "eq", p.status]);
  if (p.direction) filters.push(["direction", "eq", p.direction]);
  if (p.from) filters.push(["received_at", "gte", p.from]);
  if (p.to) filters.push(["received_at", "lte", p.to]);
  if (p.query) {
    const term = orSafe(String(p.query));
    filters.push(["or", "or", `subject.ilike.%${term}%,body_text.ilike.%${term}%`]);
  }
  const data = await query(adapter, "emails", {
    select: "id,thread_id,case_id,direction,evaluation,sender,recipients,subject,body_text,received_at,sent_at,email_connection_id,department_id",
    filters,
    order: [["received_at", false], ["id", false]],
    limit,
  });
  return result(trimRows(data, { body_text: 600 }), data.length, limit, "emails");
}

export async function getEmailThread(adapter: QueryAdapter, scope: AccessScope, p: Record<string, unknown>, limit: number) {
  const visibility = emailVisibilityFilters(scope, "all");
  const org: QueryFilter = ["organization_id", "eq", scope.organizationId];
  let threadId = typeof p.thread_id === "string" ? p.thread_id : null;
  if (!threadId && typeof p.email_id === "string") {
    const [target] = await query(adapter, "emails", { 
      select: "id,thread_id,case_id,department_id,email_connection_id", 
      filters: [org, ["id", "eq", p.email_id]], 
      limit: 1 
    });
    if (!target) throw new BrokerError("EMAIL_NOT_FOUND", "emails", false);
    threadId = typeof target.thread_id === "string" ? target.thread_id : null;
    if (!threadId) {
      const single = await query(adapter, "emails", { 
        select: "id,thread_id,case_id,direction,sender,recipients,subject,body_text,received_at,sent_at", 
        filters: [org, ["id", "eq", p.email_id], ...visibility], 
        limit: 1 
      });
      if (!single.length) throw new BrokerError("EMAIL_NOT_FOUND", "emails", false);
      return result(trimRows(single, { body_text: 6000 }), 1, limit, "emails");
    }
  }
  if (!threadId) throw new BrokerError("EMAIL_NOT_FOUND", "emails", false);
  const data = await query(adapter, "emails", {
    select: "id,thread_id,case_id,direction,sender,recipients,subject,body_text,received_at,sent_at",
    filters: [org, ["thread_id", "eq", threadId], ...visibility],
    order: [["received_at", true], ["id", true]],
    limit,
  });
  if (!data.length) throw new BrokerError("EMAIL_NOT_FOUND", "emails", false);
  return result(trimRows(data, { body_text: 4000 }), data.length, limit, "emails");
}

export async function searchContacts(adapter: QueryAdapter, scope: AccessScope, p: Record<string, unknown>, limit: number) {
  const filters: QueryFilter[] = [["organization_id", "eq", scope.organizationId]];
  if (p.query) {
    const term = orSafe(String(p.query));
    filters.push(["or", "or", `name.ilike.%${term}%,email.ilike.%${term}%,company.ilike.%${term}%,phone.ilike.%${term}%`]);
  }
  const data = await query(adapter, "contacts", { 
    select: "id,name,email,phone,company,updated_at", 
    filters, 
    order: [["name", true]], 
    limit 
  });
  return result(data, data.length, limit, "contacts");
}

export async function listCalendarEvents(adapter: QueryAdapter, scope: AccessScope, p: Record<string, unknown>, limit: number) {
  const org: QueryFilter = ["organization_id", "eq", scope.organizationId];
  const includeDepartment = p.scope === "department" || scope.departmentId !== null;
  const departmentCondition = scope.level === "organization" && p.scope === "department"
    ? "calendar_type.eq.department"
    : scope.departmentId && includeDepartment ? `and(calendar_type.eq.department,department_id.eq.${scope.departmentId})` : null;
  const calendarConditions = [p.scope === "department" ? null : `and(calendar_type.eq.personal,user_id.eq.${scope.userId})`, departmentCondition].filter(Boolean);
  const connectionConditions = [p.scope === "department" ? null : `and(owner_type.eq.personal,user_id.eq.${scope.userId})`, departmentCondition?.replace("calendar_type.eq.department", "owner_type.eq.department")].filter(Boolean);
  const [calendars, connections] = await Promise.all([
    calendarConditions.length ? query(adapter, "calendars", { select: "id", filters: [org, ["or", "or", calendarConditions.join(",")]], limit: 50 }) : Promise.resolve([]),
    connectionConditions.length ? query(adapter, "calendar_connections", { select: "id", filters: [org, ["or", "or", connectionConditions.join(",")]], limit: 50 }) : Promise.resolve([]),
  ]);
  const calendarIds = calendars.map((row) => String(row.id));
  const connectionIds = connections.map((row) => String(row.id));
  const sourceConditions = [
    calendarIds.length ? `calendar_id.in.(${calendarIds.join(",")})` : null,
    connectionIds.length ? `connection_id.in.(${connectionIds.join(",")})` : null,
  ].filter(Boolean);
  if (!sourceConditions.length) return result([], 0, limit, "calendar_events");
  const from = typeof p.from === "string" ? p.from : new Date().toISOString();
  const to = typeof p.to === "string" ? p.to : new Date(Date.now() + 7 * 86_400_000).toISOString();
  const data = await query(adapter, "calendar_events", {
    select: "id,title,description,start_at,end_at,all_day,time_zone,location,status,attendees,meeting_url,case_id,calendar_id,connection_id,event_type",
    filters: [org, ["or", "or", sourceConditions.join(",")], ["start_at", "gte", from], ["start_at", "lte", to], ["status", "neq", "cancelled"]],
    order: [["start_at", true]],
    limit,
  });
  return result(trimRows(data, { description: 500 }), data.length, limit, "calendar_events");
}

export async function listPendingWork(adapter: QueryAdapter, scope: AccessScope, p: Record<string, unknown>, limit: number) {
  const kind = typeof p.kind === "string" ? p.kind : "all";
  const org: QueryFilter = ["organization_id", "eq", scope.organizationId];
  const caseIds = await visibleCaseIds(adapter, scope, { openOnly: true });
  const loaders: Array<[string, Promise<unknown>]> = [];
  if (kind === "all" || kind === "approvals") {
    loaders.push(["approvals", query(adapter, "approvals", {
      select: "id,case_id,action_id,requested_from,status,comment,decision,requested_at",
      filters: [org, ["status", "eq", "pending"], ["or", "or", [`requested_from.eq.${scope.userId}`, caseIds.length ? `case_id.in.(${caseIds.join(",")})` : null].filter(Boolean).join(",")]],
      order: [["requested_at", false]],
      limit,
    }).then((data) => data.map((row) => ({ ...row, decision: trimJson(row.decision, 600) })))]);
  }
  if (kind === "all" || kind === "follow_ups") {
    loaders.push(["follow_ups", query(adapter, "follow_ups", { select: "id,case_id,scheduled_for,reason,status,attempt_count", filters: [org, ["status", "eq", "pending"], inFilter("case_id", caseIds)], order: [["scheduled_for", true]], limit })]);
  }
  if (kind === "all" || kind === "delegations") {
    loaders.push(["delegations", query(adapter, "delegations", { select: "id,case_id,assigned_to,assigned_by,department_id,reason,status,created_at", filters: [org, ["completed_at", "is", null], inFilter("case_id", caseIds)], order: [["created_at", false]], limit })]);
  }
  if (kind === "all" || kind === "drafts") {
    const conversations = await myConversationIds(adapter, scope, 50);
    const draftConditions = [caseIds.length ? `case_id.in.(${caseIds.join(",")})` : null, conversations.length ? `conversation_id.in.(${conversations.join(",")})` : null].filter(Boolean);
    loaders.push(["drafts", draftConditions.length
      ? query(adapter, "email_drafts", { select: "id,case_id,email_id,status,subject,to_address,created_at", filters: [org, ["or", "or", "status.not.in.(sent,discarded,cancelled)"], ["or", "or", draftConditions.join(",")]], order: [["created_at", false]], limit })
      : Promise.resolve([])]);
  }
  return composite(loaders);
}

export async function listDocuments(adapter: QueryAdapter, scope: AccessScope, p: Record<string, unknown>, limit: number) {
  const org: QueryFilter = ["organization_id", "eq", scope.organizationId];
  const term = typeof p.query === "string" ? orSafe(p.query) : null;
  const loaders: Array<[string, Promise<unknown>]> = [];
  if (p.kind !== "analyses") {
    const caseIds = await visibleCaseIds(adapter, scope);
    const ownership = [`created_by.eq.${scope.userId}`, caseIds.length ? `case_id.in.(${caseIds.join(",")})` : null].filter(Boolean).join(",");
    loaders.push(["creations", query(adapter, "creations", {
      select: "id,title,creation_type,status,mime_type,byte_size,case_id,conversation_id,created_at,completed_at",
      filters: [org, ["or", "or", ownership], ...(term ? [["title", "ilike", `%${term}%`] as QueryFilter] : [])],
      order: [["created_at", false]],
      limit,
    })]);
  }
  if (p.kind !== "creations") {
    loaders.push(["analyses", query(adapter, "document_analyses", {
      select: "id,original_name,mime_type,byte_size,processing_status,conversation_id,created_at,completed_at",
      filters: [org, ["uploaded_by", "eq", scope.userId], ...(term ? [["original_name", "ilike", `%${term}%`] as QueryFilter] : [])],
      order: [["created_at", false]],
      limit,
    })]);
  }
  return composite(loaders);
}

export async function getDocument(adapter: QueryAdapter, scope: AccessScope, p: { kind: string; id: string }) {
  const org: QueryFilter = ["organization_id", "eq", scope.organizationId];
  if (p.kind === "analyses") {
    const [row] = await query(adapter, "document_analyses", { select: "id,original_name,mime_type,processing_status,analysis_request,extracted_metadata,analysis_result,error_data,created_at,completed_at", filters: [org, ["id", "eq", p.id], ["uploaded_by", "eq", scope.userId]], limit: 1 });
    if (!row) throw new BrokerError("DOCUMENT_NOT_FOUND", "document_analyses", false);
    return result({ ...row, analysis_result: trimJson(row.analysis_result, 10000), extracted_metadata: trimJson(row.extracted_metadata, 2000) }, 1, 2, "document_analyses", [{ type: "document_analysis", id: p.id }]);
  }
  const [row] = await query(adapter, "creations", { select: "id,title,creation_type,status,prompt,output_json,mime_type,byte_size,case_id,created_by,created_at,completed_at", filters: [org, ["id", "eq", p.id]], limit: 1 });
  if (!row) throw new BrokerError("DOCUMENT_NOT_FOUND", "creations", false);
  if (row.created_by !== scope.userId) {
    if (!row.case_id) throw new BrokerError("DOCUMENT_NOT_FOUND", "creations", false);
    await loadVisibleCase(adapter, scope, String(row.case_id));
  }
  return result({ ...row, prompt: trimText(row.prompt, 2000), output_json: trimJson(row.output_json, 10000) }, 1, 2, "creations", [{ type: "creation", id: p.id }]);
}

export async function getOrchestrationStatus(adapter: QueryAdapter, scope: AccessScope, conversationId: string, p: Record<string, unknown>, limit: number, activeOnly = false) {
  const filters: QueryFilter[] = [["organization_id", "eq", scope.organizationId], ["conversation_id", "eq", conversationId]];
  if (typeof p.plan_id === "string") filters.push(["plan_id", "eq", p.plan_id]);
  if (activeOnly) filters.push(["or", "or", "status.in.(planned,ready,dispatched,running,waiting_approval,waiting_dependency,retrying)"]);
  const data = await query(adapter, "assistant_orchestration_tasks", {
    select: "plan_id,task_id,action_type,status,depends_on,confirmation_status,confirmation_expires_at,result_data,error_data,created_at,completed_at",
    filters,
    order: [["created_at", false]],
    limit,
  });
  const plans = new Map<string, Record<string, unknown>[]>();
  for (const row of data) {
    const key = String(row.plan_id);
    plans.set(key, [...(plans.get(key) || []), { ...row, result_data: trimJson(row.result_data, 1500), error_data: trimJson(row.error_data, 600) }]);
  }
  return result([...plans.entries()].map(([plan_id, tasks]) => ({ plan_id, tasks })), data.length, limit, "assistant_orchestration_tasks");
}
