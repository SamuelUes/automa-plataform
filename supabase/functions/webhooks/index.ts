declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { cors } from "../_shared/cors.ts";
import { timingSafeEqual } from "../_shared/secrets.ts";
import {
  createCommand,
  createExecution,
  isUuid,
  WORKFLOW_RESULT_CONTRACT,
  workflowExternalEffects,
  workflowOutcome,
  workflowRetry,
  recordAssistantProgress,
  persistPendingIntent,
} from "../_shared/integration.ts";
import { assistantWebhookPath, triggerWorkflow } from "../_shared/n8n/client.ts";
import { authenticatedConversationUrl, authenticatedCreationUrl, whatsappTemplateSummary } from "../twilio-whatsapp-inbound/whatsapp.ts";
import { assertPlanTransition, assertRequestTransition, assertTaskTransition, type PlanStatus, type RequestStatus, type TaskStatus } from "../_shared/runtime-state.ts";
import {
  mergeContextSnapshot,
  normalizeContextRefs,
  summarizeCallbackOutput,
} from "../_shared/context-snapshot.ts";
import { hasCompleteDocumentAnalysis, isAssistantPlanId } from "../_shared/assistant-plan.ts";
import { assistantRequestIdForDocumentAnalysis } from "../_shared/document-analysis-request.ts";
import { advancePlan, publicTaskView, type PlanContext } from "../_shared/assistant-orchestration.ts";
import {
  acknowledgementToReplace,
  buildAssistantContentJson,
  hydrateAssistantDraft,
  normalizeAssistantCreationRefs,
  resolveAssistantRequestStatus,
  shouldInsertAiMessage,
  turnPhaseOf,
} from "../_shared/assistant-messages.ts";

const terminalStatuses = ["success", "failed", "cancelled"];

type WhatsAppQueryResponse = { data: unknown; error: { code?: string; message?: string } | null };
type WhatsAppQuery = PromiseLike<WhatsAppQueryResponse> & {
  select(columns: string): WhatsAppQuery;
  eq(column: string, value: unknown): WhatsAppQuery;
  contains(column: string, value: Record<string, unknown>): WhatsAppQuery;
  limit(count: number): WhatsAppQuery;
  maybeSingle(): Promise<WhatsAppQueryResponse>;
  update(value: Record<string, unknown>): WhatsAppQuery;
};
type WhatsAppAdmin = { from(table: string): WhatsAppQuery };

function assistantResultPath(workflowCode: string, sourceChannel: string) {
  return workflowCode === "PE08" ? assistantWebhookPath(sourceChannel) : undefined;
}

