declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (request: Request) => Response | Promise<Response>): void };

import { cors } from "../_shared/cors.ts";
import { timingSafeEqual } from "../_shared/secrets.ts";
import { adminClient, createExecution, recordAssistantProgress } from "../_shared/integration.ts";
import { triggerWorkflow } from "../_shared/n8n/client.ts";
import { validateOrchestrationPlan } from "../_shared/validation.ts";
import { buildWorkflowTaskContract } from "../_shared/workflow-contracts.ts";
import { assertPlanTransition, type PlanStatus } from "../_shared/runtime-state.ts";
import { actionRequiresConfirmation, actionWorkflowByType, getCapabilityByWorkflow, isOperationalWorkflowCode, isRegisteredWorkflowCode } from "../_shared/capabilities.ts";
import { AssistantPlanHttpError, confirmAssistantTask, rejectAssistantTask, submitAssistantPlan } from "./assistant-plans.ts";


export type OrchestrationCall = {
  workflow_code: string;
  input_data: Record<string, unknown>;
  tool_call_id?: string | null;
  action_type?: string | null;
  task_id?: string | null;
  plan_id?: string | null;
  depends_on?: string[];
  [key: string]: unknown;
};

export type OrchestrationTask = OrchestrationCall & {
  task_id: string;
  plan_id: string;
  status?: string;
  execution_mode?: "parallel" | "after_dependencies";
  requires_approval?: boolean;
};

const maxPlanTasks = 20;

export function taskRequiresApproval(task: Pick<OrchestrationTask, "action_type" | "requires_approval" | "input_data">) {
  return task.requires_approval === true
    || (actionRequiresConfirmation(task.action_type) && task.input_data.confirmed !== true && task.input_data.explicit_order !== true);
}

export function taskIdempotencyKey(parentExecutionId: string, task: Pick<OrchestrationTask, "plan_id" | "task_id" | "workflow_code">) {
  return `orchestration:${parentExecutionId}:${task.plan_id}:${task.task_id}:${task.workflow_code}`;
}

export function normalizeOrchestrationPlan(value: unknown, parentExecutionId: string): OrchestrationTask[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("ORCHESTRATION_PLAN_REQUIRED");
  const plan = value as Record<string, unknown>;
  if (typeof plan.plan_id !== "string" || !plan.plan_id.trim()) throw new Error("ORCHESTRATION_PLAN_ID_REQUIRED");
  const planId = plan.plan_id;
  if (!Array.isArray(plan.tasks) || plan.tasks.length === 0 || plan.tasks.length > maxPlanTasks) throw new Error("ORCHESTRATION_PLAN_TASK_LIMIT_EXCEEDED");
  const taskIds = new Set<string>();
  const tasks: OrchestrationTask[] = plan.tasks.map((candidate, index): OrchestrationTask => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) throw new Error(`MALFORMED_ORCHESTRATION_TASK_${index + 1}`);
    const task = candidate as Record<string, unknown>;
    if (typeof task.task_id !== "string" || !task.task_id.trim() || taskIds.has(task.task_id)) throw new Error(`INVALID_ORCHESTRATION_TASK_ID_${index + 1}`);
    taskIds.add(task.task_id);
    const dependsOn = task.depends_on === undefined ? [] : task.depends_on;
    if (!Array.isArray(dependsOn) || dependsOn.some((dependency) => typeof dependency !== "string")) throw new Error(`INVALID_ORCHESTRATION_DEPENDENCIES_${index + 1}`);
     const normalizedDependsOn = dependsOn as string[];
    if (normalizedDependsOn.includes(task.task_id)) throw new Error(`ORCHESTRATION_TASK_SELF_DEPENDENCY_${index + 1}`);
    const normalized = normalizeOrchestrationCalls([{
      ...task,
      plan_id: planId,
      task_id: task.task_id,
      depends_on: normalizedDependsOn,
    }])[0] as OrchestrationTask;
    return {
      ...normalized,
      task_id: task.task_id,
      plan_id: planId,
      depends_on: normalizedDependsOn,
      execution_mode: task.execution_mode === "after_dependencies" ? "after_dependencies" : "parallel",
      status: typeof task.status === "string" ? task.status : "planned",
      requires_approval: task.requires_approval === true,
      idempotency_key: taskIdempotencyKey(parentExecutionId, { plan_id: planId, task_id: task.task_id, workflow_code: normalized.workflow_code }),
    };
  });
  const knownTaskIds = new Set(tasks.map((task) => task.task_id));
  for (const task of tasks) {
    if (task.depends_on?.some((dependency) => !knownTaskIds.has(dependency))) throw new Error(`UNKNOWN_ORCHESTRATION_DEPENDENCY_${task.task_id}`);
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  function visit(taskId: string) {
    if (visiting.has(taskId)) throw new Error("ORCHESTRATION_DEPENDENCY_CYCLE");
    if (visited.has(taskId)) return;
    visiting.add(taskId);
    const task = tasks.find((candidate) => candidate.task_id === taskId);
    for (const dependency of task?.depends_on || []) visit(dependency);
    visiting.delete(taskId);
    visited.add(taskId);
  }
  for (const task of tasks) visit(task.task_id);
  return tasks;
}

