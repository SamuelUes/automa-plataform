import { createAction } from "@/lib/actions";
import { createClient } from "@/lib/supabase/client";

const documentsBucket = "case-documents";
const analysisBucket = "document-analysis-inputs";
const maxFileSize = 50 * 1024 * 1024;
const maxAnalysisBatchSize = 10;

const mimeByExtension: Record<string, string> = {
  csv: "text/csv",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  json: "application/json",
  pdf: "application/pdf",
  png: "image/png",
  txt: "text/plain",
  webp: "image/webp",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xml: "application/xml",
};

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

export type CaseDocument = {
  id: string;
  original_name: string;
  mime_type: string;
  byte_size: number;
  storage_path: string;
  created_at: string;
  analysis_status: string | null;
  analysis_available: boolean;
};

export async function uploadCaseDocuments(caseId: string, contactId: string | null, files: File[]) {
  const client = createClient();
  const { data: { user }, error: userError } = await client.auth.getUser();
  if (userError || !user) throw new Error("Sesión no disponible.");
  const { data: profile, error: profileError } = await (client as any)
    .from("users").select("organization_id").eq("id", user.id).single();
  if (profileError || !profile?.organization_id) throw new Error("Organización no disponible.");

  const uploaded: CaseDocument[] = [];
  const errors: string[] = [];
  for (const file of files) {
    const extension = file.name.split(".").pop()?.toLowerCase() || "";
    const mimeType = file.type || mimeByExtension[extension];
    if (!file.size || file.size > maxFileSize) {
      errors.push(`${file.name}: el archivo debe pesar entre 1 byte y 50 MB.`);
      continue;
    }
    if (file.name.trim().length > 255) {
      errors.push(`${file.name}: el nombre no puede superar 255 caracteres.`);
      continue;
    }
    if (!mimeType || !acceptedMimeTypes.has(mimeType)) {
      errors.push(`${file.name}: tipo de archivo no permitido.`);
      continue;
    }

    const id = crypto.randomUUID();
    const checksumBytes = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
    const checksum = Array.from(new Uint8Array(checksumBytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 180) || "documento";
    const storagePath = `${profile.organization_id}/${id}/${safeName}`;
    const { error: uploadError } = await client.storage.from(documentsBucket).upload(storagePath, file, {
      contentType: mimeType,
      upsert: false,
    });
    if (uploadError) {
      errors.push(`${file.name}: ${uploadError.message}`);
      continue;
    }

    const { data: document, error: insertError } = await (client as any).from("documents").insert({
      id,
      organization_id: profile.organization_id,
      case_id: caseId,
      contact_id: contactId,
      uploaded_by: user.id,
      original_name: file.name,
      mime_type: mimeType,
      byte_size: file.size,
      checksum,
      storage_path: storagePath,
    }).select("id,original_name,mime_type,byte_size,storage_path,created_at").single();
    if (insertError) {
      await client.storage.from(documentsBucket).remove([storagePath]);
      errors.push(`${file.name}: ${insertError.message}`);
      continue;
    }
    uploaded.push({ ...document, analysis_status: null, analysis_available: false } as CaseDocument);
  }

  return { uploaded, errors };
}

async function prepareAnalysisBatch(caseId: string, documentIds: string[]) {
  const client = createClient();
  const { data: { user }, error: userError } = await client.auth.getUser();
  if (userError || !user) throw new Error("Sesión no disponible.");
  const { data: profile, error: profileError } = await (client as any)
    .from("users").select("organization_id").eq("id", user.id).single();
  if (profileError || !profile?.organization_id) throw new Error("Organización no disponible.");

  const uniqueIds = [...new Set(documentIds)];
  if (!uniqueIds.length || uniqueIds.length > maxAnalysisBatchSize) throw new Error("Selecciona entre 1 y 10 documentos por análisis.");
  const { data: documents, error: documentsError } = await (client as any).from("documents")
    .select("id,original_name,mime_type,byte_size,checksum,storage_path")
    .eq("organization_id", profile.organization_id)
    .eq("case_id", caseId)
    .in("id", uniqueIds);
  if (documentsError) throw documentsError;
  if (!documents || documents.length !== uniqueIds.length) throw new Error("Solo se pueden analizar documentos vinculados explícitamente a este caso.");

  const staged: Array<{ id: string; path: string; document: Record<string, unknown> }> = [];
  try {
    for (const document of documents as Array<Record<string, unknown>>) {
      const analysisId = crypto.randomUUID();
      const safeName = String(document.original_name).replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 180) || "documento";
      const analysisPath = `${profile.organization_id}/cases/${caseId}/${analysisId}/${safeName}`;
      const { data: file, error: downloadError } = await client.storage.from(documentsBucket).download(String(document.storage_path));
      if (downloadError || !file) throw downloadError || new Error("No se pudo leer un documento del caso.");
      const { error: uploadError } = await client.storage.from(analysisBucket).upload(analysisPath, file, {
        contentType: String(document.mime_type),
        upsert: false,
      });
      if (uploadError) throw uploadError;
      staged.push({ id: analysisId, path: analysisPath, document });
    }

    const { error: insertError } = await (client as any).from("document_analyses").insert(staged.map(({ id, path, document }) => ({
      id,
      organization_id: profile.organization_id,
      uploaded_by: user.id,
      document_id: document.id,
      original_name: document.original_name,
      mime_type: document.mime_type,
      byte_size: document.byte_size,
      checksum: document.checksum,
      storage_path: path,
      processing_status: "uploaded",
      metadata: { source: "case_document", case_id: caseId },
    })));
    if (insertError) throw insertError;
  } catch (error) {
    if (staged.length) await client.storage.from(analysisBucket).remove(staged.map((item) => item.path));
    throw error;
  }

  return { client, userId: user.id, analysisIds: staged.map((item) => item.id) };
}

export async function analyzeCaseDocuments(caseId: string, documentIds: string[], question = "Analiza los documentos vinculados a este caso.") {
  const uniqueIds = [...new Set(documentIds)];
  let submittedCount = 0;
  for (let offset = 0; offset < uniqueIds.length; offset += maxAnalysisBatchSize) {
    const batch = uniqueIds.slice(offset, offset + maxAnalysisBatchSize);
    const { client, userId, analysisIds } = await prepareAnalysisBatch(caseId, batch);
    try {
      await createAction("analyze_documents", {
        case_id: caseId,
        input_data: { analysis_ids: analysisIds, question },
        idempotency_key: `analyze_documents:${caseId}:${crypto.randomUUID()}`,
      });
      submittedCount += batch.length;
    } catch {
      await (client as any).from("document_analyses").update({
        processing_status: "failed",
        error_data: { code: "WORKFLOW_DISPATCH_FAILED" },
      }).in("id", analysisIds).eq("uploaded_by", userId);
      return { submittedCount, failedCount: uniqueIds.length - submittedCount };
    }
  }
  return { submittedCount, failedCount: 0 };
}

export function formatDocumentSize(byteSize: number) {
  return byteSize < 1024 * 1024
    ? `${Math.max(1, Math.round(byteSize / 1024))} KB`
    : `${(byteSize / (1024 * 1024)).toFixed(1)} MB`;
}
