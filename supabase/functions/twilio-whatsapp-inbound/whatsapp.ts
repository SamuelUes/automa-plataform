export const WHATSAPP_MEDIA_MAX_BYTES = 16 * 1024 * 1024;
export const WHATSAPP_MEDIA_MAX_COUNT = 5;

const acceptedMediaTypes = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/json",
  "image/jpeg",
  "image/png",
  "image/webp",
  "text/csv",
  "text/plain",
  "text/xml",
  "application/xml",
]);

export type TwilioInboundMedia = {
  media_sid: string;
  url: string;
  content_type: string;
  original_name: string;
};

export type TwilioInboundMessage = {
  from: string;
  body: string;
  message_sid: string;
  media: TwilioInboundMedia[];
  interactive_response: { button_text: string | null; button_payload: string | null } | null;
};

export function normalizeWhatsAppPhone(value: string) {
  const compact = value.trim().replace(/[\s()-]/g, "");
  const digits = compact.replace(/^whatsapp:/i, "");
  const normalized = digits.startsWith("+") ? digits : `+${digits}`;
  return /^\+[1-9]\d{7,14}$/.test(normalized) ? `whatsapp:${normalized}` : null;
}

function mediaExtension(contentType: string) {
  const extensions: Record<string, string> = {
    "application/json": "json",
    "application/msword": "doc",
    "application/pdf": "pdf",
    "application/vnd.ms-excel": "xls",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "text/csv": "csv",
    "text/plain": "txt",
    "text/xml": "xml",
    "application/xml": "xml",
  };
  return extensions[contentType];
}

function parseMediaUrl(value: string, accountSid: string, messageSid: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("INVALID_TWILIO_MEDIA_URL");
  }
  const segments = url.pathname.split("/").filter(Boolean);
  const mediaSid = segments.at(-1) || "";
  if (url.protocol !== "https:" || url.hostname !== "api.twilio.com" || url.port || url.username || url.password || url.search || url.hash
    || segments.length !== 7 || segments[0] !== "2010-04-01" || segments[1] !== "Accounts" || segments[2] !== accountSid
    || segments[3] !== "Messages" || segments[4] !== messageSid || segments[5] !== "Media" || !/^ME[a-f0-9]{32}$/i.test(mediaSid)) {
    throw new Error("INVALID_TWILIO_MEDIA_URL");
  }
  return mediaSid;
}

export function parseTwilioInboundMessage(params: Record<string, string>, accountSid?: string): TwilioInboundMessage {
  const from = normalizeWhatsAppPhone(params.From || "");
  const messageSid = (params.MessageSid || "").trim();
  const numMedia = Number(params.NumMedia || "0");
  if (!from || !/^SM[a-f0-9]{32}$/i.test(messageSid) || !Number.isInteger(numMedia) || numMedia < 0 || numMedia > WHATSAPP_MEDIA_MAX_COUNT
    || numMedia > 0 && !/^AC[a-f0-9]{32}$/i.test(accountSid || "")) {
    throw new Error("INVALID_TWILIO_MESSAGE");
  }

  const media: TwilioInboundMedia[] = [];
  for (let index = 0; index < numMedia; index += 1) {
    if (!accountSid) throw new Error("TWILIO_ACCOUNT_SID_NOT_CONFIGURED");
    const contentType = (params[`MediaContentType${index}`] || "").split(";")[0].trim().toLowerCase();
    const url = params[`MediaUrl${index}`] || "";
    if (!acceptedMediaTypes.has(contentType)) throw new Error("UNSUPPORTED_WHATSAPP_MEDIA_TYPE");
    const mediaSid = parseMediaUrl(url, accountSid, messageSid);
    media.push({ media_sid: mediaSid, url, content_type: contentType, original_name: `whatsapp-${mediaSid}.${mediaExtension(contentType)}` });
  }

  const buttonText = (params.ButtonText || "").trim() || null;
  const buttonPayload = (params.ButtonPayload || "").trim() || null;
  const body = (params.Body || buttonPayload || buttonText || "").trim();
  if (!body && media.length === 0) throw new Error("EMPTY_TWILIO_MESSAGE");
  return {
    from,
    body,
    message_sid: messageSid,
    media,
    interactive_response: buttonText || buttonPayload ? { button_text: buttonText, button_payload: buttonPayload } : null,
  };
}

