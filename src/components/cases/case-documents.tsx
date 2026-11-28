"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { CreationCard } from "@/components/assistant/creation-card";
import type { CreationRecord } from "@/lib/conversations";
import { analyzeCaseDocuments, formatDocumentSize, type CaseDocument, uploadCaseDocuments } from "@/lib/case-documents";
import { createClient } from "@/lib/supabase/client";
import { useRealtimeTable } from "@/lib/supabase/realtime";
import { formatDateTime } from "@/lib/utils";
import { Download, Eye, FileText, LoaderCircle, Paperclip, Sparkles, Upload } from "lucide-react";
import type { DragEvent } from "react";

const statusMeta: Record<string, { label: string; variant: "secondary" | "warning" | "success" | "destructive" }> = {
  uploaded: { label: "Subido", variant: "secondary" },
  queued: { label: "En cola", variant: "warning" },
  extracting: { label: "Extrayendo", variant: "warning" },
  analyzing: { label: "Analizando", variant: "warning" },
  completed: { label: "Analizado", variant: "success" },
  failed: { label: "Falló", variant: "destructive" },
  expired: { label: "Expiró", variant: "secondary" },
};

function analysisPreviewRecord(
  document: CaseDocument,
  caseId: string,
  analysisId: string,
  analysisResult: unknown,
  createdAt: string | null,
  completedAt: string | null,
): CreationRecord | null {
  const result = analysisResult && typeof analysisResult === "object" && !Array.isArray(analysisResult)
    ? analysisResult as Record<string, unknown>
    : {};
  const markdown = typeof result.analysis === "string" ? result.analysis.trim() : "";
  if (!markdown) return null;
  const finishedAt = completedAt || createdAt || document.created_at;
  const title = `Análisis: ${document.original_name}`;
  return {
    id: `document-analysis-${analysisId}`,
    organization_id: "",
    case_id: caseId,
    conversation_id: null,
    source_message_id: null,
    creation_type: "document",
    status: "completed",
    title,
    prompt: null,
    output_json: { kind: "markdown", markdown, title },
    storage_path: null,
    mime_type: "text/markdown",
    byte_size: null,
    metadata: { temporary_preview: true, document_id: document.id },
    created_at: createdAt || document.created_at,
    updated_at: finishedAt,
    completed_at: finishedAt,
  };
}

