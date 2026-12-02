declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (request: Request) => Response | Promise<Response>): void };

// @ts-expect-error Deno resolves URL imports at Edge Function runtime.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
// @ts-expect-error Deno resolves URL imports at Edge Function runtime.
import * as XLSX from "https://esm.sh/xlsx@0.18.5";
// @ts-expect-error Deno resolves URL imports at Edge Function runtime.
import JSZip from "https://esm.sh/jszip@3.10.1";
import { cors } from "../_shared/cors.ts";
import { timingSafeEqual } from "../_shared/secrets.ts";

const bucket = "document-analysis-inputs";
const maxText = 120_000;

type Analysis = { 
  id: string; 
  organization_id: string; 
  storage_path: string; 
  original_name: string; 
  mime_type: string; 
  processing_status: string; 
  analysis_request: string | null 
};

function admin() {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("SUPABASE_ADMIN_NOT_CONFIGURED");
  return createClient(url, key);
}

function clip(value: string) { return value.length > maxText ? `${value.slice(0, maxText)}\n[contenido truncado]` : value; }
function extension(name: string) { return name.toLowerCase().split(".").pop() || ""; }

async function extract(file: Blob, name: string, mime: string) {
  const ext = extension(name);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (["txt", "csv", "json", "xml", "html", "md"].includes(ext) || mime.startsWith("text/")) {
    return { text: clip(new TextDecoder().decode(bytes)), 
      metadata: { extractor: "text", format: ext || mime } };
  }
  if (ext === "docx") {
    const zip = await JSZip.loadAsync(bytes);
    const entry = zip.file("word/document.xml");
    if (!entry) throw new Error("DOCX_DOCUMENT_XML_MISSING");
    const xml = await entry.async("text");
    const text = xml.replace(/<w:tab\/>/g, "\t").replace(/<w:br\s*\/?>(\s*)/g, "\n").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
    return { text: clip(text), metadata: { extractor: "docx", format: "docx", text_length: text.length } };
  }
  if (["xlsx", "xls", "ods"].includes(ext)) {
    const book = XLSX.read(bytes, { type: "array", cellDates: true });
    const sheets = book.SheetNames.map((sheet: string) => ({ 
      name: sheet, 
      rows: XLSX.utils.sheet_to_json(book.Sheets[sheet], 
        { header: 1, raw: false, defval: null }).slice(0, 5000) 
    }));
    return { text: clip(JSON.stringify({ sheets })), 
    metadata: { 
      extractor: "xlsx", 
      sheets: book.SheetNames, 
      sheet_count: book.SheetNames.length 
    } };
  }
  return { text: `[${name}] Archivo ${mime || ext} recibido. Se requiere extractor binario especializado para obtener texto completo.`, 
    metadata: { 
      extractor: "metadata_only", 
      unsupported_extraction: true, 
      format: ext || mime 
    } };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  const secret = Deno.env.get("N8N_INGRESS_SECRET");
  if (!secret || !timingSafeEqual(req.headers.get("x-prologistica-secret"), secret)) 
    return Response.json({ error: "No autorizado" }, 
    { status: 401, headers: cors(req) });
  try {
    const body = await req.json();
    const ids = Array.isArray(body.analysis_ids) ? body.analysis_ids.filter((id: unknown): id is string => typeof id === "string").slice(0, 10) : [];
    if (!ids.length || typeof body.organization_id !== "string") 
      return Response.json({ error: "analysis_ids y organization_id son obligatorios" }, 
        { status: 422, headers: cors(req) });
    const client = admin();
    const { data, error } = await client.from("document_analyses").select("id,organization_id,storage_path,original_name,mime_type,processing_status,analysis_request").in("id", ids).eq("organization_id", body.organization_id);
    if (error) throw error;
    const analyses = (data || []) as Analysis[];
    if (analyses.length !== ids.length) 
      return Response.json({ error: "ARCHIVE_SCOPE_MISMATCH" }, 
    { status: 403, headers: cors(req) });
    const results = [];
    const analysisRequest = typeof body.analysis_request === "string" ? body.analysis_request.trim().slice(0, 4000) : null;
    for (const analysis of analyses) {
      await client.from("document_analyses").update({
        processing_status: "extracting",
        analysis_request: analysisRequest || analysis.analysis_request,
        conversation_id: typeof body.conversation_id === "string" ? body.conversation_id : null,
        workflow_execution_id: typeof body.workflow_execution_id === "string" ? body.workflow_execution_id : null,
        parent_workflow_execution_id: typeof body.parent_workflow_execution_id === "string" ? body.parent_workflow_execution_id : null,
        request_id: typeof body.request_id === "string" ? body.request_id : null,
      }).eq("id", analysis.id).eq("organization_id", body.organization_id);
      const { data: file, error: downloadError } = await client.storage.from(bucket).download(analysis.storage_path);
      if (downloadError || !file) throw downloadError || new Error("FILE_DOWNLOAD_FAILED");
      const extracted = await extract(
        file, 
        analysis.original_name, 
        analysis.mime_type);
      results.push({ 
        id: analysis.id, 
        name: analysis.original_name, 
        mime_type: analysis.mime_type, 
        text: extracted.text, 
        metadata: extracted.metadata, 
        request: analysisRequest || analysis.analysis_request 
      });
      await client.from("document_analyses").update({
        processing_status: "analyzing",
        extracted_metadata: extracted.metadata,
        analysis_request: analysisRequest || analysis.analysis_request,
      }).eq("id", analysis.id).eq("organization_id", body.organization_id);
    }
    return Response.json({ 
      organization_id: body.organization_id, 
      conversation_id: body.conversation_id || null, 
      files: results 
    }, { headers: cors(req) });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "DOCUMENT_EXTRACTION_FAILED" }, 
      { status: 500, headers: cors(req) });
  }
});
