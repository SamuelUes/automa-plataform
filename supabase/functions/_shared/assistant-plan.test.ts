import { DOMAIN_TARGET } from "./assistant-actions.ts";
import {
  blockedTaskIds,
  buildAssistantPlan,
  buildCaseAssistantPlan,
  dependencyContext,
  documentAnalysisSourceContent,
  ensureDocumentAnalysisCreationPlan,
  hasCompleteDocumentAnalysis,
  dispatchableTaskIds,
  initialTaskStatus,
  planHash,
  planOutcome,
} from "./assistant-plan.ts";

declare const Deno: { test(name: string, fn: () => void | Promise<void>): void };

const REQUEST = "00000000-0000-4000-8000-000000000001";
const CASE = "00000000-0000-4000-8000-000000000002";
const EMAIL = "00000000-0000-4000-8000-000000000003";

function expectPlanError(raw: unknown, message: string) {
  try {
    buildAssistantPlan(raw, REQUEST);
  } catch (error) {
    if (error instanceof Error && error.message === message) return;
    throw new Error(`expected ${message}, got ${error instanceof Error ? error.message : error}`);
  }
  throw new Error(`expected ${message}`);
}

Deno.test("buildAssistantPlan resolves targets and approval server-side", () => {
  const plan = buildAssistantPlan({
    intent_kind: "multi_step",
    tasks: [
      { task_id: "case", action_type: "create_case", input_data: { title: "Factura vencida", confirmed: true } },
      { task_id: "link", action_type: "link_emails_to_case", input_data: { email_ids: [EMAIL] }, depends_on: ["case"] },
      { task_id: "doc", action_type: "create_artifact", input_data: { title: "Reporte", instructions: "Resumen", workflow_code: "PE08" } },
      { task_id: "delegate", action_type: "delegate_case", input_data: { case_id: CASE, assigned_to: CASE } },
    ],
  }, REQUEST);
  if (plan.plan_id !== `assistant:${REQUEST}`) throw new Error("plan id must be derived from the request");
  const [caseTask, link, doc, delegate] = plan.tasks;
  if (caseTask.workflow_code !== "COMMAND01" || !caseTask.requires_approval || "confirmed" in caseTask.input_data) throw new Error("create_case must require approval and drop confirmed");
  if (link.depends_on[0] !== "case") throw new Error("dependency lost");
  if (doc.workflow_code !== "CREATOR01" || doc.action_type !== "create_document" || doc.requires_approval) throw new Error("document task");
  if (delegate.workflow_code !== DOMAIN_TARGET) throw new Error("delegation must use the domain executor");
});

Deno.test("buildAssistantPlan rejects invalid plans with task context", () => {
  expectPlanError({ tasks: [] }, "PLAN_TASK_LIMIT");
  expectPlanError({ tasks: [{ task_id: "a", action_type: "drop_table", input_data: {} }] }, "ACTION_NOT_ALLOWED");
  expectPlanError({ tasks: [{ task_id: "a", action_type: "create_document", input_data: { title: "x" } }] }, "ACTION_INPUT_INVALID:instructions");
  expectPlanError({ tasks: [{ task_id: "a", action_type: "create_case", input_data: { title: "Caso" }, depends_on: ["zzz"] }] }, "PLAN_UNKNOWN_DEPENDENCY");
  expectPlanError({
    tasks: [
      { task_id: "a", action_type: "create_case", input_data: { title: "A caso" }, depends_on: ["b"] },
      { task_id: "b", action_type: "create_case", input_data: { title: "B caso" }, depends_on: ["a"] },
    ],
  }, "PLAN_DEPENDENCY_CYCLE");
});

Deno.test("PE13 plans bind every task to the current case and reject other actions or case ids", () => {
  const plan = buildCaseAssistantPlan({
    tasks: [{ task_id: "resolve", action_type: "resolve_case", input_data: {} }],
  }, REQUEST, CASE);
  if (plan.tasks[0].input_data.case_id !== CASE || !plan.tasks[0].requires_approval) throw new Error("case action must be scoped and confirmed");
  expectCasePlanError({ tasks: [{ task_id: "other", action_type: "resolve_case", input_data: { case_id: EMAIL } }] }, "CASE_SCOPE_MISMATCH");
  expectCasePlanError({ tasks: [{ task_id: "new", action_type: "create_case", input_data: { title: "Otro caso" } }] }, "CASE_ACTION_NOT_ALLOWED");
  expectCasePlanError({ tasks: [{ task_id: "mail", action_type: "create_email_rule", input_data: { name: "Regla", match_conditions: {}, action_config: {} } }] }, "CASE_ACTION_NOT_ALLOWED");
});

