import { caseVisibilityFilters, emailVisibilityFilters, publicProfile, type AccessScope } from "../../_shared/access-scope.ts";
import type { QueryAdapter, QueryFilter } from "../../_shared/query-adapter.ts";
import { composite, query } from "../broker-core.ts";
import { getOrchestrationStatus, listCalendarEvents, listPendingWork, myConversationIds } from "./records.ts";

const OPEN_CASES = "status.not.in.(resolved,closed,cancelled)";

function countBy(rows: Record<string, unknown>[], field: string) {
  return rows.reduce((counts: Record<string, number>, row) => {
    const key = String(row[field] ?? "sin_valor");
    counts[key] = (counts[key] || 0) + 1;
    return counts;
  }, {});
}

export async function loadDepartment(adapter: QueryAdapter, scope: AccessScope) {
  if (!scope.departmentId) return null;
  const [department] = await query(adapter, "departments", {
    select: "id,name,description,email,is_active",
    filters: [["organization_id", "eq", scope.organizationId], ["id", "eq", scope.departmentId]],
    limit: 1,
  });
  return department || null;
}

export async function getUserProfile(adapter: QueryAdapter, scope: AccessScope) {
  const org: QueryFilter = ["organization_id", "eq", scope.organizationId];
  const ownership = [`and(owner_type.eq.personal,user_id.eq.${scope.userId})`, scope.departmentId ? `and(owner_type.eq.department,department_id.eq.${scope.departmentId})` : null].filter(Boolean).join(",");
  const profile = await composite([
    ["department", loadDepartment(adapter, scope)],
    ["organization", query(adapter, "organizations", { select: "id,name,settings", filters: [["id", "eq", scope.organizationId]], limit: 1 }).then((data) => {
      const row = data[0];
      const settings = row?.settings && typeof row.settings === "object" ? row.settings as Record<string, unknown> : {};
      return row ? { id: row.id, name: row.name, timezone: typeof settings.timezone === "string" ? settings.timezone : null } : null;
    })],
    ["mailboxes", query(adapter, "email_connections", { select: "id,owner_type,department_id,provider,provider_account_email,status,last_synced_at", filters: [org, ["or", "or", ownership]], limit: 20 })],
    ["calendars", query(adapter, "calendar_connections", { select: "id,owner_type,department_id,provider,provider_account_email,status,last_synced_at", filters: [org, ["or", "or", ownership]], limit: 20 })],
  ]);
  return { ...profile, data: { user: publicProfile(scope), ...profile.data } };
}

export async function getCalendarConnections(adapter: QueryAdapter, scope: AccessScope) {
  const ownership = [`and(owner_type.eq.personal,user_id.eq.${scope.userId})`, scope.departmentId ? `and(owner_type.eq.department,department_id.eq.${scope.departmentId})` : null].filter(Boolean).join(",");
  return composite([
    ["calendars", query(adapter, "calendar_connections", {
      select: "id,owner_type,department_id,provider,provider_account_email,status,last_synced_at",
      filters: [["organization_id", "eq", scope.organizationId], ["or", "or", ownership]],
      limit: 20,
    })],
  ]);
}

async function loadDepartmentMembers(adapter: QueryAdapter, scope: AccessScope) {
  if (!scope.departmentId) return [];
  const memberships = await query(adapter, "organization_members", {
    select: "user_id,role,is_active",
    filters: [["organization_id", "eq", scope.organizationId], ["department_id", "eq", scope.departmentId], ["is_active", "eq", true]],
    limit: 100,
  });
  const ids = memberships.map((row) => String(row.user_id)).filter(Boolean);
  if (!ids.length) return [];
  const users = await query(adapter, "users", {
    select: "id,full_name,email,is_active",
    filters: [["id", "in", ids]],
    order: [["full_name", true]],
    limit: 100,
  });
  const userById = new Map(users.map((row) => [String(row.id), row]));
  return memberships
    .filter((membership) => userById.get(String(membership.user_id))?.is_active !== false)
    .map((membership) => {
      const user = userById.get(String(membership.user_id)) || {};
      return { id: membership.user_id, full_name: user.full_name || null, email: user.email || null, role: membership.role, is_active: true };
    });
}

