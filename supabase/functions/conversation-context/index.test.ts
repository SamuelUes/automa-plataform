import {
  executeContextBroker,
  resolveConversationScope,
  type QueryAdapter,
} from "./index.ts";
import type { ContextBrokerRequest } from "../_shared/context-broker.ts";

declare const Deno: { test(name: string, fn: () => void | Promise<void>): void };

const ORG = "00000000-0000-4000-8000-000000000001";
const CONVERSATION = "00000000-0000-4000-8000-000000000002";
const CASE_A = "00000000-0000-4000-8000-000000000003";
const CASE_B = "00000000-0000-4000-8000-000000000004";
const REQUEST = "00000000-0000-4000-8000-000000000005";

function request(operation: ContextBrokerRequest["operation"], parameters: Record<string, unknown> = {}) {
  return { operation, organization_id: ORG, conversation_id: CONVERSATION, case_id: CASE_A, request_id: REQUEST, parameters } as ContextBrokerRequest;
}

function fakeAdapter(options: { fail?: string; conversationCaseId?: string | null; count?: number } = {}): QueryAdapter {
  return {
    async query(source) {
      if (source === options.fail) return { data: null, error: new Error("source unavailable") };
      if (source === "conversations") return { data: [{ id: CONVERSATION, organization_id: ORG, case_id: options.conversationCaseId === undefined ? CASE_A : options.conversationCaseId }] };
      return { data: Array.from({ length: options.count || 0 }, (_, index) => ({ id: `row-${index}` })) };
    },
  };
}

Deno.test("list_email_drafts uses the email_drafts body column", async () => {
  let select = "";
  const adapter: QueryAdapter = {
    async query(source, spec) {
      if (source === "conversations") return { data: [{ id: CONVERSATION, organization_id: ORG, case_id: CASE_A }] };
      if (source === "email_drafts") {
        select = spec.select;
        return { data: [{ id: "draft-1", body: "Draft body" }] };
      }
      return { data: [] };
    },
  };
  const result = await executeContextBroker(adapter, request("list_email_drafts"));
  if (!select.includes(",body,")) throw new Error(`expected email_drafts.body in select, got ${select}`);
  if ((result.data as Array<{ body: string }>)[0]?.body !== "Draft body") throw new Error("expected draft data");
});

Deno.test("get_context_snapshot excludes organization-wide emails when no case is selected", async () => {
  const adapter: QueryAdapter = {
    async query(source) {
      if (source === "conversations") return { data: [{ id: CONVERSATION, organization_id: ORG, case_id: null }] };
      if (source === "emails") return { data: [{ id: "org-email-1", subject: "Inbox email" }] };
      return { data: [] };
    },
  };
  const result = await executeContextBroker(adapter, { ...request("get_context_snapshot"), case_id: null });
  const snapshot = result.data as { emails: Array<{ id: string }> };
  if (snapshot.emails.length !== 0) throw new Error("organization-wide emails must not be included in a case-less snapshot");
});

Deno.test("get_context_snapshot returns partial coverage when an optional source fails", async () => {
  const result = await executeContextBroker(fakeAdapter({ fail: "email_drafts" }), request("get_context_snapshot"));
  const coverage = result.coverage as { status: string; missing_sources: string[] };
  if (coverage.status !== "PARTIAL" || !coverage.missing_sources.includes("email_drafts")) throw new Error("expected missing email draft coverage");
});

