"use client";

import { useId, useRef, useState } from "react";
import { ArrowRight, Mail, Paperclip, X } from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createClient } from "@/lib/supabase/client";
import { EMAIL_ATTACHMENT_TYPES, stageEmailAttachments, validateEmailFiles, type EmailAttachmentReference } from "@/lib/email-attachments";
import { MANISA_EMAIL_TEMPLATE, renderManisaEmail } from "../../../supabase/functions/_shared/manisa-email-template";

function sanitizePreviewHtml(html: string) {
  if (typeof DOMParser === "undefined") return "";
  const document = new DOMParser().parseFromString(html, "text/html");
  document.querySelectorAll("script, style, iframe, object, embed, form, meta, link, base").forEach((element) => element.remove());
  document.querySelectorAll("*").forEach((element) => {
    Array.from(element.attributes).forEach((attribute) => {
      const name = attribute.name.toLowerCase();
      const value = attribute.value.trim();
      if (name.startsWith("on") || ((name === "href" || name === "src") && /^(javascript|data):/i.test(value))) {
        element.removeAttribute(attribute.name);
      }
    });
  });
  return document.body.innerHTML;
}

const schema = z.object({
  to: z.string().trim().email("Introduce un correo válido"),
  cc: z.string().trim().email("El CC no es válido").optional().or(z.literal("")),
  bcc: z.string().trim().email("El BCC no es válido").optional().or(z.literal("")),
  subject: z.string().trim().min(1, "El asunto es obligatorio").max(500, "El asunto no puede superar 500 caracteres"),
  body: z.string().trim().min(1, "El mensaje es obligatorio").max(100000, "El mensaje no puede superar 100 000 caracteres"),
});

export type EmailComposeValues = z.infer<typeof schema> & { format?: "text" | "html"; bodyHtml?: string; email_template?: string; attachments?: EmailAttachmentReference[] };
type SelectedFile = { id: string; file: File };
type AvailableDocument = { id: string; original_name: string; mime_type: string; byte_size: number; storage_path: string };

export type ComposeMailbox = {
  id: string;
  provider: string;
  provider_account_email: string | null;
};

