declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};

import { cors } from "../_shared/cors.ts";
import { timingSafeEqual } from "../_shared/secrets.ts";
import { getAuthedClient } from "../_shared/auth.ts";
import { adminClient } from "../_shared/integration.ts";
import { commandOrchestratorInputSchema } from "../_shared/validation.ts";
import { workflowTaskContractSchema } from "../_shared/workflow-contracts.ts";

function json(req: Request, body: unknown, status = 200) {
  return Response.json(body, { status, headers: { ...cors(req), "Cache-Control": "no-store" } });
}

function isIngressRequest(req: Request) {
  const secret = Deno.env.get("N8N_INGRESS_SECRET");
  return Boolean(secret && timingSafeEqual(req.headers.get("x-prologistica-secret"), secret));
}

function emailAddress(value: unknown): string[] {
  if (typeof value === "string") return [value.toLowerCase()];
  if (Array.isArray(value)) return value.flatMap(emailAddress);
  if (value && typeof value === "object") {
    const item = value as Record<string, unknown>;
    return [item.email, item.address].filter((candidate): candidate is string => typeof candidate === "string").map((candidate) => candidate.toLowerCase());
  }
  return [];
}

async function getScope(req: Request, body: ReturnType<typeof commandOrchestratorInputSchema.parse>) {
  if (isIngressRequest(req)) {
    const admin = adminClient();
    const { data: organization } = await admin.from("organizations").select("id").eq("id", body.organization_id).maybeSingle();
    if (!organization) throw new Error("ORGANIZATION_NOT_FOUND");
    return { admin, userId: body.user_id || null };
  }
  const { client, user } = await getAuthedClient(req);
  const { data: profile } = await client.from("users").select("organization_id").eq("id", user.id).single();
  if (!profile || profile.organization_id !== body.organization_id) throw new Error("ORGANIZATION_MISMATCH");
  return { admin: client, userId: user.id };
}

async function searchEmails(admin: ReturnType<typeof adminClient>, organizationId: string, input: Record<string, unknown>) {
  const ids = Array.isArray(input.email_ids) ? input.email_ids.filter((value): value is string => typeof value === "string") : [];
  const senders = Array.isArray(input.senders) ? input.senders.map(String).map((value) => value.toLowerCase()) : [];
  const recipients = Array.isArray(input.recipients) ? input.recipients.map(String).map((value) => value.toLowerCase()) : [];
  const subjectQuery = typeof input.subject_query === "string" ? input.subject_query.toLowerCase() : "";
  const query = admin.from("emails")
    .select("id,organization_id,thread_id,case_id,direction,sender,recipients,subject,body_text,received_at,created_at")
    .eq("organization_id", organizationId)
    .order("received_at", { ascending: false })
    .limit(100);
  const { data, error } = ids.length ? await query.in("id", ids) : await query;
  if (error) throw error;
  const rows = (data || []).filter((email: Record<string, unknown>) => {
    const senderValues = emailAddress(email.sender);
    const recipientValues = emailAddress(email.recipients);
    const senderMatches = !senders.length || senders.some((value) => senderValues.includes(value));
    const recipientMatches = !recipients.length || recipients.some((value) => recipientValues.includes(value));
    const subjectMatches = !subjectQuery || String(email.subject || "").toLowerCase().includes(subjectQuery);
    return senderMatches && recipientMatches && subjectMatches;
  });
  return {
    emails: rows.map((email: Record<string, unknown>) => ({
      id: email.id,
      thread_id: email.thread_id,
      case_id: email.case_id,
      sender: email.sender,
      recipients: email.recipients,
      subject: email.subject,
      received_at: email.received_at,
    })),
    count: rows.length,
    ambiguous: rows.length > 20,
  };
}