export function normalizeOrchestrationCalls(value: unknown): OrchestrationCall[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error("WORKFLOW_CALLS_REQUIRED");
  }

  return value.map((call, index) => {
    if (!call || typeof call !== "object" || Array.isArray(call)) {
      throw new Error(`MALFORMED_WORKFLOW_CALL_${index + 1}`);
    }

    const candidate = call as Record<string, unknown>;
    if (typeof candidate.workflow_code !== "string" || !isOperationalWorkflowCode(candidate.workflow_code) || !isRegisteredWorkflowCode(candidate.workflow_code)) {
      throw new Error(`UNAUTHORIZED_WORKFLOW_CALL_${index + 1}`);
    }

    const inputData = candidate.input_data;
    if (!inputData || typeof inputData !== "object" || Array.isArray(inputData) || Object.keys(inputData).length === 0) {
      throw new Error(`MALFORMED_WORKFLOW_INPUT_${index + 1}`);
    }
    if (candidate.tool_call_id !== undefined && candidate.tool_call_id !== null && typeof candidate.tool_call_id !== "string") {
      throw new Error(`MALFORMED_WORKFLOW_CALL_${index + 1}`);
    }
    if (candidate.action_type !== undefined && candidate.action_type !== null && typeof candidate.action_type !== "string") {
      throw new Error(`MALFORMED_WORKFLOW_CALL_${index + 1}`);
    }

    const capability = getCapabilityByWorkflow(candidate.workflow_code);
    return {
      ...candidate,
      workflow_code: candidate.workflow_code,
      capability_version: capability?.version || candidate.capability_version || "legacy",
      input_data: { ...(inputData as Record<string, unknown>) },
      tool_call_id: candidate.tool_call_id as string | null | undefined,
      action_type: candidate.action_type as string | null | undefined,
    };
  });
}

export function normalizePe08ActionRequest(value: unknown): OrchestrationCall {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("MALFORMED_ACTION_REQUEST");
  }
  const action = value as Record<string, unknown>;
  const workflowCode = typeof action.action_type === "string" ? actionWorkflowByType[action.action_type] : undefined;
  if (!workflowCode || !action.input_data || typeof action.input_data !== "object" || Array.isArray(action.input_data) || Object.keys(action.input_data).length === 0) {
    throw new Error("ACTION_NOT_ALLOWED");
  }
  return normalizeOrchestrationCalls([{
    workflow_code: workflowCode,
    input_data: action.input_data,
    tool_call_id: typeof action.tool_call_id === "string" ? action.tool_call_id : null,
    action_type: action.action_type,
  }])[0];
}

