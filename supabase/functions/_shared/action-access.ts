const roleHierarchy = ["viewer", "agent", "manager", "admin", "owner"] as const;
const managerActions = new Set([
  "analyze_case",
  "analyze_documents",
  "cancel_artifact",
  "close_case",
  "create_artifact",
  "delegate_case",
  "resolve_case",
  "schedule_follow_up",
  "verify_case",
]);

type Actor = { userId: string; role: string; departmentId: string | null };
type ConnectionOwner = {
  owner_type: string;
  user_id?: string | null;
  department_id?: string | null;
};

export function hasMinimumRole(role: string, minimum: typeof roleHierarchy[number]) {
  return roleHierarchy.indexOf(role as typeof roleHierarchy[number]) >= roleHierarchy.indexOf(minimum);
}

export function shouldApplyActionRateLimit(internal: boolean) {
  return !internal;
}

export function actionAllowedForRole(actionType: string, role: string) {
  return hasMinimumRole(role, managerActions.has(actionType) ? "manager" : "agent");
}

export function actionApprovalSource(
  internal: boolean,
  hasApprovalId: boolean,
  actionType: string,
  approvalStatus: string | null,
): "assistant" | "user" {
  return !internal && (!hasApprovalId || (actionType === "reject_approval" && approvalStatus === "rejected"))
    ? "user"
    : "assistant";
}

export function canManageConnection(actor: Actor, connection: ConnectionOwner) {
  if (!hasMinimumRole(actor.role, "agent")) return false;
  if (actor.role === "owner" || actor.role === "admin") return true;
  return connection.owner_type === "personal" && connection.user_id === actor.userId;
}

export function canUseCalendarConnection(actor: Actor, connection: ConnectionOwner) {
  if (!hasMinimumRole(actor.role, "agent")) return false;
  if (actor.role === "owner" || actor.role === "admin") return true;
  if (connection.owner_type === "personal") return connection.user_id === actor.userId;
  if (connection.owner_type === "department") return Boolean(actor.departmentId && connection.department_id === actor.departmentId);
  return true;
}