Deno.test("get_context_snapshot exposes related emails and source values directly", async () => {
  const queried: Array<{ source: string; filters: unknown }> = [];
  const adapter: QueryAdapter = {
    async query(source, spec) {
      queried.push({ source, filters: spec.filters });
      if (source === "conversations") return { data: [{ id: CONVERSATION, organization_id: ORG, case_id: CASE_A }] };
      if (source === "emails") return { data: [{ id: "email-1", case_id: CASE_A, subject: "Related" }] };
      return { data: [] };
    },
  };
  const result = await executeContextBroker(adapter, request("get_context_snapshot"));
  const snapshot = result.data as { emails: Array<{ id: string }>; email_drafts: unknown[] };
  if (snapshot.emails[0]?.id !== "email-1") throw new Error("expected related email in snapshot");
  if (!Array.isArray(snapshot.email_drafts)) throw new Error("expected direct email_drafts source value");
  const loadedSources = (result.coverage as { loaded_sources?: string[] }).loaded_sources || [];
  if (!loadedSources.includes("emails")) throw new Error("expected emails in loaded coverage");
  const emailQuery = queried.find((item) => item.source === "emails");
  const filters = emailQuery?.filters as Array<[string, string, unknown]> | undefined;
  if (!filters?.some(([column, operator, value]) => column === "organization_id" && operator === "eq" && value === ORG) || !filters.some(([column, operator, value]) => column === "case_id" && operator === "eq" && value === CASE_A)) {
    throw new Error("expected organization and case filters for related emails");
  }
});

Deno.test("broker rejects a case that does not belong to the conversation", async () => {
  await (async () => {
    try {
      await resolveConversationScope(fakeAdapter({ conversationCaseId: CASE_B }), request("get_context_snapshot"));
      throw new Error("expected scope mismatch");
    } catch (error) {
      if (!(error instanceof Error) || !error.message.includes("CONVERSATION_CASE_MISMATCH")) throw error;
    }
  })();
});

const USER = "00000000-0000-4000-8000-000000000006";
const DEPT = "00000000-0000-4000-8000-000000000007";

Deno.test("calendar connections tool returns calendar connections without mailboxes", async () => {
  const adapter: QueryAdapter = { async query(source) {
    if (source === "conversations") return { data: [{ id: CONVERSATION, organization_id: ORG, user_id: USER, case_id: null, conversation_type: "assistant" }] };
    if (source === "organization_members") return { data: [{ user_id: USER, organization_id: ORG, role: "agent", department_id: DEPT, is_active: true }] };
    if (source === "users") return { data: [{ id: USER, is_active: true, full_name: "Ana" }] };
    if (source === "calendar_connections") return { data: [{ id: "calendar-id", status: "active" }] };
    return { data: [] };
  } };
  const result = await executeContextBroker(adapter, { ...request("get_calendar_connections"), user_id: USER, case_id: null });
  const data = result.data as { calendars: Array<{ id: string }>; mailboxes?: unknown };
  if (data.calendars?.[0]?.id !== "calendar-id" || "mailboxes" in data) throw new Error("expected only calendar connections");
});

type Recorded = { source: string; filters: Array<[string, string, unknown]> };

