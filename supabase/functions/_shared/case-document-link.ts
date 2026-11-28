export type LinkDocumentInput = {
  organizationId: string;
  userId: string;
  conversationId: string;
  caseId: string;
  sourceType: "document_analysis" | "creation";
  sourceId: string;
  now?: string;
};

export type LinkableSource = {
  id: string;
  organization_id: string;
  uploaded_by?: string | null;
  created_by?: string | null;
  conversation_id?: string | null;
  case_id?: string | null;
  document_id?: string | null;
  original_name?: string | null;
  title?: string | null;
  mime_type?: string | null;
  byte_size?: number | null;
  checksum?: string | null;
  storage_path?: string | null;
  processing_status?: string | null;
  status?: string | null;
  expires_at?: string | null;
  output_json?: unknown;
};

type ExistingDocument = {
  id: string;
  case_id: string | null;
  storage_path: string;
  original_name: string;
};

type NewCaseDocument = {
  id: string;
  organization_id: string;
  case_id: string;
  contact_id: null;
  uploaded_by: string;
  original_name: string;
  mime_type: string;
  byte_size: number;
  checksum: string;
  storage_path: string;
};

export type CaseDocumentLinkStore = {
  loadSource(sourceType: LinkDocumentInput["sourceType"], sourceId: string, organizationId: string): Promise<LinkableSource | null>;
  download(bucket: "document-analysis-inputs" | "creations", path: string): Promise<Uint8Array | null>;
  findDocument(id: string): Promise<ExistingDocument | null>;
  upload(bucket: "case-documents", path: string, bytes: Uint8Array, mimeType: string): Promise<void>;
  insertDocument(row: NewCaseDocument): Promise<void>;
  remove(bucket: "case-documents", path: string): Promise<void>;
};

export type LinkDocumentResult = { documentId: string; originalName: string; alreadyLinked: boolean };

const maxFileSize = 50 * 1024 * 1024;
const acceptedMimeTypes = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/csv",
  "text/plain",
  "application/json",
  "text/xml",
  "application/xml",
  "image/png",
  "image/jpeg",
  "image/webp",
]);
const encoder = new TextEncoder();

export async function deriveCaseDocumentId(sourceType: LinkDocumentInput["sourceType"], sourceId: string, caseId: string) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(`${sourceType}:${sourceId}:${caseId}`)));
  const bytes = digest.slice(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x80;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function safeName(value: string) {
  return value.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 180) || "documento";
}

function normalizedName(value: string, mimeType: string) {
  const name = value.trim().slice(0, 255) || "documento";
  if (name.includes(".")) return name;
  const extension: Record<string, string> = {
    "application/pdf": ".pdf",
    "application/msword": ".doc",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
    "application/vnd.ms-excel": ".xls",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
    "text/csv": ".csv",
    "text/plain": ".txt",
    "application/json": ".json",
    "text/xml": ".xml",
    "application/xml": ".xml",
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/webp": ".webp",
  };
  const suffix = extension[mimeType] || ".txt";
  return `${name.slice(0, 255 - suffix.length)}${suffix}`;
}

export function canAccessCaseForDocumentLink(
  user: { userId: string; role: string; departmentId: string | null },
  caseRecord: { assigned_to: string | null; department_id: string | null },
) {
  return ["owner", "admin"].includes(user.role)
    || caseRecord.assigned_to === user.userId
    || Boolean(user.departmentId && caseRecord.department_id === user.departmentId);
}

function unavailable() {
  return new Error("DOCUMENT_SOURCE_NOT_FOUND");
}

export function assertLinkableSource(source: LinkableSource | null, input: LinkDocumentInput) {
  if (!source || source.id !== input.sourceId || source.organization_id !== input.organizationId) throw unavailable();
  if (input.sourceType === "document_analysis") {
    const isOwned = source.uploaded_by === input.userId || source.conversation_id === input.conversationId;
    if (!isOwned || source.processing_status === "expired"
      || source.expires_at && Date.parse(source.expires_at) <= Date.parse(input.now || new Date().toISOString())) throw unavailable();
    return source;
  }
  const isOwned = source.created_by === input.userId || source.conversation_id === input.conversationId || source.case_id === input.caseId;
  if (!isOwned || source.status !== "completed") throw unavailable();
  return source;
}

export async function linkCaseDocument(input: LinkDocumentInput, store: CaseDocumentLinkStore): Promise<LinkDocumentResult> {
  const source = assertLinkableSource(await store.loadSource(input.sourceType, input.sourceId, input.organizationId), input);
  const documentId = await deriveCaseDocumentId(input.sourceType, input.sourceId, input.caseId);
  const storagePathPrefix = `${input.organizationId}/${documentId}/`;
  const existing = await store.findDocument(documentId);
  if (existing) {
    if (existing.case_id !== input.caseId || !existing.storage_path.startsWith(storagePathPrefix)) throw new Error("DOCUMENT_LINK_CONFLICT");
    return { documentId: existing.id, originalName: existing.original_name, alreadyLinked: true };
  }
  let originalName = input.sourceType === "document_analysis" ? source.original_name || "documento" : source.title || "documento";
  let mimeType = source.mime_type || "";
  let bytes: Uint8Array | null = null;
  if (input.sourceType === "creation" && !source.storage_path) {
    const markdown = record(source.output_json).markdown;
    if (typeof markdown === "string" && markdown.trim()) {
      bytes = encoder.encode(markdown);
      mimeType = "text/plain";
      originalName = `${originalName.replace(/\.[^.]+$/, "")}.txt`;
    }
  } else if (source.storage_path) {
    const sourceBucket = input.sourceType === "document_analysis" ? "document-analysis-inputs" : "creations";
    bytes = await store.download(sourceBucket, source.storage_path);
  }

  if (!bytes?.byteLength || bytes.byteLength > maxFileSize || !acceptedMimeTypes.has(mimeType)) throw new Error("DOCUMENT_CONTENT_UNAVAILABLE");
  originalName = normalizedName(originalName, mimeType);
  const storagePath = `${storagePathPrefix}${crypto.randomUUID()}-${safeName(originalName)}`;
  const checksumBytes = await crypto.subtle.digest("SHA-256", bytes.slice().buffer as ArrayBuffer);
  const checksum = Array.from(new Uint8Array(checksumBytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const document: NewCaseDocument = {
    id: documentId,
    organization_id: input.organizationId,
    case_id: input.caseId,
    contact_id: null,
    uploaded_by: input.userId,
    original_name: originalName,
    mime_type: mimeType,
    byte_size: bytes.byteLength,
    checksum,
    storage_path: storagePath,
  };

  await store.upload("case-documents", storagePath, bytes, mimeType);
  try {
    await store.insertDocument(document);
  } catch (error) {
    const raced = await store.findDocument(documentId).catch(() => null);
    if (raced?.case_id === input.caseId && raced.storage_path.startsWith(storagePathPrefix)) {
      try { await store.remove("case-documents", storagePath); } catch {}
      return { documentId: raced.id, originalName: raced.original_name, alreadyLinked: true };
    }
    try { await store.remove("case-documents", storagePath); } catch {}
    throw error;
  }

  return { documentId, originalName, alreadyLinked: false };
}