export function CaseDocuments({ caseId, contactId }: { caseId: string; contactId: string | null }) {
  const [documents, setDocuments] = useState<CaseDocument[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisPreview, setAnalysisPreview] = useState<CreationRecord | null>(null);
  const [analysisLoadingId, setAnalysisLoadingId] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);

  const loadDocuments = useCallback(async () => {
    try {
      const client = createClient() as any;
      const { data, error } = await client.from("documents")
        .select("id,original_name,mime_type,byte_size,storage_path,created_at")
        .eq("case_id", caseId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      const rows = (data ?? []) as CaseDocument[];
      const statuses: Record<string, string> = {};
      const completedByDocument: Record<string, boolean> = {};
      if (rows.length) {
        const { data: analyses, error: analysesError } = await client.from("document_analyses")
          .select("document_id,processing_status,created_at")
          .in("document_id", rows.map((document) => document.id))
          .order("created_at", { ascending: false });
        if (analysesError) throw analysesError;
        for (const analysis of analyses ?? []) {
          if (!statuses[analysis.document_id]) statuses[analysis.document_id] = analysis.processing_status;
          if (analysis.processing_status === "completed") completedByDocument[analysis.document_id] = true;
        }
      }
      setDocuments(rows.map((document) => ({
        ...document,
        analysis_status: statuses[document.id] || null,
        analysis_available: completedByDocument[document.id] || false,
      })));
      setSelectedIds((current) => current.filter((documentId) => rows.some((document) => document.id === documentId)));
      setLoadError(false);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [caseId]);

  useEffect(() => { void loadDocuments(); }, [loadDocuments]);

  const refresh = useCallback(() => { void loadDocuments(); }, [loadDocuments]);
  const caseFilter = useMemo(() => ({ column: "case_id", value: caseId }), [caseId]);
  useRealtimeTable("documents", refresh, caseFilter);
  useRealtimeTable("document_analyses", refresh);

  async function addFiles(files: File[]) {
    if (!files.length) return;
    setUploading(true);
    try {
      const result = await uploadCaseDocuments(caseId, contactId, files.slice(0, 10));
      if (result.uploaded.length) {
        setSelectedIds((current) => [...new Set([...current, ...result.uploaded.map((document) => document.id)])]);
        toast.success(`${result.uploaded.length} documento(s) agregado(s) al caso.`);
      }
      if (result.errors.length) toast.error(result.errors.join(" "));
      await loadDocuments();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudieron subir los documentos.");
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  function handleDragEnter(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    if (uploading || !Array.from(event.dataTransfer.types).includes("Files")) return;
    dragDepth.current += 1;
    setDragActive(true);
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (!dragDepth.current) setDragActive(false);
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    if (!uploading && Array.from(event.dataTransfer.types).includes("Files")) {
      event.dataTransfer.dropEffect = "copy";
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    dragDepth.current = 0;
    setDragActive(false);
    if (uploading) return;
    void addFiles(Array.from(event.dataTransfer.files));
  }

  async function downloadDocument(document: CaseDocument) {
    const { data, error } = await createClient().storage.from("case-documents").download(document.storage_path);
    if (error || !data) {
      toast.error("No se pudo descargar el documento.");
      return;
    }
    const url = URL.createObjectURL(data);
    const anchor = window.document.createElement("a");
    anchor.href = url;
    anchor.download = document.original_name;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async function viewDocumentAnalysis(document: CaseDocument) {
    setAnalysisLoadingId(document.id);
    try {
      const { data, error } = await (createClient() as any).from("document_analyses")
        .select("id,analysis_result,created_at,completed_at")
        .eq("document_id", document.id)
        .eq("processing_status", "completed")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      const preview = data ? analysisPreviewRecord(document, caseId, data.id, data.analysis_result, data.created_at, data.completed_at) : null;
      if (!preview) {
        toast.info("Este documento no tiene un análisis disponible.");
        return;
      }
      setAnalysisPreview(preview);
    } catch {
      toast.error("No se pudo cargar el análisis del documento.");
    } finally {
      setAnalysisLoadingId(null);
    }
  }

  async function analyzeSelected() {
    if (!selectedIds.length || analyzing) return;
    setAnalyzing(true);
    try {
      const result = await analyzeCaseDocuments(caseId, selectedIds);
      if (result.submittedCount) toast.success(`${result.submittedCount} documento(s) enviado(s) a análisis.`);
      if (result.failedCount) toast.error(`${result.failedCount} documento(s) no pudieron enviarse a análisis.`);
      await loadDocuments();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudieron preparar los documentos para análisis.");
    } finally {
      setAnalyzing(false);
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="text-[13px] uppercase tracking-wide">
            Documentos del caso
          </CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            Solo estos archivos se incluyen al analizar este caso.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInput}
            type="file"
            multiple
            accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.json,.xml,.png,.jpg,.jpeg,.webp"
            className="sr-only"
            aria-label="Seleccionar documentos para el caso"
            onChange={(event) => void addFiles(Array.from(event.target.files || []))}
          />
          <Button type="button" variant="outline" onClick={() => fileInput.current?.click()} disabled={uploading}>
            {uploading ? <LoaderCircle className="animate-spin" /> : <Paperclip />}
            {uploading ? "Subiendo…" : "Agregar documentos"}
          </Button>
          <Button type="button" onClick={() => void analyzeSelected()} disabled={!selectedIds.length || analyzing || uploading} style={{ background: "linear-gradient(90deg, #d9620e 0%, #a84a08 80%)", color:selectedIds.length || analyzing || uploading ? "#f8f8f8" : "#0b0d12"}}>
            {analyzing ? <LoaderCircle className="animate-spin" /> : <Sparkles />}
            {analyzing ? "Preparando…" : `Analizar seleccionados${selectedIds.length ? ` (${selectedIds.length})` : ""}`}
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <div
          onDragEnter={handleDragEnter}
          onDragLeave={handleDragLeave}
          onDragOver={handleDragOver}
          onDrop={handleDrop}
          role="region"
          aria-label="Zona para agregar documentos al caso"
          className={`rounded-xl border border-dashed p-4 transition-colors ${
            dragActive ? "border-primary bg-primary/10" : "border-border bg-muted/20"
          } ${uploading ? "pointer-events-none opacity-70" : ""}`}
        >
          <div className="mb-4 flex items-center gap-3 text-sm text-muted-foreground" aria-live="polite">
            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
              dragActive ? "bg-primary/15 text-primary" : "bg-background text-muted-foreground"
            }`}>
              {uploading ? <LoaderCircle className="animate-spin" /> : <Upload />}
            </span>
            <span>
              <span className="block font-medium text-foreground">
                {uploading ? "Subiendo documentos…" : dragActive ? "Suelta los archivos para agregarlos" : "Arrastra archivos aquí"}
              </span>
              <span className="mt-0.5 block text-xs">
                PDF, Word, Excel, CSV, TXT, JSON, XML o imágenes · máximo 50 MB por archivo
              </span>
            </span>
          </div>
          {loading ? (
            <LoadingState label="Cargando documentos…" />
          ) : loadError ? (
            <ErrorState message="No se pudieron cargar los documentos del caso." onRetry={() => void loadDocuments()} />
          ) : !documents.length ? (
            <EmptyState title="Aún no hay documentos" description="Agrega archivos para conservarlos junto a este caso y analizarlos cuando sea necesario." />
          ) : (
            <ul className="grid gap-2">
              {documents.map((document) => {
                const selected = selectedIds.includes(document.id);
                const status = document.analysis_status ? statusMeta[document.analysis_status] || { label: document.analysis_status, variant: "secondary" as const } : null;
                const canViewAnalysis = document.analysis_available;
                return (
                  <li key={document.id} className={`rounded-lg border p-3 transition-colors ${selected ? "border-primary/35 bg-primary/5" : "border-border bg-card hover:bg-muted/30"}`}>
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                      <label className="flex min-w-0 flex-1 items-center gap-3">
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={(event) => setSelectedIds((current) => event.target.checked
                            ? [...current, document.id]
                            : current.filter((id) => id !== document.id))}
                          disabled={analyzing || uploading}
                          aria-label={`Seleccionar ${document.original_name} para análisis`}
                          className="h-4 w-4 shrink-0 accent-primary"
                        />
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                          <FileText className="h-4 w-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium" title={document.original_name}>{document.original_name}</span>
                          <span className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                            <span>{formatDocumentSize(document.byte_size)}</span>
                            <span aria-hidden="true">·</span>
                            <time dateTime={document.created_at}>{formatDateTime(document.created_at)}</time>
                          </span>
                        </span>
                      </label>
                      <div className="flex flex-wrap items-center gap-2 pl-11 sm:pl-0">
                        {status ? <Badge variant={status.variant}>{status.label}</Badge> : <Badge variant="outline">Sin analizar</Badge>}
                        {canViewAnalysis && <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="min-h-10"
                          onClick={() => void viewDocumentAnalysis(document)}
                          disabled={analysisLoadingId !== null}
                          style={{ background: "linear-gradient(90deg, #e0e0e2 0%, #d4d4d4 80%)", border: "2px solid #bcbcbc", color: "#171717" }}
                        >
                          {analysisLoadingId === document.id ? <LoaderCircle className="animate-spin" /> : <Eye />}
                          {analysisLoadingId === document.id ? "Abriendo…" : "Ver análisis"}
                        </Button>}
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="min-h-10 min-w-10"
                          aria-label={`Descargar ${document.original_name}`}
                          title={`Descargar ${document.original_name}`}
                          onClick={() => void downloadDocument(document)}
                        >
                          <Download />
                        </Button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {analysisPreview && <CreationCard
            key={analysisPreview.id}
            creation={analysisPreview}
            openOnMount
            modalOnly
            onClose={() => setAnalysisPreview(null)}
          />}
        </div>
      </CardContent>
    </Card>
  );
}