function scopedAdapter(options: { role?: string; conversationUserId?: string | null; conversationCaseId?: string | null; caseRow?: Record<string, unknown>; documents?: Record<string, unknown>[]; emailDrafts?: Record<string, unknown>[]; calendarEvents?: Record<string, unknown>[]; documentAnalyses?: Record<string, unknown>[]; creations?: Record<string, unknown>[]; emails?: Record<string, unknown>[]; emailCaseLinks?: Record<string, unknown>[]; fail?: string } = {}) {
  const recorded: Recorded[] = [];
  const adapter: QueryAdapter = {
    async query(source, spec) {
      recorded.push({ source, filters: (spec.filters || []) as Array<[string, string, unknown]> });
      if (source === options.fail) return { data: null, error: new Error("down") };
      if (source === "conversations" && spec.select.includes("conversation_type")) return { data: [{ id: CONVERSATION, organization_id: ORG, user_id: options.conversationUserId === undefined ? USER : options.conversationUserId, case_id: options.conversationCaseId || null, conversation_type: options.conversationCaseId ? "case" : "assistant", last_activity_at: "2026-10-04T19:30:00.000Z" }] };
      if (source === "organization_members") return { data: [{ user_id: USER, organization_id: ORG, role: options.role || "agent", department_id: DEPT, is_active: true }] };
      if (source === "users") return { data: [{ id: USER, is_active: true, full_name: "Ana" }] };
      if (source === "email_connections") return { data: [] };
      if (source === "cases" && options.caseRow) return { data: [options.caseRow] };
      if (source === "documents") return { data: options.documents || [] };
      if (source === "emails") return { data: options.emails || [] };
      if (source === "email_case_links") return { data: options.emailCaseLinks || [] };
      if (source === "calendar_events") return { data: options.calendarEvents || [] };
      if (source === "document_analyses") return { data: options.documentAnalyses || [] };
      if (source === "creations") return { data: options.creations || [] };
      if (source === "email_drafts") {
        const caseId = (spec.filters || []).find(([column, operator]) => column === "case_id" && operator === "eq")?.[2];
        const conversationId = (spec.filters || []).find(([column, operator]) => column === "conversation_id" && operator === "eq")?.[2];
        const emailIds = (spec.filters || []).find(([column, operator]) => column === "email_id" && operator === "in")?.[2];
        return { data: (options.emailDrafts || []).filter((draft) => caseId ? draft.case_id === caseId : conversationId ? draft.conversation_id === conversationId : Array.isArray(emailIds) ? emailIds.includes(draft.email_id) : false) };
      }
      return { data: [] };
    },
    async rpc() {
      return { data: [{ id: "memory-1", content: "Prefiere reportes en Excel", kind: "preference" }] };
    },
  };
  return { adapter, recorded };
}

function scopedRequest(operation: ContextBrokerRequest["operation"], parameters: Record<string, unknown> = {}) {
  return { operation, organization_id: ORG, conversation_id: CONVERSATION, case_id: null, request_id: REQUEST, user_id: USER, parameters } as ContextBrokerRequest;
}

async function expectBrokerError(action: () => Promise<unknown>, code: string) {
  try {
    await action();
  } catch (error) {
    if (error instanceof Error && (error as { code?: string }).code === code) return;
    throw error;
  }
  throw new Error(`expected ${code}`);
}

Deno.test("calendar personal scope excludes departmental calendars and includes overlapping events", async () => {
  const { adapter, recorded } = scopedAdapter();
  const base = adapter.query.bind(adapter);
  adapter.query = async (source, spec) => {
    if (source === "calendars") {
      recorded.push({ source, filters: spec.filters || [] });
      return { data: [{ id: CASE_A }] };
    }
    return base(source, spec);
  };
  await executeContextBroker(adapter, scopedRequest("list_calendar_events", { scope: "me", from: "2026-11-01T00:00:00Z", to: "2026-11-02T00:00:00Z" }));
  const calendars = recorded.find((entry) => entry.source === "calendars");
  const sourceFilter = String(calendars?.filters.find(([column]) => column === "or")?.[2]);
  if (sourceFilter.includes("department") || !sourceFilter.includes(USER)) throw new Error("personal scope must not include department");
  const events = recorded.find((entry) => entry.source === "calendar_events");
  if (!events?.filters.some(([column, op]) => column === "end_at" && op === "gte") ||
      !events.filters.some(([column, op]) => column === "start_at" && op === "lte")) throw new Error("expected overlap filters");
});

Deno.test("calendar detail remains scoped and includes cancelled events", async () => {
  const { adapter, recorded } = scopedAdapter({ calendarEvents: [{ id: CASE_A, description: "complete details" }] });
  const base = adapter.query.bind(adapter);
  adapter.query = async (source, spec) => source === "calendars" ? { data: [{ id: CASE_B }] } : base(source, spec);
  const response = await executeContextBroker(adapter, scopedRequest("list_calendar_events", { event_id: CASE_A, scope: "me" }));
  if ((response.data as Array<{ description: string }>)[0]?.description !== "complete details") throw new Error("detail missing");
  const filters = recorded.find((entry) => entry.source === "calendar_events")?.filters || [];
  if (!filters.some(([column, op, value]) => column === "id" && op === "eq" && value === CASE_A) ||
      !filters.some(([column]) => column === "or") || filters.some(([column]) => column === "status")) throw new Error("detail must use ownership and id filters");
});

