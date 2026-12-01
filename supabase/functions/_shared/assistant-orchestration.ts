declare const Deno: { env: { get(name: string): string | undefined } };

import { DOMAIN_TARGET } from "./assistant-actions.ts";
import { blockedTaskIds, dependencyContext, dispatchableTaskIds, documentAnalysisSourceContent, planOutcome } from "./assistant-plan.ts";
import { adminClient, createExecution, isUuid } from "./integration.ts";
import { triggerWorkflow } from "./n8n/client.ts";
import { buildWorkflowTaskContract } from "./workflow-contracts.ts";

type Admin = ReturnType<typeof adminClient>;

export type PlanContext = {
  organization_id: string;
  user_id: string;
  conversation_id: string;
  case_id: string | null;
  parent_workflow_execution_id: string;
  request_id: string;
  source_channel: "dashboard" | "whatsapp";
};

export type TaskRow = {
  id: string;
  plan_id: string;
  task_id: string;
  workflow_code: string;
  action_type: string | null;
  input_data: Record<string, unknown>;
  depends_on: string[];
  status: string;
  confirmation_status: string | null;
  confirmation_challenge: string | null;
  confirmation_expires_at: string | null;
  result_data: Record<string, unknown>;
  error_data: Record<string, unknown>;
  plan_record_id: string | null;
  attempt_count: number;
  idempotency_key: string;
};

export const TASK_SELECT = "id,plan_id,task_id,workflow_code,action_type,input_data,depends_on,status,confirmation_status,confirmation_challenge,confirmation_expires_at,result_data,error_data,plan_record_id,attempt_count,idempotency_key";

const DISPATCHABLE_STATUSES = ["ready", "planned", "waiting_approval"];

export async function loadPlanTasks(admin: Admin, organizationId: string, planId: string): Promise<TaskRow[]> {
  const { data, error } = await admin.from("assistant_orchestration_tasks").select(TASK_SELECT).eq("organization_id", organizationId).eq("plan_id", planId).order("created_at", { ascending: true });
  if (error) throw error;
  return ((data || []) as TaskRow[]).map((row) => ({ ...row, depends_on: Array.isArray(row.depends_on) ? row.depends_on : [], input_data: row.input_data || {}, result_data: row.result_data || {}, error_data: row.error_data || {} }));
}

async function finishTask(admin: Admin, task: TaskRow, status: "completed" | "failed", data: Record<string, unknown>) {
  const { error } = await admin.from("assistant_orchestration_tasks").update({
    status,
    ...(status === "completed" ? { result_data: data } : { error_data: data }),
    completed_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }).eq("id", task.id).eq("status", "running");
  if (error) throw error;
}

