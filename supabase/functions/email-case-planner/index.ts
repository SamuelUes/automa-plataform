declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { cors } from "../_shared/cors.ts";
import {
  buildCandidates,
  decideCaseAction,
  type AnalyzedEmail,
  type EmailCaseCandidate,
  type EmailEvaluation,
} from "./plan.ts";

const WINDOW_MS = 120 * 60 * 60 * 1000;
const MAX_ORGANIZATIONS = 50;
const ACTIVE_ORG_SCAN_LIMIT = 500;
const EMAIL_LIMIT = 500;
const MAX_CANDIDATE_EMAIL_IDS = 200;
const RESULT_LIMIT = 200;
const ERROR_LIMIT = 50;

export type ProcessCandidateParams = {
  p_organization_id: string;
  p_contact_email: string;
  p_contact_name: string | null;
  p_email_ids: string[];
  p_thread_refs: string[];
  p_case_title: string;
  p_case_description: string;
  p_priority: EmailEvaluation;
  p_topic_decision: "same" | "different" | "ambiguous";
  p_reuse_case_id: string | null;
  p_idempotency_key: string;
};

export type ProcessOutcome = {
  outcome: "created" | "reused" | "review_needed";
  contact_id: string | null;
  case_id: string | null;
  linked_email_count: number;
  duplicate?: boolean;
};

export type ActiveCase = { id: string; title: string | null; description: string | null };
export type ContactRef = { id: string; name: string | null };

export interface PlannerStore {
  organizationsWithActiveMailboxes(limit: number): Promise<string[]>;
  mailboxAddresses(organizationId: string): Promise<string[]>;
  emailRows(organizationId: string, sinceIso: string, untilIso: string, limit: number): Promise<Array<Record<string, unknown>>>;
  contactByEmail(organizationId: string, contactEmail: string): Promise<ContactRef | null>;
  activeCasesForContact(organizationId: string, contactId: string): Promise<ActiveCase[]>;
  processCandidate(params: ProcessCandidateParams): Promise<ProcessOutcome>;
}

export type PlannerDeps = {
  secrets: () => { ingress?: string; webhook?: string };
  createStore: () => PlannerStore;
  now: () => Date;
};

type QueryResult = { data: unknown; error: { message?: string } | null };
type TableQuery = PromiseLike<QueryResult> & {
  select(columns: string): TableQuery;
  eq(column: string, value: unknown): TableQuery;
  not(column: string, operator: string, value: unknown): TableQuery;
  or(filters: string): TableQuery;
  order(column: string, options: { ascending: boolean }): TableQuery;
  limit(count: number): TableQuery;
  maybeSingle(): Promise<QueryResult>;
};
type AdminLike = {
  from(table: string): TableQuery;
  rpc(fn: string, args: Record<string, unknown>): Promise<QueryResult>;
};

export function createSupabasePlannerStore(client: AdminLike): PlannerStore {
  const admin = client;
  return {
    async organizationsWithActiveMailboxes(limit) {
      const { data, error } = await admin
        .from("email_connections")
        .select("organization_id")
        .eq("status", "active")
        .limit(ACTIVE_ORG_SCAN_LIMIT);
      if (error) throw new Error(`ORG_SCAN_FAILED:${error.message}`);
      const seen = new Set<string>();
      for (const row of (Array.isArray(data) ? data : [])) {
        const organizationId = (row as { organization_id?: unknown }).organization_id;
        if (typeof organizationId === "string") seen.add(organizationId);
      }
      return [...seen].slice(0, limit);
    },
    async mailboxAddresses(organizationId) {
      const { data, error } = await admin
        .from("email_connections")
        .select("provider_account_email")
        .eq("organization_id", organizationId)
        .eq("status", "active");
      if (error) throw new Error(`MAILBOX_SCAN_FAILED:${error.message}`);
      return (Array.isArray(data) ? data : [])
        .map((row) => (row as { provider_account_email?: unknown }).provider_account_email)
        .filter((value): value is string => typeof value === "string" && value.length > 0);
    },
    async emailRows(organizationId, sinceIso, _untilIso, limit) {
      const { data, error } = await admin
        .from("emails")
        .select("id,organization_id,direction,sender,recipients,subject,evaluation,thread_id,received_at,sent_at,created_at,metadata")
        .eq("organization_id", organizationId)
        .or(`received_at.gte."${sinceIso}",sent_at.gte."${sinceIso}",created_at.gte."${sinceIso}"`)
        .order("created_at", { ascending: false })
        .limit(limit);
      if (error) throw new Error(`EMAIL_SCAN_FAILED:${error.message}`);
      return (data || []) as Array<Record<string, unknown>>;
    },
    async contactByEmail(organizationId, contactEmail) {
      const { data, error } = await admin
        .from("contacts")
        .select("id,name")
        .eq("organization_id", organizationId)
        .eq("email", contactEmail)
        .maybeSingle();
      if (error) throw new Error(`CONTACT_LOOKUP_FAILED:${error.message}`);
      return (data || null) as ContactRef | null;
    },
    async activeCasesForContact(organizationId, contactId) {
      const { data, error } = await admin
        .from("cases")
        .select("id,title,description")
        .eq("organization_id", organizationId)
        .eq("contact_id", contactId)
        .not("status", "in", "(resolved,closed,cancelled)")
        .order("created_at", { ascending: false })
        .limit(10);
      if (error) throw new Error(`CASE_LOOKUP_FAILED:${error.message}`);
      return (Array.isArray(data) ? data : []) as ActiveCase[];
    },
    async processCandidate(params) {
      const { data, error } = await admin.rpc("process_email_case_candidate", params);
      if (error) throw new Error(`CANDIDATE_RPC_FAILED:${error.message}`);
      return data as ProcessOutcome;
    },
  };
}