export function EmailComposeForm({
  initial,
  mailboxes = [],
  fromConnectionId,
  onFromChange,
  onSubmit,
  onCancel,
  onPreparingChange,
  simulate = false,
  submitting = false,
}: {
  initial?: Partial<EmailComposeValues>;
  mailboxes?: Array<{ id: string; provider: string; provider_account_email: string | null }>;
  fromConnectionId?: string;
  onFromChange?: (connectionId: string) => void;
  onSubmit: (values: EmailComposeValues) => Promise<void> | void;
  onCancel: () => void;
  onPreparingChange?: (preparing: boolean) => void;
  simulate?: boolean;
  submitting?: boolean;
}) {
  const [values, setValues] = useState<EmailComposeValues>({ 
    to: initial?.to || "", 
    cc: initial?.cc || "", 
    bcc: initial?.bcc || "",
    subject: initial?.subject || "", 
    body: initial?.body || "" 
  });
  const [error, setError] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [showBcc, setShowBcc] = useState(Boolean(initial?.bcc));
  const [format, setFormat] = useState<"text" | "html">(initial?.format === "html" ? "html" : "text");
  const [files, setFiles] = useState<SelectedFile[]>([]);
  const [documents, setDocuments] = useState<AvailableDocument[]>([]);
  const [showDocuments, setShowDocuments] = useState(false);
  const [loadingDocuments, setLoadingDocuments] = useState(false);
  const [staging, setStaging] = useState(false);
  const stagedFiles = useRef<EmailAttachmentReference[] | null>(null);
  const bodyId = useId();
  const initialTextBody = initial?.body || "";
  const initialHtmlBody = initial?.bodyHtml || "";

  function changeFormat(nextFormat: "text" | "html") {
    setFormat(nextFormat);
    if (initialHtmlBody && nextFormat === "html" && values.body === initialTextBody) {
      setValues((current) => ({ ...current, body: initialHtmlBody }));
    } else if (nextFormat === "text" && initialHtmlBody && values.body === initialHtmlBody) {
      setValues((current) => ({ ...current, body: initialTextBody }));
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const result = schema.safeParse(values);
    if (!result.success) {
      setError(result.error.issues[0]?.message || "Revisa los datos.");
      setReviewing(false);
      return;
    }
    if (format === "html") {
      const preview = new DOMParser().parseFromString(sanitizePreviewHtml(result.data.body), "text/html");
      if (!preview.body.textContent?.trim() && !preview.body.querySelector("img")) {
        setError("El mensaje no contiene contenido para enviar.");
        setReviewing(false);
        return;
      }
    }
    setError(null);
    if (!reviewing) {
      setReviewing(true);
      return;
    }
    await onSubmit({ ...result.data, format });
  }

  function update(field: keyof z.infer<typeof schema>, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    if (error) setError(null);
  }

  function addFiles(next: SelectedFile[]) {
    const combined = [...files, ...next.filter((item) => !files.some((existing) => existing.id === item.id))];
    const validation = validateEmailFiles(combined.map((item) => item.file));
    if (validation) { setError(validation); return; }
    stagedFiles.current = null;
    setFiles(combined);
    setError(null);
  }

  async function loadDocuments() {
    if (showDocuments) { setShowDocuments(false); return; }
    setLoadingDocuments(true);
    setError(null);
    try {
      const { data, error: queryError } = await createClient().from("documents")
        .select("id,original_name,mime_type,byte_size,storage_path").order("created_at", { ascending: false }).limit(50);
      if (queryError) throw queryError;
      setDocuments(data || []);
      setShowDocuments(true);
    } catch {
      setError("No se pudieron cargar los documentos.");
    } finally {
      setLoadingDocuments(false);
    }
  }

  async function addDocument(document: AvailableDocument) {
    if (files.some((item) => item.id === document.id)) return;
    if (files.reduce((total, item) => total + item.file.size, 0) + document.byte_size > 10 * 1024 * 1024) {
      setError("Los adjuntos no pueden superar 10 MB en total.");
      return;
    }
    setLoadingDocuments(true);
    try {
      const { data, error: downloadError } = await createClient().storage.from("case-documents").download(document.storage_path);
      if (downloadError || !data) throw downloadError;
      addFiles([{ id: document.id, file: new File([data], document.original_name, { type: document.mime_type }) }]);
    } catch {
      setError("No se pudo acceder al documento.");
    } finally {
      setLoadingDocuments(false);
    }
  }

  async function confirmSend() {
    if (staging || submitting) return;
    setStaging(true);
    onPreparingChange?.(true);
    setError(null);
    try {
      if (!simulate) {
        const { data: capabilities, error: capabilityError } = await createClient().functions.invoke("actions", { method: "GET" });
        if (capabilityError || !Array.isArray(capabilities?.email_templates) || !capabilities.email_templates.includes(MANISA_EMAIL_TEMPLATE)) {
          throw new Error("No se pudo comprobar que la plantilla esté disponible. Inténtalo de nuevo más tarde.");
        }
        if (files.length && !stagedFiles.current) stagedFiles.current = await stageEmailAttachments(files.map((item) => item.file));
      }
      const body = format === "html" ? sanitizePreviewHtml(values.body) : values.body;
      await onSubmit({ ...values, body, format, email_template: MANISA_EMAIL_TEMPLATE, ...(!simulate && files.length ? { attachments: stagedFiles.current || [] } : {}) });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "No se pudieron preparar los adjuntos.");
    } finally {
      setStaging(false);
      onPreparingChange?.(false);
    }
  }

  if (reviewing) {
    return <div className="grid gap-4">
      <div className="rounded-lg border border-primary/15 bg-primary/5 p-4">
        <p className="text-sm font-semibold">Revisar envío</p>
        <p className="mt-1 text-xs text-muted-foreground">Comprueba los datos antes de confirmar.</p>
      </div>
      <div className="px-1">
        <dl className="grid gap-2 text-xs">
          {mailboxes.length && fromConnectionId ? <div className="flex gap-2">
            <dt className="w-16 shrink-0 text-muted-foreground">De</dt>
            <dd className="min-w-0 break-words">{mailboxes.find((mailbox) => mailbox.id === fromConnectionId)?.provider_account_email || mailboxes.find((mailbox) => mailbox.id === fromConnectionId)?.provider}</dd>
          </div> : null}
          <div className="flex gap-2">
            <dt className="w-16 shrink-0 text-muted-foreground">Para</dt>
            <dd className="min-w-0 break-words">{values.to}</dd>
          </div>
          {values.cc ? (
            <div className="flex gap-2">
              <dt className="w-16 shrink-0 text-muted-foreground">CC</dt>
              <dd className="min-w-0 break-words">{values.cc}</dd>
            </div>
          ) : null}
          {values.bcc ? (
            <div className="flex gap-2">
              <dt className="w-16 shrink-0 text-muted-foreground">BCC</dt>
              <dd className="min-w-0 break-words">{values.bcc}</dd>
            </div>
          ) : null}
          <div className="flex gap-2">
            <dt className="w-16 shrink-0 text-muted-foreground">Asunto</dt>
            <dd className="min-w-0 break-words font-medium">{values.subject}</dd>
          </div>
        </dl>
      </div>
      <div className="overflow-hidden rounded-lg border">
        <div className="flex items-center justify-between gap-3 border-b bg-muted/30 px-4 py-3">
          <p className="text-xs font-semibold">Vista previa del mensaje</p>
          <span className="text-[10px] uppercase tracking-[.12em] text-muted-foreground">Plantilla Manisa</span>
        </div>
        <iframe
          title="Vista previa del correo con plantilla Manisa"
          sandbox=""
          className="block h-[min(55dvh,460px)] w-full bg-[#f3f0eb]"
          srcDoc={renderManisaEmail(format === "html" ? sanitizePreviewHtml(values.body) : values.body, format, "/manisa-logo.png")}
        />
      </div>
      {files.length ? <div className="grid gap-2 text-xs">
        <p className="font-semibold">Adjuntos ({files.length})</p>
        {files.map(({ id, file }) => <p key={id} className="flex items-center gap-2 break-all text-muted-foreground"><Paperclip className="size-4 shrink-0" aria-hidden="true" />{file.name} <span className="shrink-0">({(file.size / 1024 / 1024).toFixed(2)} MB)</span></p>)}
      </div> : null}
      {error ? <p className="text-xs text-destructive" role="alert">{error}</p> : null}
      <div className="flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:items-center sm:justify-end">
        <p className="text-xs text-muted-foreground sm:mr-auto">El correo aún no se ha enviado.</p>
        <Button type="button" variant="outline" className="normal-case tracking-normal" onClick={() => setReviewing(false)} disabled={submitting || staging}>
          Volver a editar
        </Button>
        <Button type="button" className="normal-case tracking-normal" onClick={() => void confirmSend()} disabled={submitting || staging}>
          {staging || submitting ? "Preparando envío..." : "Confirmar y enviar"}
        </Button>
      </div>
    </div>;
  }

  return <form onSubmit={submit} className="grid gap-5">
    <div className="grid">
      {mailboxes.length > 0 && onFromChange ? (
        <label className="grid grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-2 border-b py-1 text-xs font-semibold text-muted-foreground">De
          <select
            value={fromConnectionId || mailboxes[0]?.id || ""}
            onChange={(event) => onFromChange(event.target.value)}
            className="h-11 min-w-0 rounded-md bg-transparent px-2 text-sm font-normal text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {mailboxes.map((mailbox) => (
              <option key={mailbox.id} value={mailbox.id}>
                {mailbox.provider_account_email || mailbox.provider}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <div className="flex min-w-0 items-center gap-1 border-b">
        <label className="grid min-w-0 flex-1 grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-2 py-1 text-xs font-semibold text-muted-foreground">Para
          <Input className="h-11 min-w-0 border-0 bg-transparent px-2 shadow-none sm:h-11" type="email" value={values.to} onChange={(e) => update("to", e.target.value)} autoComplete="email" placeholder="correo@cliente.com" />
        </label>
        <Button type="button" variant="ghost" size="sm" className="shrink-0 text-xs font-semibold text-primary" aria-expanded={showBcc} onClick={() => setShowBcc((current) => !current)}>
          {showBcc ? "Ocultar BCC" : "Añadir BCC"}
        </Button>
      </div>
      <label className="grid grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-2 border-b py-1 text-xs font-semibold text-muted-foreground">CC
        <Input className="h-11 min-w-0 border-0 bg-transparent px-2 shadow-none sm:h-11" type="email" value={values.cc} onChange={(e) => update("cc", e.target.value)} placeholder="Opcional" />
      </label>
      {showBcc ? <label className="grid grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-2 border-b py-1 text-xs font-semibold text-muted-foreground">BCC
        <Input className="h-11 min-w-0 border-0 bg-transparent px-2 shadow-none sm:h-11" type="email" value={values.bcc} onChange={(e) => update("bcc", e.target.value)} placeholder="Opcional" />
      </label> : null}
      <label className="grid grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-2 border-b py-1 text-xs font-semibold text-muted-foreground">Asunto
        <Input className="h-11 min-w-0 border-0 bg-transparent px-2 shadow-none sm:h-11" value={values.subject} onChange={(e) => update("subject", e.target.value)} />
      </label>
    </div>
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2" role="group" aria-label="Formato del mensaje">
        <p className="text-sm font-semibold">Mensaje</p>
        <div className="flex gap-1 rounded-lg border bg-muted/20 p-1">
          <button
            type="button"
            aria-pressed={format === "text"}
            onClick={() => changeFormat("text")}
            className={`rounded-md px-3 py-2 text-left text-sm transition-colors ${format === "text" ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
          >
            <span className="block">Texto normal</span>
          </button>
          <button
            type="button"
            aria-pressed={format === "html"}
            onClick={() => changeFormat("html")}
            className={`rounded-md px-3 py-2 text-left text-sm transition-colors ${format === "html" ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
          >
            <span className="block">Diseño HTML</span>
          </button>
        </div>
      </div>
      <div className="overflow-hidden rounded-lg border">
        <label htmlFor={bodyId} className="flex items-center gap-2 border-b bg-muted/30 px-4 py-3 text-xs font-semibold"><Mail className="size-4 text-primary" aria-hidden="true" />Contenido</label>
        <textarea
          id={bodyId}
          value={values.body}
          onChange={(e) => update("body", e.target.value)}
          className={`block min-h-52 w-full resize-y bg-background px-4 py-3 text-sm leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${format === "html" ? "font-mono text-xs" : ""}`}
          placeholder={format === "html" ? "<p>Escribe el HTML del mensaje…</p>" : "Escribe tu mensaje…"}
        />
      </div>
    </div>
    <div className="grid gap-3 border-t pt-4">
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-md border px-3 text-xs font-semibold hover:bg-accent focus-within:ring-2 focus-within:ring-ring">
          <Paperclip className="size-4" aria-hidden="true" /> Adjuntar archivos
          <input type="file" className="sr-only" multiple accept={EMAIL_ATTACHMENT_TYPES.join(",")} onChange={(event) => {
            addFiles(Array.from(event.target.files || []).map((file) => ({ id: crypto.randomUUID(), file })));
            event.target.value = "";
          }} />
        </label>
        <Button type="button" variant="outline" size="sm" className="normal-case tracking-normal" onClick={() => void loadDocuments()} disabled={loadingDocuments}>
          {loadingDocuments ? "Cargando..." : showDocuments ? "Ocultar documentos" : "Desde la plataforma"}
        </Button>
        <span className="text-xs text-muted-foreground">Hasta 10 MB en total</span>
      </div>
      {showDocuments ? <div className="max-h-40 overflow-y-auto rounded-lg border" aria-label="Documentos disponibles">
        {documents.length ? documents.map((document) => <button type="button" key={document.id} onClick={() => void addDocument(document)} disabled={loadingDocuments || files.some((item) => item.id === document.id)} className="flex min-h-10 w-full items-center justify-between gap-2 border-b px-3 py-2 text-left text-xs last:border-0 hover:bg-muted/50 disabled:opacity-50">
          <span className="min-w-0 break-all">{document.original_name}</span><span className="shrink-0 text-muted-foreground">{(document.byte_size / 1024 / 1024).toFixed(2)} MB</span>
        </button>) : <p className="p-3 text-xs text-muted-foreground">No hay documentos disponibles.</p>}
      </div> : null}
      {files.length ? <ul className="grid gap-2">
        {files.map(({ id, file }) => <li key={id} className="flex items-center gap-2 rounded-md border bg-muted/20 px-3 py-2 text-xs">
          <Paperclip className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" /><span className="min-w-0 flex-1 break-all">{file.name}</span><span className="shrink-0 text-muted-foreground">{(file.size / 1024 / 1024).toFixed(2)} MB</span>
          <button type="button" className="rounded p-1 hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring" aria-label={`Quitar ${file.name}`} onClick={() => { stagedFiles.current = null; setFiles((current) => current.filter((item) => item.id !== id)); }}><X className="size-4" aria-hidden="true" /></button>
        </li>)}
      </ul> : null}
    </div>
    {error ? <p className="text-xs text-destructive" role="alert">{error}</p> : null}
    <div className="flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:items-center sm:justify-end">
      <p className="text-xs text-muted-foreground sm:mr-auto">Aún no se enviará ningún correo.</p>
      <Button type="button" variant="outline" className="normal-case tracking-normal" onClick={onCancel}>Cancelar</Button>
      <Button type="submit" className="normal-case tracking-normal" disabled={submitting}>
        {submitting ? "Validando..." : "Revisar envío"}<ArrowRight className="size-4" aria-hidden="true" />
      </Button>
    </div>
  </form>;
}