/** Claims the task atomically so concurrent callbacks cannot dispatch it twice. */
async function claimTask(admin: Admin, task: TaskRow) {
  const { data, error } = await admin.from("assistant_orchestration_tasks")
    .update({ status: "running", started_at: new Date().toISOString(), attempt_count: (task.attempt_count || 0) + 1, updated_at: new Date().toISOString() })
    .eq("id", task.id)
    .in("status", DISPATCHABLE_STATUSES)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

function taskInput(task: TaskRow, all: TaskRow[]) {
  const dependencies = all.filter((candidate) => task.depends_on.includes(candidate.task_id));
  const context = dependencyContext(dependencies);
  return { input: { ...context, ...task.input_data }, context };
}

async function dispatchDomainTask(ctx: PlanContext, task: TaskRow, input: Record<string, unknown>) {
  const url = Deno.env.get("SUPABASE_URL");
  const secret = Deno.env.get("N8N_INGRESS_SECRET");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !secret || !serviceKey) throw new Error("DOMAIN_EXECUTOR_NOT_CONFIGURED");
  const response = await fetch(`${url.replace(/\/$/, "")}/functions/v1/actions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${serviceKey}`,
      apikey: serviceKey,
      "x-prologistica-secret": secret,
      "x-acting-user-id": ctx.user_id,
    },
    body: JSON.stringify({
      action_type: task.action_type,
      idempotency_key: task.idempotency_key,
      case_id: isUuid(input.case_id) ? input.case_id : null,
      approval_id: isUuid(input.approval_id) ? input.approval_id : null,
      conversation_id: ctx.conversation_id,
      input_data: input,
      assistant_confirmation: task.confirmation_status === "consumed" ? { consumed: true, plan_id: task.plan_id, task_id: task.task_id, source_channel: ctx.source_channel } : undefined,
    }),
  });
  const body = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) return { ok: false as const, data: { code: `ACTION_HTTP_${response.status}`, message: typeof body.error === "string" ? body.error.slice(0, 400) : "La acción no se pudo completar." } };
  const action = body.action && typeof body.action === "object" ? body.action as Record<string, unknown> : {};
  const authority = body.authority && typeof body.authority === "object" ? body.authority as Record<string, unknown> : {};
  return {
    ok: true as const,
    data: {
      action_id: action.id || null,
      action_status: action.status || null,
      state: authority.state || (body.idempotent ? "duplicate" : action.status) || null,
      requires_approval: authority.requires_approval === true,
      approval_id: body.approval_id || null,
      ...(typeof authority.calendar_event_id === "string" ? { calendar_event_id: authority.calendar_event_id } : {}),
    },
  };
}

async function ensureCreation(admin: Admin, ctx: PlanContext, task: TaskRow, input: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (typeof input.creation_id === "string") return input;
  const creationType = input.creation_type === "spreadsheet" || ["xlsx", "csv"].includes(String(input.format)) ? "spreadsheet" : "document";
  const creationKey = `${task.idempotency_key}:creation`;
  const { data: existing, error: existingError } = await admin.from("creations").select("id").eq("organization_id", ctx.organization_id).eq("idempotency_key", creationKey).maybeSingle();
  if (existingError) throw existingError;
  const creation = existing || (await admin.from("creations").insert({
    organization_id: ctx.organization_id,
    created_by: ctx.user_id,
    case_id: ctx.case_id,
    conversation_id: ctx.conversation_id,
    idempotency_key: creationKey,
    creation_type: creationType,
    status: "queued",
    title: typeof input.title === "string" ? input.title.slice(0, 240) : "Documento",
    prompt: typeof input.instructions === "string" ? input.instructions.slice(0, 12000) : null,
    context_snapshot: input.context_snapshot || {},
    metadata: { source: "assistant", workflow_code: "CREATOR01", plan_id: task.plan_id, task_id: task.task_id, source_refs: input.source_refs || [] },
  }).select("id").single()).data;
  if (!creation?.id) throw new Error("CREATION_NOT_CREATED");
  return { ...input, creation_id: creation.id, creation_type: creationType };
}

async function attachDocumentAnalysisSource(admin: Admin, ctx: PlanContext, input: Record<string, unknown>) {
  const documentRefs = (Array.isArray(input.source_refs) ? input.source_refs : []).filter((ref): ref is Record<string, unknown> =>
    Boolean(ref && typeof ref === "object" && !Array.isArray(ref) && (ref as Record<string, unknown>).type === "document_analysis")
  );
  if (!documentRefs.length) return input;
  const requestedIds = documentRefs.map((ref) => ref.id);
  if (requestedIds.some((id) => !isUuid(id))) throw new Error("DOCUMENT_ANALYSIS_SOURCE_INVALID");
  const ids = [...new Set(requestedIds as string[])];
  const { data, error } = await admin.from("document_analyses")
    .select("id,original_name,processing_status,analysis_result")
    .eq("organization_id", ctx.organization_id)
    .eq("uploaded_by", ctx.user_id)
    .in("id", ids);
  if (error) throw new Error("DOCUMENT_ANALYSIS_SOURCE_LOOKUP_FAILED");
  const sourceContent = documentAnalysisSourceContent(documentRefs, data || []);
  if (!sourceContent) throw new Error("DOCUMENT_ANALYSIS_SOURCE_UNAVAILABLE");
  return { ...input, source_content: sourceContent };
}

