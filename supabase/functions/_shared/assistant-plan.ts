import { canonicalActionType, caseAssistantActionTypes, resolveAssistantAction } from "./assistant-actions.ts";

export const ASSISTANT_PLAN_PREFIX = "assistant:";
export const MAX_ASSISTANT_TASKS = 10;
export const CONFIRMATION_TTL_MS = 15 * 60_000;

export type AssistantPlanTask = {
  task_id: string;
  action_type: string;
  workflow_code: string;
  input_data: Record<string, unknown>;
  depends_on: string[];
  requires_approval: boolean;
  summary_es: string;
};

export type AssistantPlan = {
  plan_id: string;
  intent_kind: string;
  tasks: AssistantPlanTask[];
  hash: string;
};

export class PlanError extends Error {
  constructor(message: string, public task_id: string | null = null) {
    super(message);
    this.name = "PlanError";
  }
}

export function assistantPlanId(requestId: string) {
  return `${ASSISTANT_PLAN_PREFIX}${requestId}`;
}

export function isAssistantPlanId(planId: unknown) {
  return typeof planId === "string" && planId.startsWith(ASSISTANT_PLAN_PREFIX);
}

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value as Record<string, unknown>).sort().map((key) => [key, stable((value as Record<string, unknown>)[key])]));
  }
  return value;
}

export function planHash(tasks: Array<Pick<AssistantPlanTask, "task_id" | "action_type" | "input_data" | "depends_on">>) {
  const canonical = JSON.stringify(stable(tasks.map(({ task_id, action_type, input_data, depends_on }) => ({ task_id, action_type, input_data, depends_on: [...depends_on].sort() }))));
  let hash = 2166136261;
  for (let index = 0; index < canonical.length; index += 1) {
    hash ^= canonical.charCodeAt(index);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return `fnv1a:${hash.toString(16)}:${canonical.length}`;
}

function assertAcyclic(tasks: AssistantPlanTask[]) {
  const byId = new Map(tasks.map((task) => [task.task_id, task]));
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (taskId: string) => {
    if (visiting.has(taskId)) throw new PlanError("PLAN_DEPENDENCY_CYCLE", taskId);
    if (visited.has(taskId)) return;
    visiting.add(taskId);
    for (const dependency of byId.get(taskId)?.depends_on || []) visit(dependency);
    visiting.delete(taskId);
    visited.add(taskId);
  };
  tasks.forEach((task) => visit(task.task_id));
}

/** Validates a model-proposed plan. Workflow targets and approval requirements are decided here, never by the model. */
export function buildCaseAssistantPlan(raw: unknown, requestId: string, caseId: string): AssistantPlan {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(caseId)) {
    throw new PlanError("CASE_SCOPE_REQUIRED");
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new PlanError("PLAN_REQUIRED");
  const candidate = raw as Record<string, unknown>;
  if (!Array.isArray(candidate.tasks)) throw new PlanError("PLAN_TASK_LIMIT");
  const tasks = candidate.tasks.map((value, index) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new PlanError(`PLAN_TASK_MALFORMED:${index + 1}`);
    const task = value as Record<string, unknown>;
    const canonical = canonicalActionType(task.action_type);
    if (!canonical || !caseAssistantActionTypes.has(canonical)) {
      throw new PlanError("CASE_ACTION_NOT_ALLOWED", typeof task.task_id === "string" ? task.task_id : null);
    }
    const input = task.input_data && typeof task.input_data === "object" && !Array.isArray(task.input_data)
      ? task.input_data as Record<string, unknown>
      : {};
    if (input.case_id !== undefined && input.case_id !== caseId) {
      throw new PlanError("CASE_SCOPE_MISMATCH", typeof task.task_id === "string" ? task.task_id : null);
    }
    return { ...task, action_type: canonical, input_data: { ...input, case_id: caseId } };
  });
  return buildAssistantPlan({ ...candidate, tasks }, requestId);
}

