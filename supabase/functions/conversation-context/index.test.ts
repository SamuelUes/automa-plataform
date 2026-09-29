import {
  executeContextBroker,
  resolveConversationScope,
  type QueryAdapter,
} from "./index.ts";
import type { ContextBrokerRequest } from "../_shared/context-broker.ts";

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
  if (result.coverage.status !== "PARTIAL" || !result.coverage.missing_sources.includes("email_drafts")) throw new Error("expected missing email draft coverage");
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
  if (!result.coverage.loaded_sources.includes("emails")) throw new Error("expected emails in loaded coverage");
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

type Recorded = { source: string; filters: Array<[string, string, unknown]> };

function scopedAdapter(options: { role?: string; conversationUserId?: string | null; caseRow?: Record<string, unknown>; fail?: string } = {}) {
  const recorded: Recorded[] = [];
  const adapter: QueryAdapter = {
    async query(source, spec) {
      recorded.push({ source, filters: (spec.filters || []) as Array<[string, string, unknown]> });
      if (source === options.fail) return { data: null, error: new Error("down") };
      if (source === "conversations" && spec.select.includes("conversation_type")) return { data: [{ id: CONVERSATION, organization_id: ORG, user_id: options.conversationUserId === undefined ? USER : options.conversationUserId, case_id: null }] };
      if (source === "users") return { data: [{ id: USER, organization_id: ORG, role: options.role || "agent", department_id: DEPT, is_active: true, full_name: "Ana" }] };
      if (source === "email_connections") return { data: [] };
      if (source === "cases" && options.caseRow) return { data: [options.caseRow] };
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

Deno.test("v3 get_case_bundle returns related sources for visible cases", async () => {
  const { adapter } = scopedAdapter({ caseRow: { id: CASE_A, organization_id: ORG, department_id: DEPT, assigned_to: null, contact_id: null } });
  const bundle = await executeContextBroker(adapter, scopedRequest("get_case_bundle", { case_id: CASE_A })) as { data: Record<string, unknown> };
  for (const key of ["case", "emails", "email_drafts", "follow_ups", "approvals", "evaluations"]) if (!(key in bundle.data)) throw new Error(`missing ${key}`);
});

Deno.test("v3 snapshot adds profile, memories and capability catalog and degrades on failures", async () => {
  const { adapter } = scopedAdapter({ fail: "assistant_orchestration_tasks" });
  const snapshot = await executeContextBroker(adapter, scopedRequest("get_context_snapshot", { query_text: "hazme el reporte" })) as { data: Record<string, unknown>; coverage: { status: string; missing_sources: string[] } };
  if ((snapshot.data.user_profile as { role?: string }).role !== "agent") throw new Error("missing user profile");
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