export function whatsappConfirmationSubmission(
  text: string,
  tasks: Array<{ plan_id: string; task_id: string; action_type: string | null; confirmation_challenge: string | null; confirmation_expires_at: string | null }>,
  now = Date.now(),
) {
  const decisionToken = text.trim().toLowerCase();
  const decision = ["confirmar", "confirm", "sí", "si", "yes"].includes(decisionToken)
    ? "confirm"
    : ["rechazar", "rechazo", "cancelar", "reject", "no"].includes(decisionToken) ? "reject" : null;
  if (!decision) return null;
  const pending = tasks.filter((task) => task.confirmation_challenge
    && (!task.confirmation_expires_at || Date.parse(task.confirmation_expires_at) > now));
  if (pending.length !== 1) return null;
  const task = pending[0];
  const parentRequestId = task.plan_id.startsWith("assistant:") ? task.plan_id.slice("assistant:".length) : undefined;
  return {
    type: "assistant_form_submission",
    decision,
    action: task.action_type || undefined,
    input_data: {
      plan_id: task.plan_id,
      task_id: task.task_id,
      confirmation_challenge: task.confirmation_challenge,
    },
    ...(parentRequestId ? { parent_request_id: parentRequestId } : {}),
    parent_plan_id: task.plan_id,
  };
}

export function whatsappDeliveryMode(sourceChannel: unknown, lastActivityAt: unknown, now = Date.now()) {
  if (sourceChannel !== "whatsapp") return "none" as const;
  const activityAt = typeof lastActivityAt === "string" ? Date.parse(lastActivityAt) : Number.NaN;
  return Number.isFinite(activityAt) && now >= activityAt && now - activityAt < 24 * 60 * 60 * 1000 ? "session" as const : "template" as const;
}

export function whatsappTemplateSummary(value: string) {
  const summary = value
    .replace(/(?:\r?\n)+Abrir el documento en la plataforma:\s*https:\/\/\S+/gi, " ")
    .replace(/https:\/\/\S+/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
  return summary || "Tu solicitud terminó.";
}

export function publicAppUrl(value: string) {
  for (const candidate of value.split(",").map((entry) => entry.trim()).filter(Boolean)) {
    try {
      const base = new URL(candidate);
      if (base.protocol === "https:" && !base.username && !base.password && !base.search && !base.hash) {
        return `${base.origin}${base.pathname.replace(/\/+$/, "")}`;
      }
    } catch {}
  }
  return null;
}

export function authenticatedConversationUrl(appUrl: string, conversationId: string) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const base = publicAppUrl(appUrl);
  if (!base || !uuid.test(conversationId)) return null;
  return `${base}/assistant/${encodeURIComponent(conversationId)}`;
}

export function authenticatedCreationUrl(appUrl: string, conversationId: string, creationId: string) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const conversationUrl = authenticatedConversationUrl(appUrl, conversationId);
  if (!conversationUrl || !uuid.test(creationId)) return null;
  return `${conversationUrl}?creation=${encodeURIComponent(creationId)}`;
}

export async function readTwilioMedia(response: Response, expectedContentType: string) {
  if (!response.ok) throw new Error(`TWILIO_MEDIA_HTTP_${response.status}`);
  const responseType = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (responseType !== expectedContentType || !acceptedMediaTypes.has(responseType)) throw new Error("TWILIO_MEDIA_CONTENT_TYPE_MISMATCH");
  const declaredLength = Number(response.headers.get("content-length") || 0);
  if (declaredLength > WHATSAPP_MEDIA_MAX_BYTES) throw new Error("WHATSAPP_MEDIA_TOO_LARGE");
  if (!response.body) throw new Error("TWILIO_MEDIA_EMPTY");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > WHATSAPP_MEDIA_MAX_BYTES) {
      await reader.cancel();
      throw new Error("WHATSAPP_MEDIA_TOO_LARGE");
    }
    chunks.push(value);
  }
  if (!total) throw new Error("TWILIO_MEDIA_EMPTY");
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}
