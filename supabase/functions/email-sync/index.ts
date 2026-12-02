declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};

// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- TypeScript and Deno resolve URL imports differently.
// @ts-ignore Deno resolves URL imports at Edge Function runtime.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { cors } from "../_shared/cors.ts";
import { timingSafeEqual } from "../_shared/secrets.ts";
import { decryptSecret, encryptSecret } from "../_shared/calendarCrypto.ts";
import { isMailProvider, refreshMailAccessToken } from "../_shared/emailOAuth.ts";
import { buildGmailRawMessage, sendGraphMail, sendGraphWithAttachments } from "../_shared/email-attachment-delivery.ts";
import { loadAuthorizedEmailAttachments } from "../_shared/email-attachment-authorization.ts";
import { MANISA_EMAIL_TEMPLATE, MANISA_LOGO_CONTENT_ID, renderManisaEmail } from "../_shared/manisa-email-template.ts";
import { MANISA_LOGO_BASE64 } from "../_shared/manisa-logo.ts";
import type { AdminClient } from "../_shared/integration.ts";

const MAX_MESSAGES_PER_RUN = 25;

type NormalizedMessage = {
  external_message_id: string;
  internet_message_id: string | null;
  conversation_id: string | null;
  subject: string;
  body_text: string;
  body_html: string;
  received_at: string;
  sender: { email: string; name: string };
  recipients: string[];
  cc: string[];
  has_attachments: boolean;
  categories: string[];
};

function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.slice(0, max) : "";
}

function decodeHtmlEntities(value: string): string {
  return value.replace(/&(?:amp|lt|gt|quot|apos|nbsp);|&#(?:x[0-9a-f]+|[0-9]+);/gi, (entity) => {
    const named: Record<string, string> = {
      "&amp;": "&",
      "&lt;": "<",
      "&gt;": ">",
      "&quot;": '"',
      "&apos;": "'",
      "&nbsp;": "\u00a0",
    };
    const normalized = entity.toLowerCase();
    if (named[normalized]) return named[normalized];
    const numeric = normalized.startsWith("&#x")
      ? Number.parseInt(normalized.slice(3, -1), 16)
      : Number.parseInt(normalized.slice(2, -1), 10);
    return Number.isFinite(numeric) ? String.fromCodePoint(numeric) : entity;
  });
}

