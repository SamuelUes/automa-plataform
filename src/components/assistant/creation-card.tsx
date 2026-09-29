"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, FileSpreadsheet, FileText, Loader2, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { MarkdownMessage } from "@/components/format-message";
import { downloadCreationFile, downloadMarkdownAsDocx, downloadMarkdownAsPdf, downloadSpreadsheetAsXlsx } from "@/lib/creation-downloads";
import type { CreationRecord } from "@/lib/conversations";

type Sheet = { name: string; columns?: Array<{ key: string; label?: string }>; rows?: Array<Record<string, unknown>> };

type CreationCardProps = {
  creation: CreationRecord;
  onRetry?: (creation: CreationRecord) => void;
  onCancel?: (creation: CreationRecord) => void;
  openOnMount?: boolean;
  modalOnly?: boolean;
  onClose?: () => void;
};

function statusLabel(status: string) {
  if (status === "completed") return "Listo";
  if (status === "failed") return "Falló";
  if (status === "cancelled") return "Cancelado";
  if (status === "running") return "Generando";
  return "En cola";
}

export function CreationCard({ creation, onRetry, onCancel, openOnMount = false, modalOnly = false, onClose }: CreationCardProps) {
  const [open, setOpen] = useState(openOnMount);
  const closePreview = useCallback(() => {
    setOpen(false);
    onClose?.();
  }, [onClose]);
  const [busy, setBusy] = useState<"docx" | "pdf" | "xlsx" | null>(null);
  const output = creation.output_json || {};
  const markdown = typeof output.markdown === "string" ? output.markdown : "";
  const sheets = Array.isArray(output.sheets) ? output.sheets as Sheet[] : [];
  const [sheetIndex, setSheetIndex] = useState(0);
  const sheet = sheets[sheetIndex];

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") closePreview(); };
    document.addEventListener("keydown", onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKeyDown); document.body.style.overflow = previousOverflow; };
  }, [closePreview, open]);

  const title = creation.title || (creation.creation_type === "spreadsheet" ? "Hoja de cálculo" : "Documento");
  const isDocument = creation.creation_type === "document";
  const isSpreadsheet = creation.creation_type === "spreadsheet";
  const columns = useMemo(() => sheet?.columns || Object.keys(sheet?.rows?.[0] || {}).map((key) => ({ key, label: key })), [sheet]);

  async function download(format: "docx" | "pdf" | "xlsx") {
    setBusy(format);
    try {
      if (format === "docx") await downloadMarkdownAsDocx(markdown, title);
      else if (format === "pdf") downloadMarkdownAsPdf(markdown, title);
      else if (creation.storage_path) await downloadCreationFile(creation.storage_path, title, "xlsx");
      else if (isSpreadsheet) downloadSpreadsheetAsXlsx(sheets, title);
    } finally { setBusy(null); }
  }

  return <>
    {!modalOnly && <Card className="mt-3 overflow-hidden border-primary/15 bg-background/70 shadow-none">
      <div className="flex items-start gap-3 p-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          {isSpreadsheet ? <FileSpreadsheet className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate text-xs font-semibold">{title}</p>
            <span className="shrink-0 text-[10px] text-muted-foreground">{statusLabel(creation.status)}</span>
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">{isSpreadsheet ? `${sheets.length || 1} hoja${sheets.length === 1 ? "" : "s"}` : "Documento"}</p>
        </div>
        {creation.status === "running" || creation.status === "queued" ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /> : null}
      </div>
      {creation.status === "completed" && <div className="flex flex-wrap gap-2 border-t px-3 py-2">
        <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>Abrir</Button>
        {isDocument && <>
          <Button type="button" size="sm" variant="ghost" onClick={() => void download("docx")} disabled={busy !== null}><Download />{busy === "docx" ? "Generando…" : "DOCX"}</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => void download("pdf")} disabled={busy !== null}><Download />{busy === "pdf" ? "Generando…" : "PDF"}</Button>
        </>}
        {isSpreadsheet && <Button type="button" size="sm" variant="ghost" onClick={() => void download("xlsx")} disabled={busy !== null}><Download />{busy === "xlsx" ? "Preparando…" : "XLSX"}</Button>}
      </div>}
      {creation.status === "failed" && <div className="flex gap-2 border-t px-3 py-2">
        {onRetry && <Button type="button" size="sm" onClick={() => onRetry(creation)}><RefreshCw />Reintentar</Button>}
        {onCancel && <Button type="button" size="sm" variant="ghost" onClick={() => onCancel(creation)}><X />Cancelar solicitud</Button>}
      </div>}
    </Card>}
    {open && <div className="fixed inset-0 z-[70] flex items-center justify-center bg-foreground/30 p-4 backdrop-blur-sm" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closePreview(); }}>
      <section role="dialog" aria-modal="true" aria-label={title} className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border bg-background shadow-2xl">
        <header className="flex items-center gap-3 border-b px-4 py-3">
          <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{title}</p><p className="text-[11px] text-muted-foreground">{isSpreadsheet ? "Vista previa de Excel" : "Vista previa del documento"}</p></div>
          <Button type="button" variant="ghost" size="icon" aria-label="Cerrar visor" onClick={closePreview}><X /></Button>
        </header>
        <div className="min-h-0 flex-1 overflow-auto p-5">
          {isSpreadsheet ? <>
            <div className="mb-4 flex gap-2 overflow-x-auto">{sheets.map((item, index) => 
              <Button key={`${item.name}-${index}`} type="button" size="sm" variant={index === sheetIndex ? "secondary" : "ghost"} onClick={() => setSheetIndex(index)}>
                {item.name || `Hoja ${index + 1}`}
              </Button>)}</div>
            <div className="overflow-auto rounded-lg border">
              <table className="min-w-full text-left text-xs">
                <thead className="bg-muted/60">
                  <tr>
                    {columns.map((column) => 
                      <th key={column.key} className="whitespace-nowrap px-3 py-2 font-semibold">
                        {column.label || column.key}
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {(sheet?.rows || []).slice(0, 50).map((row, rowIndex) => 
                    <tr key={rowIndex} className="border-t">
                      {columns.map((column) => 
                        <td key={column.key} className="max-w-[280px] truncate px-3 py-2">
                          {String(row[column.key] ?? "")}
                        </td>
                      )}
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </> : <MarkdownMessage content={markdown || "Todavía no hay contenido disponible."} />}
        </div>
      </section>
    </div>}
  </>;
}
