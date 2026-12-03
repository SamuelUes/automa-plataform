declare const Deno: { serve(handler: (request: Request) => Response | Promise<Response>): void };

import { cors } from "../_shared/cors.ts";
import { consumeUserRateLimit, getAuthedClient, getActiveMembership } from "../_shared/auth.ts";
import { adminClient, conversationContextUrl, createExecution, recordAssistantProgress, startConversationActivity, workflowDefinitionIdForCatalog } from "../_shared/integration.ts";
import { assistantWebhookPath, triggerWorkflow } from "../_shared/n8n/client.ts";
import { assistantInputSchema } from "../_shared/validation.ts";
import { ASSISTANT_CONTEXT_CONTRACT, parseAssistantFormSubmission, type AssistantTurnKind } from "../_shared/assistant-contracts.ts";

function conversationTitle(content: string) {
  const normalized = content.replace(/\s+/g, " ").trim();
  return normalized.length > 56 ? `${normalized.slice(0, 53).trimEnd()}...` : normalized;
}

function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== "string" || !value) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function cookieTimeZone(req: Request): string | null {
  const raw = (req.headers.get("cookie") || "").split(";").map((part) => part.trim()).find((part) => part.startsWith("tz="))?.slice(3);
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function resolveRequestTimeZone(...candidates: Array<unknown>): string {
  for (const candidate of candidates) {
    if (isValidTimeZone(candidate)) return candidate;
  }
  return "UTC";
}

export type ResolvedContextRef = {
  type: string;
  id: string;
  case_id: string | null;
  label: string;
  detail?: string;
  href?: string;
  transcript?: string;
  excerpt?: string;
};

export type AssistantEnvelopeInput = {
  content: string;
  organizationId: string;
  userId: string;
  conversationId: string;
  caseId?: string | null;
  requestId: string;
  activity: {
    timer_id: string;
    generation: number;
    deadline: string;
    last_activity_at: string;
  };
  analysisIds?: string[];
  analysisFiles?: Array<{ id: string; name: string; size?: number; mime_type?: string }>;
  contextRefs?: ResolvedContextRef[];
};

function bounded(value: unknown, max = 160) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function first<T>(value: T | T[] | null | undefined): T | null {
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

function companyOf(caseRow: Record<string, unknown> | null | undefined) {
  const contact = first(caseRow?.contacts as { name?: string; company?: string } | { name?: string; company?: string }[] | null);
  return bounded(contact?.company || contact?.name, 120);
}

export function buildAttachedContext(refs: ResolvedContextRef[]): string {
  if (!refs.length) return "";
  const lines = refs.map((ref) => {
    const head = `- [${ref.type}] ${bounded(ref.label, 200)} (id: ${ref.id})`;
    const detail = ref.detail ? ` — ${bounded(ref.detail, 240)}` : "";
    const transcript = ref.transcript ? `\n  Últimos mensajes: ${bounded(ref.transcript, 600)}` : "";
    const excerpt = ref.excerpt ? `\n  Extracto: ${bounded(ref.excerpt, 800)}` : "";
    return `${head}${detail}${transcript}${excerpt}`;
  });
  return `\n\n<contexto_adjunto>\nEl usuario adjuntó estas referencias como contexto de este mensaje. Céntrate en ellas al responder, menciona nombres reales (cliente, número de caso, fechas) y propón el siguiente paso si procede. Si la referencia es un usuario o departamento de la organización, úsalo para delegaciones, asignaciones o invitaciones (el id ya está resuelto). Usa tus herramientas para profundizar (get_case_bundle, list_pending_work, search_messages, get_email_thread, search_contacts, list_calendar_events).\n${lines.join("\n")}\n</contexto_adjunto>`;
}

type RefClient = Awaited<ReturnType<typeof getAuthedClient>>["client"];

export async function resolveContextRefs(client: RefClient, refs: Array<{ type: string; id: string; label?: string }>, currentConversationId: string | null): Promise<ResolvedContextRef[]> {
  const resolved: ResolvedContextRef[] = [];
  for (const ref of refs) {
    try {
      if (ref.type === "case") {
        const { data } = await client.from("cases").select("id,case_number,title,status,priority,contacts(name,company)").eq("id", ref.id).maybeSingle();
        if (data) resolved.push({
          type: "case",
          id: data.id,
          case_id: data.id,
          label: `Caso #${bounded(data.case_number, 20) || "?"}: ${bounded(data.title, 120)}`,
          detail: [companyOf(data) && `cliente ${companyOf(data)}`, data.status && `estado ${data.status}`, data.priority && `prioridad ${data.priority}`].filter(Boolean).join(" · "),
          href: `/cases/${data.id}`,
        });
      } else if (ref.type === "follow_up") {
        const { data } = await client.from("follow_ups").select("id,case_id,reason,scheduled_for,status,cases(id,case_number,title,contacts(name,company))").eq("id", ref.id).maybeSingle();
        const related = first(data?.cases) as Record<string, unknown> | null;
        if (data) resolved.push({
          type: "follow_up",
          id: data.id,
          case_id: data.case_id || null,
          label: `Seguimiento: ${bounded(data.reason, 120) || "pendiente"}`,
          detail: [related?.case_number ? `caso #${bounded(related.case_number, 20)}` : related?.title ? `caso ${bounded(related.title, 80)}` : null, companyOf(related) && `cliente ${companyOf(related)}`, data.scheduled_for && `programado ${bounded(data.scheduled_for, 32)}`, data.status && `estado ${data.status}`].filter(Boolean).join(" · "),
          href: "/follow-ups",
        });
      } else if (ref.type === "approval") {
        const { data } = await client.from("approvals").select("id,case_id,comment,requested_at,decision,cases(id,case_number,title,contacts(name,company))").eq("id", ref.id).maybeSingle();
        const related = first(data?.cases) as Record<string, unknown> | null;
        const decision = data?.decision && typeof data.decision === "object" ? data.decision as Record<string, unknown> : {};
        if (data) resolved.push({
          type: "approval",
          id: data.id,
          case_id: data.case_id || null,
          label: `Aprobación: ${bounded(decision.action_type || decision.title || data.comment || "acción pendiente", 120)}`,
          detail: [related?.case_number ? `caso #${bounded(related.case_number, 20)}` : null, companyOf(related) && `cliente ${companyOf(related)}`, data.requested_at && `solicitada ${bounded(data.requested_at, 32)}`, data.comment && `nota: ${bounded(data.comment, 120)}`].filter(Boolean).join(" · "),
          href: "/approvals",
        });
      } else if (ref.type === "conversation" && ref.id !== currentConversationId) {
        const { data: conv } = await client.from("conversations").select("id,title,conversation_type,case_id").eq("id", ref.id).maybeSingle();
        if (conv) {
          const { data: lastMessages } = await client.from("messages").select("sender_type,content").eq("conversation_id", conv.id).order("created_at", { ascending: false }).limit(5);
          const transcript = (lastMessages || []).reverse().map((message: { sender_type?: string; content?: string }) => `${message.sender_type === "human" ? "usuario" : "asistente"}: "${bounded(message.content, 140)}"`).join(" | ");
          resolved.push({
            type: "conversation",
            id: conv.id,
            case_id: conv.case_id || null,
            label: `Chat: ${bounded(conv.title, 120) || "sin título"}`,
            detail: conv.conversation_type === "case" ? "conversación de caso" : "conversación del asistente",
            href: conv.conversation_type === "case" && conv.case_id ? `/cases/${conv.case_id}` : `/assistant/${conv.id}`,
            transcript: transcript || undefined,
          });
        }
      } else if (ref.type === "event" || ref.type === "calendar_event") {
        const { data } = await client.from("calendar_events")
          .select("id,title,description,start_at,end_at,all_day,time_zone,location,status,case_id,attendees,calendars(name,calendar_type)")
          .eq("id", ref.id).maybeSingle();
        if (data) {
          const calendar = first(data.calendars) as Record<string, unknown> | null;
          const attendees = Array.isArray(data.attendees) ? data.attendees.length : 0;
          resolved.push({
            type: "event",
            id: data.id,
            case_id: data.case_id || null,
            label: `Evento: ${bounded(data.title, 120) || "sin título"}`,
            detail: [
              data.start_at && `inicio ${bounded(data.start_at, 32)}`,
              data.end_at && `fin ${bounded(data.end_at, 32)}`,
              data.all_day === true && "todo el día",
              calendar?.name && `calendario ${bounded(calendar.name, 60)}`,
              data.location && `en ${bounded(data.location, 80)}`,
              attendees > 0 && `${attendees} invitados`,
              data.status && `estado ${data.status}`,
            ].filter(Boolean).join(" · "),
            href: `/calendar?eventId=${encodeURIComponent(data.id)}`,
            excerpt: typeof data.description === "string" && data.description.trim() ? data.description : undefined,
          });
        }
      } else if (ref.type === "document" || ref.type === "document_analysis") {
        const { data: analysis } = await client.from("document_analyses")
          .select("id,original_name,mime_type,processing_status,case_id,conversation_id,analysis_result")
          .eq("id", ref.id).maybeSingle();
        if (analysis) {
          const result = analysis.analysis_result;
          const record = result && typeof result === "object" ? result as Record<string, unknown> : null;
          const excerpt = typeof result === "string" ? result : record?.analysis || record?.response || null;
          resolved.push({
            type: "document",
            id: analysis.id,
            case_id: analysis.case_id || null,
            label: `Documento: ${bounded(analysis.original_name || "archivo adjunto", 120)}`,
            detail: [analysis.mime_type && bounded(analysis.mime_type, 60), analysis.processing_status && `estado ${bounded(analysis.processing_status, 40)}`].filter(Boolean).join(" · "),
            excerpt: typeof excerpt === "string" ? excerpt : undefined,
          });
        } else {
          const { data: creation } = await client.from("creations")
            .select("id,title,creation_type,status,case_id")
            .eq("id", ref.id).maybeSingle();
          if (creation) resolved.push({
            type: "document",
            id: creation.id,
            case_id: creation.case_id || null,
            label: `Documento: ${bounded(creation.title || creation.creation_type || "documento", 120)}`,
            detail: [creation.creation_type && `tipo ${bounded(creation.creation_type, 40)}`, creation.status && `estado ${bounded(creation.status, 40)}`].filter(Boolean).join(" · "),
          });
        }
      } else if (ref.type === "contact") {
        const { data } = await client.from("contacts").select("id,name,email,phone,company").eq("id", ref.id).maybeSingle();
        if (data) resolved.push({
          type: "contact",
          id: data.id,
          case_id: null,
          label: `Contacto: ${bounded(data.name || data.company || data.email || "sin nombre", 120)}`,
          detail: [data.company && `empresa ${bounded(data.company, 80)}`, data.email && `email ${bounded(data.email, 120)}`, data.phone && `tel ${bounded(data.phone, 40)}`].filter(Boolean).join(" · "),
          href: "/contacts",
        });
      } else if (ref.type === "user") {
        const { data } = await client.from("users").select("id,full_name,email,role,department_id,departments(name)").eq("id", ref.id).maybeSingle();
        const dept = first(data?.departments) as { name?: string } | null;
        if (data) resolved.push({
          type: "user",
          id: data.id,
          case_id: null,
          label: `Usuario: ${bounded(data.full_name || data.email || "sin nombre", 120)}`,
          detail: [data.role && `rol ${bounded(data.role, 40)}`, data.email && `email ${bounded(data.email, 120)}`, dept?.name && `depto ${bounded(dept.name, 60)}`].filter(Boolean).join(" · "),
          href: "/settings",
        });
      } else if (ref.type === "department") {
        const { data } = await client.from("departments").select("id,name,description,users(count)").eq("id", ref.id).maybeSingle();
        const memberCount = (first(data?.users) as { count?: number } | null)?.count;
        if (data) resolved.push({
          type: "department",
          id: data.id,
          case_id: null,
          label: `Departamento: ${bounded(data.name, 120)}`,
          detail: [typeof memberCount === "number" && `${memberCount} miembros`, data.description && bounded(data.description, 140)].filter(Boolean).join(" · ") || undefined,
          href: "/settings",
        });
      } else if (ref.type === "email") {
        const { data } = await client.from("emails").select("id,subject,sender,received_at,case_id,body_text").eq("id", ref.id).maybeSingle();
        if (data) {
          const sender = typeof data.sender === "object" && data.sender ? data.sender as { name?: string; email?: string } : { name: typeof data.sender === "string" ? data.sender : null, email: null };
          resolved.push({
            type: "email",
            id: data.id,
            case_id: data.case_id || null,
            label: `Correo: ${bounded(data.subject || "sin asunto", 120)}`,
            detail: [(sender.name || sender.email) && `de ${bounded(sender.name || sender.email, 100)}`, data.received_at && `recibido ${bounded(data.received_at, 32)}`].filter(Boolean).join(" · "),
            excerpt: typeof data.body_text === "string" && data.body_text.trim() ? data.body_text.slice(0, 600) : undefined,
          });
        }
      }
    } catch {
      // Si una referencia no puede resolverse, se omite sin bloquear el mensaje.
    }
  }
  return resolved;
}

export function buildAssistantEnvelope({
  content,
  organizationId,
  userId,
  conversationId,
  caseId = null,
  requestId,
  activity,
  analysisIds = [],
  analysisFiles = [],
  contextRefs = [],
  userTimezone = null,
}: AssistantEnvelopeInput & { userTimezone?: string | null }) {
  const formSubmission = parseAssistantFormSubmission(content);
  const attachedContext = buildAttachedContext(contextRefs);
  const turnKind: AssistantTurnKind = formSubmission ? "form_submission" : "user_message";
  const hasAttachmentAnalysisIntent = analysisIds.length > 0 && /\b(analiza|analizar|analisis|resum|resume|extrae|extraer|interpreta|interpretar|revisa|revisar)\b/i.test(content);
  const createDocumentAfterAnalysis = hasAttachmentAnalysisIntent && /\b(?:documento|archivo|informe|reporte)\s+nuev[oa]\b|\b(?:crea|crear|genera|generar|prepara|preparar)\b.{0,80}\b(?:documento|archivo|informe|reporte)\b/i.test(content);
  const intentHint = hasAttachmentAnalysisIntent
    ? { capability: "document_analysis", workflow_code: "DOC_ANALYSIS01", source: "attachment_precedence", create_document_after_analysis: createDocumentAfterAnalysis }
    : null;
  return {
    event_type: "assistant_command",
    workflow_code: "PE08",
    request_id: requestId,
    correlation_id: conversationId,
    idempotency_key: `assistant-command:${conversationId}:${requestId}`,
    organization_id: organizationId,
    user_id: userId,
    case_id: caseId,
    conversation_id: conversationId,
    source_message_id: null,
    input_data: {
      source_channel: "dashboard",
      content: `${content}${attachedContext}`,
      turn_kind: turnKind,
      form_submission: formSubmission,
      context_refs: contextRefs.map((ref) => ({ type: ref.type, id: ref.id, case_id: ref.case_id, label: ref.label })),
      context_url: conversationContextUrl(),
      context_contract_version: ASSISTANT_CONTEXT_CONTRACT,
      context_request: {
        operation: "get_context_snapshot",
        organization_id: organizationId,
        conversation_id: conversationId,
        case_id: caseId,
        request_id: requestId,
        user_id: userId,
        parameters: {
          analysis_ids: analysisIds,
          analysis_files: analysisFiles,
          query_text: content.slice(0, 2000),
        },
      },
      inactivity_timer_id: activity.timer_id,
      inactivity_generation: activity.generation,
      inactivity_deadline_at: activity.deadline,
      last_activity_at: activity.last_activity_at,
      analysis_ids: analysisIds,
      analysis_files: analysisFiles,
      intent_hint: intentHint,
      user_timezone: userTimezone,
      current_request_only: true,
    },
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });

  try {
    const { client, user } = await getAuthedClient(req);
    const body = await req.json();
    let allowed = false;
    try {
      allowed = await consumeUserRateLimit(client, user.id, "assistant", 30, 60);
    } catch {
      return Response.json({ error: "No se pudo validar el límite de solicitudes. Inténtalo de nuevo." },
        { status: 503, headers: cors(req) });
    }
    if (!allowed) return Response.json({ error: "Demasiadas solicitudes. Inténtalo de nuevo en un momento." },
      { status: 429, headers: cors(req) });

    const parsed = assistantInputSchema.safeParse(body);
    if (!parsed.success) return Response.json({ error: "El mensaje no es válido", details: parsed.error.flatten() }, 
      { status: 422, headers: cors(req) });

    const { content, case_id: caseId, context_refs: contextRefsInput, analysis_ids: analysisIds, analysis_files: analysisFiles } = parsed.data;
    let membership;
    try {
      membership = await getActiveMembership(client, user.id, body.organization_id || req.headers.get("x-organization-id"));
    } catch {
      return Response.json({ error: "Membresía de organización no válida" }, { status: 403, headers: cors(req) });
    }
    const { data: userSettingsRow } = await client.from("users").select("settings").eq("id", user.id).maybeSingle();
    const profile = {
      organization_id: membership.organization_id,
      role: membership.role,
      department_id: membership.department_id,
      settings: userSettingsRow?.settings || {},
    };

    if (analysisIds.length) {
      const { data: analyses, error: analysisError } = await client.from("document_analyses").select("id,processing_status").in("id", analysisIds) as { data: Array<{ id: string; processing_status: string }> | null; error: unknown };
      const reusableStatuses = ["uploaded", "queued", "extracting", "analyzing", "completed"];
      if (analysisError || !analyses || analyses.length !== analysisIds.length || analyses.some((analysis: { id: string; processing_status: string }) => !reusableStatuses.includes(analysis.processing_status))) {
        return Response.json({ error: "Uno o más archivos no están disponibles para análisis", details: { analysis_error: analysisError instanceof Error ? analysisError.message : analysisError, analyses: analyses || [], requested_ids: analysisIds } }, { status: 422, headers: cors(req) });
      }
    }

    const admin = adminClient();
    let conversationId = body.conversation_id as string | null;
    let existingCaseId: string | null = null;
    if (conversationId) {
      const { data } = await client.from("conversations").select("id,status,case_id").eq("id", conversationId).eq("organization_id", profile.organization_id).eq("user_id", user.id).maybeSingle();
      if (!data) conversationId = null;
      else existingCaseId = data.case_id || null;
      if (data?.status === "closed") {
        await admin.from("conversations").update({ status: "active", closed_at: null, paused_at: null }).eq("id", conversationId).eq("organization_id", profile.organization_id);
      }
    }
    const resolvedRefs = contextRefsInput.length ? await resolveContextRefs(client, contextRefsInput, conversationId) : [];
    // Adjuntar un caso, seguimiento o aprobación convierte esa entidad en el caso en curso del chat;
    // un chat adjunto solo aporta lectura y no debe cambiar el scope.
    const scopeCaseId = resolvedRefs.filter((ref) => ref.type !== "conversation").map((ref) => ref.case_id).find(Boolean) || caseId || null;
    const attachedCaseId = resolvedRefs.map((ref) => ref.case_id).find(Boolean) || caseId || null;
    let effectiveCaseId = existingCaseId || attachedCaseId;
    if (!conversationId) {
      const { data, error } = await client.from("conversations").insert({ organization_id: profile.organization_id, user_id: user.id, case_id: effectiveCaseId, title: conversationTitle(content), conversation_type: "assistant" }).select("id,title,updated_at").single();
      if (error) throw error;
      conversationId = data.id;
    } else if (scopeCaseId && scopeCaseId !== existingCaseId) {
      await admin.from("conversations").update({ case_id: scopeCaseId }).eq("id", conversationId).eq("organization_id", profile.organization_id).eq("conversation_type", "assistant");
      const { data: fresh } = await admin.from("conversations").select("case_id").eq("id", conversationId).maybeSingle();
      if (fresh?.case_id) effectiveCaseId = fresh.case_id;
    }
    if (!conversationId) throw new Error("CONVERSATION_NOT_CREATED");

    const activity = await startConversationActivity(admin, {
      conversation_id: conversationId,
      organization_id: profile.organization_id,
      source_workflow: "PE08",
      timer_minutes: 2,
    });
    const requestId = crypto.randomUUID();
    let parentRequestId: string | null = null;
    let parentPlanId: string | null = null;
    try {
      const parsedContent = JSON.parse(content) as Record<string, unknown>;
      parentRequestId = typeof parsedContent.parent_request_id === "string" ? parsedContent.parent_request_id : null;
      parentPlanId = typeof parsedContent.parent_plan_id === "string" ? parsedContent.parent_plan_id : null;
    } catch {
      // Natural-language turns do not have a parent form request.
    }
    const { error: requestError } = await admin.from("assistant_requests").insert({
      request_id: requestId,
      organization_id: profile.organization_id,
      user_id: user.id,
      conversation_id: conversationId,
      source_channel: "dashboard",
      parent_request_id: parentRequestId,
      parent_plan_id: parentPlanId,
      parent_workflow_execution_id: null,
      intent_kind: null,
      route: null,
      status: "received",
      input_summary: content.slice(0, 1000),
      analysis_refs: analysisFiles,
      runtime_version: "2.0",
      idempotency_key: `assistant-request:${conversationId}:${requestId}`,
    });
    if (requestError) throw requestError;
    const settings = profile.settings && typeof profile.settings === "object" ? profile.settings as Record<string, unknown> : {};
    const { data: organization } = await client.from("organizations").select("settings").eq("id", profile.organization_id).maybeSingle();
    const organizationSettings = organization?.settings && typeof organization.settings === "object" ? organization.settings as Record<string, unknown> : {};
    const envelope = buildAssistantEnvelope({
      content,
      organizationId: profile.organization_id,
      userId: user.id,
      conversationId,
      caseId: effectiveCaseId,
      requestId,
      contextRefs: resolvedRefs,
      activity: {
        timer_id: activity.timer_id,
        generation: activity.generation,
        deadline: activity.deadline,
        last_activity_at: activity.conversation.last_activity_at,
      },
      analysisIds,
      analysisFiles,
      userTimezone: resolveRequestTimeZone(settings.timezone, cookieTimeZone(req), organizationSettings.timezone),
    });
    const workflowId = await workflowDefinitionIdForCatalog(admin, profile.organization_id, "PE08_V5");
    if (!workflowId) throw new Error("PE08_V5_WORKFLOW_NOT_CONFIGURED");
    const executionId = await createExecution(admin, envelope, workflowId);
    const { data: sourceMessage, error: sourceMessageError } = await admin.from("messages").insert({
      conversation_id: conversationId,
      request_id: requestId,
      workflow_execution_id: executionId,
      user_id: user.id,
      sender_type: "human",
      role: "user",
      channel: "dashboard",
      content,
      content_json: { version: 1, status: "received", request_id: requestId, content, context_refs: resolvedRefs.map((ref) => ({ type: ref.type, id: ref.id, case_id: ref.case_id, label: ref.label, detail: ref.detail, href: ref.href })) },
      metadata: {
        source: "dashboard",
        request_id: requestId,
        document_attachments: analysisFiles,
        context_refs: resolvedRefs.map((ref) => ({ type: ref.type, id: ref.id, case_id: ref.case_id, label: ref.label, detail: ref.detail, href: ref.href })),
      },
    }).select("id").single();
    if (sourceMessageError) throw sourceMessageError;
    envelope.source_message_id = sourceMessage.id;
    await admin.from("workflow_executions").update({ source_message_id: sourceMessage.id }).eq("id", executionId);
    await admin.from("assistant_requests").update({ 
      source_message_id: sourceMessage.id, 
      parent_workflow_execution_id: executionId, 
      status: "classifying", 
      updated_at: new Date().toISOString() 
    }).eq("request_id", requestId).eq("organization_id", profile.organization_id);
    await recordAssistantProgress(admin, {
      organization_id: profile.organization_id,
      conversation_id: conversationId,
      request_id: requestId,
      workflow_execution_id: executionId,
      source_channel: "dashboard",
      status: "received",
      progress_order: 1,
    });
    try {
      const n8nResponse = await triggerWorkflow({ ...envelope, workflow_execution_id: executionId, action_type: "assistant_command" }, { path: assistantWebhookPath("dashboard") });
      return Response.json({ 
        conversation_id: conversationId, 
        request_id: requestId, 
        workflow_execution_id: executionId, 
        status: "queued", 
        n8n: n8nResponse 
      }, { status: 202, headers: cors(req) });
    } catch (error) {
      const errorData = { code: error instanceof Error ? error.message : "WORKFLOW_FAILED" };
      await admin.from("workflow_executions").update({ status: "failed", error_data: errorData, finished_at: new Date().toISOString() }).eq("id", executionId);
      await admin.from("assistant_requests").update({ status: "failed", error_data: errorData, completed_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("request_id", requestId).eq("organization_id", profile.organization_id);
      return Response.json({ 
        conversation_id: conversationId, 
        workflow_execution_id: executionId, 
        status: "failed", 
        error: "No se pudo iniciar PE08" 
      }, { status: 503, headers: cors(req) });
    }
  } catch (error) {
    const status = error instanceof Error && error.message === "UNAUTHORIZED" ? 401 : 500;
    return Response.json({ error: status === 401 ? "No autorizado" : "No se pudo procesar el mensaje" }, 
      { status, headers: cors(req) });
  }
});
