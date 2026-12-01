export const MAX_EMAIL_ATTACHMENTS_BYTES = 10 * 1024 * 1024;
const GRAPH_SIMPLE_ATTACHMENT_LIMIT = 3 * 1024 * 1024;
const GRAPH_CHUNK_BYTES = 10 * 320 * 1024;

export type EmailAttachment = {
  name: string;
  contentType: string;
  bytes: Uint8Array;
};

export type InlineEmailImage = EmailAttachment & { contentId: string };

export type OutboundEmail = {
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  body: string;
  format: "text" | "html";
  textBody?: string;
};

function base64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function utf8Base64(value: string): string {
  return base64(new TextEncoder().encode(value));
}

export function validateEmailAttachments(attachments: EmailAttachment[]): void {
  if (attachments.length > 20) throw new Error("EMAIL_ATTACHMENTS_TOO_MANY");
  let total = 0;
  for (const attachment of attachments) {
    if (!attachment.name.trim() || attachment.name.length > 255 || /[\r\n\0]/.test(attachment.name)) {
      throw new Error("EMAIL_ATTACHMENT_INVALID_NAME");
    }
    if (!/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(attachment.contentType)) {
      throw new Error("EMAIL_ATTACHMENT_INVALID_CONTENT_TYPE");
    }
    if (!(attachment.bytes instanceof Uint8Array) || attachment.bytes.length === 0) {
      throw new Error("EMAIL_ATTACHMENT_EMPTY");
    }
    total += attachment.bytes.length;
  }
  if (total > MAX_EMAIL_ATTACHMENTS_BYTES) throw new Error("EMAIL_ATTACHMENTS_TOO_LARGE");
}

function safeAddress(address: string): string {
  if (!address || /[\r\n\0]/.test(address)) throw new Error("EMAIL_INVALID_ADDRESS");
  return address;
}

function encodedHeader(value: string): string {
  if (/[\r\n\0]/.test(value)) throw new Error("EMAIL_INVALID_HEADER");
  const chunks: string[] = [];
  let chunk = "";
  let size = 0;
  for (const character of value) {
    const length = new TextEncoder().encode(character).length;
    if (size + length > 42) {
      chunks.push(chunk);
      chunk = "";
      size = 0;
    }
    chunk += character;
    size += length;
  }
  if (chunk || !chunks.length) chunks.push(chunk);
  return chunks.map((part) => `=?UTF-8?B?${utf8Base64(part)}?=`).join("\r\n ");
}

function wrappedBase64(bytes: Uint8Array): string {
  return base64(bytes).match(/.{1,76}/g)?.join("\r\n") || "";
}

export function graphInlineAttachment(image: InlineEmailImage) {
  validateEmailAttachments([image]);
  if (!/^[a-z0-9._@+-]+$/i.test(image.contentId)) throw new Error("EMAIL_INVALID_CONTENT_ID");
  return {
    "@odata.type": "#microsoft.graph.fileAttachment",
    name: image.name,
    contentType: image.contentType,
    isInline: true,
    contentId: image.contentId,
    contentBytes: base64(image.bytes),
  };
}

