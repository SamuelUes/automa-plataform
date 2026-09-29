import { advancePlan, loadPlanTasks, planResponse, type PlanContext } from "../_shared/assistant-orchestration.ts";
import { ASSISTANT_PLAN_PREFIX, buildAssistantPlan, CONFIRMATION_TTL_MS, ensureDocumentAnalysisCreationPlan, initialTaskStatus, isAssistantPlanId, PlanError } from "../_shared/assistant-plan.ts";
import { adminClient, isUuid, recordAssistantProgress } from "../_shared/integration.ts";

type Admin = ReturnType<typeof adminClient>;

export class AssistantPlanHttpError extends Error {
  constructor(public status: number, public code: string, public details: Record<string, unknown> = {}) {
    super(code);
  }
}

function requireUuids(body: Record<string, unknown>, fields: string[]) {
  const invalid = fields.filter((field) => !isUuid(body[field]));
  if (invalid.length) throw new AssistantPlanHttpError(422, "INVALID_ASSISTANT_PLAN_REQUEST", { fields: invalid });
}

async function loadOwnedConversation(admin: Admin, organizationId: string, conversationId: string, userId: string) {
  const { data, error } = await admin.from("conversations").select("id,user_id,case_id").eq("id", conversationId).eq("organization_id", organizationId).maybeSingle();
  if (error) throw error;
  if (!data || data.user_id !== userId) throw new AssistantPlanHttpError(404, "CONVERSATION_NOT_FOUND");
  return data as { id: string; user_id: string; case_id: string | null };
}

function summariesOf(planJson: unknown) {
  const tasks = planJson && typeof planJson === "object" && Array.isArray((planJson as { tasks?: unknown }).tasks) ? (planJson as { tasks: Array<{ task_id?: string; summary_es?: string }> }).tasks : [];
  return Object.fromEntries(tasks.filter((task) => task.task_id).map((task) => [task.task_id as string, task.summary_es || ""]));
}