export function toAnalyzedEmail(row: Record<string, unknown>): AnalyzedEmail | null {
  const metadata = row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
    ? row.metadata as Record<string, unknown>
    : {};
  if (typeof metadata.ai_analyzed_at !== "string" || !metadata.ai_analyzed_at) return null;
  const occurred = typeof row.received_at === "string" ? row.received_at
    : typeof row.sent_at === "string" ? row.sent_at
    : typeof row.created_at === "string" ? row.created_at
    : null;
  if (!occurred) return null;
  const sender = row.sender && typeof row.sender === "object" && !Array.isArray(row.sender)
    ? row.sender as Record<string, unknown>
    : {};
  const evaluation = typeof row.evaluation === "string" ? row.evaluation : null;
  if (!evaluation) return null;
  return {
    id: String(row.id),
    organization_id: String(row.organization_id),
    occurred_at: occurred,
    direction: row.direction === "outbound" ? "outbound" : "inbound",
    sender_email: typeof sender.email === "string" ? sender.email : null,
    sender_name: typeof sender.name === "string" ? sender.name : null,
    recipient_emails: Array.isArray(row.recipients)
      ? row.recipients.filter((value): value is string => typeof value === "string")
      : [],
    evaluation: evaluation as EmailEvaluation,
    thread_id: typeof row.thread_id === "string" && row.thread_id
      ? row.thread_id
      : typeof metadata.conversation_id === "string" && metadata.conversation_id
        ? metadata.conversation_id
        : null,
    subject: typeof row.subject === "string" ? row.subject : null,
    topic: typeof metadata.ai_intent === "string" && metadata.ai_intent ? metadata.ai_intent : null,
    summary: typeof metadata.ai_summary === "string" && metadata.ai_summary ? metadata.ai_summary : null,
  };
}

function errorCode(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 160) : "UNKNOWN_ERROR";
}

function candidateRef(candidate: EmailCaseCandidate): string {
  return candidate.idempotencyKey.split(":").pop() || "unknown";
}

function caseCopy(candidate: EmailCaseCandidate): { title: string; description: string } {
  const title = (candidate.topic || "Conversación de correo").trim().slice(0, 240) || "Conversación de correo";
  const parts = [candidate.summary.trim(), candidate.topic && candidate.topic !== title ? `Tema: ${candidate.topic}` : ""]
    .filter(Boolean);
  return { title, description: parts.join("\n\n").slice(0, 8000) || title };
}