Deno.test("calendar pagination returns and accepts a stable cursor", async () => {
  const { adapter, recorded } = scopedAdapter();
  const base = adapter.query.bind(adapter);
  adapter.query = async (source, spec) => {
    if (source === "calendars") return { data: [{ id: CASE_B }] };
    if (source === "calendar_events") {
      recorded.push({ source, filters: spec.filters || [] });
      return { data: [
        { id: CASE_A, start_at: "2026-11-01T09:00:00.123456+00:00" },
        { id: CASE_B, start_at: "2026-11-01T10:00:00+00:00" },
      ] };
    }
    return base(source, spec);
  };
  const first = await executeContextBroker(adapter, scopedRequest("list_calendar_events", { from: "2026-11-01T00:00:00Z", limit: 1 })) as { next_cursor?: string };
  if (first.next_cursor !== `2026-11-01T09:00:00.123456+00:00|${CASE_A}`) throw new Error("cursor must retain timestamp precision");
  await executeContextBroker(adapter, scopedRequest("list_calendar_events", { from: "2026-11-01T00:00:00Z", limit: 1, cursor: first.next_cursor }));
  const filters = recorded.filter((entry) => entry.source === "calendar_events")[1]?.filters || [];
  if (!filters.some(([column, , value]) => column === "or" && String(value).includes("start_at.gt.2026-11-01T09:00:00.123456+00:00"))) throw new Error("cursor must advance from the last event");
});

Deno.test("v3 rejects conversations owned by another user", async () => {
  const { adapter } = scopedAdapter({ conversationUserId: "00000000-0000-4000-8000-00000000000f" });
  await expectBrokerError(() => executeContextBroker(adapter, scopedRequest("get_user_profile")), "CONVERSATION_NOT_OWNED");
});

Deno.test("v3 search_cases applies the department visibility filter for agents", async () => {
  const { adapter, recorded } = scopedAdapter();
  await executeContextBroker(adapter, scopedRequest("search_cases", { query: "factura" }));
  const filters = recorded.find((item) => item.source === "cases")?.filters || [];
  if (!filters.some(([, operator, value]) => operator === "or" && value === `department_id.eq.${DEPT},assigned_to.eq.${USER}`)) throw new Error("missing visibility filter");
});

Deno.test("v3 email search is constrained to the case conversation", async () => {
  const { adapter, recorded } = scopedAdapter({
    conversationCaseId: CASE_A,
    caseRow: { id: CASE_A, organization_id: ORG, department_id: DEPT, assigned_to: null },
    emails: [{ id: "email-case-1", case_id: CASE_A }],
    emailCaseLinks: [{ email_id: "email-linked-1", case_id: CASE_A }],
  });
  await executeContextBroker(adapter, scopedRequest("search_emails", { query: "factura" }));
  const emailQuery = recorded.filter((item) => item.source === "emails").at(-1);
  const filters = emailQuery?.filters || [];
  const emailIds = filters.find(([column, operator]) => column === "id" && operator === "in")?.[2];
  if (!Array.isArray(emailIds) || !emailIds.includes("email-case-1") || !emailIds.includes("email-linked-1")) {
    throw new Error("case conversation email search must include direct and linked case emails only");
  }
});

Deno.test("v3 search_cases for admins is organization wide", async () => {
  const { adapter, recorded } = scopedAdapter({ role: "admin" });
  await executeContextBroker(adapter, scopedRequest("search_cases", {}));
  const filters = recorded.find((item) => item.source === "cases")?.filters || [];
  if (filters.some(([, operator, value]) => operator === "or" && String(value).includes("assigned_to"))) throw new Error("admin must not be department filtered");
});

