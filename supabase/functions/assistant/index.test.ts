import { buildAssistantEnvelope, resolveContextRefs } from "./index.ts";

declare const Deno: { test(name: string, fn: () => void | Promise<void>): void };

const organizationId = "00000000-0000-4000-8000-000000000001";
const conversationId = "00000000-0000-4000-8000-000000000002";
const caseId = "00000000-0000-4000-8000-000000000003";
const userId = "00000000-0000-4000-8000-000000000004";
const requestId = "00000000-0000-4000-8000-000000000005";
const timerId = "00000000-0000-4000-8000-000000000006";
const deadline = "2026-09-15T12:02:00.000Z";
const lastActivityAt = "2026-09-15T12:00:00.000Z";

const activity = { timer_id: timerId, generation: 3, deadline, last_activity_at: lastActivityAt };

Deno.test("buildAssistantEnvelope includes the v3 context request and activity timer", () => {
  const envelope = buildAssistantEnvelope({
    content: "Busca el último correo del caso",
    organizationId,
    userId,
    conversationId,
    caseId,
    requestId,
    activity,
  });

  if (envelope.workflow_code !== "PE08") throw new Error("wrong workflow");
  if (envelope.request_id !== requestId) throw new Error("request was not propagated");
  if (envelope.correlation_id !== conversationId) throw new Error("correlation was not propagated");
  if (envelope.organization_id !== organizationId) throw new Error("organization was not propagated");
  if (envelope.conversation_id !== conversationId) throw new Error("conversation was not propagated");
  if (envelope.case_id !== caseId) throw new Error("case was not propagated");

  if (envelope.input_data.context_contract_version !== "conversation-context.v3") {
    throw new Error("wrong context contract version");
  }
  if (envelope.input_data.turn_kind !== "user_message") throw new Error("wrong turn kind");
  if (envelope.input_data.form_submission !== null) throw new Error("prose must not parse as a form");

  const contextRequest = envelope.input_data.context_request;
  if (contextRequest.operation !== "get_context_snapshot") throw new Error("wrong context operation");
  if (contextRequest.organization_id !== organizationId) throw new Error("context organization was not propagated");
  if (contextRequest.conversation_id !== conversationId) throw new Error("context conversation was not propagated");
  if (contextRequest.case_id !== caseId) throw new Error("context case was not propagated");
  if (contextRequest.request_id !== requestId) throw new Error("context request was not propagated");
  if (contextRequest.user_id !== userId) throw new Error("context user was not propagated");
  if (contextRequest.parameters.query_text !== "Busca el último correo del caso") throw new Error("query text missing");

  if (envelope.input_data.inactivity_timer_id !== timerId) throw new Error("timer was not preserved");
  if (envelope.input_data.inactivity_generation !== 3) throw new Error("generation was not preserved");
  if (envelope.input_data.inactivity_deadline_at !== deadline) throw new Error("deadline was not preserved");
  if (envelope.input_data.last_activity_at !== lastActivityAt) throw new Error("last activity timestamp was not preserved");
});

Deno.test("form submissions are detected deterministically", () => {
  const content = JSON.stringify({ type: "assistant_form_submission", decision: "confirm", action: "send_email", input_data: { plan_id: "assistant:r", task_id: "t", confirmation_challenge: "c" } });
  const envelope = buildAssistantEnvelope({ content, organizationId, userId, conversationId, requestId, activity });
  if (envelope.input_data.turn_kind !== "form_submission") throw new Error("form submission not detected");
  if (envelope.input_data.form_submission.decision !== "confirm") throw new Error("form payload lost");
});

Deno.test("attached document analysis plus new document intent is marked as compound", () => {
  const envelope = buildAssistantEnvelope({
    content: "Ahora analizame este documento y dame el analisis y en un documento nuevo",
    organizationId,
    userId,
    conversationId,
    requestId,
    activity,
    analysisIds: ["00000000-0000-4000-8000-000000000007"],
    analysisFiles: [{ id: "00000000-0000-4000-8000-000000000007", name: "brief.pdf" }],
  });
  if (envelope.input_data.intent_hint?.create_document_after_analysis !== true) throw new Error("compound document intent was not detected");
});

Deno.test("document analysis without a new-document request is not marked as compound", () => {
  const envelope = buildAssistantEnvelope({
    content: "Analiza este documento y resume sus puntos principales",
    organizationId,
    userId,
    conversationId,
    requestId,
    activity,
    analysisIds: ["00000000-0000-4000-8000-000000000007"],
  });
  if (envelope.input_data.intent_hint?.create_document_after_analysis !== false) throw new Error("analysis-only intent should remain analysis-only");
});

Deno.test("attached context refs reach the turn content and stay structured", () => {
  const ref = {
    type: "case" as const,
    id: caseId,
    case_id: caseId,
    label: "Caso #184: Facturación pendiente",
    detail: "cliente ABC Corporation · estado open",
  };
  const envelope = buildAssistantEnvelope({
    content: "¿Qué pasa con esto?",
    organizationId,
    userId,
    conversationId,
    caseId,
    requestId,
    activity,
    contextRefs: [ref],
  });
  if (typeof envelope.input_data.content !== "string" || !envelope.input_data.content.includes("ABC Corporation")) throw new Error("attached context block missing from content");
  if (!envelope.input_data.content.startsWith("¿Qué pasa con esto?")) throw new Error("user text must stay first");
  const refs = envelope.input_data.context_refs as Array<{ type: string; id: string }>;
  if (!Array.isArray(refs) || refs[0]?.id !== caseId || refs[0]?.type !== "case") throw new Error("structured context refs were not propagated");
  if (envelope.input_data.context_request.parameters.query_text !== "¿Qué pasa con esto?") throw new Error("query_text must keep the clean user text");
});