function expectCasePlanError(raw: unknown, message: string) {
  try {
    buildCaseAssistantPlan(raw, REQUEST, CASE);
  } catch (error) {
    if (error instanceof Error && error.message === message) return;
    throw new Error(`expected ${message}, got ${error instanceof Error ? error.message : error}`);
  }
  throw new Error(`expected ${message}`);
}

Deno.test("executive assistant plans retain a selected document-link case for server validation", () => {
  const plan = buildAssistantPlan({
    tasks: [{ task_id: "link", action_type: "link_document_to_case", input_data: { case_id: CASE, source_type: "creation", source_id: EMAIL } }],
  }, REQUEST);
  const task = plan.tasks[0];
  if (task.input_data.case_id !== CASE || task.workflow_code !== DOMAIN_TARGET || task.requires_approval) throw new Error("executive document link target was not preserved");
});

Deno.test("case assistant binds document linking to the current case", () => {
  const plan = buildCaseAssistantPlan({
    tasks: [{ task_id: "link", action_type: "link_document_to_case", input_data: { source_type: "document_analysis", source_id: EMAIL } }],
  }, REQUEST, CASE);
  const task = plan.tasks[0];
  if (task.input_data.case_id !== CASE || task.workflow_code !== DOMAIN_TARGET || task.requires_approval) throw new Error("document link must be scoped to the active case");
  expectCasePlanError({ tasks: [{ task_id: "link", action_type: "link_document_to_case", input_data: { case_id: EMAIL, source_type: "creation", source_id: EMAIL } }] }, "CASE_SCOPE_MISMATCH");
});

Deno.test("planHash is stable across key order and dependency order", () => {
  const a = planHash([{ task_id: "t1", action_type: "create_case", input_data: { title: "x", priority: "high" }, depends_on: ["b", "a"] }]);
  const b = planHash([{ task_id: "t1", action_type: "create_case", input_data: { priority: "high", title: "x" }, depends_on: ["a", "b"] }]);
  if (a !== b) throw new Error("hash unstable");
});

Deno.test("task scheduling respects approvals, dependencies and failures", () => {
  if (initialTaskStatus({ requires_approval: true, depends_on: [] }) !== "waiting_approval") throw new Error("approval first");
  if (initialTaskStatus({ requires_approval: false, depends_on: ["a"] }) !== "planned") throw new Error("planned");
  const tasks = [
    { task_id: "a", status: "completed", depends_on: [] },
    { task_id: "b", status: "planned", depends_on: ["a"] },
    { task_id: "c", status: "waiting_approval", depends_on: ["a"], confirmation_status: "consumed" },
    { task_id: "d", status: "waiting_approval", depends_on: [], confirmation_status: "pending" },
    { task_id: "e", status: "failed", depends_on: [] },
    { task_id: "f", status: "planned", depends_on: ["e"] },
    { task_id: "g", status: "planned", depends_on: ["f"] },
  ];
  if (dispatchableTaskIds(tasks).join() !== "b,c") throw new Error(dispatchableTaskIds(tasks).join());
  if (blockedTaskIds(tasks).join() !== "f,g") throw new Error(blockedTaskIds(tasks).join());
  if (planOutcome(tasks) !== "waiting_approval") throw new Error("pending confirmation keeps the plan waiting");
  if (planOutcome([{ task_id: "a", status: "completed", depends_on: [] }, { task_id: "b", status: "blocked", depends_on: [] }]) !== "partial") throw new Error("partial");
});

Deno.test("dependencyContext exposes generated case and email ids", () => {
  const context = dependencyContext([{ result_data: { case: { id: CASE } } }, { result_data: { emails: [{ id: EMAIL }] } }]);
  if (context.case_id !== CASE || (context.email_ids as string[])[0] !== EMAIL) throw new Error("dependency context");
});