export async function processOrganization(
  store: PlannerStore,
  organizationId: string,
  options: { now: Date },
) {
  const nowIso = options.now.toISOString();
  const sinceIso = new Date(options.now.getTime() - WINDOW_MS).toISOString();
  const [mailboxes, rows] = await Promise.all([
    store.mailboxAddresses(organizationId),
    store.emailRows(organizationId, sinceIso, nowIso, EMAIL_LIMIT),
  ]);
  const analyzed = rows.map(toAnalyzedEmail).filter((email): email is AnalyzedEmail => email !== null);
  const candidates = buildCandidates(analyzed, { now: nowIso, organizationEmails: mailboxes });
  const outcomes = { created: 0, reused: 0, review_needed: 0 };
  const results: Array<Record<string, unknown>> = [];
  const errors: Array<Record<string, unknown>> = [];

  for (const candidate of candidates) {
    try {
      const contact = await store.contactByEmail(organizationId, candidate.contactEmail);
      const activeCases = contact ? await store.activeCasesForContact(organizationId, contact.id) : [];
      const action = decideCaseAction(candidate.topic, activeCases);
      const copy = caseCopy(candidate);
      const outcome = await store.processCandidate({
        p_organization_id: organizationId,
        p_contact_email: candidate.contactEmail,
        p_contact_name: candidate.contactName,
        p_email_ids: candidate.emailIds.slice(0, MAX_CANDIDATE_EMAIL_IDS),
        p_thread_refs: candidate.threadIds,
        p_case_title: copy.title,
        p_case_description: copy.description,
        p_priority: candidate.priority,
        p_topic_decision: action.decision,
        p_reuse_case_id: action.caseId,
        p_idempotency_key: candidate.idempotencyKey,
      });
      if (outcome.outcome in outcomes) outcomes[outcome.outcome as keyof typeof outcomes] += 1;
      results.push({
        outcome: outcome.outcome,
        contact_id: outcome.contact_id,
        case_id: outcome.case_id,
        linked_email_count: outcome.linked_email_count,
      });
    } catch (error) {
      errors.push({ candidate_id: candidateRef(candidate), code: errorCode(error) });
    }
  }
  return { candidates: candidates.length, outcomes, results, errors };
}

export async function runPlanner(store: PlannerStore, options: { now: Date }) {
  const organizationIds = await store.organizationsWithActiveMailboxes(MAX_ORGANIZATIONS);
  const sinceIso = new Date(options.now.getTime() - WINDOW_MS).toISOString();
  const untilIso = options.now.toISOString();
  const outcomes = { created: 0, reused: 0, review_needed: 0 };
  const results: Array<Record<string, unknown>> = [];
  const errors: Array<Record<string, unknown>> = [];
  let organizationsProcessed = 0;
  let candidateCount = 0;

  for (const organizationId of organizationIds) {
    try {
      const organization = await processOrganization(store, organizationId, options);
      organizationsProcessed += 1;
      candidateCount += organization.candidates;
      outcomes.created += organization.outcomes.created;
      outcomes.reused += organization.outcomes.reused;
      outcomes.review_needed += organization.outcomes.review_needed;
      results.push(...organization.results);
      for (const error of organization.errors) errors.push({ organization_id: organizationId, ...error });
    } catch (error) {
      errors.push({ organization_id: organizationId, code: errorCode(error) });
    }
  }

  return {
    success: true,
    window: { since: sinceIso, until: untilIso },
    organizations_total: organizationIds.length,
    organizations_processed: organizationsProcessed,
    candidates: candidateCount,
    outcomes,
    results: results.slice(0, RESULT_LIMIT),
    errors: errors.slice(0, ERROR_LIMIT),
    partial_failure: errors.length > 0,
  };
}

const ALLOWED_BODY_KEYS = new Set(["operation"]);

export async function handleEmailCasePlannerRequest(req: Request, deps: PlannerDeps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  const secrets = deps.secrets();
  const supplied = req.headers.get("x-n8n-webhook-secret") || req.headers.get("x-prologistica-secret");
  if ((!secrets.webhook || supplied !== secrets.webhook) && (!secrets.ingress || supplied !== secrets.ingress)) {
    return Response.json({ error: "No autorizado" }, { status: 401, headers: cors(req) });
  }
  if (req.method !== "POST") {
    return Response.json({ error: "POST requerido" }, { status: 405, headers: cors(req) });
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Cuerpo JSON requerido" }, { status: 422, headers: cors(req) });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Response.json({ error: "Solicitud inválida" }, { status: 422, headers: cors(req) });
  }
  const payload = body as Record<string, unknown>;
  if (Object.keys(payload).some((key) => !ALLOWED_BODY_KEYS.has(key))) {
    return Response.json({ error: "Campos no permitidos" }, { status: 422, headers: cors(req) });
  }
  if (payload.operation !== "plan_cases") {
    return Response.json({ error: "operation debe ser plan_cases" }, { status: 422, headers: cors(req) });
  }
  const store = deps.createStore();
  const result = await runPlanner(store, { now: deps.now() });
  return Response.json(result, { headers: cors(req) });
}

function createAdminClient(): AdminLike {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("SUPABASE_ADMIN_NOT_CONFIGURED");
  return createClient(url, key) as unknown as AdminLike;
}

const defaultDeps: PlannerDeps = {
  secrets: () => ({
    ingress: Deno.env.get("N8N_INGRESS_SECRET"),
    webhook: Deno.env.get("N8N_WEBHOOK_SECRET"),
  }),
  createStore: () => createSupabasePlannerStore(createAdminClient()),
  now: () => new Date(),
};

Deno.serve((req: Request) => handleEmailCasePlannerRequest(req, defaultDeps));
