declare const Deno: { serve(handler: (request: Request) => Response | Promise<Response>): void };

import { cors } from "../_shared/cors.ts";
import { getAuthedClient } from "../_shared/auth.ts";
import { adminClient, conversationContextUrl, createExecution, recordAssistantProgress, startConversationActivity } from "../_shared/integration.ts";
import { assistantWebhookPath, triggerWorkflow } from "../_shared/n8n/client.ts";
import { assistantInputSchema } from "../_shared/validation.ts";
import { ASSISTANT_CONTEXT_CONTRACT, parseAssistantFormSubmission, type AssistantTurnKind } from "../_shared/assistant-contracts.ts";

function conversationTitle(content: string) {
  const normalized = content.replace(/\s+/g, " ").trim();
  return normalized.length > 56 ? `${normalized.slice(0, 53).trimEnd()}...` : normalized;
}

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
};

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
  userTimezone = null,
}: AssistantEnvelopeInput & { userTimezone?: string | null }) {
  const formSubmission = parseAssistantFormSubmission(content);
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
      content,
      turn_kind: turnKind,
      form_submission: formSubmission,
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
    const { data: allowed } = await client.rpc("check_rate_limit", {
      p_key: `assistant:${user.id}`,
      p_limit: 30,
      p_window_seconds: 60,
    });
    if (!allowed) return Response.json({ error: "Demasiadas solicitudes. Inténtalo de nuevo en un momento." }, 
      { status: 429, headers: cors(req) });

    const parsed = assistantInputSchema.safeParse(body);
    if (!parsed.success) return Response.json({ error: "El mensaje no es válido", details: parsed.error.flatten() }, 
      { status: 422, headers: cors(req) });

    const { content, case_id: caseId, analysis_ids: analysisIds, analysis_files: analysisFiles } = parsed.data;
    const { data: profile } = await client.from("users").select("organization_id,settings").eq("id", user.id).single();
    if (!profile) return Response.json({ error: "Usuario sin organización" }, 
      { status: 403, headers: cors(req) });

    if (analysisIds.length) {
      const { data: analyses, error: analysisError } = await client.from("document_analyses").select("id,processing_status").in("id", analysisIds) as { data: Array<{ id: string; processing_status: string }> | null; error: unknown };
      const reusableStatuses = ["uploaded", "queued", "extracting", "analyzing", "completed"];
      if (analysisError || !analyses || analyses.length !== analysisIds.length || analyses.some((analysis: { id: string; processing_status: string }) => !reusableStatuses.includes(analysis.processing_status))) {
        return Response.json({ error: "Uno o más archivos no están disponibles para análisis", details: { analysis_error: analysisError instanceof Error ? analysisError.message : analysisError, analyses: analyses || [], requested_ids: analysisIds } }, { status: 422, headers: cors(req) });
      }
    }

    const admin = adminClient();
    let conversationId = body.conversation_id as string | null;
    if (conversationId) {
      const { data } = await client.from("conversations").select("id,status").eq("id", conversationId).eq("organization_id", profile.organization_id).eq("user_id", user.id).maybeSingle();
      if (!data) conversationId = null;
      if (data?.status === "closed") {
        await admin.from("conversations").update({ status: "active", closed_at: null, paused_at: null }).eq("id", conversationId).eq("organization_id", profile.organization_id);
      }
    }
    if (!conversationId) {
      const { data, error } = await client.from("conversations").insert({ organization_id: profile.organization_id, user_id: user.id, case_id: caseId || null, title: conversationTitle(content), conversation_type: "assistant" }).select("id,title,updated_at").single();
      if (error) throw error;
      conversationId = data.id;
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
    const envelope = buildAssistantEnvelope({
      content,
      organizationId: profile.organization_id,
      userId: user.id,
      conversationId,
      caseId: caseId || null,
      requestId,
      activity: {
        timer_id: activity.timer_id,
        generation: activity.generation,
        deadline: activity.deadline,
        last_activity_at: activity.conversation.last_activity_at,
      },
      analysisIds,
      analysisFiles,
      userTimezone: typeof settings.timezone === "string" ? settings.timezone : null,
    });
    const executionId = await createExecution(admin, envelope);
    const { data: sourceMessage, error: sourceMessageError } = await admin.from("messages").insert({
      conversation_id: conversationId,
      request_id: requestId,
      workflow_execution_id: executionId,
      user_id: user.id,
      sender_type: "human",
      role: "user",
      channel: "dashboard",
      content,
      content_json: { version: 1, status: "received", request_id: requestId, content },
      metadata: {
        source: "dashboard",
        request_id: requestId,
        document_attachments: analysisFiles,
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