export function buildGmailRawMessage(email: OutboundEmail, attachments: EmailAttachment[], boundary: string, inlineImage?: InlineEmailImage): string {
  validateEmailAttachments(attachments);
  if (!/^[A-Za-z0-9_-]{1,70}$/.test(boundary)) throw new Error("EMAIL_INVALID_BOUNDARY");
  if (!email.to.length) throw new Error("EMAIL_INVALID_ADDRESS");
  if (inlineImage) {
    graphInlineAttachment(inlineImage);
    if (email.format !== "html") throw new Error("EMAIL_INLINE_IMAGE_REQUIRES_HTML");
  }
  const relatedBoundary = `${boundary.slice(0, 61)}_related`;
  const alternativeBoundary = `${boundary.slice(0, 57)}_alternative`;
  const lines = [
    `To: ${email.to.map(safeAddress).join(", ")}`,
    ...(email.cc.length ? [`Cc: ${email.cc.map(safeAddress).join(", ")}`] : []),
    ...(email.bcc.length ? [`Bcc: ${email.bcc.map(safeAddress).join(", ")}`] : []),
    `Subject: ${encodedHeader(email.subject)}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    ...(email.textBody !== undefined ? [
      `Content-Type: multipart/alternative; boundary="${alternativeBoundary}"`, "",
      `--${alternativeBoundary}`, "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "",
      wrappedBase64(new TextEncoder().encode(email.textBody)), `--${alternativeBoundary}`,
    ] : []),
    ...(inlineImage ? [`Content-Type: multipart/related; boundary="${relatedBoundary}"`, "", `--${relatedBoundary}`] : []),
    `Content-Type: ${email.format === "html" ? "text/html" : "text/plain"}; charset=UTF-8`,
    "Content-Transfer-Encoding: base64",
    "",
    wrappedBase64(new TextEncoder().encode(email.body)),
  ];
  if (inlineImage) {
    const safeName = inlineImage.name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
    lines.push(
      `--${relatedBoundary}`,
      `Content-Type: ${inlineImage.contentType}`,
      "Content-Transfer-Encoding: base64",
      `Content-ID: <${inlineImage.contentId}>`,
      `Content-Disposition: inline; filename="${safeName}"`,
      "",
      wrappedBase64(inlineImage.bytes),
      `--${relatedBoundary}--`,
    );
  }
  if (email.textBody !== undefined) lines.push(`--${alternativeBoundary}--`);
  for (const attachment of attachments) {
    const asciiName = attachment.name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
    const encodedName = encodeURIComponent(attachment.name).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
    lines.push(
      `--${boundary}`,
      `Content-Type: ${attachment.contentType}`,
      "Content-Transfer-Encoding: base64",
      `Content-Disposition: attachment; filename="${asciiName}"; filename*=UTF-8''${encodedName}`,
      "",
      wrappedBase64(attachment.bytes),
    );
  }
  lines.push(`--${boundary}--`, "");
  return utf8Base64(lines.join("\r\n")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

type Fetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export async function sendGraphMail(
  fetcher: Fetch,
  token: string,
  email: OutboundEmail,
  inlineImage?: InlineEmailImage,
): Promise<string> {
  if (!email.to.length) throw new Error("EMAIL_INVALID_ADDRESS");
  const recipients = (addresses: string[]) => addresses.map((address) => ({ emailAddress: { address: safeAddress(address) } }));
  const response = await fetcher("https://graph.microsoft.com/v1.0/me/sendMail", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      message: {
        subject: email.subject,
        body: { contentType: email.format === "html" ? "html" : "text", content: email.body },
        toRecipients: recipients(email.to),
        ...(email.cc.length ? { ccRecipients: recipients(email.cc) } : {}),
        ...(email.bcc.length ? { bccRecipients: recipients(email.bcc) } : {}),
        ...(inlineImage ? { attachments: [graphInlineAttachment(inlineImage)] } : {}),
      },
      saveToSentItems: true,
    }),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`GRAPH_SEND_FAILED:${response.status}:${detail.slice(0, 200)}`);
  }
  return "graph:sendMail";
}

async function graphJson(fetcher: Fetch, url: string, token: string, payload: unknown): Promise<Record<string, unknown>> {
  const response = await fetcher(url, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(`GRAPH_ATTACHMENT_REQUEST_FAILED:${response.status}`);
  return await response.json() as Record<string, unknown>;
}

export async function sendGraphWithAttachments(
  fetcher: Fetch,
  token: string,
  email: OutboundEmail,
  attachments: EmailAttachment[],
  inlineImage?: InlineEmailImage,
): Promise<string> {
  validateEmailAttachments(attachments);
  if (!email.to.length) throw new Error("EMAIL_INVALID_ADDRESS");
  const recipients = (addresses: string[]) => addresses.map((address) => ({ emailAddress: { address: safeAddress(address) } }));
  const draft = await graphJson(fetcher, "https://graph.microsoft.com/v1.0/me/messages", token, {
    subject: email.subject,
    body: { contentType: email.format === "html" ? "HTML" : "Text", content: email.body },
    toRecipients: recipients(email.to),
    ccRecipients: recipients(email.cc),
    bccRecipients: recipients(email.bcc),
  });
  if (typeof draft.id !== "string" || !draft.id) throw new Error("GRAPH_DRAFT_ID_MISSING");
  const messageUrl = `https://graph.microsoft.com/v1.0/me/messages/${encodeURIComponent(draft.id)}`;
  if (inlineImage) await graphJson(fetcher, `${messageUrl}/attachments`, token, graphInlineAttachment(inlineImage));
  for (const attachment of attachments) {
    if (attachment.bytes.length < GRAPH_SIMPLE_ATTACHMENT_LIMIT) {
      await graphJson(fetcher, `${messageUrl}/attachments`, token, {
        "@odata.type": "#microsoft.graph.fileAttachment",
        name: attachment.name,
        contentType: attachment.contentType,
        contentBytes: base64(attachment.bytes),
      });
      continue;
    }
    const session = await graphJson(fetcher, `${messageUrl}/attachments/createUploadSession`, token, {
      AttachmentItem: { attachmentType: "file", name: attachment.name, size: attachment.bytes.length, contentType: attachment.contentType },
    });
    if (typeof session.uploadUrl !== "string" || !session.uploadUrl.startsWith("https://")) {
      throw new Error("GRAPH_UPLOAD_URL_INVALID");
    }
    for (let start = 0; start < attachment.bytes.length; start += GRAPH_CHUNK_BYTES) {
      const end = Math.min(start + GRAPH_CHUNK_BYTES, attachment.bytes.length);
      const chunk = attachment.bytes.slice(start, end);
      const response = await fetcher(session.uploadUrl, {
        method: "PUT",
        headers: { "content-length": String(chunk.length), "content-range": `bytes ${start}-${end - 1}/${attachment.bytes.length}` },
        body: chunk.buffer as ArrayBuffer,
      });
      if (end === attachment.bytes.length ? ![200, 201].includes(response.status) : response.status !== 202) {
        throw new Error(`GRAPH_ATTACHMENT_UPLOAD_FAILED:${response.status}`);
      }
    }
  }
  const response = await fetcher(`${messageUrl}/send`, { method: "POST", headers: { authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error(`GRAPH_SEND_FAILED:${response.status}`);
  return draft.id;
}
