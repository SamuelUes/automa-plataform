"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { FileSpreadsheet, FileText, Loader2, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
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
  onUseAsContext?: (creation: CreationRecord) => void;
};

function statusLabel(status: string) {
  if (status === "completed") return "Listo";
  if (status === "failed") return "Falló";
  if (status === "cancelled") return "Cancelado";
  if (status === "running") return "Generando";
  return "En cola";
}

export function CreationCard({ creation, onRetry, onCancel, openOnMount = false, modalOnly = false, onClose, onUseAsContext }: CreationCardProps) {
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
    if (openOnMount) setOpen(true);
  }, [openOnMount]);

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

  const subtitle = creation.status === "completed"
    ? `${isSpreadsheet ? "Hoja de cálculo" : "Documento"} generado · toca para ver`
    : creation.status === "failed" ? "No se pudo generar" : `${statusLabel(creation.status)}…`;

  return <>
    {!modalOnly && (creation.status === "failed" ? (
      <div className="mt-3 flex w-full flex-wrap items-center gap-2.5 rounded-[15px] border border-destructive/30 bg-card px-[11px] py-2.5" aria-label={`${title} falló`}>
        <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[11px] bg-destructive/10 text-destructive">
          {isSpreadsheet ? <FileSpreadsheet className="h-[17px] w-[17px]" /> : <FileText className="h-[17px] w-[17px]" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12.5px] font-bold">{title}</span>
          <span className="block truncate text-[10.5px] text-muted-foreground">{subtitle}</span>
        </span>
        <span className="shrink-0 rounded-full bg-destructive/10 px-2 py-0.5 text-[10px] font-bold text-destructive">Falló</span>
        {(onRetry || onCancel) && <span className="flex basis-full items-center gap-1.5">
          {onRetry && <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => onRetry(creation)}><RefreshCw />Reintentar</Button>}
          {onCancel && <Button type="button" size="sm" variant="ghost" className="h-8" onClick={() => onCancel(creation)}>Cancelar solicitud</Button>}
        </span>}
      </div>
    ) : (
      <button type="button" onClick={() => setOpen(true)} aria-label={`Abrir ${title}`} className="mt-3 flex w-full min-w-0 items-center gap-2.5 rounded-[15px] border border-border/60 bg-card px-[11px] py-2.5 text-left transition-colors hover:border-primary/60">
        <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[11px] bg-primary/10 text-primary">
          {isSpreadsheet ? <FileSpreadsheet className="h-[17px] w-[17px]" /> : <FileText className="h-[17px] w-[17px]" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12.5px] font-bold">{title}</span>
          <span className="block truncate text-[10.5px] text-muted-foreground">{subtitle}</span>
        </span>
        {creation.status === "completed"
          ? <span className="shrink-0 rounded-full bg-success/10 px-2 py-0.5 text-[10px] font-bold text-success">Listo</span>
          : creation.status === "cancelled"
            ? <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">Cancelado</span>
            : <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />}
      </button>
    ))}
    {open && <div className="fixed inset-0 z-[70] flex items-end justify-center bg-foreground/30 sm:items-center sm:p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closePreview(); }}>
      <section role="dialog" aria-modal="true" aria-label={title} className="flex h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-t-3xl border bg-background shadow-2xl sm:h-auto sm:max-h-[90vh] sm:rounded-2xl">
        <div className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-border sm:hidden" aria-hidden="true" />
        <header className="flex items-center gap-3 border-b px-4 py-3">
          <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{title}</p><p className="text-[11px] text-muted-foreground">{isSpreadsheet ? "Vista previa de Excel" : "Vista previa del documento"}</p></div>
          <Button type="button" variant="ghost" size="icon" className="h-8 w-8 rounded-[10px] bg-muted text-muted-foreground hover:bg-border hover:text-foreground" aria-label="Cerrar visor" onClick={closePreview}><X /></Button>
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
        {creation.status === "completed" && <div className="flex flex-wrap gap-2 border-t p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {isDocument && <><Button type="button" variant="outline" onClick={() => void download("pdf")} disabled={busy !== null}>PDF</Button><Button type="button" variant="outline" onClick={() => void download("docx")} disabled={busy !== null}>DOCX</Button></>}
          {isSpreadsheet && <Button type="button" variant="outline" onClick={() => void download("xlsx")} disabled={busy !== null}>XLSX</Button>}
          {onUseAsContext && <Button type="button" className="sm:ml-auto" onClick={() => { onUseAsContext(creation); closePreview(); }}>Usar como contexto</Button>}
        </div>}
      </section>
    </div>}
  </>;
}
