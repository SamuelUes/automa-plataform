declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};

import { cors } from "../_shared/cors.ts";
import { timingSafeEqual } from "../_shared/secrets.ts";
import { ASSISTANT_CONTEXT_CONTRACT, parseAssistantFormSubmission } from "../_shared/assistant-contracts.ts";
import { adminClient, conversationContextUrl, createExecution, recordAssistantProgress, startConversationActivity, workflowDefinitionIdForCatalog } from "../_shared/integration.ts";
import { triggerWorkflow } from "../_shared/n8n/client.ts";
import { authenticatedCreationUrl, parseTwilioInboundMessage, publicAppUrl, readTwilioMedia, whatsappConfirmationSubmission } from "./whatsapp.ts";

type WhatsAppQueryResponse = { data: unknown; error: { code?: string } | null };
type WhatsAppQuery = PromiseLike<WhatsAppQueryResponse> & {
  select(columns: string): WhatsAppQuery;
  eq(column: string, value: unknown): WhatsAppQuery;
  in(column: string, values: unknown[]): WhatsAppQuery;
  contains(column: string, value: Record<string, unknown>): WhatsAppQuery;
  order(column: string, options: { ascending: boolean }): WhatsAppQuery;
  limit(count: number): WhatsAppQuery;
  insert(value: Record<string, unknown>): WhatsAppQuery;
  update(value: Record<string, unknown>): WhatsAppQuery;
  maybeSingle(): Promise<WhatsAppQueryResponse>;
  single(): Promise<WhatsAppQueryResponse>;
};
type WhatsAppDatabase = {
  from(table: string): WhatsAppQuery;
  storage: { from(bucket: string): {
    upload(path: string, file: Blob, options: Record<string, unknown>): Promise<{ error: unknown }>;
    remove(paths: string[]): Promise<{ error: unknown }>;
  } };
};

