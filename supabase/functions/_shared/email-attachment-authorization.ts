import { MAX_EMAIL_ATTACHMENTS_BYTES, validateEmailAttachments, type EmailAttachment } from "./email-attachment-delivery.ts";
import { verifyEmailAttachmentSnapshot, type AttachmentSnapshot } from "./email-attachment-snapshot.ts";

export async function loadAuthorizedEmailAttachments(
  authorizedInput: Record<string, unknown>,
  deliveredInput: Record<string, unknown>,
  organizationId: string,
  connectionId: string,
  authorized: boolean,
  download: (path: string) => Promise<Uint8Array>,
): Promise<EmailAttachment[]> {
  const snapshots = authorizedInput.attachments;
  if (snapshots === undefined && authorizedInput.email_template === undefined) return [];
  if (!authorized) throw new Error("EMAIL_ACTION_NOT_AUTHORIZED");
  for (const field of ["destination", "subject", "body", "cc", "bcc", "format"]) {
    if (String(deliveredInput[field] || (field === "format" ? "text" : "")) !== String(authorizedInput[field] || (field === "format" ? "text" : ""))) {
      throw new Error("EMAIL_AUTHORIZED_PAYLOAD_MISMATCH");
    }
  }
  if (connectionId !== authorizedInput.connection_id) throw new Error("EMAIL_AUTHORIZED_PAYLOAD_MISMATCH");
  if (snapshots === undefined) return [];
  if (!Array.isArray(snapshots) || snapshots.length > 20) throw new Error("EMAIL_ATTACHMENTS_INVALID");
  const attachments: EmailAttachment[] = [];
  let size = 0;
  for (const item of snapshots) {
    const snapshot = item as AttachmentSnapshot;
    if (!snapshot || typeof snapshot.path !== "string" || !snapshot.path.startsWith(`${organizationId}/`)
      || typeof snapshot.name !== "string" || typeof snapshot.contentType !== "string"
      || !Number.isSafeInteger(snapshot.size) || typeof snapshot.sha256 !== "string"
      || !/^[0-9a-f]{64}$/.test(snapshot.sha256)) throw new Error("EMAIL_ATTACHMENTS_INVALID");
    size += snapshot.size;
    if (snapshot.size <= 0 || size > MAX_EMAIL_ATTACHMENTS_BYTES) throw new Error("EMAIL_ATTACHMENTS_TOO_LARGE");
    const bytes = await download(snapshot.path);
    await verifyEmailAttachmentSnapshot(snapshot, bytes);
    attachments.push({ name: snapshot.name, contentType: snapshot.contentType, bytes });
  }
  validateEmailAttachments(attachments);
  return attachments;
}
