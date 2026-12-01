import { MAX_EMAIL_ATTACHMENTS_BYTES } from "./email-attachment-delivery.ts";

export type AttachmentReference = {
  path: string;
  name: string;
  contentType: string;
};

export type AttachmentSnapshot = AttachmentReference & {
  size: number;
  sha256: string;
};

export function sameAttachmentSnapshots(left: unknown, right: unknown): boolean {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
  return left.every((item, index) => {
    const other = right[index];
    return item && other && ["path", "name", "contentType", "size", "sha256"]
      .every((key) => item[key] === other[key]);
  });
}

export function sameEmailSendInput(left: Record<string, unknown>, right: Record<string, unknown>): boolean {
  const fields = ["connection_id", "to", "destination", "subject", "body", "cc", "bcc", "format", "email_id", "email_template"];
  return fields.every((field) => JSON.stringify(left[field] ?? null) === JSON.stringify(right[field] ?? null))
    && (left.attachments === undefined && right.attachments === undefined
      || sameAttachmentSnapshots(left.attachments, right.attachments));
}

const types = new Set([
  "application/pdf",
  "text/plain",
  "text/csv",
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
]);

async function digest(bytes: Uint8Array): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes.slice().buffer as ArrayBuffer));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function snapshotEmailAttachments(
  input: unknown,
  organizationId: string,
  userId: string,
  download: (path: string) => Promise<Uint8Array>,
): Promise<AttachmentSnapshot[]> {
  if (!Array.isArray(input) || input.length > 20) throw new Error("EMAIL_ATTACHMENTS_INVALID");
  const paths = new Set<string>();
  let total = 0;
  const result: AttachmentSnapshot[] = [];
  for (const item of input) {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("EMAIL_ATTACHMENTS_INVALID");
    const { path, name, contentType } = item as Record<string, unknown>;
    if (typeof path !== "string" || !path.startsWith(`${organizationId}/${userId}/`)
      || !/^[a-zA-Z0-9/_-]+$/.test(path) || path.split("/").length !== 4
      || path.split("/").some((part) => !part) || paths.has(path)) {
      throw new Error("EMAIL_ATTACHMENT_PATH_INVALID");
    }
    if (typeof name !== "string" || !name.trim() || name.length > 255 || /[\r\n\0]/.test(name)
      || typeof contentType !== "string" || !types.has(contentType)) {
      throw new Error("EMAIL_ATTACHMENT_METADATA_INVALID");
    }
    paths.add(path);
    const bytes = await download(path);
    if (!(bytes instanceof Uint8Array) || !bytes.length) throw new Error("EMAIL_ATTACHMENT_UNAVAILABLE");
    total += bytes.length;
    if (total > MAX_EMAIL_ATTACHMENTS_BYTES) throw new Error("EMAIL_ATTACHMENTS_TOO_LARGE");
    result.push({ path, name: name.trim(), contentType, size: bytes.length, sha256: await digest(bytes) });
  }
  return result;
}

export async function verifyEmailAttachmentSnapshot(snapshot: AttachmentSnapshot, bytes: Uint8Array): Promise<void> {
  if (bytes.length !== snapshot.size || await digest(bytes) !== snapshot.sha256) {
    throw new Error("EMAIL_ATTACHMENT_CHANGED");
  }
}
