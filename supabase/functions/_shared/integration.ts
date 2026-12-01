declare const Deno: { env: { get(name: string): string | undefined } };

// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- TypeScript and Deno resolve URL imports differently.
// @ts-ignore Deno resolves URL imports at Edge Function runtime.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- These functions query several untyped tables.
export type AdminClient = ReturnType<typeof createClient<any>>;

export type Decision = {
  authorized: boolean;
  action: string;
  requires_approval: boolean;
  reason: string;
  rule?: string | null;
  rule_version?: string | null;
  playbook_version?: string | null;
  evidence?: unknown[];
  expected_version?: number | null;
  command?: { type: string; payload: Record<string, unknown> } | null;
};

export const WORKFLOW_COMMAND_CONTRACT = "pulso-workflow-command.v1";
export const WORKFLOW_RESULT_CONTRACT = "pulso-workflow-result.v1";

export type WorkflowOutcome =
  | "SUCCESS"
  | "FAILED_CLOSED"
  | "DUPLICATE_SUPPRESSED"
  | "REQUIRE_APPROVAL"
  | "CANCELLED"
  | "RUNNING";

export type IntegrationEnvelope = {
  contract_version?: string;
  event_type: string;
  workflow_code: string;
  request_id: string;
  correlation_id: string;
  idempotency_key: string;
  organization_id: string;
  user_id?: string | null;
  case_id?: string | null;
  conversation_id?: string | null;
  source_message_id?: string | null;
  action_id?: string | null;
  workflow_execution_id?: string | null;
  parent_workflow_execution_id?: string | null;
  plan_id?: string | null;
  task_id?: string | null;
  orchestration_id?: string | null;
  tool_call_id?: string | null;
  source_channel?: "dashboard" | "whatsapp";
  decision_id?: string | null;
  command_id?: string | null;
  input_data?: Record<string, unknown>;
};