async function dispatchWorkflowTask(admin: Admin, ctx: PlanContext, task: TaskRow, rawInput: Record<string, unknown>, context: Record<string, unknown>) {
  const sourcedInput = task.workflow_code === "CREATOR01" ? await attachDocumentAnalysisSource(admin, ctx, rawInput) : rawInput;
  const input = task.workflow_code === "CREATOR01" ? await ensureCreation(admin, ctx, task, sourcedInput) : rawInput;
  const confirmed = task.confirmation_status === "consumed";
  const orchestration = { parent_workflow_execution_id: ctx.parent_workflow_execution_id, plan_id: task.plan_id, task_id: task.task_id, depends_on: task.depends_on, dependency_context: context };
  const childPayload = {
    event_type: "orchestrated_command",
    workflow_code: task.workflow_code,
    request_id: crypto.randomUUID(),
    correlation_id: ctx.conversation_id,
    idempotency_key: task.idempotency_key,
    organization_id: ctx.organization_id,
    user_id: ctx.user_id,
    case_id: isUuid(input.case_id) ? input.case_id : ctx.case_id,
    conversation_id: ctx.conversation_id,
    parent_workflow_execution_id: ctx.parent_workflow_execution_id,
    orchestration_id: ctx.parent_workflow_execution_id,
    plan_id: task.plan_id,
    task_id: task.task_id,
    depends_on: task.depends_on,
    tool_call_id: `${task.plan_id}:${task.task_id}`,
    source_channel: ctx.source_channel,
    input_data: { ...input, action_type: task.action_type, confirmed, explicit_order: false, plan_id: task.plan_id, task_id: task.task_id, orchestration } as Record<string, unknown>,
  };
  const executionId = await createExecution(admin, childPayload);
  childPayload.input_data = {
    ...childPayload.input_data,
    task_contract: buildWorkflowTaskContract({
      request_id: ctx.request_id,
      plan_id: task.plan_id,
      task_id: task.task_id,
      workflow_execution_id: executionId,
      organization_id: ctx.organization_id,
      conversation_id: ctx.conversation_id,
      input_data: childPayload.input_data,
      dependency_context: context,
    }),
  };
  await admin.from("workflow_executions").update({ input_data: childPayload }).eq("id", executionId);
  await triggerWorkflow({ ...childPayload, workflow_execution_id: executionId, action_type: task.action_type || "orchestrated_command" });
  return executionId;
}

/** Dispatches one claimed task. Domain tasks finish synchronously; workflow tasks finish via the webhooks callback. */
export async function dispatchTask(admin: Admin, ctx: PlanContext, task: TaskRow, all: TaskRow[]) {
  if (!await claimTask(admin, task)) return { task_id: task.task_id, status: "skipped" };
  const { input, context } = taskInput(task, all);
  try {
    if (task.workflow_code === DOMAIN_TARGET) {
      const outcome = await dispatchDomainTask(ctx, task, input);
      if (outcome.ok && ["schedule_meeting", "update_meeting"].includes(task.action_type || "")) {
        return { task_id: task.task_id, status: "running", result: outcome.data };
      }
      await finishTask(admin, task, outcome.ok ? "completed" : "failed", outcome.data);
      return { task_id: task.task_id, status: outcome.ok ? "completed" : "failed", ...(outcome.ok ? { result: outcome.data } : { error: outcome.data }) };
    }
    const executionId = await dispatchWorkflowTask(admin, ctx, task, input, context);
    return { task_id: task.task_id, status: "running", workflow_execution_id: executionId };
  } catch (error) {
    const data = { code: error instanceof Error ? error.message.slice(0, 160) : "DISPATCH_FAILED", message: "No se pudo iniciar la tarea." };
    await finishTask(admin, task, "failed", data);
    return { task_id: task.task_id, status: "failed", error: data };
  }
}