function objectValue(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    try { value = JSON.parse(value); } catch { return {}; }
  }
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export async function submitAssistantPlan(admin: Admin, body: Record<string, unknown>) {
  requireUuids(body, ["organization_id", "user_id", "conversation_id", "request_id", "parent_workflow_execution_id"]);
  const organizationId = String(body.organization_id);
  const requestId = String(body.request_id);
  const conversation = await loadOwnedConversation(admin, organizationId, String(body.conversation_id), String(body.user_id));
  const { data: parent, error: parentError } = await admin.from("workflow_executions").select("id,workflow_code,request_id,input_data").eq("id", body.parent_workflow_execution_id).maybeSingle();
  if (parentError) throw parentError;
  if (!parent || parent.workflow_code !== "PE08" || parent.request_id !== requestId) throw new AssistantPlanHttpError(404, "PARENT_EXECUTION_NOT_FOUND");
  const parentPayload = objectValue(parent.input_data);
  if (parentPayload.organization_id !== organizationId || parentPayload.user_id !== String(body.user_id) || parentPayload.conversation_id !== String(body.conversation_id) || parentPayload.request_id !== requestId) throw new AssistantPlanHttpError(404, "PARENT_EXECUTION_NOT_FOUND");
  const parentInput = objectValue(parentPayload.input_data);
  const intentHint = objectValue(parentInput.intent_hint);
  const requiresDocumentCreation = intentHint.create_document_after_analysis === true;
  const analysisIds = Array.isArray(parentInput.analysis_ids) ? parentInput.analysis_ids.filter(isUuid) : [];
  const analysisFiles = Array.isArray(parentInput.analysis_files) ? parentInput.analysis_files : [];
  const fileNames = analysisFiles.map((file) => objectValue(file).name).filter((name): name is string => typeof name === "string");

  let plan;
  try {
    const planInput = requiresDocumentCreation
      ? ensureDocumentAnalysisCreationPlan(body.plan, analysisIds, fileNames, typeof body.content === "string" ? body.content : undefined)
      : body.plan;
    plan = buildAssistantPlan(planInput, requestId);
  } catch (error) {
    if (error instanceof PlanError) throw new AssistantPlanHttpError(422, error.message, { task_id: error.task_id, hint: "Corrige la tarea indicada y vuelve a enviar el plan completo." });
    throw error;
  }
  const ctx: PlanContext = {
    organization_id: organizationId,
    user_id: String(body.user_id),
    conversation_id: conversation.id,
    case_id: isUuid(body.case_id) ? String(body.case_id) : conversation.case_id,
    parent_workflow_execution_id: parent.id,
    request_id: requestId,
    source_channel: body.source_channel === "whatsapp" ? "whatsapp" : "dashboard",
  };

  const { data: existing, error: existingError } = await admin.from("assistant_orchestration_plans").select("id,plan_json").eq("organization_id", organizationId).eq("request_id", requestId).maybeSingle();
  if (existingError) throw existingError;
  if (existing) {
    const tasks = await loadPlanTasks(admin, organizationId, plan.plan_id);
    const response = planResponse(plan.plan_id, tasks, "running", summariesOf(existing.plan_json));
    if ((existing.plan_json as { hash?: string })?.hash !== plan.hash) throw new AssistantPlanHttpError(409, "PLAN_ALREADY_SUBMITTED", { hint: "Ya se envió un plan en este turno; informa su estado al usuario.", ...response });
    const advanced = await advancePlan(admin, ctx, plan.plan_id);
    return { duplicate: true, ...planResponse(plan.plan_id, advanced.tasks, advanced.outcome, summariesOf(existing.plan_json), advanced.dispatched) };
  }

  const requiresConfirmation = plan.tasks.some((task) => task.requires_approval);
  const { data: record, error: recordError } = await admin.from("assistant_orchestration_plans").insert({
    organization_id: organizationId,
    conversation_id: conversation.id,
    parent_workflow_execution_id: parent.id,
    request_id: requestId,
    created_by: ctx.user_id,
    intent_kind: plan.intent_kind,
    capability: "assistant_actions",
    runtime_version: "assistant.v5",
    status: requiresConfirmation ? "awaiting_confirmation" : "running",
    normalized_request: { content: typeof body.content === "string" ? body.content.slice(0, 2000) : null },
    plan_json: { plan_id: plan.plan_id, intent_kind: plan.intent_kind, hash: plan.hash, tasks: plan.tasks.map(({ task_id, action_type, workflow_code, depends_on, requires_approval, summary_es }) => ({ task_id, action_type, workflow_code, depends_on, requires_approval, summary_es })) },
    policy_snapshot: { source: "assistant-v5", confirmation_ttl_minutes: CONFIRMATION_TTL_MS / 60_000 },
    max_steps: Math.max(plan.tasks.length, 1),
    requires_confirmation: requiresConfirmation,
    confirmation_status: requiresConfirmation ? "pending" : "not_required",
    idempotency_key: `assistant-plan:${requestId}`,
    started_at: new Date().toISOString(),
  }).select("id").single();
  if (recordError) {
    if ((recordError as { code?: string }).code === "23505") throw new AssistantPlanHttpError(409, "PLAN_ALREADY_SUBMITTED");
    throw recordError;
  }
  const expiresAt = new Date(Date.now() + CONFIRMATION_TTL_MS).toISOString();
  const { error: tasksError } = await admin.from("assistant_orchestration_tasks").insert(plan.tasks.map((task) => ({
    organization_id: organizationId,
    conversation_id: conversation.id,
    parent_workflow_execution_id: parent.id,
    plan_record_id: record.id,
    source_request_id: requestId,
    plan_id: plan.plan_id,
    task_id: task.task_id,
    workflow_code: task.workflow_code,
    action_type: task.action_type,
    tool_call_id: `${plan.plan_id}:${task.task_id}`,
    capability_version: "assistant.v5",
    depends_on: task.depends_on,
    status: initialTaskStatus(task),
    input_data: task.input_data,
    requires_approval: task.requires_approval,
    confirmation_challenge: task.requires_approval ? crypto.randomUUID() : null,
    confirmation_expires_at: task.requires_approval ? expiresAt : null,
    confirmation_status: task.requires_approval ? "pending" : "not_required",
    max_attempts: 1,
    idempotency_key: `${plan.plan_id}:${task.task_id}`,
  })));
  if (tasksError) throw tasksError;
  await recordAssistantProgress(admin, {
    organization_id: organizationId,
    conversation_id: conversation.id,
    request_id: requestId,
    workflow_execution_id: parent.id,
    source_channel: ctx.source_channel,
    status: requiresConfirmation ? "requires_approval" : "orchestrator_selected",
    progress_order: 30,
  }).catch(() => null);
  const advanced = await advancePlan(admin, ctx, plan.plan_id);
  return planResponse(plan.plan_id, advanced.tasks, advanced.outcome, summariesOf({ tasks: plan.tasks }), advanced.dispatched);
}

