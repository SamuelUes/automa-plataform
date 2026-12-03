declare const Deno: { serve(handler: (request: Request) => Response | Promise<Response>): void };

import { cors } from "../_shared/cors.ts";
import { consumeUserRateLimit, getActingClient, getActiveMembership } from "../_shared/auth.ts";
import { adminClient, createCommand, createExecution, isUuid } from "../_shared/integration.ts";
import { triggerWorkflow } from "../_shared/n8n/client.ts";
import { actionInputSchema } from "../_shared/validation.ts";
import { buildAuthorizeUrl, isCalendarProvider, revokeGrant, signState } from "../_shared/calendarOAuth.ts";
import {
  buildMailAuthorizeUrl,
  isMailProvider,
  revokeMailGrant,
  signMailState,
} from "../_shared/emailOAuth.ts";
import { decryptSecret } from "../_shared/calendarCrypto.ts";
import { actionRequiresConfirmation, actionWorkflowByType } from "../_shared/capabilities.ts";
import { actionAllowedForRole, actionApprovalSource, canManageConnection, canUseCalendarConnection, shouldApplyActionRateLimit } from "../_shared/action-access.ts";
import { canAccessCaseForDocumentLink, linkCaseDocument, type CaseDocumentLinkStore, type LinkDocumentInput, type LinkDocumentResult, type LinkableSource } from "../_shared/case-document-link.ts";
import { sameAttachmentSnapshots, sameEmailSendInput, snapshotEmailAttachments } from "../_shared/email-attachment-snapshot.ts";
import { MANISA_EMAIL_TEMPLATE } from "../_shared/manisa-email-template.ts";

const targetWorkflowByAction: Record<string, string> = {
  ...actionWorkflowByType,
  connect_calendar: "CAL01",
  disconnect_calendar: "CAL01",
  connect_mailbox: "PE14",
  disconnect_mailbox: "PE14",
};

function evaluateAuthority(
  actionType: string,
  targetWorkflowCode: string,
  payload: Record<string, unknown>,
  approvalGranted = false,
  extraEvidence: Record<string, unknown>[] = [],
  directUserAction = false,
  requestedWorkflowCode?: string,
) {
  const requiresApproval = !approvalGranted && actionRequiresConfirmation(
    actionType,
    directUserAction ? "user" : "assistant",
    requestedWorkflowCode,
  );
  return {
    decision: requiresApproval ? "REQUIRES_APPROVAL" : "AUTHORIZED",
    action_type: actionType,
    target_workflow_code: targetWorkflowCode,
    authorized: !requiresApproval,
    requires_approval: requiresApproval,
    reason: requiresApproval
      ? "La acción requiere aprobación humana según la política de autoridad."
      : directUserAction
        ? "La acción fue iniciada directamente por un usuario autenticado."
        : "La acción está permitida por la política de autoridad.",
    rule: requiresApproval ? "sensitive_action_policy" : directUserAction ? "authenticated_user_action" : "non_sensitive_action_policy",
    rule_version: "1",
    playbook_version: "1",
    evidence: [{
      source: "supabase.functions.actions",
      action_type: actionType,
      target_workflow_code: targetWorkflowCode,
    }, ...extraEvidence],
    payload,
  };
}

