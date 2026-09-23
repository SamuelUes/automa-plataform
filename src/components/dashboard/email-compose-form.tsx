"use client";

import { useState } from "react";
import { z } from "zod";

function sanitizePreviewHtml(html: string) {
  if (typeof DOMParser === "undefined") return "";
  const document = new DOMParser().parseFromString(html, "text/html");
  document.querySelectorAll("script, iframe, object, embed, form, meta, link").forEach((element) => element.remove());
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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const schema = z.object({
  to: z.string().trim().email("Introduce un correo válido"),
  cc: z.string().trim().email("El CC no es válido").optional().or(z.literal("")),
  bcc: z.string().trim().email("El BCC no es válido").optional().or(z.literal("")),
  subject: z.string().trim().min(1, "El asunto es obligatorio"),
  body: z.string().trim().min(1, "El mensaje es obligatorio"),
});

export type EmailComposeValues = z.infer<typeof schema> & { format?: "text" | "html"; bodyHtml?: string };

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
  submitting = false,
}: {
  initial?: Partial<EmailComposeValues>;
  mailboxes?: Array<{ id: string; provider: string; provider_account_email: string | null }>;
  fromConnectionId?: string;
  onFromChange?: (connectionId: string) => void;
  onSubmit: (values: EmailComposeValues) => Promise<void> | void;
  onCancel: () => void;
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
    setError(null);
    if (!reviewing) {
      setReviewing(true);
      return;
    }
    await onSubmit({ ...result.data, format });
  }

  function update(field: keyof EmailComposeValues, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    if (error) setError(null);
  }

  if (reviewing) {
    return <div className="grid gap-4">
      <div className="rounded-md border bg-muted/20 p-4 text-sm">
        <p className="font-medium">Revisa el envío</p>
        <dl className="mt-3 grid gap-2 text-xs">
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
          <div className="flex gap-2">
            <dt className="w-16 shrink-0 text-muted-foreground">Formato</dt>
            <dd className="font-mono uppercase">{format}</dd>
          </div>
        </dl>
      </div>
      <div className="grid gap-2">
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs font-semibold">Vista previa del mensaje</p>
          <span className="text-[10px] uppercase tracking-[.12em] text-muted-foreground">{format === "html" ? "Diseño HTML" : "Mensaje normal"}</span>
        </div>
        {format === "html" ? (
          <div className="email-html-content min-h-48 max-h-[min(65dvh,720px)] overflow-auto rounded-md border bg-background p-4 text-sm leading-relaxed" dangerouslySetInnerHTML={{ __html: sanitizePreviewHtml(values.body) }} />
        ) : (
          <div className="min-h-32 max-h-[min(65dvh,720px)] overflow-y-auto rounded-md border bg-muted/20 p-4 text-sm leading-relaxed whitespace-pre-line">{values.body}</div>
        )}
      </div>
      <p className="text-xs text-muted-foreground">El mensaje se enviará con el formato seleccionado. El HTML se mostrará como diseño visual al destinatario.</p>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={() => setReviewing(false)} disabled={submitting}>
          Volver a editar
        </Button>
        <Button type="button" onClick={() => void onSubmit({ ...values, format })} disabled={submitting}>
          {submitting ? "Enviando..." : "Confirmar y enviar"}
        </Button>
      </div>
    </div>;
  }

  return <form onSubmit={submit} className="grid gap-4">
    {mailboxes && mailboxes.length > 0 && onFromChange ? (
      <label className="grid gap-1.5 text-sm">De
        <select
          value={fromConnectionId || mailboxes[0]?.id || ""}
          onChange={(event) => onFromChange?.(event.target.value)}
          className="h-10 rounded-md border bg-background px-3 text-sm"
        >
          {mailboxes.map((mailbox) => (
            <option key={mailbox.id} value={mailbox.id}>
              {mailbox.provider_account_email || mailbox.provider}
            </option>
          ))}
        </select>
      </label>
    ) : null}
    <label className="grid gap-1.5 text-sm">Para
      <Input type="email" value={values.to} onChange={(e) => update("to", e.target.value)} autoComplete="email" />
    </label>
    <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
      <label className="grid gap-1.5 text-sm">CC
        <Input type="email" value={values.cc} onChange={(e) => update("cc", e.target.value)} />
      </label>
      <Button type="button" variant="ghost" size="sm" onClick={() => setShowBcc((current) => !current)}>
        {showBcc ? "Ocultar BCC" : "Añadir BCC"}
      </Button>
    </div>
    {showBcc ? <label className="grid gap-1.5 text-sm">BCC
      <Input type="email" value={values.bcc} onChange={(e) => update("bcc", e.target.value)} />
    </label> : null}
    <label className="grid gap-1.5 text-sm">Asunto
      <Input value={values.subject} onChange={(e) => update("subject", e.target.value)} />
    </label>
    <label className="grid gap-1.5 text-sm">Mensaje
      <div className="mb-1 grid gap-2" role="group" aria-label="Formato del mensaje">
        <p className="text-xs text-muted-foreground">¿Cómo quieres que se vea el correo?</p>
        <div className="grid grid-cols-2 gap-2 rounded-lg border bg-muted/20 p-1">
          <button
            type="button"
            aria-pressed={format === "text"}
            onClick={() => changeFormat("text")}
            className={`rounded-md px-3 py-2 text-left text-sm transition-colors ${format === "text" ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
          >
            <span className="block">Mensaje normal</span>
            <span className="mt-0.5 block text-[11px] font-normal text-muted-foreground">Texto sencillo y seguro</span>
          </button>
          <button
            type="button"
            aria-pressed={format === "html"}
            onClick={() => changeFormat("html")}
            className={`rounded-md px-3 py-2 text-left text-sm transition-colors ${format === "html" ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
          >
            <span className="block">Diseño HTML</span>
            <span className="mt-0.5 block text-[11px] font-normal text-muted-foreground">Colores, imágenes y formato</span>
          </button>
        </div>
      </div>
      <textarea
        value={values.body}
        onChange={(e) => update("body", e.target.value)}
        className={`min-h-32 rounded-md border bg-background px-3 py-2 text-sm outline-none transition-shadow focus:ring-2 focus:ring-ring ${format === "html" ? "font-mono text-xs" : ""}`}
        placeholder={format === "html" ? "<p>Escribe el HTML del mensaje…</p>" : "Escribe tu mensaje…"}
      />
    </label>
    <div className="grid gap-2 rounded-lg border bg-muted/10 p-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-semibold">Vista previa mientras escribes</p>
        <span className="text-[10px] uppercase tracking-[.12em] text-muted-foreground">{format === "html" ? "Diseño HTML" : "Mensaje normal"}</span>
      </div>
      {format === "html" ? (
        <div className="email-html-content min-h-32 max-h-80 overflow-auto rounded-md border bg-white p-4 text-sm leading-relaxed text-slate-900" dangerouslySetInnerHTML={{ __html: sanitizePreviewHtml(values.body) }} />
      ) : (
        <div className="min-h-20 max-h-48 overflow-y-auto rounded-md border bg-background p-4 text-sm leading-relaxed whitespace-pre-wrap">{values.body || "Tu mensaje aparecerá aquí."}</div>
      )}
    </div>
    {error ? <p className="text-xs text-destructive" role="alert">{error}</p> : null}
    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      <Button type="button" variant="outline" onClick={onCancel}>Cancelar</Button>
      <Button type="submit" disabled={submitting}>
        {submitting ? "Validando..." : "Revisar envío"}
      </Button>
    </div>
  </form>;
}
