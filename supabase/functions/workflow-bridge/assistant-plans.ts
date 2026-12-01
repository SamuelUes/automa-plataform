import { advancePlan, loadPlanTasks, planResponse, type PlanContext } from "../_shared/assistant-orchestration.ts";
import { ASSISTANT_PLAN_PREFIX, buildAssistantPlan, buildCaseAssistantPlan, CONFIRMATION_TTL_MS, ensureDocumentAnalysisCreationPlan, initialTaskStatus, isAssistantPlanId, PlanError } from "../_shared/assistant-plan.ts";
import { adminClient, isUuid, recordAssistantProgress } from "../_shared/integration.ts";
import { assertLinkableSource, canAccessCaseForDocumentLink, type LinkableSource, type LinkDocumentInput } from "../_shared/case-document-link.ts";
import { canUseCalendarConnection } from "../_shared/action-access.ts";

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

export async function validateCalendarConnection(admin: Admin, organizationId: string, userId: string, connectionId: unknown) {
  if (!isUuid(connectionId)) throw new AssistantPlanHttpError(422, "CALENDAR_CONNECTION_INVALID");
  const { data: actor, error: actorError } = await admin.from("users")
    .select("id,role,department_id,is_active").eq("organization_id", organizationId).eq("id", userId).maybeSingle();
  if (actorError) throw actorError;
  const { data: connection, error: connectionError } = await admin.from("calendar_connections")
    .select("id,status,owner_type,user_id,department_id").eq("organization_id", organizationId).eq("id", connectionId).maybeSingle();
  if (connectionError) throw connectionError;
  if (!actor || actor.is_active === false || !connection || connection.status !== "active"
    || !canUseCalendarConnection({ userId, role: actor.role, departmentId: actor.department_id }, connection)) {
    throw new AssistantPlanHttpError(422, "CALENDAR_CONNECTION_UNAVAILABLE", { hint: "Consulta las conexiones de calendario activas y usa el ID de calendario, no el del correo." });
  }
}