Deno.test("v3 get_case_bundle hides cases outside the caller scope", async () => {
  const { adapter } = scopedAdapter({ caseRow: { id: CASE_A, organization_id: ORG, department_id: "other", assigned_to: "other" } });
  await expectBrokerError(() => executeContextBroker(adapter, scopedRequest("get_case_bundle", { case_id: CASE_A })), "CASE_NOT_FOUND");
});

Deno.test("v3 case conversations cannot request another case bundle", async () => {
  const { adapter } = scopedAdapter({
    conversationCaseId: CASE_A,
    caseRow: { id: CASE_A, organization_id: ORG, department_id: DEPT, assigned_to: null, contact_id: null },
  });
  await expectBrokerError(() => executeContextBroker(adapter, scopedRequest("get_case_bundle", { case_id: CASE_B })), "CONVERSATION_CASE_MISMATCH");
});

Deno.test("v3 get_case_bundle returns related sources for visible cases", async () => {
  const { adapter } = scopedAdapter({ caseRow: { id: CASE_A, organization_id: ORG, department_id: DEPT, assigned_to: null, contact_id: null } });
  const bundle = await executeContextBroker(adapter, scopedRequest("get_case_bundle", { case_id: CASE_A })) as { data: Record<string, unknown> };
  for (const key of ["case", "emails", "email_drafts", "follow_ups", "approvals", "evaluations", "documents", "document_analyses", "creations", "calendar_events"]) if (!(key in bundle.data)) throw new Error(`missing ${key}`);
});

Deno.test("case bundle resolves the assigned user within the organization", async () => {
  const { adapter, recorded } = scopedAdapter({ caseRow: { id: CASE_A, organization_id: ORG, department_id: DEPT, assigned_to: USER, contact_id: null } });
  const bundle = await executeContextBroker(adapter, scopedRequest("get_case_bundle", { case_id: CASE_A })) as { data: Record<string, unknown> };
  if ((bundle.data.assigned_user as { full_name?: string })?.full_name !== "Ana") throw new Error("missing assigned user name");
  const lookup = recorded.find((entry) => entry.source === "organization_members" && entry.filters.some(([column, , value]) => column === "user_id" && value === USER));
  if (!lookup?.filters.some(([column, , value]) => column === "organization_id" && value === ORG)) throw new Error("assigned user lookup must use the organization membership");
});

Deno.test("v3 case snapshot includes case documents, analyses, drafts and calendar events", async () => {
  const documentId = "document-case-1";
  const { adapter } = scopedAdapter({
    conversationCaseId: CASE_A,
    caseRow: { id: CASE_A, organization_id: ORG, department_id: DEPT, assigned_to: null, contact_id: null },
    documents: [{ id: documentId, case_id: CASE_A, original_name: "Contrato.pdf" }],
    creations: [{ id: "creation-case", case_id: CASE_A, title: "Informe del caso", status: "completed" }],
    emails: [
      { id: "email-case", case_id: CASE_A, subject: "Correo del caso" },
      { id: "email-linked", case_id: null, subject: "Correo vinculado" },
    ],
    emailCaseLinks: [{ email_id: "email-linked", case_id: CASE_A }],
    emailDrafts: [
      { id: "draft-case", case_id: CASE_A, conversation_id: null, subject: "Borrador del caso" },
      { id: "draft-conversation", case_id: null, conversation_id: CONVERSATION, subject: "Borrador de la conversación" },
      { id: "draft-email", case_id: null, conversation_id: null, email_id: "email-linked", subject: "Borrador del correo vinculado" },
    ],
    calendarEvents: [{ id: "event-case", case_id: CASE_A, title: "Revisión del caso", status: "confirmed" }],
    documentAnalyses: [{ id: "analysis-case", document_id: documentId, conversation_id: CONVERSATION, uploaded_by: USER, analysis_result: { summary: "Acuerdo de pago" } }],
  });
  const snapshot = await executeContextBroker(adapter, scopedRequest("get_context_snapshot")) as { data: Record<string, unknown>; coverage: { missing_sources: string[] } };
  if ((snapshot.data.documents as Array<{ id: string }>)[0]?.id !== documentId) throw new Error("case snapshot must include documents");
  if ((snapshot.data.creations as Array<{ id: string }>)[0]?.id !== "creation-case") throw new Error("case snapshot must include generated documents");
  if ((snapshot.data.document_analyses as Array<{ id: string }>)[0]?.id !== "analysis-case") throw new Error("case snapshot must include document analysis");
  if (!(snapshot.data.emails as Array<{ id: string }>).some((email) => email.id === "email-linked")) throw new Error("case snapshot must include email_case_links records");
  if ((snapshot.data.email_drafts as Array<{ id: string }>).length !== 3) throw new Error("case snapshot must include drafts linked by case, conversation, and email");
  if ((snapshot.data.calendar_events as Array<{ id: string }>)[0]?.id !== "event-case") throw new Error("case snapshot must include case calendar events");
  if (snapshot.coverage.missing_sources.some((source) => ["documents", "email_drafts", "calendar_events", "document_analyses"].includes(source))) throw new Error("case resource coverage should be complete");
});

