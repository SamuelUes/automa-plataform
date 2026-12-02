declare const Deno: { serve(handler: (request: Request) => Response | Promise<Response>): void };

import { cors } from "../_shared/cors.ts";
import { getAuthedClient, getActiveMembership } from "../_shared/auth.ts";
import { adminClient, conversationContextUrl, createExecution, invokeN8n, isUuid, startConversationActivity, verifyOrganization } from "../_shared/integration.ts";
import { parseAssistantFormSubmission } from "../_shared/assistant-contracts.ts";

function conversationTitle(content: string) {
  const normalized = content.replace(/\s+/g, " ").trim();
  return normalized.length > 56 ? `${normalized.slice(0, 53).trimEnd()}...` : normalized;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });

  try {
    const { client, user } = await getAuthedClient(req);
    const body = await req.json();
    const submittedContent = typeof body.content === "string" ? body.content.trim() : "";
    const formSubmission = parseAssistantFormSubmission(submittedContent);
    const decision = formSubmission?.decision;
    if (!isUuid(body.case_id) || !submittedContent || submittedContent.length > 2000
      || formSubmission && !["confirm", "reject"].includes(String(decision))) {
      return Response.json({ error: "case_id y un mensaje o decisión válida son obligatorios" }, { status: 422, headers: cors(req) });
    }
    if (formSubmission && (!["confirm", "reject"].includes(String(decision))
      || typeof formSubmission.input_data.plan_id !== "string"
      || !/^assistant:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(formSubmission.input_data.plan_id)
      || typeof formSubmission.input_data.task_id !== "string"
      || typeof formSubmission.input_data.confirmation_challenge !== "string"
      || !isUuid(formSubmission.input_data.source_message_id))) {
      return Response.json({ error: "La confirmación no es válida" }, { status: 422, headers: cors(req) });
    }
    const content = formSubmission
      ? decision === "confirm" ? "Confirmo la acción." : "Rechazo la acción."
      : submittedContent;

    let membership;
    try {
      membership = await getActiveMembership(client, user.id, body.organization_id || req.headers.get("x-organization-id"));
    } catch {
      return Response.json({ error: "Membresía de organización no válida" }, { status: 403, headers: cors(req) });
    }
    const profile = membership;
    const { data: visibleCase, error: caseError } = await client.from("cases").select("id").eq("id", body.case_id).maybeSingle();
    if (caseError) throw caseError;
    if (!visibleCase) return Response.json({ error: "Caso no encontrado" }, { status: 404, headers: cors(req) });
    const admin = adminClient();
    await verifyOrganization(admin, profile.organization_id, body.case_id);

    let conversationId = isUuid(body.conversation_id) ? body.conversation_id : null;
    if (conversationId) {
      const { data } = await client.from("conversations").select("id,status").eq("id", conversationId).eq("case_id", body.case_id).eq("organization_id", profile.organization_id).eq("user_id", user.id).maybeSingle();
      if (!data) conversationId = null;
      if (data?.status === "closed") {
        await admin.from("conversations").update({ status: "active", closed_at: null, paused_at: null }).eq("id", conversationId).eq("organization_id", profile.organization_id);
      }
    }
    if (!conversationId && formSubmission) return Response.json({ error: "La conversación ya no está disponible" }, { status: 404, headers: cors(req) });
    if (!conversationId) {
      const { data, error } = await client.from("conversations").insert({ organization_id: profile.organization_id, user_id: user.id, case_id: body.case_id, title: body.title || conversationTitle(content), conversation_type: "case" }).select("id").single();
      if (error) throw error;
      conversationId = data.id;
    }
    if (!conversationId) throw new Error("CONVERSATION_NOT_CREATED");
    if (formSubmission) {
      const sourceMessageId = String(formSubmission.input_data.source_message_id);
      const { data: sourceMessage, error: sourceMessageError } = await client.from("messages")
        .select("id,sender_type,content_json")
        .eq("id", sourceMessageId)
        .eq("conversation_id", conversationId)
        .maybeSingle();
      if (sourceMessageError) throw sourceMessageError;
      const contentJson = sourceMessage?.content_json && typeof sourceMessage.content_json === "object"
        ? sourceMessage.content_json as Record<string, unknown>
        : {};
      const forms = [contentJson.ui, ...(Array.isArray(contentJson.uis) ? contentJson.uis : [])]
        .filter((form): form is Record<string, unknown> => Boolean(form && typeof form === "object"));
      const input = formSubmission.input_data;
      const matchingForm = forms.some((form) => {
        const action = form.action && typeof form.action === "object" ? form.action as Record<string, unknown> : {};
        const actionInput = action.input_data && typeof action.input_data === "object" ? action.input_data as Record<string, unknown> : {};
        return actionInput.plan_id === input.plan_id && actionInput.task_id === input.task_id && actionInput.confirmation_challenge === input.confirmation_challenge;
      });
      if (!sourceMessage || sourceMessage.sender_type !== "ai" || !matchingForm) {
        return Response.json({ error: "La confirmación ya no está disponible" }, { status: 409, headers: cors(req) });
      }
    }

    const activity = await startConversationActivity(admin, {
      conversation_id: conversationId,
      organization_id: profile.organization_id,
      source_workflow: "PE13",
      timer_minutes: 2,
    });
    const requestId = crypto.randomUUID();
    const payload = {
      event_type: "case_message",
      workflow_code: "PE13",
      request_id: requestId,
      correlation_id: conversationId,
      idempotency_key: `case-message:${conversationId}:${requestId}`,
      organization_id: profile.organization_id,
      user_id: user.id,
      case_id: body.case_id,
      conversation_id: conversationId,
      source_message_id: null,
      input_data: {
        source_channel: "dashboard",
        turn_kind: formSubmission ? "form_submission" : "user_message",
        content,
        form_submission: formSubmission ? {
          type: formSubmission.type,
          decision: formSubmission.decision,
          action: formSubmission.action || null,
          input_data: formSubmission.input_data,
        } : null,
        inactivity_timer_id: activity.timer_id,
        inactivity_generation: activity.generation,
        inactivity_deadline_at: activity.deadline,
        last_activity_at: activity.conversation.last_activity_at,
        context_url: conversationContextUrl(),
        context_request: {
          operation: "get_context_snapshot",
          conversation_id: conversationId,
          organization_id: profile.organization_id,
          case_id: body.case_id,
          request_id: requestId,
          user_id: user.id,
          parameters: { query_text: content.slice(0, 2000) },
        },
      },
    };
    const { data: workflowDefinition, error: workflowError } = await admin.from("workflow_definitions")
      .select("id")
      .eq("organization_id", profile.organization_id)
      .eq("code", "PE13")
      .eq("is_active", true)
      .maybeSingle();
    if (workflowError) throw workflowError;
    if (!workflowDefinition) throw new Error("PE13_WORKFLOW_NOT_CONFIGURED");
    const executionId = await createExecution(admin, payload, workflowDefinition.id);
    const n8nPayload = { ...payload, workflow_execution_id: executionId };
    await admin.from("workflow_executions").update({ input_data: n8nPayload }).eq("id", executionId);

    try {
      const result = await invokeN8n(n8nPayload);
      if (formSubmission) {
        const sourceMessageId = String(formSubmission.input_data.source_message_id);
        const { data: sourceMessage } = await admin.from("messages").select("content_json").eq("id", sourceMessageId).eq("conversation_id", conversationId).maybeSingle();
        const currentContent = sourceMessage?.content_json && typeof sourceMessage.content_json === "object"
          ? sourceMessage.content_json as Record<string, unknown>
          : {};
        const existingForms = [currentContent.ui, ...(Array.isArray(currentContent.uis) ? currentContent.uis : [])]
          .filter((form): form is Record<string, unknown> => Boolean(form && typeof form === "object"));
        const remainingForms = existingForms.filter((form) => {
          const action = form.action && typeof form.action === "object" ? form.action as Record<string, unknown> : {};
          const actionInput = action.input_data && typeof action.input_data === "object" ? action.input_data as Record<string, unknown> : {};
          return actionInput.plan_id !== formSubmission.input_data.plan_id || actionInput.task_id !== formSubmission.input_data.task_id;
        });
        const { error: clearFormError } = await admin.from("messages").update({ content_json: { ...currentContent, ui: remainingForms[0] || null, uis: remainingForms } }).eq("id", sourceMessageId).eq("conversation_id", conversationId);
        if (clearFormError) console.error("[case-messages] failed to clear a submitted confirmation form");
      }
      return Response.json({ conversation_id: conversationId, 
        request_id: requestId, 
        workflow_execution_id: executionId, 
        status: "queued", 
        n8n: result }, 
        { status: 202, headers: cors(req) });
    } catch (error) {
      await admin.from("workflow_executions").update({ status: "failed", error_data: { code: error instanceof Error ? error.message : "N8N_ERROR" }, finished_at: new Date().toISOString() }).eq("id", executionId);
      return Response.json({ conversation_id: conversationId, 
        request_id: requestId, 
        workflow_execution_id: executionId, 
        status: "failed", 
        error: "No se pudo iniciar PE13" }, 
        { status: 503, headers: cors(req) });
    }
  } catch (error) {
    const status = error instanceof Error && error.message === "UNAUTHORIZED" ? 401 : 500;
    return Response.json({ error: status === 401 ? "No autorizado" : "No se pudo enviar el mensaje" }, 
      { status, headers: cors(req) });
  }
});
