import { NO_ROWS, type QueryAdapter, type QueryFilter } from "./query-adapter.ts";

export type AccessLevel = "self" | "department" | "organization";

export type AccessScope = {
  organizationId: string;
  userId: string;
  role: string;
  departmentId: string | null;
  level: AccessLevel;
  fullName: string | null;
  email: string | null;
  settings: Record<string, unknown>;
  personalEmailConnectionIds: string[];
};

export class AccessScopeError extends Error {
  constructor(public code: "USER_NOT_IN_ORGANIZATION" | "USER_INACTIVE" | "SCOPE_QUERY_FAILED") {
    super(code);
    this.name = "AccessScopeError";
  }
}

export function levelForRole(role: string): AccessLevel {
  if (role === "admin" || role === "owner") return "organization";
  if (role === "manager") return "department";
  return "self";
}

function isSafeId(value: string) {
  return /^[0-9a-f-]{36}$/i.test(value);
}

export async function resolveAccessScope(adapter: QueryAdapter, organizationId: string, userId: string): Promise<AccessScope> {
  const membershipResult = await adapter.query("organization_members", {
    select: "user_id,role,department_id,is_active",
    filters: [["organization_id", "eq", organizationId], ["user_id", "eq", userId]],
    limit: 1,
  });
  if (membershipResult.error) throw new AccessScopeError("SCOPE_QUERY_FAILED");
  const membership = (Array.isArray(membershipResult.data) ? membershipResult.data[0] : membershipResult.data) as Record<string, unknown> | undefined;
  if (!membership) throw new AccessScopeError("USER_NOT_IN_ORGANIZATION");
  if (membership.is_active === false) throw new AccessScopeError("USER_INACTIVE");
  const userResult = await adapter.query("users", {
    select: "id,is_active,full_name,email,settings",
    filters: [["id", "eq", userId]],
    limit: 1,
  });
  if (userResult.error) throw new AccessScopeError("SCOPE_QUERY_FAILED");
  const user = (Array.isArray(userResult.data) ? userResult.data[0] : userResult.data) as Record<string, unknown> | undefined;
  if (!user) throw new AccessScopeError("USER_NOT_IN_ORGANIZATION");
  if (user.is_active === false) throw new AccessScopeError("USER_INACTIVE");
  const connections = await adapter.query("email_connections", {
    select: "id",
    filters: [["organization_id", "eq", organizationId], ["owner_type", "eq", "personal"], ["user_id", "eq", userId]],
    limit: 20,
  });
  const role = String(membership.role || "viewer");
  return {
    organizationId,
    userId,
    role,
    departmentId: typeof membership.department_id === "string" ? membership.department_id : null,
    level: levelForRole(role),
    fullName: typeof user.full_name === "string" ? user.full_name : null,
    email: typeof user.email === "string" ? user.email : null,
    settings: user.settings && typeof user.settings === "object" ? user.settings as Record<string, unknown> : {},
    personalEmailConnectionIds: (Array.isArray(connections.data) ? connections.data : [])
      .map((row) => (row as { id?: unknown }).id)
      .filter((id): id is string => typeof id === "string" && isSafeId(id)),
  };
}

/** Cases: organization → all; department/self → my department or assigned to me. */
export function caseVisibilityFilters(scope: AccessScope): QueryFilter[] {
  if (scope.level === "organization") return [];
  if (scope.departmentId) return [["or", "or", `department_id.eq.${scope.departmentId},assigned_to.eq.${scope.userId}`]];
  return [["assigned_to", "eq", scope.userId]];
}

export function canSeeCase(scope: AccessScope, row: { department_id?: unknown; assigned_to?: unknown }) {
  if (scope.level === "organization") return true;
  return row.assigned_to === scope.userId || (scope.departmentId !== null && row.department_id === scope.departmentId);
}

/**
 * Emails: my personal mailboxes always; department mailbox for my department; admins/owners see every
 * department mailbox and legacy unattributed mail. Other users' personal mailboxes are never visible.
 */
export function emailVisibilityFilters(scope: AccessScope, mailbox: "personal" | "department" | "all" = "all"): QueryFilter[] {
  const conditions: string[] = [];
  if (mailbox !== "department" && scope.personalEmailConnectionIds.length) {
    conditions.push(`email_connection_id.in.(${scope.personalEmailConnectionIds.join(",")})`);
  }
  if (mailbox !== "personal") {
    if (scope.level === "organization") {
      conditions.push("department_id.not.is.null", "and(email_connection_id.is.null,department_id.is.null)");
    } else if (scope.departmentId) {
      conditions.push(`department_id.eq.${scope.departmentId}`);
    }
  }
  return conditions.length ? [["or", "or", conditions.join(",")]] : [NO_ROWS];
}

/** Department-scoped tables (approvals, follow-ups…) are filtered through visible case ids. */
export function departmentFilterFor(scope: AccessScope, column = "department_id"): QueryFilter[] {
  if (scope.level === "organization") return [];
  return scope.departmentId ? [[column, "eq", scope.departmentId]] : [NO_ROWS];
}

export function publicProfile(scope: AccessScope) {
  return {
    user_id: scope.userId,
    full_name: scope.fullName,
    email: scope.email,
    role: scope.role,
    access_level: scope.level,
    department_id: scope.departmentId,
    timezone: typeof scope.settings.timezone === "string" ? scope.settings.timezone : null,
  };
}