async function createCase(admin: ReturnType<typeof adminClient>, body: ReturnType<typeof commandOrchestratorInputSchema.parse>) {
  const title = typeof body.input_data.title === "string" ? body.input_data.title.trim().slice(0, 240) : "";
  const description = typeof body.input_data.description === "string" ? body.input_data.description.trim().slice(0, 12000) : null;
  const priority = ["low", "normal", "high", "urgent", "critical"].includes(String(body.input_data.priority)) ? String(body.input_data.priority) : "normal";
  if (title.length < 2) throw new Error("CASE_TITLE_REQUIRED");
  const { data: existing } = await admin.from("cases").select("id,case_number,title,status,priority").eq("organization_id", body.organization_id).eq("title", title).eq("source", "assistant_command").maybeSingle();
  if (existing) return { case: existing, duplicate: true };
  const { data: caseRow, error } = await admin.from("cases").insert({
    organization_id: body.organization_id,
    title,
    description,
    priority,
    source: "assistant_command",
  }).select("id,case_number,title,description,status,priority").single();
  if (error) throw error;
  await admin.from("authority_decisions").insert({
    organization_id: body.organization_id,
    case_id: caseRow.id,
    conversation_id: body.conversation_id || null,
    decision: "AUTO_ELIGIBLE",
    action_type: "create_case",
    authorized: true,
    requires_approval: false,
    reason: "Caso creado desde un comando conversacional autorizado.",
    evidence: { source: "command-orchestrator", request_id: body.request_id },
    idempotency_key: `${body.idempotency_key}:decision`,
  });
  return { case: caseRow, duplicate: false };
}

