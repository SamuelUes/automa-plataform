export type CapabilityDefinition = {
  capability: string;
  workflow_code: string | null;
  version: string;
  input_schema: string;
  output_schema: string;
  read_only: boolean;
  mutates_data: boolean;
  requires_confirmation: boolean;
  requires_authority: boolean;
  requires_fresh_context: boolean;
  supports_attachments: boolean;
  max_attempts: number;
  timeout_seconds: number;
  retry_policy: "safe_retry" | "verify_before_retry" | "non_retryable";
  allowed_channels: Array<"dashboard" | "whatsapp">;
};

export const capabilityRegistry: Record<string, CapabilityDefinition> = {
  direct_response: { 
      capability: "direct_response", 
      workflow_code: null, 
      version: "1", 
      input_schema: "assistant.request.v2", 
      output_schema: "assistant.response.v2", 
      read_only: true, 
      mutates_data: false, 
      requires_confirmation: false, 
      requires_authority: false, 
      requires_fresh_context: false, 
      supports_attachments: true, 
      max_attempts: 1, 
      timeout_seconds: 30, 
      retry_policy: "safe_retry", 
      allowed_channels: ["dashboard", "whatsapp"] 
  },
  document_analysis: { 
      capability: "document_analysis", 
      workflow_code: "DOC_ANALYSIS01", 
      version: "1", 
      input_schema: "document_analysis.v1", 
      output_schema: "document_analysis_result.v1", 
      read_only: true, 
      mutates_data: true, 
      requires_confirmation: false, 
      requires_authority: false, 
      requires_fresh_context: false, 
      supports_attachments: true, 
      max_attempts: 2, 
      timeout_seconds: 300, 
      retry_policy: "safe_retry", 
      allowed_channels: ["dashboard", "whatsapp"] 
  },
  document_creation: { 
      capability: "document_creation", 
      workflow_code: "CREATOR01", 
      version: "1", 
      input_schema: "creation.v1", 
      output_schema: "creation_result.v1", 
      read_only: false, 
      mutates_data: true, 
      requires_confirmation: false, 
      requires_authority: false, 
      requires_fresh_context: true, 
      supports_attachments: true, 
      max_attempts: 2, 
      timeout_seconds: 300, 
      retry_policy: "verify_before_retry", 
      allowed_channels: ["dashboard", "whatsapp"] 
  },
  email_draft: { 
      capability: "email_draft", 
      workflow_code: "PE03", 
      version: "1", 
      input_schema: "email_draft.v1", 
      output_schema: "email_draft_result.v1", 
      read_only: false, 
      mutates_data: true, 
      requires_confirmation: false, 
      requires_authority: true, 
      requires_fresh_context: true, 
      supports_attachments: false, 
      max_attempts: 2, 
      timeout_seconds: 180, 
      retry_policy: "verify_before_retry", 
      allowed_channels: ["dashboard", "whatsapp"] 
  },
  command: { 
      capability: "command", 
      workflow_code: "COMMAND01", 
      version: "1", 
      input_schema: "workflow.task.v1", 
      output_schema: "command.result.v1", 
      read_only: false, 
      mutates_data: true, 
      requires_confirmation: true, 
      requires_authority: true, 
      requires_fresh_context: true, 
      supports_attachments: false, 
      max_attempts: 2, 
      timeout_seconds: 180, 
      retry_policy: "verify_before_retry", 
      allowed_channels: ["dashboard", "whatsapp"] 
  },
  case_analysis: {
      capability: "case_analysis",
      workflow_code: "PE02",
      version: "1",
      input_schema: "case_analysis.v1",
      output_schema: "case_analysis_result.v1",
      read_only: true,
      mutates_data: true,
      requires_confirmation: false,
      requires_authority: false,
      requires_fresh_context: true,
      supports_attachments: false,
      max_attempts: 2,
      timeout_seconds: 300,
      retry_policy: "safe_retry",
      allowed_channels: ["dashboard", "whatsapp"]
  },
  calendar_scheduling: {
      capability: "calendar_scheduling",
      workflow_code: "CAL01",
      version: "1",
      input_schema: "calendar_scheduling.v1",
      output_schema: "calendar_scheduling_result.v1",
      read_only: false,
      mutates_data: true,
      requires_confirmation: true,
      requires_authority: true,
      requires_fresh_context: true,
      supports_attachments: false,
      max_attempts: 2,
      timeout_seconds: 180,
      retry_policy: "verify_before_retry",
      allowed_channels: ["dashboard", "whatsapp"]
  },
  calendar_query: {
      capability: "calendar_query",
      workflow_code: null,
      version: "1",
      input_schema: "calendar_query.v1",
      output_schema: "calendar_query_result.v1",
      read_only: true,
      mutates_data: false,
      requires_confirmation: false,
      requires_authority: false,
      requires_fresh_context: true,
      supports_attachments: false,
      max_attempts: 1,
      timeout_seconds: 30,
      retry_policy: "safe_retry",
      allowed_channels: ["dashboard", "whatsapp"]
  },
};