export function buildAssistantPlan(raw: unknown, requestId: string): AssistantPlan {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new PlanError("PLAN_REQUIRED");
  const candidate = raw as Record<string, unknown>;
  const rawTasks = Array.isArray(candidate.tasks) ? candidate.tasks : null;
  if (!rawTasks || rawTasks.length === 0 || rawTasks.length > MAX_ASSISTANT_TASKS) throw new PlanError("PLAN_TASK_LIMIT");
  const seen = new Set<string>();
  const tasks = rawTasks.map((value, index): AssistantPlanTask => {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new PlanError(`PLAN_TASK_MALFORMED:${index + 1}`);
    const task = value as Record<string, unknown>;
    const taskId = typeof task.task_id === "string" && /^[a-z0-9][a-z0-9_-]{0,59}$/i.test(task.task_id) ? task.task_id : `t${index + 1}`;
    if (seen.has(taskId)) throw new PlanError("PLAN_DUPLICATE_TASK_ID", taskId);
    seen.add(taskId);
    const dependsOn = Array.isArray(task.depends_on) ? task.depends_on.filter((dependency): dependency is string => typeof dependency === "string") : [];
    if (dependsOn.includes(taskId)) throw new PlanError("PLAN_SELF_DEPENDENCY", taskId);
    let resolved;
    try {
      resolved = resolveAssistantAction(task.action_type, task.input_data);
    } catch (error) {
      throw new PlanError(`${error instanceof Error ? error.message : "ACTION_INVALID"}`, taskId);
    }
    return {
      task_id: taskId,
      action_type: resolved.action_type,
      workflow_code: resolved.target,
      input_data: resolved.input_data,
      depends_on: [...new Set(dependsOn)],
      requires_approval: resolved.requires_confirmation,
      summary_es: resolved.summary_es,
    };
  });
  for (const task of tasks) {
    const unknown = task.depends_on.find((dependency) => !seen.has(dependency));
    if (unknown) throw new PlanError("PLAN_UNKNOWN_DEPENDENCY", task.task_id);
  }
  assertAcyclic(tasks);
  const intentKind = typeof candidate.intent_kind === "string" && candidate.intent_kind.trim() ? candidate.intent_kind.trim().slice(0, 120) : "assistant_actions";
  return { plan_id: assistantPlanId(requestId), intent_kind: intentKind, tasks, hash: planHash(tasks) };
}

export function ensureDocumentAnalysisCreationPlan(raw: unknown, analysisIds: string[], fileNames: string[] = [], question?: string) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const candidate = raw as Record<string, unknown>;
  if (!Array.isArray(candidate.tasks)) return raw;
  const uniqueAnalysisIds = [...new Set(analysisIds.filter((id) => typeof id === "string" && id.trim()))];
  if (!uniqueAnalysisIds.length || uniqueAnalysisIds.length > 10) throw new PlanError("DOCUMENT_ANALYSIS_IDS_REQUIRED");
  const tasks = candidate.tasks.map((task) => task && typeof task === "object" && !Array.isArray(task)
    ? { ...(task as Record<string, unknown>), input_data: task.input_data && typeof task.input_data === "object" && !Array.isArray(task.input_data) ? { ...(task.input_data as Record<string, unknown>) } : {} }
    : task);
  const taskRecord = (task: unknown) => task && typeof task === "object" && !Array.isArray(task) ? task as Record<string, unknown> : null;
  const analysisTask = tasks.map(taskRecord).find((task) => task && canonicalActionType(task.action_type) === "analyze_documents");
  const createTask = tasks.map(taskRecord).find((task) => task && canonicalActionType(task.action_type) === "create_document");
  const uniqueTaskId = (base: string) => {
    const used = new Set(tasks.map((task) => taskRecord(task)?.task_id).filter((id): id is string => typeof id === "string"));
    if (!used.has(base)) return base;
    for (let suffix = 2; suffix <= MAX_ASSISTANT_TASKS; suffix += 1) if (!used.has(`${base}_${suffix}`)) return `${base}_${suffix}`;
    throw new PlanError("PLAN_TASK_LIMIT");
  };
  const analysisTaskId = analysisTask && typeof analysisTask.task_id === "string" && /^[a-z0-9][a-z0-9_-]{0,59}$/i.test(analysisTask.task_id)
    ? analysisTask.task_id
    : uniqueTaskId("analyze_uploaded_document");
  const sourceRefs = uniqueAnalysisIds.map((id) => ({ type: "document_analysis", id }));
  const defaultQuestion = question?.trim().slice(0, 4000) || "Analiza el contenido completo del documento de forma fiel y distingue hechos explícitos de inferencias.";
  const analysisInput = analysisTask?.input_data && typeof analysisTask.input_data === "object" && !Array.isArray(analysisTask.input_data)
    ? analysisTask.input_data as Record<string, unknown>
    : {};
  const analysisQuestion = typeof analysisInput.question === "string" && analysisInput.question.trim() ? analysisInput.question : defaultQuestion;
  const analyzedTask = {
    ...(analysisTask || {}),
    task_id: analysisTaskId,
    action_type: "analyze_documents",
    input_data: { ...analysisInput, analysis_ids: uniqueAnalysisIds, question: analysisQuestion },
    depends_on: Array.isArray(analysisTask?.depends_on) ? analysisTask.depends_on.filter((id): id is string => typeof id === "string") : [],
  };
  const existingCreateInput = createTask?.input_data && typeof createTask.input_data === "object" && !Array.isArray(createTask.input_data)
    ? createTask.input_data as Record<string, unknown>
    : {};
  const fileBaseName = fileNames.find((name) => typeof name === "string" && name.trim())?.trim().replace(/\.[^.]+$/, "").slice(0, 180) || "documento analizado";
  const createTaskId = createTask && typeof createTask.task_id === "string" && /^[a-z0-9][a-z0-9_-]{0,59}$/i.test(createTask.task_id)
    ? createTask.task_id
    : uniqueTaskId("create_analysis_document");
  const title = typeof existingCreateInput.title === "string" && existingCreateInput.title.trim()
    ? existingCreateInput.title.trim().slice(0, 240)
    : `Análisis de ${fileBaseName}`;
  const instructions = typeof existingCreateInput.instructions === "string" && existingCreateInput.instructions.trim()
    ? existingCreateInput.instructions.trim().slice(0, 12000)
    : "Elabora un informe claro en español con resumen ejecutivo, temas principales, decisiones y acuerdos, responsables y fechas solo si constan, riesgos, asuntos pendientes y datos faltantes. Distingue hechos explícitos de inferencias y no inventes información.";
  const createdTask = {
    ...(createTask || {}),
    task_id: createTaskId,
    action_type: "create_document",
    input_data: {
      ...existingCreateInput,
      title,
      format: ["pdf", "docx", "xlsx", "csv", "md"].includes(String(existingCreateInput.format)) ? existingCreateInput.format : "pdf",
      creation_type: "document",
      instructions,
      source_refs: sourceRefs,
    },
    depends_on: [...new Set([...(Array.isArray(createTask?.depends_on) ? createTask.depends_on.filter((id): id is string => typeof id === "string") : []), analysisTaskId])],
  };
  return {
    ...candidate,
    intent_kind: "document_analysis_and_creation",
    tasks: [analyzedTask, ...tasks.filter((task) => task !== analysisTask && task !== createTask), createdTask],
  };
}