function caseDocumentLinkStore(admin: ReturnType<typeof adminClient>): CaseDocumentLinkStore {
  return {
    async loadSource(sourceType, sourceId, organizationId) {
      const sourceTable = sourceType === "document_analysis" ? "document_analyses" : "creations";
      const sourceFields = sourceType === "document_analysis"
        ? "id,organization_id,uploaded_by,conversation_id,document_id,original_name,mime_type,byte_size,checksum,storage_path,processing_status,expires_at"
        : "id,organization_id,created_by,conversation_id,case_id,title,mime_type,byte_size,storage_path,status,output_json";
      const { data, error } = await admin.from(sourceTable).select(sourceFields)
        .eq("organization_id", organizationId)
        .eq("id", sourceId).maybeSingle();
      if (error) throw error;
      return data as unknown as LinkableSource | null;
    },
    async download(bucket, path) {
      const { data, error } = await admin.storage.from(bucket).download(path);
      if (error) throw error;
      return data ? new Uint8Array(await data.arrayBuffer()) : null;
    },
    async findDocument(id) {
      const { data, error } = await admin.from("documents")
        .select("id,case_id,storage_path,original_name")
        .eq("id", id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    async upload(bucket, path, bytes, mimeType) {
      const { error } = await admin.storage.from(bucket).upload(path, new Blob([bytes.slice().buffer as ArrayBuffer], { type: mimeType }), {
        contentType: mimeType,
        upsert: false,
      });
      if (error) throw error;
    },
    async insertDocument(row) {
      const { error } = await admin.from("documents").insert(row as never);
      if (error) throw error;
    },
    async remove(bucket, path) {
      const { error } = await admin.storage.from(bucket).remove([path]);
      if (error) throw error;
    },
  };
}

async function ensureCalendar(
  admin: ReturnType<typeof adminClient>,
  params: { organizationId: string; calendarType: "personal" | "department"; userId?: string | null; departmentId?: string | null },
) {
  let query = admin.from("calendars")
    .select("id")
    .eq("organization_id", params.organizationId)
    .eq("calendar_type", params.calendarType);
  query = params.calendarType === "personal"
    ? query.eq("user_id", params.userId)
    : query.eq("department_id", params.departmentId);
  const { data: existing, error: readError } = await query.maybeSingle();
  if (readError) throw readError;
  if (existing?.id) return existing.id as string;
  const { data: created, error: createError } = await admin.from("calendars").insert({
    organization_id: params.organizationId,
    name: params.calendarType === "personal" ? "Calendario personal" : "Calendario departamental",
    calendar_type: params.calendarType,
    user_id: params.calendarType === "personal" ? params.userId || null : null,
    department_id: params.calendarType === "department" ? params.departmentId || null : null,
  }).select("id").single();
  if (createError) {
    const { data: retried } = await query.maybeSingle();
    if (retried?.id) return retried.id as string;
    throw createError;
  }
  return created.id as string;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });

  try {
    const { client, user, internal } = await getActingClient(req);
    if (req.method === "GET") {
      return Response.json({ email_templates: [MANISA_EMAIL_TEMPLATE] }, { headers: cors(req) });
    }
    const body = await req.json();
    // A chat confirmation consumed by workflow-bridge counts as the user's approval for this single action.
    const assistantConfirmed = internal && body.assistant_confirmation?.consumed === true;
    if (shouldApplyActionRateLimit(internal)) {
      let allowed: boolean | null = null;
      try {
        allowed = await consumeUserRateLimit(client, user.id, "actions", 60, 60);
      } catch {
        return Response.json(
          { error: "No se pudo validar el límite de solicitudes. Inténtalo de nuevo." },
          { status: 503, headers: cors(req) },
        );
      }

      if (!allowed) {
        return Response.json(
          { error: "Demasiadas solicitudes. Inténtalo de nuevo en un momento." },
          { status: 429, headers: cors(req) },
        );
      }
    }

    const parsed = actionInputSchema.safeParse({
      ...body,
      idempotency_key: req.headers.get("idempotency-key") || body.idempotency_key,
    });
    if (!parsed.success) return Response.json({ error: "Los datos de la acción no son válidos." }, 
      { status: 422, headers: cors(req) });

    const actionType = parsed.data.action_type;
    const sensitiveActionLimits: Record<string, { limit: number; windowSeconds: number }> = {
      create_case: { limit: 20, windowSeconds: 3600 },
      create_email_draft: { limit: 30, windowSeconds: 3600 },
      create_artifact: { limit: 15, windowSeconds: 3600 },
      schedule_follow_up: { limit: 30, windowSeconds: 3600 },
      analyze_documents: { limit: 10, windowSeconds: 3600 },
      schedule_meeting: { limit: 20, windowSeconds: 3600 },
      send_email: { limit: 30, windowSeconds: 3600 },
      execute_workflow: { limit: 20, windowSeconds: 3600 },
    };
    const sensitiveActionLimit = sensitiveActionLimits[actionType];
    if (sensitiveActionLimit && shouldApplyActionRateLimit(internal)) {
      let actionAllowed = false;
      try {
        actionAllowed = await consumeUserRateLimit(
          client,
          user.id,
          `actions:${actionType}`,
          sensitiveActionLimit.limit,
          sensitiveActionLimit.windowSeconds,
        );
      } catch {
        return Response.json(
          { error: "No se pudo validar el límite de solicitudes. Inténtalo de nuevo." },
          { status: 503, headers: cors(req) },
        );
      }
      if (!actionAllowed) {
        return Response.json(
          { error: "Demasiadas operaciones de este tipo. Inténtalo más tarde." },
          { status: 429, headers: cors(req) },
        );
      }
    }
    if (actionType === "sync_emails") {
      body.input_data = { mode: "inbound_sync", lookback_hours: 72 };
    }
    if (actionType === "execute_workflow" && typeof body.workflow_code !== "string") {
      return Response.json({ error: "workflow_code es obligatorio para ejecutar un workflow." },
        { status: 422, headers: cors(req) });
    }
    if (actionType === "schedule_follow_up" && !body.input_data?.follow_up_id && !body.input_data?.scheduled_for) {
      return Response.json({ error: "scheduled_for es obligatorio para crear un seguimiento" }, 
        { status: 422, headers: cors(req) });
    }
    if (actionType === "schedule_meeting") {
      const input = body.input_data || {};
      if (typeof input.connection_id !== "string" || typeof input.title !== "string" || !input.title.trim()
        || typeof input.start_at !== "string" || typeof input.end_at !== "string") {
        return Response.json({ error: "connection_id, title, start_at y end_at son obligatorios para agendar una reunión." },
          { status: 422, headers: cors(req) });
      }
      if (Number.isNaN(Date.parse(input.start_at)) || Number.isNaN(Date.parse(input.end_at)) || Date.parse(input.end_at) <= Date.parse(input.start_at)) {
        return Response.json({ error: "start_at y end_at deben ser fechas ISO válidas y el fin debe ser posterior al inicio." },
          { status: 422, headers: cors(req) });
      }
    }
    if (["schedule_meeting", "update_meeting"].includes(actionType)) {
      const input = body.input_data || {};
      if (input.meeting_url !== undefined && input.meeting_url !== null) {
        const url = typeof input.meeting_url === "string" ? input.meeting_url.trim() : "";
        if (!/^https:\/\//i.test(url) || url.length > 2000) {
          return Response.json({ error: "meeting_url debe ser un enlace https válido (máx. 2000 caracteres)." },
            { status: 422, headers: cors(req) });
        }
      }
      if (input.meeting_provider !== undefined && input.meeting_provider !== null
        && !["google_meet", "zoom", "teams", "other"].includes(String(input.meeting_provider))) {
        return Response.json({ error: "meeting_provider debe ser google_meet, zoom, teams u other." },
          { status: 422, headers: cors(req) });
      }
      if (input.reminders !== undefined && input.reminders !== null) {
        const reminders = input.reminders as Record<string, unknown>;
        const valid = typeof reminders === "object" && !Array.isArray(reminders)
          && (reminders.email_minutes === null || reminders.email_minutes === undefined
            || (Number.isInteger(reminders.email_minutes) && Number(reminders.email_minutes) >= 0 && Number(reminders.email_minutes) <= 40320))
          && (reminders.notify_attendees === undefined || typeof reminders.notify_attendees === "boolean");
        if (!valid) {
          return Response.json({ error: "reminders debe ser { email_minutes: número entero 0–40320 | null, notify_attendees?: boolean }." },
            { status: 422, headers: cors(req) });
        }
      }
    }
    if (["update_meeting", "cancel_meeting"].includes(actionType) && typeof body.input_data?.event_id !== "string") {
      return Response.json({ error: "event_id es obligatorio para actualizar o cancelar una reunión." },
        { status: 422, headers: cors(req) });
    }
    if (actionType === "connect_calendar") {
      if (!isCalendarProvider(body.input_data?.provider)) {
        return Response.json({ error: "provider (google|microsoft) es obligatorio para conectar un calendario." },
          { status: 422, headers: cors(req) });
      }
      const ownerType = body.input_data?.owner_type || "personal";
      if (ownerType !== "personal" && ownerType !== "department") {
        return Response.json({ error: "owner_type (personal|department) no es válido." },
          { status: 422, headers: cors(req) });
      }
      if (ownerType === "department" && typeof body.input_data?.department_id !== "string") {
        return Response.json({ error: "department_id es obligatorio para conectar un calendario departamental." },
          { status: 422, headers: cors(req) });
      }
    }
    if (actionType === "disconnect_calendar" && typeof body.input_data?.connection_id !== "string") {
      return Response.json({ error: "connection_id es obligatorio para desconectar un calendario." },
        { status: 422, headers: cors(req) });
    }
    if (actionType === "connect_mailbox") {
      if (!isMailProvider(body.input_data?.provider)) {
        return Response.json({ error: "provider (google|microsoft) es obligatorio para conectar un buzón." },
          { status: 422, headers: cors(req) });
      }
      const ownerType = body.input_data?.owner_type;
      if (ownerType !== "personal" && ownerType !== "department") {
        return Response.json({ error: "owner_type (personal|department) es obligatorio para conectar un buzón." },
          { status: 422, headers: cors(req) });
      }
      if (ownerType === "department" && typeof body.input_data?.department_id !== "string") {
        return Response.json({ error: "department_id es obligatorio para conectar un buzón de departamento." },
          { status: 422, headers: cors(req) });
      }
    }
    if (actionType === "disconnect_mailbox" && typeof body.input_data?.connection_id !== "string") {
      return Response.json({ error: "connection_id es obligatorio para desconectar un buzón." },
        { status: 422, headers: cors(req) });
    }
    const targetWorkflowCode = targetWorkflowByAction[actionType] || body.workflow_code || (actionType === "schedule_follow_up" ? "PE06" : "PE02");
    let membership;
    try {
      membership = await getActiveMembership(client, user.id, body.organization_id || req.headers.get("x-organization-id"));
    } catch {
      return Response.json({ error: "Membresía de organización no válida" }, { status: 403, headers: cors(req) });
    }
    const profile = {
      organization_id: membership.organization_id,
      role: membership.role,
      department_id: membership.department_id,
      is_active: true,
    };
    if (!actionAllowedForRole(actionType, profile.role)) {
      return Response.json({ error: "Tu rol no tiene permisos para esta acción." }, { status: 403, headers: cors(req) });
    }

    if (actionType === "connect_calendar" && body.input_data?.owner_type === "department") {
      if (!['owner', 'admin'].includes(String(profile.role))) {
        return Response.json({ error: "Solo owner o admin pueden conectar el calendario de un departamento." }, { status: 403, headers: cors(req) });
      }
      const { data: department } = await client.from("departments")
        .select("id")
        .eq("id", body.input_data.department_id)
        .eq("organization_id", profile.organization_id)
        .maybeSingle();
      if (!department) return Response.json({ error: "El departamento no existe o no pertenece a tu organización." }, { status: 404, headers: cors(req) });
    }

    if (body.case_id) {
      const { data: caseRecord } = await client.from("cases").select("id,organization_id").eq("id", body.case_id).maybeSingle();
      if (!caseRecord || caseRecord.organization_id !== profile.organization_id) return Response.json(
        { error: "El caso no existe o no pertenece a tu organización." },
        { status: 404, headers: cors(req) },
      );
    }

    if (actionType === "link_document_to_case") {
      const inputCaseId = body.input_data?.case_id;
      if (!body.case_id || inputCaseId !== body.case_id || !isUuid(body.conversation_id)) return Response.json(
        { error: "case_id y conversation_id deben coincidir con el contexto validado de la acción." },
        { status: 422, headers: cors(req) },
      );
      const { data: conversation, error: conversationError } = await client.from("conversations")
        .select("id,user_id,case_id")
        .eq("organization_id", profile.organization_id)
        .eq("id", body.conversation_id)
        .maybeSingle();
      if (conversationError) throw conversationError;
      if (!conversation || conversation.user_id !== user.id
        || conversation.case_id && conversation.case_id !== body.case_id) {
        return Response.json({ error: "La conversación no corresponde al usuario o al caso indicado." }, { status: 403, headers: cors(req) });
      }
      const { data: caseRecord, error: caseError } = await client.from("cases")
        .select("id,organization_id,assigned_to,department_id")
        .eq("id", body.case_id)
        .maybeSingle();
      if (caseError) throw caseError;
      if (!caseRecord || caseRecord.organization_id !== profile.organization_id || profile.is_active === false
        || !canAccessCaseForDocumentLink({ userId: user.id, role: profile.role, departmentId: profile.department_id }, caseRecord)) {
        return Response.json({ error: "No tienes acceso al caso indicado." }, { status: 403, headers: cors(req) });
      }
    }

    if (actionType === "analyze_documents" && body.case_id) {
      const analysisIds = body.input_data?.analysis_ids;
      if (!Array.isArray(analysisIds) || !analysisIds.length || analysisIds.length > 10
        || !analysisIds.every((analysisId: unknown) => isUuid(analysisId))
        || new Set(analysisIds).size !== analysisIds.length) {
        return Response.json({ error: "analysis_ids debe contener entre 1 y 10 identificadores únicos." }, { status: 422, headers: cors(req) });
      }
      const { data: analyses, error: analysesError } = await client.from("document_analyses")
        .select("id,document_id")
        .eq("organization_id", profile.organization_id)
        .in("id", analysisIds);
      if (analysesError) throw analysesError;
      const analysisRows = (analyses ?? []) as Array<{ id: string; document_id: string | null }>;
      if (analysisRows.length !== analysisIds.length || analysisRows.some((analysis) => !analysis.document_id)) {
        return Response.json({ error: "Uno o más análisis no están vinculados a un documento del caso." }, { status: 403, headers: cors(req) });
      }
      const documentIds = [...new Set(analysisRows.map((analysis) => analysis.document_id as string))];
      const { data: documents, error: documentsError } = await client.from("documents")
        .select("id")
        .eq("organization_id", profile.organization_id)
        .eq("case_id", body.case_id)
        .in("id", documentIds);
      if (documentsError) throw documentsError;
      if (!documents || documents.length !== documentIds.length) {
        return Response.json({ error: "Solo se pueden analizar documentos vinculados explícitamente a este caso." }, { status: 403, headers: cors(req) });
      }
    }

    const admin = adminClient();

    let approvalGranted = false;
    let approvedActionId: string | null = null;
    let approvalStatus: string | null = null;
    if (body.approval_id) {
      const { data: approval } = await client.from("approvals").select("id,status,organization_id,action_id").eq("id", body.approval_id).eq("organization_id", profile.organization_id).maybeSingle();
      approvalStatus = approval?.status || null;
      approvalGranted = approvalStatus === "approved";
      approvedActionId = approval?.action_id || null;
      if (approval && actionType !== "send_email" && isUuid(body.input_data?.supersedes_action_id)) {
        await admin.from("actions")
          .update({ status: "cancelled", completed_at: new Date().toISOString() })
          .eq("id", body.input_data.supersedes_action_id)
          .eq("organization_id", profile.organization_id)
          .eq("status", "pending");
      }
    }

    if (actionType === "send_email") {
      const connectionId = typeof body.input_data?.connection_id === "string" ? body.input_data.connection_id : "";
      if (!connectionId) {
        return Response.json({ error: "connection_id es obligatorio para enviar un correo: selecciona el buzón personal de origen." },
          { status: 422, headers: cors(req) });
      }
      const { data: mailboxData, error: mailboxError } = await admin.from("email_connections")
        .select("id,owner_type,user_id,status,provider,oauth_scope,provider_account_email")
        .eq("id", connectionId)
        .eq("organization_id", profile.organization_id)
        .maybeSingle();
      const mailbox = mailboxData as { owner_type: string; user_id: string | null; status: string; provider: string; oauth_scope: string | null } | null;
      if (mailboxError) throw mailboxError;
      if (!mailbox) return Response.json(
        { error: "El buzón seleccionado no existe o no pertenece a tu organización." },
        { status: 404, headers: cors(req) },
      );
      if (mailbox.owner_type !== "personal") return Response.json(
        { error: "Los buzones de departamento son de solo lectura; envía desde un buzón personal." },
        { status: 409, headers: cors(req) },
      );
      if (mailbox.status !== "active") return Response.json(
        { error: `El buzón seleccionado no está activo (estado: ${mailbox.status}).` },
        { status: 409, headers: cors(req) },
      );
      const canSendFromAny = ["owner", "admin"].includes(profile.role);
      if (mailbox.user_id !== user.id && !canSendFromAny && !approvalGranted) return Response.json(
        { error: "Solo puedes enviar desde tus propios buzones conectados." },
        { status: 403, headers: cors(req) },
      );
      const destination = typeof body.input_data?.destination === "string" && body.input_data.destination.trim()
        ? body.input_data.destination.trim()
        : (typeof body.input_data?.to === "string" ? body.input_data.to.trim() : "");
      if (!destination || !String(body.input_data?.subject || "").trim() || !String(body.input_data?.body || "").trim()) {
        return Response.json({ error: "to, subject y body son obligatorios para enviar un correo." },
          { status: 422, headers: cors(req) });
      }
      if (destination.length > 2000 || String(body.input_data.subject).length > 500 || String(body.input_data.body).length > 100000) {
        return Response.json({ error: "El destinatario, asunto o mensaje excede el límite permitido." },
          { status: 422, headers: cors(req) });
      }
      if (body.input_data.email_template !== undefined && body.input_data.email_template !== MANISA_EMAIL_TEMPLATE) {
        return Response.json({ error: "La plantilla de correo no es válida." }, { status: 422, headers: cors(req) });
      }
      body.input_data = { ...body.input_data, channel: "email", destination };
      let originalPayload: Record<string, unknown> | null = null;
      let attachmentOwner = user.id;
      if (approvalGranted && approvedActionId) {
        const { data: originalData, error: originalError } = await admin.from("actions")
          .select("id,action_type,requested_by,input_data,decision_id")
          .eq("id", approvedActionId).eq("organization_id", profile.organization_id).maybeSingle();
        if (originalError) throw originalError;
        const original = originalData as { action_type: string; requested_by: string; input_data: unknown; decision_id: string | null } | null;
        const originalInput = original?.input_data as Record<string, unknown> | undefined;
        originalPayload = originalInput?.payload && typeof originalInput.payload === "object"
          ? originalInput.payload as Record<string, unknown> : null;
        if (original?.action_type === "send_email" && typeof original.requested_by === "string") attachmentOwner = original.requested_by;
        if (originalPayload?.attachments || body.input_data.attachments || originalPayload?.email_template || body.input_data.email_template) {
          if (!original?.decision_id) return Response.json({ error: "La aprobación no corresponde a este envío." }, { status: 403, headers: cors(req) });
          const { data: decisionData } = await admin.from("authority_decisions").select("id,requires_approval,authorized")
            .eq("id", original.decision_id).eq("action_id", approvedActionId)
            .eq("organization_id", profile.organization_id).maybeSingle();
          const decision = decisionData as { requires_approval: boolean; authorized: boolean } | null;
          if (original?.action_type !== "send_email" || !decision?.requires_approval || decision.authorized
            || body.input_data.supersedes_action_id !== approvedActionId) {
            return Response.json({ error: "La aprobación no corresponde a este envío." }, { status: 403, headers: cors(req) });
          }
          if (!originalPayload || !sameEmailSendInput(body.input_data, originalPayload)) {
            return Response.json({ error: "Los datos del correo o sus adjuntos cambiaron después de la aprobación." }, { status: 403, headers: cors(req) });
          }
        }
      } else if (body.approval_id && (body.input_data.attachments || body.input_data.email_template)) {
        return Response.json({ error: "La aprobación del envío no es válida." }, { status: 403, headers: cors(req) });
      }
      if (body.input_data.attachments !== undefined) {
        try {
          const store = approvalGranted ? admin : client;
          const snapshot = await snapshotEmailAttachments(body.input_data.attachments, profile.organization_id, attachmentOwner, async (path) => {
            const { data, error } = await store.storage.from("email-send-attachments").download(path);
            if (error || !data) throw new Error("EMAIL_ATTACHMENT_UNAVAILABLE");
            return new Uint8Array(await data.arrayBuffer());
          });
          if (originalPayload?.attachments && !sameAttachmentSnapshots(snapshot, originalPayload.attachments)) {
            throw new Error("EMAIL_ATTACHMENT_CHANGED");
          }
          if (snapshot.length && mailbox.provider === "microsoft"
            && !String(mailbox.oauth_scope || "").toLowerCase().split(/\s+/).some((scope) => scope === "mail.readwrite" || scope.endsWith("/mail.readwrite"))) {
            return Response.json({ error: "Reconecta el buzón de Microsoft para permitir el envío de archivos adjuntos." }, { status: 422, headers: cors(req) });
          }
          body.input_data.attachments = snapshot;
        } catch {
          return Response.json({ error: "No se pudieron validar los adjuntos. Comprueba el tipo y el límite total de 10 MB." }, { status: 422, headers: cors(req) });
        }
      }
    }
    const idempotencyKey = parsed.data.idempotency_key;
    const { data: existing } = await client.from("actions").select("id,status,action_type,input_data").eq("idempotency_key", idempotencyKey).maybeSingle();
    if (existing) {
      if (actionType === "send_email") {
        const previous = existing.input_data?.payload as Record<string, unknown> | undefined;
        const current = body.input_data as Record<string, unknown>;
        const different = !previous || existing.action_type !== actionType
          || !sameEmailSendInput(previous, current);
        if (different || ["failed", "cancelled"].includes(String(existing.status))) {
          return Response.json({ error: "Esta solicitud ya fue registrada con otro contenido o terminó con error. Revisa el envío anterior antes de volver a intentarlo." },
            { status: 409, headers: cors(req) });
        }
      }
      return Response.json(
        { action: { id: existing.id, status: existing.status, action_type: existing.action_type }, idempotent: true },
        { headers: cors(req) },
      );
    }

    if (actionType === "discard_email_draft") {
      const draftId = typeof body.input_data?.draft_id === "string" ? body.input_data.draft_id : "";
      if (!draftId) return Response.json({ error: "draft_id es obligatorio para descartar un borrador." }, { status: 422, headers: cors(req) });
      const { data: draft, error: draftError } = await admin.from("email_drafts")
        .select("id,organization_id,status,metadata")
        .eq("id", draftId)
        .eq("organization_id", profile.organization_id)
        .maybeSingle();
      if (draftError) throw draftError;
      if (!draft) return Response.json({ error: "El borrador no existe o no pertenece a tu organización." }, { status: 404, headers: cors(req) });
      if (["sent", "approved"].includes(draft.status)) return Response.json({ error: "No se puede descartar un borrador aprobado o enviado." }, { status: 409, headers: cors(req) });
      const { error: discardError } = await admin.from("email_drafts").update({ status: "discarded" })
        .eq("id", draft.id)
        .eq("organization_id", profile.organization_id);
      if (discardError) throw discardError;
      const metadata = draft.metadata && typeof draft.metadata === "object" ? draft.metadata as Record<string, unknown> : {};
      const creationId = typeof metadata.creation_id === "string" ? metadata.creation_id : null;
      if (creationId) {
        const { error: creationError } = await admin.from("creations").update({ status: "cancelled", completed_at: new Date().toISOString() })
          .eq("id", creationId)
          .eq("organization_id", profile.organization_id);
        if (creationError) throw creationError;
      }
      return Response.json({ discarded: true, draft_id: draft.id, creation_id: creationId }, { headers: cors(req) });
    }

    let calendarConnection: { id: string; status: string; provider: string; refresh_token_encrypted: string | null; owner_type: "personal" | "department"; user_id: string | null; department_id: string | null } | null = null;
    if (["schedule_meeting", "disconnect_calendar"].includes(actionType)) {
      const connectionId = String(body.input_data.connection_id);
      const { data: connection, error: connectionError } = await admin.from("calendar_connections")
        .select("id,status,provider,refresh_token_encrypted,owner_type,user_id,department_id")
        .eq("id", connectionId)
        .eq("organization_id", profile.organization_id)
        .maybeSingle();
      if (connectionError) throw connectionError;
      if (!connection) return Response.json(
        { error: "La conexión de calendario no existe o no pertenece a tu organización." },
        { status: 404, headers: cors(req) },
      );
      const actor = { userId: user.id, role: profile.role, departmentId: profile.department_id };
      if (actionType === "schedule_meeting" && !canUseCalendarConnection(actor, connection)) {
        return Response.json({ error: "No tienes acceso a ese calendario." }, { status: 403, headers: cors(req) });
      }
      if (actionType === "disconnect_calendar" && !canManageConnection(actor, connection)) {
        return Response.json({ error: "Solo puedes desconectar tu calendario personal; los calendarios departamentales requieren un administrador." }, { status: 403, headers: cors(req) });
      }
      if (actionType === "schedule_meeting" && connection.status !== "active") {
        return Response.json(
          { error: `La conexión de calendario no está activa (estado: ${connection.status}).` },
          { status: 409, headers: cors(req) },
        );
      }
      calendarConnection = connection;
      body.input_data = { ...body.input_data, provider: connection.provider };
    }

    if (["update_meeting", "cancel_meeting"].includes(actionType)) {
      const eventId = String(body.input_data.event_id);
      const { data: event, error: eventError } = await admin.from("calendar_events")
        .select("id,calendar_id,connection_id,external_event_id,external_calendar_id,follow_up_id,status,title,description,location,start_at,end_at,all_day,time_zone,case_id,meeting_url,meeting_provider,attendees")
        .eq("id", eventId)
        .eq("organization_id", profile.organization_id)
        .maybeSingle();
      if (eventError) throw eventError;
      if (!event) return Response.json(
        { error: "El evento no existe o no pertenece a tu organización." },
        { status: 404, headers: cors(req) },
      );
      const { data: eventCalendar, error: calendarError } = await admin.from("calendars")
        .select("calendar_type,user_id,department_id")
        .eq("id", event.calendar_id)
        .eq("organization_id", profile.organization_id)
        .maybeSingle();
      if (calendarError) throw calendarError;
      if (!eventCalendar) return Response.json({ error: "El calendario del evento no existe." }, { status: 404, headers: cors(req) });
      if (!canUseCalendarConnection({ userId: user.id, role: profile.role, departmentId: profile.department_id }, {
        owner_type: eventCalendar.calendar_type,
        user_id: eventCalendar.user_id,
        department_id: eventCalendar.department_id,
      })) {
        return Response.json({ error: "No tienes acceso a ese calendario." }, { status: 403, headers: cors(req) });
      }
      if (event.status === "cancelled") {
        return Response.json({ error: "El evento ya está cancelado." }, { status: 409, headers: cors(req) });
      }
      const { data: eventProjections, error: projectionsError } = await admin.from("calendar_event_projections")
        .select("id,connection_id,external_event_id,external_calendar_id")
        .eq("calendar_event_id", event.id)
        .eq("status", "active");
      if (projectionsError) throw projectionsError;
      const projectionConnectionIds = [...new Set([
        ...(eventProjections || []).map((projection: { connection_id: string }) => projection.connection_id),
        ...(event.connection_id ? [event.connection_id] : []),
      ])];
      if (projectionConnectionIds.length) {
        const { data: projectionConnections, error: projectionConnectionsError } = await admin.from("calendar_connections")
          .select("id,owner_type,user_id,department_id")
          .eq("organization_id", profile.organization_id)
          .in("id", projectionConnectionIds);
        if (projectionConnectionsError) throw projectionConnectionsError;
        if (!projectionConnections || projectionConnections.length !== projectionConnectionIds.length
          || projectionConnections.some((connection: { owner_type: string; user_id: string | null; department_id: string | null }) => !canUseCalendarConnection({ userId: user.id, role: profile.role, departmentId: profile.department_id }, connection))) {
          return Response.json({ error: "No tienes acceso a todas las conexiones de ese evento." }, { status: 403, headers: cors(req) });
        }
      }
      const projectionTargets = (eventProjections || []).length
        ? eventProjections
        : event.connection_id && event.external_event_id
          ? [{ id: null, connection_id: event.connection_id, external_event_id: event.external_event_id, external_calendar_id: event.external_calendar_id }]
          : [];
      if (assistantConfirmed && projectionTargets.length > 1) {
        return Response.json({ error: "La edición de eventos con varias conexiones debe hacerse desde el calendario." }, { status: 409, headers: cors(req) });
      }
      if (assistantConfirmed && (!event.connection_id || !event.external_event_id)) {
        return Response.json({ error: "El evento no está vinculado a un calendario externo editable." }, { status: 409, headers: cors(req) });
      }
      if (assistantConfirmed && actionType === "update_meeting") {
        body.input_data = {
          title: event.title, description: event.description, location: event.location,
          start_at: event.start_at, end_at: event.end_at, all_day: event.all_day,
          time_zone: event.time_zone, attendees: event.attendees,
          ...body.input_data,
        };
        if (!Number.isFinite(Date.parse(body.input_data.start_at)) || !Number.isFinite(Date.parse(body.input_data.end_at))
          || Date.parse(body.input_data.end_at) <= Date.parse(body.input_data.start_at)) {
          return Response.json({ error: "La fecha de fin debe ser posterior al inicio." }, { status: 422, headers: cors(req) });
        }
      }
      body.input_data = { ...body.input_data, connection_id: event.connection_id, external_event_id: event.external_event_id, external_calendar_id: event.external_calendar_id, projection_targets: projectionTargets, event_snapshot: event };
    }

    let creationId: string | null = null;
    if (actionType === "create_email_draft") {
      const emailId = typeof body.input_data?.email_id === "string" ? body.input_data.email_id : "";
      if (!emailId) return Response.json({ error: "email_id es obligatorio para crear un borrador." }, { status: 422, headers: cors(req) });

      const { data: email, error: emailError } = await client
        .from("emails")
        .select("id,organization_id,thread_id,case_id,direction,sender,recipients,cc,subject,body_text,received_at,metadata")
        .eq("id", emailId)
        .eq("organization_id", profile.organization_id)
        .maybeSingle();
      if (emailError) throw emailError;
      if (!email) return Response.json({ error: "El correo no existe o no pertenece a tu organización." }, { status: 404, headers: cors(req) });

      const resolvedCaseId = body.case_id || email.case_id || null;
      if (resolvedCaseId && resolvedCaseId !== email.case_id) {
        return Response.json({ error: "El caso no coincide con el correo seleccionado." }, { status: 409, headers: cors(req) });
      }
      body.case_id = resolvedCaseId;
      const previousDraftId = typeof body.input_data?.replace_draft_id === "string" ? body.input_data.replace_draft_id : null;
      if (previousDraftId) {
        const { data: previousDraft, error: previousDraftError } = await client.from("email_drafts")
          .select("id,status,email_id")
          .eq("id", previousDraftId)
          .eq("organization_id", profile.organization_id)
          .maybeSingle();
        if (previousDraftError) throw previousDraftError;
        if (!previousDraft) return Response.json({ error: "El borrador anterior no existe o no pertenece a tu organización." }, { status: 404, headers: cors(req) });
        if (previousDraft.email_id !== email.id) return Response.json({ error: "El borrador anterior no corresponde al correo seleccionado." }, { status: 409, headers: cors(req) });
        if (!["draft", "pending_review", "rejected"].includes(previousDraft.status)) return Response.json({ error: "El borrador anterior ya no puede reemplazarse." }, { status: 409, headers: cors(req) });
      }

      const [{ data: threadEmails, error: threadError }, { data: conversation, error: conversationError }] = await Promise.all([
        email.thread_id
          ? client.from("emails").select("id,subject,body_text,direction,sender,received_at,case_id").eq("organization_id", profile.organization_id).eq("thread_id", email.thread_id).order("received_at", { ascending: true }).limit(20)
          : Promise.resolve({ data: [], error: null }),
        resolvedCaseId
          ? client.from("conversations").select("id,case_id,title,status,context,updated_at").eq("organization_id", profile.organization_id).eq("case_id", resolvedCaseId).order("updated_at", { ascending: false }).limit(1).maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ]);
      if (threadError) throw threadError;
      if (conversationError) throw conversationError;

      const { data: messages, error: messagesError } = conversation?.id
        ? await client.from("messages").select("id,role,sender_type,content,content_json,created_at,metadata").eq("conversation_id", conversation.id).order("created_at", { ascending: true }).limit(40)
        : { data: [], error: null };
      if (messagesError) throw messagesError;

      const { data: caseRecord, error: caseError } = resolvedCaseId
        ? await client.from("cases").select("id,case_number,title,description,status,priority,metadata,assigned_to,department_id").eq("id", resolvedCaseId).eq("organization_id", profile.organization_id).maybeSingle()
        : { data: null, error: null };
      if (caseError) throw caseError;

      body.conversation_id = body.conversation_id || conversation?.id || null;
      const context = {
        version: 1,
        source_refs: { email_id: email.id, thread_id: email.thread_id, case_id: caseRecord?.id || null, conversation_id: conversation?.id || null },
        email,
        thread: threadEmails || [],
        case: caseRecord,
        conversation,
        messages: messages || [],
      };
      const instructions = typeof body.input_data?.instructions === "string" ? body.input_data.instructions.trim().slice(0, 2000) : "";
      body.input_data = {
        ...body.input_data,
        email_id: email.id,
        context,
        draft: `${instructions || "Redacta una respuesta profesional, clara y contextualizada para el correo proporcionado."}\n\nContexto autorizado del email:\n${JSON.stringify(context).slice(0, 24000)}`,
        requested_output: "email_draft",
      };

      const creationMetadata = { source: "email_inbox", workflow_code: "PE03" };
      if (previousDraftId) {
        const { data: replacementCreation, error: replacementError } = await admin.rpc("replace_email_draft_creation", {
          p_organization_id: profile.organization_id,
          p_previous_draft_id: previousDraftId,
          p_created_by: user.id,
          p_email_id: email.id,
          p_case_id: resolvedCaseId,
          p_conversation_id: body.conversation_id,
          p_idempotency_key: `${parsed.data.idempotency_key}:creation`,
          p_title: email.subject || "Borrador de email",
          p_prompt: instructions || null,
          p_context_snapshot: { version: 1, source_refs: context.source_refs },
          p_metadata: creationMetadata,
        });
        if (replacementError) throw replacementError;
        creationId = typeof replacementCreation === "string" ? replacementCreation : null;
      } else {
        const { data: creation, error: creationError } = await admin.from("creations").insert({
          organization_id: profile.organization_id,
          created_by: user.id,
          email_id: email.id,
          case_id: resolvedCaseId,
          conversation_id: body.conversation_id,
          idempotency_key: `${parsed.data.idempotency_key}:creation`,
          creation_type: "email_draft",
          status: "queued",
          title: email.subject || "Borrador de email",
          prompt: instructions || null,
          context_snapshot: { version: 1, source_refs: context.source_refs },
          metadata: creationMetadata,
        }).select("id").single();
        if (creationError) throw creationError;
        creationId = creation.id;
      }
      if (!creationId) throw new Error("CREATION_NOT_CREATED");
      body.input_data = { ...body.input_data, creation_id: creationId };
    }

    if (actionType === "cancel_artifact") {
      const artifactId = typeof body.input_data?.creation_id === "string" ? body.input_data.creation_id : "";
      if (!artifactId) return Response.json({ error: "creation_id es obligatorio para cancelar un artifact." }, { status: 422, headers: cors(req) });
      const { data: artifact, error: artifactError } = await admin.from("creations")
        .select("id,status")
        .eq("id", artifactId)
        .eq("organization_id", profile.organization_id)
        .maybeSingle();
      if (artifactError) throw artifactError;
      if (!artifact) return Response.json({ error: "El artifact no existe o no pertenece a tu organización." }, { status: 404, headers: cors(req) });
      if (["completed", "cancelled"].includes(artifact.status)) return Response.json({ cancelled: artifact.status === "cancelled", creation_id: artifact.id }, { headers: cors(req) });
      const { error: cancelError } = await admin.from("creations").update({ status: "cancelled", completed_at: new Date().toISOString() })
        .eq("id", artifact.id)
        .eq("organization_id", profile.organization_id);
      if (cancelError) throw cancelError;
      return Response.json({ cancelled: true, creation_id: artifact.id }, { headers: cors(req) });
    }

    if (actionType === "create_artifact") {
      const creationType = typeof body.input_data?.creation_type === "string" ? body.input_data.creation_type : "";
      if (![
        "document",
        "spreadsheet",
      ].includes(creationType)) {
        return Response.json({ error: "creation_type debe ser document o spreadsheet." }, { status: 422, headers: cors(req) });
      }
      const title = typeof body.input_data?.title === "string" ? body.input_data.title.trim().slice(0, 240) : "";
      const instructions = typeof body.input_data?.instructions === "string" ? body.input_data.instructions.trim().slice(0, 12000) : "";
      if (!title || !instructions) {
        return Response.json({ error: "title e instructions son obligatorios para crear un artifact." }, { status: 422, headers: cors(req) });
      }
      const { data: creation, error: creationError } = await admin.from("creations").insert({
        organization_id: profile.organization_id,
        created_by: user.id,
        case_id: body.case_id || null,
        conversation_id: body.conversation_id || null,
        source_message_id: body.message_id || null,
        idempotency_key: `${parsed.data.idempotency_key}:creation`,
        creation_type: creationType,
        status: "queued",
        title,
        prompt: instructions,
        context_snapshot: body.input_data?.context_snapshot || {},
        metadata: {
          source: "assistant",
          workflow_code: "CREATOR01",
          requested_format: body.input_data?.requested_format || (creationType === "spreadsheet" ? "xlsx" : "markdown"),
          source_refs: body.input_data?.source_refs || [],
        },
      }).select("id").single();
      if (creationError) throw creationError;
      creationId = creation.id;
      body.input_data = { ...body.input_data, creation_id: creationId, creation_type: creationType };
    }

    if (actionType === "analyze_case") {
      if (!body.case_id) {
        return Response.json({ error: "case_id es obligatorio para analizar un caso." },
          { status: 422, headers: cors(req) });
      }
      const summarizeEmail = (email: Record<string, unknown>): Record<string, unknown> => ({
        ...email,
        body_text: typeof email.body_text === "string" ? email.body_text.slice(0, 4000) : null,
      });
      const [
        { data: analysisCase, error: analysisCaseError },
        { data: directEmails, error: emailsError },
        { data: caseApprovals, error: approvalsError },
        { data: caseFollowUps, error: followUpsError },
        { data: caseDelegations, error: delegationsError },
        { data: caseActions, error: actionsError },
        { data: caseEvaluations, error: evaluationsError },
        { data: caseConversation, error: conversationError },
      ] = await Promise.all([
        client.from("cases")
          .select("id,case_number,title,description,status,priority,source,metadata,requires_approval,requires_human,created_at,updated_at,resolved_at,closed_at,contacts(name,company,email),departments(name),users!cases_assigned_to_fkey(full_name)")
          .eq("id", body.case_id)
          .eq("organization_id", profile.organization_id)
          .maybeSingle(),
        client.from("emails")
          .select("id,case_id,thread_id,direction,subject,sender,recipients,received_at,sent_at,created_at,body_text")
          .eq("organization_id", profile.organization_id)
          .eq("case_id", body.case_id)
          .order("received_at", { ascending: false })
          .limit(20),
        client.from("approvals")
          .select("id,status,decision,comment,requested_at,responded_at")
          .eq("organization_id", profile.organization_id)
          .eq("case_id", body.case_id)
          .order("requested_at", { ascending: false })
          .limit(20),
        client.from("follow_ups")
          .select("id,status,reason,scheduled_for,completed_at,created_at")
          .eq("organization_id", profile.organization_id)
          .eq("case_id", body.case_id)
          .order("scheduled_for", { ascending: false })
          .limit(20),
        client.from("delegations")
          .select("id,assigned_to,assigned_by,department_id,reason,status,created_at,completed_at")
          .eq("organization_id", profile.organization_id)
          .eq("case_id", body.case_id)
          .order("created_at", { ascending: false })
          .limit(20),
        client.from("actions")
          .select("id,action_type,status,workflow_name,created_at,completed_at,output_data")
          .eq("organization_id", profile.organization_id)
          .eq("case_id", body.case_id)
          .order("created_at", { ascending: false })
          .limit(20),
        client.from("evaluations")
          .select("id,evaluation_type,decision,confidence,priority,requires_human,requires_approval,reasoning,model,created_at")
          .eq("organization_id", profile.organization_id)
          .eq("case_id", body.case_id)
          .order("created_at", { ascending: false })
          .limit(10),
        client.from("conversations")
          .select("id,title,status,updated_at")
          .eq("organization_id", profile.organization_id)
          .eq("case_id", body.case_id)
          .order("updated_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);
      const contextError = [analysisCaseError, emailsError, approvalsError, followUpsError, delegationsError, actionsError, evaluationsError, conversationError].find(Boolean);
      if (contextError) throw contextError;

      const caseEmails = ((directEmails || []) as Array<Record<string, unknown>>)
        .filter((email) => email?.id)
        .map(summarizeEmail)
        .sort((a, b) => +new Date(String(b.received_at || b.sent_at || b.created_at)) - +new Date(String(a.received_at || a.sent_at || a.created_at)));

      let caseMessages: Array<Record<string, unknown>> = [];
      if (caseConversation?.id) {
        const { data: messages, error: messagesError } = await client
          .from("messages")
          .select("id,role,sender_type,content,created_at")
          .eq("conversation_id", caseConversation.id)
          .order("created_at", { ascending: false })
          .limit(20);
        if (messagesError) throw messagesError;
        caseMessages = ((messages || []) as Array<Record<string, unknown>>).reverse();
      }

      body.input_data = {
        ...body.input_data,
        context: {
          version: 1,
          source_refs: { case_id: body.case_id, conversation_id: caseConversation?.id || null },
          analyzed_at: new Date().toISOString(),
          case: analysisCase,
          emails: caseEmails,
          approvals: caseApprovals || [],
          follow_ups: caseFollowUps || [],
          delegations: caseDelegations || [],
          actions: caseActions || [],
          evaluations: caseEvaluations || [],
          conversation: caseConversation || null,
          messages: caseMessages,
        },
      };
    }

    let assistantCalendarTask: { plan_id: string; task_id: string; parent_workflow_execution_id: string; source_request_id: string } | null = null;
    if (assistantConfirmed && ["schedule_meeting", "update_meeting"].includes(actionType)) {
      const { data: task, error: taskError } = await admin.from("assistant_orchestration_tasks")
        .select("plan_id,task_id,parent_workflow_execution_id,source_request_id")
        .eq("organization_id", profile.organization_id)
        .eq("conversation_id", body.conversation_id)
        .eq("plan_id", body.assistant_confirmation?.plan_id)
        .eq("task_id", body.assistant_confirmation?.task_id)
        .eq("action_type", actionType)
        .eq("confirmed_by", user.id)
        .eq("confirmation_status", "consumed")
        .eq("status", "running")
        .maybeSingle();
      if (taskError) throw taskError;
      if (!task?.parent_workflow_execution_id || !isUuid(task.source_request_id)) return Response.json({ error: "La confirmación de calendario no es válida." }, { status: 403, headers: cors(req) });
      assistantCalendarTask = task;
    }

    const { data: workflow, error: workflowError } = await admin
      .from("workflow_definitions")
      .select("id,code")
      .eq("organization_id", profile.organization_id)
      .eq("code", targetWorkflowCode)
      .maybeSingle();
    if (workflowError) throw workflowError;
    const actionInputData = {
      action_type: actionType,
      target_workflow_code: targetWorkflowCode,
      payload: body.input_data || {},
    };
    const startedAt = new Date().toISOString();
    const { data: action, error: actionError } = await admin.from("actions").insert({
      organization_id: profile.organization_id,
      case_id: body.case_id || null,
      conversation_id: body.conversation_id || null,
      message_id: body.message_id || null,
      action_type: actionType,
      requested_by: user.id,
      workflow_id: workflow?.id || null,
      workflow_name: workflow?.code || targetWorkflowCode,
      input_data: actionInputData,
      idempotency_key: idempotencyKey,
      started_at: startedAt,
    }).select("id,status,action_type,workflow_id,workflow_name,input_data,created_at,started_at").single();
    if (actionError) throw actionError;
    const requestId = assistantCalendarTask?.source_request_id || crypto.randomUUID();
    const correlationId = body.conversation_id || action.id;
    const directUserAction = actionApprovalSource(internal, Boolean(body.approval_id), actionType, approvalStatus) === "user";
    const authorityEvidence = assistantConfirmed
      ? [{ source: "assistant_confirmation", plan_id: body.assistant_confirmation?.plan_id || null, task_id: body.assistant_confirmation?.task_id || null }]
      : directUserAction ? [{ source: "authenticated_user_action", role: profile.role }] : [];
    const authority = evaluateAuthority(
      actionType,
      targetWorkflowCode,
      body.input_data || {},
      approvalGranted || assistantConfirmed,
      authorityEvidence,
      directUserAction,
      typeof body.workflow_code === "string" ? body.workflow_code : undefined,
    );
    const { data: decision, error: decisionError } = await admin.from("authority_decisions").insert({
      organization_id: profile.organization_id,
      action_id: action.id,
      case_id: body.case_id || null,
      conversation_id: body.conversation_id || null,
      decision: authority.decision,
      action_type: actionType,
      authorized: authority.authorized,
      requires_approval: authority.requires_approval,
      reason: authority.reason,
      rule: authority.rule,
      rule_version: authority.rule_version,
      playbook_version: authority.playbook_version,
      evidence: authority.evidence,
      correlation_id: correlationId,
      idempotency_key: `${idempotencyKey}:decision`,
    }).select("id").single();
    if (decisionError) throw decisionError;
    const { error: actionDecisionError } = await admin
      .from("actions")
      .update({ decision_id: decision.id })
      .eq("id", action.id)
      .eq("organization_id", profile.organization_id);
    if (actionDecisionError) throw actionDecisionError;

    const executionId = await createExecution(admin, {
      event_type: "authority_requested",
      workflow_code: targetWorkflowCode,
      request_id: requestId,
      correlation_id: correlationId,
      idempotency_key: `${idempotencyKey}:pe02`,
      organization_id: profile.organization_id,
      user_id: user.id,
      case_id: body.case_id || null,
      conversation_id: body.conversation_id || null,
      source_message_id: body.message_id || null,
      action_id: action.id,
      decision_id: decision.id,
      ...(assistantCalendarTask ? {
        parent_workflow_execution_id: assistantCalendarTask.parent_workflow_execution_id,
        plan_id: assistantCalendarTask.plan_id,
        task_id: assistantCalendarTask.task_id,
        source_channel: body.assistant_confirmation?.source_channel === "whatsapp" ? "whatsapp" : "dashboard",
      } : {}),
      input_data: {
        action_type: actionType,
        target_workflow_code: targetWorkflowCode,
        payload: body.input_data || {},
      },
    });

    if (["create_email_draft", "create_artifact"].includes(actionType) && creationId) {
      const { error: creationExecutionError } = await admin.from("creations").update({ workflow_execution_id: executionId, status: "running" })
        .eq("id", creationId)
        .eq("organization_id", profile.organization_id);
      if (creationExecutionError) throw creationExecutionError;
    }

    if (authority.requires_approval) {
      const { error: pendingActionError } = await admin
        .from("actions")
        .update({ status: "pending" })
        .eq("id", action.id)
        .eq("organization_id", profile.organization_id);
      if (pendingActionError) throw pendingActionError;
      await admin.from("workflow_executions").update({
        status: "success",
        decision_id: decision.id,
        output_data: authority,
        finished_at: new Date().toISOString(),
      }).eq("id", executionId);
      await admin.from("workflow_events").insert({
        organization_id: profile.organization_id,
        workflow_execution_id: executionId,
        case_id: body.case_id || null,
        event_type: "authority.requires_approval",
        event_data: authority,
        idempotency_key: `${idempotencyKey}:authority`,
      });
      let approvalId: string | null = null;
      if (!["approve_email", "reject_approval"].includes(actionType)) {
        const inputData = body.input_data || {};
        const summary = typeof inputData.title === "string" ? inputData.title : null;
        const timeRange = typeof inputData.start_at === "string" && typeof inputData.end_at === "string"
          ? `${inputData.start_at} → ${inputData.end_at}`
          : null;
        const { data: approvalRow, error: approvalInsertError } = await admin.from("approvals").insert({
          organization_id: profile.organization_id,
          case_id: body.case_id || null,
          action_id: action.id,
          requested_from: user.id,
          status: "pending",
          decision: {
            ...authority,
            action_type: actionType,
            input_data: inputData,
            title: summary || actionType,
            draft: [summary, timeRange, typeof inputData.description === "string" ? inputData.description : null]
              .filter(Boolean).join("\n") || null,
            workflow_execution_id: executionId,
          },
          comment: authority.reason,
        }).select("id").single();
        if (approvalInsertError) throw approvalInsertError;
        approvalId = approvalRow?.id ?? null;
      }
      return Response.json({ action: { ...action, status: "pending" },
        workflow_execution_id: executionId, authority, approval_id: approvalId },
        { status: 202, headers: cors(req) });
    }

    let domainOutput: Record<string, unknown> | null = null;
    if (actionType === "link_document_to_case") {
      const sourceType = body.input_data?.source_type;
      const sourceId = body.input_data?.source_id;
      if (!body.case_id || !isUuid(sourceId) || !["document_analysis", "creation"].includes(String(sourceType))) {
        return Response.json({ error: "La referencia del documento no es válida." }, { status: 422, headers: cors(req) });
      }
      let linked: LinkDocumentResult;
      try {
        linked = await linkCaseDocument({
          organizationId: profile.organization_id,
          userId: user.id,
          conversationId: body.conversation_id,
          caseId: body.case_id,
          sourceType: sourceType as LinkDocumentInput["sourceType"],
          sourceId,
        }, caseDocumentLinkStore(admin));
      } catch (error) {
        if (error instanceof Error && ["DOCUMENT_SOURCE_NOT_FOUND", "DOCUMENT_CONTENT_UNAVAILABLE", "DOCUMENT_LINK_CONFLICT"].includes(error.message)) {
          return Response.json({ error: "El documento no está disponible para vincularlo a este caso." }, { status: 422, headers: cors(req) });
        }
        throw error;
      }
      domainOutput = {
        ...authority,
        state: linked.alreadyLinked ? "document_already_linked" : "document_linked",
        document_id: linked.documentId,
        original_name: linked.originalName,
        already_linked: linked.alreadyLinked,
      };
    } else if (actionType === "sync_calendar") {
      const syncResult = await triggerWorkflow({
        action_id: action.id,
        requested_by: user.id,
        user_id: user.id,
        organization_id: profile.organization_id,
        action_type: "sync_calendar",
        decision_id: decision.id,
        workflow_code: "CAL01",
        request_id: requestId,
        correlation_id: correlationId,
        workflow_execution_id: executionId,
        idempotency_key: idempotencyKey,
        input_data: body.input_data || {},
      });
      domainOutput = { ...authority, state: "sync_started", n8n: syncResult };
    } else if (actionType === "schedule_follow_up") {
      const followUpId = typeof body.input_data?.follow_up_id === "string" ? body.input_data.follow_up_id : null;
      const scheduledFor = typeof body.input_data?.scheduled_for === "string" ? body.input_data.scheduled_for : null;
      const reason = typeof body.input_data?.reason === "string" ? body.input_data.reason : null;
      const executeNow = body.input_data?.execute_now === true;
      if (!scheduledFor || Number.isNaN(Date.parse(scheduledFor))) throw new Error("FOLLOW_UP_DATA_INCOMPLETE");

      let followUp: { id: string; case_id: string; scheduled_for: string; status: string } | null = null;
      if (followUpId) {
        const update = {
          scheduled_for: scheduledFor,
          status: "pending",
          ...(reason ? { reason } : {}),
          ...(executeNow ? { last_attempt_at: new Date().toISOString() } : {}),
          metadata: { workflow_execution_id: executionId, decision: authority },
        };
        const { data, error } = await admin.from("follow_ups").update(update)
          .eq("id", followUpId).eq("organization_id", profile.organization_id)
          .select("id,case_id,scheduled_for,status").single();
        if (error) throw error;
        followUp = data;
      } else {
        if (!body.case_id) throw new Error("FOLLOW_UP_DATA_INCOMPLETE");
        const { data, error } = await admin.from("follow_ups").insert({
          organization_id: profile.organization_id,
          case_id: body.case_id,
          scheduled_for: scheduledFor,
          reason,
          status: "pending",
          metadata: { workflow_execution_id: executionId, decision: authority },
        }).select("id,case_id,scheduled_for,status").single();
        if (error) throw error;
        followUp = data;
      }
      if (!followUp) throw new Error("FOLLOW_UP_NOT_FOUND");

      const { data: caseRecord, error: caseError } = await admin.from("cases")
        .select("id,title,department_id,assigned_to")
        .eq("id", followUp.case_id)
        .eq("organization_id", profile.organization_id)
        .single();
      if (caseError) throw caseError;

      const personalUserId = caseRecord.assigned_to || user.id;
      const calendarId = caseRecord.department_id
        ? await ensureCalendar(admin, { organizationId: profile.organization_id, calendarType: "department", departmentId: caseRecord.department_id })
        : await ensureCalendar(admin, { organizationId: profile.organization_id, calendarType: "personal", userId: personalUserId });
      const eventKey = `follow-up:${followUp.id}`;
      const { data: calendarEvent, error: eventError } = await admin.from("calendar_events").upsert({
        organization_id: profile.organization_id,
        calendar_id: calendarId,
        event_type: "case_follow_up",
        title: caseRecord.title || "Seguimiento de caso",
        description: reason,
        start_at: scheduledFor,
        end_at: new Date(Date.parse(scheduledFor) + 30 * 60_000).toISOString(),
        all_day: false,
        time_zone: "UTC",
        status: "confirmed",
        case_id: followUp.case_id,
        follow_up_id: followUp.id,
        created_by_action_id: action.id,
        raw: { source: "schedule_follow_up", workflow_execution_id: executionId },
        idempotency_key: eventKey,
      }, { onConflict: "organization_id,idempotency_key" }).select("id,calendar_id,start_at,end_at,status").single();
      if (eventError) throw eventError;

      const targetConnectionIds = new Set<string>();
      const { data: departmentConnection } = caseRecord.department_id
        ? await admin.from("calendar_connections").select("id").eq("organization_id", profile.organization_id).eq("owner_type", "department").eq("department_id", caseRecord.department_id).eq("status", "active").maybeSingle()
        : { data: null };
      const { data: personalConnection } = await admin.from("calendar_connections").select("id").eq("organization_id", profile.organization_id).eq("owner_type", "personal").eq("user_id", personalUserId).eq("status", "active").maybeSingle();
      if (departmentConnection?.id) targetConnectionIds.add(departmentConnection.id);
      if (personalConnection?.id) targetConnectionIds.add(personalConnection.id);
      const projectionRows = [...targetConnectionIds].map((connectionId) => ({
        organization_id: profile.organization_id,
        calendar_event_id: calendarEvent.id,
        connection_id: connectionId,
        status: "pending",
        created_by_action_id: action.id,
      }));
      if (projectionRows.length) {
        const { error: projectionError } = await admin.from("calendar_event_projections").upsert(projectionRows, { onConflict: "calendar_event_id,connection_id" });
        if (projectionError) throw projectionError;
        const { data: projections, error: projectionReadError } = await admin.from("calendar_event_projections")
          .select("id,connection_id")
          .eq("calendar_event_id", calendarEvent.id)
          .in("connection_id", [...targetConnectionIds]);
        if (projectionReadError) throw projectionReadError;
        const projectionResults: Array<{ ok: boolean }> = await Promise.all((projections || []).map(async (projection: { id: string; connection_id: string }): Promise<{ ok: boolean }> => {
          try {
            const projectionInput = {
              connection_id: projection.connection_id,
              calendar_event_id: calendarEvent.id,
              projection_id: projection.id,
              title: caseRecord.title || "Seguimiento de caso",
              description: reason,
              start_at: scheduledFor,
              end_at: new Date(Date.parse(scheduledFor) + 30 * 60_000).toISOString(),
              all_day: false,
              attendees: [],
              case_id: followUp.case_id,
              follow_up_id: followUp.id,
            };
            const childPayload = {
              event_type: "calendar_projection",
              workflow_code: "CAL01",
              request_id: `${idempotencyKey}:projection:${projection.id}`,
              correlation_id: executionId,
              idempotency_key: `${idempotencyKey}:projection:${projection.id}`,
              organization_id: profile.organization_id,
              user_id: user.id,
              case_id: followUp.case_id,
              action_type: "schedule_meeting",
              workflow_execution_id: null,
              input_data: projectionInput,
            };
            const childExecutionId = await createExecution(admin, childPayload);
            await triggerWorkflow({
              action_id: undefined,
              requested_by: user.id,
              user_id: user.id,
              organization_id: profile.organization_id,
              case_id: followUp.case_id,
              action_type: "schedule_meeting",
              decision_id: decision.id,
              workflow_code: "CAL01",
              request_id: childPayload.request_id,
              correlation_id: childPayload.correlation_id,
              workflow_execution_id: childExecutionId,
              idempotency_key: childPayload.idempotency_key,
              input_data: projectionInput,
            });
            return { ok: true };
          } catch (projectionError) {
            await admin.from("calendar_event_projections").update({
              status: "failed",
              last_error: { message: projectionError instanceof Error ? projectionError.message : "CAL01 dispatch failed" },
            }).eq("id", projection.id);
            return { ok: false };
          }
        }));
        const failedProjectionCount = projectionResults.filter((result) => !result.ok).length;
        domainOutput = {
          ...authority,
          state: executeNow ? "follow_up_executed" : "follow_up_scheduled",
          follow_up: followUp,
          calendar_event: calendarEvent,
          projection_connection_ids: [...targetConnectionIds],
          external_sync: failedProjectionCount === projectionResults.length ? "failed" : failedProjectionCount ? "partial" : "pending",
        };
      } else {
        domainOutput = {
          ...authority,
          state: executeNow ? "follow_up_executed" : "follow_up_scheduled",
          follow_up: followUp,
          calendar_event: calendarEvent,
          projection_connection_ids: [...targetConnectionIds],
          external_sync: "no_connection",
        };
      }
    } else if (["update_meeting", "cancel_meeting"].includes(actionType)
      && Array.isArray(body.input_data?.projection_targets)
      && body.input_data.projection_targets.length > 1) {
      const snapshot = body.input_data.event_snapshot || {};
      const projectionTargets = body.input_data.projection_targets as Array<{ id: string; connection_id: string; external_event_id: string | null; external_calendar_id: string | null }>;
      const isCancel = actionType === "cancel_meeting";
      const eventId = String(body.input_data.event_id);
      const eventUpdate = isCancel
        ? { status: "cancelled" }
        : {
            ...(typeof body.input_data.title === "string" ? { title: body.input_data.title } : {}),
            ...(typeof body.input_data.description === "string" ? { description: body.input_data.description } : {}),
            ...(typeof body.input_data.location === "string" ? { location: body.input_data.location } : {}),
            ...(typeof body.input_data.start_at === "string" ? { start_at: body.input_data.start_at } : {}),
            ...(typeof body.input_data.end_at === "string" ? { end_at: body.input_data.end_at } : {}),
            ...(typeof body.input_data.all_day === "boolean" ? { all_day: body.input_data.all_day } : {}),
            ...(typeof body.input_data.time_zone === "string" ? { time_zone: body.input_data.time_zone } : {}),
            ...(typeof body.input_data.meeting_url === "string" || body.input_data.meeting_url === null ? { meeting_url: body.input_data.meeting_url } : {}),
            ...(typeof body.input_data.meeting_provider === "string" || body.input_data.meeting_provider === null ? { meeting_provider: body.input_data.meeting_provider } : {}),
          };
      const { error: eventUpdateError } = await admin.from("calendar_events").update(eventUpdate)
        .eq("id", eventId).eq("organization_id", profile.organization_id);
      if (eventUpdateError) throw eventUpdateError;
      if (snapshot.follow_up_id && !isCancel && typeof body.input_data.start_at === "string") {
        await admin.from("follow_ups").update({ scheduled_for: body.input_data.start_at }).eq("id", snapshot.follow_up_id).eq("organization_id", profile.organization_id);
      }
      await Promise.all(projectionTargets.map(async (projection) => {
        try {
          const projectionInput = {
            ...body.input_data,
            connection_id: projection.connection_id,
            external_event_id: projection.external_event_id,
            external_calendar_id: projection.external_calendar_id,
            projection_id: projection.id,
            calendar_event_id: eventId,
          };
          const childPayload = {
            event_type: "calendar_projection",
            workflow_code: "CAL01",
            request_id: `${idempotencyKey}:projection:${projection.id}`,
            correlation_id: executionId,
            idempotency_key: `${idempotencyKey}:projection:${projection.id}`,
            organization_id: profile.organization_id,
            user_id: user.id,
            case_id: body.case_id || snapshot.case_id || null,
            action_type: actionType,
            workflow_execution_id: null,
            input_data: projectionInput,
          };
          const childExecutionId = await createExecution(admin, childPayload);
          await triggerWorkflow({
            action_id: undefined,
            requested_by: user.id,
            user_id: user.id,
            organization_id: profile.organization_id,
            case_id: childPayload.case_id,
            action_type: actionType,
            decision_id: decision.id,
            workflow_code: "CAL01",
            request_id: childPayload.request_id,
            correlation_id: childPayload.correlation_id,
            workflow_execution_id: childExecutionId,
            idempotency_key: childPayload.idempotency_key,
            input_data: projectionInput,
          });
        } catch (projectionError) {
          if (projection.id) await admin.from("calendar_event_projections").update({ status: "failed", last_error: { message: projectionError instanceof Error ? projectionError.message : "CAL01 dispatch failed" } }).eq("id", projection.id);
        }
      }));
      domainOutput = { ...authority, state: isCancel ? "meeting_cancelled" : "meeting_updated", calendar_event_id: eventId, projections: projectionTargets.length };
    } else if (actionType === "delegate_case" && body.case_id) {
      const { error } = await admin.from("cases").update({
        assigned_to: body.input_data?.assigned_to || null,
        department_id: body.input_data?.department_id || null,
        status: "delegated",
      }).eq("id", body.case_id).eq("organization_id", profile.organization_id);
      if (error) throw error;
      domainOutput = { ...authority, state: "delegated", assigned_to: body.input_data?.assigned_to || null };
    } else if (actionType === "connect_calendar" && isCalendarProvider(body.input_data?.provider)) {
      const ownerType = body.input_data.owner_type === "department" ? "department" : "personal";
      const state = await signState({
        user_id: user.id,
        org_id: profile.organization_id,
        provider: body.input_data.provider,
        owner_type: ownerType,
        department_id: ownerType === "department" ? String(body.input_data.department_id) : null,
      });
      const authorizeUrl = await buildAuthorizeUrl(body.input_data.provider, state);
      domainOutput = { ...authority, state: "oauth_redirect", provider: body.input_data.provider, authorize_url: authorizeUrl };
    } else if (actionType === "connect_mailbox" && isMailProvider(body.input_data?.provider)) {
      const ownerType = body.input_data.owner_type === "department" ? "department" : "personal";
      if (ownerType === "department") {
        const { data: department, error: departmentError } = await admin.from("departments")
          .select("id")
          .eq("id", body.input_data.department_id)
          .eq("organization_id", profile.organization_id)
          .maybeSingle();
        if (departmentError) throw departmentError;
        if (!department) return Response.json(
          { error: "El departamento no existe o no pertenece a tu organización." },
          { status: 404, headers: cors(req) },
        );
      }
      const state = await signMailState({
        user_id: user.id,
        org_id: profile.organization_id,
        provider: body.input_data.provider,
        owner_type: ownerType,
        department_id: body.input_data.department_id || null,
      });
      const authorizeUrl = await buildMailAuthorizeUrl(body.input_data.provider, state);
      domainOutput = { ...authority, state: "oauth_redirect", provider: body.input_data.provider, authorize_url: authorizeUrl };
    } else if (actionType === "disconnect_mailbox" && body.input_data?.connection_id) {
      const { data: mailbox, error: mailboxError } = await admin.from("email_connections")
        .select("id,owner_type,user_id,department_id,provider,refresh_token_encrypted")
        .eq("id", String(body.input_data.connection_id))
        .eq("organization_id", profile.organization_id)
        .maybeSingle();
      if (mailboxError) throw mailboxError;
      if (!mailbox) return Response.json(
        { error: "El buzón no existe o no pertenece a tu organización." },
        { status: 404, headers: cors(req) },
      );
      if (!canManageConnection({ userId: user.id, role: profile.role, departmentId: profile.department_id }, mailbox)) {
        return Response.json({ error: "Solo puedes desconectar tu buzón personal; los buzones departamentales requieren un administrador." }, { status: 403, headers: cors(req) });
      }
      const refreshToken = await decryptSecret(mailbox.refresh_token_encrypted).catch(() => null);
      if (refreshToken && isMailProvider(mailbox.provider)) {
        await revokeMailGrant(mailbox.provider, refreshToken);
      }
      const { error } = await admin.from("email_connections").update({
        status: "paused",
        sync_cursor: null,
        access_token_encrypted: null,
        refresh_token_encrypted: null,
        token_expires_at: null,
        oauth_scope: null,
      }).eq("id", mailbox.id).eq("organization_id", profile.organization_id);
      if (error) throw error;
      domainOutput = { ...authority, state: "disconnected", connection_id: mailbox.id };
    } else if (actionType === "disconnect_calendar" && body.input_data?.connection_id) {
      const refreshToken = await decryptSecret(calendarConnection?.refresh_token_encrypted).catch(() => null);
      if (refreshToken && calendarConnection && isCalendarProvider(calendarConnection.provider)) {
        await revokeGrant(calendarConnection.provider, refreshToken);
      }
      const { error } = await admin.from("calendar_connections").update({
        status: "paused",
        sync_cursor: null,
        access_token_encrypted: null,
        refresh_token_encrypted: null,
        token_expires_at: null,
        oauth_scope: null,
      }).eq("id", String(body.input_data.connection_id)).eq("organization_id", profile.organization_id);
      if (error) throw error;
      domainOutput = { ...authority, state: "disconnected", connection_id: body.input_data.connection_id };
    } else if (["verify_case", "resolve_case", "close_case"].includes(actionType) && body.case_id) {
      const statusByAction: Record<string, string> = { verify_case: "verified", resolve_case: "resolved", close_case: "closed" };
      const status = statusByAction[actionType];
      const { error } = await admin.from("cases").update({ status }).eq("id", body.case_id).eq("organization_id", profile.organization_id);
      if (error) throw error;
      if (actionType === "resolve_case") {
        const { error: followUpError } = await admin.from("follow_ups").update({
          status: "completed",
          completed_at: new Date().toISOString(),
          metadata: { workflow_execution_id: executionId, decision: authority },
        }).eq("case_id", body.case_id).eq("organization_id", profile.organization_id).eq("status", "pending");
        if (followUpError) throw followUpError;
      }
      domainOutput = { ...authority, state: status };
    }

    if (domainOutput) {
      const { error: completedActionError } = await admin
        .from("actions")
        .update({ status: "completed", output_data: domainOutput, completed_at: new Date().toISOString() })
        .eq("id", action.id)
        .eq("organization_id", profile.organization_id);
      if (completedActionError) throw completedActionError;
      await admin.from("workflow_executions").update({ status: "success", decision_id: decision.id, output_data: domainOutput, finished_at: new Date().toISOString() }).eq("id", executionId);
      await admin.from("workflow_events").insert({
        organization_id: profile.organization_id,
        workflow_execution_id: executionId,
        case_id: body.case_id || null,
        event_type: `function.${actionType}.completed`,
        event_data: domainOutput,
        idempotency_key: `${idempotencyKey}:completed`,
      });
      return Response.json({ action: { ...action, status: "completed" }, workflow_execution_id: executionId, authority: domainOutput }, { status: 202, headers: cors(req) });
    }

    try {
      const commandId = await createCommand(admin, {
        organization_id: profile.organization_id,
        action_id: action.id,
        decision_id: decision.id,
        workflow_code: targetWorkflowCode,
        command_type: actionType,
        payload: body.input_data || {},
        idempotency_key: `${idempotencyKey}:command`,
      });
      const result = await triggerWorkflow({
        action_id: action.id,
        approval_id: body.approval_id || undefined,
        requested_by: user.id,
        user_id: user.id,
        organization_id: profile.organization_id,
        case_id: body.case_id || null,
        action_type: actionType,
        command_id: commandId,
        decision_id: decision.id,
        workflow_code: targetWorkflowCode,
        request_id: requestId,
        correlation_id: correlationId,
        workflow_execution_id: executionId,
        idempotency_key: idempotencyKey,
        input_data: {
          ...(body.input_data || {}),
          ...(targetWorkflowCode === "COMMAND01" ? { confirmed: true } : {}),
        },
      });
      await admin.from("commands").update({ status: "dispatched" }).eq("id", commandId);
      const { error: queuedActionError } = await admin
        .from("actions")
        .update({ status: "queued" })
        .eq("id", action.id)
        .eq("organization_id", profile.organization_id)
        .is("started_at", null);
      if (queuedActionError) throw queuedActionError;
      const { data: finishedAction } = await admin
        .from("actions")
        .select("id,status,action_type,workflow_id,workflow_name,input_data,output_data,created_at,started_at")
        .eq("id", action.id)
        .eq("organization_id", profile.organization_id)
        .maybeSingle();
      const responseAction = finishedAction && !["pending", "queued"].includes(String(finishedAction.status))
        ? finishedAction
        : { ...action, status: "queued", output_data: finishedAction?.output_data || null };
      const createdCase = responseAction.output_data && typeof responseAction.output_data === "object"
        ? (responseAction.output_data as Record<string, unknown>).case || null
        : null;
      return Response.json({ action: responseAction, case: createdCase,
        workflow_execution_id: executionId, n8n: result },
        { status: 202, headers: cors(req) });
    } catch (error) {
      await admin.from("workflow_executions").update({ status: "failed", error_data: { code: error instanceof Error ? error.message : "WORKFLOW_FAILED" }, finished_at: new Date().toISOString() }).eq("id", executionId);
      await admin
        .from("actions")
        .update({ status: "failed", error_data: { code: error instanceof Error ? error.message : "WORKFLOW_FAILED" }, completed_at: new Date().toISOString() })
        .eq("id", action.id)
        .eq("organization_id", profile.organization_id);
      return Response.json({ action: { ...action, status: "failed" }, workflow_execution_id: executionId, error: "No se pudo iniciar el workflow de la acción" },
        { status: 503, headers: cors(req) });
    }
  } catch (error) {
    const errorCode = error instanceof Error ? error.message : "UNKNOWN_ERROR";
    console.error("actions.error", { code: errorCode, stack: error instanceof Error ? error.stack?.slice(0, 600) : String(error).slice(0, 400) });
    const status = errorCode === "UNAUTHORIZED" ? 401 : errorCode === "AUTH_SERVICE_UNAVAILABLE" ? 503 : 500;
    const message = status === 401
      ? "No autorizado"
      : status === 503
        ? "El servicio de autenticación está temporalmente no disponible. Inténtalo de nuevo."
        : `No se pudo crear la acción (${errorCode.slice(0, 160)})`;
    return Response.json({ error: message }, { status, headers: cors(req) });
  }
});