async function linkEmails(admin: ReturnType<typeof adminClient>, body: ReturnType<typeof commandOrchestratorInputSchema.parse>, userId: string | null) {
  let caseId = body.case_id || (typeof body.input_data.case_id === "string" ? body.input_data.case_id : null);
  let emailIds: string[] = Array.isArray(body.input_data.email_ids)
    ? body.input_data.email_ids.filter((value: unknown): value is string => typeof value === "string")
    : [];
  if ((!caseId || !emailIds.length) && body.plan_id && body.task_id) {
    const { data: currentTask } = await admin.from("assistant_orchestration_tasks")
      .select("depends_on")
      .eq("organization_id", body.organization_id)
      .eq("plan_id", body.plan_id)
      .eq("task_id", body.task_id)
      .maybeSingle();
    const dependencies = Array.isArray(currentTask?.depends_on) ? currentTask.depends_on.filter((value: unknown): value is string => typeof value === "string") : [];
    if (dependencies.length) {
      const { data: dependencyRows } = await admin.from("assistant_orchestration_tasks")
        .select("task_id,status,result_data")
        .eq("organization_id", body.organization_id)
        .eq("plan_id", body.plan_id)
        .in("task_id", dependencies);
      for (const dependency of dependencyRows || []) {
        const result = dependency.result_data && typeof dependency.result_data === "object" && !Array.isArray(dependency.result_data) ? dependency.result_data as Record<string, unknown> : {};
        const caseData = result.case && typeof result.case === "object" && !Array.isArray(result.case) ? result.case as Record<string, unknown> : {};
        if (!caseId && typeof caseData.id === "string") caseId = caseData.id;
        if (!emailIds.length && Array.isArray(result.emails)) emailIds = result.emails.map((email: unknown) => email && typeof email === "object" && "id" in email ? (email as { id?: unknown }).id : null).filter((value: unknown): value is string => typeof value === "string");
        if (!emailIds.length && Array.isArray(result.email_ids)) emailIds = result.email_ids.filter((value: unknown): value is string => typeof value === "string");
      }
    }
  }
  if (!caseId || !emailIds.length) throw new Error("CASE_AND_EMAIL_IDS_REQUIRED");
  const { data: caseRow } = await admin.from("cases").select("id").eq("id", caseId).eq("organization_id", body.organization_id).maybeSingle();
  if (!caseRow) throw new Error("CASE_NOT_FOUND");
  const { data: emails, error: emailError } = await admin.from("emails").select("id").eq("organization_id", body.organization_id).in("id", emailIds);
  if (emailError) throw emailError;
  if (!emails || emails.length !== new Set(emailIds).size) throw new Error("EMAIL_OWNERSHIP_OR_NOT_FOUND");
  const rows = emailIds.map((emailId, index) => ({
    organization_id: body.organization_id,
    email_id: emailId,
    case_id: caseId,
    created_by: userId,
    source: "assistant_command",
    idempotency_key: `${body.idempotency_key}:${emailId}:${index}`,
  }));
  const { data, error } = await admin.from("email_case_links").upsert(rows, { onConflict: "organization_id,email_id,case_id", ignoreDuplicates: true }).select("id,email_id,case_id");
  if (error) throw error;
  const { error: primaryCaseError } = await admin.from("emails").update({ case_id: caseId }).eq("organization_id", body.organization_id).in("id", emailIds);
  if (primaryCaseError) throw primaryCaseError;
  return { linked: data || [], email_ids: emailIds, case_id: caseId, primary_case_updated: true };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return json(req, { error: "POST requerido" }, 405);
  try {
    const raw = await req.json();
    const rawInput = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
    const nestedInput = rawInput.input_data && typeof rawInput.input_data === "object" && !Array.isArray(rawInput.input_data)
      ? rawInput.input_data as Record<string, unknown>
      : {};
    const actionToOperation: Record<string, string> = {
      create_case: "create_case",
      search_emails: "search_emails",
      link_emails_to_case: "link_emails_to_case",
      create_email_draft: "create_email_draft",
      create_email_rule: "create_email_rule",
      pause_email_rule: "pause_email_rule",
      resume_email_rule: "resume_email_rule",
    };
    const normalizedRaw = {
      operation: rawInput.operation || actionToOperation[String(rawInput.action_type || nestedInput.action_type || "")],
      organization_id: rawInput.organization_id,
      user_id: typeof rawInput.user_id === "string" ? rawInput.user_id : null,
      conversation_id: typeof rawInput.conversation_id === "string" ? rawInput.conversation_id : null,
      case_id: typeof rawInput.case_id === "string" ? rawInput.case_id : null,
      request_id: rawInput.request_id || rawInput.correlation_id,
      parent_workflow_execution_id: typeof rawInput.parent_workflow_execution_id === "string" ? rawInput.parent_workflow_execution_id : null,
      plan_id: typeof rawInput.plan_id === "string" ? rawInput.plan_id : null,
      task_id: typeof rawInput.task_id === "string" ? rawInput.task_id : null,
      idempotency_key: rawInput.idempotency_key || `command:${String(rawInput.request_id || crypto.randomUUID())}`,
      input_data: nestedInput,
    };
    if (nestedInput.task_contract) {
      const taskContract = workflowTaskContractSchema.safeParse(nestedInput.task_contract);
      if (!taskContract.success) return json(req, { error: "TASK_CONTRACT_INVALID", details: taskContract.error.flatten() }, 422);
    }
    const parsed = commandOrchestratorInputSchema.safeParse(normalizedRaw);
    if (!parsed.success) return json(req, { error: "Contrato de comando no válido", details: parsed.error.flatten() }, 422);
    const body = parsed.data;
    const { admin, userId } = await getScope(req, body);
    const readOnlyOperations = new Set(["search_emails"]);
    const explicitlyAuthorized = body.input_data.explicit_order === true || body.input_data.confirmed === true;
    if (!readOnlyOperations.has(body.operation) && !explicitlyAuthorized) {
      return json(req, { error: "COMMAND_CONFIRMATION_REQUIRED", operation: body.operation }, 409);
    }
    if (body.operation === "search_emails") return json(req, await searchEmails(admin, body.organization_id, body.input_data));
    if (body.operation === "create_case") return json(req, await createCase(admin, body), 201);
    if (body.operation === "link_emails_to_case") return json(req, await linkEmails(admin, body, userId), 201);
    if (body.operation === "create_email_draft") {
      const caseId = body.case_id || (typeof body.input_data.case_id === "string" ? body.input_data.case_id : null);
      const emailIds = Array.isArray(body.input_data.email_ids)
        ? body.input_data.email_ids.filter((value: unknown): value is string => typeof value === "string")
        : typeof body.input_data.email_id === "string" ? [body.input_data.email_id] : [];
      if (!caseId && !emailIds.length) throw new Error("DRAFT_CONTEXT_REQUIRED");
      if (caseId) {
        const { data: caseRow, error: caseError } = await admin.from("cases").select("id,status,updated_at").eq("id", caseId).eq("organization_id", body.organization_id).maybeSingle();
        if (caseError) throw caseError;
        if (!caseRow) throw new Error("CASE_NOT_FOUND");
      }
      if (emailIds.length) {
        const { data: emails, error: emailError } = await admin.from("emails").select("id,case_id,updated_at").eq("organization_id", body.organization_id).in("id", emailIds);
        if (emailError) throw emailError;
        if (!emails || emails.length !== new Set(emailIds).size) throw new Error("EMAIL_OWNERSHIP_OR_NOT_FOUND");
      }
      return json(req, {
        dispatch: {
          workflow_code: "PE03",
          action_type: "create_email_draft",
          case_id: caseId,
          conversation_id: body.conversation_id || null,
          input_data: {
            ...body.input_data,
            case_id: caseId,
            email_ids: emailIds,
            context_freshness: { status: "fresh", source: "command-orchestrator", retrieved_at: new Date().toISOString() },
          },
        },
      }, 202);
    }
    if (body.operation === "create_one_time_command") {
      const { data: decision, error: decisionError } = await admin.from("authority_decisions").upsert({
        organization_id: body.organization_id,
        case_id: body.case_id || null,
        conversation_id: body.conversation_id || null,
        decision: "AUTO_ELIGIBLE",
        action_type: String(body.input_data.command_type || "MULTI_STEP_COMMAND"),
        authorized: true,
        requires_approval: false,
        reason: "Comando creado desde la conversación.",
        evidence: { source: "command-orchestrator", request_id: body.request_id },
        idempotency_key: `${body.idempotency_key}:decision`,
      }, { onConflict: "idempotency_key" }).select("id").single();
      if (decisionError) throw decisionError;
      const { data, error } = await admin.from("commands").upsert({
        organization_id: body.organization_id,
        decision_id: decision.id,
        workflow_code: String(body.input_data.workflow_code || "COMMAND01"),
        command_type: String(body.input_data.command_type || "MULTI_STEP_COMMAND"),
        payload: body.input_data,
        status: "created",
        idempotency_key: body.idempotency_key,
      }, { onConflict: "idempotency_key" }).select("id,workflow_code,command_type,status,idempotency_key").single();
      if (error) throw error;
      return json(req, { command: data }, 201);
    }
    if (body.operation === "create_email_rule") {
      const name = typeof body.input_data.name === "string" ? body.input_data.name.trim().slice(0, 240) : "Regla de correo";
      const { data, error } = await admin.from("email_automation_rules").upsert({
        organization_id: body.organization_id,
        created_by: userId,
        name,
        description: typeof body.input_data.description === "string" ? body.input_data.description : null,
        status: "active",
        match_conditions: body.input_data.match_conditions || {},
        action_config: body.input_data.action_config || {},
        idempotency_key: body.idempotency_key,
      }, { onConflict: "organization_id,idempotency_key" }).select("id,name,status,version").single();
      if (error) throw error;
      return json(req, { rule: data }, 201);
    }
    if (["list_email_rules", "pause_email_rule", "resume_email_rule"].includes(body.operation)) {
      const ruleId = typeof body.input_data.rule_id === "string" ? body.input_data.rule_id : null;
      if (body.operation === "list_email_rules") {
        const { data, error } = await admin.from("email_automation_rules").select("id,name,description,status,match_conditions,action_config,version,last_triggered_at,created_at,updated_at").eq("organization_id", body.organization_id).order("updated_at", { ascending: false });
        if (error) throw error;
        return json(req, { rules: data || [] });
      }
      if (!ruleId) throw new Error("RULE_ID_REQUIRED");
      const status = body.operation === "pause_email_rule" ? "paused" : "active";
      const { data, error } = await admin.from("email_automation_rules").update({ status }).eq("id", ruleId).eq("organization_id", body.organization_id).select("id,status").single();
      if (error) throw error;
      return json(req, { rule: data });
    }
    return json(req, { error: "OPERACIÓN_NO_IMPLEMENTADA" }, 422);
  } catch (error) {
    const message = error instanceof Error ? error.message : "COMMAND_ORCHESTRATOR_FAILED";
    const status = ["UNAUTHORIZED", "ORGANIZATION_MISMATCH"].includes(message) ? 403 : message.includes("NOT_FOUND") ? 404 : 500;
    return json(req, { error: message }, status);
  }
});
