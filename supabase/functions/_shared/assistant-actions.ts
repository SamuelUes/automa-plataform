import { z } from "./validation.ts";

/** Workflows currently deployed and reachable in n8n (keep in sync with the n8n instance). */
export const deployedWorkflowCodes = new Set([
  "PE01", "PE02", "PE03", "PE05", "PE07", "PE10",
  "COMMAND01", "CREATOR01", "DOC_ANALYSIS01", "CAL01",
]);

/** Pseudo target: executed synchronously by the `actions` Edge Function in internal mode. */
export const DOMAIN_TARGET = "DOMAIN";

const uuid = z.string().uuid();
const isoDate = z.string().trim().min(10).max(40).refine((value: string) => !Number.isNaN(Date.parse(value)), "fecha ISO inválida");
const text = (max: number) => z.string().trim().min(1).max(max);
const reason = text(2000).optional();
const meetingUrl = z.string().trim().max(2000).regex(/^https:\/\//i, "debe ser un enlace https");
const meetingProvider = z.enum(["google_meet", "zoom", "teams", "other"]);
const meetingReminders = z.object({
  email_minutes: z.number().int().min(0).max(40320).nullable(),
  notify_attendees: z.boolean().optional(),
}).strict();
const meetingAttendee = z.union([
  z.string().email(),
  z.object({ email: z.string().email(), name: text(240).optional(), user_id: uuid.optional() }).strict(),
]);

export type AssistantActionDefinition = {
  action_type: string;
  target: string;
  description_es: string;
  required_fields: string[];
  optional_fields: string[];
  requires_confirmation: boolean;
  schema: z.ZodTypeAny;
  summary: (input: Record<string, unknown>) => string;
};

function define(definition: Omit<AssistantActionDefinition, "required_fields" | "optional_fields"> & { required_fields?: string[]; optional_fields?: string[] }): AssistantActionDefinition {
  const shape = (definition.schema instanceof z.ZodEffects ? definition.schema.innerType() : definition.schema) as z.ZodObject<z.ZodRawShape>;
  const keys = Object.keys(shape.shape || {});
  const required = definition.required_fields || keys.filter((key) => !shape.shape[key].isOptional());
  return {
    ...definition,
    required_fields: required,
    optional_fields: definition.optional_fields || keys.filter((key) => !required.includes(key)),
  };
}

const quote = (value: unknown, fallback: string) => typeof value === "string" && value.trim() ? `"${value.trim().slice(0, 80)}"` : fallback;

const definitions: AssistantActionDefinition[] = [
  define({
    action_type: "create_document",
    target: "CREATOR01",
    description_es: "Crear un documento, reporte u hoja de cálculo descargable a partir de un brief completo con los datos ya consultados.",
    requires_confirmation: false,
    schema: z.object({
      title: text(240),
      instructions: text(12000),
      case_id: uuid.optional(),
      format: z.enum(["pdf", "docx", "xlsx", "csv", "md"]).default("pdf"),
      creation_type: z.enum(["document", "spreadsheet"]).optional(),
      source_refs: z.array(z.record(z.unknown())).max(50).optional(),
      context_snapshot: z.record(z.unknown()).optional(),
    }).strict(),
    summary: (input) => `Crear el documento ${quote(input.title, "solicitado")}`,
  }),
  define({
    action_type: "create_email_draft",
    target: "PE03",
    description_es: "Preparar un borrador de respuesta (nunca se envía automáticamente).",
    requires_confirmation: false,
    required_fields: ["instructions", "email_id|case_id"],
    schema: z.object({
      instructions: text(4000),
      email_id: uuid.optional(),
      case_id: uuid.optional(),
      tone: text(80).optional(),
    }).strict().refine((value: { email_id?: string; case_id?: string }) => Boolean(value.email_id || value.case_id), { message: "email_id o case_id es obligatorio", path: ["email_id"] }),
    summary: () => "Preparar un borrador de respuesta",
  }),
  define({
    action_type: "analyze_documents",
    target: "DOC_ANALYSIS01",
    description_es: "Analizar archivos adjuntos por el usuario (requiere analysis_ids).",
    requires_confirmation: false,
    schema: z.object({
      analysis_ids: z.array(uuid).min(1).max(10),
      case_id: uuid.optional(),
      question: text(4000).optional(),
    }).strict(),
    summary: () => "Analizar los archivos adjuntos",
  }),
  define({
    action_type: "link_document_to_case",
    target: DOMAIN_TARGET,
    description_es: "Vincular al caso un adjunto de la conversación o un documento generado por el assistant.",
    requires_confirmation: false,
    schema: z.object({
      case_id: uuid,
      source_id: uuid,
      source_type: z.enum(["document_analysis", "creation"]),
    }).strict(),
    summary: () => "Vincular el documento al caso",
  }),
  define({
    action_type: "analyze_case",
    target: DOMAIN_TARGET,
    description_es: "Lanzar el análisis formal de un caso que genera un plan de seguimiento persistido.",
    requires_confirmation: false,
    schema: z.object({ case_id: uuid }).strict(),
    summary: () => "Analizar el caso y generar su plan de seguimiento",
  }),
  define({
    action_type: "create_case",
    target: "COMMAND01",
    description_es: "Crear un caso nuevo.",
    requires_confirmation: true,
    schema: z.object({
      title: text(240),
      description: text(12000).optional(),
      priority: z.enum(["low", "normal", "high", "urgent", "critical"]).optional(),
    }).strict(),
    summary: (input) => `Crear el caso ${quote(input.title, "nuevo")}`,
  }),
  define({
    action_type: "link_emails_to_case",
    target: "COMMAND01",
    description_es: "Vincular uno o varios correos a un caso. Si depende de una tarea anterior del plan (create_case), case_id puede omitirse.",
    requires_confirmation: true,
    required_fields: ["email_ids"],
    schema: z.object({ case_id: uuid.optional(), email_ids: z.array(uuid).min(1).max(50) }).strict(),
    summary: (input) => `Vincular ${Array.isArray(input.email_ids) ? input.email_ids.length : 0} correo(s) al caso`,
  }),
  define({
    action_type: "create_email_rule",
    target: "COMMAND01",
    description_es: "Crear una regla automática de correo.",
    requires_confirmation: true,
    schema: z.object({
      name: text(240),
      description: text(2000).optional(),
      match_conditions: z.record(z.unknown()),
      action_config: z.record(z.unknown()),
    }).strict(),
    summary: (input) => `Crear la regla de correo ${quote(input.name, "")}`.trim(),
  }),
  define({
    action_type: "pause_email_rule",
    target: "COMMAND01",
    description_es: "Pausar una regla de correo.",
    requires_confirmation: true,
    schema: z.object({ rule_id: uuid }).strict(),
    summary: () => "Pausar la regla de correo",
  }),
  define({
    action_type: "resume_email_rule",
    target: "COMMAND01",
    description_es: "Reactivar una regla de correo.",
    requires_confirmation: true,
    schema: z.object({ rule_id: uuid }).strict(),
    summary: () => "Reactivar la regla de correo",
  }),
  define({
    action_type: "send_email",
    target: DOMAIN_TARGET,
    description_es: "Enviar un correo desde un buzón personal activo del usuario (connection_id de get_user_profile).",
    requires_confirmation: true,
    schema: z.object({
      connection_id: uuid,
      to: text(500),
      subject: text(500),
      body: text(50000),
      case_id: uuid.optional(),
      draft_id: uuid.optional(),
    }).strict(),
    summary: (input) => `Enviar el correo ${quote(input.subject, "")} a ${String(input.to || "").slice(0, 120)}`.replace(/\s+/g, " ").trim(),
  }),
  define({
    action_type: "approve_email",
    target: DOMAIN_TARGET,
    description_es: "Aprobar una aprobación pendiente de correo.",
    requires_confirmation: true,
    schema: z.object({ approval_id: uuid, case_id: uuid.optional() }).strict(),
    summary: () => "Aprobar la solicitud pendiente",
  }),
  define({
    action_type: "reject_approval",
    target: DOMAIN_TARGET,
    description_es: "Rechazar una aprobación pendiente.",
    requires_confirmation: true,
    schema: z.object({ approval_id: uuid, case_id: uuid.optional(), reason }).strict(),
    summary: () => "Rechazar la solicitud pendiente",
  }),
  define({
    action_type: "discard_email_draft",
    target: DOMAIN_TARGET,
    description_es: "Descartar un borrador de correo no enviado.",
    requires_confirmation: true,
    schema: z.object({ draft_id: uuid }).strict(),
    summary: () => "Descartar el borrador",
  }),
  define({
    action_type: "delegate_case",
    target: DOMAIN_TARGET,
    description_es: "Delegar un caso a una persona o departamento.",
    requires_confirmation: true,
    required_fields: ["case_id", "assigned_to|department_id"],
    schema: z.object({
      case_id: uuid,
      assigned_to: uuid.optional(),
      department_id: uuid.optional(),
      reason,
    }).strict().refine((value: { assigned_to?: string; department_id?: string }) => Boolean(value.assigned_to || value.department_id), { message: "assigned_to o department_id es obligatorio", path: ["assigned_to"] }),
    summary: () => "Delegar el caso",
  }),
  define({
    action_type: "schedule_follow_up",
    target: DOMAIN_TARGET,
    description_es: "Programar un seguimiento de un caso.",
    requires_confirmation: true,
    schema: z.object({ case_id: uuid, scheduled_for: isoDate, reason }).strict(),
    summary: (input) => `Programar un seguimiento para ${String(input.scheduled_for || "").slice(0, 16)}`,
  }),
  // verify_case is intentionally excluded: actions/index.ts writes status "verified", which is not a case_status value.
  ...(["resolve_case", "close_case"] as const).map((actionType) => define({
    action_type: actionType,
    target: DOMAIN_TARGET,
    description_es: { resolve_case: "Resolver un caso (completa sus seguimientos pendientes).", close_case: "Cerrar un caso." }[actionType],
    requires_confirmation: true,
    schema: z.object({ case_id: uuid, reason }).strict(),
    summary: () => ({ resolve_case: "Resolver el caso", close_case: "Cerrar el caso" }[actionType]),
  })),
  define({
    action_type: "schedule_meeting",
    target: DOMAIN_TARGET,
    description_es: "Agendar una reunión en un calendario conectado (connection_id de get_user_profile).",
    requires_confirmation: true,
    schema: z.object({
      connection_id: uuid,
      title: text(500),
      start_at: isoDate,
      end_at: isoDate,
      all_day: z.boolean().optional(),
      description: text(4000).optional(),
      location: text(1000).optional(),
      attendees: z.array(meetingAttendee).max(50).optional(),
      time_zone: text(120).optional(),
      meeting_url: meetingUrl.optional(),
      meeting_provider: meetingProvider.optional(),
      reminders: meetingReminders.optional(),
      case_id: uuid.optional(),
    }).strict(),
    summary: (input) => `Agendar ${quote(input.title, "la reunión")} (${String(input.start_at || "").slice(0, 16)})`,
  }),
  define({
    action_type: "update_meeting",
    target: DOMAIN_TARGET,
    description_es: "Modificar una reunión existente (event_id de list_calendar_events).",
    requires_confirmation: true,
    schema: z.object({
      event_id: uuid,
      case_id: uuid.optional(),
      title: text(500).optional(),
      start_at: isoDate.optional(),
      end_at: isoDate.optional(),
      all_day: z.boolean().optional(),
      time_zone: text(120).optional(),
      description: text(4000).optional(),
      location: text(1000).optional(),
      attendees: z.array(meetingAttendee).max(50).optional(),
      meeting_url: meetingUrl.optional(),
      meeting_provider: meetingProvider.optional(),
      reminders: meetingReminders.optional(),
    }).strict(),
    summary: () => "Actualizar la reunión",
  }),
  define({
    action_type: "cancel_meeting",
    target: DOMAIN_TARGET,
    description_es: "Cancelar una reunión existente.",
    requires_confirmation: true,
    schema: z.object({ event_id: uuid, case_id: uuid.optional(), reason }).strict(),
    summary: () => "Cancelar la reunión",
  }),
];

export const assistantActionAliases: Record<string, string> = {
  create_artifact: "create_document",
  analyze_document: "analyze_documents",
  analyze_files: "analyze_documents",
};

export const assistantActions: Record<string, AssistantActionDefinition> = Object.fromEntries(definitions.map((definition) => [definition.action_type, definition]));

export const caseAssistantActionTypes = new Set([
  "analyze_case",
  "delegate_case",
  "schedule_follow_up",
  "resolve_case",
  "close_case",
  "link_emails_to_case",
  "link_document_to_case",
  "create_email_draft",
  "send_email",
  "analyze_documents",
  "create_document",
  "schedule_meeting",
  "update_meeting",
  "cancel_meeting",
]);

/** Keys only the server may set; they are removed from any model-provided task input. */
export const serverControlledInputKeys = new Set([
  "confirmed", "explicit_order", "confirmation_challenge", "organization_id", "user_id",
  "conversation_id", "request_id", "workflow_code", "workflow_execution_id", "parent_workflow_execution_id",
  "plan_id", "task_id", "creation_id", "approval_granted", "orchestration", "task_contract",
]);

export function canonicalActionType(actionType: unknown): string | null {
  if (typeof actionType !== "string") return null;
  const canonical = assistantActionAliases[actionType] || actionType;
  return assistantActions[canonical] ? canonical : null;
}

export function isActionDeployed(definition: AssistantActionDefinition) {
  return definition.target === DOMAIN_TARGET || deployedWorkflowCodes.has(definition.target);
}

export function sanitizeActionInput(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  return Object.fromEntries(Object.entries(input as Record<string, unknown>).filter(([key]) => !serverControlledInputKeys.has(key)));
}

export type ResolvedAssistantAction = {
  action_type: string;
  target: string;
  requires_confirmation: boolean;
  input_data: Record<string, unknown>;
  summary_es: string;
};

export function resolveAssistantAction(actionType: unknown, input: unknown): ResolvedAssistantAction {
  const canonical = canonicalActionType(actionType);
  if (!canonical) throw new Error("ACTION_NOT_ALLOWED");
  const definition = assistantActions[canonical];
  if (!isActionDeployed(definition)) throw new Error("WORKFLOW_UNAVAILABLE");
  const sanitizedInput = sanitizeActionInput(input);
  if (canonical === "create_document" && sanitizedInput.creation_type !== "document" && sanitizedInput.creation_type !== "spreadsheet") {
    sanitizedInput.creation_type = sanitizedInput.format === "xlsx" || sanitizedInput.format === "csv" ? "spreadsheet" : "document";
  }
  const parsed = definition.schema.safeParse(sanitizedInput);
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map((issue: { path: Array<string | number> }) => String(issue.path[0] ?? "input")))];
    throw new Error(`ACTION_INPUT_INVALID:${fields.join(",")}`);
  }
  const inputData = parsed.data as Record<string, unknown>;
  return {
    action_type: canonical,
    target: definition.target,
    requires_confirmation: definition.requires_confirmation,
    input_data: inputData,
    summary_es: definition.summary(inputData),
  };
}

export function buildCapabilityCatalog() {
  return definitions.filter(isActionDeployed).map((definition) => ({
    action_type: definition.action_type,
    description_es: definition.description_es,
    required_fields: definition.required_fields,
    optional_fields: definition.optional_fields,
    requires_confirmation: definition.requires_confirmation,
  }));
}