export function assertSingleCalendarAction(input: Record<string, unknown>) {
  const plan = input.plan && typeof input.plan === "object" && !Array.isArray(input.plan) ? input.plan as Record<string, unknown> : {};
  const tasks = Array.isArray(plan.tasks) ? plan.tasks : [];
  const task = tasks[0] && typeof tasks[0] === "object" && !Array.isArray(tasks[0]) ? tasks[0] as Record<string, unknown> : {};
  if (tasks.length !== 1 || !["schedule_meeting", "update_meeting"].includes(String(task.action_type))) {
    throw new AssistantPlanHttpError(422, "CALENDAR_ACTION_INVALID");
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  const secret = Deno.env.get("N8N_INGRESS_SECRET");
  if (!secret || !timingSafeEqual(req.headers.get("x-prologistica-secret"), secret)) 
    return Response.json({ error: "No autorizado" }, 
      { status: 401, headers: cors(req) });
  if (req.method !== "POST") 
    return Response.json({ error: "POST requerido" }, 
      { status: 405, headers: cors(req) });
  try {
    const body = await req.json();
    const assistantHandlers: Record<string, (admin: ReturnType<typeof adminClient>, body: Record<string, unknown>) => Promise<Record<string, unknown>>> = {
      submit_assistant_plan: submitAssistantPlan,
      submit_calendar_action: async (admin, input) => {
        assertSingleCalendarAction(input);
        return submitAssistantPlan(admin, input);
      },
      confirm_orchestration_task: confirmAssistantTask,
      reject_orchestration_task: rejectAssistantTask,
    };
    const assistantHandler = typeof body.operation === "string" ? assistantHandlers[body.operation] : undefined;
    if (assistantHandler) {
      try {
        return Response.json({ success: true, ...(await assistantHandler(adminClient(), body)) }, { headers: cors(req) });
      } catch (error) {
        if (error instanceof AssistantPlanHttpError) return Response.json({ success: false, error: error.code, ...error.details }, { status: error.status, headers: cors(req) });
        throw error;
      }
    }
    if (body.plan && !body.orchestration_plan) body.orchestration_plan = body.plan;
    if (body.operation === "dispatch_orchestration") {
      const calls = Array.isArray(body.workflow_calls) ? body.workflow_calls : [];
      const parentRequestId = body.request_id || body.parent_workflow_execution_id;
      if (!body.organization_id ||
         !body.parent_workflow_execution_id || 
         !body.conversation_id || 
         !parentRequestId || 
         (!calls.length && !body.orchestration_plan)) {
        return Response.json({ error: "Despacho de orquestación incompleto" }, 
          { status: 422, headers: cors(req) });
      }
      let normalizedCalls: OrchestrationCall[];
      try {
        normalizedCalls = body.orchestration_plan
          ? normalizeOrchestrationPlan(body.orchestration_plan, body.parent_workflow_execution_id)
          : normalizeOrchestrationCalls(calls);
      } catch (error) {
        return Response.json({ error: error instanceof Error ? error.message : "WORKFLOW_CALLS_INVALID" },
          { status: 422, headers: cors(req) });
      }
      const admin = adminClient();
      let planRecordId: string | null = null;
      if (body.orchestration_plan) {
        const planValidation = validateOrchestrationPlan(body.orchestration_plan);
        if (!planValidation.success) return Response.json({ error: "ORCHESTRATION_PLAN_INVALID", details: planValidation.error.flatten() }, { status: 422, headers: cors(req) });
        const plan = planValidation.data;
        const planKey = body.idempotency_key || `plan:${parentRequestId}`;
        const { data: existingPlan, error: existingPlanError } = await admin.from("assistant_orchestration_plans").select("id,status").eq("organization_id", body.organization_id).eq("idempotency_key", planKey).maybeSingle();
        if (existingPlanError) throw existingPlanError;
        const planRequiresApproval = normalizedCalls.some((call) => taskRequiresApproval(call as OrchestrationTask));
        const targetPlanStatus: PlanStatus = planRequiresApproval ? "awaiting_confirmation" : "running";
        const planClosed = existingPlan?.status === "completed" || existingPlan?.status === "cancelled";
        if (existingPlan?.status && !planClosed) assertPlanTransition(existingPlan.status as PlanStatus, targetPlanStatus);
        planRecordId = existingPlan?.id || null;
        if (!planClosed) {
          const { data: planRecord, error: planError } = await admin.from("assistant_orchestration_plans").upsert({
          organization_id: body.organization_id,
          conversation_id: body.conversation_id,
          parent_workflow_execution_id: body.parent_workflow_execution_id,
          request_id: parentRequestId,
          created_by: body.user_id || null,
          intent_kind: plan.intent_kind,
          capability: typeof body.input_data?.target_capability === "string" ? body.input_data.target_capability : plan.intent_kind,
          runtime_version: typeof body.input_data?.runtime_version === "string" ? body.input_data.runtime_version : "2.0",
          status: targetPlanStatus,
          normalized_request: body.input_data || {},
          plan_json: plan,
          policy_snapshot: { source: "workflow-bridge", version: 1 },
          max_steps: plan.limits.max_total_steps,
          max_retries: plan.limits.max_retries,
          requires_confirmation: planRequiresApproval,
          confirmation_status: planRequiresApproval ? "pending" : "not_required",
          idempotency_key: planKey,
          started_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }, { onConflict: "organization_id,idempotency_key" }).select("id").single();
          if (planError) throw planError;
          planRecordId = planRecord.id;
        }
      }
      for (const call of normalizedCalls) {
        if (call.workflow_code !== "CREATOR01" || typeof call.input_data.creation_id === "string") continue;
        const creationType = call.input_data.creation_type === "spreadsheet" ? "spreadsheet" : "document";
        const creationKey = `${body.idempotency_key || parentRequestId}:${call.tool_call_id || creationType}:creation`;
        const { data: existingCreation, error: existingCreationError } = await admin.from("creations")
          .select("id")
          .eq("organization_id", body.organization_id)
          .eq("idempotency_key", creationKey)
          .maybeSingle();
        if (existingCreationError) throw existingCreationError;
        const creation = existingCreation || (await admin.from("creations").insert({
          organization_id: body.organization_id,
          created_by: body.user_id || null,
          case_id: body.case_id || null,
          conversation_id: body.conversation_id || null,
          source_message_id: body.source_message_id || null,
          idempotency_key: creationKey,
          creation_type: creationType,
          status: "queued",
          title: typeof call.input_data.title === "string" ? call.input_data.title.slice(0, 240) : "Artifact",
          prompt: typeof call.input_data.instructions === "string" ? call.input_data.instructions.slice(0, 12000) : null,
          context_snapshot: call.input_data.context_snapshot || {},
          metadata: { source: "orchestrator", workflow_code: "CREATOR01", source_refs: call.input_data.source_refs || [] },
        }).select("id").single()).data;
        if (!creation?.id) throw new Error("CREATION_NOT_CREATED");
        call.input_data = { ...call.input_data, creation_id: creation.id, creation_type: creationType };
      }
      if (body.input_data?.intent || body.input_data?.target_capability || body.input_data?.workflow_alias) {
        await admin.from("conversations").update({ pending_intent: {
          status: "executing",
          intent: body.input_data.intent || null,
          normalized_request: body.input_data.normalized_request || body.input_data.content || null,
          target_capability: body.input_data.target_capability || null,
          workflow_alias: body.input_data.workflow_alias || null,
          case_reference: body.input_data.case_reference || null,
          collected_fields: body.input_data.collected_fields || {},
          missing_fields: body.input_data.missing_fields || [],
          request_id: parentRequestId,
        } }).eq("id", body.conversation_id).eq("organization_id", body.organization_id);
      }
      await recordAssistantProgress(admin, {
        organization_id: body.organization_id,
        conversation_id: body.conversation_id,
        request_id: parentRequestId,
        workflow_execution_id: body.parent_workflow_execution_id,
        source_channel: body.source_channel || "dashboard",
        status: "orchestrator_selected",
        progress_order: 30,
      });
      const planId = typeof body.orchestration_plan?.plan_id === "string" ? body.orchestration_plan.plan_id : null;
      const confirmationChallengeByTaskId = new Map<string, string>();
      if (planId) {
        const { data: existingTasks, error: existingTasksError } = await admin.from("assistant_orchestration_tasks")
          .select("task_id,status,input_data,result_data,error_data,started_at,completed_at,attempt_count,confirmation_challenge,confirmation_expires_at,confirmation_status")
          .eq("organization_id", body.organization_id)
          .eq("plan_id", planId);
        if (existingTasksError) throw existingTasksError;
        type ExistingTask = { task_id: string; status: string; input_data?: Record<string, unknown> | null; result_data?: unknown; error_data?: unknown; started_at?: string | null; completed_at?: string | null; attempt_count?: number; confirmation_challenge?: string | null; confirmation_expires_at?: string | null; confirmation_status?: string | null };
        const existingTaskById = new Map<string, ExistingTask>();
        for (const rawTask of existingTasks || []) {
          const existingTask = rawTask as ExistingTask;
          existingTaskById.set(existingTask.task_id, existingTask);
        }
        const taskRows = normalizedCalls.map((call) => {
          const task = call as OrchestrationTask;
          const existingTask = existingTaskById.get(task.task_id);
          const terminal = existingTask && ["completed", "failed", "cancelled", "blocked"].includes(existingTask.status);
          const requiresApproval = taskRequiresApproval(task);
          const confirmationPending = requiresApproval || task.input_data.confirmed === true;
          const confirmationChallenge = confirmationPending
            ? existingTask?.confirmation_challenge || crypto.randomUUID()
            : existingTask?.confirmation_challenge || null;
          if (confirmationChallenge && task.task_id) confirmationChallengeByTaskId.set(task.task_id, confirmationChallenge);
          return {
            organization_id: body.organization_id,
            conversation_id: body.conversation_id,
            parent_workflow_execution_id: body.parent_workflow_execution_id,
            plan_record_id: planRecordId,
            source_request_id: parentRequestId,
            plan_id: planId,
            task_id: task.task_id,
            workflow_code: task.workflow_code,
            action_type: task.action_type || null,
            tool_call_id: task.tool_call_id || null,
            capability_version: task.capability_version || "legacy",
            depends_on: task.depends_on || [],
            status: terminal ? existingTask.status : requiresApproval ? "waiting_approval" : task.depends_on?.length ? "planned" : "ready",
            input_data: terminal ? existingTask.input_data || {} : task.input_data,
            result_data: terminal ? existingTask.result_data || {} : {},
            error_data: terminal ? existingTask.error_data || {} : {},
            started_at: terminal ? existingTask.started_at || null : null,
            completed_at: terminal ? existingTask.completed_at || null : null,
            attempt_count: terminal ? existingTask.attempt_count || 0 : 0,
            max_attempts: 2,
            requires_approval: requiresApproval,
            confirmation_challenge: confirmationChallenge,
            confirmation_expires_at: confirmationPending
              ? existingTask?.confirmation_expires_at || new Date(Date.now() + 15 * 60_000).toISOString()
              : null,
            confirmation_status: confirmationPending ? "pending" : "not_required",
            idempotency_key: task.idempotency_key,
            updated_at: new Date().toISOString(),
          };
        });
        const { error: taskError } = await admin.from("assistant_orchestration_tasks").upsert(taskRows, { onConflict: "organization_id,plan_id,task_id" });
        if (taskError) throw taskError;
      }
      const requiresApproval = (call: OrchestrationCall) => taskRequiresApproval(call as OrchestrationTask);
      const dispatchableCalls = normalizedCalls.filter((call) => !requiresApproval(call) && (!Array.isArray((call as OrchestrationTask).depends_on) || (call as OrchestrationTask).depends_on?.length === 0));
      const dispatched = [];
      const blocked = normalizedCalls.filter((call) => requiresApproval(call) || (Array.isArray((call as OrchestrationTask).depends_on) && (call as OrchestrationTask).depends_on?.length)).map((call) => ({ workflow_code: call.workflow_code, task_id: (call as OrchestrationTask).task_id, confirmation_challenge: requiresApproval(call) ? confirmationChallengeByTaskId.get((call as OrchestrationTask).task_id) || null : null, status: requiresApproval(call) ? "waiting_approval" : "waiting_dependencies" }));
      const errors = [];
      for (const call of dispatchableCalls) {
        await recordAssistantProgress(admin, {
          organization_id: body.organization_id,
          conversation_id: body.conversation_id,
          request_id: parentRequestId,
          workflow_execution_id: body.parent_workflow_execution_id,
          source_channel: body.source_channel || "dashboard",
          status: "workflow_selected",
          progress_order: 40,
          metadata: { workflow_code: call.workflow_code },
        });
        const requestId = crypto.randomUUID();
        const task = call as OrchestrationTask;
        if (task.input_data.confirmed === true) {
          const challenge = typeof task.input_data.confirmation_challenge === "string" ? task.input_data.confirmation_challenge : null;
          let challengeQuery = admin.from("assistant_orchestration_tasks")
            .update({ confirmation_status: "consumed", confirmed_at: new Date().toISOString(), confirmed_by: body.user_id || null, updated_at: new Date().toISOString() })
            .eq("organization_id", body.organization_id)
            .eq("plan_id", task.plan_id)
            .eq("task_id", task.task_id)
            .eq("confirmation_status", "pending")
            .gt("confirmation_expires_at", new Date().toISOString());
          if (challenge) challengeQuery = challengeQuery.eq("confirmation_challenge", challenge);
          const { data: consumedTask, error: challengeError } = await challengeQuery.select("id").maybeSingle();
          if (challengeError || !consumedTask) {
            errors.push({ workflow_code: call.workflow_code, task_id: task.task_id || null, error: "CONFIRMATION_CHALLENGE_INVALID" });
            continue;
          }
        }
        const idempotencyKey = typeof task.task_id === "string" && typeof task.plan_id === "string"
          ? taskIdempotencyKey(body.parent_workflow_execution_id, task)
          : `orchestration:${body.parent_workflow_execution_id}:${call.workflow_code}`;
        const existingExecutionQuery = admin.from("workflow_executions")
          .select("id,status,workflow_code")
          .eq("idempotency_key", idempotencyKey)
          .eq("workflow_code", call.workflow_code)
          .in("status", ["running", "success"]);
        const { data: existingExecution } = await existingExecutionQuery
          .order("started_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (existingExecution) {
          dispatched.push({ workflow_code: call.workflow_code, workflow_execution_id: existingExecution.id, duplicate: true });
          continue;
        }
        const childPayload = {
          event_type: "orchestrated_command",
          workflow_code: call.workflow_code,
          request_id: requestId,
          correlation_id: body.conversation_id || body.parent_workflow_execution_id,
          idempotency_key: idempotencyKey,
          organization_id: body.organization_id,
          user_id: body.user_id || null,
          case_id: body.case_id || null,
          conversation_id: body.conversation_id || null,
          parent_workflow_execution_id: body.parent_workflow_execution_id,
          orchestration_id: body.orchestration_id || body.parent_workflow_execution_id,
          plan_id: task.plan_id || body.orchestration_plan?.plan_id || null,
          task_id: task.task_id || null,
          depends_on: task.depends_on || [],
          tool_call_id: call.tool_call_id || null,
          source_channel: body.source_channel || "dashboard",
          input_data: { ...(body.input_data || {}), ...(call.input_data || {}), explicit_order: task.input_data.explicit_order === true, confirmed: task.input_data.confirmed === true, orchestration: { parent_workflow_execution_id: body.parent_workflow_execution_id, plan_id: task.plan_id || body.orchestration_plan?.plan_id || null, task_id: task.task_id || null, depends_on: task.depends_on || [] } },
        };
        try {
          const executionId = await createExecution(admin, childPayload);
          const taskContract = buildWorkflowTaskContract({
            request_id: body.request_id || parentRequestId,
            plan_id: task.plan_id || body.orchestration_plan?.plan_id || body.plan?.plan_id,
            task_id: task.task_id || call.tool_call_id || call.workflow_code,
            workflow_execution_id: executionId,
            organization_id: body.organization_id,
            conversation_id: body.conversation_id,
            input_data: childPayload.input_data,
            dependency_context: (childPayload.input_data as Record<string, unknown>).orchestration && typeof (childPayload.input_data as Record<string, unknown>).orchestration === "object" ? ((childPayload.input_data as Record<string, unknown>).orchestration as Record<string, unknown>).dependency_context || {} : {},
          });
          childPayload.input_data = { ...childPayload.input_data, task_contract: taskContract };
          await admin.from("workflow_executions").update({ input_data: { ...childPayload, input_data: childPayload.input_data } }).eq("id", executionId);
          if (task.task_id && task.plan_id) {
            await admin.from("assistant_orchestration_tasks").update({ status: "running", started_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("organization_id", body.organization_id).eq("plan_id", task.plan_id).eq("task_id", task.task_id);
          }
          await triggerWorkflow({ ...childPayload, workflow_execution_id: executionId, action_type: call.action_type || "orchestrated_command" });
          dispatched.push({ workflow_code: call.workflow_code, task_id: task.task_id || null, workflow_execution_id: executionId });
        } catch (error) {
          const message = error instanceof Error ? error.message : "CHILD_WORKFLOW_DISPATCH_FAILED";
          errors.push({ workflow_code: call.workflow_code, error: message });
          await admin.from("workflow_events").insert({
            organization_id: body.organization_id,
            workflow_execution_id: body.parent_workflow_execution_id,
            event_type: "orchestration.child_dispatch_failed",
            event_data: { workflow_code: call.workflow_code, error: message },
            idempotency_key: `${idempotencyKey}:failed`,
          });
        }
      }
      if (!dispatched.length && errors.length)
        return Response.json({ success: false, status: "failed", dispatched, blocked, errors },
      { status: 502, headers: cors(req) });
      if (!dispatched.length && !blocked.length)
        return Response.json({ error: "No hay destinos operacionales autorizados" },
      { status: 422, headers: cors(req) });
      const waitingForApproval = blocked.some((item) => item.status === "waiting_approval");
      return Response.json({ success: errors.length === 0, status: errors.length ? "partial" : waitingForApproval ? "waiting_approval" : blocked.length ? "waiting_dependencies" : "dispatched", plan_id: planId, dispatched, blocked, errors },
      { headers: cors(req) });
    }
    if (!body.workflow_code || !body.workflow_execution_id || !body.organization_id) 
      return Response.json({ error: "Contrato incompleto" }, 
      { status: 422, headers: cors(req) });
      
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const callbackSecret = Deno.env.get("N8N_WEBHOOK_SECRET");
    if (!supabaseUrl || !callbackSecret) throw new Error("CALLBACK_NOT_CONFIGURED");
    const callback = await fetch(`${supabaseUrl.replace(/\/$/, "")}/functions/v1/webhooks`, { 
      method: "POST", 
      headers: { "content-type": "application/json", "x-n8n-webhook-secret": callbackSecret }, 
      body: JSON.stringify(body) 
    });
    const result = await callback.json().catch(() => ({}));
    return Response.json(result, { status: callback.ok ? 200 : callback.status, headers: cors(req) });
  } catch (error) {
    const candidate = error as { message?: string; details?: string; hint?: string; code?: string } | null;
    const message = error instanceof Error
      ? error.message
      : [candidate?.message, candidate?.details, candidate?.hint, candidate?.code].filter(Boolean).join(" | ") || "No se pudo guardar el resultado";
    return Response.json({ error: message }, 
      { status: 500, headers: cors(req) });
  }
});