Deno.test("dependencyContext forwards extracted document analysis to dependent creation", () => {
  const context = dependencyContext([{ result_data: { analysis: { analyses: [{ id: "analysis-1", name: "notes.pdf", analysis: "Decisión: automatizar cotizaciones." }, { id: "analysis-2", name: "empty.pdf", analysis: "" }] } } }]);
  if (context.source_content !== "Archivo: notes.pdf\nDecisión: automatizar cotizaciones.") throw new Error("document analysis content was not forwarded");
  if ((context.analyses as unknown[]).length !== 1) throw new Error("empty analysis must not be forwarded");
});

Deno.test("dependencyContext excludes unsupported empty document analysis", () => {
  const context = dependencyContext([{ result_data: { analysis: { analyses: [{ name: "empty.pdf", analysis: "" }] } } }]);
  if ("source_content" in context || "analyses" in context) throw new Error("empty analysis must not be passed to document creation");
});

Deno.test("document analysis completion rejects empty, missing and unavailable sources", () => {
  if (!hasCompleteDocumentAnalysis(["a"], [{ id: "a", analysis: "Resumen válido." }])) throw new Error("valid document analysis should complete");
  if (hasCompleteDocumentAnalysis(["a"], [{ id: "a", analysis: "" }])) throw new Error("empty analysis must not complete");
  if (hasCompleteDocumentAnalysis(["a"], [{ id: "a", analysis: "ANALYSIS_UNAVAILABLE" }])) throw new Error("unavailable text must not complete");
  if (hasCompleteDocumentAnalysis(["a", "b"], [{ id: "a", analysis: "Resumen válido." }])) throw new Error("all requested files must have an analysis");
});

Deno.test("documentAnalysisSourceContent resolves completed source references", () => {
  const id = "00000000-0000-4000-8000-000000000004";
  const content = documentAnalysisSourceContent([{ type: "document_analysis", id }], [{
    id,
    original_name: "notes.pdf",
    processing_status: "completed",
    analysis_result: { analysis: "Decisión: automatizar cotizaciones." },
  }]);
  if (content !== "Archivo: notes.pdf\nDecisión: automatizar cotizaciones.") throw new Error("document analysis source was not resolved");
});

Deno.test("documentAnalysisSourceContent fails closed for unavailable source refs", () => {
  const id = "00000000-0000-4000-8000-000000000004";
  for (const rows of [[], [{ id: "other", processing_status: "completed", analysis_result: { analysis: "Texto" } }], [{ id, processing_status: "analyzing", analysis_result: { analysis: "Texto" } }], [{ id, processing_status: "completed", analysis_result: { analysis: "" } }]]) {
    try {
      documentAnalysisSourceContent([{ type: "document_analysis", id }], rows);
      throw new Error("unavailable document analysis must fail");
    } catch (error) {
      if (!(error instanceof Error) || error.message !== "DOCUMENT_ANALYSIS_SOURCE_UNAVAILABLE") throw error;
    }
  }
  if (documentAnalysisSourceContent([{ type: "case", id }], []) !== null) throw new Error("non-document refs should not create source content");
});

Deno.test("compound attachment intent adds a dependent document task to an analysis-only plan", () => {
  const id = "00000000-0000-4000-8000-000000000007";
  const compound = ensureDocumentAnalysisCreationPlan({
    intent_kind: "document_analysis",
    tasks: [{ task_id: "analyze_uploaded_document", action_type: "analyze_documents", input_data: { analysis_ids: [id] }, depends_on: [] }],
  }, [id], ["brief.pdf"], "Analiza el archivo y crea un documento nuevo");
  const plan = buildAssistantPlan(compound, REQUEST);
  const analysis = plan.tasks.find((task) => task.action_type === "analyze_documents");
  const creation = plan.tasks.find((task) => task.action_type === "create_document");
  if (!analysis || !creation || creation.depends_on[0] !== analysis.task_id) throw new Error("document creation must depend on its analysis");
  if ((creation.input_data.source_refs as Array<{ id: string }>)[0]?.id !== id) throw new Error("document source reference was not enforced");
  if (creation.input_data.title !== "Análisis de brief") throw new Error("document title was not derived from the attachment");
});