async function sendWhatsAppTemplate(admin: unknown, params: {
  organizationId: string;
  userId: string;
  accountSid: string | null;
  conversationId: string;
  creationId: string | null;
  response: string;
  mode: "template" | "interactive";
}) {
  const database = admin as unknown as WhatsAppAdmin;
  const accountSid = Deno.env.get("TWILIO_ACCOUNT_SID") || params.accountSid;
  const authToken = Deno.env.get("TWILIO_AUTH_TOKEN");
  const messagingServiceSid = Deno.env.get("TWILIO_WHATSAPP_MESSAGING_SERVICE_SID");
  const contentSid = Deno.env.get(params.mode === "interactive" ? "TWILIO_WHATSAPP_QUICK_REPLY_CONTENT_SID" : "TWILIO_WHATSAPP_CONTENT_SID");
  const appUrl = Deno.env.get("APP_URL") || Deno.env.get("FRONTEND_ORIGIN");
  if (!accountSid || !authToken || !messagingServiceSid || !contentSid || !appUrl) return null;
  const { data: userData, error } = await database.from("users").select("whatsapp_phone")
    .eq("id", params.userId).eq("organization_id", params.organizationId).maybeSingle();
  if (error) throw error;
  const user = userData as { whatsapp_phone?: unknown } | null;
  const to = typeof user?.whatsapp_phone === "string" ? user.whatsapp_phone : "";
  if (!/^whatsapp:\+[1-9]\d{7,14}$/.test(to)) return null;
  const link = params.creationId
    ? authenticatedCreationUrl(appUrl, params.conversationId, params.creationId)
    : authenticatedConversationUrl(appUrl, params.conversationId);
  if (!link) return null;
  const body = new URLSearchParams({
    To: to,
    MessagingServiceSid: messagingServiceSid,
    ContentSid: contentSid,
    ContentVariables: JSON.stringify({ "1": whatsappTemplateSummary(params.response), "2": link }),
  });
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
    method: "POST",
    headers: {
      authorization: `Basic ${btoa(`${accountSid}:${authToken}`)}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body,
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    console.error("twilio WhatsApp template delivery failed", response.status);
    return null;
  }
  const result = await response.json().catch(() => ({})) as Record<string, unknown>;
  return typeof result.sid === "string" ? result.sid : null;
}

async function updateWhatsAppDeliveryMetadata(admin: unknown, messageId: string, params: { pending: boolean; status: string; messageSid?: string | null }) {
  const database = admin as unknown as WhatsAppAdmin;
  const { data: messageData, error: lookupError } = await database.from("messages").select("metadata").eq("id", messageId).maybeSingle();
  if (lookupError) throw lookupError;
  const message = messageData as { metadata?: unknown } | null;
  const metadata = message?.metadata && typeof message.metadata === "object" ? message.metadata as Record<string, unknown> : {};
  const { error } = await database.from("messages").update({ metadata: {
    ...metadata,
    whatsapp_delivery_pending: params.pending,
    whatsapp_delivery_status: params.status,
    ...(params.messageSid ? { whatsapp_message_sid: params.messageSid } : {}),
  } }).eq("id", messageId);
  if (error) throw error;
}

async function clearPendingWhatsAppDelivery(admin: unknown, conversationId: string, excludeMessageId: string | null) {
  const database = admin as unknown as WhatsAppAdmin;
  const { data, error } = await database.from("messages").select("id,metadata")
    .eq("conversation_id", conversationId).eq("sender_type", "ai")
    .contains("metadata", { whatsapp_delivery_pending: true }).limit(10);
  if (error) throw error;
  const pendingRows = Array.isArray(data) ? data as Array<{ id: string; metadata: unknown }> : [];
  for (const row of pendingRows) {
    if (row.id === excludeMessageId) continue;
    const metadata = row.metadata && typeof row.metadata === "object" ? row.metadata as Record<string, unknown> : {};
    const { error: updateError } = await database.from("messages").update({ metadata: { ...metadata, whatsapp_delivery_pending: false, whatsapp_delivery_status: "delivered_in_session" } })
      .eq("id", row.id).eq("conversation_id", conversationId);
    if (updateError) throw updateError;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });

  const expectedSecret = Deno.env.get("N8N_WEBHOOK_SECRET");
  const ingressSecret = Deno.env.get("N8N_INGRESS_SECRET");
  const suppliedSecret = req.headers.get("x-n8n-webhook-secret") || req.headers.get("x-prologistica-secret");
  if ((!expectedSecret || !timingSafeEqual(suppliedSecret, expectedSecret)) && (!ingressSecret || !timingSafeEqual(suppliedSecret, ingressSecret))) {
    return Response.json({ error: "Webhook no autorizado" }, 
      { status: 401, headers: cors(req) });
  }

  try {
    const body = await req.json();
    let status = ["running", "success", "failed", "cancelled", "waiting"].includes(body.status)
      ? body.status
      : "failed";

    if (!body.workflow_execution_id || !body.organization_id || !body.workflow_code) {
      return Response.json(
        { error: "workflow_execution_id, organization_id y workflow_code son obligatorios" },
        { status: 422, headers: cors(req) },
      );
    }

    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    if (!serviceKey || !supabaseUrl) throw new Error("SUPABASE_ADMIN_NOT_CONFIGURED");

    const admin = createClient(supabaseUrl, serviceKey);
    const executionSelect = "id,case_id,action_id,decision_id,command_id,workflow_code,input_data,parent_workflow_execution_id,orchestration_id,tool_call_id";
    let { data: execution, error: executionError } = isUuid(body.workflow_execution_id)
      ? await admin
        .from("workflow_executions")
        .select(executionSelect)
        .eq("id", body.workflow_execution_id)
        .maybeSingle()
      : { data: null, error: null };

    if (executionError) throw executionError;
    if (!execution && body.request_id) {
      const fallback = await admin
        .from("workflow_executions")
        .select(executionSelect)
        .eq("request_id", body.request_id)
        .eq("workflow_code", body.workflow_code)
        .order("started_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      execution = fallback.data;
      executionError = fallback.error;
    }
    if (executionError) throw executionError;
    if (!execution && body.n8n_execution_id) {
      const fallback = await admin
        .from("workflow_executions")
        .select(executionSelect)
        .eq("n8n_execution_id", String(body.n8n_execution_id))
        .order("started_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      execution = fallback.data;
      executionError = fallback.error;
    }
    if (executionError) throw executionError;
    let executionOrganizationId = execution?.input_data?.organization_id || execution?.input_data?.input_data?.organization_id || null;
    if (!executionOrganizationId && execution?.parent_workflow_execution_id) {
      const { data: parentExecution } = await admin.from("workflow_executions").select("input_data").eq("id", execution.parent_workflow_execution_id).maybeSingle();
      executionOrganizationId = parentExecution?.input_data?.organization_id || parentExecution?.input_data?.input_data?.organization_id || null;
    }
    if (!execution || execution.workflow_code !== body.workflow_code || executionOrganizationId !== body.organization_id) {
      return Response.json({ error: "Ejecución o workflow no encontrado" }, { 
        status: 404, 
        headers: cors(req) 
      });
    }

    const resultKey = body.idempotency_key || `callback:${execution.id}:${status}:${body.n8n_execution_id || "unknown"}`;
    const { data: existingEvent } = await admin
      .from("workflow_events")
      .select("id")
      .eq("organization_id", body.organization_id)
      .eq("idempotency_key", resultKey)
      .maybeSingle();

    if (existingEvent) return Response.json({ success: true, duplicate: true }, 
      { headers: cors(req) });

    if (status === "success" && execution.decision_id) {
      const { data: decision } = await admin
        .from("authority_decisions")
        .select("id,authorized,requires_approval")
        .eq("id", execution.decision_id)
        .eq("organization_id", body.organization_id)
        .maybeSingle();
      if (!decision || !decision.authorized || decision.requires_approval) {
        return Response.json({ error: "El resultado no corresponde a un comando autorizado" }, 
          { status: 409, headers: cors(req) });
      }
    }

    const outputData = body.output_data && typeof body.output_data === "object" ? body.output_data : {};
    let errorData = body.error_data && typeof body.error_data === "object" ? body.error_data : {};
    const executionInput = execution.input_data?.input_data && typeof execution.input_data.input_data === "object"
      ? execution.input_data.input_data as Record<string, unknown>
      : {};
    const nestedPayload = executionInput.payload && typeof executionInput.payload === "object"
      ? executionInput.payload as Record<string, unknown>
      : {};
    const taskContract = executionInput.task_contract && typeof executionInput.task_contract === "object"
      ? executionInput.task_contract as Record<string, unknown>
      : {};
    const creationId = typeof executionInput.creation_id === "string"
      ? executionInput.creation_id
      : typeof nestedPayload.creation_id === "string"
        ? nestedPayload.creation_id
        : null;
    if (body.workflow_code === "DOC_ANALYSIS01") {
      const rawIds = Array.isArray(outputData.analysis_ids) ? outputData.analysis_ids : executionInput.analysis_ids;
      const analysisIds = Array.isArray(rawIds) ? [...new Set(rawIds.filter((id: unknown): id is string => typeof id === "string"))] : [];
      const analysis = outputData.analysis && typeof outputData.analysis === "object" && !Array.isArray(outputData.analysis) ? outputData.analysis as Record<string, unknown> : {};
      const result = outputData.result && typeof outputData.result === "object" && !Array.isArray(outputData.result) ? outputData.result as Record<string, unknown> : {};
      const rawFiles = [outputData.source_analyses, outputData.analyses, analysis.analyses, result.analyses].find(Array.isArray);
      const files = Array.isArray(rawFiles) ? rawFiles.filter((file: unknown): file is Record<string, unknown> => Boolean(file && typeof file === "object" && !Array.isArray(file))) : [];
      const fileForId = (id: string) => files.find((file) => file.id === id) || (analysisIds.length === 1 ? files[0] : undefined);
      const hasAllAnalyses = hasCompleteDocumentAnalysis(analysisIds, files);
      if (status === "success" && !hasAllAnalyses) {
        status = "failed";
        errorData = { code: "DOCUMENT_ANALYSIS_INCOMPLETE", message: "No se extrajo un análisis completo del archivo." };
        outputData.response = "No se pudo analizar el archivo con fiabilidad; no se creó un documento.";
        outputData.progress_status = "failed";
        outputData.progress_label = "No se pudo completar el análisis del documento.";
      }
      const requestIdCandidate = typeof taskContract.request_id === "string"
        ? taskContract.request_id
        : typeof execution.input_data?.request_id === "string"
          ? execution.input_data.request_id
          : typeof body.request_id === "string" ? body.request_id : null;
      let assistantRequestId: string | null = null;
      if (isUuid(requestIdCandidate)) {
        const { data: assistantRequest, error: assistantRequestError } = await admin.from("assistant_requests")
          .select("request_id")
          .eq("organization_id", body.organization_id)
          .eq("request_id", requestIdCandidate)
          .maybeSingle();
        if (assistantRequestError) throw assistantRequestError;
        assistantRequestId = assistantRequestIdForDocumentAnalysis(requestIdCandidate, assistantRequest);
      }
      const now = new Date().toISOString();
      for (const analysisId of analysisIds) {
        const file = fileForId(analysisId);
        const completed = status === "success" && hasCompleteDocumentAnalysis([analysisId], file ? [file] : []);
        const { error: analysisUpdateError } = await admin.from("document_analyses").update({
          processing_status: completed ? "completed" : "failed",
          analysis_result: completed ? { name: file?.name || null, mime_type: file?.mime_type || null, analysis: file?.analysis } : {},
          error_data: completed ? {} : errorData,
          analysis_request: typeof executionInput.question === "string" ? executionInput.question : null,
          conversation_id: execution.input_data?.conversation_id || execution.input_data?.input_data?.conversation_id || null,
          workflow_execution_id: execution.id,
          parent_workflow_execution_id: execution.parent_workflow_execution_id || null,
          request_id: assistantRequestId,
          completed_at: now,
          updated_at: now,
        }).eq("organization_id", body.organization_id).eq("id", analysisId);
        if (analysisUpdateError) throw analysisUpdateError;
      }
    }
    if (creationId && ["PE03", "CREATOR01"].includes(body.workflow_code)) {
      const { error: creationError } = await admin.from("creations").update({
        status: status === "success" ? "completed" : status === "failed" ? "failed" : "running",
        output_json: outputData,
        provider: typeof outputData.provider === "string" ? outputData.provider : null,
        model: typeof outputData.model === "string" ? outputData.model : null,
        ...(typeof outputData.storage_path === "string" ? { storage_path: outputData.storage_path } : {}),
        ...(typeof outputData.mime_type === "string" ? { mime_type: outputData.mime_type } : {}),
        ...(typeof outputData.byte_size === "number" ? { byte_size: outputData.byte_size } : {}),
        ...(typeof outputData.checksum === "string" ? { checksum: outputData.checksum } : {}),
        error_data: errorData,
        completed_at: ["success", "failed", "cancelled"].includes(status) ? new Date().toISOString() : null,
      }).eq("id", creationId).eq("organization_id", body.organization_id);
      if (creationError) throw creationError;
    }
    const contractResult = {
      contract_version: WORKFLOW_RESULT_CONTRACT,
      outcome: workflowOutcome(status, outputData),
      retry: workflowRetry(status, outputData, errorData),
      coverage: outputData.coverage || outputData.coverage_status || null,
      errors: status === "failed" ? [errorData] : [],
      external_effects: workflowExternalEffects(body.workflow_code, outputData),
      network_access: body.workflow_code === "PE00" ? [] : ["n8n_callback"],
    };
    const { error: updateError } = await admin
      .from("workflow_executions")
      .update({
        status,
        output_data: outputData,
        error_data: errorData,
        n8n_execution_id: body.n8n_execution_id || null,
        finished_at: terminalStatuses.includes(status) ? new Date().toISOString() : null,
      })
      .eq("id", execution.id);
    if (updateError) throw updateError;

    if (execution.action_id) {
      const actionDecision = outputData.decision && typeof outputData.decision === "object"
        ? outputData.decision as Record<string, unknown>
        : outputData;
      const actionStatus = status === "failed"
        ? "failed"
        : status === "cancelled"
          ? "cancelled"
          : body.workflow_code === "PE02" || body.workflow_code === "PE06"
            ? actionDecision.requires_approval === true
              ? "pending"
              : actionDecision.authorized === false
                ? "failed"
                : status === "success" ? "completed" : "queued"
            : status === "success" ? "completed" : "running";
      const { error } = await admin
        .from("actions")
        .update({
          status: actionStatus,
          output_data: outputData,
          error_data: errorData,
          n8n_execution_id: body.n8n_execution_id || null,
          started_at: new Date().toISOString(),
          completed_at: ["completed", "failed", "cancelled"].includes(actionStatus) ? new Date().toISOString() : null,
        })
        .eq("id", execution.action_id)
        .eq("organization_id", body.organization_id);
      if (error) throw error;
    }

    if (body.workflow_code === "CAL01" && status === "success" && execution.action_id) {
      try {
        const { data: calAction } = await admin
          .from("actions")
          .select("action_type,input_data")
          .eq("id", execution.action_id)
          .maybeSingle();
        const payload = (calAction?.input_data as Record<string, unknown> | null)?.payload;
        const p = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
        const connectionId = typeof outputData.connection_id === "string" ? outputData.connection_id
          : typeof p.connection_id === "string" ? p.connection_id : null;
        const externalId = typeof outputData.external_event_id === "string" ? outputData.external_event_id
          : typeof p.external_event_id === "string" ? p.external_event_id : null;
        if (execution.input_data?.plan_id && (!calAction || !connectionId || !externalId)) {
          throw new Error("CALENDAR_EVENT_DATA_MISSING");
        }
        let logicalCalendarId: string | null = null;
        if (connectionId) {
          const { data: connection } = await admin.from("calendar_connections")
            .select("owner_type,user_id,department_id")
            .eq("id", connectionId).eq("organization_id", body.organization_id).maybeSingle();
          if (connection) {
            let calendarQuery = admin.from("calendars").select("id")
              .eq("organization_id", body.organization_id)
              .eq("calendar_type", connection.owner_type === "department" ? "department" : "personal");
            calendarQuery = connection.owner_type === "department"
              ? calendarQuery.eq("department_id", connection.department_id)
              : calendarQuery.eq("user_id", connection.user_id);
            const { data: calendar } = await calendarQuery.maybeSingle();
            logicalCalendarId = calendar?.id || null;
          }
        }
        if (connectionId && externalId && calAction?.action_type === "cancel_meeting") {
          const { data: cancelledEvent } = await admin.from("calendar_events").update({ status: "cancelled" })
            .eq("connection_id", connectionId).eq("external_event_id", externalId)
            .select("id").maybeSingle();
          if (cancelledEvent?.id) {
            await admin.from("calendar_event_projections").update({ status: "cancelled", last_synced_at: new Date().toISOString() })
              .eq("calendar_event_id", cancelledEvent.id).eq("connection_id", connectionId);
          }
        } else if (connectionId && externalId && typeof p.start_at === "string" && typeof p.end_at === "string") {
          const { error: calendarSaveError } = await admin.from("calendar_events").upsert({
            organization_id: body.organization_id,
            calendar_id: logicalCalendarId,
            event_type: "manual",
            connection_id: connectionId,
            external_event_id: externalId,
            external_calendar_id: typeof p.external_calendar_id === "string" ? p.external_calendar_id : null,
            title: typeof p.title === "string" ? p.title.slice(0, 500) : null,
            description: typeof p.description === "string" ? p.description.slice(0, 4000) : null,
            location: typeof p.location === "string" ? p.location.slice(0, 1000) : null,
            start_at: p.start_at,
            end_at: p.end_at,
            all_day: p.all_day === true,
            time_zone: typeof p.time_zone === "string" ? p.time_zone.slice(0, 120) : null,
            status: "confirmed",
            attendees: Array.isArray(p.attendees) ? p.attendees : [],
            meeting_url: typeof outputData.meeting_url === "string" ? outputData.meeting_url : null,
            case_id: execution.case_id || (isUuid(p.case_id) ? p.case_id : null),
            created_by_action_id: execution.action_id,
            raw: {},
            idempotency_key: `cal01-callback:${execution.action_id}:${externalId}`,
          }, { onConflict: "connection_id,external_event_id" });
          if (calendarSaveError) throw calendarSaveError;
        } else if (execution.input_data?.plan_id && ["schedule_meeting", "update_meeting"].includes(calAction?.action_type || "")) {
          throw new Error("CALENDAR_EVENT_DATA_MISSING");
        }
      } catch (calendarError) {
        console.error("calendar_events immediate upsert failed", calendarError);
        if (execution.input_data?.plan_id) {
          status = "failed";
          errorData = { code: "CALENDAR_EVENT_SAVE_FAILED", message: "El proveedor respondió, pero no se pudo guardar el evento en la plataforma." };
          const { error: executionError } = await admin.from("workflow_executions").update({ status, error_data: errorData }).eq("id", execution.id);
          if (executionError) throw executionError;
          const { error: actionError } = await admin.from("actions").update({ status, error_data: errorData }).eq("id", execution.action_id).eq("organization_id", body.organization_id);
          if (actionError) throw actionError;
        }
      }
    }

    if (body.workflow_code === "CAL01" && typeof body.projection_id === "string") {
      const projectionStatus = status === "success" ? "active" : status === "cancelled" ? "cancelled" : "failed";
      const projectionUpdate = {
        status: projectionStatus,
        ...(typeof outputData.external_event_id === "string" ? { external_event_id: outputData.external_event_id } : {}),
        ...(typeof outputData.external_calendar_id === "string" ? { external_calendar_id: outputData.external_calendar_id } : {}),
        last_synced_at: new Date().toISOString(),
        last_error: status === "success" ? null : errorData,
      };
      const { data: projection, error: projectionError } = await admin.from("calendar_event_projections")
        .update(projectionUpdate)
        .eq("id", body.projection_id)
        .eq("organization_id", body.organization_id)
        .select("calendar_event_id,connection_id,external_event_id,external_calendar_id")
        .maybeSingle();
      if (projectionError) throw projectionError;
      if (projection && status === "success" && projection.external_event_id) {
        await admin.from("calendar_events").update({
          connection_id: projection.connection_id,
          external_event_id: projection.external_event_id,
          external_calendar_id: projection.external_calendar_id,
          meeting_url: typeof outputData.meeting_url === "string" ? outputData.meeting_url : null,
        }).eq("id", projection.calendar_event_id).eq("organization_id", body.organization_id);
      }
    }

    let responseContent = typeof outputData.response === "string" ? outputData.response : null;
    const conversationId = execution.input_data?.conversation_id || execution.input_data?.input_data?.conversation_id || body.conversation_id || null;
    const requestId = execution.input_data?.request_id || execution.input_data?.input_data?.request_id || body.request_id || null;
    const inputData = executionInput;
    const inputPayload = nestedPayload;
    const requestPlanId = typeof execution.input_data?.plan_id === "string" ? execution.input_data.plan_id : typeof inputData.plan_id === "string" ? inputData.plan_id : null;
    const requestTaskId = typeof execution.input_data?.task_id === "string" ? execution.input_data.task_id : typeof inputData.task_id === "string" ? inputData.task_id : null;
    const inputContent = typeof (inputData.content || inputPayload.content) === "string" ? String(inputData.content || inputPayload.content) : null;
    const requestDecision = outputData.decision && typeof outputData.decision === "object" ? outputData.decision as Record<string, unknown> : null;
    if (requestId && body.workflow_code === "PE08") {
      const requestStatus = resolveAssistantRequestStatus(status, outputData);
      const { data: currentRequest, error: currentRequestError } = await admin.from("assistant_requests").select("status").eq("request_id", requestId).eq("organization_id", body.organization_id).maybeSingle();
      if (currentRequestError) throw currentRequestError;
      if (currentRequest?.status) assertRequestTransition(currentRequest.status as RequestStatus, requestStatus);
      await admin.from("assistant_requests").update({
        status: requestStatus,
        intent_kind: typeof outputData.intent_kind === "string" ? outputData.intent_kind : null,
        route: typeof outputData.route === "string" ? outputData.route : typeof requestDecision?.route === "string" ? requestDecision.route : null,
        plan_id: typeof outputData.plan_id === "string" ? outputData.plan_id : typeof outputData.orchestration_plan?.plan_id === "string" ? outputData.orchestration_plan.plan_id : null,
        error_data: errorData,
        completed_at: ["completed", "failed", "cancelled"].includes(requestStatus) ? new Date().toISOString() : null,
        updated_at: new Date().toISOString(),
      }).eq("request_id", requestId).eq("organization_id", body.organization_id);
    }
    if (body.workflow_code === "CREATOR01" && creationId && !responseContent) {
      const kind = outputData.kind === "spreadsheet" ? "hoja de cálculo" : "documento";
      responseContent = `Preparé tu ${kind}: ${typeof outputData.title === "string" ? outputData.title : "sin título"}.`;
    }
    if (body.workflow_code === "COMMAND01" && !responseContent) {
      const caseData = outputData.case && typeof outputData.case === "object" ? outputData.case as Record<string, unknown> : null;
      const linked = Array.isArray(outputData.linked) ? outputData.linked.length : Array.isArray(outputData.email_ids) ? outputData.email_ids.length : 0;
      if (caseData) responseContent = `Creé el caso ${caseData.case_number ? `#${caseData.case_number}` : ""} ${String(caseData.title || "")} y quedó disponible para continuar.`.trim();
      else if (linked) responseContent = `Enlacé ${linked} correo${linked === 1 ? "" : "s"} al caso.`;
      else if (outputData.dispatch && typeof outputData.dispatch === "object") responseContent = "Preparé la solicitud de borrador y la envié a PE03 para generar la respuesta.";
    }
    const creationRefs = normalizeAssistantCreationRefs(outputData.creation_refs, creationId ? { creation_id: creationId, creation_type: outputData.creation_type || outputData.kind || null } : null);
    const sourceChannel = execution.input_data?.source_channel === "whatsapp" || inputData.source_channel === "whatsapp" || inputData.channel === "whatsapp" || body.source_channel === "whatsapp"
      ? "whatsapp"
      : "dashboard";
    if (sourceChannel === "whatsapp" && conversationId && responseContent && creationRefs.length) {
      const appUrl = Deno.env.get("APP_URL") || Deno.env.get("FRONTEND_ORIGIN");
      const creationUrl = appUrl ? authenticatedCreationUrl(appUrl, conversationId, creationRefs[0].creation_id) : null;
      if (creationUrl && !responseContent.includes(creationUrl)) responseContent = `${responseContent}\n\nAbrir el documento en la plataforma: ${creationUrl}`;
    }
    if (body.workflow_code === "PE08" && conversationId) {
      const decision = outputData.decision && typeof outputData.decision === "object"
        ? outputData.decision as Record<string, unknown>
        : null;
      const route = decision?.route;
      await persistPendingIntent(admin, {
        organization_id: body.organization_id,
        conversation_id: conversationId,
        intent: route === "orchestrator" || route === "clarification"
          ? { ...decision, status: route === "clarification" ? "pending" : "ready", request_id: requestId }
          : null,
      });
    }
    if (conversationId && requestId) {
      const planAcknowledgement = outputData.turn_phase === "ack" || outputData.request_status === "executing";
      const planTaskExecution = isAssistantPlanId(execution.input_data?.plan_id)
        && typeof execution.input_data?.task_id === "string";
      const stillRunningPlan = planAcknowledgement || (planTaskExecution && status === "success");
      const progressStatus = typeof outputData.progress_status === "string"
        ? outputData.progress_status
        : status === "failed"
          ? "failed"
          : stillRunningPlan
            ? "workflow_running"
            : status === "success"
              ? "completed"
              : "workflow_running";
      await recordAssistantProgress(admin, {
        organization_id: body.organization_id,
        conversation_id: conversationId,
        request_id: requestId,
        workflow_execution_id: execution.id,
        source_channel: sourceChannel,
        status: progressStatus,
        label: typeof outputData.progress_label === "string"
          ? outputData.progress_label
          : stillRunningPlan ? "Ejecutando las tareas del plan..." : undefined,
        progress_order: typeof outputData.progress_order === "number" ? outputData.progress_order : stillRunningPlan ? 40 : 50,
        metadata: { workflow_code: body.workflow_code, output_data: outputData },
      });
    }
    const orchestrationTaskId = typeof execution.input_data?.task_id === "string" ? execution.input_data.task_id : null;
    const orchestrationPlanId = typeof execution.input_data?.plan_id === "string" ? execution.input_data.plan_id : null;
    const isAssistantPlan = isAssistantPlanId(orchestrationPlanId);
    if (orchestrationTaskId && orchestrationPlanId && execution.parent_workflow_execution_id && terminalStatuses.includes(status)) {
      const taskStatus: TaskStatus = status === "success" ? "completed" : status === "cancelled" ? "cancelled" : "failed";
      const { data: currentTask, error: currentTaskError } = await admin.from("assistant_orchestration_tasks").select("status").eq("organization_id", body.organization_id).eq("plan_id", orchestrationPlanId).eq("task_id", orchestrationTaskId).maybeSingle();
      if (currentTaskError) throw currentTaskError;
      if (currentTask?.status) assertTaskTransition(currentTask.status as TaskStatus, taskStatus);
      const { data: task, error: taskError } = await admin.from("assistant_orchestration_tasks")
        .update({ status: taskStatus, result_data: outputData, error_data: errorData, completed_at: terminalStatuses.includes(status) ? new Date().toISOString() : null, updated_at: new Date().toISOString() })
        .eq("organization_id", body.organization_id)
        .eq("plan_id", orchestrationPlanId)
        .eq("task_id", orchestrationTaskId)
        .select("id,depends_on,conversation_id,parent_workflow_execution_id,plan_record_id")
        .maybeSingle();
      if (taskError) throw taskError;
      if (task && isAssistantPlan) {
        // Assistant v5 plans advance through the shared dispatcher (domain tasks, confirmations, blocking).
        const { data: planRecord } = await admin.from("assistant_orchestration_plans").select("id,request_id,created_by,conversation_id,parent_workflow_execution_id,plan_json").eq("id", task.plan_record_id || "").eq("organization_id", body.organization_id).maybeSingle();
        if (planRecord) {
          const ctx: PlanContext = {
            organization_id: body.organization_id,
            user_id: execution.input_data?.user_id || planRecord.created_by || "",
            conversation_id: planRecord.conversation_id,
            case_id: execution.case_id,
            parent_workflow_execution_id: planRecord.parent_workflow_execution_id || execution.parent_workflow_execution_id,
            request_id: planRecord.request_id,
            source_channel: sourceChannel,
          };
          const advanced = await advancePlan(admin, ctx, orchestrationPlanId);
          const planTerminal = ["completed", "partial", "failed", "cancelled"].includes(advanced.outcome);
          if (planTerminal) {
            const aggregateKey = `orchestration-plan-complete:${execution.parent_workflow_execution_id}:${orchestrationPlanId}`;
            const { data: aggregateEvent } = await admin.from("workflow_events").select("id").eq("organization_id", body.organization_id).eq("idempotency_key", aggregateKey).maybeSingle();
            if (!aggregateEvent) {
              const { data: parent } = await admin.from("workflow_executions").select("id,workflow_code,input_data").eq("id", execution.parent_workflow_execution_id).maybeSingle();
              if (parent && ["PE08", "PE13"].includes(parent.workflow_code)) {
                const parentInput = parent.input_data?.input_data && typeof parent.input_data.input_data === "object" ? parent.input_data.input_data as Record<string, unknown> : {};
                const taskResults = advanced.tasks.map((row) => publicTaskView(row));
                await admin.from("workflow_events").insert({ organization_id: body.organization_id, workflow_execution_id: execution.parent_workflow_execution_id, event_type: "orchestration.plan_completed", event_data: { plan_id: orchestrationPlanId }, idempotency_key: aggregateKey });
                await triggerWorkflow({ organization_id: body.organization_id, user_id: parent.input_data?.user_id || null, case_id: execution.case_id, conversation_id: parent.input_data?.conversation_id || null, workflow_code: parent.workflow_code, request_id: parent.input_data?.request_id || crypto.randomUUID(), correlation_id: parent.input_data?.correlation_id || parent.input_data?.conversation_id || parent.id, idempotency_key: `${aggregateKey}:${String(parent.workflow_code).toLowerCase()}`, workflow_execution_id: parent.id, action_type: "orchestration_result", input_data: { ...parentInput, source_channel: sourceChannel, turn_kind: "orchestration_result", content: typeof parentInput.content === "string" ? parentInput.content : "", orchestration_result: { plan_id: orchestrationPlanId, status: advanced.outcome, task_results: taskResults }, analysis_ids: [], analysis_files: [] } }, { path: assistantResultPath(parent.workflow_code, sourceChannel) });
              }
            }
          }
        }
      } else if (task && taskStatus === "completed") {
        const { data: waitingTasks, error: waitingError } = await admin.from("assistant_orchestration_tasks")
          .select("id,task_id,plan_id,workflow_code,action_type,input_data,depends_on,status,tool_call_id,conversation_id")
          .eq("organization_id", body.organization_id)
          .eq("parent_workflow_execution_id", execution.parent_workflow_execution_id)
          .eq("status", "planned");
        if (waitingError) throw waitingError;
        for (const waitingTask of waitingTasks || []) {
          const dependencies = Array.isArray(waitingTask.depends_on) ? waitingTask.depends_on as string[] : [];
          if (!dependencies.includes(orchestrationTaskId)) continue;
          const { data: dependencyRows, error: dependencyError } = await admin.from("assistant_orchestration_tasks")
            .select("task_id,status,result_data")
            .eq("organization_id", body.organization_id)
            .eq("plan_id", orchestrationPlanId)
            .in("task_id", dependencies);
          if (dependencyError) throw dependencyError;
          if (!dependencyRows?.every((dependency: { status?: string }) => dependency.status === "completed")) continue;
          const dependencyContext = (dependencyRows || []).reduce((context: Record<string, unknown>, dependency: { result_data?: unknown }) => {
            const result = dependency.result_data && typeof dependency.result_data === "object" && !Array.isArray(dependency.result_data) ? dependency.result_data as Record<string, unknown> : {};
            const caseData = result.case && typeof result.case === "object" && !Array.isArray(result.case) ? result.case as Record<string, unknown> : {};
            const emails = Array.isArray(result.emails) ? result.emails : [];
            return {
              ...context,
              ...result,
              ...(caseData.id ? { case_id: caseData.id } : {}),
              ...(emails.length ? { email_ids: emails.map((email) => email && typeof email === "object" && "id" in email ? (email as { id: string }).id : null).filter((id): id is string => typeof id === "string") } : {}),
            };
          }, {});
          const resolvedCaseId = typeof waitingTask.input_data?.case_id === "string" ? waitingTask.input_data.case_id : typeof dependencyContext.case_id === "string" ? dependencyContext.case_id : execution.case_id || null;
          const resolvedEmailIds = Array.isArray(waitingTask.input_data?.email_ids) ? waitingTask.input_data.email_ids : Array.isArray(dependencyContext.email_ids) ? dependencyContext.email_ids : [];
          const childPayload = {
            event_type: "orchestrated_command",
            workflow_code: waitingTask.workflow_code,
            request_id: crypto.randomUUID(),
            correlation_id: execution.input_data?.conversation_id || execution.parent_workflow_execution_id,
            idempotency_key: `orchestration:${execution.parent_workflow_execution_id}:${waitingTask.plan_id}:${waitingTask.task_id}:${waitingTask.workflow_code}`,
            organization_id: body.organization_id,
            user_id: execution.input_data?.user_id || null,
            case_id: resolvedCaseId,
            conversation_id: waitingTask.conversation_id,
            parent_workflow_execution_id: execution.parent_workflow_execution_id,
            orchestration_id: execution.orchestration_id || execution.parent_workflow_execution_id,
            plan_id: waitingTask.plan_id,
            task_id: waitingTask.task_id,
            tool_call_id: waitingTask.tool_call_id || null,
            source_channel: execution.input_data?.source_channel || execution.input_data?.input_data?.source_channel || sourceChannel || "dashboard",
            input_data: { ...(execution.input_data?.input_data || {}), ...dependencyContext, ...(waitingTask.input_data || {}), case_id: resolvedCaseId, email_ids: resolvedEmailIds, plan_id: waitingTask.plan_id, task_id: waitingTask.task_id, orchestration: { parent_workflow_execution_id: execution.parent_workflow_execution_id, plan_id: waitingTask.plan_id, task_id: waitingTask.task_id, depends_on: dependencies, dependency_context: dependencyContext } },
          };
          const childExecutionId = await createExecution(admin, childPayload);
          await admin.from("assistant_orchestration_tasks").update({ status: "running", started_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", waitingTask.id);
          await triggerWorkflow({ ...childPayload, workflow_execution_id: childExecutionId, action_type: waitingTask.action_type || "orchestrated_command" });
        }
        const { data: planTasks, error: planTasksError } = await admin.from("assistant_orchestration_tasks")
          .select("task_id,status,workflow_code,result_data,error_data")
          .eq("organization_id", body.organization_id)
          .eq("parent_workflow_execution_id", execution.parent_workflow_execution_id)
          .eq("plan_id", orchestrationPlanId);
        if (planTasksError) throw planTasksError;
        const planComplete = Boolean(planTasks?.length) && planTasks.every((planTask: { status: string }) => ["completed", "failed", "cancelled", "blocked"].includes(planTask.status));
        const planResultStatus = planTasks?.some((planTask: { status: string }) => ["failed", "cancelled", "blocked"].includes(planTask.status)) ? "partial" : "completed";
        if (planComplete) {
          const { data: planRecord } = task?.plan_record_id
            ? await admin.from("assistant_orchestration_plans").select("id,status").eq("id", task.plan_record_id).eq("organization_id", body.organization_id).maybeSingle()
            : { data: null };
          if (planRecord) {
            assertPlanTransition(planRecord.status as PlanStatus, planResultStatus as PlanStatus);
            await admin.from("assistant_orchestration_plans").update({ status: planResultStatus, result_summary: { plan_id: orchestrationPlanId, task_results: planTasks }, completed_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", planRecord.id).eq("organization_id", body.organization_id);
          }
        }
        if (planComplete) {
          const aggregateKey = `orchestration-plan-complete:${execution.parent_workflow_execution_id}:${orchestrationPlanId}`;
          const { data: aggregateEvent } = await admin.from("workflow_events").select("id").eq("organization_id", body.organization_id).eq("idempotency_key", aggregateKey).maybeSingle();
          if (!aggregateEvent) {
            const { data: parent } = await admin.from("workflow_executions").select("id,workflow_code,input_data").eq("id", execution.parent_workflow_execution_id).maybeSingle();
            if (parent && ["PE08", "PE13"].includes(parent.workflow_code)) {
              const parentInput = parent.input_data?.input_data && typeof parent.input_data.input_data === "object" ? parent.input_data.input_data as Record<string, unknown> : {};
              await admin.from("workflow_events").insert({ organization_id: body.organization_id, workflow_execution_id: execution.parent_workflow_execution_id, event_type: "orchestration.plan_completed", event_data: { plan_id: orchestrationPlanId }, idempotency_key: aggregateKey });
              await triggerWorkflow({ organization_id: body.organization_id, user_id: parent.input_data?.user_id || null, case_id: execution.case_id, conversation_id: parent.input_data?.conversation_id || null, workflow_code: parent.workflow_code, request_id: parent.input_data?.request_id || crypto.randomUUID(), correlation_id: parent.input_data?.correlation_id || parent.input_data?.conversation_id || parent.id, idempotency_key: `${aggregateKey}:${String(parent.workflow_code).toLowerCase()}`, workflow_execution_id: parent.id, action_type: "orchestration_result", input_data: { ...parentInput, source_channel: sourceChannel, turn_kind: "orchestration_result", content: typeof parentInput.content === "string" ? parentInput.content : "", orchestration_result: { plan_id: orchestrationPlanId, status: planTasks?.some((planTask: { status: string }) => planTask.status !== "completed") ? "partial" : "completed", task_results: planTasks }, analysis_ids: [], analysis_files: [] } }, { path: assistantResultPath(parent.workflow_code, sourceChannel) });
            }
          }
        }
      }
    }
    if (["success", "failed"].includes(status) && execution.parent_workflow_execution_id && !orchestrationTaskId) {
      const resumeKey = `orchestration-resume:${execution.id}`;
      const { data: resumed } = await admin.from("workflow_events")
        .select("id")
        .eq("organization_id", body.organization_id)
        .eq("idempotency_key", resumeKey)
        .maybeSingle();
      if (!resumed) {
        const { data: parent } = await admin.from("workflow_executions")
          .select("id,workflow_code,input_data")
          .eq("id", execution.parent_workflow_execution_id)
          .maybeSingle();
        if (parent && ["PE08", "PE13"].includes(parent.workflow_code)) {
          const parentInput = parent.input_data?.input_data && typeof parent.input_data.input_data === "object"
            ? parent.input_data.input_data as Record<string, unknown>
            : {};
          const originalContent = typeof parentInput.content === "string" ? parentInput.content : "";
          await triggerWorkflow({
            organization_id: body.organization_id,
            user_id: parent.input_data?.user_id || null,
            case_id: execution.case_id,
            conversation_id: parent.input_data?.conversation_id || null,
            workflow_code: parent.workflow_code,
            request_id: parent.input_data?.request_id || crypto.randomUUID(),
            correlation_id: parent.input_data?.correlation_id || parent.input_data?.conversation_id || parent.id,
            idempotency_key: `${parent.input_data?.idempotency_key || parent.id}:orchestration-result:${execution.id}`,
            workflow_execution_id: parent.id,
            action_type: "orchestration_result",
            input_data: {
              ...parentInput,
              source_channel: sourceChannel,
              turn_kind: "orchestration_result",
              content: originalContent,
              orchestration_result: { success: status === "success", status, ...outputData, error_data: errorData },
              orchestration_workflow_code: body.workflow_code,
              analysis_ids: [],
              analysis_files: [],
            },
          }, { path: assistantResultPath(parent.workflow_code, sourceChannel) });
          await admin.from("workflow_events").insert({
            organization_id: body.organization_id,
            workflow_execution_id: execution.id,
            case_id: execution.case_id,
            event_type: "orchestration.parent_resumed",
            event_data: { parent_workflow_execution_id: parent.id, workflow_code: body.workflow_code },
            idempotency_key: resumeKey,
          });
        }
      }
    }
    // Orchestrated children of an assistant plan never post to the conversation: PE08 narrates once at plan completion.
    const isConversationResponse = (["PE08", "PE13", "CREATOR01"].includes(body.workflow_code) || outputData.final_for_conversation === true)
      && !(orchestrationTaskId && isAssistantPlan);
    if (status === "failed" && isConversationResponse && conversationId && inputContent && requestId) {
      const failureCode = typeof errorData.code === "string" ? errorData.code : "WORKFLOW_FAILED";
      const failureMessage = typeof errorData.message === "string" ? errorData.message : "El flujo no pudo completar la solicitud.";
      const assistantError = `No se pudo completar la solicitud.\n\nFlujo: ${body.workflow_code}\nError: ${failureCode}\nDetalle: ${failureMessage}`;
      const { data: existingFailure } = await admin.from("messages")
        .select("id,sender_type")
        .eq("conversation_id", conversationId)
        .eq("request_id", requestId)
        .limit(10);
      const hasFailureAi = existingFailure?.some((message: { sender_type?: string }) => message.sender_type === "ai");
      const hasFailureHuman = existingFailure?.some((message: { sender_type?: string }) => message.sender_type === "human");
      if (!hasFailureAi) {
        const failureRows: Record<string, unknown>[] = hasFailureHuman ? [] : [{
          conversation_id: conversationId,
          request_id: requestId,
          user_id: execution.input_data?.user_id || null,
          sender_type: "human",
          role: "user",
          channel: sourceChannel,
          content: inputContent,
          content_json: { version: 1, status: "failed", request_id: requestId, content: inputContent },
          metadata: { source: sourceChannel, workflow_code: body.workflow_code, workflow_execution_id: execution.id, request_id: requestId },
        }];
        failureRows.push({
          conversation_id: conversationId,
          request_id: requestId,
          sender_type: "ai",
          role: "assistant",
          channel: sourceChannel,
          content: assistantError,
          content_json: { version: 1, status: "failed", request_id: requestId, response: assistantError, error_data: errorData },
          metadata: { source: "n8n", workflow_code: body.workflow_code, workflow_execution_id: execution.id, request_id: requestId, status: "failed" },
        });
        const { error: failureMessageError } = await admin.from("messages").insert(failureRows);
        if (failureMessageError) throw failureMessageError;
      }
    }
    let persistedContext: { id: string; version: number } | null = null;
    if (status === "success" && isConversationResponse && conversationId && inputContent && responseContent) {
      const messageMetadata: Record<string, unknown> = {
        workflow_code: body.workflow_code,
        workflow_execution_id: execution.id,
        n8n_execution_id: body.n8n_execution_id || null,
        request_id: requestId,
        source_channel: sourceChannel,
        external_message_id: inputData.external_message_id || null,
        ...(sourceChannel === "whatsapp" ? {
          whatsapp_delivery_pending: ["template", "interactive"].includes(String(outputData.whatsapp_delivery)),
          whatsapp_delivery_status: outputData.whatsapp_delivery === "template" ? "template_required" : outputData.whatsapp_delivery === "interactive" ? "quick_reply_required" : outputData.whatsapp_delivery === "session" ? "delivered_in_session" : "not_sent",
        } : {}),
      };
      const { data: existingMessages, error: existingMessagesError } = await admin
        .from("messages")
        .select("id,sender_type,context_id,metadata,content_json")
        .eq("conversation_id", conversationId)
        .eq("request_id", requestId)
        .limit(10);
      if (existingMessagesError) throw existingMessagesError;
      const existingHumanMessage = existingMessages?.find((message: { sender_type?: string }) => message.sender_type === "human");
      const turnPhase = turnPhaseOf(outputData);
      const acknowledgement = acknowledgementToReplace(existingMessages || [], turnPhase);
      const canInsertAiMessage = shouldInsertAiMessage(existingMessages || [], turnPhase);
      if (canInsertAiMessage || Boolean(acknowledgement)) {
        const { data: currentContext, error: currentContextError } = await admin
          .from("context")
          .select("id,version,content_json")
          .eq("conversation_id", conversationId)
          .maybeSingle();
        if (currentContextError) throw currentContextError;

        const contextRefs = normalizeContextRefs(outputData.context_refs || outputData.source_refs);
        const coverage = outputData.coverage && typeof outputData.coverage === "object"
          ? summarizeCallbackOutput(outputData.coverage as Record<string, unknown>)
          : null;
        const snapshot = mergeContextSnapshot(currentContext, {
          conversation_id: conversationId,
          case_id: execution.case_id || null,
          request_id: requestId,
          source_channel: sourceChannel,
          coverage,
          source_refs: contextRefs,
          latest_exchange: {
            request_id: requestId,
            workflow_execution_id: execution.id,
            channel: sourceChannel,
            input_length: inputContent.length,
            response_length: responseContent.length,
          },
        });
        const contextPayload = {
          conversation_id: conversationId,
          organization_id: body.organization_id,
          case_id: execution.case_id || null,
          context_type: execution.case_id ? "case" : "assistant",
          content_json: snapshot.content_json,
          version: snapshot.version,
        };
        const { data: savedContext, error: contextError } = await admin
          .from("context")
          .upsert(currentContext?.id ? { id: currentContext.id, ...contextPayload } as typeof contextPayload : contextPayload, { onConflict: "conversation_id" })
          .select("id,version")
          .single();
        if (contextError) throw contextError;
        persistedContext = savedContext;

        const hydratedDraft = await hydrateAssistantDraft(admin, body.organization_id, outputData);
        if (hydratedDraft) outputData.draft = hydratedDraft;
        const syntheticConversationInput = body.workflow_code === "CREATOR01"
          || Boolean(inputData.orchestration_result || inputData.orchestration_workflow_code);
        const shouldInsertHumanMessage = !syntheticConversationInput && !existingHumanMessage;
        const messageRows: Record<string, unknown>[] = shouldInsertHumanMessage ? [{
          conversation_id: conversationId,
          request_id: requestId,
          request_plan_id: requestPlanId,
          request_task_id: requestTaskId,
          workflow_execution_id: execution.id,
          context_id: savedContext.id,
          user_id: execution.input_data?.user_id || null,
          sender_type: "human",
          role: "user",
          channel: sourceChannel,
          content: inputContent,
          content_json: { version: 1, status: "completed", request_id: requestId, content: inputContent },
          metadata: { source: sourceChannel, ...messageMetadata, document_attachments: Array.isArray(inputData.analysis_files) ? inputData.analysis_files : (Array.isArray(inputData.analysis_ids) ? inputData.analysis_ids.map((id: string) => ({ id, name: id })) : []) },
        }] : [];
        messageRows.push({
          conversation_id: conversationId,
          request_id: requestId,
          request_plan_id: requestPlanId,
          request_task_id: requestTaskId,
          workflow_execution_id: execution.id,
          context_id: savedContext.id,
          sender_type: "ai",
          role: "assistant",
          channel: sourceChannel,
          content: responseContent,
          content_json: {
            ...buildAssistantContentJson(outputData, {
              contextId: savedContext.id,
              contextVersion: savedContext.version,
              creationRefs,
              requestId,
              response: responseContent,
            }),
            status: "completed",
          },
          metadata: { source: "n8n", context_id: savedContext.id, context_version: savedContext.version, creation_refs: creationRefs, turn_phase: turnPhase, ...messageMetadata },
        });
        const aiMessage = messageRows.find((message) => message.sender_type === "ai");
        let persistedMessages: Array<{ id: string; sender_type: string }> = [];
        if (acknowledgement?.id && aiMessage) {
          const humanRows = messageRows.filter((message) => message.sender_type === "human");
          if (humanRows.length) {
            const { data: insertedHumanMessages, error: humanMessageError } = await admin.from("messages").insert(humanRows).select("id,sender_type");
            if (humanMessageError) throw humanMessageError;
            persistedMessages.push(...(insertedHumanMessages || []));
          }
          const { data: updatedAiMessage, error: updateAckError } = await admin.from("messages").update(aiMessage)
            .eq("id", acknowledgement.id).eq("conversation_id", conversationId).select("id,sender_type").maybeSingle();
          if (updateAckError) throw updateAckError;
          if (updatedAiMessage) persistedMessages.push(updatedAiMessage);
        } else {
          const { data: insertedMessages, error: messageError } = await admin.from("messages").insert(messageRows).select("id,sender_type");
          if (messageError) {
            if (messageError.code !== "23505" || !messageError.message?.includes("messages_conversation_request_sender_idx") || !requestId) throw messageError;
            const { data: concurrentMessages, error: concurrentError } = await admin.from("messages")
              .select("id,sender_type,metadata,content_json").eq("conversation_id", conversationId).eq("request_id", requestId);
            if (concurrentError) throw concurrentError;
            if (messageRows.some((row) => row.sender_type === "human") &&
              !(concurrentMessages || []).some((message: { sender_type?: string }) => message.sender_type === "human")) throw messageError;
            const concurrentAck = acknowledgementToReplace(concurrentMessages || [], turnPhase);
            if (concurrentAck?.id && aiMessage) {
              const { data: updated, error: updateError } = await admin.from("messages").update(aiMessage)
                .eq("id", concurrentAck.id).eq("conversation_id", conversationId)
                .contains("metadata", { turn_phase: "ack" }).select("id,sender_type").maybeSingle();
              if (updateError) throw updateError;
              if (updated) persistedMessages.push(updated);
            } else if (!(concurrentMessages || []).some((message: { sender_type?: string }) => message.sender_type === "ai")) {
              throw messageError;
            }
          } else {
            persistedMessages = insertedMessages || [];
          }
        }
        const responseMessageId = persistedMessages.find((message) => message.sender_type === "ai")?.id;
        const sourceMessageId = persistedMessages.find((message) => message.sender_type === "human")?.id || existingHumanMessage?.id || null;
        if (sourceChannel === "whatsapp" && responseMessageId && ["template", "interactive"].includes(String(outputData.whatsapp_delivery))) {
          const deliveryMode = outputData.whatsapp_delivery === "interactive" ? "interactive" : "template";
          const templateMessageSid = await sendWhatsAppTemplate(admin, {
            organizationId: body.organization_id,
            userId: String(execution.input_data?.user_id || inputData.user_id || ""),
            accountSid: typeof inputData.twilio_account_sid === "string" ? inputData.twilio_account_sid : null,
            conversationId,
            creationId: creationRefs[0]?.creation_id || null,
            response: responseContent,
            mode: deliveryMode,
          });
          await updateWhatsAppDeliveryMetadata(admin, responseMessageId, {
            pending: !templateMessageSid,
            status: templateMessageSid ? deliveryMode === "interactive" ? "quick_reply_sent" : "template_sent" : deliveryMode === "interactive" ? "quick_reply_not_delivered" : "template_not_delivered",
            messageSid: templateMessageSid,
          });
          if (templateMessageSid) await clearPendingWhatsAppDelivery(admin, conversationId, responseMessageId);
        } else if (sourceChannel === "whatsapp" && responseMessageId && outputData.whatsapp_delivery === "session") {
          await updateWhatsAppDeliveryMetadata(admin, responseMessageId, { pending: false, status: "delivered_in_session" });
          await clearPendingWhatsAppDelivery(admin, conversationId, responseMessageId);
        }
        if (requestId && responseMessageId) {
          await admin.from("assistant_requests").update({ source_message_id: sourceMessageId, response_message_id: responseMessageId || null, completed_at: responseMessageId ? new Date().toISOString() : null, updated_at: new Date().toISOString() }).eq("request_id", requestId).eq("organization_id", body.organization_id);
        }
        const { error: conversationStatusError } = await admin
          .from("conversations")
          .update({ status: "active", paused_at: null })
          .eq("id", conversationId)
          .eq("organization_id", body.organization_id)
          .neq("status", "closed");
        if (conversationStatusError) throw conversationStatusError;
      } else {
        const existingContextId = existingMessages[0]?.context_id;
        if (existingContextId) {
          const { data: existingContext, error: existingContextError } = await admin
            .from("context")
            .select("id,version")
            .eq("id", existingContextId)
            .maybeSingle();
          if (existingContextError) throw existingContextError;
          if (existingContext) persistedContext = existingContext;
        }
      }
    }

    let dispatched: { command_id: string; target_workflow_code: string; workflow_execution_id: string } | null = null;
    if (status === "success" && body.workflow_code === "PE02") {
      const decisionInfo = (outputData.decision && typeof outputData.decision === "object" ? outputData.decision : outputData) as Record<string, unknown>;
      const decisionId = typeof decisionInfo.decision_id === "string" ? decisionInfo.decision_id : execution.decision_id;
      const authorized = decisionInfo.authorized === true;
      const requiresApproval = decisionInfo.requires_approval === true;
      if (execution.case_id) {
        const { data: existingEvaluations, error: existingEvaluationError } = await admin
          .from("evaluations")
          .select("id")
          .eq("organization_id", body.organization_id)
          .eq("case_id", execution.case_id)
          .contains("input_data", { workflow_execution_id: execution.id })
          .limit(1);
        if (existingEvaluationError) throw existingEvaluationError;
        if (!existingEvaluations?.length) {
          const priorityValue = typeof decisionInfo.priority === "string" && ["low", "normal", "high", "urgent", "critical"].includes(decisionInfo.priority)
            ? decisionInfo.priority
            : null;
          const confidenceValue = typeof decisionInfo.confidence === "number" && decisionInfo.confidence >= 0 && decisionInfo.confidence <= 1
            ? decisionInfo.confidence
            : null;
          const { error: evaluationError } = await admin.from("evaluations").insert({
            organization_id: body.organization_id,
            case_id: execution.case_id,
            email_id: typeof decisionInfo.email_id === "string" ? decisionInfo.email_id : null,
            model: typeof decisionInfo.model === "string" ? decisionInfo.model : typeof outputData.model === "string" ? outputData.model : null,
            evaluation_type: "case_analysis",
            decision: typeof decisionInfo.outcome === "string"
              ? decisionInfo.outcome
              : requiresApproval ? "REQUIRE_APPROVAL" : authorized ? "AUTO_ELIGIBLE" : "DENIED",
            confidence: confidenceValue,
            priority: priorityValue,
            requires_human: requiresApproval || decisionInfo.requires_human === true,
            requires_approval: requiresApproval,
            reasoning: typeof decisionInfo.reasoning === "string"
              ? decisionInfo.reasoning
              : typeof decisionInfo.reason === "string" ? decisionInfo.reason : null,
            input_data: { workflow_execution_id: execution.id, action_id: execution.action_id, input: executionInput },
            output_data: outputData,
          });
          if (evaluationError) throw evaluationError;
        }
        if (requiresApproval) {
          let existingApprovalQuery = admin
            .from("approvals")
            .select("id")
            .eq("organization_id", body.organization_id)
            .eq("case_id", execution.case_id)
            .eq("status", "pending");
          existingApprovalQuery = execution.action_id
            ? existingApprovalQuery.eq("action_id", execution.action_id)
            : existingApprovalQuery.is("action_id", null);
          const { data: existingApprovals, error: existingApprovalError } = await existingApprovalQuery.limit(1);
          if (existingApprovalError) throw existingApprovalError;
          if (!existingApprovals?.length) {
            const decisionPayload = decisionInfo.payload && typeof decisionInfo.payload === "object"
              ? decisionInfo.payload as Record<string, unknown>
              : {};
            const analysisDraft = typeof decisionInfo.draft === "string"
              ? decisionInfo.draft
              : typeof decisionPayload.draft === "string"
                ? decisionPayload.draft
                : typeof decisionInfo.summary === "string"
                  ? decisionInfo.summary
                  : typeof decisionInfo.reasoning === "string" ? decisionInfo.reasoning : null;
            const { error: approvalError } = await admin.from("approvals").insert({
              organization_id: body.organization_id,
              case_id: execution.case_id,
              action_id: execution.action_id,
              status: "pending",
              decision: { ...decisionInfo, workflow_execution_id: execution.id, ...(analysisDraft ? { draft: analysisDraft } : {}) },
              comment: typeof decisionInfo.reason === "string"
                ? decisionInfo.reason
                : "El análisis del caso requiere validación humana.",
            });
            if (approvalError) throw approvalError;
          }
        }
        const extracted = decisionInfo.extracted && typeof decisionInfo.extracted === "object" && !Array.isArray(decisionInfo.extracted)
          ? decisionInfo.extracted as Record<string, unknown>
          : null;
        const hasExtraction = extracted && (
          typeof extracted.amount === "number" || typeof extracted.deadline === "string"
          || typeof extracted.client_name === "string" || typeof extracted.client_email === "string"
          || typeof extracted.client_company === "string"
        );
        if (hasExtraction) {
          const { data: caseRow, error: caseReadError } = await admin
            .from("cases")
            .select("id, contact_id, metadata")
            .eq("id", execution.case_id)
            .maybeSingle();
          if (caseReadError) throw caseReadError;
          if (caseRow) {
            const metadata = caseRow.metadata && typeof caseRow.metadata === "object" && !Array.isArray(caseRow.metadata)
              ? { ...(caseRow.metadata as Record<string, unknown>) }
              : {};
            if ((metadata.amount === undefined || metadata.amount === null)
              && typeof extracted.amount === "number" && isFinite(extracted.amount) && extracted.amount >= 0) {
              metadata.amount = extracted.amount;
            }
            if ((metadata.currency === undefined || metadata.currency === null)
              && typeof extracted.currency === "string" && extracted.currency.trim()) {
              metadata.currency = extracted.currency.trim().slice(0, 8);
            }
            if ((metadata.deadline === undefined || metadata.deadline === null)
              && typeof extracted.deadline === "string" && /^\d{4}-\d{2}-\d{2}/.test(extracted.deadline)) {
              metadata.deadline = extracted.deadline.slice(0, 10);
            }
            metadata.detected = { ...extracted, detected_at: new Date().toISOString(), workflow_execution_id: execution.id };
            const updates: Record<string, unknown> = { metadata };
            const clientEmail = typeof extracted.client_email === "string" ? extracted.client_email.trim() : "";
            const automatedSender = /noreply|no-reply|mailer-daemon|postmaster|notification|account-security|do-not-reply/i.test(clientEmail);
            if (!caseRow.contact_id && clientEmail && !automatedSender) {
              const { data: contactMatches, error: contactError } = await admin
                .from("contacts")
                .select("id")
                .eq("organization_id", body.organization_id)
                .eq("email", clientEmail)
                .limit(2);
              if (contactError) throw contactError;
              if (contactMatches?.length === 1) {
                updates.contact_id = contactMatches[0].id;
              } else if (!contactMatches?.length) {
                const clientName = typeof extracted.client_name === "string" && extracted.client_name.trim()
                  ? extracted.client_name.trim().slice(0, 200)
                  : clientEmail;
                const clientCompany = typeof extracted.client_company === "string" && extracted.client_company.trim()
                  ? extracted.client_company.trim().slice(0, 200)
                  : null;
                const { data: newContact, error: newContactError } = await admin
                  .from("contacts")
                  .insert({
                    organization_id: body.organization_id,
                    name: clientName,
                    email: clientEmail,
                    company: clientCompany,
                    metadata: { created_by: "pe02_extraction", workflow_execution_id: execution.id },
                  })
                  .select("id")
                  .single();
                if (newContactError) throw newContactError;
                if (newContact?.id) updates.contact_id = newContact.id;
              }
            }
            const { error: caseUpdateError } = await admin.from("cases").update(updates).eq("id", execution.case_id);
            if (caseUpdateError) throw caseUpdateError;
          }
        }
      }
      const targetWorkflowCode = typeof decisionInfo.target_workflow_code === "string"
        ? decisionInfo.target_workflow_code
        : (execution.input_data?.input_data?.target_workflow_code as string | undefined) || null;
      if (authorized && !requiresApproval && targetWorkflowCode && decisionId) {
        try {
          const commandType = typeof decisionInfo.action === "string" ? decisionInfo.action : body.workflow_code;
          const commandPayload = (decisionInfo.payload && typeof decisionInfo.payload === "object"
            ? decisionInfo.payload
            : execution.input_data?.input_data?.payload || {}) as Record<string, unknown>;
          const commandId = await createCommand(admin, {
            organization_id: body.organization_id,
            action_id: execution.action_id,
            decision_id: decisionId,
            workflow_code: targetWorkflowCode,
            command_type: commandType,
            payload: commandPayload,
            idempotency_key: `${resultKey}:command`,
          });
          const targetRequestId = crypto.randomUUID();
          const targetCorrelationId = execution.input_data?.correlation_id || execution.id;
          const dispatchInput = targetWorkflowCode === "COMMAND01"
            ? { ...commandPayload, confirmed: true }
            : { command_type: commandType, payload: commandPayload };
          const targetExecutionId = await createExecution(admin, {
            event_type: "command_dispatch",
            workflow_code: targetWorkflowCode,
            request_id: targetRequestId,
            correlation_id: targetCorrelationId,
            idempotency_key: `${resultKey}:${targetWorkflowCode}`,
            organization_id: body.organization_id,
            case_id: execution.case_id,
            conversation_id: execution.input_data?.conversation_id || null,
            source_message_id: execution.input_data?.source_message_id || null,
            action_id: execution.action_id,
            decision_id: decisionId,
            command_id: commandId,
            input_data: dispatchInput,
          });
          await triggerWorkflow({
            organization_id: body.organization_id,
            case_id: execution.case_id,
            action_id: execution.action_id || undefined,
            decision_id: decisionId,
            command_id: commandId,
            action_type: commandType,
            workflow_code: targetWorkflowCode,
            request_id: targetRequestId,
            correlation_id: targetCorrelationId,
            workflow_execution_id: targetExecutionId,
            input_data: dispatchInput,
          });
          await admin.from("commands").update({ status: "dispatched" }).eq("id", commandId);
          dispatched = { command_id: commandId, target_workflow_code: targetWorkflowCode, workflow_execution_id: targetExecutionId };
        } catch (dispatchError) {
          await admin.from("workflow_events").insert({
            organization_id: body.organization_id,
            workflow_execution_id: execution.id,
            case_id: execution.case_id,
            event_type: "pe02.command.dispatch_failed",
            event_data: { error: dispatchError instanceof Error ? dispatchError.message : "DISPATCH_FAILED" },
            idempotency_key: `${resultKey}:dispatch_failed`,
          });
        }
      }
    }

    const eventOutputData = body.workflow_code === "PE08"
      ? summarizeCallbackOutput(outputData)
      : outputData;
    const { error: eventError } = await admin.from("workflow_events").insert({
      organization_id: body.organization_id,
      workflow_execution_id: execution.id,
      case_id: execution.case_id,
      event_type: `n8n.${body.workflow_code}.${status}`,
      event_data: {
        ...(body.workflow_code === "PE08"
          ? { ...contractResult, errors: status === "failed" ? [summarizeCallbackOutput(errorData)] : [] }
          : contractResult),
        output_data: eventOutputData,
        error_data: body.workflow_code === "PE08" ? summarizeCallbackOutput(errorData) : errorData,
        n8n_execution_id: body.n8n_execution_id || null,
        ...(persistedContext ? { context_id: persistedContext.id, context_version: persistedContext.version } : {}),
      },
      idempotency_key: resultKey,
    });
    if (eventError) throw eventError;

    return Response.json({
      success: true,
      workflow_execution_id: execution.id,
      result: contractResult,
      context: persistedContext,
      dispatched,
    }, { headers: cors(req) });
  } catch (error) {
    const errorDetails = error instanceof Error
      ? { name: error.name, message: error.message, stack: error.stack }
      : error;
    const detail = error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : JSON.stringify(errorDetails);
    console.error("workflow callback failed", errorDetails);
    return Response.json(
      {
        error: "No se pudo procesar el callback de n8n",
        detail: detail || "UNKNOWN_CALLBACK_ERROR",
      },
      { status: 500, headers: cors(req) },
    );
  }
});