export const registeredWorkflowCodes = new Set([
  "PE01",
  "PE02",
  "PE03",
  "PE04",
  "PE05",
  "PE06",
  "PE07",
  "PE09",
  "PE10",
  "PE11",
  "PE12",
  "COMMAND01",
  "CREATOR01",
  "DOC_ANALYSIS01",
  "CAL01",
]);

/** Workflows approved for runtime dispatch by ORQ01. PE08/PE13 are intentionally absent. */
export const operationalWorkflowCodes = new Set([
  ...registeredWorkflowCodes,
]);

/** Canonical action-to-workflow routing used by PE08 and the Edge Functions. */
export const actionWorkflowByType: Record<string, string> = {
  create_case: "COMMAND01",
  search_emails: "COMMAND01",
  link_emails_to_case: "COMMAND01",
  link_document_to_case: "PE02",
  create_email_draft: "PE03",
  approve_email: "PE07",
  reject_approval: "PE07",
  send_email: "PE07",
  delegate_case: "PE04",
  schedule_follow_up: "PE06",
  verify_case: "PE12",
  resolve_case: "PE12",
  close_case: "PE12",
  analyze_documents: "DOC_ANALYSIS01",
  analyze_files: "DOC_ANALYSIS01",
  analyze_case: "PE02",
  create_artifact: "CREATOR01",
  schedule_meeting: "CAL01",
  update_meeting: "CAL01",
  cancel_meeting: "CAL01",
  sync_calendar: "CAL01",
  sync_emails: "PE14",
};

const directUserWorkflowCodes = new Set(["PE01", "PE01_BATCH"]);

const nonConfirmingActionTypes = new Set([
  "sync_emails",
  "search_emails",
  "analyze_case",
  "analyze_documents",
  "analyze_files",
  "link_document_to_case",
]);

export function actionRequiresConfirmation(
  actionType: unknown,
  source: "assistant" | "user" = "assistant",
  workflowCode?: unknown,
) {
  if (source === "user") return actionType === "execute_workflow" && !directUserWorkflowCodes.has(String(workflowCode || ""));
  return typeof actionType === "string" && !nonConfirmingActionTypes.has(actionType);
}

export function isRegisteredWorkflowCode(value: unknown) {
  return typeof value === "string" && registeredWorkflowCodes.has(value);
}

export function isOperationalWorkflowCode(value: unknown) {
  return typeof value === "string" && operationalWorkflowCodes.has(value);
}

export function getCapability(capability: unknown) {
  return typeof capability === "string" ? capabilityRegistry[capability] || null : null;
}

export function getCapabilityByWorkflow(workflowCode: unknown) {
  if (typeof workflowCode !== "string") return null;
  return Object.values(capabilityRegistry).find((definition) => definition.workflow_code === workflowCode) || null;
}