async function loadOwnedConversation(admin: Admin, organizationId: string, conversationId: string, userId: string) {
  const { data, error } = await admin.from("conversations").select("id,user_id,case_id,conversation_type").eq("id", conversationId).eq("organization_id", organizationId).maybeSingle();
  if (error) throw error;
  if (!data || data.user_id !== userId) throw new AssistantPlanHttpError(404, "CONVERSATION_NOT_FOUND");
  return data as { id: string; user_id: string; case_id: string | null; conversation_type: string | null };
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

async function assertCaseEmails(admin: Admin, organizationId: string, caseId: string, emailIds: string[]) {
  const ids = [...new Set(emailIds)];
  if (!ids.length) return;
  const { data: emails, error } = await admin.from("emails").select("id,case_id").eq("organization_id", organizationId).in("id", ids);
  if (error) throw error;
  if (!emails || emails.length !== ids.length) throw new AssistantPlanHttpError(422, "CASE_EMAIL_NOT_FOUND");
  const { data: links, error: linkError } = await admin.from("email_case_links").select("email_id,case_id").eq("organization_id", organizationId).in("email_id", ids);
  if (linkError) throw linkError;
  const linksByEmail = new Map<string, string[]>();
  for (const link of links || []) linksByEmail.set(link.email_id, [...(linksByEmail.get(link.email_id) || []), link.case_id]);
  for (const email of emails) {
    const otherLinks = (linksByEmail.get(email.id) || []).filter((linkedCaseId) => linkedCaseId !== caseId);
    if (email.case_id && email.case_id !== caseId || otherLinks.length) {
      throw new AssistantPlanHttpError(422, "CASE_EMAIL_MISMATCH");
    }
  }
}

async function validateCaseActionResources(admin: Admin, organizationId: string, userId: string, conversationId: string, caseId: string, tasks: Array<{ action_type: string; input_data: Record<string, unknown> }>) {
  for (const task of tasks) {
    const input = task.input_data;
    const emailIds = task.action_type === "link_emails_to_case"
      ? Array.isArray(input.email_ids) ? input.email_ids.filter((id): id is string => typeof id === "string") : []
      : [input.email_id, ...(Array.isArray(input.email_ids) ? input.email_ids : [])].filter((id): id is string => typeof id === "string");
    await assertCaseEmails(admin, organizationId, caseId, emailIds);

    if (task.action_type === "send_email" && typeof input.draft_id === "string") {
      const { data: draft, error } = await admin.from("email_drafts").select("id,case_id,email_id").eq("organization_id", organizationId).eq("id", input.draft_id).maybeSingle();
      if (error) throw error;
      if (!draft || draft.case_id !== caseId) throw new AssistantPlanHttpError(422, "CASE_DRAFT_MISMATCH");
      if (draft.email_id) await assertCaseEmails(admin, organizationId, caseId, [draft.email_id]);
    }

    if (task.action_type === "analyze_documents") {
      const ids = Array.isArray(input.analysis_ids) ? input.analysis_ids.filter((id): id is string => typeof id === "string") : [];
      const { data: analyses, error } = await admin.from("document_analyses").select("id,document_id,uploaded_by,conversation_id").eq("organization_id", organizationId).in("id", ids);
      if (error) throw error;
      const analysisRows = (analyses || []) as Array<{ id: string; document_id: string | null; uploaded_by: string | null; conversation_id: string | null }>;
      if (analysisRows.length !== new Set(ids).size) throw new AssistantPlanHttpError(422, "CASE_ANALYSIS_NOT_FOUND");
      const documentIds = analysisRows.map((analysis: { document_id: string | null }) => analysis.document_id)
        .filter((id: string | null): id is string => typeof id === "string");
      const { data: documents, error: documentsError } = documentIds.length
        ? await admin.from("documents").select("id,case_id").eq("organization_id", organizationId).in("id", documentIds)
        : { data: [], error: null };
      if (documentsError) throw documentsError;
      const documentRows = (documents || []) as Array<{ id: string; case_id: string | null }>;
      const caseDocumentIds = new Set(documentRows.filter((document: { id: string; case_id: string | null }) => document.case_id === caseId)
        .map((document: { id: string; case_id: string | null }) => document.id));
      if (analysisRows.some((analysis: { document_id: string | null; uploaded_by: string | null; conversation_id: string | null }) => analysis.document_id
        ? !caseDocumentIds.has(analysis.document_id)
        : analysis.uploaded_by !== userId || analysis.conversation_id !== conversationId)) {
        throw new AssistantPlanHttpError(422, "CASE_ANALYSIS_MISMATCH");
      }
    }

    if (task.action_type === "create_document") {
      const refs = Array.isArray(input.source_refs) ? input.source_refs.map(objectValue) : [];
      for (const ref of refs) {
        if (ref.type === "case" && ref.id !== caseId) throw new AssistantPlanHttpError(422, "CASE_SOURCE_MISMATCH");
        if (ref.type === "email" && typeof ref.id === "string") await assertCaseEmails(admin, organizationId, caseId, [ref.id]);
        if (!['case', 'email', 'document_analysis'].includes(String(ref.type))) throw new AssistantPlanHttpError(422, "CASE_SOURCE_NOT_ALLOWED");
        if (ref.type === "document_analysis") {
          const { data: analysis, error } = await admin.from("document_analyses").select("id,document_id,uploaded_by,conversation_id").eq("organization_id", organizationId).eq("id", ref.id).maybeSingle();
          if (error) throw error;
          if (!analysis) throw new AssistantPlanHttpError(422, "CASE_ANALYSIS_NOT_FOUND");
          if (analysis.document_id) {
            const { data: document, error: documentError } = await admin.from("documents").select("id,case_id").eq("organization_id", organizationId).eq("id", analysis.document_id).maybeSingle();
            if (documentError) throw documentError;
            if (document?.case_id !== caseId) throw new AssistantPlanHttpError(422, "CASE_ANALYSIS_MISMATCH");
          } else if (analysis.uploaded_by !== userId || analysis.conversation_id !== conversationId) {
            throw new AssistantPlanHttpError(422, "CASE_ANALYSIS_MISMATCH");
          }
        }
      }
    }

    if (task.action_type === "link_document_to_case") {
      if (input.case_id !== caseId || !isUuid(input.source_id)
        || !["document_analysis", "creation"].includes(String(input.source_type))) {
        throw new AssistantPlanHttpError(422, "CASE_DOCUMENT_LINK_SCOPE_MISMATCH");
      }
      const { data: targetCase, error: caseError } = await admin.from("cases")
        .select("id,organization_id,assigned_to,department_id")
        .eq("organization_id", organizationId)
        .eq("id", caseId)
        .maybeSingle();
      if (caseError) throw caseError;
      const { data: actor, error: actorError } = await admin.from("users")
        .select("id,role,department_id,is_active")
        .eq("organization_id", organizationId)
        .eq("id", userId)
        .maybeSingle();
      if (actorError) throw actorError;
      const actorProfile = actor as { role: string; department_id: string | null; is_active: boolean } | null;
      const visibleCase = targetCase as { assigned_to: string | null; department_id: string | null } | null;
      if (!visibleCase || !actorProfile || actorProfile.is_active === false
        || !canAccessCaseForDocumentLink({ userId, role: actorProfile.role, departmentId: actorProfile.department_id }, visibleCase)) {
        throw new AssistantPlanHttpError(403, "CASE_DOCUMENT_LINK_FORBIDDEN");
      }
      const sourceType = input.source_type as LinkDocumentInput["sourceType"];
      const sourceTable = sourceType === "document_analysis" ? "document_analyses" : "creations";
      const sourceFields = sourceType === "document_analysis"
        ? "id,organization_id,uploaded_by,conversation_id,document_id,original_name,mime_type,byte_size,checksum,storage_path,processing_status,expires_at"
        : "id,organization_id,created_by,conversation_id,case_id,title,mime_type,byte_size,storage_path,status,output_json";
      const { data: source, error: sourceError } = await admin.from(sourceTable)
        .select(sourceFields)
        .eq("organization_id", organizationId)
        .eq("id", input.source_id)
        .maybeSingle();
      if (sourceError) throw sourceError;
      try {
        assertLinkableSource(source as LinkableSource | null, {
          organizationId,
          userId,
          conversationId,
          caseId,
          sourceType,
          sourceId: input.source_id,
        });
      } catch {
        throw new AssistantPlanHttpError(422, "CASE_DOCUMENT_SOURCE_UNAVAILABLE");
      }
    }

    if (["update_meeting", "cancel_meeting"].includes(task.action_type) && typeof input.event_id === "string") {
      const { data: event, error } = await admin.from("calendar_events").select("id,case_id").eq("organization_id", organizationId).eq("id", input.event_id).maybeSingle();
      if (error) throw error;
      if (!event || event.case_id !== caseId) throw new AssistantPlanHttpError(422, "CASE_EVENT_MISMATCH");
    }
  }
}

export async function submitAssistantPlan(admin: Admin, body: Record<string, unknown>) {
  requireUuids(body, ["organization_id", "user_id", "conversation_id", "request_id", "parent_workflow_execution_id"]);
  const organizationId = String(body.organization_id);
  const requestId = String(body.request_id);
  const conversation = await loadOwnedConversation(admin, organizationId, String(body.conversation_id), String(body.user_id));
  const { data: parent, error: parentError } = await admin.from("workflow_executions").select("id,workflow_code,request_id,input_data").eq("id", body.parent_workflow_execution_id).maybeSingle();
  if (parentError) throw parentError;
  if (!parent || !["PE08", "PE13"].includes(parent.workflow_code) || parent.request_id !== requestId) throw new AssistantPlanHttpError(404, "PARENT_EXECUTION_NOT_FOUND");
  const isCaseAssistant = parent.workflow_code === "PE13";
  const parentPayload = objectValue(parent.input_data);
  if (parentPayload.organization_id !== organizationId || parentPayload.user_id !== String(body.user_id) || parentPayload.conversation_id !== String(body.conversation_id) || parentPayload.request_id !== requestId) throw new AssistantPlanHttpError(404, "PARENT_EXECUTION_NOT_FOUND");
  if (isCaseAssistant && (!conversation.case_id || conversation.conversation_type !== "case" || body.case_id !== conversation.case_id || parentPayload.case_id !== conversation.case_id)) {
    throw new AssistantPlanHttpError(422, "CASE_SCOPE_MISMATCH");
  }
  const parentInput = objectValue(parentPayload.input_data);
  const intentHint = objectValue(parentInput.intent_hint);
  const requiresDocumentCreation = !isCaseAssistant && intentHint.create_document_after_analysis === true;
  const analysisIds = Array.isArray(parentInput.analysis_ids) ? parentInput.analysis_ids.filter(isUuid) : [];
  const analysisFiles = Array.isArray(parentInput.analysis_files) ? parentInput.analysis_files : [];
  const fileNames = analysisFiles.map((file) => objectValue(file).name).filter((name): name is string => typeof name === "string");

  let plan;
  try {
    const planInput = requiresDocumentCreation
      ? ensureDocumentAnalysisCreationPlan(body.plan, analysisIds, fileNames, typeof body.content === "string" ? body.content : undefined)
      : body.plan;
    plan = isCaseAssistant
      ? buildCaseAssistantPlan(planInput, requestId, conversation.case_id as string)
      : buildAssistantPlan(planInput, requestId);
  } catch (error) {
    if (error instanceof PlanError) throw new AssistantPlanHttpError(422, error.message, { task_id: error.task_id, hint: "Corrige la tarea indicada y vuelve a enviar el plan completo." });
    throw error;
  }
  if (body.operation === "submit_calendar_action" && plan.tasks[0]?.action_type === "schedule_meeting") {
    await validateCalendarConnection(admin, organizationId, String(body.user_id), plan.tasks[0].input_data.connection_id);
  }
  if (isCaseAssistant) {
    await validateCaseActionResources(admin, organizationId, String(body.user_id), conversation.id, conversation.case_id as string, plan.tasks);
  } else {
    for (const task of plan.tasks.filter((candidate) => candidate.action_type === "link_document_to_case")) {
      if (!isUuid(task.input_data.case_id)) throw new AssistantPlanHttpError(422, "CASE_DOCUMENT_LINK_SCOPE_MISMATCH");
      await validateCaseActionResources(admin, organizationId, String(body.user_id), conversation.id, task.input_data.case_id, [task]);
    }
  }
  const ctx: PlanContext = {
    organization_id: organizationId,
    user_id: String(body.user_id),
    conversation_id: conversation.id,
    case_id: isCaseAssistant ? conversation.case_id : isUuid(body.case_id) ? String(body.case_id) : conversation.case_id,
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
    capability: isCaseAssistant ? "case_assistant_actions" : "assistant_actions",
    runtime_version: isCaseAssistant ? "case-assistant.v1" : "assistant.v5",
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
  const { data: parent, error: parentError } = await admin.from("workflow_executions").select("workflow_code,input_data").eq("id", record.parent_workflow_execution_id).maybeSingle();
  if (parentError) throw parentError;
  const parentPayload = objectValue(parent?.input_data);
  if (!parent || !["PE08", "PE13"].includes(parent.workflow_code)
    || parentPayload.organization_id !== body.organization_id
    || parentPayload.user_id !== body.user_id
    || parentPayload.conversation_id !== body.conversation_id
    || parent.workflow_code === "PE13" && (!conversation.case_id || parentPayload.case_id !== conversation.case_id)) {
    throw new AssistantPlanHttpError(404, "PLAN_NOT_FOUND");
  }
  const ctx: PlanContext = {
    organization_id: String(body.organization_id),
    user_id: String(body.user_id),
    conversation_id: record.conversation_id,
    case_id: conversation.case_id,
    parent_workflow_execution_id: record.parent_workflow_execution_id,
    request_id: record.request_id,
    source_channel: "dashboard",
  };
  return { planId, taskId: String(body.task_id), ctx, summaries: summariesOf(record.plan_json), caseAssistant: parent.workflow_code === "PE13" };
}

async function syncRequestStatus(admin: Admin, ctx: PlanContext, outcome: string) {
  const target = outcome === "waiting_approval" ? "waiting_confirmation" : outcome === "cancelled" ? "cancelled" : "executing";
  const now = new Date().toISOString();
  await admin.from("assistant_requests")
    .update({ status: target, ...(target === "cancelled" ? { completed_at: now } : {}), updated_at: now })
    .eq("organization_id", ctx.organization_id).eq("request_id", ctx.request_id)
    .in("status", ["waiting_confirmation", "executing"]);
}

export async function confirmAssistantTask(admin: Admin, body: Record<string, unknown>) {
  const { planId, taskId, ctx, summaries, caseAssistant } = await loadOwnedPlan(admin, body);
  if (typeof body.confirmation_challenge !== "string" || !body.confirmation_challenge) throw new AssistantPlanHttpError(422, "CONFIRMATION_CHALLENGE_REQUIRED");
  if (caseAssistant) {
    const tasks = await loadPlanTasks(admin, ctx.organization_id, planId);
    await validateCaseActionResources(admin, ctx.organization_id, ctx.user_id, ctx.conversation_id, ctx.case_id as string, tasks.filter((task) => task.action_type).map((task) => ({ action_type: task.action_type as string, input_data: task.input_data })));
  }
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
  await syncRequestStatus(admin, ctx, advanced.outcome);
  const response = planResponse(planId, advanced.tasks, advanced.outcome, summaries, advanced.dispatched);
  const failedCalendar = advanced.tasks.find((task) => task.task_id === taskId && task.status === "failed"
    && ["schedule_meeting", "update_meeting"].includes(task.action_type || ""));
  return {
    confirmed_task_id: taskId,
    ...response,
    ...(failedCalendar ? { error: typeof failedCalendar.error_data.message === "string" ? failedCalendar.error_data.message : "No se pudo ejecutar la acción de calendario." } : {}),
  };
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
  await syncRequestStatus(admin, ctx, advanced.outcome);
  return { rejected_task_id: taskId, ...planResponse(planId, advanced.tasks, advanced.outcome, summaries, advanced.dispatched) };
}