export function adminClient(): AdminClient {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("SUPABASE_ADMIN_NOT_CONFIGURED");
  return createClient(url, key);
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export function requireUuid(value: unknown, field: string): string {
  if (!isUuid(value)) throw new Error(`INVALID_${field.toUpperCase()}`);
  return value;
}

export function callbackUrl() {
  const url = Deno.env.get("SUPABASE_URL");
  if (!url) throw new Error("SUPABASE_URL_NOT_CONFIGURED");
  return `${url.replace(/\/$/, "")}/functions/v1/webhooks`;
}

export function conversationContextUrl() {
  const url = Deno.env.get("SUPABASE_URL");
  if (!url) throw new Error("SUPABASE_URL_NOT_CONFIGURED");
  return `${url.replace(/\/$/, "")}/functions/v1/conversation-context`;
}

export async function workflowDefinitionIdForCatalog(admin: AdminClient, organizationId: string, catalogKey: string) {
  const { data, error } = await admin.from("workflow_definitions")
    .select("id,configuration")
    .eq("organization_id", organizationId)
    .eq("is_active", true);
  if (error) throw error;
  const definition = ((data || []) as Array<{ id: string; configuration: Record<string, unknown> | null }>)
    .find((item) => item.configuration?.catalog_key === catalogKey);
  return definition?.id || null;
}

export async function createExecution(admin: AdminClient, payload: IntegrationEnvelope, workflowId?: string | null) {
  const { data, error } = await admin.from("workflow_executions").insert({
    workflow_id: workflowId || null,
    case_id: payload.case_id || null,
    action_id: payload.action_id || null,
    status: "running",
    trigger_type: payload.event_type,
    request_id: payload.request_id,
    correlation_id: payload.correlation_id,
    idempotency_key: payload.idempotency_key,
    source_message_id: payload.source_message_id || null,
    decision_id: payload.decision_id || null,
    command_id: payload.command_id || null,
    workflow_code: payload.workflow_code,
    parent_workflow_execution_id: payload.parent_workflow_execution_id || null,
    orchestration_id: payload.orchestration_id || null,
    tool_call_id: payload.tool_call_id || null,
    input_data: payload,
  }).select("id").single();
  if (error) throw error;
  return data.id as string;
}

const progressLabels: Record<string, string> = {
  received: "Solicitud recibida",
  classifying: "Entendiendo tu solicitud...",
  direct_response: "Preparando la respuesta...",
  orchestrator_selected: "Buscando el flujo adecuado...",
  workflow_selected: "Seleccionando la operación...",
  workflow_running: "Procesando la solicitud...",
  response_preparing: "Preparando la respuesta final...",
  completed: "Respuesta disponible",
  needs_clarification: "Necesito una aclaración",
  requires_approval: "Se necesita tu confirmación",
  failed: "No se pudo completar la solicitud",
};

export async function startConversationActivity(
  admin: AdminClient,
  params: { conversation_id: string; organization_id: string; source_workflow: string; timer_minutes?: number },
) {
  const timerId = crypto.randomUUID();
  const deadline = new Date(Date.now() + (params.timer_minutes || 2) * 60_000).toISOString();
  const { data, error } = await admin.from("conversations").select("inactivity_generation,status").eq("id", params.conversation_id).eq("organization_id", params.organization_id).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("CONVERSATION_NOT_FOUND");
  const generation = Number(data.inactivity_generation || 0) + 1;
  const { data: updated, error: updateError } = await admin.from("conversations").update({
    status: data.status === "closed" ? "active" : data.status === "paused" ? "active" : data.status,
    paused_at: null,
    closed_at: null,
    last_activity_at: new Date().toISOString(),
    inactivity_generation: generation,
    active_inactivity_timer_id: timerId,
    inactivity_deadline_at: deadline,
  }).eq("id", params.conversation_id).eq("organization_id", params.organization_id).select("id,status,last_activity_at,inactivity_generation,active_inactivity_timer_id,inactivity_deadline_at").single();
  if (updateError) throw updateError;
  return { conversation: updated, timer_id: timerId, generation, deadline, source_workflow: params.source_workflow };
}

export async function persistPendingIntent(
  admin: AdminClient,
  params: { conversation_id: string; organization_id: string; intent: Record<string, unknown> | null },
) {
  const { error } = await admin.from("conversations").update({ pending_intent: params.intent || {} }).eq("id", params.conversation_id).eq("organization_id", params.organization_id);
  if (error) throw error;
}

export async function recordAssistantProgress(
  admin: AdminClient,
  params: {
    organization_id: string;
    conversation_id: string;
    request_id: string;
    workflow_execution_id?: string | null;
    source_channel?: "dashboard" | "whatsapp";
    status: string;
    label?: string;
    progress_order?: number;
    metadata?: Record<string, unknown>;
  },
) {
  if (params.source_channel === "whatsapp") return;
  const allowedStatuses = new Set(Object.keys(progressLabels));
  const safeStatus = allowedStatuses.has(params.status) ? params.status : "workflow_running";
  const { error } = await admin.from("assistant_request_progress").upsert({
    organization_id: params.organization_id,
    conversation_id: params.conversation_id,
    request_id: params.request_id,
    workflow_execution_id: params.workflow_execution_id || null,
    source_channel: params.source_channel || "dashboard",
    status: safeStatus,
    label: params.label || progressLabels[safeStatus] || "Procesando la solicitud...",
    progress_order: params.progress_order || 0,
    metadata: params.metadata || {},
    updated_at: new Date().toISOString(),
  }, { onConflict: "organization_id,request_id,status" });
  if (error) throw error;
}

export async function createCommand(
  admin: AdminClient,
  params: {
    organization_id: string;
    action_id?: string | null;
    decision_id: string;
    workflow_code: string;
    command_type: string;
    payload?: Record<string, unknown>;
    idempotency_key: string;
  },
) {
  const { data: existing } = await admin
    .from("commands")
    .select("id,status,workflow_code")
    .eq("idempotency_key", params.idempotency_key)
    .maybeSingle();
  if (existing) return existing.id as string;

  const { data, error } = await admin.from("commands").insert({
    organization_id: params.organization_id,
    action_id: params.action_id || null,
    decision_id: params.decision_id,
    workflow_code: params.workflow_code,
    command_type: params.command_type,
    payload: params.payload || {},
    status: "created",
    idempotency_key: params.idempotency_key,
  }).select("id").single();
  if (error) throw error;
  return data.id as string;
}

export function workflowOutcome(status: string, outputData: Record<string, unknown> = {}): WorkflowOutcome {
  if (status === "running" || status === "waiting") return "RUNNING";
  if (status === "cancelled") return "CANCELLED";
  if (status !== "success") return "FAILED_CLOSED";
  if (outputData.duplicate === true || outputData.outcome === "DUPLICATE_SUPPRESSED") return "DUPLICATE_SUPPRESSED";
  if (outputData.requires_approval === true || outputData.outcome === "REQUIRE_APPROVAL") return "REQUIRE_APPROVAL";
  return "SUCCESS";
}

export function workflowRetry(status: string, outputData: Record<string, unknown> = {}, errorData: Record<string, unknown> = {}) {
  return {
    attempted: Boolean(outputData.retry_attempt || outputData.retry),
    reason: status === "failed" ? String(errorData.code || errorData.message || "FAILED_CLOSED") : null,
  };
}

export function workflowExternalEffects(workflowCode: string, outputData: Record<string, unknown> = {}) {
  const effects: string[] = [];
  if (["PE01", "PE05", "PE08", "PE13"].includes(workflowCode)) effects.push("supabase_write");
  if (["PE01", "PE05", "PE07", "PE10"].includes(workflowCode)) effects.push("outlook_access");
  if (workflowCode === "PE07") effects.push("delivery_attempt");
  if (["PE02", "PE03", "PE08", "CREATOR01"].includes(workflowCode)) effects.push("ai_processing");
  if (workflowCode === "CREATOR01") effects.push("creation_persist");
  if (outputData.external_id || outputData.message_id) effects.push("external_reference");
  return effects;
}

export async function verifyOrganization(admin: AdminClient, organizationId: string, caseId?: string | null) {
  if (!isUuid(organizationId)) throw new Error("INVALID_ORGANIZATION_ID");
  if (!caseId) return;
  requireUuid(caseId, "case_id");
  const { data, error } = await admin.from("cases").select("id,organization_id").eq("id", caseId).maybeSingle();
  if (error) throw error;
  if (!data || data.organization_id !== organizationId) throw new Error("CASE_ORGANIZATION_MISMATCH");
}

export async function invokeN8n(payload: IntegrationEnvelope) {
  const url = Deno.env.get("N8N_WEBHOOK_URL");
  const secret = Deno.env.get("N8N_INGRESS_SECRET");
  if (!url || !secret) throw new Error("N8N_NOT_CONFIGURED");
  const workflowPath = payload.workflow_code
    ? `/webhook/prologistica-${payload.workflow_code.toLowerCase()}`
    : "/webhook/prologistica";
  const response = await fetch(`${url.replace(/\/$/, "")}${workflowPath}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-prologistica-secret": secret },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`N8N_HTTP_${response.status}`);
  return data as Record<string, unknown>;
}
