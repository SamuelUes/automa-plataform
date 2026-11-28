import { actionAllowedForRole, actionApprovalSource, canManageConnection, canUseCalendarConnection, shouldApplyActionRateLimit } from "./action-access.ts";

declare const Deno: { test(name: string, fn: () => void | Promise<void>): void };

const actor = { userId: "user-1", role: "agent", departmentId: "dept-1" };

Deno.test("direct user requests are distinct from assistant and pending-approval dispatches", () => {
  if (actionApprovalSource(false, false, "connect_mailbox", null) !== "user") throw new Error("a direct user action must use user authority");
  if (actionApprovalSource(true, false, "connect_mailbox", null) !== "assistant") throw new Error("internal calls must use assistant authority");
  if (actionApprovalSource(false, true, "send_email", "pending") !== "assistant") throw new Error("an unapproved pending action must not become a direct action");
  if (actionApprovalSource(false, true, "reject_approval", "rejected") !== "user") throw new Error("a direct rejection must not need another approval");
});

Deno.test("internal service actions do not call the JWT-bound user rate limiter", () => {
  if (!shouldApplyActionRateLimit(false)) throw new Error("direct user requests must remain rate limited");
  if (shouldApplyActionRateLimit(true)) throw new Error("internal service calls have no auth.uid for this limiter");
});

Deno.test("manual actions still enforce minimum dashboard roles", () => {
  if (!actionAllowedForRole("send_email", "agent")) throw new Error("agents can send from their own mailbox");
  if (actionAllowedForRole("delegate_case", "agent")) throw new Error("delegation requires manager role");
  if (!actionAllowedForRole("delegate_case", "manager")) throw new Error("managers can delegate");
  if (actionAllowedForRole("send_email", "viewer")) throw new Error("viewers cannot run dashboard actions");
});

Deno.test("connection management is limited to the owner or organization administrators", () => {
  if (!canManageConnection(actor, { owner_type: "personal", user_id: "user-1" })) throw new Error("users can manage their own personal connection");
  if (canManageConnection(actor, { owner_type: "personal", user_id: "user-2" })) throw new Error("users cannot manage another personal connection");
  if (canManageConnection(actor, { owner_type: "department", department_id: "dept-1" })) throw new Error("department connections require an administrator");
  if (!canManageConnection({ ...actor, role: "admin" }, { owner_type: "department", department_id: "dept-1" })) throw new Error("admins can manage department connections");
});

Deno.test("calendar use is limited to personal or same-department calendars", () => {
  if (!canUseCalendarConnection(actor, { owner_type: "personal", user_id: "user-1" })) throw new Error("users can use their own calendar");
  if (canUseCalendarConnection(actor, { owner_type: "personal", user_id: "user-2" })) throw new Error("users cannot use another personal calendar");
  if (!canUseCalendarConnection(actor, { owner_type: "department", department_id: "dept-1" })) throw new Error("department members can use their department calendar");
  if (canUseCalendarConnection(actor, { owner_type: "department", department_id: "dept-2" })) throw new Error("users cannot use a different department calendar");
  if (!canUseCalendarConnection(actor, { owner_type: "organization" })) throw new Error("organization calendars are available to agents");
});