export function initialTaskStatus(task: Pick<AssistantPlanTask, "requires_approval" | "depends_on">) {
  if (task.requires_approval) return "waiting_approval";
  return task.depends_on.length ? "planned" : "ready";
}

export type TaskState = {
  task_id: string;
  status: string;
  depends_on: string[];
  confirmation_status?: string | null;
};

/** Tasks that may be dispatched now: ready, planned or chat-confirmed, with every dependency completed. */
export function dispatchableTaskIds(tasks: TaskState[]) {
  const completed = new Set(tasks.filter((task) => task.status === "completed").map((task) => task.task_id));
  return tasks.filter((task) => {
    const eligible = task.status === "ready" || task.status === "planned" || (task.status === "waiting_approval" && task.confirmation_status === "consumed");
    return eligible && task.depends_on.every((dependency) => completed.has(dependency));
  }).map((task) => task.task_id);
}

/** Tasks that can never run because a dependency failed, was rejected or blocked. */
export function blockedTaskIds(tasks: TaskState[]) {
  const dead = new Set(tasks.filter((task) => ["failed", "cancelled", "blocked"].includes(task.status)).map((task) => task.task_id));
  const result = new Set<string>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const task of tasks) {
      if (result.has(task.task_id) || ["completed", "failed", "cancelled", "blocked", "running"].includes(task.status)) continue;
      if (task.depends_on.some((dependency) => dead.has(dependency) || result.has(dependency))) {
        result.add(task.task_id);
        changed = true;
      }
    }
  }
  return [...result];
}

export function planOutcome(tasks: TaskState[]) {
  const terminal = ["completed", "failed", "cancelled", "blocked"];
  if (!tasks.length) return "running";
  if (tasks.some((task) => task.status === "waiting_approval" && task.confirmation_status !== "consumed")) return "waiting_approval";
  if (!tasks.every((task) => terminal.includes(task.status))) return "running";
  if (tasks.every((task) => task.status === "completed")) return "completed";
  if (tasks.every((task) => task.status === "cancelled")) return "cancelled";
  return tasks.some((task) => task.status === "completed") ? "partial" : "failed";
}