export async function getDepartmentOverview(adapter: QueryAdapter, scope: AccessScope) {
  const org: QueryFilter = ["organization_id", "eq", scope.organizationId];
  const departmentFilter: QueryFilter[] = scope.departmentId ? [["department_id", "eq", scope.departmentId]] : caseVisibilityFilters(scope);
  const sevenDaysAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const openCases = await query(adapter, "cases", {
    select: "id,case_number,title,status,priority,assigned_to,updated_at",
    filters: [org, ...departmentFilter, ["or", "or", OPEN_CASES]],
    order: [["updated_at", false]],
    limit: 200,
  });
  const caseIds = openCases.map((row) => String(row.id));
  const inCases: QueryFilter = caseIds.length ? ["case_id", "in", caseIds] : ["id", "eq", "00000000-0000-0000-0000-000000000000"];
  const overview = await composite([
    ["department", loadDepartment(adapter, scope)],
    ["members", loadDepartmentMembers(adapter, scope)],
    ["pending_approvals", query(adapter, "approvals", { select: "id,case_id,requested_from,requested_at", filters: [org, ["status", "eq", "pending"], inCases], limit: 50 })],
    ["overdue_follow_ups", query(adapter, "follow_ups", { select: "id,case_id,scheduled_for,reason", filters: [org, ["status", "eq", "pending"], ["scheduled_for", "lte", new Date().toISOString()], inCases], order: [["scheduled_for", true]], limit: 50 })],
    ["active_delegations", query(adapter, "delegations", { select: "id,case_id,assigned_to,status,created_at", filters: [org, ["completed_at", "is", null], inCases], limit: 50 })],
    ["unlinked_emails", query(adapter, "emails", { select: "id,subject,sender,evaluation,received_at", filters: [org, ...emailVisibilityFilters(scope, "department"), ["case_id", "is", null], ["received_at", "gte", sevenDaysAgo]], order: [["received_at", false]], limit: 15 })],
  ]);
  const urgent = openCases.filter((row) => ["urgent", "critical", "high"].includes(String(row.priority))).slice(0, 15);
  return {
    ...overview,
    data: {
      ...overview.data,
      open_cases: { total: openCases.length, by_status: countBy(openCases, "status"), by_priority: countBy(openCases, "priority"), by_assignee: countBy(openCases, "assigned_to"), top_priority: urgent },
    },
  };
}

export async function getBriefing(adapter: QueryAdapter, scope: AccessScope, conversationId: string, p: Record<string, unknown>) {
  const base = typeof p.date === "string" && !Number.isNaN(Date.parse(p.date)) ? new Date(p.date) : new Date();
  const dayStart = new Date(base); dayStart.setUTCHours(0, 0, 0, 0);
  const dayEnd = new Date(dayStart.getTime() + 86_400_000);
  const soon = new Date(Date.now() + 2 * 86_400_000).toISOString();
  const departmentScope = p.scope === "department";
  const org: QueryFilter = ["organization_id", "eq", scope.organizationId];
  const myCases: QueryFilter[] = departmentScope ? caseVisibilityFilters(scope) : [["assigned_to", "eq", scope.userId]];
  const conversations = await myConversationIds(adapter, scope, 30);
  const briefing = await composite([
    ["agenda", listCalendarEvents(adapter, scope, { from: dayStart.toISOString(), to: dayEnd.toISOString(), scope: departmentScope ? "department" : "me" }, 30)],
    ["priority_cases", query(adapter, "cases", { select: "id,case_number,title,status,priority,assigned_to,updated_at", filters: [org, ...myCases, ["or", "or", OPEN_CASES], ["priority", "in", ["urgent", "critical", "high"]]], order: [["updated_at", false]], limit: 15 })],
    ["pending_work", listPendingWork(adapter, scope, { kind: "all" }, 15)],
    ["follow_ups_due_soon", query(adapter, "cases", { select: "id", filters: [org, ...caseVisibilityFilters(scope), ["or", "or", OPEN_CASES]], limit: 200 }).then(async (cases) => {
      const ids = cases.map((row) => String(row.id));
      if (!ids.length) return [];
      return query(adapter, "follow_ups", { select: "id,case_id,scheduled_for,reason,status", filters: [org, ["status", "eq", "pending"], ["case_id", "in", ids], ["scheduled_for", "lte", soon]], order: [["scheduled_for", true]], limit: 15 });
    })],
    ["running_tasks", getOrchestrationStatus(adapter, scope, conversationId, {}, 20, true)],
    ["recent_conversations", conversations.length
      ? query(adapter, "conversations", { select: "id,title,updated_at", filters: [org, ["id", "in", conversations.slice(0, 10)]], order: [["updated_at", false]], limit: 10 })
      : Promise.resolve([])],
  ]);
  return { ...briefing, data: { date: dayStart.toISOString().slice(0, 10), scope: departmentScope ? "department" : "me", ...briefing.data } };
}