function twiml(message = "") {
  const escaped = message.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${escaped ? `<Message>${escaped}</Message>` : ""}</Response>`, {
    headers: { "content-type": "text/xml; charset=utf-8" },
  });
}

function conversationTitle(content: string) {
  const normalized = content.replace(/\s+/g, " ").trim();
  return normalized.length > 56 ? `${normalized.slice(0, 53).trimEnd()}...` : normalized;
}

async function storeIncomingMedia(
  admin: ReturnType<typeof adminClient>,
  params: { organization_id: string; user_id: string; conversation_id: string; message_sid: string; account_sid: string },
  media: ReturnType<typeof parseTwilioInboundMessage>["media"],
) {
  if (!media.length) return { analysis_ids: [] as string[], analysis_files: [] as Array<{ id: string; name: string; size: number; mime_type: string }> };
  const accountSid = params.account_sid;
  const authToken = Deno.env.get("TWILIO_AUTH_TOKEN");
  if (!accountSid || !authToken) throw new Error("TWILIO_MEDIA_AUTH_NOT_CONFIGURED");

  const client = admin as unknown as WhatsAppDatabase;
  const analysisIds: string[] = [];
  const analysisFiles: Array<{ id: string; name: string; size: number; mime_type: string }> = [];
  let totalBytes = 0;
  for (const item of media) {
    const response = await fetch(item.url, {
      headers: { authorization: `Basic ${btoa(`${accountSid}:${authToken}`)}` },
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    });
    const bytes = await readTwilioMedia(response, item.content_type);
    totalBytes += bytes.byteLength;
    if (totalBytes > 16 * 1024 * 1024) throw new Error("WHATSAPP_MESSAGE_MEDIA_TOO_LARGE");
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const checksum = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const { data: existing, error: existingError } = await client.from("document_analyses")
      .select("id,original_name,byte_size,mime_type")
      .eq("organization_id", params.organization_id)
      .eq("uploaded_by", params.user_id)
      .eq("checksum", checksum)
      .in("processing_status", ["uploaded", "queued", "extracting", "analyzing", "completed"])
      .limit(1)
      .maybeSingle();
    if (existingError) throw existingError;
    const existingRow = existing as { id: string; original_name: string; byte_size: number; mime_type: string } | null;
    if (existingRow) {
      analysisIds.push(existingRow.id);
      analysisFiles.push({ id: existingRow.id, name: existingRow.original_name, size: existingRow.byte_size, mime_type: existingRow.mime_type });
      continue;
    }

    const id = crypto.randomUUID();
    const storagePath = `${params.organization_id}/${params.conversation_id}/${id}/${item.original_name}`;
    const { error: uploadError } = await client.storage.from("document-analysis-inputs").upload(storagePath, new Blob([bytes], { type: item.content_type }), {
      contentType: item.content_type,
      upsert: false,
    });
    if (uploadError) throw uploadError;
    const { data: analysis, error: insertError } = await client.from("document_analyses").insert({
      id,
      organization_id: params.organization_id,
      uploaded_by: params.user_id,
      conversation_id: params.conversation_id,
      original_name: item.original_name,
      mime_type: item.content_type,
      byte_size: bytes.byteLength,
      checksum,
      storage_path: storagePath,
      processing_status: "uploaded",
      metadata: { source: "whatsapp", external_message_id: params.message_sid, media_sid: item.media_sid },
    }).select("id").single();
    if (insertError) {
      await client.storage.from("document-analysis-inputs").remove([storagePath]);
      throw insertError;
    }
    const analysisRow = analysis as { id: string } | null;
    if (!analysisRow?.id) throw new Error("DOCUMENT_ANALYSIS_NOT_CREATED");
    analysisIds.push(analysisRow.id);
    analysisFiles.push({ id: analysisRow.id, name: item.original_name, size: bytes.byteLength, mime_type: item.content_type });
  }
  return { analysis_ids: analysisIds, analysis_files: analysisFiles };
}

async function isValidTwilioSignature(req: Request, params: Record<string, string>) {
  const authToken = Deno.env.get("TWILIO_AUTH_TOKEN");
  const configuredUrl = Deno.env.get("TWILIO_WHATSAPP_WEBHOOK_URL");
  if (!authToken || !configuredUrl) return false;
  const data = configuredUrl + Object.keys(params).sort().map((key) => `${key}${params[key]}`).join("");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(authToken), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  const expected = btoa(String.fromCharCode(...new Uint8Array(signature)));
  return timingSafeEqual(req.headers.get("x-twilio-signature"), expected);
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return twiml();

  try {
    const form = await req.formData();
    const params = Object.fromEntries([...form.entries()].map(([key, value]) => [key, String(value)]));
    if (!await isValidTwilioSignature(req, params)) 
      return new Response("Unauthorized", { status: 401, headers: cors(req) });

    const accountSid = Deno.env.get("TWILIO_ACCOUNT_SID") || params.AccountSid;
    const inbound = parseTwilioInboundMessage(params, accountSid);
    const from = inbound.from;
    const externalMessageId = inbound.message_sid;
    let content = inbound.body || "Analiza el archivo adjunto y explícame su contenido.";
    const admin = adminClient();
    const db = admin as unknown as WhatsAppDatabase;
    const { data: duplicate } = await db
      .from("messages")
      .select("id")
      .contains("metadata", { external_message_id: externalMessageId })
      .limit(1)
      .maybeSingle();
    if (duplicate) return twiml();

    const { data: userData, error: userError } = await db.from("users")
      .select("id,full_name,settings")
      .eq("whatsapp_phone", from)
      .eq("is_active", true)
      .maybeSingle();
    if (userError) throw userError;
    const userIdentity = userData as { id: string; full_name: string | null; settings: unknown } | null;
    if (!userIdentity) return twiml("Este número no está asociado a un usuario autorizado.");

    const { data: membershipRows, error: membershipError } = await admin
      .from("organization_members")
      .select("organization_id,organizations(id,name,slug)")
      .eq("user_id", userIdentity.id)
      .eq("is_active", true);
    if (membershipError) throw membershipError;
    const memberships = (membershipRows || []) as Array<{ organization_id: string; organizations?: { id: string; name: string; slug: string } | Array<{ id: string; name: string; slug: string }> | null }>;
    if (!memberships.length) return twiml("Tu cuenta no tiene una organización activa.");
    const organizationName = (row: (typeof memberships)[number]) => {
      const org = Array.isArray(row.organizations) ? row.organizations[0] : row.organizations;
      return org?.name || "Organización";
    };
    const { data: contextRow } = await admin.from("whatsapp_user_contexts")
      .select("organization_id")
      .eq("user_id", userIdentity.id)
      .maybeSingle();
    let organizationId = typeof contextRow?.organization_id === "string" && memberships.some((row) => row.organization_id === contextRow.organization_id)
      ? contextRow.organization_id
      : null;
    const normalizedContent = (inbound.body || "").trim().toLowerCase();
    if (/^(cambiar organizaci[oó]n|cambiar org)$/i.test(normalizedContent)) {
      organizationId = null;
      await admin.from("whatsapp_user_contexts").upsert({ user_id: userIdentity.id, phone: from, organization_id: null, selection_state: { awaiting_organization: true } });
    }
    if (!organizationId && memberships.length === 1) organizationId = memberships[0].organization_id;
    if (!organizationId) {
      const index = Number.parseInt(normalizedContent, 10);
      const selected = Number.isInteger(index) && index >= 1 && index <= memberships.length
        ? memberships[index - 1]
        : memberships.find((row) => organizationName(row).toLowerCase() === normalizedContent || organizationName(row).toLowerCase().includes(normalizedContent));
      if (selected) {
        await admin.from("whatsapp_user_contexts").upsert({ user_id: userIdentity.id, phone: from, organization_id: selected.organization_id, selection_state: {} });
        return twiml(`Perfecto. Continuaré con ${organizationName(selected)}. Reenvía tu mensaje para procesarlo en esa organización.`);
      }
      const options = memberships.map((row, idx) => `${idx + 1}. ${organizationName(row)}`).join("\n");
      return twiml(`¿Para qué organización quieres continuar?\n${options}\n\nResponde con el número o el nombre.`);
    }
    await admin.from("whatsapp_user_contexts").upsert({ user_id: userIdentity.id, phone: from, organization_id: organizationId, selection_state: {} });
    const user = { ...userIdentity, organization_id: organizationId } as { id: string; organization_id: string; full_name: string | null; settings: unknown };
    const requestKey = `whatsapp:${externalMessageId}`;
    const { data: existingRequestData, error: existingRequestError } = await db.from("assistant_requests")
      .select("request_id,parent_workflow_execution_id")
      .eq("organization_id", user.organization_id)
      .eq("idempotency_key", requestKey)
      .maybeSingle();
    if (existingRequestError) throw existingRequestError;
    const existingRequest = existingRequestData as { request_id: string; parent_workflow_execution_id: string | null } | null;
    if (existingRequest?.parent_workflow_execution_id) return twiml();
    const requestId = existingRequest?.request_id || crypto.randomUUID();

    let conversation: { id: string; title: string | null } | null;
    const { data: existingConversationData, error: conversationError } = await db.from("conversations")
      .select("id,title")
      .eq("organization_id", user.organization_id)
      .eq("user_id", user.id)
      .eq("conversation_type", "assistant")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (conversationError) throw conversationError;
    conversation = existingConversationData as { id: string; title: string | null } | null;

    if (!conversation) {
      const result = await db.from("conversations").insert({
        organization_id: user.organization_id,
        user_id: user.id,
        title: conversationTitle(inbound.body || "Archivo recibido por WhatsApp"),
        conversation_type: "assistant",
      }).select("id,title").single();
      if (result.error) throw result.error;
      conversation = result.data as { id: string; title: string | null } | null;
    }
    if (!conversation) throw new Error("WHATSAPP_CONVERSATION_NOT_CREATED");

    const { data: pendingTasksData, error: pendingTasksError } = await db.from("assistant_orchestration_tasks")
      .select("plan_id,task_id,action_type,confirmation_challenge,confirmation_expires_at")
      .eq("organization_id", user.organization_id)
      .eq("conversation_id", conversation.id)
      .eq("status", "waiting_approval")
      .eq("confirmation_status", "pending")
      .order("created_at", { ascending: false })
      .limit(5);
    if (pendingTasksError) throw pendingTasksError;
    const pendingTasks = Array.isArray(pendingTasksData) ? pendingTasksData as Array<{ plan_id: string; task_id: string; action_type: string | null; confirmation_challenge: string | null; confirmation_expires_at: string | null }> : [];
    const confirmedSubmission = whatsappConfirmationSubmission(
      inbound.interactive_response?.button_payload || inbound.interactive_response?.button_text || inbound.body,
      pendingTasks,
    );
    if (confirmedSubmission) content = JSON.stringify(confirmedSubmission);

    const attachments = await storeIncomingMedia(admin, {
      organization_id: user.organization_id,
      user_id: user.id,
      conversation_id: conversation.id,
      message_sid: externalMessageId,
      account_sid: accountSid || "",
    }, inbound.media);
    const { data: pendingRowsData, error: pendingError } = await db.from("messages")
      .select("id,content,content_json,created_at")
      .eq("conversation_id", conversation.id)
      .eq("sender_type", "ai")
      .contains("metadata", { whatsapp_delivery_pending: true })
      .order("created_at", { ascending: false })
      .limit(5);
    if (pendingError) throw pendingError;
    const pendingRows = Array.isArray(pendingRowsData) ? pendingRowsData as Array<{ content: string; content_json: Record<string, unknown> | null; created_at: string }> : [];
    const pendingResults = pendingRows.map((row) => {
      const content = String(row.content || "").slice(0, 4000);
      const contentJson = row.content_json && typeof row.content_json === "object" ? row.content_json : {};
      const creationRef = Array.isArray(contentJson.creation_refs) ? contentJson.creation_refs[0] as Record<string, unknown> | undefined : undefined;
      const appUrl = Deno.env.get("APP_URL") || Deno.env.get("FRONTEND_ORIGIN");
      const link = appUrl && typeof creationRef?.creation_id === "string"
        ? authenticatedCreationUrl(appUrl, conversation.id, creationRef.creation_id)
        : null;
      return { content: link && !content.includes(link) ? `${content}\n\nAbrir el documento en la plataforma: ${link}` : content, created_at: row.created_at };
    }).reverse();
    const activity = await startConversationActivity(admin, {
      conversation_id: conversation.id,
      organization_id: user.organization_id,
      source_workflow: "PE08",
      timer_minutes: 2,
    }) as unknown as { timer_id: string; generation: number; deadline: string; conversation: { last_activity_at: string } };
    const formSubmission = parseAssistantFormSubmission(content);
    const intentHint = attachments.analysis_ids.length ? {
      capability: "document_analysis",
      workflow_code: "DOC_ANALYSIS01",
      source: "whatsapp_attachment",
      create_document_after_analysis: /\b(?:crea|crear|genera|generar|prepara|preparar)\b.{0,80}\b(?:documento|archivo|informe|reporte)\b/i.test(content),
    } : null;
    const settings = user.settings && typeof user.settings === "object" ? user.settings as Record<string, unknown> : {};
    const envelope = {
      event_type: "whatsapp_message",
      workflow_code: "PE08",
      request_id: requestId,
      correlation_id: conversation.id,
      idempotency_key: `whatsapp:${externalMessageId}`,
      organization_id: user.organization_id,
      user_id: user.id,
      case_id: null,
      conversation_id: conversation.id,
      source_message_id: null as string | null,
      input_data: {
        source_channel: "whatsapp" as const,
        platform_url: publicAppUrl(Deno.env.get("APP_URL") || Deno.env.get("FRONTEND_ORIGIN") || ""),
        quick_reply_template_available: Boolean(Deno.env.get("TWILIO_WHATSAPP_QUICK_REPLY_CONTENT_SID") && Deno.env.get("TWILIO_WHATSAPP_MESSAGING_SERVICE_SID") && Deno.env.get("TWILIO_AUTH_TOKEN")),
        content,
        turn_kind: formSubmission ? "form_submission" : "user_message",
        form_submission: formSubmission,
        from_number: from,
        destination: from,
        external_message_id: externalMessageId,
        twilio_account_sid: accountSid || null,
        interactive_response: inbound.interactive_response,
        pending_results: pendingResults,
        analysis_ids: attachments.analysis_ids,
        analysis_files: attachments.analysis_files,
        intent_hint: intentHint,
        user_timezone: typeof settings.timezone === "string" ? settings.timezone : null,
        inactivity_timer_id: activity.timer_id,
        inactivity_generation: activity.generation,
        inactivity_deadline_at: activity.deadline,
        last_activity_at: activity.conversation.last_activity_at,
        context_url: conversationContextUrl(),
        context_contract_version: ASSISTANT_CONTEXT_CONTRACT,
        context_request: {
          operation: "get_context_snapshot",
          organization_id: user.organization_id,
          user_id: user.id,
          conversation_id: conversation.id,
          case_id: null,
          request_id: requestId,
          parameters: { analysis_ids: attachments.analysis_ids, analysis_files: attachments.analysis_files, query_text: content.slice(0, 2000) },
        },
      },
    };
    const requestValues = {
      request_id: requestId,
      organization_id: user.organization_id,
      user_id: user.id,
      conversation_id: conversation.id,
      source_channel: "whatsapp",
      status: "received",
      input_summary: content.slice(0, 1000),
      analysis_refs: attachments.analysis_files,
      runtime_version: "2.0",
      idempotency_key: requestKey,
      source_message_id: null,
      parent_workflow_execution_id: null,
      response_message_id: null,
      completed_at: null,
      error_data: {},
    };
    const requestWrite = existingRequest
      ? await db.from("assistant_requests").update(requestValues).eq("request_id", requestId).eq("organization_id", user.organization_id)
      : await db.from("assistant_requests").insert(requestValues);
    if (requestWrite.error) {
      if (requestWrite.error.code === "23505") return twiml();
      throw requestWrite.error;
    }
    const workflowId = await workflowDefinitionIdForCatalog(admin, user.organization_id, "PE08_LEGACY");
    if (!workflowId) throw new Error("PE08_LEGACY_WORKFLOW_NOT_CONFIGURED");
    const { data: existingExecutionData, error: existingExecutionError } = await db.from("workflow_executions")
      .select("id")
      .eq("idempotency_key", `whatsapp:${externalMessageId}`)
      .maybeSingle();
    if (existingExecutionError) throw existingExecutionError;
    const existingExecution = existingExecutionData as { id: string } | null;
    const executionId = existingExecution?.id || await createExecution(admin, envelope, workflowId);
    if (existingExecution) {
      const { error: executionUpdateError } = await db.from("workflow_executions").update({ input_data: envelope, workflow_id: workflowId, status: "running", error_data: {}, finished_at: null }).eq("id", executionId);
      if (executionUpdateError) throw executionUpdateError;
    }
    const { data: existingHumanData, error: existingHumanError } = await db.from("messages")
      .select("id")
      .eq("conversation_id", conversation.id)
      .eq("request_id", requestId)
      .eq("sender_type", "human")
      .maybeSingle();
    if (existingHumanError) throw existingHumanError;
    const existingHumanMessage = existingHumanData as { id: string } | null;
    const { data: sourceMessageData, error: sourceMessageError } = existingHumanMessage
      ? { data: existingHumanMessage, error: null }
      : await db.from("messages").insert({
        conversation_id: conversation.id,
        request_id: requestId,
        workflow_execution_id: executionId,
        user_id: user.id,
        sender_type: "human",
        role: "user",
        channel: "whatsapp",
        content,
        content_json: { version: 1, status: "received", request_id: requestId, content },
        metadata: {
          source: "whatsapp",
          request_id: requestId,
          external_message_id: externalMessageId,
          document_attachments: attachments.analysis_files,
          interactive_response: inbound.interactive_response,
        },
      }).select("id").single();
    if (sourceMessageError) throw sourceMessageError;
    const sourceMessage = sourceMessageData as { id: string } | null;
    if (!sourceMessage?.id) throw new Error("WHATSAPP_SOURCE_MESSAGE_NOT_CREATED");
    envelope.source_message_id = sourceMessage.id;
    await db.from("workflow_executions").update({ source_message_id: sourceMessage.id }).eq("id", executionId);
    await db.from("assistant_requests").update({
      source_message_id: sourceMessage.id,
      parent_workflow_execution_id: executionId,
      status: "classifying",
      updated_at: new Date().toISOString(),
    }).eq("request_id", requestId).eq("organization_id", user.organization_id);
    await recordAssistantProgress(admin, {
      organization_id: user.organization_id,
      conversation_id: conversation.id,
      request_id: requestId,
      workflow_execution_id: executionId,
      source_channel: "whatsapp",
      status: "received",
      progress_order: 1,
    });
    await triggerWorkflow({ ...envelope, workflow_execution_id: executionId, action_type: "whatsapp_message" });
    return twiml();
  } catch (error) {
    console.error("twilio whatsapp inbound failed", error instanceof Error ? error.message : error);
    return twiml("No pude procesar tu mensaje. Inténtalo de nuevo en unos segundos.");
  }
});
