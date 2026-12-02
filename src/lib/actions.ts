import { createClient } from "@/lib/supabase/client";
import { withOrganizationBody } from "@/lib/organization-client";

export type ActionType =
  | "approve_email"
  | "reject_approval"
  | "delegate_case"
  | "send_email"
  | "create_email_draft"
  | "create_case"
  | "link_emails_to_case"
  | "create_artifact"
  | "cancel_artifact"
  | "discard_email_draft"
  | "schedule_follow_up"
  | "resolve_case"
  | "verify_case"
  | "close_case"
  | "analyze_case"
  | "analyze_documents"
  | "schedule_meeting"
  | "update_meeting"
  | "cancel_meeting"
  | "connect_calendar"
  | "disconnect_calendar"
  | "connect_mailbox"
  | "disconnect_mailbox"
  | "execute_workflow"
  | "sync_emails"
  | "sync_calendar";

export async function createAction(
  actionType: ActionType,
  payload: Record<string, unknown>
) {
  const inputData = payload.input_data && typeof payload.input_data === "object"
    ? payload.input_data as Record<string, unknown>
    : {};
  const target = payload.approval_id || payload.case_id || payload.follow_up_id || payload.delegation_id
    || inputData.approval_id || inputData.follow_up_id || inputData.delegation_id;
  const idempotencyKey = typeof payload.idempotency_key === "string"
    ? payload.idempotency_key
    : `${actionType}:${target || "workspace"}`;
  const { data, error } = await createClient().functions.invoke("actions", {
    body: withOrganizationBody({
      action_type: actionType,
      idempotency_key: idempotencyKey,
      ...payload,
    }),
  });
  if (error) {
    if ("context" in error && error.context instanceof Response) {
      const detail = await error.context.json().catch(() => null) as { error?: unknown } | null;
      if (typeof detail?.error === "string" && detail.error) throw new Error(detail.error);
    }
    throw error;
  }
  return data;
}

export function getOperationError(error: unknown) {
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message: unknown }).message);
  }
  return "No se pudo completar la operación.";
}