const planStatusByOutcome: Record<string, string> = {
  running: "running",
  waiting_approval: "waiting_approval",
  completed: "completed",
  partial: "partial",
  failed: "failed",
  cancelled: "cancelled",
};

/** Dispatches every task whose dependencies are satisfied, blocks unreachable ones and syncs the plan record. */
export async function advancePlan(admin: Admin, ctx: PlanContext, planId: string) {
  const dispatched: Array<Record<string, unknown>> = [];
  let tasks = await loadPlanTasks(admin, ctx.organization_id, planId);
  for (let round = 0; round < 10; round += 1) {
    const blocked = blockedTaskIds(tasks);
    if (blocked.length) {
      await admin.from("assistant_orchestration_tasks").update({ status: "blocked", error_data: { code: "DEPENDENCY_NOT_COMPLETED" }, updated_at: new Date().toISOString() })
        .eq("organization_id", ctx.organization_id).eq("plan_id", planId).in("task_id", blocked);
    }
    const ready = dispatchableTaskIds(tasks);
    if (!ready.length && !blocked.length) break;
    for (const taskId of ready) {
      const task = tasks.find((candidate) => candidate.task_id === taskId);
      if (task) dispatched.push(await dispatchTask(admin, ctx, task, tasks));
    }
    tasks = await loadPlanTasks(admin, ctx.organization_id, planId);
    if (!ready.length) break;
  }
  const outcome = planOutcome(tasks);
  const recordId = tasks.find((task) => task.plan_record_id)?.plan_record_id;
  if (recordId) {
    const terminal = ["completed", "partial", "failed", "cancelled"].includes(outcome);
    let planUpdate = admin.from("assistant_orchestration_plans").update({
      status: planStatusByOutcome[outcome],
      ...(terminal ? { completed_at: new Date().toISOString(), result_summary: { plan_id: planId, task_results: tasks.map(({ task_id, action_type, status, result_data, error_data }) => ({ task_id, action_type, status, result_data, error_data })) } } : {}),
      updated_at: new Date().toISOString(),
    }).eq("id", recordId).eq("organization_id", ctx.organization_id);
    if (!terminal) planUpdate = planUpdate.in("status", ["draft", "analyzing", "awaiting_confirmation", "approved", "running", "waiting_dependency", "waiting_approval"]);
    const { error } = await planUpdate;
    if (error) throw error;
  }
  return { tasks, outcome, dispatched };
}

export function publicTaskView(task: TaskRow, summaries: Record<string, string> = {}) {
  const pending = task.status === "waiting_approval" && task.confirmation_status === "pending"
    && (!task.confirmation_expires_at || Date.parse(task.confirmation_expires_at) > Date.now());
  return {
    task_id: task.task_id,
    action_type: task.action_type,
    status: task.status,
    summary_es: summaries[task.task_id] || null,
    ...(pending ? { confirmation_challenge: task.confirmation_challenge, expires_at: task.confirmation_expires_at } : {}),
    ...(task.status === "completed" ? { result: task.result_data } : {}),
    ...(["failed", "blocked"].includes(task.status) ? { error: task.error_data } : {}),
  };
}

export function planResponse(planId: string, tasks: TaskRow[], outcome: string, summaries: Record<string, string> = {}, dispatched: Array<Record<string, unknown>> = []) {
  const views = tasks.map((task) => publicTaskView(task, summaries));
  return {
    plan_id: planId,
    status: outcome,
    tasks: views,
    dispatched,
    blocked: views.filter((view) => view.status === "waiting_approval" && "confirmation_challenge" in view),
    running: views.filter((view) => view.status === "running"),
    errors: views.filter((view) => view.status === "failed" || view.status === "blocked"),
  };
}