Deno.test("envelope without context refs keeps the bare user content", () => {
  const envelope = buildAssistantEnvelope({ content: "Hola", organizationId, userId, conversationId, requestId, activity });
  if (envelope.input_data.content !== "Hola") throw new Error("content was modified without refs");
  const refs = envelope.input_data.context_refs as unknown[];
  if (!Array.isArray(refs) || refs.length) throw new Error("unexpected context refs");
});

Deno.test("resolveContextRefs resolves calendar events by id with scoped detail", async () => {
  const eventId = "00000000-0000-4000-8000-000000000007";
  const rows: Record<string, Record<string, unknown> | null> = {
    calendar_events: {
      id: eventId,
      title: "Reunión con Manisa",
      description: "Agenda del trimestre",
      start_at: "2026-12-03T16:00:00.000Z",
      end_at: "2026-12-03T19:00:00.000Z",
      all_day: false,
      time_zone: "America/Managua",
      location: "Oficina",
      status: "confirmed",
      case_id: caseId,
      attendees: [{ email: "a@b.co" }],
      calendars: { name: "Personal", calendar_type: "personal" },
    },
  };
  const builder = (table: string, filters: Record<string, unknown> = {}): Record<string, unknown> => ({
    select() { return builder(table, filters); },
    eq(field: string, value: unknown) { return builder(table, { ...filters, [field]: value }); },
    order() { return builder(table, filters); },
    limit() { return Promise.resolve({ data: [] }); },
    maybeSingle() {
      const row = rows[table];
      return Promise.resolve({ data: row && row.id === filters.id ? row : null });
    },
  });
  const client = { from: (table: string) => builder(table) } as unknown as Parameters<typeof resolveContextRefs>[0];

  const resolved = await resolveContextRefs(client, [
    { type: "event", id: eventId },
    { type: "event", id: "00000000-0000-4000-8000-000000000008" },
  ], conversationId);

  if (resolved.length !== 1) throw new Error("missing or hidden events must be skipped");
  const ref = resolved[0];
  if (ref.type !== "event" || ref.id !== eventId) throw new Error("event identity was not preserved");
  if (!ref.label.includes("Reunión con Manisa")) throw new Error("event title missing from label");
  if (ref.case_id !== caseId) throw new Error("linked case was not propagated");
  if (!ref.detail?.includes("Oficina") || !ref.detail.includes("Personal")) throw new Error("event detail incomplete");
  if (ref.excerpt !== "Agenda del trimestre") throw new Error("description excerpt missing");
});

function mockClient(rows: Record<string, Record<string, unknown> | null>) {
  const builder = (table: string, filters: Record<string, unknown> = {}): Record<string, unknown> => ({
    select() { return builder(table, filters); },
    eq(field: string, value: unknown) { return builder(table, { ...filters, [field]: value }); },
    order() { return builder(table, filters); },
    limit() { return Promise.resolve({ data: [] }); },
    maybeSingle() {
      const row = rows[table];
      return Promise.resolve({ data: row && row.id === filters.id ? row : null });
    },
  });
  return { from: (table: string) => builder(table) } as unknown as Parameters<typeof resolveContextRefs>[0];
}

Deno.test("resolveContextRefs resolves contacts, users, departments and emails", async () => {
  const contactId = "00000000-0000-4000-8000-000000000010";
  const memberId = "00000000-0000-4000-8000-000000000011";
  const deptId = "00000000-0000-4000-8000-000000000012";
  const emailId = "00000000-0000-4000-8000-000000000013";
  const client = mockClient({
    contacts: { id: contactId, name: "Manisa Logística", email: "ops@manisa.com", phone: "+52 81 2233", company: "Manisa" },
    users: { id: memberId, full_name: "Samuel Uribe", email: "samuel@prologistica.com", role: "owner", department_id: deptId, departments: { name: "Dirección" } },
    departments: { id: deptId, name: "Operaciones", description: "Embarques", users: [{ count: 6 }] },
    emails: { id: emailId, subject: "Guía 88342", sender: { name: "Ops Manisa", email: "ops@manisa.com" }, received_at: "2026-11-28T10:00:00Z", case_id: caseId, body_text: "La guía sigue sin movimiento…" },
  });

  const resolved = await resolveContextRefs(client, [
    { type: "contact", id: contactId },
    { type: "user", id: memberId },
    { type: "department", id: deptId },
    { type: "email", id: emailId },
  ], conversationId);

  if (resolved.length !== 4) throw new Error(`expected 4 resolved refs, got ${resolved.length}`);
  const [contact, member, dept, email] = resolved;
  if (contact.type !== "contact" || !contact.label.includes("Manisa Logística")) throw new Error("contact label wrong");
  if (!contact.detail?.includes("ops@manisa.com")) throw new Error("contact detail missing email");
  if (member.type !== "user" || !member.detail?.includes("Dirección")) throw new Error("user detail missing department");
  if (!member.detail?.includes("owner")) throw new Error("user detail missing role");
  if (dept.type !== "department" || !dept.detail?.includes("6 miembros")) throw new Error("department member count missing");
  if (email.type !== "email" || email.case_id !== caseId) throw new Error("email must propagate its case scope");
  if (!email.excerpt?.includes("guía sigue")) throw new Error("email excerpt missing");
});
