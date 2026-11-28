import {
  buildCapabilityCatalog,
  canonicalActionType,
  DOMAIN_TARGET,
  resolveAssistantAction,
  sanitizeActionInput,
} from "./assistant-actions.ts";

const CASE = "00000000-0000-4000-8000-000000000010";
const EMAIL = "00000000-0000-4000-8000-000000000011";
const CONNECTION = "00000000-0000-4000-8000-000000000012";

function expectError(action: () => unknown, message: string) {
  try {
    action();
  } catch (error) {
    if (error instanceof Error && error.message === message) return;
    throw new Error(`expected ${message}, got ${error instanceof Error ? error.message : String(error)}`);
  }
  throw new Error(`expected ${message}`);
}

Deno.test("aliases resolve to canonical assistant actions", () => {
  if (canonicalActionType("create_artifact") !== "create_document") throw new Error("create_artifact alias");
  if (canonicalActionType("analyze_files") !== "analyze_documents") throw new Error("analyze_files alias");
  if (canonicalActionType("delete_everything") !== null) throw new Error("unknown actions must be rejected");
});

Deno.test("resolveAssistantAction maps targets without trusting model-provided workflow codes", () => {
  const document = resolveAssistantAction("create_artifact", { title: "Reporte", instructions: "Resumen de casos", workflow_code: "PE08" });
  if (document.target !== "CREATOR01" || document.requires_confirmation) throw new Error("document creation must be auto-approved on CREATOR01");
  if (document.input_data.format !== "pdf") throw new Error("default format must be pdf");
  const delegate = resolveAssistantAction("delegate_case", { case_id: CASE, department_id: CASE });
  if (delegate.target !== DOMAIN_TARGET || !delegate.requires_confirmation) throw new Error("delegation must run in the domain executor with confirmation");
  const send = resolveAssistantAction("send_email", { connection_id: CONNECTION, to: "a@b.com", subject: "Hola", body: "Texto" });
  if (!send.requires_confirmation) throw new Error("send_email must require confirmation");
});

Deno.test("resolveAssistantAction strips authority flags and rejects incomplete input", () => {
  const draft = resolveAssistantAction("create_email_draft", { email_id: EMAIL, instructions: "Responde", confirmed: true, explicit_order: true, confirmation_challenge: "x" }).input_data;
  if ("confirmed" in draft || "explicit_order" in draft || "confirmation_challenge" in draft) throw new Error("authority flags must be removed");
  expectError(() => resolveAssistantAction("create_email_draft", { instructions: "Responde" }), "ACTION_INPUT_INVALID:email_id");
  expectError(() => resolveAssistantAction("create_document", { title: "Reporte" }), "ACTION_INPUT_INVALID:instructions");
  expectError(() => resolveAssistantAction("create_case", { title: "Caso", injected: true }), "ACTION_INPUT_INVALID:input");
  expectError(() => resolveAssistantAction("drop_table", {}), "ACTION_NOT_ALLOWED");
});

Deno.test("sanitizeActionInput removes server-controlled keys only", () => {
  const clean = sanitizeActionInput({ organization_id: "x", user_id: "y", title: "ok" });
  if (Object.keys(clean).join() !== "title") throw new Error("unexpected keys kept");
});

Deno.test("create_document normalizes unsupported creation_type labels to a supported artifact type", () => {
  const document = resolveAssistantAction("create_document", { title: "Análisis", instructions: "Crear reporte", format: "docx", creation_type: "analysis_report" });
  if (document.input_data.creation_type !== "document") throw new Error("analysis_report should map to document");
  const spreadsheet = resolveAssistantAction("create_document", { title: "Análisis", instructions: "Crear tabla", format: "xlsx", creation_type: "analysis_report" });
  if (spreadsheet.input_data.creation_type !== "spreadsheet") throw new Error("spreadsheet formats should keep the spreadsheet route");
});

Deno.test("link_document_to_case requires a typed source and explicit case target", () => {
  const action = resolveAssistantAction("link_document_to_case", {
    case_id: CASE,
    source_id: EMAIL,
    source_type: "document_analysis",
  });
  if (action.target !== DOMAIN_TARGET || action.requires_confirmation) throw new Error("document linking must use the domain target without extra confirmation");
  if (action.input_data.case_id !== CASE || action.input_data.source_id !== EMAIL) throw new Error("document link identifiers were lost");
  expectError(() => resolveAssistantAction("link_document_to_case", { case_id: CASE, source_type: "creation" }), "ACTION_INPUT_INVALID:source_id");
  expectError(() => resolveAssistantAction("link_document_to_case", { case_id: CASE, source_id: EMAIL, source_type: "email" }), "ACTION_INPUT_INVALID:source_type");
  expectError(() => resolveAssistantAction("link_document_to_case", { source_id: EMAIL, source_type: "creation" }), "ACTION_INPUT_INVALID:case_id");
});

Deno.test("capability catalog lists deployed actions with required fields", () => {
  const catalog = buildCapabilityCatalog();
  const document = catalog.find((entry) => entry.action_type === "create_document");
  if (!document || !document.required_fields.includes("title") || !document.required_fields.includes("instructions")) throw new Error("create_document catalog entry incomplete");
  const draft = catalog.find((entry) => entry.action_type === "create_email_draft");
  if (!draft?.required_fields.includes("email_id|case_id")) throw new Error("draft required fields must describe the alternative");
  if (catalog.some((entry) => entry.action_type === "create_artifact")) throw new Error("aliases must not be listed");
});
