export type NotificationType =
  | "approval_required"
  | "urgent_case"
  | "workflow_failed"
  | "follow_up_due"
  | "delegation_received"
  | "customer_replied"
  | "system_error"
  | "missing_client_data"
  | "missing_case_data"
  | "upcoming_calendar_event"
  | "urgent_email_unanswered";

export type Notification = {
  id: string;
  organization_id: string;
  user_id: string | null;
  department_id: string | null;
  notification_type: NotificationType;
  title: string;
  body: string | null;
  entity_type: string | null;
  entity_id: string | null;
  metadata: Record<string, unknown>;
  dedupe_key: string | null;
  read_at: string | null;
  archived_at: string | null;
  created_at: string;
};