async function loadOwnedPlan(admin: Admin, body: Record<string, unknown>) {
  requireUuids(body, ["organization_id", "user_id", "conversation_id"]);
  if (!isAssistantPlanId(body.plan_id) || typeof body.task_id !== "string") throw new AssistantPlanHttpError(422, "INVALID_ASSISTANT_PLAN_REQUEST", { fields: ["plan_id", "task_id"] });
  const planId = String(body.plan_id);
  const requestId = planId.slice(ASSISTANT_PLAN_PREFIX.length);
  const { data: record, error } = await admin.from("assistant_orchestration_plans").select("id,conversation_id,parent_workflow_execution_id,request_id,created_by,plan_json")
    .eq("organization_id", body.organization_id).eq("request_id", requestId).maybeSingle();
  if (error) throw error;
  if (!record || record.created_by !== body.user_id || record.conversation_id !== body.conversation_id) throw new AssistantPlanHttpError(404, "PLAN_NOT_FOUND");
  const conversation = await loadOwnedConversation(admin, String(body.organization_id), record.conversation_id, String(body.user_id));
  const ctx: PlanContext = {
    organization_id: String(body.organization_id),
    user_id: String(body.user_id),
    conversation_id: record.conversation_id,
    case_id: conversation.case_id,
    parent_workflow_execution_id: record.parent_workflow_execution_id,
    request_id: record.request_id,
    source_channel: "dashboard",
  };
  return { planId, taskId: String(body.task_id), ctx, summaries: summariesOf(record.plan_json) };
}

export async function confirmAssistantTask(admin: Admin, body: Record<string, unknown>) {
  const { planId, taskId, ctx, summaries } = await loadOwnedPlan(admin, body);
  if (typeof body.confirmation_challenge !== "string" || !body.confirmation_challenge) throw new AssistantPlanHttpError(422, "CONFIRMATION_CHALLENGE_REQUIRED");
  const now = new Date().toISOString();
  const { data: consumed, error } = await admin.from("assistant_orchestration_tasks")
    .update({ confirmation_status: "consumed", confirmed_at: now, confirmed_by: ctx.user_id, updated_at: now })
    .eq("organization_id", ctx.organization_id).eq("plan_id", planId).eq("task_id", taskId)
    .eq("status", "waiting_approval").eq("confirmation_status", "pending")
    .eq("confirmation_challenge", body.confirmation_challenge)
    .gt("confirmation_expires_at", now)
    .select("id").maybeSingle();
  if (error) throw error;
  if (!consumed) {
    await admin.from("assistant_orchestration_tasks").update({ confirmation_status: "expired", status: "cancelled", error_data: { code: "CONFIRMATION_EXPIRED" }, updated_at: now })
      .eq("organization_id", ctx.organization_id).eq("plan_id", planId).eq("task_id", taskId)
      .eq("confirmation_status", "pending").lte("confirmation_expires_at", now);
    throw new AssistantPlanHttpError(409, "CONFIRMATION_CHALLENGE_INVALID");
  }
  const advanced = await advancePlan(admin, ctx, planId);
  return { confirmed_task_id: taskId, ...planResponse(planId, advanced.tasks, advanced.outcome, summaries, advanced.dispatched) };
}

export async function rejectAssistantTask(admin: Admin, body: Record<string, unknown>) {
  const { planId, taskId, ctx, summaries } = await loadOwnedPlan(admin, body);
  const now = new Date().toISOString();
  const { data: rejected, error } = await admin.from("assistant_orchestration_tasks")
    .update({ confirmation_status: "rejected", status: "cancelled", error_data: { code: "REJECTED_BY_USER" }, completed_at: now, updated_at: now })
    .eq("organization_id", ctx.organization_id).eq("plan_id", planId).eq("task_id", taskId)
    .eq("status", "waiting_approval")
    .select("id").maybeSingle();
  if (error) throw error;
  if (!rejected) throw new AssistantPlanHttpError(409, "TASK_NOT_PENDING");
  const advanced = await advancePlan(admin, ctx, planId);
  return { rejected_task_id: taskId, ...planResponse(planId, advanced.tasks, advanced.outcome, summaries, advanced.dispatched) };
}