/** Merges dependency results so chained tasks (create_case → link_emails_to_case) receive generated ids. */
export function hasCompleteDocumentAnalysis(analysisIds: string[], files: Array<Record<string, unknown>>) {
  return analysisIds.length > 0 && analysisIds.every((id) => {
    const file = files.find((candidate) => candidate.id === id) || (analysisIds.length === 1 ? files[0] : undefined);
    const analysis = typeof file?.analysis === "string" ? file.analysis.trim() : "";
    return Boolean(analysis && !analysis.startsWith("ANALYSIS_UNAVAILABLE") && !file?.analysis_error);
  });
}

export function documentAnalysisSourceContent(sourceRefs: unknown, rows: Array<Record<string, unknown>>) {
  const documentRefs = (Array.isArray(sourceRefs) ? sourceRefs : []).filter((ref): ref is Record<string, unknown> =>
    Boolean(ref && typeof ref === "object" && !Array.isArray(ref) && (ref as Record<string, unknown>).type === "document_analysis")
  );
  if (!documentRefs.length) return null;
  const ids = documentRefs.map((ref) => ref.id);
  if (ids.some((id) => typeof id !== "string" || !id.trim())) throw new Error("DOCUMENT_ANALYSIS_SOURCE_INVALID");
  const uniqueIds = [...new Set(ids as string[])];
  if (uniqueIds.length > 10) throw new Error("DOCUMENT_ANALYSIS_SOURCE_LIMIT_EXCEEDED");
  const files = uniqueIds.map((id) => {
    const row = rows.find((candidate) => candidate.id === id);
    const result = row?.analysis_result && typeof row.analysis_result === "object" && !Array.isArray(row.analysis_result)
      ? row.analysis_result as Record<string, unknown>
      : {};
    const analysis = typeof result.analysis === "string" ? result.analysis.trim() : "";
    if (!row || row.processing_status !== "completed" || !analysis || analysis.startsWith("ANALYSIS_UNAVAILABLE")) {
      throw new Error("DOCUMENT_ANALYSIS_SOURCE_UNAVAILABLE");
    }
    const name = typeof row.original_name === "string" && row.original_name.trim()
      ? row.original_name.trim()
      : typeof result.name === "string" ? result.name : "";
    return `${name ? `Archivo: ${name}\n` : ""}${analysis}`;
  });
  return files.join("\n\n---\n\n").slice(0, 30_000);
}

export function dependencyContext(results: Array<{ result_data?: unknown }>) {
  return results.reduce((context: Record<string, unknown>, dependency) => {
    const value = dependency.result_data && typeof dependency.result_data === "object" && !Array.isArray(dependency.result_data) ? dependency.result_data as Record<string, unknown> : {};
    const caseData = value.case && typeof value.case === "object" && !Array.isArray(value.case) ? value.case as Record<string, unknown> : {};
    const emails = Array.isArray(value.emails) ? value.emails : [];
    const emailIds = emails.map((email) => email && typeof email === "object" && "id" in email ? (email as { id?: unknown }).id : null).filter((id): id is string => typeof id === "string");
    const analysis = value.analysis && typeof value.analysis === "object" && !Array.isArray(value.analysis) ? value.analysis as Record<string, unknown> : {};
    const result = value.result && typeof value.result === "object" && !Array.isArray(value.result) ? value.result as Record<string, unknown> : {};
    const analysisFiles = [value.source_analyses, value.analyses, analysis.analyses, result.analyses].find(Array.isArray) as Array<Record<string, unknown>> | undefined;
    const validAnalyses = (analysisFiles || []).filter((file) => typeof file.analysis === "string" && file.analysis.trim());
    const analysisContent = validAnalyses.map((file) => `${typeof file.name === "string" ? `Archivo: ${file.name}\n` : ""}${String(file.analysis).trim()}`).join("\n\n---\n\n").slice(0, 30_000);
    const previousAnalyses = Array.isArray(context.analyses) ? context.analyses as Array<Record<string, unknown>> : [];
    const previousContent = typeof context.source_content === "string" ? context.source_content : "";
    return {
      ...context,
      ...(typeof caseData.id === "string" ? { case_id: caseData.id } : {}),
      ...(typeof value.case_id === "string" ? { case_id: value.case_id } : {}),
      ...(emailIds.length ? { email_ids: emailIds } : {}),
      ...(validAnalyses.length ? { analyses: [...previousAnalyses, ...validAnalyses], source_content: [previousContent, analysisContent].filter(Boolean).join("\n\n---\n\n").slice(0, 30_000) } : {}),
    };
  }, {});
}