Deno.test("v3 snapshot adds profile, memories and capability catalog and degrades on failures", async () => {
  const { adapter } = scopedAdapter({ fail: "assistant_orchestration_tasks" });
  const snapshot = await executeContextBroker(adapter, scopedRequest("get_context_snapshot", { query_text: "hazme el reporte" })) as { data: Record<string, unknown>; coverage: { status: string; missing_sources: string[] } };
  if ((snapshot.data.user_profile as { role?: string }).role !== "agent") throw new Error("missing user profile");
  if ((snapshot.data.conversation as { last_activity_at?: string }).last_activity_at !== "2026-10-04T19:30:00.000Z") throw new Error("snapshot must expose the latest conversation activity");
  if (!Array.isArray(snapshot.data.memories) || (snapshot.data.memories as unknown[]).length !== 1) throw new Error("missing memories");
  if (!Array.isArray(snapshot.data.capability_catalog) || !(snapshot.data.capability_catalog as unknown[]).length) throw new Error("missing catalog");
  if (snapshot.coverage.status !== "PARTIAL" || !snapshot.coverage.missing_sources.includes("active_tasks")) throw new Error("expected partial coverage");
});

Deno.test("v3 email search without mailboxes matches no rows instead of the whole organization", async () => {
  const { adapter, recorded } = scopedAdapter();
  await executeContextBroker(adapter, scopedRequest("search_emails", { mailbox: "personal" }));
  const filters = recorded.find((item) => item.source === "emails")?.filters || [];
  if (!filters.some(([column, operator]) => column === "id" && operator === "eq")) throw new Error("expected impossible filter");
});

Deno.test("bounded source result reports truncation", async () => {
  const result = await executeContextBroker(fakeAdapter({ count: 40 }), request("search_messages", { limit: 40 }));
  if (!result.coverage.truncated) throw new Error("expected truncated result");
});

Deno.test("get_orchestration_status selects confirmation_challenge for pending confirmations", async () => {
  let select = "";
  const adapter: QueryAdapter = {
    async query(source, spec) {
      if (source === "conversations") return { data: [{ id: CONVERSATION, organization_id: ORG, user_id: USER, case_id: null, conversation_type: "assistant" }] };
      if (source === "organization_members") return { data: [{ user_id: USER, organization_id: ORG, role: "agent", department_id: DEPT, is_active: true }] };
      if (source === "users") return { data: [{ id: USER, is_active: true }] };
      if (source === "assistant_orchestration_tasks") { select = spec.select; return { data: [] }; }
      return { data: [] };
    },
  };
  await executeContextBroker(adapter, scopedRequest("get_orchestration_status"));
  if (!select.includes("confirmation_challenge")) throw new Error(`expected confirmation_challenge in select, got ${select}`);
});