function decodeBase64Url(value: string): string {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function encodeBase64Url(value: string): string {
  return btoa(String.fromCharCode(...new TextEncoder().encode(value)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function providerGet(url: string, accessToken: string): Promise<Record<string, unknown>> {
  const response = await fetch(url, { headers: { authorization: `Bearer ${accessToken}` } });
  const data = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    const detail = typeof (data.error as Record<string, unknown>)?.message === "string"
      ? String((data.error as Record<string, unknown>).message)
      : `HTTP_${response.status}`;
    throw new Error(`PROVIDER_READ_FAILED:${detail.slice(0, 200)}`);
  }
  return data;
}

async function providerPost(url: string, accessToken: string, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  const response = await fetch(url, {
    method: "POST",
    headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    const detail = typeof (data.error as Record<string, unknown>)?.message === "string"
      ? String((data.error as Record<string, unknown>).message)
      : `HTTP_${response.status}`;
    throw new Error(`PROVIDER_SEND_FAILED:${detail.slice(0, 200)}`);
  }
  return data;
}

async function resolveAccessToken(admin: AdminClient, connection: Record<string, unknown>): Promise<string> {
  const accessToken = await decryptSecret(connection.access_token_encrypted as string | null);
  const expiresAt = connection.token_expires_at as string | null;
  const needsRefresh = !accessToken || !expiresAt || Date.parse(expiresAt) < Date.now() + 60_000;
  if (!needsRefresh) return accessToken;
  const refreshToken = await decryptSecret(connection.refresh_token_encrypted as string | null);
  if (!refreshToken) {
    await admin.from("email_connections").update({
      status: "error",
      last_error: { code: "no_refresh_token", message: "La conexión no tiene refresh token; vuelve a conectarla." },
    }).eq("id", connection.id as string);
    throw new Error("CONNECTION_REAUTHORIZATION_REQUIRED");
  }
  try {
    const refreshed = await refreshMailAccessToken(connection.provider as "google" | "microsoft", refreshToken);
    const nextRefreshToken = refreshed.refresh_token || refreshToken;
    const nextExpiresAt = new Date(Date.now() + refreshed.expires_in * 1000).toISOString();
    const { error: updateError } = await admin.from("email_connections").update({
      access_token_encrypted: await encryptSecret(refreshed.access_token),
      refresh_token_encrypted: await encryptSecret(nextRefreshToken),
      token_expires_at: nextExpiresAt,
      oauth_scope: refreshed.scope || (connection.oauth_scope as string | null),
      last_error: null,
    }).eq("id", connection.id as string);
    if (updateError) throw updateError;
    return refreshed.access_token;
  } catch (refreshError) {
    if (refreshError instanceof Error && refreshError.message.startsWith("CONNECTION_REAUTHORIZATION_REQUIRED")) throw refreshError;
    const code = refreshError instanceof Error ? refreshError.message : "refresh_failed";
    const invalidGrant = code.includes("invalid_grant") || code.includes("invalid_client");
    await admin.from("email_connections").update({
      ...(invalidGrant ? { status: "error" } : {}),
      last_error: { code: code.slice(0, 200), message: "No se pudo refrescar el token OAuth." },
    }).eq("id", connection.id as string);
    throw new Error(`TOKEN_REFRESH_FAILED:${code.slice(0, 200)}`);
  }
}

function normalizeGraphMessage(raw: Record<string, unknown>): NormalizedMessage | null {
  const id = text(raw.id, 512);
  if (!id) return null;
  const from = (raw.from && typeof raw.from === "object" ? (raw.from as Record<string, unknown>).emailAddress : null) as Record<string, unknown> | null;
  const body = (raw.body && typeof raw.body === "object" ? raw.body : {}) as Record<string, unknown>;
  const isHtml = body.contentType === "html";
  const bodyContent = typeof body.content === "string" ? body.content : "";
  return {
    external_message_id: id,
    internet_message_id: text(raw.internetMessageId, 512) || null,
    conversation_id: text(raw.conversationId, 128) || null,
    subject: text(raw.subject, 500) || "(sin asunto)",
    body_text: text(raw.bodyPreview, 8000) || (isHtml ? "" : bodyContent),
    body_html: isHtml ? bodyContent : "",
    received_at: typeof raw.receivedDateTime === "string" ? raw.receivedDateTime : new Date().toISOString(),
    sender: {
      email: typeof from?.address === "string" ? from.address : "",
      name: typeof from?.name === "string" ? from.name : "",
    },
    recipients: Array.isArray(raw.toRecipients)
      ? (raw.toRecipients as Array<Record<string, unknown>>).map((entry) => String((entry?.emailAddress as Record<string, unknown>)?.address || "")).filter(Boolean)
      : [],
    cc: Array.isArray(raw.ccRecipients)
      ? (raw.ccRecipients as Array<Record<string, unknown>>).map((entry) => String((entry?.emailAddress as Record<string, unknown>)?.address || "")).filter(Boolean)
      : [],
    has_attachments: raw.hasAttachments === true,
    categories: Array.isArray(raw.categories) ? (raw.categories as unknown[]).map(String).slice(0, 20) : [],
  };
}

function gmailHeader(headers: Array<Record<string, unknown>>, name: string): string {
  const match = headers.find((entry) => String(entry.name || "").toLowerCase() === name);
  return typeof match?.value === "string" ? match.value : "";
}

function gmailBodyParts(payload: Record<string, unknown>): { text: string; html: string; textRaw: string; htmlRaw: string } {
  const body = (payload.body && typeof payload.body === "object" ? payload.body : {}) as Record<string, unknown>;
  let textData = payload.mimeType === "text/plain" && typeof body.data === "string" ? body.data : "";
  let htmlData = payload.mimeType === "text/html" && typeof body.data === "string" ? body.data : "";
  const parts = Array.isArray(payload.parts) ? payload.parts as Array<Record<string, unknown>> : [];
  for (const part of parts) {
    const partBody = (part.body && typeof part.body === "object" ? part.body : {}) as Record<string, unknown>;
    if (part.mimeType === "text/plain" && typeof partBody.data === "string" && !textData) textData = partBody.data;
    if (part.mimeType === "text/html" && typeof partBody.data === "string" && !htmlData) htmlData = partBody.data;
    if (Array.isArray(part.parts) && (!textData || !htmlData)) {
      const nested = gmailBodyParts(part);
      if (!textData) textData = nested.textRaw;
      if (!htmlData) htmlData = nested.htmlRaw;
    }
  }
  return {
    text: textData ? decodeBase64Url(textData) : "",
    html: htmlData ? decodeBase64Url(htmlData) : "",
    textRaw: textData,
    htmlRaw: htmlData,
  };
}

function normalizeGmailMessage(raw: Record<string, unknown>): NormalizedMessage | null {
  const id = text(raw.id, 512);
  if (!id) return null;
  const payload = (raw.payload && typeof raw.payload === "object" ? raw.payload : {}) as Record<string, unknown>;
  const headers = Array.isArray(payload.headers) ? payload.headers as Array<Record<string, unknown>> : [];
  const bodies = gmailBodyParts(payload);
  const from = gmailHeader(headers, "from");
  const emailMatch = from.match(/<([^>]+)>/);
  const senderEmail = emailMatch ? emailMatch[1] : from;
  const senderName = emailMatch ? from.split("<")[0].replace(/"/g, "").trim() : "";
  return {
    external_message_id: id,
    internet_message_id: gmailHeader(headers, "message-id") || null,
    conversation_id: text(raw.threadId, 128) || null,
    subject: gmailHeader(headers, "subject") || "(sin asunto)",
    body_text: bodies.text || text(raw.snippet, 8000),
    body_html: bodies.html,
    received_at: typeof raw.internalDate === "string" || typeof raw.internalDate === "number"
      ? new Date(Number(raw.internalDate)).toISOString()
      : new Date().toISOString(),
    sender: { email: senderEmail, name: senderName || senderEmail },
    recipients: gmailHeader(headers, "to").split(",").map((value) => value.trim()).filter((value) => value.includes("@")),
    cc: gmailHeader(headers, "cc").split(",").map((value) => value.trim()).filter((value) => value.includes("@")),
    has_attachments: Array.isArray(payload.parts)
      ? (payload.parts as Array<Record<string, unknown>>).some((part) => text(part.filename, 300) !== "")
      : false,
    categories: [],
  };
}

async function fetchGraphInbox(accessToken: string, sharedMailbox: string | null = null): Promise<NormalizedMessage[]> {
  const select = "id,internetMessageId,conversationId,subject,body,bodyPreview,from,toRecipients,ccRecipients,receivedDateTime,hasAttachments,categories";
  const mailboxPath = sharedMailbox
    ? `users/${encodeURIComponent(sharedMailbox)}`
    : "me";
  const url = `https://graph.microsoft.com/v1.0/${mailboxPath}/mailFolders/inbox/messages?$top=${MAX_MESSAGES_PER_RUN}&$orderby=receivedDateTime desc&$select=${encodeURIComponent(select)}`;
  const data = await providerGet(url, accessToken);
  const rows = Array.isArray(data.value) ? data.value as Array<Record<string, unknown>> : [];
  return rows.map(normalizeGraphMessage).filter((row): row is NormalizedMessage => row !== null);
}

async function fetchGmailInbox(accessToken: string): Promise<NormalizedMessage[]> {
  const listParams = new URLSearchParams({ maxResults: String(MAX_MESSAGES_PER_RUN), q: "newer_than:3d in:inbox" });
  const list = await providerGet(`https://gmail.googleapis.com/gmail/v1/users/me/messages?${listParams.toString()}`, accessToken);
  const references = Array.isArray(list.messages) ? list.messages as Array<{ id?: unknown }> : [];
  const messages: NormalizedMessage[] = [];
  for (const reference of references.slice(0, MAX_MESSAGES_PER_RUN)) {
    if (typeof reference.id !== "string" || !reference.id) continue;
    const detail = await providerGet(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(reference.id)}?format=full`, accessToken);
    const normalized = normalizeGmailMessage(detail);
    if (normalized) messages.push(normalized);
  }
  return messages;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });

  const expectedSecret = Deno.env.get("N8N_WEBHOOK_SECRET");
  const ingressSecret = Deno.env.get("N8N_INGRESS_SECRET");
  const suppliedSecret = req.headers.get("x-n8n-webhook-secret") || req.headers.get("x-prologistica-secret");
  if ((!expectedSecret || !timingSafeEqual(suppliedSecret, expectedSecret)) && (!ingressSecret || !timingSafeEqual(suppliedSecret, ingressSecret))) {
    return Response.json({ error: "Webhook no autorizado" }, { status: 401, headers: cors(req) });
  }

  try {
    const body = await req.json();
    const operation = body.operation;
    if (!["token", "connection", "intake", "send"].includes(operation)) {
      return Response.json({ error: "operation debe ser token, connection, intake o send." }, { status: 422, headers: cors(req) });
    }
    if (!isUuid(body.connection_id) || !isUuid(body.organization_id)) {
      return Response.json({ error: "connection_id y organization_id son obligatorios." }, { status: 422, headers: cors(req) });
    }

    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    if (!serviceKey || !supabaseUrl) throw new Error("SUPABASE_ADMIN_NOT_CONFIGURED");
    const admin = createClient(supabaseUrl, serviceKey);

    const { data: connection, error: connectionError } = await admin
      .from("email_connections")
      .select("id,organization_id,owner_type,user_id,department_id,status,provider,access_token_encrypted,refresh_token_encrypted,token_expires_at,oauth_scope,sync_cursor,provider_account_email")
      .eq("id", body.connection_id)
      .maybeSingle();
    if (connectionError) throw connectionError;
    if (!connection || connection.organization_id !== body.organization_id) {
      return Response.json({ error: "Conexión de buzón no encontrada." }, { status: 404, headers: cors(req) });
    }
    if (!isMailProvider(connection.provider)) {
      return Response.json({ error: "Proveedor de conexión no soportado." }, { status: 422, headers: cors(req) });
    }

    if (operation === "token") {
      if (connection.status !== "active") {
        return Response.json({ error: `La conexión no está activa (estado: ${connection.status}).` }, { status: 409, headers: cors(req) });
      }
      const accessToken = await resolveAccessToken(admin, connection);
      return Response.json({ access_token: accessToken, provider: connection.provider }, { headers: cors(req) });
    }

    if (operation === "connection") {
      const update: Record<string, unknown> = {};
      if (typeof body.status === "string" && ["pending", "active", "paused", "error"].includes(body.status)) {
        update.status = body.status;
        if (body.status === "active" && body.last_error === undefined) update.last_error = null;
      }
      if (typeof body.sync_cursor === "string") update.sync_cursor = text(body.sync_cursor, 1024);
      if (typeof body.provider_account_email === "string") update.provider_account_email = text(body.provider_account_email, 320);
      if (body.last_error !== undefined) update.last_error = body.last_error && typeof body.last_error === "object" ? body.last_error : null;
      if (body.touch_last_synced_at === true) update.last_synced_at = new Date().toISOString();
      if (Object.keys(update).length === 0) {
        return Response.json({ error: "Sin campos válidos para actualizar la conexión." }, { status: 422, headers: cors(req) });
      }
      const { error } = await admin.from("email_connections").update(update)
        .eq("id", connection.id).eq("organization_id", body.organization_id);
      if (error) throw error;
      const batchKey = typeof body.idempotency_key === "string" && body.idempotency_key.trim()
        ? body.idempotency_key.trim().slice(0, 200)
        : null;
      if (batchKey) {
        await admin.from("workflow_events").insert({
          organization_id: body.organization_id,
          event_type: "email.connection.updated",
          event_data: { connection_id: connection.id, update },
          idempotency_key: batchKey,
        });
      }
      return Response.json({ success: true, connection_id: connection.id, update }, { headers: cors(req) });
    }

    if (operation === "intake") {
      if (connection.status !== "active") {
        return Response.json({ error: `La conexión no está activa (estado: ${connection.status}).` }, { status: 409, headers: cors(req) });
      }
      const accessToken = await resolveAccessToken(admin, connection);
      // Department mailboxes on Microsoft are shared mailboxes: the OAuth grant
      // belongs to the authorizing user, but the inbox to read is the
      // department's declared address (requires Full Access delegation).
      let sharedMailbox: string | null = null;
      if (connection.owner_type === "department" && connection.department_id) {
        const { data: department } = await admin.from("departments")
          .select("email")
          .eq("id", connection.department_id)
          .maybeSingle();
        if (department?.email) sharedMailbox = String(department.email);
      }
      const messages = connection.provider === "google"
        ? await fetchGmailInbox(accessToken)
        : await fetchGraphInbox(accessToken, sharedMailbox);
      const { data: existingRows } = await admin.from("emails")
        .select("external_message_id")
        .eq("organization_id", connection.organization_id)
        .limit(2000);
      const existing = new Set((existingRows || []).map((row: { external_message_id: string }) => row.external_message_id));
      const created: string[] = [];
      for (const message of messages) {
        if (existing.has(message.external_message_id)) continue;
        // Plain insert: uq_email_external_message is a PARTIAL unique index
        // (WHERE external_message_id IS NOT NULL), which Postgres cannot use
        // for ON CONFLICT inference. A duplicate (same message reaching two
        // mailboxes of the org) surfaces as 23505 and is skipped.
        const { data: inserted, error: insertError } = await admin.from("emails").insert({
          organization_id: connection.organization_id,
          email_connection_id: connection.id,
          department_id: connection.owner_type === "department" ? connection.department_id : null,
          external_message_id: message.external_message_id,
          direction: "inbound",
          sender: message.sender,
          recipients: message.recipients,
          cc: message.cc,
          subject: message.subject,
          body_text: message.body_text,
          body_html: message.body_html || null,
          received_at: message.received_at,
          metadata: {
            title: message.subject,
            mailbox: connection.provider_account_email,
            owner_type: connection.owner_type,
            has_attachments: message.has_attachments,
            categories: message.categories,
            conversation_id: message.conversation_id,
          },
        }).select("id").maybeSingle();
        if (insertError && insertError.code !== "23505") throw insertError;
        if (inserted?.id) created.push(inserted.id);
      }
      await admin.from("email_connections").update({ last_synced_at: new Date().toISOString(), last_error: null })
        .eq("id", connection.id);
      return Response.json({ created: created.length, email_ids: created }, { headers: cors(req) });
    }

    if (operation === "send") {
      if (connection.owner_type !== "personal") {
        return Response.json({ error: "Los buzones de departamento son de solo lectura; envía desde un buzón personal." }, { status: 409, headers: cors(req) });
      }
      const input = body.input_data && typeof body.input_data === "object" ? body.input_data as Record<string, unknown> : {};
      if (typeof body.idempotency_key !== "string" || !body.idempotency_key.trim()) {
        return Response.json({ error: "Se requiere la acción autorizada para enviar el correo." }, { status: 422, headers: cors(req) });
      }
      const { data: action, error: actionError } = await admin.from("actions")
        .select("id,input_data,decision_id").eq("organization_id", body.organization_id)
        .eq("action_type", "send_email").eq("idempotency_key", body.idempotency_key).maybeSingle();
      if (actionError) throw actionError;
      if (!action) return Response.json({ error: "No se encontró la acción de envío." }, { status: 403, headers: cors(req) });
      const actionInput = action.input_data as Record<string, unknown>;
      const authorizedInput = actionInput?.payload as Record<string, unknown> | undefined;
      if (!authorizedInput || typeof authorizedInput !== "object") throw new Error("EMAIL_ACTION_INVALID");
      let authorized = false;
      if (authorizedInput.attachments !== undefined || authorizedInput.email_template !== undefined) {
        const { data: decision, error: decisionError } = await admin.from("authority_decisions")
          .select("authorized").eq("id", action.decision_id).eq("action_id", action.id)
          .eq("organization_id", body.organization_id).maybeSingle();
        if (decisionError) throw decisionError;
        authorized = decision?.authorized === true;
      }
      const attachments = await loadAuthorizedEmailAttachments(authorizedInput, input, body.organization_id, body.connection_id, authorized, async (path) => {
        const { data, error } = await admin.storage.from("email-send-attachments").download(path);
        if (error || !data) throw new Error("EMAIL_ATTACHMENT_UNAVAILABLE");
        return new Uint8Array(await data.arrayBuffer());
      });
      const destination = text(input.destination, 2000);
      const subject = text(input.subject, 500);
      const rawMessageBody = text(input.body || input.message, 100000);
      const format = input.format === "html" ? "html" : "text";
      if (authorizedInput.email_template !== undefined && authorizedInput.email_template !== MANISA_EMAIL_TEMPLATE) throw new Error("EMAIL_TEMPLATE_INVALID");
      const useManisa = authorizedInput.email_template === MANISA_EMAIL_TEMPLATE;
      const messageBody = format === "html" && !useManisa ? decodeHtmlEntities(rawMessageBody) : rawMessageBody;
      if (!destination || !subject || !messageBody) {
        return Response.json({ error: "destination, subject y body son obligatorios para enviar." }, { status: 422, headers: cors(req) });
      }
      const accessToken = await resolveAccessToken(admin, connection);
      const parseAddresses = (value: unknown) => text(value, 2000).split(/[;,]/).map((entry) => entry.trim()).filter((entry) => entry.includes("@"));
      const recipients = parseAddresses(destination);
      const ccRecipients = parseAddresses(input.cc);
      const bccRecipients = parseAddresses(input.bcc);
      if (!recipients.length) throw new Error("NO_VALID_RECIPIENTS");
      const deliveryBody = useManisa ? renderManisaEmail(messageBody, format, `cid:${MANISA_LOGO_CONTENT_ID}`) : messageBody;
      const deliveryFormat = useManisa ? "html" : format;
      const inlineLogo = useManisa ? {
        name: "manisa-logo.png",
        contentType: "image/png",
        contentId: MANISA_LOGO_CONTENT_ID,
        bytes: Uint8Array.from(atob(MANISA_LOGO_BASE64), (character) => character.charCodeAt(0)),
      } : undefined;
      let externalId = "";
      if (connection.provider === "google") {
        const boundary = "prologistica-mime-" + crypto.randomUUID();
        const htmlPart = `--${boundary}\r\nContent-Type: text/html; charset="UTF-8"\r\n\r\n${deliveryBody}`;
        const textPart = `--${boundary}\r\nContent-Type: text/plain; charset="UTF-8"\r\n\r\n${deliveryBody}`;
        const lines = [
          `To: ${recipients.join(", ")}`,
          ...(ccRecipients.length ? [`Cc: ${ccRecipients.join(", ")}`] : []),
          ...(bccRecipients.length ? [`Bcc: ${bccRecipients.join(", ")}`] : []),
          `Subject: ${subject.replace(/\r?\n/g, " ")}`,
          "MIME-Version: 1.0",
          `Content-Type: multipart/alternative; boundary="${boundary}"`,
          "",
          deliveryFormat === "html" ? htmlPart : textPart,
          `--${boundary}--`,
        ];
        const raw = attachments.length || inlineLogo
          ? buildGmailRawMessage({ to: recipients, cc: ccRecipients, bcc: bccRecipients, subject, body: deliveryBody, format: deliveryFormat, ...(useManisa && format === "text" ? { textBody: messageBody } : {}) }, attachments, boundary, inlineLogo)
          : encodeBase64Url(lines.join("\r\n"));
        const data = await providerPost("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", accessToken, { raw });
        externalId = typeof data.id === "string" ? data.id : "gmail:sent";
      } else if (attachments.length) {
        externalId = await sendGraphWithAttachments(fetch, accessToken, {
          to: recipients, cc: ccRecipients, bcc: bccRecipients, subject, body: deliveryBody, format: deliveryFormat,
        }, attachments, inlineLogo);
      } else {
        externalId = await sendGraphMail(fetch, accessToken, {
          to: recipients, cc: ccRecipients, bcc: bccRecipients, subject, body: deliveryBody, format: deliveryFormat,
        }, inlineLogo);
      }
      await admin.from("emails").insert({
        organization_id: connection.organization_id,
        email_connection_id: connection.id,
        direction: "outbound",
        sender: { email: connection.provider_account_email || "", name: connection.provider_account_email || "" },
        recipients,
        cc: ccRecipients,
        subject,
        body_text: format === "html" ? messageBody.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : messageBody,
        body_html: deliveryFormat === "html" ? deliveryBody : null,
        has_attachments: attachments.length > 0,
        received_at: new Date().toISOString(),
        sent_at: new Date().toISOString(),
        metadata: { source: "pe07_delivery", mailbox: connection.provider_account_email, owner_type: connection.owner_type },
      });
      return Response.json({ sent: true, external_id: externalId, recipients }, { headers: cors(req) });
    }

    return Response.json({ error: "operation no soportada." }, { status: 422, headers: cors(req) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "email_sync_failed";
    return Response.json({ error: message.slice(0, 300) }, { status: 500, headers: cors(req) });
  }
});
