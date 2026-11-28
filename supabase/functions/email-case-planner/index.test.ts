declare const Deno: { test(name: string, fn: () => void | Promise<void>): void };

import { handleEmailCasePlannerRequest, runPlanner, type PlannerStore, type ProcessCandidateParams } from "./index.ts";

const ORG_A = "00000000-0000-4000-8000-00000000000a";
const ORG_B = "00000000-0000-4000-8000-00000000000b";
const NOW = new Date("2026-11-14T12:00:00.000Z");

function request(body: unknown, init: { method?: string; secret?: string | null } = {}) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (init.secret !== null) headers["x-prologistica-secret"] = init.secret ?? "test-secret";
  return new Request("https://edge.test/functions/v1/email-case-planner", {
    method: init.method || "POST",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function deps(store: PlannerStore, secret = "test-secret") {
  return {
    secrets: () => ({ ingress: secret }),
    createStore: () => store,
    now: () => NOW,
  };
}

function emailRow(overrides: Record<string, unknown> = {}) {
  return {
    id: crypto.randomUUID(),
    organization_id: ORG_A,
    direction: "inbound",
    sender: { email: "cliente@example.com", name: "Cliente Uno" },
    recipients: ["support@company.test"],
    subject: "Consulta",
    evaluation: "normal",
    thread_id: null,
    received_at: "2026-11-14T08:00:00.000Z",
    sent_at: null,
    created_at: "2026-11-14T08:00:00.000Z",
    body_text: "CUERPO_SECRETO_123 del mensaje",
    metadata: {
      conversation_id: "ext-thread-1",
      ai_analyzed_at: "2026-11-14T08:05:00.000Z",
      ai_intent: "consulta de servicio",
      ai_summary: "El cliente solicita una actualización.",
    },
    ...overrides,
  };
}

function store(overrides: Partial<PlannerStore> = {}): PlannerStore {
  const calls: ProcessCandidateParams[] = [];
  return {
    calls,
    async organizationsWithActiveMailboxes() {
      return [ORG_A];
    },
    async mailboxAddresses() {
      return ["support@company.test"];
    },
    async emailRows() {
      return [emailRow({ id: "00000000-0000-4000-8000-0000000000e1" }), emailRow({ id: "00000000-0000-4000-8000-0000000000e2" }), emailRow({ id: "00000000-0000-4000-8000-0000000000e3" }), emailRow({ id: "00000000-0000-4000-8000-0000000000e4" })];
    },
    async contactByEmail() {
      return null;
    },
    async activeCasesForContact() {
      return [];
    },
    async processCandidate(params: ProcessCandidateParams) {
      calls.push(params);
      return { outcome: "created", contact_id: "c", case_id: "k", linked_email_count: params.p_email_ids.length };
    },
    ...overrides,
  } as PlannerStore & { calls: ProcessCandidateParams[] };
}

Deno.test("missing or invalid ingress secret returns 401 before touching the store", async () => {
  let touched = false;
  const fake = store({});
  const original = fake.organizationsWithActiveMailboxes;
  fake.organizationsWithActiveMailboxes = async (limit) => {
    touched = true;
    return original(limit);
  };

  for (const candidate of [request({ operation: "plan_cases" }, { secret: null }), request({ operation: "plan_cases" }, { secret: "wrong" })]) {
    const response = await handleEmailCasePlannerRequest(candidate, deps(fake));
    if (response.status !== 401) throw new Error(`expected 401, got ${response.status}`);
  }
  if (touched) throw new Error("the store must not be reached without a valid secret");
});

Deno.test("non-POST methods return 405", async () => {
  const response = await handleEmailCasePlannerRequest(request(undefined, { method: "GET" }), deps(store({})));
  if (response.status !== 405) throw new Error(`expected 405, got ${response.status}`);
});

Deno.test("invalid request shape is rejected", async () => {
  for (const body of [null, {}, { operation: "drop_tables" }, "plan_cases", 42]) {
    const response = await handleEmailCasePlannerRequest(request(body), deps(store({})));
    if (response.status !== 422) throw new Error(`expected 422 for ${JSON.stringify(body)}, got ${response.status}`);
  }
});

Deno.test("caller-supplied organization, contact, case ids and authority flags are rejected", async () => {
  const forbidden = [
    { operation: "plan_cases", organization_id: ORG_A },
    { operation: "plan_cases", organization_ids: [ORG_A] },
    { operation: "plan_cases", contact_id: "00000000-0000-4000-8000-000000000099" },
    { operation: "plan_cases", case_id: "00000000-0000-4000-8000-000000000099" },
    { operation: "plan_cases", user_id: "00000000-0000-4000-8000-000000000099" },
    { operation: "plan_cases", authorized: true },
    { operation: "plan_cases", requires_approval: false },
    { operation: "plan_cases", authority: "service_role" },
    { operation: "plan_cases", idempotency_key: "caller-controlled" },
  ];
  for (const body of forbidden) {
    const response = await handleEmailCasePlannerRequest(request(body), deps(store({})));
    if (response.status !== 422) throw new Error(`expected 422 for ${JSON.stringify(body)}, got ${response.status}`);
  }
});

Deno.test("a failure for one organization does not stop later organizations", async () => {
  const seen: string[] = [];
  const fake = store({
    async organizationsWithActiveMailboxes() {
      return [ORG_A, ORG_B];
    },
    async emailRows(organizationId: string) {
      seen.push(organizationId);
      if (organizationId === ORG_A) throw new Error("DB_DOWN");
      return [emailRow({ organization_id: ORG_B, id: "00000000-0000-4000-8000-0000000000b1", metadata: { conversation_id: "t", ai_analyzed_at: "2026-11-14T08:05:00.000Z", ai_intent: "consulta", ai_summary: "resumen" }, evaluation: "urgent" })];
    },
  });

  const response = await handleEmailCasePlannerRequest(request({ operation: "plan_cases" }), deps(fake));
  if (response.status !== 200) throw new Error(`expected 200, got ${response.status}`);
  const payload = await response.json();
  if (payload.partial_failure !== true) throw new Error("partial failure must be signalled");
  if (!Array.isArray(payload.errors) || payload.errors.length !== 1 || payload.errors[0].organization_id !== ORG_A) {
    throw new Error("the organization error must be reported safely");
  }
  if (seen.join() !== `${ORG_A},${ORG_B}`) throw new Error("later organizations were not processed");
  if (payload.outcomes.created !== 1) throw new Error("the later organization candidate was not created");
});

Deno.test("only analyzed messages reach planning and the response hides bodies and addresses", async () => {
  const processed: ProcessCandidateParams[] = [];
  const fake = store({
    async emailRows() {
      return [
        emailRow({ id: "00000000-0000-4000-8000-0000000000e1" }),
        emailRow({ id: "00000000-0000-4000-8000-0000000000e2" }),
        emailRow({ id: "00000000-0000-4000-8000-0000000000e3" }),
        emailRow({ id: "00000000-0000-4000-8000-0000000000e4" }),
        emailRow({ id: "00000000-0000-4000-8000-0000000000e5", evaluation: "urgent", metadata: { conversation_id: "ext-thread-1" } }),
      ];
    },
    async processCandidate(params: ProcessCandidateParams) {
      processed.push(params);
      return { outcome: "created", contact_id: "c", case_id: "k", linked_email_count: params.p_email_ids.length };
    },
  });

  const response = await handleEmailCasePlannerRequest(request({ operation: "plan_cases" }), deps(fake));
  const payload = await response.json();
  if (processed.length !== 1) throw new Error("expected one candidate");
  if (processed[0].p_email_ids.length !== 4) throw new Error("unanalyzed emails must not qualify or link");
  if (processed[0].p_email_ids.includes("00000000-0000-4000-8000-0000000000e5")) {
    throw new Error("the urgent but unanalyzed email leaked into the candidate");
  }
  const serialized = JSON.stringify(payload);
  if (serialized.includes("@")) throw new Error("response leaks contact email addresses");
  if (serialized.includes("CUERPO_SECRETO_123")) throw new Error("response leaks message bodies");
});

Deno.test("runPlanner drives the RPC with the candidate decided upstream", async () => {
  const processed: ProcessCandidateParams[] = [];
  const fake = store({
    async contactByEmail() {
      return { id: "contact-1", name: "Cliente Uno" };
    },
    async activeCasesForContact() {
      return [{ id: "case-1", title: "Consulta de servicio", description: "El cliente solicita una actualización del servicio." }];
    },
    async processCandidate(params: ProcessCandidateParams) {
      processed.push(params);
      return { outcome: "reused", contact_id: "contact-1", case_id: "case-1", linked_email_count: params.p_email_ids.length };
    },
  });

  const result = await runPlanner(fake, { now: NOW });
  if (processed.length !== 1) throw new Error("the candidate was not processed");
  if (processed[0].p_topic_decision !== "same" || processed[0].p_reuse_case_id !== "case-1") {
    throw new Error("the topic decision was not passed to the RPC");
  }
  if (!processed[0].p_idempotency_key.startsWith("email-case:")) throw new Error("idempotency key missing");
  if (result.outcomes.reused !== 1 || result.outcomes.created !== 0) throw new Error("outcomes were not aggregated");
});

Deno.test("ambiguous topic decisions are forwarded without linking", async () => {
  const processed: ProcessCandidateParams[] = [];
  const fake = store({
    async contactByEmail() {
      return { id: "contact-1", name: null };
    },
    async activeCasesForContact() {
      return [{ id: "case-9", title: "Consulta del cliente", description: "Seguimiento general" }];
    },
    async processCandidate(params: ProcessCandidateParams) {
      processed.push(params);
      return { outcome: "review_needed", contact_id: "contact-1", case_id: "case-9", linked_email_count: 0 };
    },
  });

  const result = await runPlanner(fake, { now: NOW });
  if (processed[0].p_topic_decision !== "ambiguous" || processed[0].p_reuse_case_id !== "case-9") {
    throw new Error("the ambiguous decision must reach the RPC");
  }
  if (result.outcomes.review_needed !== 1) throw new Error("review outcome was not counted");
});
